/**
 * notifications.js  (Member 3 - Maintenance Backend)
 *
 * Reusable in-app notification service on top of Firestore.
 *
 *  Reading (for the frontend bell icon):
 *    getNotifications(), subscribeToNotifications(), getUnreadCount(),
 *    markNotificationAsRead(), markAllNotificationsAsRead()
 *
 *  Sending (called by maintenance.js and by the booking backend):
 *    createNotification(), notifyUsers(), notifyRole(), the notifyXxx()
 *    event helpers, and handleBookingEvent() - the single entry point the
 *    booking backend (Member 2) calls for booking/extension events.
 *
 * Notification document:
 *   { recipientId, type, title, message, relatedType, relatedId,
 *     read, readAt, createdAt, createdBy }
 */
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
  writeBatch,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { auth, db } from "./firebase.js";
import { CATEGORIES, COLLECTIONS, NOTIFICATION_TYPES as T, ROLES } from "./constants.js";
import { MaintenanceError } from "./validators.js";
import { requireAuth } from "./auth.js";
import { toMillis } from "./analytics.js";

const VALID_TYPES = Object.values(T);

// ---------------------------------------------------------------------------
// Low-level sending
// ---------------------------------------------------------------------------
function buildDoc(recipientId, payload) {
  if (!auth.currentUser) throw new MaintenanceError("UNAUTHENTICATED", "Please log in to continue.");
  if (!VALID_TYPES.includes(payload.type)) {
    throw new MaintenanceError("INVALID_NOTIFICATION", `Unknown notification type: ${payload.type}`);
  }
  return {
    recipientId,
    type: payload.type,
    title: String(payload.title || "").slice(0, 120),
    message: String(payload.message || "").slice(0, 400),
    relatedType: payload.relatedType || null, // "maintenance_report" | "booking" | "extension_request"
    relatedId: payload.relatedId || null,
    read: false,
    createdAt: serverTimestamp(),
    createdBy: auth.currentUser.uid,
  };
}

/** Send one notification. */
export async function createNotification(recipientId, payload) {
  if (!recipientId) throw new MaintenanceError("INVALID_NOTIFICATION", "A recipient is required.");
  const ref = await addDoc(collection(db, COLLECTIONS.NOTIFICATIONS), buildDoc(recipientId, payload));
  return ref.id;
}

/**
 * Send the same notification to many users in batched writes.
 * Duplicates and empty ids are dropped. `excludeUid` skips the person who
 * caused the event (no need to notify yourself).
 * @returns {Promise<number>} how many notifications were written
 */
export async function notifyUsers(recipientIds, payload, { excludeUid = null } = {}) {
  const ids = [...new Set((recipientIds || []).filter((id) => id && id !== excludeUid))];
  for (let i = 0; i < ids.length; i += 400) {
    const batch = writeBatch(db);
    for (const id of ids.slice(i, i + 400)) {
      batch.set(doc(collection(db, COLLECTIONS.NOTIFICATIONS)), buildDoc(id, payload));
    }
    await batch.commit();
  }
  return ids.length;
}

/**
 * Ids of every user with `role`. Firestore rules let any signed-in user look
 * up ADMIN accounts (needed to alert admins); other roles need an admin caller.
 */
export async function getUserIdsByRole(role) {
  const snap = await getDocs(query(collection(db, COLLECTIONS.USERS), where("role", "==", role)));
  return snap.docs.map((d) => d.id);
}

export async function notifyRole(role, payload, options) {
  return notifyUsers(await getUserIdsByRole(role), payload, options);
}

// ---------------------------------------------------------------------------
// Event helpers
// ---------------------------------------------------------------------------
const placeLabel = (r) => {
  const where = r.classroomName || r.classroomId || r.facilityId || "the campus";
  const floor = r.floor !== undefined && r.floor !== "" ? `, floor ${r.floor}` : "";
  return `${where} (${r.building || "building ?"}${floor})`;
};
const catLabel = (r) => CATEGORIES[r.category] || r.category;
const reportRef = (r) => ({ relatedType: "maintenance_report", relatedId: r.id || r.reportId });

/** Reporter gets a receipt; every admin gets a heads-up. */
export async function notifyReportSubmitted(report) {
  await notifyUsers([report.reporterId], {
    type: T.REPORT_SUBMITTED,
    title: "Report submitted",
    message: `Your ${catLabel(report)} report for ${placeLabel(report)} was received.`,
    ...reportRef(report),
  });
  await notifyRole(
    ROLES.ADMIN,
    {
      type: T.REPORT_SUBMITTED,
      title: "New maintenance report",
      message: `${catLabel(report)} issue at ${placeLabel(report)} (${report.priority}). Needs assignment.`,
      ...reportRef(report),
    },
    { excludeUid: report.reporterId }
  );
}

