// Search-input / URL-param synchronisation (2026-12-14 audit).
//
// Discover and Help bound their search <input> value directly to the ?q=
// URL parameter and wrote every keystroke back with a router replace
// navigation. Router state updates are asynchronous: typing faster than
// the navigation round-trip re-rendered the input from the stale param
// and silently ate characters ("Vader" -> "Vder", "donate" -> "doe").
//
// The fix keeps the typed value in local state (the input's source of
// truth) and treats the URL as a write-through mirror. Param changes
// that merely echo a value this input already wrote — including lagging
// intermediate echoes from rapid typing — must never overwrite the
// local value. A param change that was NOT written here (Back/Forward,
// a shared link, another control clearing the filter) is adopted.
//
// Pure functions only so node:test can simulate rapid typing with
// lagging echoes without a DOM.

export function createSearchInputState(initial = "") {
  return { local: String(initial || ""), written: [] };
}

// A keystroke (or programmatic set): local value wins immediately and
// the value is remembered so its later URL echo can be recognised.
export function typeSearchInput(state, value) {
  const next = String(value ?? "");
  return { local: next, written: [...state.written, next].slice(-32) };
}

// The URL param changed. If it matches a value this input wrote, it is
// an echo (possibly a stale intermediate from rapid typing): keep the
// local value and drop that echo and everything written before it.
// Otherwise it is an external change: adopt it as the local value.
export function reconcileSearchParam(state, param) {
  const value = String(param ?? "");
  const echoIndex = state.written.indexOf(value);
  if (echoIndex !== -1) {
    return { local: state.local, written: state.written.slice(echoIndex + 1) };
  }
  if (value === state.local) return state;
  return { local: value, written: [] };
}
