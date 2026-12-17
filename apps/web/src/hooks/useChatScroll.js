import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  CHAT_PIN_THRESHOLD_PX,
  chatScrollDecision,
  distanceFromBottom,
  hasChatLayout,
  isPinnedToBottom,
  scrollBehaviorFor,
  wasPinnedBeforeGrowth,
} from "@/lib/chatScroll.mjs";

/**
 * Shared chat scrolling (UX Slice 1, 2026-12-15): start at the newest
 * message, follow new messages only while pinned near the bottom, and
 * offer a "↓ New" pill instead of yanking a reader who scrolled up.
 *
 * Usage:
 *   const chat = useChatScroll({ resetKey: agentId, itemCount: messages.length });
 *   <div className="relative">
 *     <div ref={chat.scrollRef} {...chat.scrollProps} className="overflow-y-auto">…</div>
 *     <ChatNewMessagePill show={chat.showNew} onClick={chat.jumpToBottom} />
 *   </div>
 *
 * Call `pinToBottom()` right before appending the reader's own message
 * so their send always follows. `followGrowth: false` is for history
 * browsers that prepend older items (initial bottom placement only).
 * Pass `growthKey` (newest entry id + busy/error flags) so an arrival
 * that does not change the item count — capped list, busy row replaced
 * by the answer, error row — still follows or offers the pill.
 *
 * Bottom-start is retried until it really lands (2026-12-17 recheck:
 * /messaging opened at the oldest message, the floating Ask panel at
 * its intro, and the pill never appeared): a jump into a hidden or
 * unmounted box does not count as positioned, a remounted box starts
 * over, reveal/resize repositions via ResizeObserver, and content
 * settling right after the initial jump (cards, icons, fonts) is
 * re-pinned while the reader has not scrolled.
 */
