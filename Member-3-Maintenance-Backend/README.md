# Member 3: Maintenance & Notification Backend

Firebase backend for CampusSync's maintenance reporting, image upload, staff
allocation, status tracking, notifications and admin statistics.
Vanilla JS ES modules, Firebase Auth + Firestore + Storage.

## Files

| File | Purpose |
|---|---|
| `firebase.js` | Initialises Firebase once. Exports `auth`, `db`, `storage` and all constants. **Paste your Firebase config here.** |
| `auth.js` | Register, login, logout, role guards (`requireAuth`, `requireRole`), admin role management |
| `maintenance.js` | Reports, image upload, assignment, status, priority, reopen, reading, classroom-blocking integration |
| `notifications.js` | Notification service + event helpers + `handleBookingEvent()` for the booking backend |
| `dashboard.js` | Admin dashboard stats, department stats, staff workload, recurring issues |
| `constants.js` | Collection names, roles, statuses, categories, limits, assumed booking field names |
| `validators.js` | Pure validation and permission logic (unit-tested) |
| `analytics.js` | Pure statistics + Chart.js config builders (unit-tested) |
| `rules/firestore.rules`, `rules/storage.rules`, `rules/firestore.indexes.json` | Security rules + index (copy into `/firebase/`) |
| `tests/` | Unit tests + emulator rule tests |
| `api-contract-section.md` | Paste into `Shared/api-contract.md` |

## Setup (10 minutes)

1. Firebase console: create a project, enable **Authentication → Email/Password**, **Firestore**, and **Storage**.
   *Heads-up: Firebase now requires the pay-as-you-go (Blaze) plan to create a Storage bucket. Usage at hackathon scale stays within the free quota, but you must add a billing account. If your team can't, see "No Storage?" below.*
2. Project settings → Your apps → add a **Web app**, copy the config into `firebase.js`.
3. Deploy rules and the index:
   ```bash
   npm i -g firebase-tools
   firebase login
   firebase init firestore storage      # pick your project; use the files in rules/
   firebase deploy --only firestore:rules,firestore:indexes,storage
   ```
4. **Create the first admin** (there is deliberately no way to self-register as admin):
   register normally in the app, then in Firestore console open `users/{your-uid}` and change `role` to `admin`.
   After that, use `setUserRole(uid, "maintenance_staff")` from an admin session for everyone else.
5. Serve over http (VS Code *Live Server*); ES modules don't work from `file://`.

**No Storage?** Reports still work without photos. Just call `createMaintenanceReport(data)` with no files.

## Quick usage

```js
import { loginUser } from "./Member-3-Maintenance-Backend/auth.js";
import { createMaintenanceReport, assignMaintenanceStaff, updateMaintenanceStatus,
         getMaintenanceReports } from "./Member-3-Maintenance-Backend/maintenance.js";
import { subscribeToNotifications, markNotificationAsRead } from "./Member-3-Maintenance-Backend/notifications.js";
import { getAdminDashboardStats } from "./Member-3-Maintenance-Backend/dashboard.js";

// Student files a report with photos
const report = await createMaintenanceReport(
  { department: "CT", building: "Block A", floor: 2, classroomId: "A-204",
    category: "projector", description: "Projector shows no display.", priority: "Medium" },
  fileInput.files,
  { onProgress: ({ name, percent }) => console.log(name, percent) }
);

// Admin assigns, staff works, reporter verifies
await assignMaintenanceStaff(report.id, staffUid);
await updateMaintenanceStatus(report.id, "In Progress");
await updateMaintenanceStatus(report.id, "Resolved", { note: "Replaced HDMI cable", completionFiles });
await updateMaintenanceStatus(report.id, "Verified");

// Bell icon
const unsubscribe = await subscribeToNotifications(({ items, unread }) => render(items, unread));

// Dashboard (admin)
const stats = await getAdminDashboardStats({ department: "CT" });
new Chart(ctx, stats.charts.statusChart);   // Chart.js-ready
```

Every function throws a `MaintenanceError` with a `code`, a user-friendly `message` and optional `details`
(e.g. per-field errors for forms). Show `err.message` in a toast and `err.details` next to form fields.

