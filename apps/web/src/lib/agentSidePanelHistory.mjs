/**
 * Merge server-saved team history into the floating Ask ZENITH panel.
 *
 * The panel keeps in-session messages locally (random ids, no `saved`
 * flag); saved exchanges come from groupMemberAgentHistory() with
 * `saved:<event_key>` ids in chronological order, newest last. A refresh
 * (panel open, sign-in resolving) must:
 *  - show the saved conversation, newest at the bottom;
 *  - not duplicate an in-session message the server has since recorded
 *    (same kind + text, matched one-to-one from the newest end so
 *    repeated identical messages are not collapsed);
 *  - keep in-session messages the server has not recorded (in flight or
 *    a failed send) after the saved history, while exchanges the server
 *    answered (`recorded`) yield to the saved rendering even when its
 *    text differs (dispatch/structured replies);
 *  - drop stale saved entries the server no longer returns (erased in
 *    Messaging / another tab): the server list is authoritative.
 */
export function mergePanelHistory(savedMessages, currentMessages) {
  const saved = Array.isArray(savedMessages) ? savedMessages : [];
  const current = Array.isArray(currentMessages) ? currentMessages : [];
  const savedIds = new Set(saved.map(message => message.id));
  // Saved entries not yet consumed by a recorded in-session duplicate.
  const unconsumed = saved.map(message => ({ message, used: false }));
  const unsaved = [];
  for (const message of current) {
    if (!message || savedIds.has(message.id) || message.saved || message.recorded) continue;
    let recorded = null;
    for (let index = unconsumed.length - 1; index >= 0; index -= 1) {
      const entry = unconsumed[index];
      if (!entry.used && entry.message.kind === message.kind &&
          entry.message.text === message.text) {
        recorded = entry;
        break;
      }
    }
    if (recorded) recorded.used = true;
    else unsaved.push(message);
  }
  return [...saved, ...unsaved];
}
