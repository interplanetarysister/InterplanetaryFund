/**
 * Floating "↓ New" pill shown when a new chat message arrives while the
 * reader is scrolled up (UX Slice 1). Render inside a `relative` wrapper
 * around the scroll container; clicking jumps to the newest message.
 *
 * Contrast (WCAG, computed 2026-12-15): white on cyan-700 (#0E7490) is
 * 5.36:1 in both themes; the cyan-700 surface against the chat log is
 * 5.21:1 (light) / 3.51:1 (dark), 3.08:1 on the always-dark side panel
 * and 3.77:1 on the operations room — all ≥3:1 for a UI component. The
 * focus ring is cyan-700 on light surfaces (≥3.08:1) and cyan-300 in
 * dark theme (≥11:1). Minimum 44px touch target.
 */
export default function ChatNewMessagePill({ show, onClick }) {
  if (!show) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Jump to newest message"
      className="absolute bottom-3 left-1/2 z-20 inline-flex min-h-11 min-w-11 -translate-x-1/2 items-center justify-center gap-1 rounded-full border border-cyan-300 bg-cyan-700 px-4 text-sm font-bold text-white shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-700 focus-visible:ring-offset-2 dark:focus-visible:ring-cyan-300"
    >
      <span aria-hidden="true">↓</span> New
    </button>
  );
}
