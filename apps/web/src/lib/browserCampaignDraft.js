import { emptyCampaignForm } from "./campaignLifecycle.js";
import { CAMPAIGN_WRITING_PATHS } from "./campaignWritingPaths.js";
import { normalizeSupportTypes } from "./supportNeeds.mjs";
import { validateTemplateParams, validateTemplateStyle } from "./campaignTemplates.js";

const KEY = "ifund-guest-campaign-v1";
const LEGACY_BACKUP = "ifund-unscoped-campaign-v1";

// Each verified owner gets a distinct session draft. The guest slot is
// legacy-only (drafts made before sign-in was required, 2026-12-01) and
// stays separate so signing out never reveals a previous account's work.
const ownerKey = ownerId => ownerId == null ? KEY + ":guest" : KEY + ":owner:" + encodeURIComponent(ownerId);

// Empty-form comparison must compare by value: the template and support
// defaults are arrays and objects, and two empty instances are never ===.
// A reference comparison would mistake every blank autosave for content
// and let it erase a migrated draft before hydration.
function sameEmptyValue(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => sameEmptyValue(item, b[index]));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const aKeys = Object.keys(a), bKeys = Object.keys(b);
    return aKeys.length === bKeys.length && aKeys.every((key) => sameEmptyValue(a[key], b[key]));
  }
  return false;
}

function scopedRecord(storage, ownerId) {
  const key = ownerKey(ownerId);
  let raw = storage.getItem(key);
  if (!raw) {
    // Migrate a legacy single-slot v2 record only to its matching owner.
    // Never erase a different owner's legacy record or claim it as guest.
    const legacy = storage.getItem(KEY);
    if (legacy) {
      let parsed;
      try { parsed = JSON.parse(legacy); } catch { return null; }
      if (parsed?.version === 2 && parsed.owner_id === ownerId &&
          parsed.form && typeof parsed.form === "object" && !Array.isArray(parsed.form)) {
        storage.setItem(key, legacy);
        storage.removeItem(KEY);
        raw = legacy;
      }
    }
  }
  if (!raw && ownerId != null) {
    // A v2 guest record from older previews used the unscoped key.
    // Copy it into the isolated guest slot, preserving it if
    // the destination write fails.
    const legacyGuest = storage.getItem(KEY);
    if (legacyGuest && !storage.getItem(ownerKey(null))) {
      let parsed;
      try { parsed = JSON.parse(legacyGuest); } catch { /* keep corrupt text */ }
      if (parsed?.version === 2 && parsed.owner_id === null) {
        storage.setItem(ownerKey(null), legacyGuest);
        storage.removeItem(KEY);
      }
    }
  }
  if (!raw) return null;
  let record;
  try { record = JSON.parse(raw); } catch { return null; }
  if (record?.version !== 2 || record.owner_id !== ownerId) return null;
  return record;
}

// Never expose a guest's private text to a newly signed-in account without
// an explicit user action. An import is non-destructive until the owner slot
// is written successfully; no existing owner draft is overwritten.
// Prefer a valid scoped guest record, but do not let corrupt scoped bytes
// conceal an older valid legacy draft. Read both slots under one storage
// error boundary; unavailable storage must not be mistaken for no draft.
function guestRecordForImport(storage) {
  const scopedKey = ownerKey(null);
  const candidates = [
    [scopedKey, storage.getItem(scopedKey)],
    [KEY, storage.getItem(KEY)],
  ];
  let invalid = false;
  for (const [source, raw] of candidates) {
    if (!raw) continue;
    let record;
    try { record = JSON.parse(raw); } catch { invalid = true; continue; }
    if (record?.version === 2 && record.owner_id === null &&
        record.form && typeof record.form === "object" && !Array.isArray(record.form))
      return { source, raw, record };
    // Do not interpret another owner's legacy record as guest corruption.
    if (source === scopedKey || record?.owner_id === null) invalid = true;
  }
  return invalid ? { invalid: true } : null;
}

export function hasUnclaimedGuestCampaign(storage) {
  const candidate = guestRecordForImport(storage);
  return Boolean(candidate && !candidate.invalid);
}

