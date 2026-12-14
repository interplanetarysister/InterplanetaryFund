import React from "react";
import { Link } from "react-router-dom";
import MobileStoreDeleteAccount from "@/mobile/MobileStoreDeleteAccount";
import CosmicEventBackground from "@/components/cosmic/CosmicEventBackground";
import LegalFooter from "@/components/LegalFooter";

// Same direct request + status verification on the website and in signed app.
// Public resource remains accessible without having to reinstall either app.
export default function DeleteAccount(){
  return <div className="min-h-screen bg-[#091821] text-slate-100">
    <main className="px-4 py-10 sm:px-6">
    <CosmicEventBackground event="starfield" />
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="space-y-3">
        <Link to="/" className="inline-flex min-h-11 items-center text-emerald-200 underline">
          Interplanetary Fund home
        </Link>
        <p className="text-xs font-bold uppercase tracking-[.2em] text-emerald-200">Account and privacy</p>
      </header>
      <MobileStoreDeleteAccount returnTo="/profile" webMode />
      <p className="border-t border-white/15 py-6 text-xs text-slate-300">This page is available without the mobile app. Signed-in requests are submitted directly to the official IFund account-deletion queue. No monetary payment is required.</p>
    </div>
    </main>
    <LegalFooter tone="dark" />
  </div>;
}
