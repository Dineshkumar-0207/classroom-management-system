import {services, serviceError} from "../core/service-adapter.js";
import {icon, badge, modal, toast, escapeHtml} from "../core/ui.js";

export async function renderTimetable(user) {
  let entries = [];
  try {
    entries = await services.timetable.getTimetable();
  } catch (error) {
    toast("Unable to load timetable", serviceError(error), "error");
  }
  const isRep = user.role === "class_representative";
  const isStudent = user.role === "student";
  return `<header class="page-header"><div><span class="eyebrow">Academic schedule</span><h1 class="page-title">${isStudent ? "Daily & weekly timetable" : "Classroom schedule"}</h1><p class="page-subtitle">${isStudent ? "Live schedule, availability, extra classes, and extended timings." : "Manage class status, actual timings, extensions, and room release."}</p></div></header><section class="card pad"><div class="filters"><div class="field"><label>Department</label><select id="department"><option value="">All departments</option><option>CSE</option><option>ECE</option></select></div><div class="field"><label>Academic year</label><select><option>2026–27</option></select></div><div class="field"><label>Semester</label><select><option>Odd Semester</option></select></div><div class="field"><label>Section</label><select id="section"><option value="">All sections</option><option>3A</option><option>3B</option><option>2B</option></select></div></div><button class="btn" id="apply-timetable">${icon("filter",17)} Apply filters</button></section><article class="card pad" style="margin-top:1rem"><div class="table-wrap"><table><thead><tr><th>Time</th><th>Subject</th><th>Faculty</th><th>Room</th><th>Status</th><th>Last update</th><th>Action</th></tr></thead><tbody id="timetable-rows">${rows(entries, user)}</tbody></table></div></article>`;
}

function rows(entries, user) {
  const isRep = user.role === "class_representative";
  const isStudent = user.role === "student";
  return entries.length ? entries.map(item => {
    const end = item.extendedEndTime || item.end;
    const update = item.lastUpdatedBy ? `${escapeHtml(item.lastUpdatedBy.name)} · ${escapeHtml(item.lastUpdatedBy.role)}` : "No updates";
    const status = item.isExtended ? `${badge(item.status)} <span class="badge extended">Extended</span>` : badge(item.status);
    const actions = isRep ? repActions(item) : isStudent ? `<button class="btn small secondary" data-history="${item.id}">History</button>` : facultyActions(item, user);
    return `<tr><td>${item.start}–${end}${item.isExtended ? `<br><small class="text-muted">Original: ${item.originalScheduledEnd || item.end}</small>` : ""}</td><td><strong>${escapeHtml(item.subject)}</strong><br><span class="text-muted">${escapeHtml(item.department)} · ${escapeHtml(item.section)}</span></td><td>${escapeHtml(item.faculty)}</td><td>${escapeHtml(item.room)}</td><td>${status}${item.actualStartTime ? `<br><small>Actual start: ${item.actualStartTime}</small>` : ""}${item.actualEndTime ? `<br><small>Actual end: ${item.actualEndTime}</small>` : ""}</td><td>${update}${item.remarks ? `<br><small class="text-muted">${escapeHtml(item.remarks)}</small>` : ""}</td><td>${actions}</td></tr>`;
  }).join("") : `<tr><td colspan="7"><div class="empty-state">No scheduled classes.</div></td></tr>`;
}

function repActions(item) {
  if (item.status === "SCHEDULED") {
    return `<button class="btn small" data-status="${item.id}" data-value="ONGOING">Mark ongoing</button><button class="btn small danger" data-status="${item.id}" data-value="CANCELLED">Cancel</button>`;
  }
  if (item.status === "ONGOING") {
    return `<button class="btn small" data-status="${item.id}" data-value="COMPLETED">Completed</button><button class="btn small secondary" data-extend="${item.id}">Extend class</button><button class="btn small danger" data-status="${item.id}" data-value="CANCELLED">Cancel</button>`;
  }
  if (item.status === "CANCELLED") {
    return `<button class="btn small" data-status="${item.id}" data-value="SCHEDULED">Mark scheduled</button>`;
  }
  return `<button class="btn small secondary" data-history="${item.id}">History</button>`;
}