export function importGuestCampaign(storage, ownerId) {
  // Require an explicit import action. Never overwrite a separate owner's
  // record or trust storage operations that return without throwing.
  if (ownerId == null) return { status: "invalid_owner" };
  const destination = ownerKey(ownerId);
  let guest, existing;
  try {
    existing = storage.getItem(destination);
    guest = guestRecordForImport(storage);
  } catch { return { status: "storage_error" }; }
  if (existing && (!guest || guest.invalid)) return { status: "owner_exists" };
  if (!guest || guest.invalid) return { status: guest?.invalid ? "invalid_guest" : "missing_guest" };
  const expected = JSON.stringify({ ...guest.record, owner_id: ownerId });
  // A previous import may have copied the owner record but failed to remove
  // the original. A new EXPLICIT import can finish cleanup only while the
  // destination still matches the exact copy; never overwrite edited content.
  if (existing && existing !== expected) return { status: "owner_exists" };
  if (!existing) {
    try {
      storage.setItem(destination, expected);
      if (storage.getItem(destination) !== expected)
        return { status: "write_failed" };
    } catch { return { status: "write_failed" }; }
  }
  try {
    // Do not consume a guest draft replaced by a different session after
    // discovery. Preserve both copies and surface an actionable warning.
    if (storage.getItem(guest.source) !== guest.raw)
      return { status: "imported_guest_retained" };
    storage.removeItem(guest.source);
    if (storage.getItem(guest.source) !== null)
      return { status: "imported_guest_retained" };
    if (storage.getItem(destination) !== expected)
      return { status: "imported_guest_retained" };
  } catch {
    return { status: "imported_guest_retained" };
  }
  return { status: "imported" };
}

function restoreBrowserCampaignUnsafe(storage, ownerId) {
  const record = scopedRecord(storage, ownerId);
  if (!record) return emptyCampaignForm();
  return campaignForm(record.form);
}

function campaignForm(value) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return emptyCampaignForm();
  return Object.fromEntries(
    Object.entries(emptyCampaignForm()).map(([key, fallback]) => {
      // Template and support choices are reference-typed: keep them only
      // through the same validators the editor uses, never verbatim.
      if (key === "support_types") return [key, normalizeSupportTypes(value[key])];
      if (key === "template_params") return [key, validateTemplateParams(value[key])];
      if (key === "template_style") return [key, validateTemplateStyle(value[key]) || ""];
      return [key,
        typeof fallback === "boolean" ? value[key] === true :
          typeof value[key] === "string" ? value[key] : fallback];
    }),
  );
}

export function emptyWritingBrief() {
  return { writingPath: "write", details: "", beneficiary: "", need: "" };
}

function writingBrief(value) {
  const result = emptyWritingBrief();
  if (!value || typeof value !== "object" || Array.isArray(value))
    return result;
  if (CAMPAIGN_WRITING_PATHS.some((path) => path.id === value.writingPath))
    result.writingPath = value.writingPath;
  for (const key of ["details", "beneficiary", "need"])
    if (typeof value[key] === "string") result[key] = value[key];
  return result;
}

function restoreWritingBriefUnsafe(storage, ownerId) {
  return writingBrief(scopedRecord(storage, ownerId)?.writing_brief);
}

