/**
 * maintenance.js  (Member 3 - Maintenance Backend)
 *
 * Report lifecycle:
 *   Reported -> Assigned -> In Progress -> Resolved -> Verified -> Closed
 *   (Resolved / Verified / Closed can be re-opened)
 *
 * Every change is written inside a Firestore transaction/batch together with
 * an audit entry in  maintenance_reports/{id}/history/{entryId}.
 *
 * Integration with the booking side:
 *   A report with  blocksClassroom === true  means "this classroom must not be
 *   bookable". Member 2 should call isClassroomUnderMaintenance(classroomId)
 *   (or read getClassroomMaintenanceStatus) in availability.js / booking.js.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  updateDoc,
  where,
  writeBatch,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytesResumable,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js";
import { db, storage } from "./firebase.js";
import {
  ACTIVE_BOOKING_STATUSES,
  BOOKING_FIELDS,
  CATEGORIES,
  COLLECTIONS,
  HISTORY_SUBCOLLECTION,
  OPEN_STATUSES,
  PRIORITY,
  PRIORITY_RANK,
  REPORT_RULES,
  ROLES,
  STATUS,
  TRUSTED_PRIORITY_ROLES,
} from "./constants.js";
import {
  MaintenanceError,
  canReopen,
  canTransition,
  isBlocking,
  sanitizeFileName,
  statusAfterReopen,
  validateImageFiles,
  validateReportInput,
} from "./validators.js";
import { requireAuth, requireRole } from "./auth.js";
import { toMillis } from "./analytics.js";
import {
  notifyBookingAffected,
  notifyClassroomAvailable,
  notifyEmergencyAlert,
  notifyPriorityChanged,
  notifyReportReopened,
  notifyReportSubmitted,
  notifyStaffAssigned,
  notifyStatusChanged,
} from "./notifications.js";

const reportsCol = () => collection(db, COLLECTIONS.MAINTENANCE_REPORTS);
const reportDoc = (id) => doc(db, COLLECTIONS.MAINTENANCE_REPORTS, id);

// ---------------------------------------------------------------------------
// Small internal helpers
// ---------------------------------------------------------------------------
/** Run a side effect (notification etc.) without ever failing the main action. */
async function safely(label, fn) {
  try {
    return await fn();
  } catch (err) {
    console.warn(`[maintenance] ${label} failed:`, err);
    return null;
  }
}

async function fetchReport(reportId) {
  const snap = await getDoc(reportDoc(reportId));
  if (!snap.exists()) throw new MaintenanceError("NOT_FOUND", "That report does not exist.");
  return { id: snap.id, ...snap.data() };
}

const actorContext = (profile, report) => ({
  role: profile.role,
  isAssignee: report.assignedTo === profile.uid,
  isReporter: report.reporterId === profile.uid,
});

/** Audit entry. `by` must equal the signed-in uid (enforced by security rules). */
function historyEntry(profile, { action, from = null, to = null, note = "", extra = {} }) {
  return {
    action, // created | assigned | reassigned | status_changed | priority_changed | reopened
    fromStatus: from,
    toStatus: to,
    note: note || "",
    by: profile.uid,
    byName: profile.name || profile.email || "",
    byRole: profile.role,
    at: serverTimestamp(),
    ...extra,
  };
}
const addHistory = (tx, reportRef, entry) =>
  tx.set(doc(collection(reportRef, HISTORY_SUBCOLLECTION)), entry);

/** Best-effort removal of uploaded files (used to clean up after a failure). */
async function deleteImagesByUrl(urls = []) {
  await Promise.allSettled(urls.map((u) => deleteObject(storageRef(storage, u))));
}

// ---------------------------------------------------------------------------
// 1. Image upload
// ---------------------------------------------------------------------------
/**
 * Upload images to Firebase Storage and return their download URLs.
 * All-or-nothing: if any image fails (after one retry) the ones that did
 * upload are deleted and a MaintenanceError("UPLOAD_FAILED") is thrown.
 *
 * Storage path: maintenance/{uploaderUid}/{reportId}/{folder}/{timestamp}_{i}_{name}
 *
 * @param {string} reportId
 * @param {File[]} files
 * @param {{folder?:"reports"|"completion", onProgress?:Function, retries?:number}} [options]
 *        onProgress({index, name, percent})
 * @returns {Promise<string[]>}
 */
