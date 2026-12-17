import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  CHAT_PIN_THRESHOLD_PX,
  chatScrollDecision,
  distanceFromBottom,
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
 */
export function useChatScroll({
  resetKey = null,
  itemCount = 0,
  threshold = CHAT_PIN_THRESHOLD_PX,
  followGrowth = true,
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
  const previousRef = useRef({ resetKey: undefined, itemCount: 0, positioned: false, scrollHeight: null });

  const jumpToBottom = useCallback((instant = false) => {
    const element = scrollRef.current;
    pinnedRef.current = true;
    setShowNew(false);
    if (!element) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
    const resetChanged = previous.resetKey !== resetKey;
    const element = scrollRef.current;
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
    });
    if (itemCount > previous.itemCount || resetChanged) forcePinRef.current = false;
    previousRef.current = {
      resetKey, itemCount, positioned: decision.positioned,
      scrollHeight: element ? element.scrollHeight : previous.scrollHeight,
    };
    if (decision.action === "instant") jumpToBottom(true);
    else if (decision.action === "smooth") jumpToBottom(false);
    else if (decision.action === "pill") setShowNew(true);
  }, [resetKey, itemCount, followGrowth, jumpToBottom]);

  useEffect(() => () => window.clearTimeout(programmaticTimer.current), []);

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
    programmaticRef.current = false;
    programmaticDistanceRef.current = null;
    forcePinRef.current = false;
    const element = scrollRef.current;
    if (element) pinnedRef.current = isPinnedToBottom(element, threshold);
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
