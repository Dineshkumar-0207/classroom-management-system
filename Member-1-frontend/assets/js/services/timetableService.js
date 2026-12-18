import {mockData, clone, delay} from "./mock-data.js";
import {requirePermission} from "../core/authorization.js";
import {realtime} from "../core/realtime.js";

const allowedStatuses = ["SCHEDULED","ONGOING","COMPLETED","CANCELLED"];

function nowIso() {
  return new Date().toISOString();
}

function historyEntry(item, status, actor, remarks, payload = {}) {
  return {
    previousStatus: item.status,
    updatedStatus: status,
    originalScheduledStart: item.originalScheduledStart || item.start,
    originalScheduledEnd: item.originalScheduledEnd || item.end,
    extendedEndTime: payload.extendedEndTime || item.extendedEndTime || null,
    actualStartTime: payload.actualStartTime || item.actualStartTime || null,
    actualEndTime: payload.actualEndTime || item.actualEndTime || null,
    date: item.date,
    updatedAt: nowIso(),
    updatedBy: {
      uid: actor.uid,
      name: actor.name || actor.uid,
      role: actor.role
    },
    remarks
  };
}

function publish(item) {
  realtime.publish("timetable", clone(item));
  const room = mockData.rooms.find(entry => entry.room === item.room);
  if (room) realtime.publish("classroom", clone(room));
}

function setRoomStatus(item, status) {
  const room = mockData.rooms.find(entry => entry.room === item.room);
  if (!room) return;
  room.status = status === "ONGOING" ? "OCCUPIED" : "AVAILABLE";
  room.bookings = status === "ONGOING" ? [{purpose:item.subject,start:item.actualStartTime || item.start,end:item.extendedEndTime || item.actualEndTime || item.end}] : [];
}

export async function getTimetable(filters = {}) {
  await delay();
  return clone(mockData.timetable.filter(item =>
    Object.entries(filters).every(([key,value]) => !value || item[key] === value)
  ));
}

export function subscribeTimetable(listener) {
  return realtime.subscribe("timetable", listener);
}

export async function updateClassStatus(classId, payload = {}, actor) {
  requirePermission(actor, "manageClassStatus", "Update classroom status");
  await delay();
  const item = mockData.timetable.find(entry => entry.id === classId);
  if (!item) throw new Error("Scheduled class not found.");
  if (!allowedStatuses.includes(payload.status)) throw new Error("Unsupported classroom status.");
  if (!payload.remarks?.trim()) throw new Error("Remarks are required for schedule changes.");
  if (payload.actualStartTime && payload.actualEndTime && payload.actualStartTime > payload.actualEndTime) {
    throw new Error("Actual end time cannot be earlier than the actual start time.");
  }

  const previousStatus = item.status;
  item.originalScheduledStart = item.originalScheduledStart || item.start;
  item.originalScheduledEnd = item.originalScheduledEnd || item.end;
  item.status = payload.status;
  item.actualStartTime = payload.actualStartTime || item.actualStartTime || null;
  item.actualEndTime = payload.actualEndTime || item.actualEndTime || null;
  item.remarks = payload.remarks.trim();
  item.lastUpdatedBy = {
    uid: actor.uid,
    name: actor.name || actor.uid,
    role: actor.role
  };
  item.updatedAt = nowIso();
  item.history = item.history || [];
  item.history.push(historyEntry({...item, status:previousStatus}, payload.status, actor, item.remarks, payload));
  setRoomStatus(item, payload.status);
  publish(item);
  return clone(item);
}

export async function extendClass(classId, payload = {}, actor) {
  requirePermission(actor, "extendClass", "Extend class");
  await delay();
  const item = mockData.timetable.find(entry => entry.id === classId);
  if (!item) throw new Error("Scheduled class not found.");
  if (!["ONGOING","EXTENDED"].includes(item.status)) throw new Error("Only an ongoing class can be extended.");
  if (!payload.remarks?.trim()) throw new Error("Remarks are required for a class extension.");

  let newEnd = payload.newEndTime;
  if (!newEnd && payload.additionalMinutes) {
    const base = item.extendedEndTime || item.actualEndTime || item.end;
    const [hours, minutes] = base.split(":").map(Number);
    const total = hours * 60 + minutes + Number(payload.additionalMinutes);
    newEnd = `${String(Math.floor(total / 60) % 24).padStart(2,"0")}:${String(total % 60).padStart(2,"0")}`;
  }
  const currentEnd = item.extendedEndTime || item.actualEndTime || item.end;
  if (!newEnd || newEnd <= currentEnd) throw new Error("The extended ending time must be later than the current ending time.");

  item.originalScheduledStart = item.originalScheduledStart || item.start;
  item.originalScheduledEnd = item.originalScheduledEnd || item.end;
  item.extendedEndTime = newEnd;
  item.isExtended = true;
  item.status = "ONGOING";
  item.remarks = payload.remarks.trim();
  item.lastUpdatedBy = {
    uid: actor.uid,
    name: actor.name || actor.uid,
    role: actor.role
  };
  item.updatedAt = nowIso();
  item.history = item.history || [];
  item.history.push(historyEntry(item, "EXTENDED", actor, item.remarks, {extendedEndTime:newEnd}));
  setRoomStatus(item, "ONGOING");
  publish(item);
  return clone(item);
}

export async function cancelClass(classId, reason = "", actor) {
  requirePermission(actor, "cancelClass", "Cancel class");
  await delay();
  const item = mockData.timetable.find(entry => entry.id === classId);
  if (!item) throw new Error("Scheduled class not found.");
  const previousStatus = item.status;
  item.status = "CANCELLED";
  item.cancellationReason = reason;
  item.lastUpdatedBy = {
    uid: actor.uid,
    name: actor.name || actor.uid,
    role: actor.role
  };
  item.history = item.history || [];
  item.history.push(historyEntry({...item, status: previousStatus}, "CANCELLED", actor, reason));
  setRoomStatus(item, "CANCELLED");
  publish(item);
  return clone(item);
}

export async function markClassCompleted(classId, actualCompletion, actor) {
  requirePermission(actor, "completeClass", "Mark class completed");
  await delay();
  const item = mockData.timetable.find(entry => entry.id === classId);
  if (!item) throw new Error("Scheduled class not found.");
  const scheduledEnd = item.extendedEndTime || item.end;
  if (actualCompletion > scheduledEnd) {
    throw new Error("Actual completion cannot be later than the scheduled or extended end time.");
  }
  const previousStatus = item.status;
  item.actualCompletion = actualCompletion;
  item.actualEndTime = actualCompletion;
  item.status = actualCompletion < scheduledEnd ? "COMPLETED_EARLY" : "COMPLETED";
  item.lastUpdatedBy = {
    uid: actor.uid,
    name: actor.name || actor.uid,
    role: actor.role
  };
  item.history = item.history || [];
  item.history.push(historyEntry({...item, status: previousStatus}, item.status, actor, "Class completed", {actualEndTime:actualCompletion}));
  setRoomStatus(item, "COMPLETED");
  publish(item);
  return clone(item);
}
