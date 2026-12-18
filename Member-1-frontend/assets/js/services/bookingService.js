import {mockData, clone, delay} from "./mock-data.js";
import {requirePermission} from "../core/authorization.js";

export async function searchRooms(criteria = {}) {
  await delay();
  return clone(mockData.rooms.filter(room =>
    (!criteria.capacity || room.capacity >= Number(criteria.capacity)) &&
    (!criteria.building || room.building === criteria.building) &&
    (!criteria.type || room.type === criteria.type) &&
    (!criteria.facility || room.facilities.includes(criteria.facility)) &&
    room.status === "AVAILABLE"
  ));
}

export async function createBooking(payload, actor) {
  requirePermission(actor, "createBooking", "Create booking");
  await delay();
  if (!payload.room || !payload.date || !payload.start || !payload.end) throw new Error("Room, date and time range are required.");
  if (payload.start >= payload.end) throw new Error("End time must be later than start time.");
  const activeClass = mockData.timetable.find(item =>
    item.room === payload.room &&
    item.date === payload.date &&
    ["SCHEDULED","ONGOING","EXTENDED"].includes(item.status) &&
    payload.start < (item.extendedEndTime || item.actualEndTime || item.end) &&
    payload.end > item.start
  );
  if (activeClass) throw new Error(`The room is occupied by ${activeClass.subject} until ${activeClass.extendedEndTime || activeClass.actualEndTime || activeClass.end}.`);
  const conflict = mockData.bookings.find(item =>
    item.room === payload.room &&
    item.date === payload.date &&
    payload.start < item.end &&
    payload.end > item.start &&
    item.status !== "CANCELLED"
  );
  if (conflict) throw new Error(`The room conflicts with booking ${conflict.id}.`);
  const booking = {id:`BK-${1000 + mockData.bookings.length + 1}`, ...payload, ownerUid: actor.uid, status:"PENDING_APPROVAL"};
  mockData.bookings.push(booking);
  return clone(booking);
}

export async function getBookingHistory(actor) {
  requirePermission(actor, "viewBookingHistory", "View booking history");
  await delay();
  const history = actor.role === "student"
    ? mockData.bookings.filter(item => item.ownerUid === actor.uid)
    : mockData.bookings;
  return clone(history);
}

export async function cancelBooking(id, actor) {
  requirePermission(actor, "cancelBooking", "Cancel booking");
  await delay();
  const booking = mockData.bookings.find(item => item.id === id);
  if (!booking) throw new Error("Booking not found.");
  booking.status = "CANCELLED";
  return clone(booking);
}
