import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plural } from "../src/lib/plural.mjs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

test("planet, like, and mission counts pluralize singular values", () => {
  assert.equal(plural(1, "planet"), "1 planet");
  assert.equal(plural(2, "planet"), "2 planets");
  assert.equal(plural(1, "Like"), "1 Like");
  assert.equal(plural(1, "opportunity match", "opportunity matches"), "1 opportunity match");
  assert.equal(plural(3, "opportunity match", "opportunity matches"), "3 opportunity matches");
});

test("reachable count sites use the plural helper, never raw count + noun", () => {
  const button = src("components/planets/PlanetButton.jsx");
  assert.match(button, /setNotice\(`\+\$\{plural\(amount, "planet"\)\}`\)/);
  assert.match(button, /setNotice\(`\+\$\{plural\(planets, "planet"\)\}`\)/);
  assert.match(button, /aria-label=\{`Upvote with planets, \$\{plural\(count, "planet"\)\}`\}/);
  assert.match(button, /\{plural\(count, "Planet"\)\}/);
  assert.match(button, /Balance: \{plural\(balance, "planet"\)\}/);

  const leaderboard = src("components/planets/PlanetLeaderboard.jsx");
  assert.match(leaderboard, /\$\{plural\(wallet\.balance, "planet"\)\}/);
  assert.match(leaderboard, /\{plural\(row\.planets, "planet"\)\}/);

  const checkout = src("components/planets/PlanetCheckout.jsx");
  assert.match(checkout, /<strong>\+\{plural\(complete\.planets, "planet"\)\}<\/strong>/);
  assert.match(checkout, /Balance: \{plural\(complete\.balance, "planet"\)\}/);

  assert.match(src("components/SocialPostList.jsx"), /\{plural\(count, "Like"\)\}/);

  const mission = src("pages/MissionWorkspace.jsx");
  assert.match(mission, /plural\(integration\?\.opportunities\?\.length\|\|0, "opportunity match", "opportunity matches"\)/);
  assert.match(mission, /plural\(integration\?\.connections\?\.length\|\|0, "connection request"\)/);
  assert.match(mission, /plural\(integration\?\.agents\?\.length\|\|0, "agent"\)/);
});
