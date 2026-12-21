/**
 * Pure chat-scroll decisions (UX Slice 1, 2026-12-15).
 *
 * Every chat surface starts at the newest message: the first render,
 * the async history load, and a conversation switch jump instantly
 * (behavior "auto", never a visible sweep from the top). After that,
 * new messages smooth-follow only while the reader is pinned near the
 * bottom; a reader who scrolled up is never yanked — the surface shows
 * a "↓ New" pill instead. Kept dependency-free so the pin logic is
 * unit-testable without React or a DOM.
 */

/** Distance from the bottom (px) that still counts as "pinned". */
export const CHAT_PIN_THRESHOLD_PX = 80;

/** Pixels of content below the visible bottom edge of a scroll box. */
export function distanceFromBottom({ scrollHeight, scrollTop, clientHeight }) {
  return Math.max(0, scrollHeight - scrollTop - clientHeight);
}

export function isPinnedToBottom(metrics, threshold = CHAT_PIN_THRESHOLD_PX) {
  return distanceFromBottom(metrics) <= threshold;
}

/**
 * Does the scroll box actually have layout right now? A box inside a
 * closed <details>, a not-yet-mounted conditional branch, or a hidden
 * panel reports 0 heights; jumping then is a no-op, so the surface must
 * NOT be marked positioned — it has to retry when it becomes visible
 * (2026-12-17 recheck: surfaces opened at the oldest message).
 */
export function hasChatLayout(metrics) {
  return Boolean(metrics) && metrics.clientHeight > 0 && metrics.scrollHeight > 0;
}

/**
 * Was the reader pinned BEFORE the newest content grew the box?
 * At append time the new message is already in the DOM, so the live
 * distance-from-bottom includes its height; subtracting the growth
 * since the previous render recovers the reader's actual position.
 * Recomputing from live metrics (instead of trusting a cached pin flag)
 * is what keeps the "↓ New" pill honest when the reader scrolled up
 * while a reply was pending and no scroll event updated the flag.
 */
export function wasPinnedBeforeGrowth({ metrics, prevScrollHeight, threshold = CHAT_PIN_THRESHOLD_PX }) {
  if (!metrics) return true;
  const growth = Number.isFinite(prevScrollHeight)
    ? Math.max(0, metrics.scrollHeight - prevScrollHeight)
    : 0;
  return distanceFromBottom(metrics) - growth <= threshold;
}

/**
 * Monotonic growth count for a chat with a busy indicator inside the
 * scroll box. Counting only messages misses the busy row appearing;
 * counting messages + (busy ? 1 : 0) misses the answer replacing the
 * busy row in the same render (count unchanged). Doubling keeps every
 * transition (send, busy on, answer, busy off) a strict increase.
 */
export function chatGrowthCount(messageCount, busy) {
  return Math.max(0, Number(messageCount) || 0) * 2 + (busy ? 1 : 0);
}

/** Smooth only for follow/pill jumps, and never under reduced motion. */
export function scrollBehaviorFor({ instant = false, reducedMotion = false } = {}) {
  return instant || reducedMotion ? "auto" : "smooth";
}

/**
 * Decide what a render should do to the scroll position.
 *
 * @param {object} input
 * @param {boolean} input.resetChanged Conversation/agent/ticket switched
 *   (or first mount) since the previous render.
 * @param {boolean} input.positioned The surface has already been placed
 *   at the bottom with content present for this conversation.
 * @param {number} input.prevCount Item count at the previous render.
 * @param {number} input.nextCount Item count at this render.
 * @param {boolean} input.pinned Reader is within the pin threshold.
 * @param {boolean} [input.followGrowth] False for history browsers whose
 *   growth is older items prepended at the top (no follow, no pill).
 * @param {boolean} [input.grew] The newest entry changed even though the
 *   count did not (capped list dropping its oldest, busy row replaced by
 *   the answer, an error row landing). Count-only growth misses those
 *   arrivals entirely: no follow and no pill.
 * @param {boolean} [input.hasLayout] The scroll box has real layout; an
 *   instant jump into a hidden/unmounted box does not position it.
 * @param {boolean} [input.landing] Still inside the bounded first-open
 *   landing window (just reset/opened or history just arrived, reader
 *   has not scrolled yet). Layout shifts after the instant jump —
 *   roster/status/compose settling, the history refresh merging taller
 *   cards — can flip the cached pin to unpinned without the reader
 *   moving at all; growth then must re-land instantly at the newest
 *   message, never offer the pill (2026-12-17 acceptance: floating
 *   Ask ZENITH first open stopped at an older message with the pill,
 *   reopen landed correctly).
 * @returns {{action: "instant"|"smooth"|"pill"|"none", positioned: boolean}}
 */
export function chatScrollDecision({
  resetChanged,
  positioned,
  prevCount,
  nextCount,
  pinned,
  followGrowth = true,
  grew = false,
  hasLayout = true,
  landing = false,
}) {
  if (resetChanged) {
    return { action: "instant", positioned: nextCount > 0 && hasLayout };
  }
  if (!positioned && nextCount > 0) {
    // History arrived after an empty first render: start at the newest
    // message instantly instead of smooth-sweeping through the backlog.
    // If the box has no layout yet (hidden panel, closed <details>,
    // conditional branch), stay unpositioned so reveal retries.
    return { action: "instant", positioned: hasLayout };
  }
  if ((nextCount > prevCount || grew) && followGrowth) {
    if (landing) return { action: "instant", positioned: hasLayout };
    return { action: pinned ? "smooth" : "pill", positioned: true };
  }
  return { action: "none", positioned: positioned || (nextCount > 0 && hasLayout) };
}
