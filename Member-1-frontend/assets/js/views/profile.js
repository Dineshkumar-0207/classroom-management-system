import {icon,toast} from "../core/ui.js";

export function renderProfile(user) {
  const roleLabels = {
    admin: "Administrator",
    hod: "HOD / Department Coordinator",
    faculty: "Faculty",
    student: "Student",
    class_representative: "Student Representative",
    lab_incharge: "Lab In-charge",
    maintenance_staff: "Maintenance Staff"
  };
  return `<header class="page-header"><div><span class="eyebrow">Account</span><h1 class="page-title">My profile</h1><p class="page-subtitle">View your CampusSync account details. Profile changes are handled by authorized administrators.</p></div></header><section class="card pad" style="max-width:720px"><div class="detail-grid"><div class="detail-item"><span>Name</span><strong>${user.name}</strong></div><div class="detail-item"><span>Campus email</span><strong>${user.email}</strong></div><div class="detail-item"><span>Role</span><strong>${roleLabels[user.role] || user.role}</strong></div><div class="detail-item"><span>Access level</span><strong>${user.role === "student" ? "Read-only" : "Role authorized"}</strong></div></div><div style="margin-top:1.25rem"><button class="btn secondary" id="logout">${icon("log-out",17)} Sign out</button></div></section>`;
}

export function bindProfile(onLogout) {
  document.querySelector("#logout").addEventListener("click", () => {
    if (confirm("Sign out of CampusSync?")) onLogout();
  });
}
