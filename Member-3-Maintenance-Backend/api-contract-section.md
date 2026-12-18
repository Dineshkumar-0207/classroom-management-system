# Maintenance & Notification API: section for `Shared/api-contract.md`

Owner: **Member 3**. Import path from the frontend:
`../Member-3-Maintenance-Backend/<file>.js` (ES modules, `<script type="module">`).

All functions are `async` and throw `MaintenanceError { code, message, details }`.

## 1. What Member 3 provides

### For Member 1 (frontend)

| Screen | Call |
|---|---|
| Login / register / logout | `registerUser`, `loginUser`, `logoutUser`, `onAuthChange(cb)` → profile or `null` |
| Role-based redirect | `profile.role` ∈ `admin, hod, faculty, lab_incharge, lab_assistant, student, maintenance_staff` |
| Report form | `createMaintenanceReport(input, files, {onProgress})`; show `err.details` per field |
| My reports / staff task list / admin list | `getMaintenanceReports({status, priority, department, category, building, classroomId, assignedTo})` (auto-scoped by role) |
| Report detail + timeline | `getMaintenanceReportById(id)`, `getReportHistory(id)` |
| Admin: unassigned queue + staff picker | `getUnassignedReports()`, `getSuggestedStaff(category)`, `assignMaintenanceStaff` |
| Staff: accept / progress / resolve | `updateMaintenanceStatus(id, "In Progress" \| "Resolved", {note, completionFiles})` |
| Reporter: verify / reopen | `updateMaintenanceStatus(id, "Verified")`, `reopenMaintenanceReport(id, reason)` |
| Priority dropdown (admin) | `changeIssuePriority(id, priority, {reason})` |
| Notification bell | `subscribeToNotifications(cb)` → `{items, unread}`; `markNotificationAsRead`, `markAllNotificationsAsRead` |
| Admin dashboard | `getAdminDashboardStats({department, building, floor, date})` → `.classrooms`, `.maintenance`, `.staffWorkload`, `.departmentStats`, `.recurringIssues`, `.charts.*` (pass `charts.statusChart` straight to `new Chart(ctx, cfg)`) |
| Constants for dropdowns | `CATEGORIES` (id → label), `PRIORITY`, `STATUS`, `ROLES` from `firebase.js` |

### For Member 2 (booking backend)

```js
import { isClassroomUnderMaintenance, getClassroomMaintenanceStatus }
  from "../Member-3-Maintenance-Backend/maintenance.js";
```

- **Before confirming any booking** and when computing room availability:
  `if (await isClassroomUnderMaintenance(classroomId)) → status = "Under Maintenance", reject booking`.
  `getClassroomMaintenanceStatus(id)` also returns `issues: [{id, category, priority, status}]`.
- Any signed-in user can call it (security rules allow reading only *blocking* reports).
- A room is blocked while there is an **open (Reported/Assigned/In Progress) High-priority** report with a `classroomId`.

## 2. What Member 3 needs from Member 2

Send events through **one function**:

```js
import { handleBookingEvent } from "../Member-3-Maintenance-Backend/notifications.js";

handleBookingEvent({ type: "booking_cancelled", booking, reason });
handleBookingEvent({ type: "extension_result",  extension });          // extension.status MUST already be "approved" | "rejected"
handleBookingEvent({ type: "booking_affected",  booking, reason, alternativeRoom });
```

Optional: pass `findAlternativeRoom: async (booking) => ({id, name}) | null` to
`assignMaintenanceStaff` / `changeIssuePriority` / `processAffectedBookings` so affected users get a suggested replacement room.

For dashboard classroom counts, either keep `classrooms.status` up to date, **or** pass
`classroomStatusProvider: async () => [{id, status, department, building, floor}]` to `getAdminDashboardStats`.

### ⚠ Field names Member 3 ASSUMES: Member 2 please confirm or tell me what to change

(All are configurable in `constants.js` → `BOOKING_FIELDS`, `TIMETABLE_FIELDS`.)

| Collection | Field | Assumed value |
|---|---|---|
| `bookings` | `classroomId`, `userId` | strings |
| `bookings` | `startTime`, `endTime` | Firestore `Timestamp` |
| `bookings` | `status` | one of `confirmed`, `approved`, `pending` = active |
| `bookings` (optional) | `classroomName` | string, used in messages |
| `timetables` | `status` = `"cancelled"`, `date` = `"YYYY-MM-DD"`, `department` | for "cancelled classes" count |
| `classrooms` | `status` | any of: available, occupied, booked/reserved, cancelled, maintenance (case-insensitive) |
| `classrooms` | `building`, `floor`, `department` | used for dashboard filters |
| `extension_requests` | `userId` (or `requestedBy`), `status` (`approved`/`rejected`), `rejectionReason?` | |

## 3. Data shapes owned by Member 3

### `maintenance_reports/{reportId}`

```
reportId, reporterId, reporterName, reporterRole,
department, building, floor (string), classroomId|null, classroomName|null,
facilityId|null, facilityType, category (see CATEGORIES), title, description,
imageUrls[], completionImageUrls[],
priority ("Low"|"Medium"|"High"), suggestedPriority,
status ("Reported"|"Assigned"|"In Progress"|"Resolved"|"Verified"|"Closed"),
assignedTo|null, assignedToName|null, assignedBy|null, assignedAt|null,
blocksClassroom (bool), affectedBookingsNotified (bool),
reopenCount, reopenReason?, resolutionNote|null,
createdAt, updatedAt, startedAt?, resolvedAt?, verifiedAt?, closedAt?, reopenedAt?
```

Subcollection `maintenance_reports/{id}/history/{entryId}`:
`action, fromStatus, toStatus, note, by, byName, byRole, at` (+ `assignedTo`, `previousAssignee`, `fromPriority`, `toPriority` where relevant).

### `notifications/{id}`

```
recipientId, type, title, message, relatedType ("maintenance_report"|"booking"|"extension_request"),
relatedId, read, readAt?, createdAt, createdBy
```

Types: `report_submitted, staff_assigned, status_updated, issue_resolved, classroom_available,
booking_cancelled, extension_approved, extension_rejected, booking_affected, priority_changed,
report_reopened, emergency_alert`.

### `users/{uid}` (shared; Member 3 owns auth)

`name, email, role, department, phone, active, requestedRole?, specializations[] (maintenance staff), createdAt, updatedAt`

## 4. Shared-file changes Member 3 needs agreed

1. `firebase.js` is the **only** place that calls `initializeApp`. Everyone imports `auth/db/storage` from it.
2. `firebase/firestore.rules`: merge `Member-3-Maintenance-Backend/rules/firestore.rules`; Member 2 replaces the PLACEHOLDER block at the bottom with their own collection rules.
3. `firebase/storage.rules` and `firebase/firestore.indexes.json`: copy from `rules/`.
4. `ROLES` values in `constants.js` are the canonical role strings.
