# Frontend Service Contract

The UI imports only `assets/js/core/service-adapter.js`. Service implementations must preserve the names and return shapes below. Firebase implementations can replace the mock modules without UI changes.

## Classroom
- `getClassrooms(filters)` -> array of room objects
- `getRoomDetails(roomId)` -> room object or rejected error

## Timetable
- `getTimetable(filters)` -> array of class objects
- `cancelClass(classId, reason)` -> updated class object
- `markClassCompleted(classId, actualCompletion, actor)` -> updated class object. Reject unauthorized actors and invalid completion times.

## Booking
- `searchRooms(criteria)` -> array of available room objects
- `createBooking(payload)` -> booking object or rejected conflict/error
- `getBookingHistory()` -> array of booking objects
- `cancelBooking(bookingId)` -> updated booking object

## Maintenance
- `getComplaints(filters)` -> array of complaint objects
- `createComplaint(payload)` -> created complaint object
- `updateStatus(complaintId, status, details)` -> updated complaint object
- `acceptTask(complaintId)` -> updated complaint object
- `reviseEstimate(complaintId, estimate, reason)` -> updated complaint object

## Notifications
- `getNotifications()` -> array of notification objects
- `markRead(notificationId)` -> updated notification object

All asynchronous operations reject with an `Error(message)` on backend failure. UI success states must only appear after a resolved promise.

## Role authorization

Write methods accept an actor object containing `uid` and `role`. Unauthorized actor roles reject with `status = 403` and `code = "permission-denied"`.

- Students are read-only.
- Booking writes require `admin`, `hod`, `faculty`, `class_representative`, or `lab_incharge`.
- Class completion requires `faculty` or `class_representative`; faculty cancellation requires `faculty`.
- Complaint creation requires a non-student reporting role.
- Maintenance updates require `admin`, `hod`, or `maintenance_staff`.
- Notification read-state writes require a non-student role.

Firebase Security Rules must be the final server-side enforcement point. UI checks are not authorization.