## Required functions

| Function | Who | Notes |
|---|---|---|
| `createMaintenanceReport(input, files?, {onProgress})` | any signed-in user | Validates, uploads photos, saves report + audit entry atomically. Students' "High" becomes Medium with `suggestedPriority: "High"` until an admin confirms. |
| `uploadMaintenanceImages(reportId, files, {folder, onProgress})` | signed-in | JPG/PNG/WebP, ≤5 MB, ≤5 files. All-or-nothing, one retry, cleans up partial uploads. |
| `assignMaintenanceStaff(reportId, staffId, {note})` | admin | Also reassigns. Only active `maintenance_staff` accepted. Helpers: `getSuggestedStaff(category)`, `getUnassignedReports()`. |
| `updateMaintenanceStatus(reportId, newStatus, {note, completionFiles})` | see table below | Transactional, writes audit history. |
| `changeIssuePriority(reportId, priority, {reason})` | admin | Updates blocking flag, notifies. |
| `getMaintenanceReports(filters)` | any | Auto-scoped by role (see Security). |
| `getNotifications({unreadOnly, max})` | signed-in | Own notifications only. Also `subscribeToNotifications`, `getUnreadCount`. |
| `markNotificationAsRead(id)` | recipient | Also `markAllNotificationsAsRead()`. |
| `getAdminDashboardStats(options)` | admin | Classroom counts, report counts, staff workload, department stats, recurring issues, Chart.js configs. |
| `getDepartmentMaintenanceStats(filters)` | admin | `{rows, chart}` |

Extras: `reopenMaintenanceReport`, `getReportHistory`, `getMaintenanceReportById`, `subscribeToMaintenanceReports`,
`getStaffWorkload`, `getRecurringIssues`, `getClassroomMaintenanceHistory`, `getClassroomMaintenanceStatus`,
`isClassroomUnderMaintenance`, `processAffectedBookings`.

### Status workflow

```
Reported → Assigned → In Progress → Resolved → Verified → Closed
              ▲                          │          │         │
              └──────── reopen ──────────┴──────────┴─────────┘
```

| Change | Allowed for |
|---|---|
| Reported → Assigned (also reassign) | admin, via `assignMaintenanceStaff` |
| Assigned → In Progress | the assigned staff member, admin |
| In Progress → Resolved (note required, photos optional) | the assigned staff member, admin |
| Resolved → Verified | the reporter, admin |
| Verified → Closed | admin |
| Resolved / Verified / Closed → reopened (reason required) | the reporter, admin |

A reopened report returns to **Assigned** (same staff member) or **Reported** if it had none, and `reopenCount` goes up.
Every change adds an entry to `maintenance_reports/{id}/history` (who, when, from → to, note). History cannot be edited or deleted.

### Priority and classroom blocking

- **Low**: minor inconvenience · **Medium**: facility partially affected · **High**: serious, affects usage or safety.
- An **open High-priority report on a classroom** sets `blocksClassroom: true`. The booking side must treat that room as *Under Maintenance*.
  When the report is Resolved (and no other blocker remains) the flag clears and "classroom available" notifications go out.