export async function uploadMaintenanceImages(reportId, files, { folder = "reports", onProgress, retries = 1 } = {}) {
  const profile = await requireAuth();
  const list = Array.from(files || []);
  const check = validateImageFiles(list);
  if (!check.valid) {
    throw new MaintenanceError("INVALID_IMAGES", check.errors[0].error, check.errors);
  }

  const stamp = Date.now();
  const uploadOne = async (file, index) => {
    const path = `maintenance/${profile.uid}/${reportId}/${folder}/${stamp}_${index}_${sanitizeFileName(file.name)}`;
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const task = uploadBytesResumable(storageRef(storage, path), file, { contentType: file.type });
        await new Promise((resolve, reject) => {
          task.on(
            "state_changed",
            (snap) =>
              onProgress?.({
                index,
                name: file.name,
                percent: Math.round((snap.bytesTransferred / snap.totalBytes) * 100),
              }),
            reject,
            resolve
          );
        });
        return await getDownloadURL(task.snapshot.ref);
      } catch (err) {
        lastError = err;
      }
    }
    throw Object.assign(new Error(lastError?.message || "Upload failed"), { fileName: file.name, cause: lastError });
  };

  const results = await Promise.allSettled(list.map(uploadOne));
  const urls = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
  const failed = results.filter((r) => r.status === "rejected");
  if (failed.length) {
    await deleteImagesByUrl(urls); // do not leave orphans behind
    throw new MaintenanceError(
      "UPLOAD_FAILED",
      `${failed.length} of ${list.length} image(s) failed to upload, so nothing was saved. Please try again.`,
      failed.map((f) => ({ name: f.reason?.fileName, error: f.reason?.message }))
    );
  }
  return urls;
}

// ---------------------------------------------------------------------------
// 2. Create a report
// ---------------------------------------------------------------------------
/**
 * @param {{department,building,floor,classroomId?,classroomName?,facilityId?,facilityType?,
 *          category,description,title?,priority?}} input
 * @param {File[]} [files]  up to 5 images (jpg/png/webp, <= 5 MB each)
 * @param {{onProgress?:Function}} [options]
 * @returns {Promise<Object>} the new report (timestamps are server-set; re-read it for exact values)
 */
export async function createMaintenanceReport(input, files = [], { onProgress } = {}) {
  const profile = await requireAuth();

  const { valid, errors, clean } = validateReportInput(input);
  if (!valid) throw new MaintenanceError("INVALID_REPORT", "Please fix the highlighted fields.", errors);
  const fileCheck = validateImageFiles(files);
  if (!fileCheck.valid) throw new MaintenanceError("INVALID_IMAGES", fileCheck.errors[0].error, fileCheck.errors);

  // Students may only SUGGEST High; trusted roles can file it directly.
  const requested = clean.priority;
  const priority =
    requested === PRIORITY.HIGH && !TRUSTED_PRIORITY_ROLES.includes(profile.role) ? PRIORITY.MEDIUM : requested;

  const newRef = doc(reportsCol());
  const imageUrls = files.length ? await uploadMaintenanceImages(newRef.id, files, { onProgress }) : [];

  const report = {
    reportId: newRef.id,
    reporterId: profile.uid,
    reporterName: profile.name || profile.email || "",
    reporterRole: profile.role,
    ...clean,
    priority,
    suggestedPriority: requested,
    imageUrls,
    completionImageUrls: [],
    status: STATUS.REPORTED,
    assignedTo: null,
    assignedToName: null,
    assignedBy: null,
    assignedAt: null,
    blocksClassroom: isBlocking({ ...clean, priority, status: STATUS.REPORTED }),
    affectedBookingsNotified: false,
    reopenCount: 0,
    resolutionNote: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(newRef, report);
    batch.set(
      doc(collection(newRef, HISTORY_SUBCOLLECTION)),
      historyEntry(profile, { action: "created", to: STATUS.REPORTED, note: "Report submitted" })
    );
    await batch.commit();
  } catch (err) {
    await deleteImagesByUrl(imageUrls); // don't keep photos for a report that was not saved
    if (err.code === "permission-denied") {
      throw new MaintenanceError("FORBIDDEN", "You are not allowed to submit this report.", err);
    }
    throw new MaintenanceError("SAVE_FAILED", "Could not save the report. Please try again.", err);
  }

  const saved = { id: newRef.id, ...report };
  await safely("notifyReportSubmitted", () => notifyReportSubmitted(saved));
  if (priority === PRIORITY.HIGH || requested === PRIORITY.HIGH) {
    await safely("notifyEmergencyAlert", () => notifyEmergencyAlert(saved));
  }
  return saved;
}

