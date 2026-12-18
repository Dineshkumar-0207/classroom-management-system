import {store} from "./core/store.js";
import {Router} from "./core/router.js";
import {roles} from "./core/role-config.js";
import {refreshIcons} from "./core/ui.js";
import {shellView} from "./views/shell.js";
import {loginView} from "./views/login.js";
import {renderDashboard,bindDashboard} from "./views/dashboard.js";
import {renderCampus,bindCampus} from "./views/campus.js";
import {renderTimetable,bindTimetable} from "./views/timetable.js";
import {renderBookings,bindBookings} from "./views/booking.js";
import {renderComplaints,bindComplaints} from "./views/complaints.js";
import {renderMaintenance,bindMaintenance} from "./views/maintenance.js";
import {renderNotifications,bindNotifications,notificationPanel} from "./views/notifications.js";
import {renderProfile,bindProfile} from "./views/profile.js";

const routes={dashboard:true,campus:true,timetable:true,bookings:true,complaints:true,maintenance:true,notifications:true,profile:true};
const router=new Router(routes,route=>{store.set({route})});
let renderSequence=0;
let bindCleanup=()=>{};

async function renderApp(){
  const sequence=++renderSequence;
  bindCleanup();
  bindCleanup=()=>{};
  if(!store.state.user){loginView(user=>store.login(user));return}
  const user=store.state.user;let route=store.state.route||"dashboard";const config=roles[user.role]||roles.student;
  if(!config.nav.includes(route)){route="dashboard";store.set({route})}
  let content="";let bind=()=>{};
  try{
    if(route==="dashboard")content=await renderDashboard(user),bind=bindDashboard;
    else if(route==="campus")content=await renderCampus(),bind=bindCampus;
    else if(route==="timetable")content=await renderTimetable(user),bind=()=>bindTimetable(user);
    else if(route==="bookings")content=await renderBookings(user),bind=()=>bindBookings(user);
    else if(route==="complaints")content=renderComplaints(),bind=()=>bindComplaints(user);
    else if(route==="maintenance")content=await renderMaintenance(user),bind=()=>bindMaintenance(user);
    else if(route==="notifications")content=await renderNotifications(user),bind=()=>bindNotifications(user);
    else if(route==="profile")content=renderProfile(user),bind=()=>bindProfile(()=>store.logout());
  }catch(error){content=`<section class="card pad"><h1 class="page-title">Unable to load this page</h1><p class="text-muted">${error.message||"The requested view could not be loaded."}</p></section>`}
  if(sequence!==renderSequence)return;
  shellView({user,route,content,onNavigate:target=>router.navigate(target),onLogout:()=>store.logout(),onToggleNotifications:toggleNotificationPanel});
  bindCleanup=bind()||(()=>{});
  refreshIcons();
}
async function toggleNotificationPanel(){const existing=document.querySelector(".notification-panel");if(existing){existing.remove();return}await notificationPanel(store.state.user)}
store.restoreSession();store.subscribe(()=>renderApp());router.start();renderApp();


