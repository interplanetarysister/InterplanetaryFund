import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 10: input semantics. Re-scan of apps/web/src found 10
// type=search inputs with neither inputMode nor autoComplete, 12 type=url
// inputs of which 10 lacked inputMode="url" (AIVideoStudio and MediaStudio
// already had it, after the spellCheck guard), and 2 type=email inputs
// lacking inputMode="email". Search fields are in-app filters, not identity
// fields, so they get inputMode="search" + autoComplete="off". URL fields
// keep their existing autoComplete="off" autocorrect guard (chunk 2) and
// gain inputMode="url" after it, matching AIVideoStudio/MediaStudio; the
// one exception is ConnectionDetailPanel's "save my public page link"
// field, which is genuinely the user's own URL and already declared
// autoComplete="url" — but as a duplicate prop after autoComplete="off",
// so it now declares it once. Auth email keeps autoComplete="email" (the
// user's own address); the Inbox recipient keeps autoComplete="off" (some
// else's address, chunk 2). Both gain inputMode="email". No copy, layout,
// validation or behaviour changes beyond these attributes.

// Extract every <input>/<Input> opening tag, respecting quotes and brace
// nesting so "=>" and ">" inside handlers do not end the tag early.
function inputTags(code) {
  const tags = [];
  for (const match of code.matchAll(/<(?:input|Input)\b/g)) {
    let depth = 0;
    let quote = null;
    let end = match.index;
    while (end < code.length) {
      const ch = code[end];
      if (quote) {
        if (ch === quote) quote = null;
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
    tags.push({ tag: code.slice(match.index, end + 1), index: match.index });
  }
  return tags;
}

function typedInputs() {
  const found = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(new URL(`${rel}/`, srcRoot), rel);
      else if (/\.(jsx|js)$/.test(entry.name)) {
        const code = src(rel);
        for (const { tag, index } of inputTags(code)) {
          const type = tag.match(/\btype="([^"]+)"/)?.[1];
          if (["search", "url", "email"].includes(type)) {
            found.push({
              file: rel,
              line: code.slice(0, index).split("\n").length,
              type,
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

const inputs = typedInputs();
const byType = (type) => inputs.filter((input) => input.type === type);
const at = (input) => `${input.file}:${input.line}`;

test("every search input declares inputMode=search and autoComplete=off", () => {
  const search = byType("search");
  assert.equal(search.length, 11, // +command-bar search Phase 1
     search.map(at).join(", "));
  for (const input of search) {
    assert.match(input.tag, /\binputMode="search"/, at(input));
    assert.match(input.tag, /\bautoComplete="off"/, at(input));
  }
});

test("every url input declares inputMode=url", () => {
  const url = byType("url");
  assert.equal(url.length, 12, url.map(at).join(", "));
  for (const input of url) {
    assert.match(input.tag, /\binputMode="url"/, at(input));
    // Autocorrect guard from chunk 2 stays on every URL field.
    assert.match(input.tag, /\bautoCapitalize="off" spellCheck=\{false\}/, at(input));
    if (input.file === "components/connections/ConnectionDetailPanel.jsx") {
      // The user's own public page link: autoComplete="url", declared once
      // (it was previously a duplicate prop after autoComplete="off").
      assert.equal(input.tag.match(/\bautoComplete=/g)?.length, 1, at(input));
      assert.match(input.tag, /\bautoComplete="url"/, at(input));
    } else {
      assert.match(input.tag, /\bautoComplete="off"/, at(input));
    }
  }
});

test("every email input declares inputMode=email with the right autoComplete", () => {
  const email = byType("email");
  assert.equal(email.length, 2, email.map(at).join(", "));
  for (const input of email) {
    assert.match(input.tag, /\binputMode="email"/, at(input));
  }
  // Own sign-in address autocompletes; a message recipient does not.
  assert.match(src("pages/AuthPage.jsx"), /id="auth-email"[\s\S]*?type="email"\s+autoComplete="email"\s+inputMode="email"/);
  assert.match(src("pages/Inbox.jsx"), /type="email" autoComplete="off" inputMode="email"/);
});
