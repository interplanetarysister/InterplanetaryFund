import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const quick = read('../src/components/QuickActions.jsx');

/* Live bug (889th audit-repair loop run, 2026-12-16): the profile
   quick-actions "Log out" navigated to /login but never cleared the
   session — the Account pill persisted and /profile was signed-in again.
   Profile/Dashboard/Devices/MobileStoreAccount all call
   authClient().auth.signOut(); QuickActions only did
   window.location.assign("/login"). */
test('QuickActions Log out actually signs out before going to /login', () => {
  assert.match(quick, /import \{ authClient \} from "@\/api\/auth";/,
    'uses the shared auth client like every other sign-out surface');
  const signOutAt = quick.indexOf('authClient().auth.signOut()');
  const loginAt = quick.indexOf('window.location.assign("/login")');
  assert.ok(signOutAt !== -1, 'calls auth.signOut()');
  assert.ok(loginAt !== -1, 'still lands on /login after signing out');
  assert.ok(signOutAt < loginAt, 'sign-out happens before the /login navigation');
  assert.match(quick, /const \{error\}=await authClient\(\)\.auth\.signOut\(\);if\(error\)throw error;/,
    'a failed sign-out is not treated as success');
});

test('QuickActions Log out failure stays put and offers a retry', () => {
  assert.match(quick, /catch\{setSigningOut\(false\);setLogoutError\(true\);\}/,
    'failure resets the busy state instead of navigating away signed-in');
  assert.match(quick, /"Log out failed — tap to retry"/,
    'failure is visible on the menu item itself');
});
