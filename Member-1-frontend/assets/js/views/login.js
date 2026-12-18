import {icon,refreshIcons} from "../core/ui.js";
export function loginView(onLogin){
  let role="admin";
  const app=document.querySelector("#app");
  app.innerHTML=`<main class="login-page"><section class="login-card"><aside class="login-visual"><div class="brand"><span class="brand-mark">${icon("school",24)}</span>CampusSync</div><div><h1>One campus. Every room in sync.</h1><p>Plan schedules, release classrooms instantly, and keep campus infrastructure moving.</p></div><small>Smart Campus Operations Platform</small></aside><form class="login-form"><span class="eyebrow">Welcome back</span><h2>Sign in to CampusSync</h2><p>Choose a role to preview its authorized interface.</p><div class="field"><label for="email">Campus email</label><input id="email" type="email" value="demo@campussync.edu" required></div><div class="field"><label for="password">Password</label><input id="password" type="password" value="demo123" required></div><label>Role preview</label><div class="role-grid">${[["admin","Admin"],["hod","HOD"],["faculty","Faculty"],["student","Student"],["class_representative","Class Rep"],["lab_incharge","Lab In-charge"],["maintenance_staff","Maintenance"]].map(([value,label])=>`<button type="button" class="role-option ${value===role?"active":""}" data-role="${value}">${label}</button>`).join("")}</div><button class="btn" type="submit">${icon("log-in")} Sign in</button></form></section></main>`;
  app.querySelectorAll("[data-role]").forEach(button=>button.addEventListener("click",()=>{role=button.dataset.role;app.querySelectorAll("[data-role]").forEach(item=>item.classList.toggle("active",item===button))}));
  app.querySelector("form").addEventListener("submit",event=>{event.preventDefault();onLogin({uid:`demo-${role}`,name:role==="admin"?"Asha Nair":role==="maintenance_staff"?"Ravi Kumar":"Demo User",email:app.querySelector("#email").value,role})});refreshIcons();
}