// ---------------------------------------------------------------------------
// 3. Assign / reassign staff (admin only)
// ---------------------------------------------------------------------------
/**
 * @param {string} reportId
 * @param {string} staffId uid of a user whose role is maintenance_staff
 * @param {{note?:string, findAlternativeRoom?:Function}} [options]
 */
export async function assignMaintenanceStaff(reportId, staffId, { note = "", findAlternativeRoom } = {}) {
  const admin = await requireRole([ROLES.ADMIN]);
  const rRef = reportDoc(reportId);
  const sRef = doc(db, COLLECTIONS.USERS, staffId);

  const result = await runTransaction(db, async (tx) => {
    const rSnap = await tx.get(rRef);
    const sSnap = await tx.get(sRef);
    if (!rSnap.exists()) throw new MaintenanceError("NOT_FOUND", "That report does not exist.");
    const staff = sSnap.exists() ? sSnap.data() : null;
    if (!staff || staff.role !== ROLES.MAINTENANCE_STAFF || staff.active === false) {
      throw new MaintenanceError("INVALID_STAFF", "Choose an active maintenance staff member.");
    }
    const report = rSnap.data();
    if (!OPEN_STATUSES.includes(report.status)) {
      throw new MaintenanceError("INVALID_STATE", `A ${report.status} report cannot be assigned. Reopen it first.`);
    }
    if (report.assignedTo === staffId) {
      throw new MaintenanceError("ALREADY_ASSIGNED", "This report is already assigned to that person.");
    }

    const previousStaffId = report.assignedTo || null;
    tx.update(rRef, {
      assignedTo: staffId,
      assignedToName: staff.name || staff.email || "",
      assignedBy: admin.uid,
      assignedAt: serverTimestamp(),
      status: STATUS.ASSIGNED,
      updatedAt: serverTimestamp(),
    });
    addHistory(
      tx,
      rRef,
      historyEntry(admin, {
        action: previousStaffId ? "reassigned" : "assigned",
        from: report.status,
        to: STATUS.ASSIGNED,
        note,
        extra: { assignedTo: staffId, previousAssignee: previousStaffId },
      })
    );
    return {
      id: rSnap.id,
      ...report,
      assignedTo: staffId,
      assignedToName: staff.name || staff.email || "",
      status: STATUS.ASSIGNED,
      previousStaffId,
    };
  });

  await safely("notifyStaffAssigned", () =>
    notifyStaffAssigned(result, { previousStaffId: result.previousStaffId })
  );
  await safely("processAffectedBookings", () => processAffectedBookings(result, { findAlternativeRoom }));
  return result;
}

/** Staff ranked for a category: specialists first, then fewest open tasks. Admin only. */
export async function getSuggestedStaff(category) {
  await requireRole([ROLES.ADMIN]);
  if (!Object.prototype.hasOwnProperty.call(CATEGORIES, category)) {
    throw new MaintenanceError("INVALID_INPUT", "Unknown category.");
  }
  const [staffSnap, reportsSnap] = await Promise.all([
    getDocs(query(collection(db, COLLECTIONS.USERS), where("role", "==", ROLES.MAINTENANCE_STAFF))),
    getDocs(reportsCol()),
  ]);
  const open = {};
  reportsSnap.docs.forEach((d) => {
    const r = d.data();
    if (r.assignedTo && OPEN_STATUSES.includes(r.status)) open[r.assignedTo] = (open[r.assignedTo] || 0) + 1;
  });
  return staffSnap.docs
    .filter((d) => d.data().active !== false)
    .map((d) => ({
      uid: d.id,
      name: d.data().name || d.data().email,
      specializations: d.data().specializations || [],
      openTasks: open[d.id] || 0,
      matchesCategory: (d.data().specializations || []).includes(category),
    }))
    .sort((a, b) => Number(b.matchesCategory) - Number(a.matchesCategory) || a.openTasks - b.openTasks);
}

/** Reports nobody has picked up yet, most urgent first. Admin only. */
export async function getUnassignedReports() {
  await requireRole([ROLES.ADMIN]);
  const snap = await getDocs(query(reportsCol(), where("status", "==", STATUS.REPORTED)));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort(
      (a, b) =>
        (PRIORITY_RANK[b.priority] || 0) - (PRIORITY_RANK[a.priority] || 0) ||
        (toMillis(a.createdAt) ?? 0) - (toMillis(b.createdAt) ?? 0)
    );
}

