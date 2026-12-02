import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = name => readFileSync(new URL('../src/pages/' + name, import.meta.url),'utf8');
test('sign-out errors prevent a false success redirect',()=>{
  assert.match(read('Dashboard.jsx'),/if \(error\) throw error/);
});
test('profile sign-out is a prominent solid-primary action in its own Session section',()=>{
  const profile = read('Profile.jsx');
  // Dedicated section, not buried as the last neutral link in "Your workspace".
  assert.match(profile, /aria-label="Session"/);
  assert.match(profile, /You are signed in as \{profile\.email\}/);
  // Solid theme-primary pairing (same as "Save profile" and active tabs):
  // high contrast in light and dark themes, no new palette.
  assert.match(profile, /bg-primary text-primary-foreground[\s\S]{0,600}act\("sign-out"/);
  assert.match(profile, /"Sign out"/);
  // The old plain bordered action must be gone.
  assert.doesNotMatch(profile, /\}>Sign out<\/button>/);
  const workspaceStart = profile.indexOf('Your workspace');
  const workspace = profile.slice(workspaceStart, profile.indexOf('</section>', workspaceStart));
  assert.ok(!workspace.includes('Sign out'), 'sign-out is no longer inside the Your workspace link cluster');
});
test('unverified providers are not shown as connected',()=>{
  // The "Finish connecting" label lives in the shared detail panel.
  const panel = readFileSync(new URL('../src/components/connections/ConnectionDetailPanel.jsx', import.meta.url),'utf8');
  assert.match(panel,/Finish connecting/);
});
