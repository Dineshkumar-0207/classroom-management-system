# Firebase authorization

CampusSync uses Firebase custom claims for role authorization. Set `request.auth.token.role` to one of:

- `admin`
- `hod`
- `faculty`
- `student`
- `class_representative`
- `lab_incharge`
- `maintenance_staff`

The rules in `firestore.rules` and `storage.rules` are deny-by-default. Students have read access to campus, timetable, their own booking history, maintenance status, notifications, and their own profile. They cannot create or modify data.

Deploy from this directory with:

```sh
firebase deploy --only firestore:rules,storage
```

Run the student-denial and preserved-role emulator checks with:

```sh
npm install
npm run test:rules
```
