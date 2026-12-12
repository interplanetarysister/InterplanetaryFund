import React from "react";

// Sitewide skip link: first focusable element on every route (mounted by
// GlobalAgentCompanion, which wraps Layout pages, standalone public pages,
// Home and the 404). Targets #main-content where a page provides it and
// falls back to the page's <main> / first heading so standalone pages that
// predate the id still receive focus instead of a dead anchor jump.
export default function SkipLink() {
  function skip(event) {
    const target = document.getElementById("main-content")
      || document.querySelector("main")
      || document.querySelector("h1");
    if (!target) return;
    event.preventDefault();
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: false });
    target.scrollIntoView({ block: "start" });
  }
  return <a href="#main-content" onClick={skip} className="ifund-skip-link">Skip to main content</a>;
}
