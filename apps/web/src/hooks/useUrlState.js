import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { normalizeEnumParam } from "@/lib/urlState.mjs";

// B4 (2026-12-12): the one tab/filter/section URL pattern.
// - State lives in the URL; switching pushes a history entry so
//   Back/Forward step through tabs the member opened.
// - Other query parameters and the hash are preserved on every switch.
// - Invalid or non-canonical values (?tab=bogus, ?tab=Stories,
//   ?category=MEDICAL) are normalized with a replace, so the bogus
//   value is never retained and no extra history entry is stacked.
//   An invalid value falls back and the parameter is removed (the
//   fallback stays implicit, matching a missing parameter).
export function useEnumParam({ param = "tab", allowed, fallback }) {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const raw = params.get(param);
  const { value, clean, valid } = normalizeEnumParam(raw, allowed, fallback);
  const allowedKey = (allowed || []).map((e) => (typeof e === "string" ? e : e?.id)).join(",");

  const write = useCallback((nextValue, { replace = false, remove = false } = {}) => {
    const next = new URLSearchParams(location.search);
    if (remove) next.delete(param);
    else next.set(param, nextValue);
    const search = next.toString();
    navigate(
      { pathname: location.pathname, search: search ? `?${search}` : "", hash: location.hash },
      { replace },
    );
  }, [location.pathname, location.search, location.hash, navigate, param]);

  useEffect(() => {
    if (!clean) return;
    // Valid-but-non-canonical (?tab=Stories) rewrites to the canonical
    // id; invalid (?tab=bogus) drops the parameter entirely.
    write(value, { replace: true, remove: !valid });
    // allowedKey guards against a changed allow-list; write/value/valid
    // capture the rest of the normalization inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clean, valid, value, allowedKey]);

  const setValue = useCallback((next, options) => {
    const normalized = normalizeEnumParam(next, allowed, fallback).value;
    write(normalized, options);
    // allowed is a module-level frozen list at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [write, fallback, allowedKey]);

  return [value, setValue];
}

// Hash direct-load scroll: when the URL carries a hash (e.g.
// /agents#ask-mission-control, /finances#giving-receipts), scroll the
// target into view once it exists. Sections that render after a fetch
// or an access check pass their readiness in `deps`; the scroll retries
// briefly while the target mounts. In-page anchor clicks keep working
// natively; this covers direct load / in-app link arrival, where the
// browser's own hash jump fires before React renders the section.
export function useHashScroll(deps = []) {
  const location = useLocation();
  const hash = location.hash;
  useEffect(() => {
    if (!hash || hash.length < 2) return undefined;
    let targetId;
    try { targetId = decodeURIComponent(hash.slice(1)); } catch { targetId = hash.slice(1); }
    let cancelled = false;
    const timers = [];
    const attempt = () => {
      if (cancelled) return true;
      const element = document.getElementById(targetId);
      if (!element) return false;
      element.scrollIntoView({ behavior: "smooth", block: "start" });
      return true;
    };
    const frame = requestAnimationFrame(() => {
      if (attempt()) return;
      // The section may mount after data/access resolves; retry for a
      // short window instead of giving up on the first frame.
      [150, 400, 900, 1800].forEach((delay) => {
        timers.push(setTimeout(attempt, delay));
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
    // deps: caller readiness signals (loaded status, access check).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, location.pathname, ...deps]);
}

const scrollContainer = () =>
  document.querySelector("[data-page-scroll]") || document.scrollingElement;

// Scroll restoration for list pages (Discover, Agents): the position is
// saved per pathname+search in sessionStorage as the member scrolls,
// and restored on Back/Forward (POP) and on reload/direct return to
// the same filtered URL. A fresh in-app PUSH to the page starts at the
// top as usual. `ready` gates restoration until the content that gives
// the page its height has rendered.
export function useScrollRestoration({ ready = true } = {}) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const key = `ifund:scroll:${location.pathname}${location.search}`;
  const restoredFor = useRef("");

  useEffect(() => {
    const container = scrollContainer();
    if (!container) return undefined;
    let frame = 0;
    const save = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        try { sessionStorage.setItem(key, String(container.scrollTop)); } catch { /* storage unavailable */ }
      });
    };
    container.addEventListener("scroll", save, { passive: true });
    return () => {
      container.removeEventListener("scroll", save);
      cancelAnimationFrame(frame);
      try { sessionStorage.setItem(key, String(container.scrollTop)); } catch { /* storage unavailable */ }
    };
  }, [key]);

  useEffect(() => {
    if (!ready || navigationType !== "POP" || restoredFor.current === key) return undefined;
    let saved = null;
    try { saved = Number(sessionStorage.getItem(key)); } catch { saved = null; }
    if (!Number.isFinite(saved) || saved <= 0) return undefined;
    restoredFor.current = key;
    const timers = [0, 150, 400].map((delay) => setTimeout(() => {
      const container = scrollContainer();
      if (container && Math.abs(container.scrollTop - saved) > 2) {
        container.scrollTo({ top: saved, behavior: "instant" });
      }
    }, delay));
    return () => timers.forEach(clearTimeout);
  }, [ready, navigationType, key]);
}