export function useChatScroll({
  resetKey = null,
  itemCount = 0,
  threshold = CHAT_PIN_THRESHOLD_PX,
  followGrowth = true,
  growthKey = null,
} = {}) {
  const scrollRef = useRef(null);
  const [showNew, setShowNew] = useState(false);
  const pinnedRef = useRef(true);
  const programmaticRef = useRef(false);
  const programmaticTimer = useRef(null);
  // Last distance-from-bottom seen during our own smooth jump. A smooth
  // jump only ever moves toward the bottom, so distance growing again
  // means the reader took over (scrollbar drag, keyboard) mid-jump.
  const programmaticDistanceRef = useRef(null);
  // pinToBottom() on send: the reader's own message always follows,
  // even though live metrics still show their pre-send scroll position.
  // Cleared by any user scroll intent or by the growth it was set for.
  const forcePinRef = useRef(false);
  const previousRef = useRef({
    resetKey: undefined, itemCount: 0, positioned: false,
    scrollHeight: null, element: null, growthKey: undefined,
  });
  // After an instant (initial/reset) jump, keep re-pinning briefly while
  // async content settles; any user scroll intent ends the settle.
  const settleUntilRef = useRef(0);
  const lastBoxSizeRef = useRef({ element: null, width: 0, height: 0 });

  const jumpToBottom = useCallback((instant = false) => {
    const element = scrollRef.current;
    pinnedRef.current = true;
    setShowNew(false);
    if (!element) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.clearTimeout(programmaticTimer.current);
    // Cap the settle window: re-pins inside it do not extend it.
    if (instant && Date.now() >= settleUntilRef.current)
      settleUntilRef.current = Date.now() + 1000;
    programmaticRef.current = true;
    programmaticDistanceRef.current = distanceFromBottom(element);
    element.scrollTo({
      top: element.scrollHeight,
      behavior: scrollBehaviorFor({ instant, reducedMotion }),
    });
    if (distanceFromBottom(element) <= threshold) {
      programmaticRef.current = false;
      programmaticDistanceRef.current = null;
    } else {
      // A smooth jump that the reader interrupts (or that never quite
      // lands) must not suppress pin detection forever.
      window.clearTimeout(programmaticTimer.current);
      programmaticTimer.current = window.setTimeout(() => {
        programmaticRef.current = false;
        programmaticDistanceRef.current = null;
        const current = scrollRef.current;
        if (current) pinnedRef.current = isPinnedToBottom(current, threshold);
      }, 800);
    }
  }, [threshold]);

  useLayoutEffect(() => {
    const previous = previousRef.current;
    const element = scrollRef.current;
    // A remounted scroll box (conditional branch, support reload, team
    // refresh) starts at scrollTop 0 whatever the old box showed: treat
    // it as a fresh conversation for positioning.
    const elementChanged = Boolean(
      element && previous.element && element !== previous.element);
    const resetChanged = previous.resetKey !== resetKey || elementChanged;
    const grew = growthKey !== null && previous.growthKey !== undefined &&
      previous.growthKey !== null && previous.growthKey !== growthKey;
    // Recompute the pin from live scroll metrics at append time: a
    // cached pinnedRef can be stale-true after the reader scrolled up
    // during a pending reply (suppressed scroll events, scrollbar drag),
    // which used to smooth-yank instead of showing the "↓ New" pill.
    // Trust the cache only during our own jump or right after a send.
    let pinned = pinnedRef.current;
    if (!resetChanged && previous.positioned && element &&
        !programmaticRef.current && !forcePinRef.current) {
      pinned = wasPinnedBeforeGrowth({
        metrics: element, prevScrollHeight: previous.scrollHeight, threshold,
      });
      pinnedRef.current = pinned;
    }
    const decision = chatScrollDecision({
      resetChanged,
      positioned: previous.positioned,
      prevCount: previous.itemCount,
      nextCount: itemCount,
      pinned,
      followGrowth,
      grew,
      hasLayout: hasChatLayout(element),
    });
    if (itemCount > previous.itemCount || grew || resetChanged) forcePinRef.current = false;
    previousRef.current = {
      resetKey, itemCount, positioned: decision.positioned,
      scrollHeight: element ? element.scrollHeight : previous.scrollHeight,
      element: element || previous.element,
      growthKey,
    };
    if (decision.action === "instant") jumpToBottom(true);
    else if (decision.action === "smooth") jumpToBottom(false);
    else if (decision.action === "pill") setShowNew(true);
  }, [resetKey, itemCount, followGrowth, growthKey, jumpToBottom]);

  useEffect(() => () => window.clearTimeout(programmaticTimer.current), []);

  // Reveal / resize / settle repositioning. Runs after every render so
  // the observers always watch the current box (it may mount, remount,
  // or be revealed from a closed <details> / hidden panel with no
  // count or reset change at all). ResizeObserver also fires once on
  // observe; that first callback only acts when unpositioned or inside
  // the post-jump settle window, never as a surprise yank on re-render.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || typeof ResizeObserver === "undefined") return undefined;
    const reposition = (sizeChanged) => {
      const current = scrollRef.current;
      if (!current || !hasChatLayout(current)) return;
      const previous = previousRef.current;
      if (previous.itemCount <= 0) return;
      if (!previous.positioned) {
        previous.positioned = true;
        previous.scrollHeight = current.scrollHeight;
        previous.element = current;
        jumpToBottom(true);
        return;
      }
      const settling = Date.now() < settleUntilRef.current;
      if (!followGrowth || programmaticRef.current) return;
      if ((sizeChanged || settling) && pinnedRef.current &&
          distanceFromBottom(current) > threshold) {
        jumpToBottom(true);
      }
    };
    const resizeObserver = new ResizeObserver(() => {
      const current = scrollRef.current;
      if (!current) return;
      const last = lastBoxSizeRef.current;
      const sizeChanged = last.element !== current ||
        last.width !== current.clientWidth || last.height !== current.clientHeight;
      lastBoxSizeRef.current = {
        element: current, width: current.clientWidth, height: current.clientHeight,
      };
      reposition(sizeChanged);
    });
    resizeObserver.observe(element);
    let mutationObserver = null;
    if (typeof MutationObserver !== "undefined") {
      // Cards/icons mounting inside the box during the settle window
      // grow the content after the initial jump; re-pin to the newest.
      mutationObserver = new MutationObserver(() => {
        if (Date.now() < settleUntilRef.current) reposition(false);
      });
      mutationObserver.observe(element, { childList: true, subtree: true });
    }
    return () => {
      resizeObserver.disconnect();
      mutationObserver?.disconnect();
    };
  });

  const handleScroll = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    // Keep the growth baseline fresh between appends (images/cards
    // expanding without a count change must not inflate "growth").
    previousRef.current.scrollHeight = element.scrollHeight;
    const pinned = isPinnedToBottom(element, threshold);
    if (programmaticRef.current) {
      // Intermediate positions during our own smooth jump are not the
      // reader unpinning; only landing (or the timeout) ends the jump.
      // But a smooth jump only moves toward the bottom: distance
      // growing again is the reader taking over (scrollbar drag,
      // keyboard scroll — no wheel/touch intent fired), so suppression
      // ends immediately and the live position decides the pin.
      const distance = distanceFromBottom(element);
      const lastDistance = programmaticDistanceRef.current;
      if (pinned) {
        programmaticRef.current = false;
        programmaticDistanceRef.current = null;
        pinnedRef.current = true;
        setShowNew(false);
        return;
      }
      if (lastDistance !== null && distance > lastDistance + 1) {
        programmaticRef.current = false;
        programmaticDistanceRef.current = null;
        forcePinRef.current = false;
        pinnedRef.current = pinned;
        return;
      }
      programmaticDistanceRef.current = distance;
      return;
    }
    pinnedRef.current = pinned;
    if (!pinned) forcePinRef.current = false;
    if (pinned) setShowNew(false);
  }, [threshold]);

  // Any user scroll intent cancels programmatic-scroll suppression so
  // the reader can always take over mid-animation: wheel, touch,
  // pointer (scrollbar drag), and scroll keys alike.
  const handleUserScrollIntent = useCallback(() => {
    const wasProgrammatic = programmaticRef.current;
    programmaticRef.current = false;
    programmaticDistanceRef.current = null;
    forcePinRef.current = false;
    settleUntilRef.current = 0;
    // A stale jump timer must not clear a later jump's suppression.
    window.clearTimeout(programmaticTimer.current);
    const element = scrollRef.current;
    if (element) {
      // Clearing the flag does not stop the browser's smooth-scroll
      // animation; pinning the current position cancels it so the
      // reader's scroll-up is never overridden by the old jump.
      if (wasProgrammatic) element.scrollTo({ top: element.scrollTop, behavior: "auto" });
      pinnedRef.current = isPinnedToBottom(element, threshold);
    }
  }, [threshold]);
  const handleKeyScrollIntent = useCallback((event) => {
    if (["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]
      .includes(event.key)) handleUserScrollIntent();
  }, [handleUserScrollIntent]);

  const pinToBottom = useCallback(() => {
    pinnedRef.current = true;
    forcePinRef.current = true;
    setShowNew(false);
  }, []);

  return {
    scrollRef,
    showNew,
    jumpToBottom: useCallback(() => jumpToBottom(false), [jumpToBottom]),
    pinToBottom,
    scrollProps: {
      onScroll: handleScroll,
      onWheel: handleUserScrollIntent,
      onTouchStart: handleUserScrollIntent,
      onTouchMove: handleUserScrollIntent,
      onPointerDown: handleUserScrollIntent,
      onKeyDown: handleKeyScrollIntent,
    },
  };
}