/** High priority (or a student suggesting High) -> emergency alert to admins. */
export async function notifyEmergencyAlert(report) {
  await notifyRole(ROLES.ADMIN, {
    type: T.EMERGENCY_ALERT,
    title: "Emergency maintenance alert",
    message: `High-priority ${catLabel(report)} issue at ${placeLabel(report)}. Immediate attention needed.`,
    ...reportRef(report),
  });
}

/** Staff member gets the task; reporter is told; previous staff is told they were replaced. */
export async function notifyStaffAssigned(report, { previousStaffId = null } = {}) {
  await notifyUsers([report.assignedTo], {
    type: T.STAFF_ASSIGNED,
    title: "New task assigned",
    message: `${catLabel(report)} at ${placeLabel(report)} (${report.priority} priority).`,
    ...reportRef(report),
  });
  await notifyUsers([report.reporterId], {
    type: T.STAFF_ASSIGNED,
    title: "Your report was assigned",
    message: `${report.assignedToName || "A staff member"} will handle your ${catLabel(report)} report.`,
    ...reportRef(report),
  });
  if (previousStaffId && previousStaffId !== report.assignedTo) {
    await notifyUsers([previousStaffId], {
      type: T.STAFF_ASSIGNED,
      title: "Task reassigned",
      message: `The ${catLabel(report)} task at ${placeLabel(report)} was reassigned to someone else.`,
      ...reportRef(report),
    });
  }
}

/** Status change: reporter always; admins too when someone else (staff) made the change. */
export async function notifyStatusChanged(report, fromStatus, toStatus, actor) {
  const resolved = toStatus === "Resolved";
  const payload = {
    type: resolved ? T.ISSUE_RESOLVED : T.STATUS_UPDATED,
    title: resolved ? "Problem resolved" : "Report status updated",
    message: `${catLabel(report)} at ${placeLabel(report)}: ${fromStatus} → ${toStatus}.`,
    ...reportRef(report),
  };
  const adminIds = await getUserIdsByRole(ROLES.ADMIN);
  await notifyUsers([report.reporterId, ...adminIds], payload, { excludeUid: actor?.uid });
}

export async function notifyPriorityChanged(report, fromPriority, toPriority, actor) {
  await notifyUsers(
    [report.reporterId, report.assignedTo],
    {
      type: T.PRIORITY_CHANGED,
      title: "Priority changed",
      message: `${catLabel(report)} at ${placeLabel(report)}: ${fromPriority} → ${toPriority}.`,
      ...reportRef(report),
    },
    { excludeUid: actor?.uid }
  );
}

export async function notifyReportReopened(report, reason, actor) {
  await notifyUsers(
    [report.assignedTo, report.reporterId, ...(await getUserIdsByRole(ROLES.ADMIN))],
    {
      type: T.REPORT_REOPENED,
      title: "Report reopened",
      message: `${catLabel(report)} at ${placeLabel(report)} was reopened: ${reason}`,
      ...reportRef(report),
    },
    { excludeUid: actor?.uid }
  );
}

/** Classroom usable again after maintenance. `extraUserIds` = people whose bookings were affected. */
export async function notifyClassroomAvailable(report, extraUserIds = []) {
  const adminIds = await getUserIdsByRole(ROLES.ADMIN);
  await notifyUsers([report.reporterId, ...adminIds, ...extraUserIds], {
    type: T.CLASSROOM_AVAILABLE,
    title: "Classroom available again",
    message: `${report.classroomName || report.classroomId} has no open blocking issues and can be booked.`,
    ...reportRef(report),
  });
}

// ---- Booking-backend events (Member 2 -> Member 3) -------------------------
// Field names follow the shared contract (see api-contract-section.md).

/** A confirmed booking was cancelled. `booking` = the booking doc (with id). */
export async function notifyBookingCancelled(booking, reason = "") {
  await notifyUsers([booking.userId], {
    type: T.BOOKING_CANCELLED,
    title: "Booking cancelled",
    message: `Your booking for ${booking.classroomName || booking.classroomId} was cancelled.${reason ? " Reason: " + reason : ""}`,
    relatedType: "booking",
    relatedId: booking.id || booking.bookingId,
  });
}

/**
 * Tell the requester how their extension request turned out.
 * This function NEVER decides the outcome - `extension.status` must already
 * be "approved" or "rejected" as set by the booking backend.
 */
