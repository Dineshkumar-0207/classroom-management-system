// Run: npm test   (from the Member-3-Maintenance-Backend folder; no Firebase needed)
import test from "node:test";
import assert from "node:assert/strict";
import {
  canReopen,
  canTransition,
  isBlocking,
  sanitizeFileName,
  statusAfterReopen,
  validateImageFile,
  validateImageFiles,
  validateReportInput,
} from "../validators.js";
import { IMAGE_RULES, ROLES, STATUS } from "../constants.js";

const goodReport = () => ({
  department: "CT",
  building: "Block A",
  floor: 2,
  classroomId: "A-204",
  category: "projector",
  description: "Projector shows no display, cable looks damaged.",
});
const img = (over = {}) => ({ name: "photo.jpg", type: "image/jpeg", size: 200_000, ...over });

// ---------------------------------------------------------------- invalid reports
test("valid report passes and gets defaults (Medium priority, title from category)", () => {
  const r = validateReportInput(goodReport());
  assert.equal(r.valid, true);
  assert.equal(r.clean.priority, "Medium");
  assert.equal(r.clean.title, "Projector");
  assert.equal(r.clean.floor, "2");
});

test("ground floor (0) is accepted", () => {
  assert.equal(validateReportInput({ ...goodReport(), floor: 0 }).valid, true);
});

test("empty report returns an error for every required field", () => {
  const r = validateReportInput({});
  assert.equal(r.valid, false);
  for (const f of ["department", "building", "floor", "location", "category", "description"]) {
    assert.ok(r.errors[f], `expected error for ${f}`);
  }
});

test("too-short and too-long descriptions are rejected", () => {
  assert.ok(validateReportInput({ ...goodReport(), description: "broken" }).errors.description);
  assert.ok(validateReportInput({ ...goodReport(), description: "x".repeat(1001) }).errors.description);
});

test("unknown category and unknown priority are rejected", () => {
  assert.ok(validateReportInput({ ...goodReport(), category: "ghosts" }).errors.category);
  assert.ok(validateReportInput({ ...goodReport(), priority: "Critical" }).errors.priority);
});

test("a facility (e.g. lift) with no classroom is a valid location", () => {
  const r = validateReportInput({ ...goodReport(), classroomId: "", facilityId: "LIFT-1", facilityType: "lift", category: "lift" });
  assert.equal(r.valid, true);
  assert.equal(r.clean.classroomId, null);
});

test("whitespace-only fields count as empty", () => {
  assert.ok(validateReportInput({ ...goodReport(), department: "   " }).errors.department);
});

// ---------------------------------------------------------------- image validation
test("valid JPG/PNG/WebP files pass", () => {
  for (const type of IMAGE_RULES.allowedTypes) assert.equal(validateImageFile(img({ type })).valid, true);
});

test("PDF, GIF and executables are rejected", () => {
  for (const type of ["application/pdf", "image/gif", "application/x-msdownload"]) {
    assert.equal(validateImageFile(img({ type })).valid, false);
  }
});

test("empty and oversized files are rejected", () => {
  assert.equal(validateImageFile(img({ size: 0 })).valid, false);
  assert.equal(validateImageFile(img({ size: IMAGE_RULES.maxBytes + 1 })).valid, false);
  assert.equal(validateImageFile(img({ size: IMAGE_RULES.maxBytes })).valid, true);
});

test("more than 5 images is rejected; error lists the bad file by index", () => {
  assert.equal(validateImageFiles(Array.from({ length: 6 }, () => img())).valid, false);
  const r = validateImageFiles([img(), img({ type: "application/pdf", name: "x.pdf" })]);
  assert.equal(r.valid, false);
  assert.equal(r.errors[0].index, 1);
});

test("null / missing file does not crash", () => {
  assert.equal(validateImageFile(null).valid, false);
  assert.equal(validateImageFiles(undefined).valid, true);
});

test("file names are made storage-safe", () => {
  assert.equal(sanitizeFileName("my photo (1)/../x.jpg").includes("/"), false);
  assert.match(sanitizeFileName("a b.jpg"), /^[a-zA-Z0-9._-]+$/);
  assert.equal(sanitizeFileName(""), "image");
});

// ---------------------------------------------------------------- status transitions
const staff = { role: ROLES.MAINTENANCE_STAFF, isAssignee: true };

