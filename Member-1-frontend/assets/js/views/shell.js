import {icon,refreshIcons} from "../core/ui.js";
import {roles,routeLabels,routeIcons} from "../core/role-config.js";
export function shellView({user,route,content,onNavigate,onLogout,onToggleNotifications}){
  const config=roles[user.role]||roles.student;
  const initials=user.name.split(" ").map(word=>word[0]).slice(0,2).join("").toUpperCase();
  const app=document.querySelector("#app");
  app.innerHTML=`<div class="app-shell"><aside class="sidebar ${route?"":""}" id="sidebar"><a href="#dashboard" class="brand"><span class="brand-mark">${icon("school",24)}</span>CampusSync</a><div class="sidebar-label">Workspace</div>${config.nav.map(item=>`<a class="nav-link ${route===item?"active":""}" href="#${item}" data-route="${item}">${icon(routeIcons[item])}<span>${routeLabels[item]}</span></a>`).join("")}<div class="sidebar-footer"><strong>${config.label}</strong><span>Authorized workspace</span></div></aside><div class="sidebar-overlay" id="sidebar-overlay"></div><main class="main-shell"><header class="topbar"><div class="topbar-left"><button class="icon-button mobile-menu" id="menu" aria-label="Open menu">${icon("menu")}</button><div class="search-box">${icon("search")}<input aria-label="Global search" placeholder="Search rooms, bookings, complaints..."></div></div><div class="topbar-actions"><button class="icon-button" id="notifications" aria-label="Notifications">${icon("bell")}<span class="notification-dot"></span></button><button class="profile-button" id="profile"><span class="avatar">${initials}</span><span class="profile-copy"><strong>${user.name}</strong><span>${config.label}</span></span>${icon("chevron-down",15)}</button></div></header><section class="page">${content}</section></main></div>`;
  app.querySelectorAll("[data-route]").forEach(link=>link.addEventListener("click",()=>{onNavigate(link.dataset.route);app.querySelector("#sidebar").classList.remove("open");app.querySelector("#sidebar-overlay").classList.remove("open")}));
  app.querySelector("#menu").addEventListener("click",()=>{app.querySelector("#sidebar").classList.toggle("open");app.querySelector("#sidebar-overlay").classList.toggle("open")});
  app.querySelector("#sidebar-overlay").addEventListener("click",()=>{app.querySelector("#sidebar").classList.remove("open");app.querySelector("#sidebar-overlay").classList.remove("open")});
  app.querySelector("#notifications").addEventListener("click",onToggleNotifications);
  app.querySelector("#profile").addEventListener("click",()=>onNavigate("profile"));refreshIcons();
}


