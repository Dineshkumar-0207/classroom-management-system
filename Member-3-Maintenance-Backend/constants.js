/**
 * constants.js  (Member 3 - Maintenance Backend)
 *
 * Single source of truth for collection names, roles, statuses, categories
 * and limits. This file has NO Firebase imports, so it can also be used by
 * unit tests in Node and by the frontend.
 */

// ---------- Shared Firestore collections (agreed with the team) ----------
export const COLLECTIONS = {
  USERS: "users",
  CLASSROOMS: "classrooms",
  BOOKINGS: "bookings",
  TIMETABLES: "timetables",
  EXTENSION_REQUESTS: "extension_requests",
  NOTIFICATIONS: "notifications",
  MAINTENANCE_REPORTS: "maintenance_reports",
};

// Audit trail lives in a SUBCOLLECTION of each report:
// maintenance_reports/{reportId}/history/{entryId}
// (not a new top-level collection, so the shared list stays unchanged)
export const HISTORY_SUBCOLLECTION = "history";

// ---------- Roles ----------
export const ROLES = {
  ADMIN: "admin",
  HOD: "hod",
  FACULTY: "faculty",
  LAB_INCHARGE: "lab_incharge",
  LAB_ASSISTANT: "lab_assistant",
  STUDENT: "student",
  MAINTENANCE_STAFF: "maintenance_staff",
};

// Roles allowed to file a report directly as "High" priority.
// Students can only *suggest* High; an admin confirms it. This stops a
// prank report from instantly blocking a classroom.
export const TRUSTED_PRIORITY_ROLES = [
  ROLES.ADMIN,
  ROLES.HOD,
  ROLES.FACULTY,
  ROLES.LAB_INCHARGE,
  ROLES.LAB_ASSISTANT,
];

// ---------- Status lifecycle ----------
// Reported -> Assigned -> In Progress -> Resolved -> Verified -> Closed
// (a Resolved/Verified/Closed report can be re-opened)
export const STATUS = {
  REPORTED: "Reported",
  ASSIGNED: "Assigned",
  IN_PROGRESS: "In Progress",
  RESOLVED: "Resolved",
  VERIFIED: "Verified",
  CLOSED: "Closed",
};
export const STATUS_FLOW = Object.values(STATUS);
// Problem still exists
export const OPEN_STATUSES = [STATUS.REPORTED, STATUS.ASSIGNED, STATUS.IN_PROGRESS];
// Work finished
export const DONE_STATUSES = [STATUS.RESOLVED, STATUS.VERIFIED, STATUS.CLOSED];

// ---------- Priority ----------
// NOTE: the master spec mentions a 4th level "Critical"; this module's brief
// defines three. To add one, add it here + in rules (priority list) + the
// PRIORITY_RANK map. Nothing else hard-codes the list.
export const PRIORITY = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" };
export const PRIORITY_RANK = { Low: 1, Medium: 2, High: 3 };
export const PRIORITY_DESCRIPTIONS = {
  Low: "Minor inconvenience",
  Medium: "Facility partially affected",
  High: "Serious problem affecting classroom usage or safety",
};

// ---------- Categories (id -> label) ----------
export const CATEGORIES = {
  classroom_facilities: "Classroom facilities",
  lift: "Lift",
  drinking_water: "Drinking water",
  restroom: "Restroom",
  plug_points: "Plug points",
  electrical: "Electrical equipment",
  fans_lights: "Fans and lights",
  projector: "Projector",
  lab_equipment: "Laboratory equipment",
  furniture: "Furniture",
  ac: "Air conditioning",
  network: "Network / Wi-Fi",
  water_leakage: "Water leakage",
  cleaning: "Cleaning and sanitation",
};

export const FACILITY_TYPES = [
  "classroom",
  "laboratory",
  "lift",
  "restroom",
  "drinking_water",
  "corridor",
  "other",
];

// ---------- Validation limits ----------
export const IMAGE_RULES = {
  maxFiles: 5,
  maxBytes: 5 * 1024 * 1024, // 5 MB each
  allowedTypes: ["image/jpeg", "image/png", "image/webp"],
};
export const REPORT_RULES = {
  descriptionMin: 10,
  descriptionMax: 1000,
  titleMax: 100,
  noteMin: 5,
};

// ---------- Notification types ----------
export const NOTIFICATION_TYPES = {
  REPORT_SUBMITTED: "report_submitted",
  STAFF_ASSIGNED: "staff_assigned",
  STATUS_UPDATED: "status_updated",
  ISSUE_RESOLVED: "issue_resolved",
  CLASSROOM_AVAILABLE: "classroom_available",
  BOOKING_CANCELLED: "booking_cancelled",
  EXTENSION_APPROVED: "extension_approved",
  EXTENSION_REJECTED: "extension_rejected",
  BOOKING_AFFECTED: "booking_affected",
  PRIORITY_CHANGED: "priority_changed",
  REPORT_REOPENED: "report_reopened",
  EMERGENCY_ALERT: "emergency_alert",
};

// ---------- Fields we READ from Member 2's collections ----------
// These are ASSUMPTIONS. Confirm with the booking backend developer and
// change them here if their field names differ - nothing else needs editing.
export const BOOKING_FIELDS = {
  classroomId: "classroomId",
  userId: "userId",
  startTime: "startTime", // Firestore Timestamp
  endTime: "endTime", // Firestore Timestamp
  status: "status",
};
export const ACTIVE_BOOKING_STATUSES = ["confirmed", "approved", "pending"];
export const TIMETABLE_FIELDS = { status: "status", date: "date" }; // date = "YYYY-MM-DD"
export const TIMETABLE_CANCELLED_VALUE = "cancelled";