// ---------------------------------------------------------------------------
// 4. Status updates
// ---------------------------------------------------------------------------
/**
 * Move a report forward: In Progress, Resolved, Verified or Closed.
 * (Use assignMaintenanceStaff() to assign and reopenMaintenanceReport() to reopen.)
 *
 * Who may do what:
 *   Assigned -> In Progress   assigned staff, admin
 *   In Progress -> Resolved   assigned staff, admin   (note required, completion photos optional)
 *   Resolved -> Verified      reporter, admin
 *   Verified -> Closed        admin
 *
 * @param {string} reportId
 * @param {string} newStatus
 * @param {{note?:string, completionFiles?:File[]}} [options]
 */
export async function updateMaintenanceStatus(reportId, newStatus, { note = "", completionFiles = [] } = {}) {
  const profile = await requireAuth();
  if (!Object.values(STATUS).includes(newStatus)) {
    throw new MaintenanceError("INVALID_STATUS", `Unknown status: ${newStatus}`);
  }

  const before = await fetchReport(reportId);
  const first = canTransition(before.status, newStatus, actorContext(profile, before));
  if (!first.allowed) throw new MaintenanceError("FORBIDDEN_TRANSITION", first.reason);

  const cleanNote = String(note || "").trim();
  if (newStatus === STATUS.RESOLVED && cleanNote.length < REPORT_RULES.noteMin) {
    throw new MaintenanceError("NOTE_REQUIRED", "Add a short resolution note describing what was done.");
  }

  let completionUrls = [];
  if (newStatus === STATUS.RESOLVED && completionFiles.length) {
    completionUrls = await uploadMaintenanceImages(reportId, completionFiles, { folder: "completion" });
  }

  const rRef = reportDoc(reportId);
  let result;
  try {
    result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(rRef);
      if (!snap.exists()) throw new MaintenanceError("NOT_FOUND", "That report does not exist.");
      const report = snap.data();
      // Re-check inside the transaction: someone else may have changed it meanwhile.
      const check = canTransition(report.status, newStatus, actorContext(profile, report));
      if (!check.allowed) throw new MaintenanceError("FORBIDDEN_TRANSITION", check.reason);

      const updates = { status: newStatus, updatedAt: serverTimestamp() };
      if (newStatus === STATUS.IN_PROGRESS) updates.startedAt = serverTimestamp();
      if (newStatus === STATUS.RESOLVED) {
        updates.resolvedAt = serverTimestamp();
        updates.resolutionNote = cleanNote;
        updates.completionImageUrls = completionUrls;
      }
      if (newStatus === STATUS.VERIFIED) {
        updates.verifiedAt = serverTimestamp();
        updates.verifiedBy = profile.uid;
      }
      if (newStatus === STATUS.CLOSED) updates.closedAt = serverTimestamp();

      const blocks = isBlocking({ ...report, status: newStatus });
      if (blocks !== Boolean(report.blocksClassroom)) updates.blocksClassroom = blocks;

      tx.update(rRef, updates);
      addHistory(tx, rRef, historyEntry(profile, { action: "status_changed", from: report.status, to: newStatus, note: cleanNote }));
      return {
        id: snap.id,
        ...report,
        ...updates,
        wasBlocking: Boolean(report.blocksClassroom),
        fromStatus: report.status,
      };
    });
  } catch (err) {
    await deleteImagesByUrl(completionUrls);
    if (err instanceof MaintenanceError) throw err;
    if (err.code === "permission-denied") {
      throw new MaintenanceError("FORBIDDEN", "You are not allowed to update this report.", err);
    }
    throw new MaintenanceError("UPDATE_FAILED", "Could not update the report. Please try again.", err);
  }

  await safely("notifyStatusChanged", () => notifyStatusChanged(result, result.fromStatus, newStatus, profile));
  if (result.wasBlocking && !result.blocksClassroom) {
    await safely("classroomRelease", () => handleClassroomRelease(result));
  }
  return result;
}

