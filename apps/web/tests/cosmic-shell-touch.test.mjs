import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isCurrentTabActivation, owningNavigationTab } from "../src/lib/navigation.js";
import { isTactileActivation } from "../src/lib/haptics.js";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const click = (values = {}) => ({ button: 0, detail: 1, ...values });

test("navigation does not close the current drawer or open Nexus for modified and external-tab clicks", () => {
  assert.equal(isCurrentTabActivation(click()), true);
  for (const m of ["ctrlKey", "metaKey", "shiftKey", "altKey", "defaultPrevented"]) {
    assert.equal(isCurrentTabActivation(click({ [m]: true })), false, m);
  }
  assert.equal(isCurrentTabActivation(click({ button: 1 })), false);
  assert.equal(isCurrentTabActivation(click({ currentTarget: { getAttribute: () => "_blank" } })), false);
  assert.equal(isCurrentTabActivation(click({ detail: 0 })), true, "keyboard still navigates");
});

test("shell haptics are for touch or pen, not mouse, keyboard, or modified gestures", () => {
  const coarse = () => true;
  const fine = () => false;
  assert.equal(isTactileActivation(click({ nativeEvent: { pointerType: "touch" } }), fine), true);
  assert.equal(isTactileActivation(click({ pointerType: "pen" }), fine), true);
  assert.equal(isTactileActivation(click({ pointerType: "mouse" }), coarse), false);
  assert.equal(isTactileActivation(click({ pointerType: "touch", detail: 0 }), coarse), false);
  assert.equal(isTactileActivation(click({ pointerType: "touch", shiftKey: true }), coarse), false);
  assert.equal(isTactileActivation(click(), coarse), true);
  assert.equal(isTactileActivation(click(), fine), false);
});

test("nested route ownership remains visible in the mobile dock without router exact-link overriding it", () => {
  assert.equal(owningNavigationTab("/campaign/published-id", false), "/discover");
  assert.equal(owningNavigationTab("/campaigns/owner-id/analysis", true), "/campaigns");
  const dock = read("src/components/MobileBottomNav.jsx");
  assert.match(dock, /<Link key=\{to\}/);
  assert.match(dock, /aria-current=\{selected \? "page" : undefined\}/);
});

test("the chat prompt stays outside the bounded optional controls; keyboard focus and contrast remain explicit", () => {
  const panel = read("src/components/agents/AgentSidePanel.jsx");
  assert.match(panel, /<details className="ifund-agent-composer-options">[\s\S]*?Voice is opt-in[\s\S]*?<\/details>\s*<form onSubmit=\{submit\}/);
  assert.match(read("src/styles/agent-companion.css"), /options-body\s*\{[^}]+max-block-size:[^;]+;\s*overflow-y: auto;/s);
  assert.match(read("src/styles/visual-redesign.css"), /prefers-contrast: more[^}]+currentColor/s);
});

test("desktop launcher is offset by the same width that sizes the expanded sidebar and compact rail", () => {
  const css = read("src/styles/nav-stage.css");
  assert.match(css, /--ifund-sidebar-wide: 250px/);
  assert.match(css, /--ifund-sidebar-compact: 74px/);
  assert.match(css, /#ifund-desktop-sidebar ~ #main-content \.ifund-quick-actions\s*\{\s*inset-inline-start: calc\(var\(--ifund-sidebar-wide\) \+ 1\.5rem\)/);
  assert.match(css, /#ifund-desktop-sidebar\.ifund-rail ~ #main-content \.ifund-quick-actions\s*\{\s*inset-inline-start: calc\(var\(--ifund-sidebar-compact\) \+ 1\.5rem\)/);
});
