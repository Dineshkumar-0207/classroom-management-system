// Run: npm test   (no Firebase needed)
// Covers dashboard statistics accuracy and multiple reports for the same classroom.
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildChartConfigs,
  computeClassroomStats,
  computeDepartmentStats,
  computeReportStats,
  computeStaffWorkload,
  findRecurringIssues,
  normalizeClassroomStatus,
  toMillis,
} from "../analytics.js";

const HOUR = 3_600_000;
const NOW = new Date("2026-12-18T10:00:00Z").getTime();
const at = (hoursAgo) => new Date(NOW - hoursAgo * HOUR);

// 8 reports; three of them are for the SAME classroom (A-204)
const reports = [
  { id: "r1", department: "CT", classroomId: "A-204", category: "projector", priority: "High", status: "Reported", createdAt: at(1) },
  { id: "r2", department: "CT", classroomId: "A-204", category: "projector", priority: "Medium", status: "Assigned", assignedTo: "s1", createdAt: at(24) },
  { id: "r3", department: "CT", classroomId: "A-204", category: "projector", priority: "Low", status: "In Progress", assignedTo: "s1", createdAt: at(48) },
  { id: "r4", department: "IT", classroomId: "B-101", category: "furniture", priority: "High", status: "Resolved", assignedTo: "s2", createdAt: at(10), resolvedAt: at(6) }, // 4 h
  { id: "r5", department: "IT", classroomId: "B-102", category: "ac", priority: "Medium", status: "Verified", assignedTo: "s2", createdAt: at(30), resolvedAt: at(24) }, // 6 h
  { id: "r6", department: "CSE", facilityId: "LIFT-1", category: "lift", priority: "High", status: "Closed", assignedTo: "s1", createdAt: at(100), resolvedAt: at(90), reopenCount: 1 }, // 10 h
  { id: "r7", department: "CSE", classroomId: "C-301", category: "electrical", priority: "Low", status: "Reported", createdAt: at(5) },
  { id: "r8", department: "CT", classroomId: "A-204", category: "projector", priority: "Medium", status: "Reported", createdAt: at(2000) }, // old
];

test("headline report numbers are exact", () => {
  const s = computeReportStats(reports);
  assert.equal(s.total, 8);
  assert.equal(s.pending, 5); // r1 r2 r3 r7 r8
  assert.equal(s.unassigned, 3); // r1 r7 r8 are still "Reported"
  assert.equal(s.resolved, 3); // r4 r5 r6
  assert.equal(s.highPriority, 1); // open High: r1 only
  assert.equal(s.highPriorityTotal, 3);
  assert.equal(s.reopened, 1);
  assert.equal(s.pending + s.resolved, s.total);
});

test("breakdowns add up to the total", () => {
  const s = computeReportStats(reports);
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  assert.equal(sum(s.byStatus), 8);
  assert.equal(sum(s.byPriority), 8);
  assert.equal(sum(s.byCategory), 8);
  assert.equal(s.byCategory.projector, 4);
});

test("average resolution time uses only finished reports: (4+6+10)/3", () => {
  assert.equal(computeReportStats(reports).avgResolutionHours, 6.7);
  assert.equal(computeReportStats([reports[0]]).avgResolutionHours, null);
});

test("empty data does not crash", () => {
  const s = computeReportStats([]);
  assert.equal(s.total, 0);
  assert.equal(s.avgResolutionHours, null);
  assert.deepEqual(computeDepartmentStats([]), []);
});

test("staff workload counts pending vs completed per person (and includes idle staff)", () => {
  const staff = [
    { uid: "s1", name: "Ravi" },
    { uid: "s2", name: "Meena" },
    { uid: "s3", name: "Idle Ian" },
  ];
  const w = Object.fromEntries(computeStaffWorkload(reports, staff).map((x) => [x.uid, x]));
  assert.deepEqual([w.s1.assignedOpen, w.s1.inProgress, w.s1.completed, w.s1.pending], [1, 1, 1, 2]);
  assert.deepEqual([w.s2.pending, w.s2.completed], [0, 2]);
  assert.equal(w.s3.total, 0);
  assert.equal(computeStaffWorkload(reports, staff)[0].uid, "s1"); // busiest first
});

test("department statistics", () => {
  const d = Object.fromEntries(computeDepartmentStats(reports).map((x) => [x.department, x]));
  assert.equal(d.CT.total, 4);
  assert.equal(d.CT.open, 4);
  assert.equal(d.IT.resolved, 2);
  assert.equal(d.CSE.highPriority, 1);
  assert.equal(computeDepartmentStats([{ status: "Reported" }])[0].department, "Unspecified");
});

test("classroom counts: statuses are bucketed and open High issues override to 'under maintenance'", () => {
  const rooms = [
    { id: "A-204", status: "available" }, // has open High report r1 -> maintenance
    { id: "B-101", status: "Occupied" },
    { id: "B-102", status: "booked" },
    { id: "B-103", status: "Class Cancelled" },
    { id: "C-301", status: "available" },
    { id: "C-302", status: "Under Maintenance" },
    { id: "C-303", status: "weird" },
  ];
  const c = computeClassroomStats(rooms, ["A-204"]);
  assert.deepEqual(
    [c.total, c.available, c.occupied, c.reserved, c.cancelled, c.underMaintenance, c.unknown],
    [7, 1, 1, 1, 1, 2, 1]
  );
  assert.equal(c.available + c.occupied + c.reserved + c.cancelled + c.underMaintenance + c.unknown, c.total);
});

test("status spellings from the booking backend are normalised", () => {
  assert.equal(normalizeClassroomStatus("Reserved"), "reserved");
  assert.equal(normalizeClassroomStatus("canceled"), "cancelled");
  assert.equal(normalizeClassroomStatus(undefined), "unknown");
});

test("recurring issues: 3 projector reports on A-204 within 30 days are flagged, the 2000 h-old one is not", () => {
  const rec = findRecurringIssues(reports, { now: NOW });
  assert.equal(rec.length, 1);
  assert.equal(rec[0].place, "A-204");
  assert.equal(rec[0].category, "projector");
  assert.equal(rec[0].count, 3);
  assert.deepEqual(findRecurringIssues(reports, { now: NOW, threshold: 4 }), []);
});

test("Chart.js configs have matching labels and data lengths", () => {
  const reportStats = computeReportStats(reports);
  const departmentStats = computeDepartmentStats(reports);
  const staffWorkload = computeStaffWorkload(reports, [{ uid: "s1", name: "Ravi" }]);
  const classroomStats = computeClassroomStats([{ id: "x", status: "available" }]);
  const charts = buildChartConfigs({ reportStats, staffWorkload, departmentStats, classroomStats });
  for (const [name, cfg] of Object.entries(charts)) {
    assert.ok(cfg.type, `${name} has a type`);
    for (const ds of cfg.data.datasets) {
      assert.equal(ds.data.length, cfg.data.labels.length, `${name}: labels/data length`);
    }
  }
  assert.ok(charts.categoryChart.data.labels.includes("Projector")); // id -> readable label
});

test("toMillis accepts Firestore-style values", () => {
  assert.equal(toMillis({ toMillis: () => 5 }), 5);
  assert.equal(toMillis({ seconds: 2 }), 2000);
  assert.equal(toMillis(null), null);
});
