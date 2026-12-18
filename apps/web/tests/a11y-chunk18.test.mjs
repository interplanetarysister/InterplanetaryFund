import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 18: ambiguous link purpose on published Studio pages.
// A button block whose label is the platform default/fallback
// "Learn more" (AdminStudio seeds label:"Learn more"; the published
// page falls back to it when label is empty) rendered with that bare
// text as its accessible name, so multiple such blocks on one page
// were indistinguishable in a links list. The link now declares a
// contextual aria-label only in that case, taking context already in
// scope and already rendered on the page: the block's own heading
// (its <h2>), else the page title (its <h1>). A user-authored
// descriptive label is left untouched (aria-label undefined, name =
// visible label). The accessible name still starts with the visible
// text (label-in-name); visible text, href, target/rel, and styling
// are unchanged. Attribute-only.

test("published Studio button link contextualizes the Learn more name", () => {
  const code = src("pages/StudioPublishedPage.jsx");
  const link = code.match(/<a className="studio-preview-button"[^>]*>\{block\.label \|\| "Learn more"\}<\/a>/);
  assert.ok(link, "published Studio button link not found");
  assert.ok(
    link[0].includes(
      'aria-label={(block.label || "Learn more") === "Learn more" ? "Learn more" + (block.heading ? ": " + block.heading : page.title ? " about " + page.title : "") : undefined}',
    ),
    `Studio button link lacks contextual aria-label: ${link[0]}`,
  );
});

test("descriptive user labels keep their own accessible name", () => {
  const code = src("pages/StudioPublishedPage.jsx");
  // The aria-label is conditional on the default/fallback text only;
  // any other label yields undefined so the visible label is the name.
  assert.match(
    code,
    /aria-label=\{\(block\.label \|\| "Learn more"\) === "Learn more" \?[^:]+:[^?]+\?[^:]+:[^:]+\: undefined\}/,
    "aria-label is not gated to the Learn more default/fallback",
  );
});

test("visible text, href, and new-tab hardening are unchanged", () => {
  const code = src("pages/StudioPublishedPage.jsx");
  assert.ok(
    code.includes(
      'href={block.url} target={/^https?:/i.test(block.url) ? "_blank" : undefined} rel="noopener noreferrer"',
    ),
    "href/target/rel changed",
  );
  assert.ok(code.includes('>{block.label || "Learn more"}</a>'), "visible label changed");
});
