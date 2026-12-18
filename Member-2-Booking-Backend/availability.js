/**
 * Member-2-Booking-Backend/availability.js
 * Handles overlap detection, classroom occupancy calculation, and availability search.
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  serverTimestamp,
  addDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Shared Firebase instance from Member 3 (update path if needed)
import { db } from "../Member-3-Maintenance-Backend/firebase.js";

/**
 * Standardized API response helper
 */
export function response(ok, data = null, error = null, code = null) {
  return { ok, data, error, code };
}

/**
 * Convert "HH:MM" (24-hour) to minutes since midnight.
 */
export function timeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== "string" || !timeStr.includes(":")) {
    throw new Error(`Invalid time format: ${timeStr}. Expected "HH:MM".`);
  }
  const [hours, minutes] = timeStr.split(":").map(Number);
  if (
    Number.isNaN(hours) ||
    Number.isNaN(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    throw new Error(`Out-of-range time: ${timeStr}`);
  }
  return hours * 60 + minutes;
}

/**
 * Convert minutes since midnight back to "HH:MM".
 */
export function minutesToTime(totalMinutes) {
  const clamped = Math.min(Math.max(0, totalMinutes), 1439);
  const h = String(Math.floor(clamped / 60)).padStart(2, "0");
  const m = String(clamped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

/**
 * Returns true if [startA, endA) overlaps with [startB, endB).
 * Adjacent slots (e.g., 10:00-11:00 and 11:00-12:00) do NOT overlap.
 */
export function intervalsOverlap(startA, endA, startB, endB) {
  const a1 = typeof startA === "string" ? timeToMinutes(startA) : startA;
  const a2 = typeof endA === "string" ? timeToMinutes(endA) : endA;
  const b1 = typeof startB === "string" ? timeToMinutes(startB) : startB;
  const b2 = typeof endB === "string" ? timeToMinutes(endB) : endB;
  return a1 < b2 && b1 < a2;
}

/**
 * Get the current date ("YYYY-MM-DD") and time ("HH:MM") in local time.
 */
export function getNowDateTime() {
  const now = new Date();
  const date = now.toISOString().split("T")[0];
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  return { date, time: `${hours}:${minutes}` };
}

/**
 * Check if a classroom is available for a given date and time slot.
 * Considers: maintenance status, confirmed/occupied bookings, and active timetables.
 *
 * @param {string} classroomId
 * @param {string} date - "YYYY-MM-DD"
 * @param {string} startTime - "HH:MM"
 * @param {string} endTime - "HH:MM"
 * @param {object} [options] - { excludeBookingId?: string }
 */
export async function checkAvailability(
  classroomId,
  date,
  startTime,
  endTime,
  options = {}
) {
  try {
    const reqStart = timeToMinutes(startTime);
    const reqEnd = timeToMinutes(endTime);
    if (reqEnd <= reqStart) {
      return response(false, null, "End time must be after start time.", "INVALID_TIME_RANGE");
    }

    // 1. Check classroom existence & maintenance status
    const roomSnap = await getDoc(doc(db, "classrooms", classroomId));
    if (!roomSnap.exists()) {
      return response(false, null, "Classroom not found.", "ROOM_NOT_FOUND");
    }
    const room = roomSnap.data();
    if (room.status === "Under Maintenance" || room.underMaintenance === true) {
      return response(
        true,
        { available: false, reason: "Under Maintenance", conflicts: [] },
        null,
        "UNDER_MAINTENANCE"
      );
    }

    const conflicts = [];

    // 2. Check existing active bookings on that date
    const activeBookingStatuses = [
      "confirmed",
      "occupied",
      "extension_requested",
      "extension_approved",
      "waiting_completion_confirmation"
    ];

    const bookingsSnap = await getDocs(
      query(
        collection(db, "bookings"),
        where("classroomId", "==", classroomId),
        where("date", "==", date)
      )
    );

    bookingsSnap.forEach((docSnap) => {
      const b = docSnap.data();
      if (docSnap.id === options.excludeBookingId) return;
      if (!activeBookingStatuses.includes(b.status)) return;

      const effectiveEnd = b.effectiveEndTime || b.endTime;
      if (intervalsOverlap(reqStart, reqEnd, b.startTime, effectiveEnd)) {
        conflicts.push({
          type: "booking",
          id: docSnap.id,
          startTime: b.startTime,
          endTime: effectiveEnd,
          status: b.status,
          purpose: b.purpose || "Booked"
        });
      }
    });

    // 3. Check scheduled timetables for that day (unless cancelled)
    const timetableSnap = await getDocs(
      query(
        collection(db, "timetables"),
        where("classroomId", "==", classroomId),
        where("date", "==", date)
      )
    );

    timetableSnap.forEach((docSnap) => {
      const t = docSnap.data();
      if (t.status === "cancelled" || t.status === "completed") return;
      if (intervalsOverlap(reqStart, reqEnd, t.startTime, t.endTime)) {
        conflicts.push({
          type: "timetable",
          id: docSnap.id,
          startTime: t.startTime,
          endTime: t.endTime,
          subject: t.subject || "Scheduled Class"
        });
      }
    });

    return response(true, {
      available: conflicts.length === 0,
      reason: conflicts.length === 0 ? "Available" : "Conflict detected",
      conflicts
    });
  } catch (err) {
    return response(false, null, err.message, "CHECK_AVAILABILITY_ERROR");
  }
}

/**
 * Compute live status of a classroom at a given date & time.
 * Does NOT auto-release an overdue class; marks it as 'waiting_completion_confirmation'
 * and optionally triggers a reminder notification.
 */
export async function getClassroomStatus(classroomId, date = null, time = null) {
  try {
    const now = getNowDateTime();
    const targetDate = date || now.date;
    const targetTime = time || now.time;
    const targetMin = timeToMinutes(targetTime);

    const roomSnap = await getDoc(doc(db, "classrooms", classroomId));
    if (!roomSnap.exists()) {
      return response(false, null, "Classroom not found.", "ROOM_NOT_FOUND");
    }
    const room = { id: roomSnap.id, ...roomSnap.data() };

    if (room.status === "Under Maintenance" || room.underMaintenance === true) {
      return response(true, {
        classroomId,
        status: "Under Maintenance",
        color: "Orange",
        activeBooking: null,
        activeTimetable: null
      });
    }

    // Check bookings for target date
    const bookingsSnap = await getDocs(
      query(
        collection(db, "bookings"),
        where("classroomId", "==", classroomId),
        where("date", "==", targetDate)
      )
    );

    let activeBooking = null;
    let overdueUnconfirmed = null;

    bookingsSnap.forEach((docSnap) => {
      const b = { id: docSnap.id, ...docSnap.data() };
      const effectiveEnd = b.effectiveEndTime || b.endTime;
      const bStart = timeToMinutes(b.startTime);
      const bEnd = timeToMinutes(effectiveEnd);

      const liveStatuses = [
        "confirmed",
        "occupied",
        "extension_requested",
        "extension_approved",
        "waiting_completion_confirmation"
      ];
      if (!liveStatuses.includes(b.status)) return;

      if (targetMin >= bStart && targetMin < bEnd) {
        activeBooking = b;
      } else if (targetMin >= bEnd && b.status !== "completed" && b.status !== "cancelled") {
        // Class end time passed, but no completion confirmation received
        overdueUnconfirmed = b;
      }
    });

    if (activeBooking) {
      const isOccupied =
        activeBooking.status === "occupied" ||
        activeBooking.status === "extension_approved" ||
        activeBooking.status === "extension_requested";
      return response(true, {
        classroomId,
        status: isOccupied ? "Occupied" : "Booked",
        occupancyState: activeBooking.status,
        color: isOccupied ? "Red" : "Blue",
        activeBooking,
        activeTimetable: null
      });
    }

    if (overdueUnconfirmed) {
      return response(true, {
        classroomId,
        status: "Occupied",
        occupancyState: "waiting_completion_confirmation",
        color: "Red",
        reminderNeeded: true,
        activeBooking: overdueUnconfirmed,
        activeTimetable: null
      });
    }

    // Check timetable
    const timetableSnap = await getDocs(
      query(
        collection(db, "timetables"),
        where("classroomId", "==", classroomId),
        where("date", "==", targetDate)
      )
    );

    let activeTimetable = null;
    let cancelledTimetable = null;

    timetableSnap.forEach((docSnap) => {
      const t = { id: docSnap.id, ...docSnap.data() };
      const tStart = timeToMinutes(t.startTime);
      const tEnd = timeToMinutes(t.endTime);
      if (targetMin >= tStart && targetMin < tEnd) {
        if (t.status === "cancelled") cancelledTimetable = t;
        else if (t.status !== "completed") activeTimetable = t;
      }
    });

    if (activeTimetable) {
      return response(true, {
        classroomId,
        status: "Occupied",
        color: "Red",
        activeBooking: null,
        activeTimetable
      });
    }

    if (cancelledTimetable) {
      return response(true, {
        classroomId,
        status: "Class Cancelled",
        color: "Yellow",
        activeBooking: null,
        activeTimetable: cancelledTimetable
      });
    }

    return response(true, {
      classroomId,
      status: "Available",
      color: "Green",
      activeBooking: null,
      activeTimetable: null
    });
  } catch (err) {
    return response(false, null, err.message, "GET_CLASSROOM_STATUS_ERROR");
  }
}

/**
 * Search available classrooms matching capacity and facility filters.
 */
export async function searchAvailableClassrooms(filters) {
  try {
    const {
      date,
      startTime,
      endTime,
      minCapacity = 0,
      building = null,
      floor = null,
      projector = false,
      smartBoard = false,
      computers = false,
      ac = false
    } = filters;

    const roomsSnap = await getDocs(collection(db, "classrooms"));
    const candidates = [];

    roomsSnap.forEach((docSnap) => {
      const r = { id: docSnap.id, ...docSnap.data() };
      if (r.capacity < minCapacity) return;
      if (building && r.building !== building) return;
      if (floor !== null && r.floor !== floor) return;
      if (projector && !r.facilities?.projector) return;
      if (smartBoard && !r.facilities?.smartBoard) return;
      if (computers && !r.facilities?.computers) return;
      if (ac && !r.facilities?.ac) return;
      candidates.push(r);
    });

    const availableRooms = [];
    for (const room of candidates) {
      const avail = await checkAvailability(room.id, date, startTime, endTime);
      if (avail.ok && avail.data.available) {
        availableRooms.push(room);
      }
    }

    return response(true, availableRooms);
  } catch (err) {
    return response(false, null, err.message, "SEARCH_ROOMS_ERROR");
  }
}

/**
 * Helper to create a notification document for overdue class completion confirmation.
 */
export async function triggerCompletionReminder(booking) {
  try {
    await addDoc(collection(db, "notifications"), {
      recipientUserId: booking.userId,
      type: "COMPLETION_REMINDER",
      title: "Class Completion Confirmation Required",
      message: `Room ${booking.classroomId} booking ended at ${
        booking.effectiveEndTime || booking.endTime
      }. Please confirm class completion or request an extension.`,
      bookingId: booking.id,
      classroomId: booking.classroomId,
      read: false,
      createdAt: serverTimestamp()
    });
    return response(true, { reminded: true });
  } catch (err) {
    return response(false, null, err.message, "REMINDER_ERROR");
  }
}