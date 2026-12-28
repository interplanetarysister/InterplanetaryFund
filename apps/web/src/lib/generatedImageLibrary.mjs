// Auto-save for AI-generated images.
//
// Every image AI generates or improves for a member is persisted to that
// member's private media library the moment it exists, so a lost session, a
// closed tab, a missed click, or a navigation can never lose it. This mirrors
// the video pattern: finished videos are stored server-side on completion
// into the same private library.
//
// The manual "Save to IFund cover storage" button is a DIFFERENT store (the
// public cover storage that campaigns link to) and is untouched by this
// module. Nothing here attaches an image to a campaign, opens the Editor,
// or publishes anything.
//
// The server creates a new library row for every upload (no content
// deduplication), so the caller must pass a per-component Set of already
// saved SHA-256 digests. A repeated save of identical bytes returns null
// without a second upload; a new image always gets its own row.
import { uploadMyMedia } from "../api/memberMedia.js";

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes),
  );
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Persist one generated image file to the private media library.
// Returns the server receipt, or null when these exact bytes were already
// saved through this guard set. Throws on any upload or receipt failure so
// the caller can say so honestly and keep the manual Save available —
// never silently drop the image.
export async function autoSaveGeneratedImage(client, file, savedSha256s, { upload = uploadMyMedia, source = "ifund-image", prompt = null, provenanceReceipt = null, expectedOwnerId } = {}) {
  if (!file || typeof file.arrayBuffer !== "function") throw new Error("No generated image to save.");
  const sha = await sha256Hex(await file.arrayBuffer());
  if (savedSha256s?.has(sha)) return null;
  const receipt = await upload(client, file, { source, prompt, ...(expectedOwnerId !== undefined ? {expectedOwnerId} : {}), ...(provenanceReceipt ? { provenanceReceipt } : {}) });
  if (!receipt || receipt.sha256 !== sha) throw new Error("The saved media receipt did not match the generated image.");
  savedSha256s?.add(sha);
  return receipt;
}