/** Problem persists: reopen a Resolved / Verified / Closed report. Reporter or admin. */
export async function reopenMaintenanceReport(reportId, reason) {
  const profile = await requireAuth();
  const cleanReason = String(reason || "").trim();
  if (cleanReason.length < REPORT_RULES.noteMin) {
    throw new MaintenanceError("NOTE_REQUIRED", "Tell us why the problem still exists.");
  }
  const rRef = reportDoc(reportId);

  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(rRef);
    if (!snap.exists()) throw new MaintenanceError("NOT_FOUND", "That report does not exist.");
    const report = snap.data();
    const check = canReopen(report.status, actorContext(profile, report));
    if (!check.allowed) throw new MaintenanceError("FORBIDDEN_TRANSITION", check.reason);

    const to = statusAfterReopen(report);
    const updates = {
      status: to,
      reopenCount: (report.reopenCount || 0) + 1,
      reopenReason: cleanReason,
      reopenedAt: serverTimestamp(),
      blocksClassroom: isBlocking({ ...report, status: to }),
      affectedBookingsNotified: false,
      updatedAt: serverTimestamp(),
    };
    tx.update(rRef, updates);
    addHistory(tx, rRef, historyEntry(profile, { action: "reopened", from: report.status, to, note: cleanReason }));
    return { id: snap.id, ...report, ...updates };
  });

  await safely("notifyReportReopened", () => notifyReportReopened(result, cleanReason, profile));
  if (result.priority === PRIORITY.HIGH) await safely("emergency", () => notifyEmergencyAlert(result));
  return result;
}

// ---------------------------------------------------------------------------
// 5. Priority (admin only)
// ---------------------------------------------------------------------------
export async function changeIssuePriority(reportId, newPriority, { reason = "", findAlternativeRoom } = {}) {
  const admin = await requireRole([ROLES.ADMIN]);
  if (!Object.values(PRIORITY).includes(newPriority)) {
    throw new MaintenanceError("INVALID_PRIORITY", "Priority must be Low, Medium or High.");
  }
  const rRef = reportDoc(reportId);

  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(rRef);
    if (!snap.exists()) throw new MaintenanceError("NOT_FOUND", "That report does not exist.");
    const report = snap.data();
    if (report.priority === newPriority) {
      throw new MaintenanceError("NO_CHANGE", `Priority is already ${newPriority}.`);
    }
    const blocks = isBlocking({ ...report, priority: newPriority });
    const updates = { priority: newPriority, blocksClassroom: blocks, updatedAt: serverTimestamp() };
    if (blocks && !report.blocksClassroom) updates.affectedBookingsNotified = false;
    tx.update(rRef, updates);
    addHistory(
      tx,
      rRef,
      historyEntry(admin, {
        action: "priority_changed",
        from: report.status,
        to: report.status,
        note: reason,
        extra: { fromPriority: report.priority, toPriority: newPriority },
      })
    );
    return {
      id: snap.id,
      ...report,
      ...updates,
      previousPriority: report.priority,
      wasBlocking: Boolean(report.blocksClassroom),
    };
  });

  await safely("notifyPriorityChanged", () =>
    notifyPriorityChanged(result, result.previousPriority, newPriority, admin)
  );
  if (result.blocksClassroom && !result.wasBlocking) {
    await safely("emergency", () => notifyEmergencyAlert(result));
    await safely("processAffectedBookings", () => processAffectedBookings(result, { findAlternativeRoom }));
  }
  if (!result.blocksClassroom && result.wasBlocking) {
    await safely("classroomRelease", () => handleClassroomRelease(result));
  }
  return result;
}

// ---------------------------------------------------------------------------
// 6. Reading reports
// ---------------------------------------------------------------------------
/** Query scoped by role: admin = all, HOD = own department, staff = assigned to me, everyone else = mine. */
async function buildReportQuery(filters = {}) {
  const profile = await requireAuth();
  const constraints = [];
  if (profile.role === ROLES.HOD) constraints.push(where("department", "==", profile.department || ""));
  else if (profile.role === ROLES.MAINTENANCE_STAFF) constraints.push(where("assignedTo", "==", profile.uid));
  else if (profile.role !== ROLES.ADMIN) constraints.push(where("reporterId", "==", profile.uid));

  for (const key of ["status", "priority", "department", "category", "building", "classroomId", "assignedTo"]) {
    if (filters[key]) constraints.push(where(key, "==", filters[key]));
  }
  return query(reportsCol(), ...constraints);
}

const newestFirst = (a, b) => (toMillis(b.createdAt) ?? Date.now()) - (toMillis(a.createdAt) ?? Date.now());

