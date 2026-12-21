import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Megaphone, Heart, LayoutDashboard, Sparkles, LogIn, LogOut, X } from "lucide-react";
import { authClient } from "@/api/auth";

export default function QuickActions({user}) {
  const [open,setOpen]=useState(false),[signingOut,setSigningOut]=useState(false),[logoutError,setLogoutError]=useState(false);
  const rootRef=useRef(null), triggerRef=useRef(null), menuRef=useRef(null);
  const loggedIn=!!user?.id;
  const gate=path=>path === "/dashboard" ? path : loggedIn ? path : `/register?returnTo=${encodeURIComponent(path)}`;
  const actions=[
    {to:"/create?manual=1",label:"Launch Campaign — create a campaign",icon:Megaphone},
    {to:gate("/following"),label:"Saved / followed campaigns",icon:Heart},
    {to:gate("/dashboard"),label:"My campaigns and drafts",icon:LayoutDashboard},
    {to:gate("/mission"),label:"Campaign command center",icon:Sparkles},
  ];
  // Public browsing is open. Campaign creation is email-registered member-only.
  // Actually clear the session (like Profile/Dashboard/Devices) — navigating
  // to /login alone left the member signed in. Full-page assign after a
  // verified sign-out drops in-memory auth state; on failure stay put and
  // offer a retry instead of pretending to be logged out.
  const logout=async()=>{if(signingOut)return;setSigningOut(true);setLogoutError(false);
    try{const {error}=await authClient().auth.signOut();if(error)throw error;setOpen(false);window.location.assign("/login");}
    catch{setSigningOut(false);setLogoutError(true);}};
  const closeAndReturnFocus=()=>{setOpen(false);triggerRef.current?.focus();};
  // Menu dismissal/focus pattern: opening moves focus to the first item,
  // Escape closes and returns focus to the trigger, Tab closes (focus then
  // continues naturally), and a pointer press outside closes without
  // stealing focus from wherever the person pressed.
  useEffect(()=>{
    if(!open)return;
    menuRef.current?.querySelector('[role="menuitem"]:not([disabled])')?.focus();
    const onKey=(event)=>{
      if(event.key==="Escape"){event.preventDefault();closeAndReturnFocus();}
      else if(event.key==="Tab"){setOpen(false);}
      else if(event.key==="ArrowDown"||event.key==="ArrowUp"){
        const items=Array.from(menuRef.current?.querySelectorAll('[role="menuitem"]:not([disabled])')||[]);
        const current=items.indexOf(document.activeElement);
        if(current===-1)return;
        event.preventDefault();
        const next=event.key==="ArrowDown"?(current+1)%items.length:(current-1+items.length)%items.length;
        items[next]?.focus();
      }
    };
    const onPointerDown=(event)=>{if(!rootRef.current?.contains(event.target))setOpen(false);};
    document.addEventListener("keydown",onKey);
    document.addEventListener("pointerdown",onPointerDown);
    return()=>{document.removeEventListener("keydown",onKey);document.removeEventListener("pointerdown",onPointerDown);};
  },[open]);
  return <div ref={rootRef} className="ifund-quick-actions fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6 left-3 md:left-6 right-auto z-30 flex flex-col items-start gap-2">
    {open&&<div ref={menuRef} id="ifund-quick-actions-menu" className="flex max-h-[min(18rem,45dvh)] max-w-[calc(100vw-1.5rem)] flex-col items-stretch gap-2 overflow-y-auto overscroll-contain p-1 mb-1" role="menu" aria-label="Quick campaign and account actions">
      {actions.map(({to,label,icon:Icon})=><Link role="menuitem" key={label} to={to}
        onClick={()=>setOpen(false)} className="flex items-center gap-2 min-h-11">
        <span className="text-xs font-semibold text-white bg-slate-900 border border-cyan-300/30 rounded-lg px-3 py-2 shadow-xl min-w-0 break-words">{label}</span>
        <span className="w-10 h-10 shrink-0 rounded-full bg-slate-900 border border-white/30 flex items-center justify-center text-white shadow-xl"><Icon className="w-4 h-4" aria-hidden="true"/></span>
      </Link>)}
      {loggedIn?<button type="button" role="menuitem" disabled={signingOut} onClick={logout}
        className="flex items-center gap-2 min-h-11">
        <span className="text-xs font-semibold text-white bg-slate-900 rounded-lg px-3 py-2 shadow-xl">{signingOut?"Signing out…":logoutError?"Log out failed — tap to retry":"Log out"}</span>
        <span className="w-10 h-10 shrink-0 rounded-full bg-slate-900 border border-white/30 flex items-center justify-center text-white"><LogOut className="w-4 h-4" aria-hidden="true"/></span>
      </button>:<Link role="menuitem" to="/login" onClick={()=>setOpen(false)} className="flex items-center gap-2 min-h-11">
        <span className="text-xs font-semibold text-white bg-slate-900 rounded-lg px-3 py-2 shadow-xl">Log in</span>
        <span className="w-10 h-10 shrink-0 rounded-full bg-slate-900 border border-white/30 flex items-center justify-center text-white"><LogIn className="w-4 h-4" aria-hidden="true"/></span>
      </Link>}
    </div>}
    {/* Labelled glass pill, never icon-only: "+ Launch" is visible text
        (the aria-label contains it) in both themes, 48px tall. */}
    <button type="button" ref={triggerRef} onClick={()=>open?closeAndReturnFocus():setOpen(true)}
      className="inline-flex min-h-12 items-center gap-1.5 rounded-full bg-cyan-400/90 backdrop-blur text-slate-950 shadow-xl border-2 border-slate-950 px-4 text-sm font-bold hover:bg-cyan-300"
      aria-label={open?"Close quick actions":"Launch — open quick actions"} aria-expanded={open}
      aria-haspopup="menu" aria-controls="ifund-quick-actions-menu">{open?<><X className="w-5 h-5" aria-hidden="true"/><span>Close</span></>:<><Plus className="w-5 h-5" aria-hidden="true"/><span>Launch</span></>}</button>
  </div>;
}
