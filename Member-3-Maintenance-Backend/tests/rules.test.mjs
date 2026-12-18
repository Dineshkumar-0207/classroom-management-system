// Security-rule tests. Run with the Firebase emulators:
//   npm install
//   npm run test:rules
// (needs firebase-tools installed globally: npm i -g firebase-tools, plus Java 11+)
import test, { before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, getDocs, collection, query, setDoc, updateDoc, where, serverTimestamp } from "firebase/firestore";
import { ref, uploadBytes } from "firebase/storage";

let env;
const USERS = {
  admin1: { role: "admin", name: "Admin", department: "CT" },
  stu1: { role: "student", name: "Student One", department: "CT" },
  stu2: { role: "student", name: "Student Two", department: "IT" },
  fac1: { role: "faculty", name: "Faculty", department: "CT" },
  staffA: { role: "maintenance_staff", name: "Ravi" },
  staffB: { role: "maintenance_staff", name: "Meena" },
};
const REPORT_ID = "rep1";

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-campussync",
    firestore: { rules: readFileSync(new URL("../rules/firestore.rules", import.meta.url), "utf8") },
    storage: { rules: readFileSync(new URL("../rules/storage.rules", import.meta.url), "utf8") },
  });
});
after(() => env.cleanup());

const fs = (uid) => env.authenticatedContext(uid).firestore();

/** A valid new report as written by the app. */
const newReport = (uid, over = {}) => ({
  reportId: REPORT_ID,
  reporterId: uid,
  reporterName: "x",
  department: "CT",
  building: "A",
  floor: "2",
  classroomId: "A-204",
  category: "projector",
  description: "Projector shows no display at all.",
  priority: "Medium",
  imageUrls: [],
  status: "Reported",
  assignedTo: null,
  blocksClassroom: false,
  reopenCount: 0,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...over,
});

/** Seed users and one report in a given state, bypassing rules. */
async function seed(reportOver = {}) {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [uid, data] of Object.entries(USERS)) await setDoc(doc(db, "users", uid), { ...data, active: true });
    await setDoc(doc(db, "maintenance_reports", REPORT_ID), {
      ...newReport("stu1"),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...reportOver,
    });
  });
}
beforeEach(() => seed());

// ---------------------------------------------------------------- creating reports
test("student can create their own report", async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "users/stu1"), { ...USERS.stu1, active: true }));
  await assertSucceeds(setDoc(doc(fs("stu1"), "maintenance_reports/new1"), newReport("stu1")));
});

test("student cannot file a report as someone else", async () => {
  await assertFails(setDoc(doc(fs("stu1"), "maintenance_reports/new2"), newReport("stu2")));
});

test("student cannot file High priority directly, faculty can", async () => {
  await assertFails(setDoc(doc(fs("stu1"), "maintenance_reports/new3"), newReport("stu1", { priority: "High", blocksClassroom: true })));
  await assertSucceeds(setDoc(doc(fs("fac1"), "maintenance_reports/new4"), newReport("fac1", { priority: "High", blocksClassroom: true })));
});

test("invalid reports are rejected (bad category, short description, too many images, pre-assigned)", async () => {
  const db = fs("stu1");
  await assertFails(setDoc(doc(db, "maintenance_reports/b1"), newReport("stu1", { category: "ghosts" })));
  await assertFails(setDoc(doc(db, "maintenance_reports/b2"), newReport("stu1", { description: "short" })));
  await assertFails(setDoc(doc(db, "maintenance_reports/b3"), newReport("stu1", { imageUrls: ["1", "2", "3", "4", "5", "6"] })));
  await assertFails(setDoc(doc(db, "maintenance_reports/b4"), newReport("stu1", { assignedTo: "staffA" })));
});

// ---------------------------------------------------------------- reading
test("students read their own report but not another student's", async () => {
  await assertSucceeds(getDoc(doc(fs("stu1"), "maintenance_reports", REPORT_ID)));
  await assertFails(getDoc(doc(fs("stu2"), "maintenance_reports", REPORT_ID)));
});

