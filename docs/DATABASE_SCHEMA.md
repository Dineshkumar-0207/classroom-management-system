# Frontend Data Shapes

These shapes document the fields consumed by the frontend. Backend owners should confirm collection/document names and security rules.

## Room
`id`, `room`, `building`, `floor`, `type`, `capacity`, `department`, `status`, `facilities[]`, `bookings[]`, `maintenance[]`

## Timetable class
`id`, `subject`, `department`, `section`, `faculty`, `room`, `date`, `start`, `end`, `status`, `actualCompletion`, `cancellationReason`

## Booking
`id`, `room`, `date`, `start`, `end`, `purpose`, `users`, `status`

Booking documents must include `ownerUid` so student reads can be restricted to the authenticated student's own history.

## Complaint
`id`, `category`, `building`, `floor`, `location`, `description`, `priority`, `status`, `assigned`, `originalEstimate`, `latestEstimate`, `delayReason`, `history[]`

Complaint documents must include `reporterUid`.

## Notification
`id`, `type`, `title`, `message`, `time`, `read`

Status values used by the frontend: AVAILABLE, OCCUPIED, RESERVED, UNDER_MAINTENANCE, PENDING_RECALCULATION, SCHEDULED, COMPLETED, COMPLETED_EARLY, CANCELLED, PENDING_APPROVAL, CONFIRMED, REPORTED, ASSIGNED, IN_PROGRESS, OVERDUE, RESOLVED, VERIFIED.

## Firebase custom claims

Users must have `request.auth.token.role` set to one of: `admin`, `hod`, `faculty`, `student`, `class_representative`, `lab_incharge`, `maintenance_staff`. Student profile reads are allowed only for their own `users/{uid}` document.
