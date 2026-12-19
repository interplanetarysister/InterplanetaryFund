import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  EFFECT_WORDS,
  enabledCount,
  groupToolsByEffect,
  permissionMap,
  toolLabel,
} from "../src/lib/agentToolPermissions.mjs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("tool permission helpers group by effect and count only enabled toggles", () => {
  const provider = {
    id: "notion",
    tools: [
      { tool: "search", effect: "read" },
      { tool: "create_page", effect: "write" },
      { tool: "trash_page", effect: "destructive" },
    ],
  };
  const groups = groupToolsByEffect(provider.tools);
  assert.deepEqual(Object.keys(groups), ["read", "write", "destructive"]);
  assert.equal(groups.read[0].tool, "search");
  const permissions = [
    { provider: "notion", tool_name: "search", enabled: true },
    { provider: "notion", tool_name: "trash_page", enabled: false },
    { provider: "todoist", tool_name: "find_tasks", enabled: true },
  ];
  assert.equal(enabledCount(provider, permissions), 1);
  assert.equal(permissionMap(permissions).get("notion:search").enabled, true);
  assert.equal(toolLabel("create_page"), "create page");
  assert.equal(EFFECT_WORDS.destructive, "Delete or change");
});

test("panel mounts in Manage Permissions AI section with destructive confirm", () => {
  const page = read("src/pages/ManagePermissions.jsx");
  assert.match(page, /AgentToolPermissions/);
  assert.match(page, /<AgentSocialCredentials \/><AgentToolPermissions \/>/);
  const panel = read("src/components/permissions/AgentToolPermissions.jsx");
  assert.match(panel, /\/api\/agents\/tools\/permissions/);
  assert.match(panel, /role="switch"/);
  assert.match(panel, /exact approval/);
  assert.match(panel, /Every tool starts off/);
  // Admin/ops tools must never be offered in the member panel copy.
  assert.doesNotMatch(panel, /execute_sql/);
});
