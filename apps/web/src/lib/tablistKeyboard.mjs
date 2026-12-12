// Shared WAI-ARIA tablist keyboard pattern (automatic activation):
// ArrowRight/ArrowLeft move and select, Home/End jump to first/last.
// Tabs use roving tabindex (selected tab 0, others -1) at the call site.
export function nextTabIndex(key, current, count) {
  if (!count || count < 1) return -1;
  switch (key) {
    case "ArrowRight": return (current + 1) % count;
    case "ArrowLeft": return (current - 1 + count) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return -1;
  }
}

// Attach as onKeyDown on the role="tablist" container. `onSelect(id)` is
// the page's existing tab setter; focus moves to the newly selected tab.
export function handleTablistKeyDown(event, onSelect) {
  if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
  const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]:not([disabled])'));
  const current = tabs.indexOf(document.activeElement);
  if (current === -1) return;
  const next = nextTabIndex(event.key, current, tabs.length);
  if (next === -1) return;
  event.preventDefault();
  const target = tabs[next];
  const id = target.dataset.tabId;
  if (id) onSelect(id);
  target.focus();
}
