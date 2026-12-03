// Debounced server autosave for an existing campaign draft.
//
// Root cause (2026-12-03, test draft c15e280d-79dc-41d6-b8b2-86543d812ef4):
// the draft was created by a single server save with goal_amount 0, and
// the goal "100" typed afterwards never reached the server. The editor
// only persisted on an explicit Save / Continue / Back click: the browser
// autosave deliberately skips server-saved drafts, and leaving the page
// discarded the edit silently, so My Campaigns kept showing Goal $0 with
// Publish disabled. The payload builder was never the problem —
// buildCampaignPayload already carries goal_amount — the save simply
// never ran again.
//
// The autosaver closes that hole: once a draft exists on the account, a
// changed draft is written back after a short quiet period, and leaving
// the editor flushes a dirty draft immediately instead of dropping it.
// The snapshot is the canonical payload itself, so only changes that
// would change the server write count as dirty ("100" vs "100.00" is
// one save, not two). The setup payload is not part of the snapshot:
// brief-only edits already autosave to the browser and ride along with
// the next campaign save; the goal and the other campaign fields are
// what My Campaigns displays and the publish gate reads.
import { buildCampaignPayload } from "./campaignLifecycle.js";

/** Stable snapshot of what saving `activeForm` as a draft would write. Null when unsaveable. */
export function draftAutosaveSnapshot(activeForm) {
  try {
    return JSON.stringify(buildCampaignPayload(activeForm, "draft"));
  } catch {
    return null;
  }
}

/**
 * Debounce + flush manager for one draft. `onSave` must resolve true only
 * when the server confirmed the write; a false/throwing save leaves the
 * snapshot dirty so the next edit retries instead of silently dropping it.
 */
export function createDraftAutosaver({ delayMs = 1500, onSave } = {}) {
  if (typeof onSave !== "function") throw new Error("A draft autosaver needs a save callback.");
  const delay = Number.isFinite(delayMs) && delayMs >= 0 ? delayMs : 1500;
  let timer = null;
  let lastSaved = null;
  let disposed = false;

  function cancelTimer() {
    if (timer !== null) { clearTimeout(timer); timer = null; }
  }

  async function run(snapshot) {
    let ok = false;
    try { ok = (await onSave()) === true; } catch { ok = false; }
    if (ok) lastSaved = snapshot;
    return ok;
  }

  return {
    /** The last snapshot the server confirmed, or null before any save. */
    get savedSnapshot() { return lastSaved; },
    /** Record a snapshot the server confirmed (explicit save, draft load). */
    setSaved(snapshot) { if (typeof snapshot === "string") lastSaved = snapshot; },
    /** Schedule a save after the quiet period; resets on every new change. */
    schedule(snapshot, allowed) {
      if (disposed) return false;
      cancelTimer();
      if (!allowed || typeof snapshot !== "string" || snapshot === lastSaved) return false;
      timer = setTimeout(() => { timer = null; void run(snapshot); }, delay);
      return true;
    },
    /** Save a dirty draft immediately (editor unmount); fire-and-forget. */
    flush(snapshot, allowed) {
      if (disposed) return false;
      cancelTimer();
      if (!allowed || typeof snapshot !== "string" || snapshot === lastSaved) return false;
      void run(snapshot);
      return true;
    },
    cancel() { cancelTimer(); },
    dispose() { disposed = true; cancelTimer(); },
  };
}
