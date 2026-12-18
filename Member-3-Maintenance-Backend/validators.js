/**
 * validators.js  (Member 3 - Maintenance Backend)
 *
 * Pure functions (no Firebase). Everything that decides "is this allowed /
 * valid?" lives here so it can be unit-tested without a database.
 */
import {
  CATEGORIES,
  FACILITY_TYPES,
  IMAGE_RULES,
  OPEN_STATUSES,
  DONE_STATUSES,
  PRIORITY,
  REPORT_RULES,
  ROLES,
  STATUS,
} from "./constants.js";

/** Error type thrown by every function in this module set. */
export class MaintenanceError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = "MaintenanceError";
    this.code = code; // e.g. "INVALID_REPORT", "FORBIDDEN", "UPLOAD_FAILED"
    this.details = details; // field errors, failed files, etc.
  }
}

const str = (v) => (typeof v === "string" ? v.trim() : "");

// ---------------------------------------------------------------------------
// Report input
// ---------------------------------------------------------------------------
/**
 * Validate and normalise the form data for a new report.
 * @returns {{valid:boolean, errors:Object, clean:Object}}
 */
export function validateReportInput(input = {}) {
  const errors = {};
  const clean = {};

  clean.department = str(input.department);
  if (!clean.department) errors.department = "Department is required.";

  clean.building = str(input.building);
  if (!clean.building) errors.building = "Building is required.";

  clean.floor = str(String(input.floor ?? "")); // floor 0 (ground) is valid
  if (!clean.floor) errors.floor = "Floor is required.";

  clean.classroomId = str(input.classroomId) || null;
  clean.facilityId = str(input.facilityId) || null;
  if (!clean.classroomId && !clean.facilityId) {
    errors.location = "Select a classroom or a facility.";
  }
  clean.classroomName = str(input.classroomName) || null;
  clean.facilityType = str(input.facilityType) || (clean.classroomId ? "classroom" : "other");
  if (!FACILITY_TYPES.includes(clean.facilityType)) {
    errors.facilityType = "Unknown facility type.";
  }

  clean.category = str(input.category);
  if (!Object.prototype.hasOwnProperty.call(CATEGORIES, clean.category)) {
    errors.category = "Choose a valid problem category.";
  }

  clean.description = str(input.description);
  if (clean.description.length < REPORT_RULES.descriptionMin) {
    errors.description = `Describe the problem in at least ${REPORT_RULES.descriptionMin} characters.`;
  } else if (clean.description.length > REPORT_RULES.descriptionMax) {
    errors.description = `Description is too long (max ${REPORT_RULES.descriptionMax} characters).`;
  }

  clean.title = str(input.title);
  if (clean.title.length > REPORT_RULES.titleMax) {
    errors.title = `Title is too long (max ${REPORT_RULES.titleMax} characters).`;
  }
  if (!clean.title && CATEGORIES[clean.category]) clean.title = CATEGORIES[clean.category];

  clean.priority = str(input.priority) || PRIORITY.MEDIUM;
  if (!Object.values(PRIORITY).includes(clean.priority)) {
    errors.priority = "Priority must be Low, Medium or High.";
  }

  return { valid: Object.keys(errors).length === 0, errors, clean };
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------
/** Validate one File/Blob-like object ({name, type, size}). */
export function validateImageFile(file) {
  if (!file || typeof file !== "object") return { valid: false, error: "No file provided." };
  if (!IMAGE_RULES.allowedTypes.includes(file.type)) {
    return { valid: false, error: "Only JPG, PNG or WebP images are allowed." };
  }
  if (!file.size || file.size <= 0) return { valid: false, error: "The file is empty." };
  if (file.size > IMAGE_RULES.maxBytes) {
    return { valid: false, error: `Image is larger than ${IMAGE_RULES.maxBytes / 1024 / 1024} MB.` };
  }
  return { valid: true, error: null };
}

/** Validate a list of files (count + each file). */
export function validateImageFiles(files = []) {
  const list = Array.from(files || []);
  const errors = [];
  if (list.length > IMAGE_RULES.maxFiles) {
    errors.push({ index: -1, name: "", error: `You can upload at most ${IMAGE_RULES.maxFiles} images.` });
  }
  list.forEach((file, index) => {
    const r = validateImageFile(file);
    if (!r.valid) errors.push({ index, name: file?.name || "", error: r.error });
  });
  return { valid: errors.length === 0, errors };
}

/** Make a file name safe for a Storage path. */
export function sanitizeFileName(name = "image") {
  const cleaned = String(name)
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .slice(-60);
  return cleaned || "image";
}

// ---------------------------------------------------------------------------
// Status transitions
// ---------------------------------------------------------------------------
/**
 * Can this actor move a report from `from` to `to`?
 * `actor` = { role, isAssignee, isReporter }
 * Assignment and reopening have their own functions, so they are refused here.
 */
export function canTransition(from, to, actor = {}) {
  const { role, isAssignee = false, isReporter = false } = actor;
  const isAdmin = role === ROLES.ADMIN;
  const staffOrAdmin = isAdmin || (role === ROLES.MAINTENANCE_STAFF && isAssignee);

  if (to === STATUS.ASSIGNED || (from === STATUS.REPORTED && to === STATUS.ASSIGNED)) {
    return { allowed: false, reason: "Use assignMaintenanceStaff() to assign a report." };
  }
  if (to === STATUS.REPORTED) {
    return { allowed: false, reason: "Use reopenMaintenanceReport() to reopen a report." };
  }

  const key = `${from}>${to}`;
  const rules = {
    [`${STATUS.ASSIGNED}>${STATUS.IN_PROGRESS}`]: () => staffOrAdmin,
    [`${STATUS.IN_PROGRESS}>${STATUS.RESOLVED}`]: () => staffOrAdmin,
    [`${STATUS.RESOLVED}>${STATUS.VERIFIED}`]: () => isAdmin || isReporter,
    [`${STATUS.VERIFIED}>${STATUS.CLOSED}`]: () => isAdmin,
  };
  if (!rules[key]) {
    return { allowed: false, reason: `A report cannot move from "${from}" to "${to}".` };
  }
  if (!rules[key]()) {
    return { allowed: false, reason: "You are not allowed to make this status change." };
  }
  return { allowed: true, reason: null };
}

/** Who may reopen, and from which statuses. */
export function canReopen(status, actor = {}) {
  if (!DONE_STATUSES.includes(status)) {
    return { allowed: false, reason: "Only resolved, verified or closed reports can be reopened." };
  }
  if (actor.role === ROLES.ADMIN || actor.isReporter) return { allowed: true, reason: null };
  return { allowed: false, reason: "Only the reporter or an administrator can reopen a report." };
}

/** Where a reopened report goes: back to its staff member if it had one. */
export function statusAfterReopen(report) {
  return report.assignedTo ? STATUS.ASSIGNED : STATUS.REPORTED;
}

/**
 * Does this report block its classroom from being booked?
 * Rule: High priority + problem still open + tied to a classroom.
 */
export function isBlocking(report) {
  return Boolean(
    report &&
      report.classroomId &&
      report.priority === PRIORITY.HIGH &&
      OPEN_STATUSES.includes(report.status)
  );
}
