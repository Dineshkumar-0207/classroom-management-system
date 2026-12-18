/**
 * Member-2-Booking-Backend/booking.js
 * Atomic booking creation, conflict detection, extra time extension, and class completion.
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { db, auth } from "../Member-3-Maintenance-Backend/firebase.js";
import {
  response,
  timeToMinutes,
  minutesToTime,
  intervalsOverlap
} from "./availability.js";

const ACTIVE_SLOT_STATUSES = [
  "confirmed",
  "occupied",
  "extension_requested",
  "extension_approved",
  "waiting_completion_confirmation"
];

/**
 * Helper: deterministic lock document ID for atomic room+date transactions.
 */
function getLockDocRef(classroomId, date) {
  return doc(db, "classroom_locks", `${classroomId}_${date}`);
}

/**
 * Helper: fetch authenticated user profile & role from Firestore.
 */
async function getCurrentUserProfile() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("Authentication required.");
  }
  const snap = await getDoc(doc(db, "users", user.uid));
  if (!snap.exists()) {
    return { uid: user.uid, role: "student", department: null };
  }
  return { uid: user.uid, ...snap.data() };
}

/**
 * Create a new classroom booking using a Firestore transaction.
 * Prevents simultaneous conflicting bookings atomically.
 *
 * @param {object} bookingData
 * { classroomId, department, date, startTime, endTime, purpose, studentCount, assignedRepId? }
 */