- Students can only *suggest* High. Faculty, HOD, lab staff and admins can set it directly. This prevents a prank report from locking a room.
- Priority is easy to change: edit `PRIORITY` in `constants.js` and the priority list in `rules/firestore.rules`. (The master spec mentions a 4th level, "Critical"; this module's brief defines three.)

### Notifications

| Event | Recipients | Triggered by |
|---|---|---|
| Report submitted | reporter, all admins | `createMaintenanceReport` |
| Emergency alert (High / suggested High) | all admins | create, priority change, reopen |
| Staff assigned / reassigned | staff, reporter, previous staff | `assignMaintenanceStaff` |
| Status updated / resolved | reporter, admins | `updateMaintenanceStatus` |
| Priority changed | reporter, assigned staff | `changeIssuePriority` |
| Report reopened | staff, reporter, admins | `reopenMaintenanceReport` |
| Classroom available after maintenance | reporter, admins, users with affected bookings | when the last blocker clears |
| Booking affected by maintenance | each booking owner (+ suggested alternative room) | `processAffectedBookings` |
| Booking cancelled | booking owner | called by Member 2 via `handleBookingEvent` |
| Extension approved / rejected | requester | called by Member 2 via `handleBookingEvent` |

Extension notifications **never decide** the outcome: `notifyExtensionResult` throws unless the booking backend has already
set `status` to `approved` or `rejected`.

## Security summary

- **Roles**: everyone registers as `student`. Only an admin can change a role (rules enforce this).
- **Assign staff / change priority / close**: admin only.
- **Maintenance staff**: can only update reports assigned to them, only the progress fields, only Assigned→In Progress→Resolved. They cannot change priority or assignment.
- **Students/faculty**: read only their own reports, plus the public "is this room blocked?" status. HODs also read their department's reports.
- **Public status**: any signed-in user can read reports where `blocksClassroom == true` (used to show Under Maintenance). Such a document includes its description and image URLs, so don't put anything personal in descriptions.
- **Images**: Storage rules allow upload only into your own folder, only JPG/PNG/WebP under 5 MB; read access only for the uploader, the reporter, admins and maintenance staff. Download URLs contain a token: don't share or log them.
- **Audit history** is append-only. Reports can never be deleted.
- Passwords live only in Firebase Auth, never in Firestore.

### Known limitations (prototype trade-offs)

1. Notifications are written by the client. Rules check they are well-formed and stamped with the sender's uid, but a hardened version would use Cloud Functions.
2. Admin alerts rely on any signed-in user being able to look up `admin` user documents (name/email visible).
3. Only an **admin** can read everyone's bookings, so "booking affected" notifications go out when an admin acts on the report (assign / priority change). A student's High report on its own still flags the room immediately; owners are notified once an admin picks it up.
4. Dashboard stats read all reports in the browser (fine for a few thousand).
5. Fields read from Member 2's collections (`BOOKING_FIELDS`, `TIMETABLE_FIELDS` in `constants.js`) are **assumptions**; confirm them with Member 2.

## Testing

```bash
npm test            # 34 logic tests, no Firebase needed
npm run test:rules  # security-rule tests (needs firebase-tools + Java; uses the emulator)
```

| Required test area | Where covered |
|---|---|
| Image upload failures (wrong type, too big, empty, too many, storage rules) | `validators.test.mjs`, `rules.test.mjs` (storage). The upload-failure rollback path in `uploadMaintenanceImages` needs a manual check: unplug network / use an emulator and confirm no files remain. |
| Invalid report submissions | `validators.test.mjs`, `rules.test.mjs` |
| Unauthorized staff assignment | `rules.test.mjs` (student, staff, other staff) + `requireRole` in code |
| Status updates (allowed and forbidden transitions) | `validators.test.mjs`, `rules.test.mjs` |
| Reopening resolved reports | `validators.test.mjs`, `rules.test.mjs` |
| Notification delivery | `rules.test.mjs` (send/read/mark-read rules). End-to-end delivery: manual check below. |
| Multiple reports for the same classroom | `analytics.test.mjs` (3 reports on A-204, recurring detection) |
| Dashboard statistics accuracy | `analytics.test.mjs` |

### Manual end-to-end checklist (5 minutes, good rehearsal for the demo)

1. Register 4 accounts; make one `admin` and one `maintenance_staff` (+ `setStaffSpecializations`).
2. Student submits a projector report with 2 photos → admin bell shows "New maintenance report".
3. Student tries a PDF → rejected. Student suggests High → saved as Medium with `suggestedPriority: High`.
4. Admin `changeIssuePriority(..., "High")` → room's `blocksClassroom` becomes true; `isClassroomUnderMaintenance` returns true.
5. Admin assigns staff → staff and student get notifications. Another staff account cannot update it.
6. Staff: In Progress → Resolved with a note → student notified, room reported available.
7. Student verifies, then reopens another resolved report → status returns to Assigned, history shows every step.
8. Admin dashboard counts match what you did.
