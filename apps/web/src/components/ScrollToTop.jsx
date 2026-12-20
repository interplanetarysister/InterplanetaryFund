import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const getHashId = (hash) => {
  try { return decodeURIComponent(hash.slice(1)); }
  catch { return hash.slice(1); }
};

const getScrollTarget = () =>
  document.querySelector("[data-page-scroll]") ||
  document.getElementById("root") ||
  document.scrollingElement ||
  document.documentElement;

const scrollToStart = () => {
  const target = getScrollTarget();
  if (target && "scrollTo" in target) target.scrollTo({ top: 0, left: 0, behavior: "auto" });
  else window.scrollTo({ top: 0, left: 0, behavior: "auto" });
};

// How long a hash deep link waits for its target to render. Sections
// behind auth/data checks (e.g. /mail#outbox, /mail#business-mail)
// mount well after the first frame; the previous single 50ms attempt
// missed them, scrolled to the top, and never retried, so cold loads
// and notification proof/repair links landed at the top of the page.
const HASH_LANDING_WINDOW_MS = 6000;

// Land on the element named by `hash`, whenever it renders within the
// window. Returns a cleanup that cancels the landing. Any deliberate
// user scroll (wheel, touch drag, scroll keys) cancels it, so the
// landing never fights the member after they take over.
function landOnHash(hash) {
  const id = getHashId(hash);
  if (!id) return () => {};
  let cancelled = false;
  let landed = false;
  const timers = [];
  let observer = null;

  const cleanup = () => {
    cancelled = true;
    timers.forEach((timer) => window.clearTimeout(timer));
    observer?.disconnect();
    window.removeEventListener("wheel", cleanup);
    window.removeEventListener("touchmove", cleanup);
    window.removeEventListener("keydown", onKeydown);
  };
  const onKeydown = (event) => {
    if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) cleanup();
  };

  const attempt = () => {
    if (cancelled || landed) return;
    const target = document.getElementById(id);
    if (!target) return;
    landed = true;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    // Content above the target may still be expanding as async data
    // lands; one correction pass (only if the member has not scrolled)
    // keeps the landing on the proof/repair section instead of above it.
    timers.push(window.setTimeout(() => {
      if (cancelled) return;
      const rect = target.getBoundingClientRect();
      if (rect.top > window.innerHeight * 0.5 || rect.bottom < 0) {
        target.scrollIntoView({ behavior: "auto", block: "start" });
      }
      cleanup();
    }, 700));
    observer?.disconnect();
  };

  window.addEventListener("wheel", cleanup, { passive: true });
  window.addEventListener("touchmove", cleanup, { passive: true });
  window.addEventListener("keydown", onKeydown);

  attempt();
  if (!landed && typeof MutationObserver !== "undefined" && document.body) {
    observer = new MutationObserver(attempt);
    observer.observe(document.body, { childList: true, subtree: true });
  }
  // Observer covers renders; timers cover attribute/layout-only mounts
  // and bound the wait. If the target never appears, fall back to the
  // top instead of leaving the previous page's scroll position.
  [150, 400, 900, 1800, 3200].forEach((delay) => timers.push(window.setTimeout(attempt, delay)));
  timers.push(window.setTimeout(() => {
    if (!landed && !cancelled) scrollToStart();
    cleanup();
  }, HASH_LANDING_WINDOW_MS));

  return cleanup;
}

export default function ScrollToTop() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    let cancelLanding = hash ? landOnHash(hash) : null;
    if (!hash) scrollToStart();
    // Native hash changes (in-page anchors, links the router does not
    // see) land the same way, replacing any pending landing.
    const onHashChange = () => {
      cancelLanding?.();
      cancelLanding = window.location.hash ? landOnHash(window.location.hash) : null;
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      cancelLanding?.();
    };
  }, [pathname, hash]);

  return null;
}