export async function createBooking(bookingData) {
  try {
    const profile = await getCurrentUserProfile();
    const {
      classroomId,
      department,
      date,
      startTime,
      endTime,
      purpose,
      studentCount,
      assignedRepId = null
    } = bookingData;

    const reqStart = timeToMinutes(startTime);
    const reqEnd = timeToMinutes(endTime);
    if (reqEnd <= reqStart) {
      return response(false, null, "End time must be after start time.", "INVALID_TIME_RANGE");
    }

    // Verify classroom exists and isn't under maintenance
    const roomSnap = await getDoc(doc(db, "classrooms", classroomId));
    if (!roomSnap.exists()) {
      return response(false, null, "Classroom not found.", "ROOM_NOT_FOUND");
    }
    const room = roomSnap.data();
    if (room.status === "Under Maintenance" || room.underMaintenance === true) {
      return response(false, null, "Classroom is under maintenance.", "UNDER_MAINTENANCE");
    }
    if (studentCount > room.capacity) {
      return response(
        false,
        null,
        `Room capacity (${room.capacity}) is smaller than requested (${studentCount}).`,
        "CAPACITY_EXCEEDED"
      );
    }

    // Pre-fetch scheduled timetable for the same room & date (cancelled classes are ignored)
    const ttSnap = await getDocs(
      query(
        collection(db, "timetables"),
        where("classroomId", "==", classroomId),
        where("date", "==", date)
      )
    );
    const activeTimetableSlots = [];
    ttSnap.forEach((d) => {
      const t = d.data();
      if (t.status !== "cancelled" && t.status !== "completed") {
        activeTimetableSlots.push({
          startTime: t.startTime,
          endTime: t.endTime,
          subject: t.subject
        });
      }
    });

    for (const slot of activeTimetableSlots) {
      if (intervalsOverlap(reqStart, reqEnd, slot.startTime, slot.endTime)) {
        return response(
          false,
          null,
          `Conflicts with scheduled class "${slot.subject}" (${slot.startTime}–${slot.endTime}).`,
          "TIMETABLE_CONFLICT"
        );
      }
    }

    // Atomic transaction using classroom_locks/{classroomId}_{date}
    const lockRef = getLockDocRef(classroomId, date);
    const newBookingRef = doc(collection(db, "bookings"));

    const result = await runTransaction(db, async (transaction) => {
      const lockSnap = await transaction.get(lockRef);
      const existingSlots = lockSnap.exists() ? lockSnap.data().slots || [] : [];

      for (const s of existingSlots) {
        if (!ACTIVE_SLOT_STATUSES.includes(s.status)) continue;
        if (intervalsOverlap(reqStart, reqEnd, s.startTime, s.endTime)) {
          throw new Error(
            `CONFLICT: Room already booked from ${s.startTime} to ${s.endTime}.`
          );
        }
      }

      const bookingDoc = {
        bookingId: newBookingRef.id,
        userId: profile.uid,
        assignedRepId,
        department,
        classroomId,
        date,
        startTime,
        endTime,
        effectiveEndTime: endTime,
        purpose: purpose || "",
        studentCount: Number(studentCount) || 0,
        status: "confirmed",
        extensionCount: 0,
        actualCompletionTime: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      const updatedSlots = [
        ...existingSlots,
        {
          bookingId: newBookingRef.id,
          startTime,
          endTime,
          status: "confirmed"
        }
      ];

      transaction.set(newBookingRef, bookingDoc);
      transaction.set(
        lockRef,
        { classroomId, date, slots: updatedSlots, updatedAt: serverTimestamp() },
        { merge: true }
      );

      return bookingDoc;
    });

    return response(true, result);
  } catch (err) {
    const code = err.message.startsWith("CONFLICT:") ? "BOOKING_CONFLICT" : "CREATE_BOOKING_ERROR";
    return response(false, null, err.message, code);
  }
}

/**
 * Cancel a booking and release its time slot atomically.
 */
export async function cancelBooking(bookingId, reason = "") {
  try {
    const profile = await getCurrentUserProfile();
    const bookingRef = doc(db, "bookings", bookingId);

    const result = await runTransaction(db, async (transaction) => {
      const bookingSnap = await transaction.get(bookingRef);
      if (!bookingSnap.exists()) {
        throw new Error("NOT_FOUND: Booking does not exist.");
      }
      const booking = bookingSnap.data();

      const allowedRoles = ["admin", "hod", "coordinator"];
      if (booking.userId !== profile.uid && !allowedRoles.includes(profile.role)) {
        throw new Error("UNAUTHORIZED: You cannot cancel this booking.");
      }

      if (booking.status === "cancelled" || booking.status === "completed") {
        throw new Error(`INVALID_STATE: Booking is already ${booking.status}.`);
      }

      const lockRef = getLockDocRef(booking.classroomId, booking.date);
      const lockSnap = await transaction.get(lockRef);

      transaction.update(bookingRef, {
        status: "cancelled",
        cancelReason: reason,
        updatedAt: serverTimestamp()
      });

      if (lockSnap.exists()) {
        const slots = (lockSnap.data().slots || []).map((s) =>
          s.bookingId === bookingId ? { ...s, status: "cancelled" } : s
        );
        transaction.update(lockRef, { slots, updatedAt: serverTimestamp() });
      }

      return { bookingId, status: "cancelled" };
    });

    return response(true, result);
  } catch (err) {
    return response(false, null, err.message, "CANCEL_BOOKING_ERROR");
  }
}

/**
 * Request an extra class time extension (e.g., +30 minutes).
 * Automatically calculates maximum available extension before the next booking.
 *
 * @param {string} bookingId
 * @param {number} requestedMinutes
 * @param {boolean} allowShorter - Whether a partial extension is acceptable if full isn't free
 * @param {string} reason
 */
export async function requestExtension(
  bookingId,
  requestedMinutes,
  allowShorter = true,
  reason = ""
) {
  try {
    const profile = await getCurrentUserProfile();
    const staffRoles = ["faculty", "hod", "coordinator", "admin", "lab_incharge"];
    if (!staffRoles.includes(profile.role)) {
      return response(false, null, "Only authorized staff can request extensions.", "UNAUTHORIZED");
    }

    const reqMins = Number(requestedMinutes);
    if (!Number.isFinite(reqMins) || reqMins <= 0 || reqMins > 180) {
      return response(false, null, "Requested extension must be between 1 and 180 minutes.", "INVALID_EXTENSION");
    }

    const bookingSnap = await getDoc(doc(db, "bookings", bookingId));
    if (!bookingSnap.exists()) {
      return response(false, null, "Booking not found.", "NOT_FOUND");
    }
    const booking = bookingSnap.data();

    if (booking.userId !== profile.uid && profile.role !== "admin") {
      return response(false, null, "Not authorized for this booking.", "UNAUTHORIZED");
    }

    const eligibleStatuses = ["confirmed", "occupied", "extension_approved", "waiting_completion_confirmation"];
    if (!eligibleStatuses.includes(booking.status)) {
      return response(false, null, `Booking in status "${booking.status}" is not eligible for extension.`, "NOT_ELIGIBLE");
    }

    const currentEndStr = booking.effectiveEndTime || booking.endTime;
    const currentEndMin = timeToMinutes(currentEndStr);

    // Find earliest next booking/timetable on the same room & date after currentEndMin
    const lockSnap = await getDoc(getLockDocRef(booking.classroomId, booking.date));
    const slots = lockSnap.exists() ? lockSnap.data().slots || [] : [];

    let earliestNextStartMin = 1439; // End of day (23:59)
    let blockingBookingId = null;

    for (const s of slots) {
      if (s.bookingId === bookingId) continue;
      if (!ACTIVE_SLOT_STATUSES.includes(s.status)) continue;
      const sStart = timeToMinutes(s.startTime);
      if (sStart >= currentEndMin && sStart < earliestNextStartMin) {
        earliestNextStartMin = sStart;
        blockingBookingId = s.bookingId;
      }
    }

    const maxAvailableMinutes = Math.max(0, earliestNextStartMin - currentEndMin);

    if (maxAvailableMinutes === 0) {
      return response(
        false,
        { maxAvailableMinutes: 0, blockingBookingId },
        "No extension available: another booking starts immediately.",
        "EXTENSION_CONFLICT"
      );
    }

    const grantedMinutes =
      maxAvailableMinutes >= reqMins
        ? reqMins
        : allowShorter
        ? maxAvailableMinutes
        : 0;

    if (grantedMinutes === 0) {
      return response(
        false,
        { maxAvailableMinutes, blockingBookingId },
        `Requested ${reqMins} min conflicts with next booking. Maximum available is ${maxAvailableMinutes} min.`,
        "EXTENSION_CONFLICT"
      );
    }

    const proposedEndTime = minutesToTime(currentEndMin + grantedMinutes);
    const extRef = doc(collection(db, "extension_requests"));

    await runTransaction(db, async (transaction) => {
      transaction.set(extRef, {
        requestId: extRef.id,
        bookingId,
        classroomId: booking.classroomId,
        date: booking.date,
        requestedBy: profile.uid,
        requestedMinutes: reqMins,
        maxAvailableMinutes,
        approvedMinutes: grantedMinutes,
        previousEndTime: currentEndStr,
        proposedEndTime,
        allowShorter,
        reason,
        status: "extension_requested",
        createdAt: serverTimestamp()
      });

      transaction.update(doc(db, "bookings", bookingId), {
        status: "extension_requested",
        pendingExtensionId: extRef.id,
        updatedAt: serverTimestamp()
      });
    });

    return response(true, {
      requestId: extRef.id,
      requestedMinutes: reqMins,
      maxAvailableMinutes,
      proposedEndTime,
      partialAvailable: grantedMinutes < reqMins,
      status: "extension_requested"
    });
  } catch (err) {
    return response(false, null, err.message, "REQUEST_EXTENSION_ERROR");
  }
}

/**
 * Approve an extension request inside a Firestore transaction.
 * Re-checks for conflicts atomically so no confirmed booking is ever overwritten.
 */
export async function approveExtension(requestId) {
  try {
    const profile = await getCurrentUserProfile();
    const approverRoles = ["admin", "hod", "coordinator", "faculty"];
    if (!approverRoles.includes(profile.role)) {
      return response(false, null, "Not authorized to approve extensions.", "UNAUTHORIZED");
    }

    const extRef = doc(db, "extension_requests", requestId);

    const result = await runTransaction(db, async (transaction) => {
      const extSnap = await transaction.get(extRef);
      if (!extSnap.exists()) throw new Error("NOT_FOUND: Extension request not found.");
      const ext = extSnap.data();
      if (ext.status !== "extension_requested") {
        throw new Error(`INVALID_STATE: Extension request is already ${ext.status}.`);
      }

      const bookingRef = doc(db, "bookings", ext.bookingId);
      const bookingSnap = await transaction.get(bookingRef);
      if (!bookingSnap.exists()) throw new Error("NOT_FOUND: Booking not found.");
      const booking = bookingSnap.data();

      const lockRef = getLockDocRef(booking.classroomId, booking.date);
      const lockSnap = await transaction.get(lockRef);
      const slots = lockSnap.exists() ? lockSnap.data().slots || [] : [];

      const currentEndMin = timeToMinutes(booking.effectiveEndTime || booking.endTime);
      const newEndMin = timeToMinutes(ext.proposedEndTime);

      // Re-validate no overlap against ALL other confirmed/active bookings
      for (const s of slots) {
        if (s.bookingId === ext.bookingId) continue;
        if (!ACTIVE_SLOT_STATUSES.includes(s.status)) continue;
        if (intervalsOverlap(currentEndMin, newEndMin, s.startTime, s.endTime)) {
          throw new Error(
            `CONFLICT: Overlaps with booking ${s.bookingId} (${s.startTime}–${s.endTime}).`
          );
        }
      }

      const updatedSlots = slots.map((s) =>
        s.bookingId === ext.bookingId
          ? { ...s, endTime: ext.proposedEndTime, status: "extension_approved" }
          : s
      );

      transaction.update(extRef, {
        status: "extension_approved",
        approvedBy: profile.uid,
        approvedAt: serverTimestamp()
      });

      transaction.update(bookingRef, {
        effectiveEndTime: ext.proposedEndTime,
        status: "extension_approved",
        extensionCount: (booking.extensionCount || 0) + 1,
        pendingExtensionId: null,
        updatedAt: serverTimestamp()
      });

      transaction.set(
        lockRef,
        { classroomId: booking.classroomId, date: booking.date, slots: updatedSlots, updatedAt: serverTimestamp() },
        { merge: true }
      );

      // Notify affected user
      const notifRef = doc(collection(db, "notifications"));
      transaction.set(notifRef, {
        recipientUserId: booking.userId,
        type: "EXTENSION_APPROVED",
        title: "Class Extension Approved",
        message: `Room ${booking.classroomId} extended until ${ext.proposedEndTime}.`,
        bookingId: ext.bookingId,
        classroomId: booking.classroomId,
        read: false,
        createdAt: serverTimestamp()
      });

      return {
        requestId,
        bookingId: ext.bookingId,
        newEffectiveEndTime: ext.proposedEndTime,
        status: "extension_approved"
      };
    });

    return response(true, result);
  } catch (err) {
    return response(false, null, err.message, "APPROVE_EXTENSION_ERROR");
  }
}

/**
 * Reject an extension request and restore booking status to occupied/confirmed.
 */
export async function rejectExtension(requestId, reason = "") {
  try {
    const profile = await getCurrentUserProfile();
    const extRef = doc(db, "extension_requests", requestId);

    const result = await runTransaction(db, async (transaction) => {
      const extSnap = await transaction.get(extRef);
      if (!extSnap.exists()) throw new Error("NOT_FOUND: Extension request not found.");
      const ext = extSnap.data();

      transaction.update(extRef, {
        status: "extension_rejected",
        rejectedBy: profile.uid,
        rejectReason: reason,
        rejectedAt: serverTimestamp()
      });

      transaction.update(doc(db, "bookings", ext.bookingId), {
        status: "occupied",
        pendingExtensionId: null,
        updatedAt: serverTimestamp()
      });

      const notifRef = doc(collection(db, "notifications"));
      transaction.set(notifRef, {
        recipientUserId: ext.requestedBy,
        type: "EXTENSION_REJECTED",
        title: "Class Extension Rejected",
        message: reason || `Extension request for room ${ext.classroomId} was rejected.`,
        bookingId: ext.bookingId,
        classroomId: ext.classroomId,
        read: false,
        createdAt: serverTimestamp()
      });

      return { requestId, status: "extension_rejected" };
    });

    return response(true, result);
  } catch (err) {
    return response(false, null, err.message, "REJECT_EXTENSION_ERROR");
  }
}

/**
 * Mark a class as completed and release the classroom slot.
 * Only authorized staff or the assigned student representative can call this.
 */
export async function completeClass(bookingId) {
  try {
    const profile = await getCurrentUserProfile();
    const bookingRef = doc(db, "bookings", bookingId);

    const result = await runTransaction(db, async (transaction) => {
      const bookingSnap = await transaction.get(bookingRef);
      if (!bookingSnap.exists()) throw new Error("NOT_FOUND: Booking not found.");
      const booking = bookingSnap.data();

      const isOwner = booking.userId === profile.uid;
      const isAssignedRep = booking.assignedRepId && booking.assignedRepId === profile.uid;
      const isAdmin = ["admin", "hod"].includes(profile.role);

      if (!isOwner && !isAssignedRep && !isAdmin) {
        throw new Error("UNAUTHORIZED: Only booking staff or assigned rep can complete the class.");
      }

      const now = new Date();
      const actualCompletionTime = now.toISOString();

      const lockRef = getLockDocRef(booking.classroomId, booking.date);
      const lockSnap = await transaction.get(lockRef);

      transaction.update(bookingRef, {
        status: "completed",
        actualCompletionTime,
        completedBy: profile.uid,
        updatedAt: serverTimestamp()
      });

      if (lockSnap.exists()) {
        const slots = (lockSnap.data().slots || []).map((s) =>
          s.bookingId === bookingId ? { ...s, status: "completed" } : s
        );
        transaction.update(lockRef, { slots, updatedAt: serverTimestamp() });
      }

      return { bookingId, status: "completed", actualCompletionTime };
    });

    return response(true, result);
  } catch (err) {
    return response(false, null, err.message, "COMPLETE_CLASS_ERROR");
  }
}

/**
 * Fetch upcoming bookings for a user, department, or classroom.
 */
export async function getUpcomingBookings({ userId = null, classroomId = null, department = null, fromDate = null } = {}) {
  try {
    const minDate = fromDate || new Date().toISOString().split("T")[0];
    const constraints = [where("date", ">=", minDate)];

    if (userId) constraints.push(where("userId", "==", userId));
    if (classroomId) constraints.push(where("classroomId", "==", classroomId));
    if (department) constraints.push(where("department", "==", department));

    const snap = await getDocs(query(collection(db, "bookings"), ...constraints, orderBy("date", "asc")));
    const bookings = [];
    snap.forEach((docSnap) => {
      bookings.push({ id: docSnap.id, ...docSnap.data() });
    });

    return response(true, bookings);
  } catch (err) {
    return response(false, null, err.message, "GET_UPCOMING_BOOKINGS_ERROR");
  }
}