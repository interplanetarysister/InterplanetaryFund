// Haptic feedback via the Vibration API (Cosmic Humanism spec):
// primary 18ms, warm 14ms, surface 10ms, ghost 8ms,
// milestone [20,60,20,60,40]. User toggle persists per device
// (ifund-haptics); unsupported devices no-op with a one-time
// fallback log so callers can use these freely.
const STORAGE_KEY = "ifund-haptics";
let fallbackLogged = false;

export function hapticsEnabled() {
  try {
    return typeof localStorage === "undefined" || localStorage.getItem(STORAGE_KEY) !== "off";
  } catch { return true; }
}

export function setHapticsEnabled(enabled) {
  try { localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off"); } catch { /* ignore */ }
  return enabled;
}

export function haptic(pattern = 10) {
  if (!hapticsEnabled()) return false;
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      return navigator.vibrate(pattern);
    }
  } catch { /* unsupported */ }
  if (!fallbackLogged && typeof console !== "undefined") {
    fallbackLogged = true;
    console.info("IFund haptics: Vibration API unsupported on this device; continuing without haptic feedback.");
  }
  return false;
}

export const HAPTIC_PATTERNS = Object.freeze({
  primary: 18,
  warm: 14,
  surface: 10,
  ghost: 8,
  milestone: Object.freeze([20, 60, 20, 60, 40]),
});

export const hapticPrimary = () => haptic(HAPTIC_PATTERNS.primary);
export const hapticWarm = () => haptic(HAPTIC_PATTERNS.warm);
export const hapticSurface = () => haptic(HAPTIC_PATTERNS.surface);
export const hapticGhost = () => haptic(HAPTIC_PATTERNS.ghost);
export const hapticMilestone = () => haptic([...HAPTIC_PATTERNS.milestone]);

// Existing caller names, mapped onto the spec patterns.
export const hapticTap = hapticGhost;
export const hapticSelect = hapticWarm;
export const hapticSuccess = hapticMilestone;
export const hapticWarn = () => haptic([20, 40, 20]);


// Desktop mouse and keyboard remain visually responsive without vibration.
// Legacy mobile browsers may omit pointerType from click events; only fall
// back when the click has a pointer count and the primary pointer is coarse.
export function isTactileActivation(event, hasCoarsePointer = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) {
  if (!event || event.defaultPrevented || event.detail === 0 || event.button !== 0
      || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
  const pointer = event.nativeEvent?.pointerType || event.pointerType;
  return pointer ? pointer === "touch" || pointer === "pen" : event.detail > 0 && hasCoarsePointer();
}
