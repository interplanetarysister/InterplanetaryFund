import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 17: the SocialPostList "Replies" toggle missed by chunk 15/16.
// showReplies flips replyOpen, which conditionally renders the public
// discussion panel, but the button declared neither aria-expanded nor
// aria-controls and the panel carried no id, so assistive tech got no
// expanded/collapsed state and no controlled-element pairing. The fix
// reuses the row-scoped useId already in SocialItem (descriptionId, also
// used for the report panel in chunk 16) so repeated posts never duplicate
// ids. Attribute/id-only: handler, copy, and layout are unchanged.
function buttonTags(code) {
  const tags = [];
  for (const match of code.matchAll(/<button\b/g)) {
    let depth = 0;
    let end = match.index;
    while (end < code.length) {
      const char = code[end];
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      else if (char === ">" && depth === 0) break;
      end += 1;
    }
    tags.push(code.slice(match.index, end + 1));
  }
  return tags;
}

test("SocialPostList Replies toggle declares aria-expanded and aria-controls", () => {
  const code = src("components/SocialPostList.jsx");
  const tag = buttonTags(code).find((candidate) => candidate.includes("onClick={showReplies}"));
  assert.ok(tag, "Replies toggle button not found");
  assert.ok(
    tag.includes("aria-expanded={replyOpen}"),
    `Replies toggle lacks aria-expanded={replyOpen}: ${tag}`,
  );
  assert.ok(
    tag.includes('aria-controls={descriptionId+"-replies"}'),
    `Replies toggle lacks aria-controls pairing: ${tag}`,
  );
});

test("SocialPostList replies panel carries the controlled id", () => {
  const code = src("components/SocialPostList.jsx");
  assert.ok(
    code.includes('{replyOpen && <div id={descriptionId+"-replies"}'),
    "conditionally rendered replies panel lacks id={descriptionId+\"-replies\"}",
  );
});
