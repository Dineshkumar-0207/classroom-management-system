export function icon(name,size=18){return`<i data-lucide="${name}" style="width:${size}px;height:${size}px"></i>`}
export function refreshIcons(){if(window.lucide)window.lucide.createIcons()}
export function toast(title,message,type="info"){
  let stack=document.querySelector(".toast-stack");if(!stack){stack=document.createElement("div");stack.className="toast-stack";document.body.append(stack)}
  const node=document.createElement("div");node.className=`toast ${type}`;
  node.innerHTML=`${icon(type==="success"?"circle-check":type==="error"?"circle-alert":"info")}<div><strong>${title}</strong><p>${message}</p></div>`;
  stack.append(node);refreshIcons();setTimeout(()=>node.remove(),4200)
}
export function modal({title,body,footer="",onOpen}){
  const backdrop=document.createElement("div");backdrop.className="modal-backdrop";
  backdrop.innerHTML=`<section class="modal" role="dialog" aria-modal="true" aria-label="${title}"><header class="modal-head"><h2>${title}</h2><button class="icon-button" data-close aria-label="Close">${icon("x")}</button></header><div class="modal-body">${body}</div>${footer?`<footer class="modal-foot">${footer}</footer>`:""}</section>`;
  document.body.append(backdrop);const close=()=>backdrop.remove();
  backdrop.querySelector("[data-close]").addEventListener("click",close);backdrop.addEventListener("click",event=>{if(event.target===backdrop)close()});
  document.addEventListener("keydown",function escape(event){if(event.key==="Escape"){close();document.removeEventListener("keydown",escape)}});if(onOpen)onOpen(backdrop);refreshIcons();return{backdrop,close}
}
export function badge(value){const normalized=String(value).toLowerCase().replace(/\s+/g,"_");const css=({under_maintenance:"maintenance",pending_recalculation:"pending"})[normalized]||normalized;return`<span class="badge ${css}">${String(value).replaceAll("_"," ")}</span>`}
export function escapeHtml(value=""){return String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"})[char])}



