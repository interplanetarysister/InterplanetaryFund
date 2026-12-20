// Eclipse Studio — saved-creation metadata via Firebase (config-optional).
//
// Firebase here is only an optional home for creation *metadata*
// (title/kind/model/media reference). Media bytes and the member's
// creations of record stay in IFund's own library; when Firebase is not
// configured, saving falls back to that library with no network call.
//
// No Firebase SDK dependency and no Gemini key ever reaches the client.
// The VITE_FIREBASE_* values are public web-app config identifiers, not
// secrets. Owner-scoped Firestore rules (firebase/firestore.rules)
// require Firebase Auth (custom-token bridge from the IFund session)
// plus App Check wiring before this REST path is enabled in production;
// until then a configured project will reject unauthenticated writes and
// this module reports that honestly instead of claiming a save.

export const ECLIPSE_CREATIONS_COLLECTION = "eclipse_creations";

const CONFIG_FIELDS = [
  ["apiKey", "VITE_FIREBASE_API_KEY"],
  ["authDomain", "VITE_FIREBASE_AUTH_DOMAIN"],
  ["projectId", "VITE_FIREBASE_PROJECT_ID"],
  ["storageBucket", "VITE_FIREBASE_STORAGE_BUCKET"],
  ["messagingSenderId", "VITE_FIREBASE_MESSAGING_SENDER_ID"],
  ["appId", "VITE_FIREBASE_APP_ID"],
];

/**
 * Read public Firebase web config from an env-like object
 * (import.meta.env in the app, a plain object in tests).
 * Returns null unless apiKey + projectId + appId are all present —
 * a partial config is treated as not configured, never half-used.
 */
export function readFirebaseConfig(envLike) {
  const env = envLike && typeof envLike === "object" ? envLike : {};
  const config = {};
  for (const [field, name] of CONFIG_FIELDS) {
    const value = typeof env[name] === "string" ? env[name].trim() : "";
    if (value) config[field] = value;
  }
  if (!config.apiKey || !config.projectId || !config.appId) return null;
  return config;
}

/** Honest configured/fallback status for display and branching. */
export function firebaseCreationsStatus(config) {
  if (!config) {
    return {
      configured: false,
      mode: "ifund-library",
      message:
        "Firebase is not configured. Saved creations stay in your IFund library.",
    };
  }
  return {
    configured: true,
    mode: "firestore",
    message:
      "Firebase is configured for saved-creation metadata. Your IFund library remains the copy of record.",
  };
}

function firestoreFields(creation) {
  const fields = {};
  const put = (name, value) => {
    if (value === undefined || value === null || value === "") return;
    fields[name] = { stringValue: String(value) };
  };
  put("ownerId", creation.ownerId);
  put("title", creation.title);
  put("kind", creation.kind);
  put("model", creation.model);
  put("mediaRef", creation.mediaRef);
  const createdAt = creation.createdAt || new Date().toISOString();
  fields.createdAt = { timestampValue: new Date(createdAt).toISOString() };
  return fields;
}

/**
 * Save creation metadata. With no config: no network, explicit fallback
 * result. With config: POST the Firestore REST documents endpoint for
 * the eclipse_creations collection. A non-2xx response is reported as
 * not saved (with the fallback named) — never claimed as saved.
 *
 * Note: production use requires the Firebase Auth custom-token bridge
 * and App Check (see firebase/firestore.rules header and
 * docs/integrations/ECLIPSE_STUDIO_GEMINI_FIREBASE.md). Without an auth
 * token the owner-scoped rules reject the write, which surfaces here
 * as { saved: false, reason: "firestore_rejected", status }.
 */
export async function saveCreationMetadata(config, creation, fetcher = fetch) {
  if (!config) {
    return { saved: false, reason: "firebase_not_configured", fallback: "ifund-library" };
  }
  if (!creation?.ownerId) {
    return { saved: false, reason: "missing_owner", fallback: "ifund-library" };
  }
  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}` +
    `/databases/(default)/documents/${ECLIPSE_CREATIONS_COLLECTION}` +
    `?key=${encodeURIComponent(config.apiKey)}`;
  let result;
  try {
    result = await fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields: firestoreFields(creation) }),
    });
  } catch {
    return { saved: false, reason: "firestore_unreachable", fallback: "ifund-library" };
  }
  if (!result.ok) {
    return {
      saved: false,
      reason: "firestore_rejected",
      status: result.status,
      fallback: "ifund-library",
    };
  }
  const payload = await result.json().catch(() => ({}));
  return { saved: true, mode: "firestore", name: payload.name || "" };
}