test("assigned staff can start work and resolve", () => {
  assert.equal(canTransition(STATUS.ASSIGNED, STATUS.IN_PROGRESS, staff).allowed, true);
  assert.equal(canTransition(STATUS.IN_PROGRESS, STATUS.RESOLVED, staff).allowed, true);
});

test("staff who are NOT assigned cannot update the task", () => {
  const other = { role: ROLES.MAINTENANCE_STAFF, isAssignee: false };
  assert.equal(canTransition(STATUS.ASSIGNED, STATUS.IN_PROGRESS, other).allowed, false);
});

test("students cannot start, resolve or close; only reporter/admin can verify", () => {
  const student = { role: ROLES.STUDENT, isReporter: false };
  assert.equal(canTransition(STATUS.ASSIGNED, STATUS.IN_PROGRESS, student).allowed, false);
  assert.equal(canTransition(STATUS.IN_PROGRESS, STATUS.RESOLVED, student).allowed, false);
  assert.equal(canTransition(STATUS.RESOLVED, STATUS.VERIFIED, student).allowed, false);
  assert.equal(canTransition(STATUS.RESOLVED, STATUS.VERIFIED, { role: ROLES.STUDENT, isReporter: true }).allowed, true);
  assert.equal(canTransition(STATUS.RESOLVED, STATUS.VERIFIED, { role: ROLES.ADMIN }).allowed, true);
});

test("only admin can close a verified report", () => {
  assert.equal(canTransition(STATUS.VERIFIED, STATUS.CLOSED, { role: ROLES.ADMIN }).allowed, true);
  assert.equal(canTransition(STATUS.VERIFIED, STATUS.CLOSED, { role: ROLES.STUDENT, isReporter: true }).allowed, false);
});

test("states cannot be skipped or run backwards", () => {
  assert.equal(canTransition(STATUS.ASSIGNED, STATUS.RESOLVED, staff).allowed, false);
  assert.equal(canTransition(STATUS.REPORTED, STATUS.IN_PROGRESS, { role: ROLES.ADMIN }).allowed, false);
  assert.equal(canTransition(STATUS.CLOSED, STATUS.IN_PROGRESS, { role: ROLES.ADMIN }).allowed, false);
});

test("assigning and reopening are refused here and point to the right function", () => {
  assert.match(canTransition(STATUS.REPORTED, STATUS.ASSIGNED, { role: ROLES.ADMIN }).reason, /assignMaintenanceStaff/);
  assert.match(canTransition(STATUS.RESOLVED, STATUS.REPORTED, { role: ROLES.ADMIN }).reason, /reopenMaintenanceReport/);
});

// ---------------------------------------------------------------- reopening
test("reporter and admin can reopen finished reports", () => {
  for (const s of [STATUS.RESOLVED, STATUS.VERIFIED, STATUS.CLOSED]) {
    assert.equal(canReopen(s, { role: ROLES.STUDENT, isReporter: true }).allowed, true);
    assert.equal(canReopen(s, { role: ROLES.ADMIN }).allowed, true);
  }
});

test("open reports cannot be reopened; strangers cannot reopen", () => {
  assert.equal(canReopen(STATUS.IN_PROGRESS, { role: ROLES.ADMIN }).allowed, false);
  assert.equal(canReopen(STATUS.RESOLVED, { role: ROLES.STUDENT, isReporter: false }).allowed, false);
  assert.equal(canReopen(STATUS.RESOLVED, { role: ROLES.MAINTENANCE_STAFF, isAssignee: true }).allowed, false);
});

test("a reopened report returns to its staff member, or to Reported if none", () => {
  assert.equal(statusAfterReopen({ assignedTo: "staff1" }), STATUS.ASSIGNED);
  assert.equal(statusAfterReopen({ assignedTo: null }), STATUS.REPORTED);
});

// ---------------------------------------------------------------- classroom blocking
test("only open High-priority classroom issues block a room", () => {
  const base = { classroomId: "A-204", priority: "High", status: STATUS.REPORTED };
  assert.equal(isBlocking(base), true);
  assert.equal(isBlocking({ ...base, status: STATUS.IN_PROGRESS }), true);
  assert.equal(isBlocking({ ...base, status: STATUS.RESOLVED }), false);
  assert.equal(isBlocking({ ...base, priority: "Medium" }), false);
  assert.equal(isBlocking({ ...base, classroomId: null }), false); // lift, restroom...
});
