import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import { loadComponent } from "./helpers/render.js";

// Regression (2026-12-12, PR #469): B1/B2 removed Layout's
// `const title = pageTitle(pathname)` while the workspace bar still rendered
// `{title}`. Every route inside <Layout/> threw a ReferenceError and showed
// the error-boundary card in production, while Home/404 (outside Layout)
// kept working and the whole source-assertion suite stayed green. Render the
// real Layout for representative routes so a dangling identifier in the
// shell fails here instead of live.
let Layout;
test.before(async () => {
  // framer-motion (Layout's page transition) probes DOM globals at render.
  for (const name of ["SVGElement", "HTMLElement", "Element", "Node"]) {
    globalThis[name] ??= class {};
  }
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);
  globalThis.cancelAnimationFrame ??= clearTimeout;
  globalThis.matchMedia ??= () => ({
    matches: false, addEventListener() {}, removeEventListener() {},
    addListener() {}, removeListener() {},
  });
  if (typeof globalThis.window === "undefined") {
    const win = {
      location: { href: "http://localhost/", origin: "http://localhost" },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      addEventListener() {}, removeEventListener() {},
      matchMedia: globalThis.matchMedia,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
      innerWidth: 1280, innerHeight: 800, scrollY: 0,
      getComputedStyle: () => ({}),
    };
    win.self = win;
    win.top = win;
    globalThis.window = win;
  }
  Layout = (await loadComponent("src/components/Layout.jsx")).default;
});

const ROUTES = ["/discover", "/legal", "/faq", "/volunteer", "/plans"];

function renderLayoutAt(path) {
  const page = (label) => createElement("p", null, label);
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [path] },
      createElement(
        Routes,
        null,
        createElement(
          Route,
          { element: createElement(Layout) },
          ...ROUTES.map((route) =>
            createElement(Route, {
              key: route,
              path: route,
              element: page(`page:${route}`),
            }),
          ),
          createElement(Route, {
            path: "/pricing",
            element: createElement(Navigate, { to: "/plans", replace: true }),
          }),
        ),
      ),
    ),
  );
}

for (const route of ROUTES) {
  test(`Layout renders ${route} with its workspace title and outlet`, () => {
    const html = renderLayoutAt(route);
    assert.ok(html.includes(`page:${route}`), html.slice(0, 400));
    assert.match(html, /ifund-workspace-title[^>]*>[^<]+</, html.slice(0, 400));
    assert.doesNotMatch(html, /This page could not finish loading/);
  });
}

test("App error boundary resets when the route changes", () => {
  // A shell-level crash must not stick after Back/navigation: the outer
  // boundary is keyed (or reset) by pathname inside the Router.
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(
    app,
    /<ErrorBoundary[^>]*(key=\{location\.pathname\}|resetKey=\{location\.pathname( \+ location\.search)?\})/,
  );
});

test("/pricing is a client redirect to /plans inside Layout", () => {
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(
    app,
    /<Route path="\/pricing" element=\{<LegacyRedirect to="\/plans" \/>\} \/>/,
  );
  // And Layout itself must render for that route (the redirect lives in its
  // Outlet, so a Layout crash silently kills the redirect too).
  assert.doesNotMatch(renderLayoutAt("/pricing"), /This page could not finish loading/);
});
