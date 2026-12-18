const sessionKey="campussync-session";
export const store={
  state:{user:null,route:"dashboard",sidebarOpen:false,notificationsOpen:false},listeners:new Set(),
  subscribe(listener){this.listeners.add(listener);return()=>this.listeners.delete(listener)},
  set(patch){this.state={...this.state,...patch};this.listeners.forEach(listener=>listener(this.state))},
  restoreSession(){try{this.state.user=JSON.parse(localStorage.getItem(sessionKey))}catch{this.state.user=null}},
  login(user){localStorage.setItem(sessionKey,JSON.stringify(user));this.set({user})},
  logout(){localStorage.removeItem(sessionKey);this.set({user:null,route:"dashboard"})}
};


