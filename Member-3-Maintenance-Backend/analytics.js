/**
 * analytics.js  (Member 3 - Maintenance Backend)
 *
 * Pure statistics + Chart.js config builders. dashboard.js fetches the data
 * from Firestore and passes it here, so the maths can be unit-tested.
 */
import { CATEGORIES, DONE_STATUSES, OPEN_STATUSES, PRIORITY, STATUS, STATUS_FLOW } from "./constants.js";

/** Firestore Timestamp | Date | number | {seconds} -> milliseconds (or null). */
export function toMillis(v) {
  if (v === null || v === undefined) return null;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number") return v;
  if (typeof v.seconds === "number") return v.seconds * 1000;
  return null;
}

const round1 = (n) => Math.round(n * 10) / 10;

/** Average hours from createdAt to resolvedAt for finished reports. */
export function avgResolutionHours(reports) {
  const hours = [];
  for (const r of reports) {
    if (!DONE_STATUSES.includes(r.status)) continue;
    const a = toMillis(r.createdAt);
    const b = toMillis(r.resolvedAt);
    if (a !== null && b !== null && b >= a) hours.push((b - a) / 3.6e6);
  }
  return hours.length ? round1(hours.reduce((s, h) => s + h, 0) / hours.length) : null;
}

// ---------------------------------------------------------------------------
// Report statistics
// ---------------------------------------------------------------------------
export function computeReportStats(reports = []) {
  const byStatus = Object.fromEntries(STATUS_FLOW.map((s) => [s, 0]));
  const byPriority = { [PRIORITY.HIGH]: 0, [PRIORITY.MEDIUM]: 0, [PRIORITY.LOW]: 0 };
  const byCategory = {};
  let highOpen = 0;
  let highTotal = 0;
  let reopened = 0;

  for (const r of reports) {
    byStatus[r.status] = (byStatus[r.status] || 0) + 1;
    byPriority[r.priority] = (byPriority[r.priority] || 0) + 1;
    byCategory[r.category] = (byCategory[r.category] || 0) + 1;
    if (r.priority === PRIORITY.HIGH) {
      highTotal++;
      if (OPEN_STATUSES.includes(r.status)) highOpen++;
    }
    if ((r.reopenCount || 0) > 0) reopened++;
  }

  return {
    total: reports.length,
    pending: reports.filter((r) => OPEN_STATUSES.includes(r.status)).length,
    unassigned: byStatus[STATUS.REPORTED],
    highPriority: highOpen, // open High-priority issues (headline number)
    highPriorityTotal: highTotal, // all High-priority issues ever
    resolved: reports.filter((r) => DONE_STATUSES.includes(r.status)).length,
    reopened,
    avgResolutionHours: avgResolutionHours(reports),
    byStatus,
    byPriority,
    byCategory,
  };
}

/** One row per maintenance staff member (including those with no work). */
export function computeStaffWorkload(reports = [], staffList = []) {
  return staffList
    .map((s) => {
      const mine = reports.filter((r) => r.assignedTo === s.uid);
      return {
        uid: s.uid,
        name: s.name || s.email || s.uid,
        specializations: s.specializations || [],
        assignedOpen: mine.filter((r) => r.status === STATUS.ASSIGNED).length,
        inProgress: mine.filter((r) => r.status === STATUS.IN_PROGRESS).length,
        completed: mine.filter((r) => DONE_STATUSES.includes(r.status)).length,
        pending: mine.filter((r) => OPEN_STATUSES.includes(r.status)).length,
        total: mine.length,
        avgResolutionHours: avgResolutionHours(mine),
      };
    })
    .sort((a, b) => b.pending - a.pending || a.name.localeCompare(b.name));
}

export function computeDepartmentStats(reports = []) {
  const map = new Map();
  for (const r of reports) {
    const dept = r.department || "Unspecified";
    if (!map.has(dept)) map.set(dept, []);
    map.get(dept).push(r);
  }
  return [...map.entries()]
    .map(([department, list]) => ({
      department,
      total: list.length,
      open: list.filter((r) => OPEN_STATUSES.includes(r.status)).length,
      resolved: list.filter((r) => DONE_STATUSES.includes(r.status)).length,
      highPriority: list.filter((r) => r.priority === PRIORITY.HIGH).length,
      avgResolutionHours: avgResolutionHours(list),
    }))
    .sort((a, b) => b.total - a.total || a.department.localeCompare(b.department));
}

// ---------------------------------------------------------------------------
// Classroom statistics
// ---------------------------------------------------------------------------
/** Map any status spelling used by the booking backend to our 5 buckets. */
export function normalizeClassroomStatus(status) {
  const s = String(status || "").trim().toLowerCase();
  if (s === "available" || s === "free") return "available";
  if (s === "occupied") return "occupied";
  if (s === "booked" || s === "reserved") return "reserved";
  if (s === "cancelled" || s === "canceled" || s === "class cancelled") return "cancelled";
  if (s === "maintenance" || s === "under maintenance") return "maintenance";
  return "unknown";
}

