import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 13: new-tab link rel. Every <a>/<Link> that opens a new tab
// (target="_blank", including conditional targets that can resolve to
// "_blank") must declare rel containing both "noopener" and "noreferrer",
// so the opened page gets no window.opener handle back to IFund and no
// referrer leaks. A scan found 69 such links: 65 already declared both
// tokens (two of them with an extra "nofollow"), and 4 declared only
// rel="noreferrer" — MemberAgentChat source links, the AdminStudio
// published-page link, and two MediaStudio "Open on …" links. Those 4 now
// declare rel="noopener noreferrer" with no behaviour change. Conditional
// share links (email target undefined, otherwise "_blank") already pair a
// conditional rel="noopener noreferrer" and are scanned too, so a future
// new-tab link cannot regress to a partial rel.

// Tokenize opening <a>/<Link> tags, respecting quotes and brace nesting so
// "=>" and ">" inside handlers do not end a tag early. Each tag is parsed
// from its own start, so comments elsewhere in the file cannot merge tags.
function linkTags(code) {
  const found = [];
  for (const match of code.matchAll(/<(a|Link)(?=[\s/>])/g)) {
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
    found.push({ index: match.index, tag: code.slice(match.index, end + 1) });
  }
  return found;
}

function newTabLinks() {
  const found = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(new URL(`${rel}/`, srcRoot), rel);
      else if (/\.(jsx|js)$/.test(entry.name)) {
        const code = src(rel);
        for (const { index, tag } of linkTags(code)) {
          if (!/\btarget\s*=/.test(tag) || !tag.includes('"_blank"')) continue;
          const relAttr = tag.match(/\brel\s*=\s*(?:"([^"]*)"|\{([^}]*)\})/);
          const relValue = relAttr ? (relAttr[1] ?? relAttr[2] ?? "") : "";
          found.push({
            file: rel,
            line: code.slice(0, index).split("\n").length,
            relValue,
            tag,
          });
        }
      }
    }
  };
  walk(srcRoot, "");
  return found;
}

const links = newTabLinks();
const at = (link) => `${link.file}:${link.line}`;

test("every new-tab link declares rel with noopener and noreferrer", () => {
  assert.ok(links.length >= 69, `only ${links.length} new-tab links found`);
  const incomplete = links.filter(
    (link) => !link.relValue.includes("noopener") || !link.relValue.includes("noreferrer"),
  );
  assert.equal(
    incomplete.length,
    0,
    `incomplete rel: ${incomplete.map((link) => `${at(link)} rel=${link.relValue || "(missing)"}`).join(", ")}`,
  );
});

test("the four repaired links declare the full rel", () => {
  for (const file of [
    "components/agents/MemberAgentChat.jsx",
    "pages/AdminStudio.jsx",
    "pages/MediaStudio.jsx",
  ]) {
    const repaired = links.filter((link) => link.file === file);
    assert.ok(repaired.length >= 1, `no new-tab link found in ${file}`);
    for (const link of repaired) {
      assert.ok(
        link.relValue.includes("noopener") && link.relValue.includes("noreferrer"),
        `${at(link)} rel=${link.relValue}`,
      );
    }
  }
  // MediaStudio carries two of the four repaired links.
  assert.ok(
    links.filter((link) => link.file === "pages/MediaStudio.jsx").length >= 2,
    "expected both MediaStudio new-tab links",
  );
});