function rememberBrowserCampaignUnsafe(storage, ownerId, form, brief, { allowBlankOverwrite = false } = {}) {
  const key = ownerKey(ownerId);
  // Do not overwrite a damaged or mismatched scoped record on initial mount.
  // The editor will show an autosave warning instead of destroying recoverable text.
  const existing = storage.getItem(key);
  if (existing) {
    let parsed;
    try { parsed = JSON.parse(existing); } catch { return false; }
    if (parsed?.version !== 2 || parsed.owner_id !== ownerId ||
        !parsed.form || typeof parsed.form !== "object" || Array.isArray(parsed.form)) return false;
  }
  // Preserve unattributed or malformed legacy data without exposing it to an account.
  const legacy = storage.getItem(KEY);
  if (legacy && !storage.getItem(LEGACY_BACKUP)) {
    let parsed;
    try { parsed = JSON.parse(legacy); } catch { /* preserve malformed source */ }
    if (parsed?.version !== 2) storage.setItem(LEGACY_BACKUP, legacy);
  }
  // Resolve any legacy migration before checking the destination. A malformed
  // matching legacy record must remain untouched rather than being overwritten.
  const legacyOwned = storage.getItem(KEY);
  if (!existing && legacyOwned) {
    let parsed;
    try { parsed = JSON.parse(legacyOwned); } catch { /* preserve original bytes */ }
    if (parsed?.version === 2 && parsed.owner_id === ownerId &&
        (!parsed.form || typeof parsed.form !== "object" || Array.isArray(parsed.form))) return false;
  }
  // Migrate before writing, then validate again: a legacy record may have
  // populated the owner slot since the initial lookup.
  // If the first editor autosave still has its blank initial form, do not
  // replace a newly migrated draft before hydration can display its text.
  const restored = scopedRecord(storage, ownerId);
  const migrated = storage.getItem(key);
  if (!existing && migrated && restored) {
    const incoming = campaignForm(form);
    const original = campaignForm(restored.form);
    const blank = emptyCampaignForm();
    const incomingBlank = Object.keys(blank).every(field => sameEmptyValue(incoming[field], blank[field]));
    const originalHasContent = Object.keys(blank).some(field => !sameEmptyValue(original[field], blank[field]));
    if (incomingBlank && originalHasContent) return false;
  }
  // A repeated pre-hydration autosave must not erase an already migrated
  // nonempty draft. Only an explicit user edit may authorize a blank clear.
  if (migrated && !allowBlankOverwrite) {
    let saved;
    try { saved = JSON.parse(migrated); } catch { return false; }
    if (saved?.version === 2 && saved.owner_id === ownerId && saved.form &&
        typeof saved.form === "object" && !Array.isArray(saved.form)) {
      const blank = emptyCampaignForm();
      const incoming = campaignForm(form);
      const original = campaignForm(saved.form);
      if (Object.keys(blank).every(field => sameEmptyValue(incoming[field], blank[field])) &&
          Object.keys(blank).some(field => !sameEmptyValue(original[field], blank[field]))) return false;
    }
  }
  if (migrated) {
    let parsed;
    try { parsed = JSON.parse(migrated); } catch { return false; }
    if (parsed?.version !== 2 || parsed.owner_id !== ownerId ||
        !parsed.form || typeof parsed.form !== "object" || Array.isArray(parsed.form)) return false;
  }
  storage.setItem(key, JSON.stringify({
    version: 2, owner_id: ownerId,
    form: campaignForm(form), writing_brief: writingBrief(brief),
  }));
  return true;
}

function forgetBrowserCampaignUnsafe(storage, ownerId) {
  const key = ownerKey(ownerId);
  const raw = storage.getItem(key);
  if (raw) {
    let record;
    try { record = JSON.parse(raw); } catch { return false; }
    if (record?.version !== 2 || record.owner_id !== ownerId) return false;
    storage.removeItem(key);
  }
  // Only clear the old single-slot record if it belongs to this owner.
  const legacy = storage.getItem(KEY);
  if (legacy) {
    let record;
    try { record = JSON.parse(legacy); } catch { return false; }
    if (record?.version === 2 && record.owner_id === ownerId) storage.removeItem(KEY);
  }
  return true;
}

// Browser storage may throw SecurityError or QuotaExceededError at any step.
// Reads return safe empty views; mutations fail closed without claiming success.
// The editor must display an autosave warning when remember/forget returns false.
export function restoreBrowserCampaign(storage, ownerId) {
  try { return restoreBrowserCampaignUnsafe(storage, ownerId); }
  catch { return emptyCampaignForm(); }
}

export function restoreWritingBrief(storage, ownerId) {
  try { return restoreWritingBriefUnsafe(storage, ownerId); }
  catch { return emptyWritingBrief(); }
}

export function rememberBrowserCampaign(storage, ownerId, form, brief, options) {
  try { return rememberBrowserCampaignUnsafe(storage, ownerId, form, brief, options); }
  catch { return false; }
}

export function forgetBrowserCampaign(storage, ownerId) {
  try { return forgetBrowserCampaignUnsafe(storage, ownerId); }
  catch { return false; }
}