function facultyActions(item, user) {
  if (user.role !== "faculty" || item.status !== "SCHEDULED") return "";
  return `<button class="btn small secondary" data-complete="${item.id}">Mark completed</button><button class="btn small danger" data-cancel="${item.id}">Cancel</button>`;
}

export function bindTimetable(user) {
  const tbody = document.querySelector("#timetable-rows");
  async function refresh() {
    try {
      const entries = await services.timetable.getTimetable({department: document.querySelector("#department").value, section: document.querySelector("#section").value});
      tbody.innerHTML = rows(entries, user);
    } catch (error) {
      toast("Refresh failed", serviceError(error), "error");
    }
  }
  document.querySelector("#apply-timetable").addEventListener("click", refresh);
  tbody.addEventListener("click", event => {
    const status = event.target.closest("[data-status]");
    const extend = event.target.closest("[data-extend]");
    const history = event.target.closest("[data-history]");
    const complete = event.target.closest("[data-complete]");
    const cancel = event.target.closest("[data-cancel]");
    if (status) openStatusDialog(status.dataset.status, status.dataset.value, user, refresh);
    if (extend) openExtendDialog(extend.dataset.extend, user, refresh);
    if (history) openHistory(history.dataset.history);
    if (complete) openFacultyCompletion(complete.dataset.complete, user, refresh);
    if (cancel) cancelFacultyClass(cancel.dataset.cancel, user, refresh);
  });
  const unsubscribe = services.timetable.subscribeTimetable(() => refresh());
  const online = () => refresh();
  const offline = () => toast("Connection lost", "Changes will sync when the connection returns.", "error");
  window.addEventListener("online", online);
  window.addEventListener("offline", offline);
  return () => {
    unsubscribe();
    window.removeEventListener("online", online);
    window.removeEventListener("offline", offline);
  };
}

async function getEntry(id) {
  const entries = await services.timetable.getTimetable({id});
  return entries[0];
}

async function openStatusDialog(id, status, user, refresh) {
  let entry;
  try {
    entry = await getEntry(id);
  } catch (error) {
    toast("Unable to load class", serviceError(error), "error");
    return;
  }
  const currentTime = new Date().toTimeString().slice(0,5);
  const timeField = status === "ONGOING"
    ? `<div class="field"><label>Actual start time</label><input id="actual-start" type="time" value="${currentTime}" required></div>`
    : status === "COMPLETED"
      ? `<div class="field"><label>Actual end time</label><input id="actual-end" type="time" value="${currentTime}" required></div>`
      : "";
  const dialog = modal({title:`Mark class ${status.toLowerCase()}`,body:`<p>${escapeHtml(entry.subject)} · ${escapeHtml(entry.room)}</p><div class="detail-grid"><div class="detail-item"><span>Original schedule</span><strong>${entry.start}–${entry.end}</strong></div><div class="detail-item"><span>Current status</span><strong>${badge(entry.status)}</strong></div>${timeField}</div><div class="field" style="margin-top:1rem"><label>Remarks</label><textarea id="status-remarks" required placeholder="Explain this schedule change"></textarea></div>`,footer:`<button class="btn secondary" data-close-dialog>Cancel</button><button class="btn" id="save-status">Save status</button>`});
  dialog.backdrop.querySelector("[data-close-dialog]").addEventListener("click", dialog.close);
  dialog.backdrop.querySelector("#save-status").addEventListener("click", async () => {
    const payload = {status, remarks:dialog.backdrop.querySelector("#status-remarks").value};
    if (status === "ONGOING") payload.actualStartTime = dialog.backdrop.querySelector("#actual-start").value;
    if (status === "COMPLETED") payload.actualEndTime = dialog.backdrop.querySelector("#actual-end").value;
    try {
      await services.timetable.updateClassStatus(id, payload, user);
      dialog.close();
      toast("Status updated", `${entry.subject} is now ${status.toLowerCase()}.`, "success");
      await refresh();
    } catch (error) {
      toast("Update rejected", serviceError(error), "error");
    }
  });
}

