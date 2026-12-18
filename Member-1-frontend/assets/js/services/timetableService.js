import {mockData, clone, delay} from "./mock-data.js";
import {requirePermission} from "../core/authorization.js";

export async function getTimetable(filters = {}) {
  await delay();
  return clone(mockData.timetable.filter(item =>
    Object.entries(filters).every(([key,value]) => !value || item[key] === value)
  ));
}

export async function cancelClass(classId, reason = "", actor) {
  requirePermission(actor, "cancelClass", "Cancel class");
  await delay();
  const item = mockData.timetable.find(entry => entry.id === classId);
  if (!item) throw new Error("Scheduled class not found.");
  item.status = "CANCELLED";
  item.cancellationReason = reason;
  const room = mockData.rooms.find(entry => entry.room === item.room);
  if (room) {
    room.status = "AVAILABLE";
    room.bookings = [];
  }
  return clone(item);
}

export async function markClassCompleted(classId, actualCompletion, actor) {
  requirePermission(actor, "completeClass", "Mark class completed");
  await delay();
  const item = mockData.timetable.find(entry => entry.id === classId);
  if (!item) throw new Error("Scheduled class not found.");
  if (actualCompletion > item.end) throw new Error("Actual completion cannot be later than the scheduled end time.");
  item.actualCompletion = actualCompletion;
  item.status = actualCompletion < item.end ? "COMPLETED_EARLY" : "COMPLETED";
  const room = mockData.rooms.find(entry => entry.room === item.room);
  if (room) {
    room.status = "AVAILABLE";
    room.bookings = [];
  }
  return clone(item);
}
