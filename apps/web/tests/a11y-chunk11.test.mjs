import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 11: tel/number input semantics. Re-scan of apps/web/src found
// no type=tel inputs at all, and 7 type=number inputs. Five already
// declared an inputMode (latitude/longitude and the two money amounts
// decimal, the EditorialFeaturing day count numeric); the two Events
// auction-item money fields (estimated value, starting bid, both
// step=".01") had none, so mobile keyboards were not guaranteed a decimal
// pad. They now declare inputMode="decimal", matching the MoneyField in
// the same file. None of the seven is the user's own identity data
// (coordinates, a day count, money amounts), so no autoComplete token
// applies. No copy, layout, validation or behaviour changes beyond these
// attributes.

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
          if (["tel", "number"].includes(type)) {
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
const at = (input) => `${input.file}:${input.line}`;

test("no tel inputs exist; every number input declares a fitting inputMode", () => {
  const tel = inputs.filter((input) => input.type === "tel");
  assert.equal(tel.length, 0, tel.map(at).join(", "));
  const number = inputs.filter((input) => input.type === "number");
  assert.equal(number.length, 8, number.map(at).join(", "));
  for (const input of number) {
    // The one whole-number field (a 1-30 day count) is numeric; every
    // fractional field (coordinates, money) is decimal.
    const expected =
      input.file === "components/subscriptions/EditorialFeaturing.jsx"
        ? "numeric"
        : "decimal";
    assert.match(input.tag, new RegExp(`\\binputMode="${expected}"`), at(input));
  }
});

test("Events auction-item money fields declare inputMode=decimal", () => {
  const events = src("pages/Events.jsx");
  assert.match(
    events,
    /<Field label="Estimated value \(USD\)"><Input type="number" inputMode="decimal" min="0" step="\.01"/,
  );
  assert.match(
    events,
    /<Field label="Starting bid \(USD\)"><Input type="number" inputMode="decimal" min="0" step="\.01"/,
  );
});
