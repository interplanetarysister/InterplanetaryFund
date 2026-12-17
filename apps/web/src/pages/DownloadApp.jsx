import React, { useEffect, useRef, useState } from "react";
// NOTE: this import sits directly after React on purpose. The branch forks
// from an older main (merge-base 4213ad8c) where main later inserted the
// CosmicEventBackground import after BrandLogo; placing this import at that
// same anchor made the PR unmergeable (both sides inserting at one spot),
// so it lives here, clear of main's import-block change.
import {
  consumeDeferredInstallPrompt,
  getDeferredInstallPrompt,
  isAppInstalled,
  onInstallPromptAvailable,
} from "@/lib/installPrompt";
import { Link } from "react-router-dom";
import { Download, Smartphone, MonitorDown, ArrowLeft } from "lucide-react";
import BrandLogo from "@/components/brand/BrandLogo";
import CosmicEventBackground from "@/components/cosmic/CosmicEventBackground";
import LegalFooter from "@/components/LegalFooter";

// Install the existing website as a browser-managed app. The site does not
// advertise an APK until a signed, public release URL has been verified.
export default function DownloadApp() {
  const [installPrompt, setInstallPrompt] = useState(null);
  const [installed, setInstalled] = useState(false);
  const [message, setMessage] = useState("");
  const instructionsRef = useRef(null);

  useEffect(() => {
    setInstalled(isAppInstalled());
    // The prompt is normally captured globally at app boot (see
    // src/lib/installPrompt.js, imported by main.jsx) because this page
    // loads lazily, after the browser's one-shot beforeinstallprompt has
    // already fired. Seed from the captured event and subscribe in case a
    // prompt arrives while this page is mounted.
    setInstallPrompt(getDeferredInstallPrompt());
    const unsubscribe = onInstallPromptAvailable((event) => setInstallPrompt(event));
    const onPrompt = (event) => {
      // Fallback for a prompt that fires while this page is mounted, e.g.
      // if the boot capture did not run. Same handling: hold the event
      // instead of letting the browser show its own mini-infobar.
      event.preventDefault();
      setInstallPrompt(event);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setMessage("IFund has been installed.");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      unsubscribe();
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const requestInstall = async () => {
    if (!installPrompt) {
      // No deferred prompt: Safari never fires beforeinstallprompt, and
      // Chrome/Edge only fire it when the install criteria are met, so the
      // button stays visible and points at the per-device steps instead of
      // disappearing. It never claims an install happened.
      const isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent || "");
      setMessage(
        isIOS
          ? "On iPhone or iPad, use Safari's Share menu, then Add to Home Screen — the steps are below."
          : "Your browser doesn't offer a one-tap install here yet — use its menu to install IFund. The steps for your device are below.",
      );
      instructionsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome !== "accepted") setMessage("You can install IFund later from your browser menu.");
    } catch {
      setMessage("Use your browser menu to install IFund.");
    } finally {
      // The deferred prompt is single-use: clear the globally captured copy
      // as well as this page's local state, so a second tap cannot re-prompt
      // with a spent event.
      consumeDeferredInstallPrompt();
      setInstallPrompt(null);
    }
  };

  return (
    <>
    <main className="mx-auto max-w-2xl px-5 py-12 sm:py-20 text-foreground">
      <CosmicEventBackground event="meteor-shower" />
      <div className="flex justify-center mb-6"><BrandLogo size="lg" nameClassName="text-foreground" /></div>
      <h1 className="font-display text-center text-3xl sm:text-4xl font-bold">Download IFund</h1>
      <p className="mx-auto mt-4 max-w-lg text-center text-muted-foreground">
        Add Interplanetary Fund to your phone or computer to open it like an app. No app-store account is required.
      </p>
      <div className="mt-8 rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <Download className="mx-auto h-9 w-9 text-primary" aria-hidden="true" />
        <h2 className="mt-3 text-xl font-semibold">Install the web app</h2>
        {installed ? (
          <p className="mt-3 text-sm text-muted-foreground" role="status">IFund is already installed on this device.</p>
        ) : (
          <button type="button" onClick={requestInstall}
            className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground hover:opacity-90">
            <Download className="h-5 w-5" /> Install IFund
          </button>
        )}
        {message && <p className="mt-3 text-sm" role="status">{message}</p>}
      </div>
      <div ref={instructionsRef} className="ifund-card-grid mt-8 grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-border p-5">
          <Smartphone className="h-6 w-6 text-primary" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-semibold">Phone or tablet</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Android: open Chrome's menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.
            On iPhone or iPad, use Safari's Share menu, then <strong>Add to Home Screen</strong>.
          </p>
        </div>
        <div className="rounded-2xl border border-border p-5">
          <MonitorDown className="h-6 w-6 text-primary" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-semibold">Computer</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            In Chrome or Edge, choose the install icon in the address bar or use the browser menu's install option.
          </p>
        </div>
      </div>
      <p className="mt-6 text-sm text-muted-foreground">
        Android APK downloads are offered only when a signed public IFund release is available. This browser install does not download an APK.
      </p>
      <Link to="/" className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" /> Back to homepage
      </Link>
    </main>
    <LegalFooter />
    </>
  );
}
