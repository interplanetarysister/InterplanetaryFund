// The five stable member bottom destinations (UX Slice 3 owner plan:
// Discover, Create, My Campaigns, AI Team, Profile) and the signed-out
// public set (Discover, Create, AI Team, Help, Log in) are shared by the responsive
// web app and installed mobile PWA. Restricted destinations show login
// or plan access. Destinations/labels live in lib/navModel.mjs.
export const AUTH_TABS = Object.freeze(['/dashboard','/campaigns','/create','/social','/agents']);
export const PUBLIC_TABS = Object.freeze(['/','/discover','/create','/social','/agents']);
// Which bottom tab "owns" a page, for the active pill and back fallback.
// Every prefix is a final route or a legacy alias that lands there.
const PREFIXES=Object.freeze({
  '/discover':['/discover','/campaign','/institutions','/fund-your-mission','/planetary-impact','/globe'],
  '/campaigns':['/campaigns','/workspace','/discover','/campaign'],
  '/social':['/social','/community','/blogs','/news','/events'],
  '/create':['/create','/what-if','/templates'],
  '/dashboard':['/dashboard','/missions','/finances','/withdrawals','/following','/engagement','/donors','/ledger','/giving','/profile','/connections','/permissions','/plans'],
  '/':['/','/help','/our-story','/walkthrough','/download'],
  '/agents':['/agents','/mission','/messaging','/media-studio','/analytics','/communications','/strategy'],
  '/profile':['/profile','/u','/my-blog','/publication','/connections','/permissions','/devices','/plans','/subscriptions','/mail','/inbox','/notifications'],
  '/help':['/help'],
  '/login':['/login','/register','/forgot-password'],
});
export function owningNavigationTab(pathname,isAuthenticated=false) {
  const tabs=isAuthenticated?AUTH_TABS:PUBLIC_TABS;
  for(const tab of tabs) {
    if((PREFIXES[tab]||[tab]).some(prefix=>pathname===prefix||pathname.startsWith(prefix+'/')))
      return tab;
  }
  return null;
}
export function navigationBackFallback(pathname,isAuthenticated=false){
  return owningNavigationTab(pathname,isAuthenticated)||(isAuthenticated?'/dashboard':'/');
}
export function canReturnWithinApp(historyState){
  return Number.isInteger(historyState?.idx)&&historyState.idx>0;
}


// Match React Router's same-tab link semantics. The side effects of a
// navigation (drawer dismissal, chat and feedback) must not run when someone
// opens a link in a separate tab or another handler cancels the activation.
export function isCurrentTabActivation(event) {
  const target = event?.currentTarget?.getAttribute?.("target");
  return !!event && !event.defaultPrevented && event.button === 0
    && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey
    && (!target || target === "_self");
}
