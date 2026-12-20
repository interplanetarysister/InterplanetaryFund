import React from "react";
import ReactDOM from "react-dom/client";
import App from "@/App.jsx";
import ErrorBoundary from "@/components/ErrorBoundary";
import "@/index.css";
import "@/styles/ifund-next-cosmic.css";
import "@/styles/nav-stage.css";
import "@/styles/campaign-theme.css";
import "@/styles/visual-redesign.css";
import { installNativeApiTransport } from "@/lib/nativeApi";
import { installNativePublicLinks } from "@/lib/nativeLinks";
import { installNativeAuthLinks } from "@/lib/nativeAuthLinks";
import { captureInstallPrompt, registerServiceWorker } from "@/lib/installPrompt";
import NativeConnectivityBanner from "@/components/native/NativeConnectivityBanner";

// Only bundled iOS/Android clients redirect their /api calls to canonical HTTPS.
// The website and non-IFund network requests remain untouched.
installNativeApiTransport();
installNativePublicLinks();
installNativeAuthLinks();

// Capture the one-shot beforeinstallprompt event at boot, before any lazy
// page loads, and register the service worker Chrome requires before it
// fires at all. Both are progressive enhancement: failures leave the
// download page's guided fallback intact and never break boot.
captureInstallPrompt();
registerServiceWorker();

ReactDOM.createRoot(document.getElementById("root")).render(
  <ErrorBoundary><NativeConnectivityBanner /><App /></ErrorBoundary>
);
