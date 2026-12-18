import {services, serviceError} from "../core/service-adapter.js";
import {icon, badge, toast, escapeHtml} from "../core/ui.js";

export async function renderBookings(user) {
  let history = [];
  try {
    history = await services.booking.getBookingHistory(user);
  } catch (error) {
    toast("Unable to load bookings", serviceError(error), "error");
  }

  if (user.role === "student") {
    return `<header class="page-header"><div><span class="eyebrow">Room booking</span><h1 class="page-title">My booking status</h1><p class="page-subtitle">Read-only view of your permitted booking history.</p></div></header><section class="card pad"><h2 class="section-title">Booking history</h2><div id="booking-history" class="table-wrap">${historyTable(history, true)}</div></section>`;
  }

  let rooms = [];
  try {
    rooms = await services.booking.searchRooms();
  } catch (error) {
    toast("Unable to load rooms", serviceError(error), "error");
  }

  return `<header class="page-header"><div><span class="eyebrow">Room booking</span><h1 class="page-title">Find & reserve a room</h1><p class="page-subtitle">Search suitable rooms, submit a request, and track approval.</p></div></header><section class="card pad"><h2 class="section-title">Search available rooms</h2><div class="filters"><div class="field"><label>Date</label><input id="search-date" type="date" value="2026-12-19"></div><div class="field"><label>Start time</label><input id="search-start" type="time" value="09:00"></div><div class="field"><label>End time</label><input id="search-end" type="time" value="10:00"></div><div class="field"><label>Capacity</label><input id="search-capacity" type="number" min="1" placeholder="Minimum capacity"></div><div class="field"><label>Building</label><select id="search-building"><option value="">All buildings</option><option>Main Block</option><option>Science Block</option><option>Innovation Hub</option></select></div><div class="field"><label>Room type</label><select id="search-type"><option value="">Any type</option><option>Classroom</option><option>Laboratory</option></select></div><div class="field"><label>Facility</label><select id="search-facility"><option value="">Any facility</option><option>Projector</option><option>Smart Board</option><option>Computers</option><option>AC</option><option>Wi-Fi</option></select></div><div class="filter-actions"><button class="btn" id="search-rooms">${icon("search",17)} Search</button></div></div><div id="room-results" class="room-grid">${roomResults(rooms)}</div></section><div class="grid cols-2" style="margin-top:1rem"><section class="card pad"><h2 class="section-title">Submit booking request</h2><form id="booking-form"><div class="field"><label>Selected room</label><select id="booking-room" required>${rooms.map(room => `<option value="${room.room}">${room.room} · ${room.type} · ${room.capacity} seats</option>`).join("")}</select></div><div class="field-row"><div class="field"><label>Date</label><input id="booking-date" type="date" value="2026-12-19" required></div><div class="field"><label>Users</label><input id="booking-users" type="number" min="1" value="20" required></div></div><div class="field-row"><div class="field"><label>Start</label><input id="booking-start" type="time" value="09:00" required></div><div class="field"><label>End</label><input id="booking-end" type="time" value="10:00" required></div></div><div class="field"><label>Purpose</label><textarea id="booking-purpose" required placeholder="Purpose of booking"></textarea></div><button class="btn" type="submit">${icon("calendar-plus",17)} Submit booking</button></form></section><section class="card pad"><h2 class="section-title">Booking history</h2><div id="booking-history" class="table-wrap">${historyTable(history, false)}</div></section></div>`;
}

function roomResults(rooms) {
  return rooms.length ? rooms.map(room => `<article class="room-card" data-select-room="${room.room}"><div class="room-head"><h3 class="room-title">${escapeHtml(room.room)}</h3>${badge("AVAILABLE")}</div><div class="room-meta"><span>${icon("users",15)} ${room.capacity}</span><span>${icon("building-2",15)} ${escapeHtml(room.building)}</span></div><div class="facility-list">${room.facilities.map(f => `<span class="facility">${escapeHtml(f)}</span>`).join("")}</div></article>`).join("") : `<div class="empty-state card">No suitable rooms found.</div>`;
}

function historyTable(history, readOnly) {
  return history.length ? `<table><thead><tr><th>Room</th><th>When</th><th>Status</th>${readOnly ? "" : "<th></th>"}</tr></thead><tbody>${history.map(item => `<tr><td>${escapeHtml(item.room)}</td><td>${item.date}<br>${item.start}–${item.end}</td><td>${badge(item.status)}</td>${readOnly ? "" : `<td>${item.status !== "CANCELLED" ? `<button class="btn small secondary" data-cancel-booking="${item.id}">Cancel</button>` : ""}</td>`}</tr>`).join("")}</tbody></table>` : `<div class="empty-state">No booking history.</div>`;
}

export function bindBookings(user) {
  if (user.role === "student") return;
  const results = document.querySelector("#room-results");
  document.querySelector("#search-rooms").addEventListener("click", async () => {
    try {
      const rooms = await services.booking.searchRooms({capacity: document.querySelector("#search-capacity").value, building: document.querySelector("#search-building").value, type: document.querySelector("#search-type").value, facility: document.querySelector("#search-facility").value});
      results.innerHTML = roomResults(rooms);
    } catch (error) {
      toast("Search failed", serviceError(error), "error");
    }
  });
  results.addEventListener("click", event => {
    const card = event.target.closest("[data-select-room]");
    if (card) {
      document.querySelector("#booking-room").value = card.dataset.selectRoom;
      document.querySelector("#booking-form").scrollIntoView({behavior: "smooth"});
    }
  });
  document.querySelector("#booking-form").addEventListener("submit", async event => {
    event.preventDefault();
    const payload = {room: document.querySelector("#booking-room").value, date: document.querySelector("#booking-date").value, start: document.querySelector("#booking-start").value, end: document.querySelector("#booking-end").value, purpose: document.querySelector("#booking-purpose").value, users: Number(document.querySelector("#booking-users").value)};
    try {
      const booking = await services.booking.createBooking(payload, user);
      toast("Booking submitted", `${booking.id} is ${booking.status.replaceAll("_"," ").toLowerCase()}.`, "success");
      await refreshHistory(user);
    } catch (error) {
      toast("Booking rejected", serviceError(error), "error");
      try {
        const alternatives = await services.booking.searchRooms({capacity: payload.users});
        results.innerHTML = roomResults(alternatives);
        toast("Alternative rooms", "Suitable alternatives are shown above.", "info");
      } catch {}
    }
  });
  document.querySelector("#booking-history").addEventListener("click", async event => {
    const button = event.target.closest("[data-cancel-booking]");
    if (!button) return;
    try {
      await services.booking.cancelBooking(button.dataset.cancelBooking, user);
      toast("Booking cancelled", "The booking was cancelled successfully.", "success");
      await refreshHistory(user);
    } catch (error) {
      toast("Cancellation rejected", serviceError(error), "error");
    }
  });
}

async function refreshHistory(user) {
  const history = await services.booking.getBookingHistory(user);
  document.querySelector("#booking-history").innerHTML = historyTable(history, false);
}
