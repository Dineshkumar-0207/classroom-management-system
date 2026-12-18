/**
 * Member-2-Booking-Backend/timetable.js
 * Department-wise timetable CRUD, class cancellation, and CSV import.
 */

import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  updateDoc,
  query,
  where,
  writeBatch,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { db, auth } from "../Member-3-Maintenance-Backend/firebase.js";
import { response } from "./availability.js";

/**
 * Add a single timetable entry.
 * Structure: { department, year, section, subject, facultyId, classroomId, date, day, startTime, endTime }
 */
export async function addTimetableEntry(entry) {
  try {
    const docRef = await addDoc(collection(db, "timetables"), {
      ...entry,
      status: "scheduled",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return response(true, { id: docRef.id, ...entry, status: "scheduled" });
  } catch (err) {
    return response(false, null, err.message, "ADD_TIMETABLE_ERROR");
  }
}

/**
 * Fetch department-wise timetable schedule (optionally filtered by date).
 */
export async function getDepartmentTimetable(department, date = null) {
  try {
    const constraints = [where("department", "==", department)];
    if (date) constraints.push(where("date", "==", date));

    const snap = await getDocs(query(collection(db, "timetables"), ...constraints));
    const entries = [];
    snap.forEach((docSnap) => entries.push({ id: docSnap.id, ...docSnap.data() }));

    return response(true, entries);
  } catch (err) {
    return response(false, null, err.message, "GET_TIMETABLE_ERROR");
  }
}

/**
 * Cancel a scheduled class so the room becomes available for authorized booking.
 * Generates an in-app notification for the department.
 */
export async function cancelScheduledClass(timetableId, reason = "") {
  try {
    const user = auth.currentUser;
    if (!user) return response(false, null, "Authentication required.", "UNAUTHORIZED");

    const ttRef = doc(db, "timetables", timetableId);
    const snap = await getDoc(ttRef);
    if (!snap.exists()) {
      return response(false, null, "Timetable entry not found.", "NOT_FOUND");
    }
    const entry = snap.data();

    await updateDoc(ttRef, {
      status: "cancelled",
      cancelReason: reason,
      cancelledBy: user.uid,
      updatedAt: serverTimestamp()
    });

    await addDoc(collection(db, "notifications"), {
      recipientRole: "student",
      department: entry.department,
      type: "CLASS_CANCELLED",
      title: `Class Cancelled: ${entry.subject}`,
      message: `${entry.subject} in room ${entry.classroomId} on ${entry.date} (${entry.startTime}–${entry.endTime}) is cancelled. ${reason}`,
      timetableId,
      classroomId: entry.classroomId,
      read: false,
      createdAt: serverTimestamp()
    });

    return response(true, { id: timetableId, status: "cancelled" });
  } catch (err) {
    return response(false, null, err.message, "CANCEL_CLASS_ERROR");
  }
}

/**
 * Import timetable entries from a CSV string.
 * Expected header: department,year,section,subject,facultyId,classroomId,date,day,startTime,endTime
 */
export async function importTimetableCSV(csvText) {
  try {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length < 2) {
      return response(false, null, "CSV must contain a header and at least one data row.", "INVALID_CSV");
    }

    const headers = lines[0].split(",").map((h) => h.trim());
    const batch = writeBatch(db);
    let count = 0;

    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(",").map((v) => v.trim());
      if (values.length !== headers.length) continue;

      const row = {};
      headers.forEach((h, idx) => {
        row[h] = values[idx];
      });

      const docRef = doc(collection(db, "timetables"));
      batch.set(docRef, {
        ...row,
        status: "scheduled",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      count++;
    }

    await batch.commit();
    return response(true, { importedCount: count });
  } catch (err) {
    return response(false, null, err.message, "CSV_IMPORT_ERROR");
  }
}