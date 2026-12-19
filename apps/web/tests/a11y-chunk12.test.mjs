import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 12: in-form button types. A <button> without a type inside a
// <form> defaults to type="submit", so every in-form button must declare
// its type explicitly: non-submit actions as type="button" (they must
// never accidentally submit) and the form's own submit action as
// type="submit". A re-scan found 104 in-form <button> elements, 13 of
// them missing a type; each of the 13 was traced to its form's onSubmit
// handler (no onClick, non-submit siblings already type="button"), so
// each is the intended submit and now declares type="submit" explicitly
// with no behaviour change. No button uses a form= attribute, and the
// shared <Button> component (which spreads props and sets no default
// type) has no in-form usages; it is scanned too so a future in-form
// usage must declare a type. Buttons outside forms are out of scope:
// they cannot submit anything.

// Tokenize opening/closing tags, respecting quotes and brace nesting so
// "=>" and ">" inside handlers do not end a tag early.
function tags(code) {
  const found = [];
  for (const match of code.matchAll(/<(\/?)([A-Za-z][\w.]*)/g)) {
    let depth = 0;
    let quote = null;
    let end = match.index;
    while (end < code.length) {
      const ch = code[end];
      if (quote) {
        if (ch === quote) quote = null;
        else if (ch === "\\") end += 1;
      } else if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
      } else if (ch === ">" && depth === 0) {
        break;
      }
      end += 1;
    }
    const tag = code.slice(match.index, end + 1);
    found.push({
      index: match.index,
      closing: match[1] === "/",
      name: match[2],
      tag,
      selfClosing: tag.trimEnd().endsWith("/>"),
    });
  }
  return found;
}

function inFormButtons() {
  const found = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(new URL(`${rel}/`, srcRoot), rel);
      else if (/\.(jsx|js)$/.test(entry.name)) {
        const code = src(rel);
        let formDepth = 0;
        for (const { index, closing, name, tag, selfClosing } of tags(code)) {
          if (name.toLowerCase() === "form") {
            if (closing) formDepth = Math.max(0, formDepth - 1);
            else if (!selfClosing) formDepth += 1;
          } else if (
            !closing &&
            (name === "button" || name === "Button") &&
            (formDepth > 0 || /\bform\s*=/.test(tag))
          ) {
            found.push({
              file: rel,
              line: code.slice(0, index).split("\n").length,
              type: tag.match(/\btype="([^"]+)"/)?.[1] ?? null,
              tag,
            });
          }
        }
      }
    }
  };
  walk(srcRoot, "");
  return found;
}

const buttons = inFormButtons();
const at = (button) => `${button.file}:${button.line}`;

test("every in-form button declares an explicit type", () => {
  assert.ok(buttons.length >= 104, `only ${buttons.length} in-form buttons found`);
  const missing = buttons.filter((button) => button.type === null);
  assert.equal(missing.length, 0, `missing type: ${missing.map(at).join(", ")}`);
  for (const button of buttons) {
    assert.ok(
      ["button", "submit", "reset"].includes(button.type),
      `${at(button)} type=${button.type}`,
    );
  }
});

test("in-form submit and non-submit actions stay explicitly separated", () => {
  const submit = buttons.filter((button) => button.type === "submit");
  const plain = buttons.filter((button) => button.type === "button");
  // 41 explicit submits + the 13 traced submits made explicit in this
  // chunk; 49 explicit non-submit actions (-1 example-prompt chip button
  // removed 2026-12-18; the What If example cards were outside a form).
  assert.ok(submit.length >= 54, `only ${submit.length} explicit submits`);
  assert.ok(plain.length >= 49, `only ${plain.length} explicit type=button`);
});