/**
 * @param {{status?,priority?,department?,category?,building?,classroomId?,assignedTo?,limit?:number}} [filters]
 * @returns {Promise<Object[]>} newest first
 */
export async function getMaintenanceReports(filters = {}) {
  const snap = await getDocs(await buildReportQuery(filters));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort(newestFirst)
    .slice(0, filters.limit || 200);
}

/** Real-time version for dashboards. Returns an unsubscribe function. */
export async function subscribeToMaintenanceReports(filters, callback, onError = console.error) {
  const q = await buildReportQuery(filters);
  return onSnapshot(
    q,
    (snap) => callback(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(newestFirst)),
    onError
  );
}

export const getMaintenanceReportById = fetchReport;

/** Audit trail, oldest first. */
export async function getReportHistory(reportId) {
  const snap = await getDocs(collection(reportDoc(reportId), HISTORY_SUBCOLLECTION));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (toMillis(a.at) ?? Date.now()) - (toMillis(b.at) ?? Date.now()));
}

// ---------------------------------------------------------------------------
// 7. Integration with the booking side
// ---------------------------------------------------------------------------
/**
 * PUBLIC status of a classroom: any signed-in user may call this.
 * @returns {{underMaintenance:boolean, issues:{id,category,priority,status}[]}}
 */
export async function getClassroomMaintenanceStatus(classroomId) {
  await requireAuth();
  const snap = await getDocs(
    query(reportsCol(), where("classroomId", "==", classroomId), where("blocksClassroom", "==", true))
  );
  const issues = snap.docs.map((d) => ({
    id: d.id,
    category: d.data().category,
    priority: d.data().priority,
    status: d.data().status,
  }));
  return { underMaintenance: issues.length > 0, issues };
}

/** Member 2: call this before confirming a booking. */
export async function isClassroomUnderMaintenance(classroomId) {
  return (await getClassroomMaintenanceStatus(classroomId)).underMaintenance;
}

/** Future bookings for a room (needs permission to read bookings - admins have it). */
async function getActiveBookings(classroomId) {
  const snap = await getDocs(
    query(collection(db, COLLECTIONS.BOOKINGS), where(BOOKING_FIELDS.classroomId, "==", classroomId))
  );
  const now = Date.now();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter(
      (b) =>
        ACTIVE_BOOKING_STATUSES.includes(String(b[BOOKING_FIELDS.status]).toLowerCase()) &&
        (toMillis(b[BOOKING_FIELDS.endTime]) ?? Infinity) > now
    )
    .map((b) => ({ ...b, userId: b[BOOKING_FIELDS.userId], classroomId }));
}

/**
 * Tell everyone with an upcoming booking in a blocked room (once per report).
 * Admin only, because only admins can read all bookings.
 * @param {Object|string} reportOrId
 * @param {{findAlternativeRoom?:(booking:Object)=>Promise<{id,name}|null>}} [options]
 *        Optional callback from Member 2 (availability.js) that suggests a similar free room.
 */
export async function processAffectedBookings(reportOrId, { findAlternativeRoom } = {}) {
  await requireRole([ROLES.ADMIN]);
  const report = typeof reportOrId === "string" ? await fetchReport(reportOrId) : reportOrId;
  if (!report.classroomId || !report.blocksClassroom || report.affectedBookingsNotified) {
    return { notified: 0 };
  }
  const bookings = await getActiveBookings(report.classroomId);
  const reason = `${report.classroomName || report.classroomId} is under maintenance (${CATEGORIES[report.category] || report.category}).`;
  for (const booking of bookings) {
    const alt = findAlternativeRoom ? await safely("findAlternativeRoom", () => findAlternativeRoom(booking)) : null;
    await notifyBookingAffected(booking, reason, alt);
  }
  await updateDoc(reportDoc(report.id || report.reportId), { affectedBookingsNotified: true, updatedAt: serverTimestamp() });
  return { notified: bookings.length };
}

/** After a blocking report is cleared: if the room has no other blockers, announce it is bookable again. */
async function handleClassroomRelease(report) {
  if (!report.classroomId) return;
  const { underMaintenance } = await getClassroomMaintenanceStatus(report.classroomId);
  if (underMaintenance) return; // another blocking issue is still open
  const affectedUsers = await safely("getActiveBookings", () => getActiveBookings(report.classroomId));
  await notifyClassroomAvailable(report, (affectedUsers || []).map((b) => b.userId));
}
