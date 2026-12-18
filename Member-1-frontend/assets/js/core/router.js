export class Router{
  constructor(routes,onRoute){this.routes=routes;this.onRoute=onRoute;window.addEventListener("hashchange",()=>this.navigate(location.hash.slice(1),false))}
  navigate(route,updateHash=true){const target=this.routes[route]?route:"dashboard";if(updateHash)location.hash=target;this.onRoute(target)}
  start(){this.navigate(location.hash.slice(1)||"dashboard",false)}
}