/**
 * A classroom with an open High-priority report counts as "under
 * maintenance" even if the classrooms collection has not caught up yet.
 */
export function computeClassroomStats(classrooms = [], maintenanceClassroomIds = []) {
  const blocked = new Set(maintenanceClassroomIds);
  const counts = {
    total: classrooms.length,
    available: 0,
    occupied: 0,
    reserved: 0,
    cancelled: 0,
    underMaintenance: 0,
    unknown: 0,
  };
  for (const c of classrooms) {
    const s = normalizeClassroomStatus(c.status);
    if (blocked.has(c.id) || s === "maintenance") counts.underMaintenance++;
    else if (s === "available") counts.available++;
    else if (s === "occupied") counts.occupied++;
    else if (s === "reserved") counts.reserved++;
    else if (s === "cancelled") counts.cancelled++;
    else counts.unknown++;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Recurring issues (same place + same category, several times in a window)
// ---------------------------------------------------------------------------
export function findRecurringIssues(reports = [], { windowDays = 30, threshold = 3, now = Date.now() } = {}) {
  const cutoff = now - windowDays * 24 * 3600 * 1000;
  const groups = new Map();
  for (const r of reports) {
    const t = toMillis(r.createdAt);
    if (t === null || t < cutoff) continue;
    const place = r.classroomId || r.facilityId;
    if (!place) continue;
    const key = `${place}|${r.category}`;
    if (!groups.has(key)) groups.set(key, { place, category: r.category, count: 0, reportIds: [] });
    const g = groups.get(key);
    g.count++;
    g.reportIds.push(r.reportId || r.id);
  }
  return [...groups.values()].filter((g) => g.count >= threshold).sort((a, b) => b.count - a.count);
}

// ---------------------------------------------------------------------------
// Chart.js configs (ready to pass to `new Chart(ctx, config)`)
// ---------------------------------------------------------------------------
export const CHART_COLORS = {
  blue: "#2563eb",
  green: "#16a34a",
  orange: "#f97316",
  red: "#dc2626",
  yellow: "#eab308",
  gray: "#94a3b8",
  purple: "#7c3aed",
  teal: "#0d9488",
};
const PALETTE = Object.values(CHART_COLORS);

function chart(type, labels, datasets, extraOptions = {}) {
  return {
    type,
    data: { labels, datasets },
    options: { responsive: true, maintainAspectRatio: false, ...extraOptions },
  };
}

export function buildChartConfigs({ reportStats, staffWorkload = [], departmentStats = [], classroomStats } = {}) {
  const charts = {};

  if (reportStats) {
    charts.statusChart = chart("doughnut", Object.keys(reportStats.byStatus), [
      { label: "Reports", data: Object.values(reportStats.byStatus), backgroundColor: PALETTE.slice(0, 6) },
    ]);
    charts.priorityChart = chart("pie", Object.keys(reportStats.byPriority), [
      {
        label: "Reports",
        data: Object.values(reportStats.byPriority),
        backgroundColor: [CHART_COLORS.red, CHART_COLORS.orange, CHART_COLORS.green],
      },
    ]);
    const catIds = Object.keys(reportStats.byCategory);
    charts.categoryChart = chart(
      "bar",
      catIds.map((id) => CATEGORIES[id] || id),
      [{ label: "Reports", data: catIds.map((id) => reportStats.byCategory[id]), backgroundColor: CHART_COLORS.blue }],
      { indexAxis: "y" }
    );
  }

  charts.departmentChart = chart(
    "bar",
    departmentStats.map((d) => d.department),
    [
      { label: "Total", data: departmentStats.map((d) => d.total), backgroundColor: CHART_COLORS.blue },
      { label: "Open", data: departmentStats.map((d) => d.open), backgroundColor: CHART_COLORS.orange },
      { label: "Resolved", data: departmentStats.map((d) => d.resolved), backgroundColor: CHART_COLORS.green },
    ]
  );

  charts.staffChart = chart(
    "bar",
    staffWorkload.map((s) => s.name),
    [
      { label: "Pending", data: staffWorkload.map((s) => s.pending), backgroundColor: CHART_COLORS.orange },
      { label: "Completed", data: staffWorkload.map((s) => s.completed), backgroundColor: CHART_COLORS.green },
    ],
    { scales: { x: { stacked: true }, y: { stacked: true } } }
  );

  if (classroomStats) {
    charts.classroomChart = chart("doughnut", ["Available", "Occupied", "Reserved", "Cancelled", "Under maintenance"], [
      {
        label: "Classrooms",
        data: [
          classroomStats.available,
          classroomStats.occupied,
          classroomStats.reserved,
          classroomStats.cancelled,
          classroomStats.underMaintenance,
        ],
        // matches the floor-map colours: green, red, blue, yellow, orange
        backgroundColor: [CHART_COLORS.green, CHART_COLORS.red, CHART_COLORS.blue, CHART_COLORS.yellow, CHART_COLORS.orange],
      },
    ]);
  }
  return charts;
}
