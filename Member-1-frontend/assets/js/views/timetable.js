import {services, serviceError} from "../core/service-adapter.js";
import {icon, badge, modal, toast, escapeHtml} from "../core/ui.js";

export async function renderTimetable(user) {
  let entries = [];
  try {
    entries = await services.timetable.getTimetable();
  } catch (error) {
    toast("Unable to load timetable", serviceError(error), "error");
  }
  const canComplete = ["faculty","class_representative"].includes(user.role);
  const readOnly = user.role === "student";
  return `<header class="page-header"><div><span class="eyebrow">Academic schedule</span><h1 class="page-title">${readOnly ? "Daily & weekly timetable" : "Weekly timetable"}</h1><p class="page-subtitle">${readOnly ? "Read-only view of scheduled, ongoing, completed, and extended classes." : "View classes and release rooms when a class finishes early."}</p></div></header><section class="card pad"><div class="filters"><div class="field"><label>Department</label><select id="department"><option value="">All departments</option><option>CSE</option><option>ECE</option></select></div><div class="field"><label>Academic year</label><select><option>2026–27</option></select></div><div class="field"><label>Semester</label><select><option>Odd Semester</option></select></div><div class="field"><label>Section</label><select id="section"><option value="">All sections</option><option>3A</option><option>3B</option><option>2B</option></select></div></div><button class="btn" id="apply-timetable">${icon("filter",17)} Apply filters</button></section><article class="card pad" style="margin-top:1rem"><div class="table-wrap"><table><thead><tr><th>Time</th><th>Subject</th><th>Faculty</th><th>Room</th><th>Status</th>${readOnly ? "" : "<th>Action</th>"}</tr></thead><tbody id="timetable-rows">${rows(entries, canComplete, user, readOnly)}</tbody></table></div></article>`;
}

function rows(entries, canComplete, user, readOnly) {
  return entries.length ? entries.map(item => `<tr><td>${item.start}–${item.end}</td><td><strong>${escapeHtml(item.subject)}</strong><br><span class="text-muted">${escapeHtml(item.department)} · ${escapeHtml(item.section)}</span></td><td>${escapeHtml(item.faculty)}</td><td>${escapeHtml(item.room)}</td><td>${badge(item.status)}${item.actualCompletion ? `<br><small>Actual: ${item.actualCompletion}</small>` : ""}</td>${readOnly ? "" : `<td>${item.status === "SCHEDULED" && canComplete ? `<button class="btn small secondary" data-complete="${item.id}">${icon("circle-check",15)} Mark completed</button>` : ""}${item.status === "SCHEDULED" && user.role === "faculty" ? `<button class="btn small danger" data-cancel="${item.id}">Cancel</button>` : ""}</td>`}</tr>`).join("") : `<tr><td colspan="${readOnly ? 5 : 6}"><div class="empty-state">No scheduled classes.</div></td></tr>`;
}

export function bindTimetable(user) {
  const tbody = document.querySelector("#timetable-rows");
  const canComplete = ["faculty","class_representative"].includes(user.role);
  const readOnly = user.role === "student";
  async function apply() {
    try {
      const entries = await services.timetable.getTimetable({department: document.querySelector("#department").value, section: document.querySelector("#section").value});
      tbody.innerHTML = rows(entries, canComplete, user, readOnly);
    } catch (error) {
      toast("Filter failed", serviceError(error), "error");
    }
  }
  document.querySelector("#apply-timetable").addEventListener("click", apply);
  if (readOnly) return;
  tbody.addEventListener("click", event => {
    const complete = event.target.closest("[data-complete]");
    const cancel = event.target.closest("[data-cancel]");
    if (complete) openCompletion(complete.dataset.complete, user);
    if (cancel) cancelClass(cancel.dataset.cancel, user);
  });
}

async function openCompletion(id, user) {
  let entry;
  try {
    [entry] = await services.timetable.getTimetable({id});
  } catch (error) {
    toast("Unable to load class", serviceError(error), "error");
    return;
  }
  if (!entry) {
    toast("Class not found", "The scheduled class could not be loaded.", "error");
    return;
  }
  const dialog = modal({title:"Mark class completed",body:`<p>Confirm the actual completion time. The classroom will only be released after backend validation.</p><div class="detail-grid"><div class="detail-item"><span>Subject</span><strong>${escapeHtml(entry.subject)}</strong></div><div class="detail-item"><span>Department / Section</span><strong>${escapeHtml(entry.department)} / ${escapeHtml(entry.section)}</strong></div><div class="detail-item"><span>Faculty</span><strong>${escapeHtml(entry.faculty)}</strong></div><div class="detail-item"><span>Classroom</span><strong>${escapeHtml(entry.room)}</strong></div><div class="detail-item"><span>Scheduled</span><strong>${entry.start}–${entry.end}</strong></div><div class="field"><label for="actual-time">Actual completion time</label><input id="actual-time" type="time" value="${entry.end}" max="${entry.end}" required></div></div><label class="check" style="margin-top:1rem"><input id="confirm-completion" type="checkbox"> I confirm this class has ended at the selected time.</label>`,footer:`<button class="btn secondary" data-close-dialog>Cancel</button><button class="btn" id="confirm-completion-button" disabled>${icon("circle-check",17)} Confirm completion</button>`});
  const checkbox = dialog.backdrop.querySelector("#confirm-completion");
  const button = dialog.backdrop.querySelector("#confirm-completion-button");
  checkbox.addEventListener("change", () => button.disabled = !checkbox.checked);
  dialog.backdrop.querySelector("[data-close-dialog]").addEventListener("click", dialog.close);
  button.addEventListener("click", async () => {
    const time = dialog.backdrop.querySelector("#actual-time").value;
    button.disabled = true;
    try {
      const result = await services.timetable.markClassCompleted(id, time, user);
      dialog.close();
      toast(result.status === "COMPLETED_EARLY" ? "Class completed early" : "Class completed", result.status === "COMPLETED_EARLY" ? `Room ${result.room} was released from ${time} to ${result.end}.` : `Room ${result.room} was released at the scheduled end time.`, "success");
      const entries = await services.timetable.getTimetable();
      document.querySelector("#timetable-rows").innerHTML = rows(entries, ["faculty","class_representative"].includes(user.role), user, false);
    } catch (error) {
      button.disabled = false;
      toast("Completion rejected", serviceError(error), "error");
    }
  });
}

async function cancelClass(id, user) {
  const reason = prompt("Reason for cancellation:");
  if (reason === null) return;
  try {
    await services.timetable.cancelClass(id, reason, user);
    toast("Class cancelled", "The timetable and room availability were updated.", "success");
    const entries = await services.timetable.getTimetable();
    document.querySelector("#timetable-rows").innerHTML = rows(entries, true, user, false);
  } catch (error) {
    toast("Cancellation rejected", serviceError(error), "error");
  }
}