export async function notifyExtensionResult(extension) {
  const status = String(extension.status || "").toLowerCase();
  if (status !== "approved" && status !== "rejected") {
    throw new MaintenanceError(
      "INVALID_EXTENSION_STATE",
      `Extension result must be "approved" or "rejected" (got "${extension.status}"). The booking backend decides this.`
    );
  }
  const approved = status === "approved";
  await notifyUsers([extension.userId || extension.requestedBy], {
    type: approved ? T.EXTENSION_APPROVED : T.EXTENSION_REJECTED,
    title: approved ? "Extension approved" : "Extension rejected",
    message: approved
      ? "Your booking extension was approved."
      : `Your booking extension was rejected.${extension.rejectionReason ? " Reason: " + extension.rejectionReason : ""}`,
    relatedType: "extension_request",
    relatedId: extension.id || extension.extensionId,
  });
}

/** An existing booking is affected (e.g. room under maintenance). Optional suggested alternative room. */
export async function notifyBookingAffected(booking, reason, alternativeRoom = null) {
  const alt = alternativeRoom ? ` Suggested alternative: ${alternativeRoom.name || alternativeRoom.id}.` : "";
  await notifyUsers([booking.userId], {
    type: T.BOOKING_AFFECTED,
    title: "Your booking is affected",
    message: `${reason}${alt}`,
    relatedType: "booking",
    relatedId: booking.id || booking.bookingId,
  });
}

/**
 * Single entry point for the booking backend:
 *   handleBookingEvent({ type: "booking_cancelled", booking, reason })
 *   handleBookingEvent({ type: "extension_result",  extension })
 *   handleBookingEvent({ type: "booking_affected",  booking, reason, alternativeRoom })
 */
export async function handleBookingEvent(event) {
  switch (event?.type) {
    case "booking_cancelled":
      return notifyBookingCancelled(event.booking, event.reason);
    case "extension_result":
      return notifyExtensionResult(event.extension);
    case "booking_affected":
      return notifyBookingAffected(event.booking, event.reason, event.alternativeRoom);
    default:
      throw new MaintenanceError("UNKNOWN_EVENT", `Unknown booking event type: ${event?.type}`);
  }
}

// ---------------------------------------------------------------------------
// Reading (current user's own notifications)
// ---------------------------------------------------------------------------
const byNewest = (a, b) => (toMillis(b.createdAt) ?? Date.now()) - (toMillis(a.createdAt) ?? Date.now());
const mapDocs = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

/**
 * Newest first. Uses a composite index (see rules/firestore.indexes.json);
 * if it has not been deployed yet we fall back to sorting in the browser so
 * the app keeps working.
 */
export async function getNotifications({ unreadOnly = false, max = 50 } = {}) {
  const user = await requireAuth();
  const base = [where("recipientId", "==", user.uid)];
  if (unreadOnly) base.push(where("read", "==", false));
  const col = collection(db, COLLECTIONS.NOTIFICATIONS);
  try {
    return mapDocs(await getDocs(query(col, ...base, orderBy("createdAt", "desc"), limit(max))));
  } catch (err) {
    if (err.code !== "failed-precondition") throw err; // index missing
    return mapDocs(await getDocs(query(col, ...base))).sort(byNewest).slice(0, max);
  }
}

/** Real-time bell: callback({items, unread}) on every change. Returns unsubscribe(). */
export async function subscribeToNotifications(callback, { max = 50, onError = console.error } = {}) {
  const user = await requireAuth();
  const q = query(collection(db, COLLECTIONS.NOTIFICATIONS), where("recipientId", "==", user.uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = mapDocs(snap).sort(byNewest).slice(0, max);
      callback({ items, unread: items.filter((n) => !n.read).length });
    },
    onError
  );
}

export async function getUnreadCount() {
  const user = await requireAuth();
  const snap = await getDocs(
    query(collection(db, COLLECTIONS.NOTIFICATIONS), where("recipientId", "==", user.uid), where("read", "==", false))
  );
  return snap.size;
}

export async function markNotificationAsRead(notificationId) {
  await requireAuth();
  await updateDoc(doc(db, COLLECTIONS.NOTIFICATIONS, notificationId), { read: true, readAt: serverTimestamp() });
}

export async function markAllNotificationsAsRead() {
  const user = await requireAuth();
  const snap = await getDocs(
    query(collection(db, COLLECTIONS.NOTIFICATIONS), where("recipientId", "==", user.uid), where("read", "==", false))
  );
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 400).forEach((d) => batch.update(d.ref, { read: true, readAt: serverTimestamp() }));
    await batch.commit();
  }
  return snap.size;
}
