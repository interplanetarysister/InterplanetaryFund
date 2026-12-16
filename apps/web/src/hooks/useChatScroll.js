import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  CHAT_PIN_THRESHOLD_PX,
  chatScrollDecision,
  distanceFromBottom,
  isPinnedToBottom,
  scrollBehaviorFor,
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
  const previousRef = useRef({ resetKey: undefined, itemCount: 0, positioned: false });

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
    element.scrollTo({
      top: element.scrollHeight,
      behavior: scrollBehaviorFor({ instant, reducedMotion }),
    });
    if (distanceFromBottom(element) <= threshold) {
      programmaticRef.current = false;
    } else {
      // A smooth jump that the reader interrupts (or that never quite
      // lands) must not suppress pin detection forever.
      window.clearTimeout(programmaticTimer.current);
      programmaticTimer.current = window.setTimeout(() => {
        programmaticRef.current = false;
        const current = scrollRef.current;
        if (current) pinnedRef.current = isPinnedToBottom(current, threshold);
      }, 800);
    }
  }, [threshold]);

  useLayoutEffect(() => {
    const previous = previousRef.current;
    const decision = chatScrollDecision({
      resetChanged: previous.resetKey !== resetKey,
      positioned: previous.positioned,
      prevCount: previous.itemCount,
      nextCount: itemCount,
      pinned: pinnedRef.current,
      followGrowth,
    });
    previousRef.current = { resetKey, itemCount, positioned: decision.positioned };
    if (decision.action === "instant") jumpToBottom(true);
    else if (decision.action === "smooth") jumpToBottom(false);
    else if (decision.action === "pill") setShowNew(true);
  }, [resetKey, itemCount, followGrowth, jumpToBottom]);

  useEffect(() => () => window.clearTimeout(programmaticTimer.current), []);

  const handleScroll = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    const pinned = isPinnedToBottom(element, threshold);
    if (programmaticRef.current) {
      // Intermediate positions during our own smooth jump are not the
      // reader unpinning; only landing (or the timeout) ends the jump.
      if (pinned) {
        programmaticRef.current = false;
        pinnedRef.current = true;
        setShowNew(false);
      }
      return;
    }
    pinnedRef.current = pinned;
    if (pinned) setShowNew(false);
  }, [threshold]);

  // Wheel/touch intent cancels programmatic-scroll suppression so the
  // reader can always take over mid-animation.
  const handleUserScrollIntent = useCallback(() => {
    programmaticRef.current = false;
  }, []);

  const pinToBottom = useCallback(() => {
    pinnedRef.current = true;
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
    },
  };
}
