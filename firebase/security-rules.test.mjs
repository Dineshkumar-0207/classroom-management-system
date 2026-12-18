import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc
} from "firebase/firestore";
import {readFileSync} from "node:fs";

const testEnv = await initializeTestEnvironment({
  projectId: "demo-campussync",
  firestore: {
    rules: readFileSync("firestore.rules", "utf8")
  }
});

const studentDb = testEnv.authenticatedContext("student-1", {role:"student"}).firestore();
const adminDb = testEnv.authenticatedContext("admin-1", {role:"admin"}).firestore();
const facultyDb = testEnv.authenticatedContext("faculty-1", {role:"faculty"}).firestore();
const classRepDb = testEnv.authenticatedContext("rep-1", {role:"class_representative"}).firestore();
const maintenanceDb = testEnv.authenticatedContext("maintenance-1", {role:"maintenance_staff"}).firestore();

await testEnv.withSecurityRulesDisabled(async context => {
  const db = context.firestore();
  await setDoc(doc(db, "rooms", "A-101"), {room:"A-101", status:"AVAILABLE"});
  await setDoc(doc(db, "bookings", "own"), {ownerUid:"student-1", room:"A-101", status:"CONFIRMED"});
  await setDoc(doc(db, "bookings", "other"), {ownerUid:"student-2", room:"A-102", status:"CONFIRMED"});
  await setDoc(doc(db, "timetable", "CLS-101"), {
    subject:"Data Structures",
    facultyUid:"faculty-1",
    status:"SCHEDULED"
  });
  await setDoc(doc(db, "complaints", "CMP-1001"), {
    category:"AC",
    status:"REPORTED",
    reporterUid:"faculty-1"
  });
  await setDoc(doc(db, "notifications", "N-1"), {
    title:"Announcement",
    read:false
  });
  await setDoc(doc(db, "users", "student-1"), {
    name:"Student",
    role:"student"
  });
});

await assertSucceeds(getDoc(doc(studentDb, "rooms", "A-101")));
await assertSucceeds(getDoc(doc(studentDb, "timetable", "CLS-101")));
await assertSucceeds(getDoc(doc(studentDb, "complaints", "CMP-1001")));
await assertSucceeds(getDoc(doc(studentDb, "notifications", "N-1")));
await assertSucceeds(getDoc(doc(studentDb, "users", "student-1")));
await assertSucceeds(getDoc(doc(studentDb, "bookings", "own")));
await assertFails(getDoc(doc(studentDb, "bookings", "other")));

await assertFails(setDoc(doc(studentDb, "rooms", "A-102"), {room:"A-102", status:"AVAILABLE"}));
await assertFails(updateDoc(doc(studentDb, "timetable", "CLS-101"), {
  status:"COMPLETED",
  actualCompletion:"11:00"
}));
await assertFails(setDoc(doc(studentDb, "bookings", "student-created"), {
  ownerUid:"student-1",
  room:"A-101",
  status:"PENDING_APPROVAL"
}));
await assertFails(setDoc(doc(studentDb, "complaints", "student-created"), {
  reporterUid:"student-1",
  category:"AC",
  status:"REPORTED"
}));
await assertFails(updateDoc(doc(studentDb, "complaints", "CMP-1001"), {
  status:"RESOLVED"
}));
await assertFails(updateDoc(doc(studentDb, "notifications", "N-1"), {
  read:true
}));
await assertFails(updateDoc(doc(studentDb, "users", "student-1"), {
  name:"Modified"
}));

await assertSucceeds(updateDoc(doc(adminDb, "rooms", "A-101"), {
  status:"OCCUPIED"
}));
await assertSucceeds(updateDoc(doc(facultyDb, "timetable", "CLS-101"), {
  status:"COMPLETED_EARLY",
  actualCompletion:"10:30"
}));
await assertSucceeds(updateDoc(doc(classRepDb, "timetable", "CLS-101"), {
  status:"COMPLETED",
  actualCompletion:"11:00"
}));
await assertSucceeds(updateDoc(doc(maintenanceDb, "complaints", "CMP-1001"), {
  status:"IN_PROGRESS"
}));

console.log("Firebase security rules checks passed");
await testEnv.cleanup();