test("anyone signed in can see classroom-BLOCKING reports (public status) but not others", async () => {
  const q = (db) => getDocs(query(collection(db, "maintenance_reports"), where("blocksClassroom", "==", true)));
  await assertSucceeds(q(fs("stu2")));
  await assertFails(getDocs(collection(fs("stu2"), "maintenance_reports"))); // unfiltered list is not allowed
});

test("signed-out users can read nothing", async () => {
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "maintenance_reports", REPORT_ID)));
});

// ---------------------------------------------------------------- staff assignment security
test("student cannot assign staff or change priority on their own report", async () => {
  const ref = doc(fs("stu1"), "maintenance_reports", REPORT_ID);
  await assertFails(updateDoc(ref, { assignedTo: "staffA", status: "Assigned" }));
  await assertFails(updateDoc(ref, { priority: "High" }));
});

test("maintenance staff cannot assign (even to themselves)", async () => {
  await assertFails(updateDoc(doc(fs("staffA"), "maintenance_reports", REPORT_ID), { assignedTo: "staffA", status: "Assigned" }));
});

test("admin can assign staff and change priority", async () => {
  const ref = doc(fs("admin1"), "maintenance_reports", REPORT_ID);
  await assertSucceeds(updateDoc(ref, { assignedTo: "staffA", assignedToName: "Ravi", status: "Assigned", updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(ref, { priority: "High", blocksClassroom: true }));
});

// ---------------------------------------------------------------- status updates
test("assigned staff can start and resolve; cannot skip states or touch priority", async () => {
  await seed({ status: "Assigned", assignedTo: "staffA" });
  const ref = doc(fs("staffA"), "maintenance_reports", REPORT_ID);
  await assertFails(updateDoc(ref, { status: "Resolved", resolutionNote: "done", resolvedAt: serverTimestamp(), updatedAt: serverTimestamp() })); // skip
  await assertFails(updateDoc(ref, { status: "In Progress", priority: "Low", updatedAt: serverTimestamp() })); // extra field
  await assertSucceeds(updateDoc(ref, { status: "In Progress", startedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(ref, { status: "Resolved", resolvedAt: serverTimestamp(), resolutionNote: "Cable replaced", completionImageUrls: [], updatedAt: serverTimestamp() }));
});

test("a different staff member cannot update someone else's task", async () => {
  await seed({ status: "Assigned", assignedTo: "staffA" });
  await assertFails(updateDoc(doc(fs("staffB"), "maintenance_reports", REPORT_ID), { status: "In Progress", startedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

// ---------------------------------------------------------------- verify + reopen
test("reporter can verify a resolved report, and reopen it if the problem persists", async () => {
  await seed({ status: "Resolved", assignedTo: "staffA", priority: "High" });
  const ref = doc(fs("stu1"), "maintenance_reports", REPORT_ID);
  await assertSucceeds(updateDoc(ref, { status: "Verified", verifiedAt: serverTimestamp(), verifiedBy: "stu1", blocksClassroom: false, updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(ref, {
    status: "Assigned", reopenCount: 1, reopenReason: "Still flickering", reopenedAt: serverTimestamp(),
    blocksClassroom: true, affectedBookingsNotified: false, updatedAt: serverTimestamp(),
  }));
});

test("reopen must bump the counter and cannot jump to Closed or Resolved", async () => {
  await seed({ status: "Resolved", assignedTo: "staffA" });
  const ref = doc(fs("stu1"), "maintenance_reports", REPORT_ID);
  await assertFails(updateDoc(ref, { status: "Assigned", reopenCount: 0, reopenReason: "x", reopenedAt: serverTimestamp(), blocksClassroom: false, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, { status: "Closed", updatedAt: serverTimestamp() }));
});

test("another student cannot reopen or verify", async () => {
  await seed({ status: "Resolved", assignedTo: "staffA" });
  await assertFails(updateDoc(doc(fs("stu2"), "maintenance_reports", REPORT_ID), { status: "Verified", verifiedAt: serverTimestamp(), verifiedBy: "stu2", blocksClassroom: false, updatedAt: serverTimestamp() }));
});

test("reports can never be deleted", async () => {
  await assertFails(deleteDoc(doc(fs("admin1"), "maintenance_reports", REPORT_ID)));
});

// ---------------------------------------------------------------- audit history
test("history is append-only and cannot be forged for another user", async () => {
  const col = (uid) => collection(fs(uid), "maintenance_reports", REPORT_ID, "history");
  await assertSucceeds(setDoc(doc(col("admin1"), "h1"), { action: "assigned", by: "admin1", at: serverTimestamp() }));
  await assertFails(setDoc(doc(col("admin1"), "h2"), { action: "assigned", by: "stu1", at: serverTimestamp() })); // wrong `by`
  await assertFails(updateDoc(doc(col("admin1"), "h1"), { note: "edited" }));
  await assertFails(deleteDoc(doc(col("admin1"), "h1")));
  await assertFails(setDoc(doc(col("stu2"), "h3"), { action: "x", by: "stu2", at: serverTimestamp() })); // not involved
});

// ---------------------------------------------------------------- users & roles
test("self-registration cannot create an admin; users cannot promote themselves", async () => {
  await assertFails(setDoc(doc(env.authenticatedContext("newbie").firestore(), "users/newbie"), { role: "admin", name: "x" }));
  await assertSucceeds(setDoc(doc(env.authenticatedContext("newbie").firestore(), "users/newbie"), { role: "student", name: "x" }));
  await assertFails(updateDoc(doc(fs("stu1"), "users/stu1"), { role: "admin" }));
  await assertSucceeds(updateDoc(doc(fs("admin1"), "users/stu1"), { role: "faculty" }));
});

// ---------------------------------------------------------------- notifications
const note = (from, to, over = {}) => ({
  recipientId: to, type: "status_updated", title: "t", message: "m",
  relatedType: "maintenance_report", relatedId: REPORT_ID,
  read: false, createdAt: serverTimestamp(), createdBy: from, ...over,
});

test("notifications: send as yourself, read only your own, mark read only", async () => {
  await assertSucceeds(setDoc(doc(fs("admin1"), "notifications/n1"), note("admin1", "stu1")));
  await assertFails(setDoc(doc(fs("admin1"), "notifications/n2"), note("stu2", "stu1"))); // forged sender
  await assertFails(setDoc(doc(fs("admin1"), "notifications/n3"), note("admin1", "stu1", { type: "made_up" })));
  await assertSucceeds(getDoc(doc(fs("stu1"), "notifications/n1")));
  await assertFails(getDoc(doc(fs("stu2"), "notifications/n1")));
  await assertFails(updateDoc(doc(fs("stu2"), "notifications/n1"), { read: true }));
  await assertFails(updateDoc(doc(fs("stu1"), "notifications/n1"), { message: "edited" }));
  await assertSucceeds(updateDoc(doc(fs("stu1"), "notifications/n1"), { read: true, readAt: serverTimestamp() }));
});

// ---------------------------------------------------------------- storage
const png = new Uint8Array([137, 80, 78, 71]);

test("storage: only the owner can upload images (type + size checked) into their own folder", async () => {
  const st = (uid) => env.authenticatedContext(uid).storage();
  await assertSucceeds(uploadBytes(ref(st("stu1"), "maintenance/stu1/rep1/reports/a.png"), png, { contentType: "image/png" }));
  await assertFails(uploadBytes(ref(st("stu2"), "maintenance/stu1/rep1/reports/b.png"), png, { contentType: "image/png" })); // someone else's folder
  await assertFails(uploadBytes(ref(st("stu1"), "maintenance/stu1/rep1/reports/c.pdf"), png, { contentType: "application/pdf" })); // wrong type
  await assertFails(uploadBytes(ref(st("stu1"), "maintenance/stu1/rep1/reports/d.png"), new Uint8Array(6 * 1024 * 1024), { contentType: "image/png" })); // too big
});
