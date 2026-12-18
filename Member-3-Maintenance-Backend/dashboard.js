/**
 * dashboard.js  (Member 3 - Maintenance Backend)
 *
 * Admin dashboard data. Fetches from Firestore, calculates with the pure
 * functions in analytics.js, and returns Chart.js-ready configs.
 *
 * Prototype scale: reads all reports once (fine for a few thousand). For a
 * production system, move these counts to Cloud Functions / aggregation queries.
 */
import { collection, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { db } from "./firebase.js";
import { COLLECTIONS, OPEN_STATUSES, PRIORITY, ROLES, TIMETABLE_CANCELLED_VALUE, TIMETABLE_FIELDS } from "./constants.js";
import { requireRole } from "./auth.js";
import {
  buildChartConfigs,
  computeClassroomStats,
  computeDepartmentStats,
  computeReportStats,
  computeStaffWorkload,
  findRecurringIssues,
} from "./analytics.js";

const docsOf = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

/** Today as YYYY-MM-DD in the browser's local time (timetable `date` format). */
function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function fetchReports() {
  return docsOf(await getDocs(collection(db, COLLECTIONS.MAINTENANCE_REPORTS)));
}

async function fetchStaff() {
  const snap = await getDocs(query(collection(db, COLLECTIONS.USERS), where("role", "==", ROLES.MAINTENANCE_STAFF)));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}

const matches = (item, filters) =>
  Object.entries(filters).every(([key, value]) => !value || String(item[key]) === String(value));

/**
 * Everything the admin dashboard needs in one call.
 *
 * @param {{department?:string, building?:string, floor?:string|number, date?:string,
 *          classroomStatusProvider?:()=>Promise<Object[]>}} [options]
 *   classroomStatusProvider: optional. Member 2 can pass a function that
 *   returns their LIVE computed room statuses ([{id,status,...}]); otherwise
 *   we read the `status` field of the classrooms collection.
 *   date: "YYYY-MM-DD" used for the cancelled-classes count (default today).
 *
 * @returns {Promise<{classrooms, maintenance, staffWorkload, departmentStats,
 *                    recurringIssues, charts, generatedAt}>}
 */
export async function getAdminDashboardStats(options = {}) {
  await requireRole([ROLES.ADMIN]);
  const { department, building, floor, date, classroomStatusProvider } = options;

  const [allReports, staff, rawClassrooms, cancelledClasses] = await Promise.all([
    fetchReports(),
    fetchStaff(),
    classroomStatusProvider
      ? classroomStatusProvider()
      : getDocs(collection(db, COLLECTIONS.CLASSROOMS)).then(docsOf),
    countCancelledClasses(date || todayISO(), department),
  ]);

  const reports = allReports.filter((r) => matches(r, { department, building, floor }));
  const classrooms = rawClassrooms.filter((c) => matches(c, { department, building, floor }));

  // Rooms with an open High-priority report count as "under maintenance".
  const blockedIds = [
    ...new Set(
      reports
        .filter((r) => r.classroomId && r.priority === PRIORITY.HIGH && OPEN_STATUSES.includes(r.status))
        .map((r) => r.classroomId)
    ),
  ];

  const classroomStats = { ...computeClassroomStats(classrooms, blockedIds), cancelledClasses };
  const reportStats = computeReportStats(reports);
  const staffWorkload = computeStaffWorkload(reports, staff);
  const departmentStats = computeDepartmentStats(reports);

  return {
    classrooms: classroomStats,
    maintenance: reportStats,
    staffWorkload,
    departmentStats,
    recurringIssues: findRecurringIssues(reports),
    charts: buildChartConfigs({ reportStats, staffWorkload, departmentStats, classroomStats }),
    generatedAt: new Date().toISOString(),
  };
}

/** Per-department maintenance numbers + a ready bar chart. */
export async function getDepartmentMaintenanceStats(filters = {}) {
  await requireRole([ROLES.ADMIN]);
  const reports = (await fetchReports()).filter((r) => matches(r, { building: filters.building, floor: filters.floor }));
  const rows = computeDepartmentStats(reports);
  return { rows, chart: buildChartConfigs({ departmentStats: rows }).departmentChart };
}

/** Pending / in-progress / completed work per staff member. */
export async function getStaffWorkload() {
  await requireRole([ROLES.ADMIN]);
  const [reports, staff] = await Promise.all([fetchReports(), fetchStaff()]);
  const rows = computeStaffWorkload(reports, staff);
  return { rows, chart: buildChartConfigs({ staffWorkload: rows }).staffChart };
}

/** Rooms/facilities with the same category reported repeatedly (default: 3+ times in 30 days). */
export async function getRecurringIssues(options = {}) {
  await requireRole([ROLES.ADMIN]);
  return findRecurringIssues(await fetchReports(), options);
}

/** Maintenance history of one classroom (all statuses, newest first). */
export async function getClassroomMaintenanceHistory(classroomId) {
  await requireRole([ROLES.ADMIN]);
  const snap = await getDocs(
    query(collection(db, COLLECTIONS.MAINTENANCE_REPORTS), where("classroomId", "==", classroomId))
  );
  return docsOf(snap).sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
}

/**
 * Cancelled classes on a date, read from Member 2's timetables collection
 * (field names in constants.js -> TIMETABLE_FIELDS). Returns null if that
 * collection is not readable yet, so the dashboard still loads.
 */
async function countCancelledClasses(date, department) {
  try {
    const snap = await getDocs(
      query(
        collection(db, COLLECTIONS.TIMETABLES),
        where(TIMETABLE_FIELDS.status, "==", TIMETABLE_CANCELLED_VALUE),
        where(TIMETABLE_FIELDS.date, "==", date)
      )
    );
    return snap.docs.filter((d) => !department || d.data().department === department).length;
  } catch (err) {
    console.warn("[dashboard] could not count cancelled classes:", err.message);
    return null;
  }
}