async function openExtendDialog(id, user, refresh) {
  let entry;
  try {
    entry = await getEntry(id);
  } catch (error) {
    toast("Unable to load class", serviceError(error), "error");
    return;
  }
  const dialog = modal({title:"Extend class",body:`<p>Set a new ending time for ${escapeHtml(entry.subject)}. The original scheduled end remains recorded.</p><div class="detail-grid"><div class="detail-item"><span>Original end</span><strong>${entry.originalScheduledEnd || entry.end}</strong></div><div class="detail-item"><span>Current end</span><strong>${entry.extendedEndTime || entry.end}</strong></div></div><div class="field-row" style="margin-top:1rem"><div class="field"><label>New ending time</label><input id="new-end" type="time" required></div><div class="field"><label>Additional minutes</label><input id="additional-minutes" type="number" min="1" placeholder="Optional"></div></div><div class="field" style="margin-top:1rem"><label>Remarks</label><textarea id="extend-remarks" required placeholder="Explain why the class is extended"></textarea></div>`,footer:`<button class="btn secondary" data-close-dialog>Cancel</button><button class="btn" id="save-extension">Extend class</button>`});
  dialog.backdrop.querySelector("[data-close-dialog]").addEventListener("click", dialog.close);
  dialog.backdrop.querySelector("#save-extension").addEventListener("click", async () => {
    const payload = {
      newEndTime:dialog.backdrop.querySelector("#new-end").value,
      additionalMinutes:dialog.backdrop.querySelector("#additional-minutes").value,
      remarks:dialog.backdrop.querySelector("#extend-remarks").value
    };
    try {
      await services.timetable.extendClass(id, payload, user);
      dialog.close();
      toast("Class extended", `${entry.subject} now ends at ${payload.newEndTime || "the new time"}.`, "success");
      await refresh();
    } catch (error) {
      toast("Extension rejected", serviceError(error), "error");
    }
  });
}

async function openHistory(id) {
  try {
    const entry = await getEntry(id);
    const history = entry.history || [];
    modal({title:`Activity history · ${entry.subject}`,body:`<div class="detail-grid"><div class="detail-item"><span>Original schedule</span><strong>${entry.originalScheduledStart || entry.start}–${entry.originalScheduledEnd || entry.end}</strong></div><div class="detail-item"><span>Extended end</span><strong>${entry.extendedEndTime || "Not extended"}</strong></div></div><div class="timeline" style="margin-top:1.25rem">${history.length ? history.map(item => `<div class="timeline-item"><i class="timeline-dot"></i><strong>${item.previousStatus} → ${item.updatedStatus}</strong><span>${item.updatedAt}${item.updatedBy ? ` · ${escapeHtml(item.updatedBy.name)} (${escapeHtml(item.updatedBy.role)})` : ""}${item.remarks ? ` · ${escapeHtml(item.remarks)}` : ""}</span></div>`).join("") : `<div class="empty-state">No status changes recorded.</div>`}</div>`});
  } catch (error) {
    toast("Unable to load history", serviceError(error), "error");
  }
}

async function openFacultyCompletion(id, user, refresh) {
  try {
    const entry = await getEntry(id);
    const dialog = modal({title:"Mark class completed",body:`<p>${escapeHtml(entry.subject)} · ${escapeHtml(entry.room)}</p><div class="field"><label>Actual completion time</label><input id="faculty-end" type="time" value="${entry.end}" max="${entry.end}" required></div>`,footer:`<button class="btn secondary" data-close-dialog>Cancel</button><button class="btn" id="faculty-complete">Confirm</button>`});
    dialog.backdrop.querySelector("[data-close-dialog]").addEventListener("click", dialog.close);
    dialog.backdrop.querySelector("#faculty-complete").addEventListener("click", async () => {
      try {
        await services.timetable.markClassCompleted(id, dialog.backdrop.querySelector("#faculty-end").value, user);
        dialog.close();
        toast("Class completed", "The classroom was released.", "success");
        await refresh();
      } catch (error) {
        toast("Completion rejected", serviceError(error), "error");
      }
    });
  } catch (error) {
    toast("Unable to load class", serviceError(error), "error");
  }
}

async function cancelFacultyClass(id, user, refresh) {
  const reason = prompt("Reason for cancellation:");
  if (reason === null) return;
  try {
    await services.timetable.cancelClass(id, reason, user);
    toast("Class cancelled", "The timetable and room availability were updated.", "success");
    await refresh();
  } catch (error) {
    toast("Cancellation rejected", serviceError(error), "error");
  }
}
