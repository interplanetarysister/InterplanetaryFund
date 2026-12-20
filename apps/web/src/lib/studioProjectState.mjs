// Studio project state that must survive tab switches, auth events and
// session refresh/re-login (2026-12-20 editor-flow repair). Pure
// helpers only: provenance resolution, item dedupe by private-library
// row, project snapshot serialize/restore, and the Editor picker merge
// of device items with private-library rows.

export const STUDIO_PROJECT_KEY = "ifund-studio-project-v1";

export function studioProjectKey(ownerId) {
  return ownerId ? STUDIO_PROJECT_KEY + ":" + ownerId : null;
}

// Provenance is a property of the asset, never of the surface that
// opened it: an IFund-generated image opened from the Library is still
// IFund-generated in the Editor, as a video start frame, in Audio and
// in Publish. Only a genuinely uploaded/linked asset reads Uploaded.
export function provenanceForItem(item) {
  if (!item) return "uploaded";
  if (item.provenance) return item.provenance;
  if (item.mediaId) return "uploaded";
  if (item.source === "generated")
    return item.kind === "video" ? "ifund-video" : "ifund-image";
  if (item.source === "linked") return "external-url";
  return "uploaded";
}

export function sourceForProvenance(provenance) {
  if (provenance === "ifund-image" || provenance === "ifund-video" ||
      provenance === "self-hosted-video" || provenance === "concierge-video")
    return "generated";
  if (provenance === "external-url") return "linked";
  return "uploaded";
}

const PROVENANCE_RANK = {
  "ifund-image": 3, "ifund-video": 3, "self-hosted-video": 3,
  "concierge-video": 3, "extracted-frame": 2, "external-url": 1, uploaded: 0,
};

// Loading an existing library row into the Editor/start frame must
// reference that row, never create a second copy. Items dedupe by
// mediaId (falling back to local id); when copies disagree on
// provenance, the latest verified canonical row wins. Without that evidence,
// disagreeing stored labels degrade to Uploaded; never promote an inference.
export function dedupeStudioItems(items) {
  const byKey = new Map();
  for (const item of items || []) {
    if (!item) continue;
    const key = item.mediaId ? "media:" + item.mediaId : "id:" + item.id;
    const existing = byKey.get(key);
    if (!existing) { byKey.set(key, item); continue; }
    const keep = item.provenanceVerified ? item : existing.provenanceVerified ? existing :
      (PROVENANCE_RANK[provenanceForItem(item)] || 0) > (PROVENANCE_RANK[provenanceForItem(existing)] || 0) ? item : existing;
    const agrees=provenanceForItem(item)===provenanceForItem(existing);
    const provenance=keep.provenanceVerified||!keep.mediaId||agrees?provenanceForItem(keep):"uploaded";
    const other = keep === item ? existing : item;
    byKey.set(key, {
      ...other, ...keep,
      mediaId: keep.mediaId || other.mediaId || "",
      file: keep.file || other.file || null,
      dataUrl: keep.dataUrl || other.dataUrl || "",
      savedUrl: keep.savedUrl || other.savedUrl || "",
      provenance, provenanceVerified:Boolean(keep.provenanceVerified),
    });
  }
  return [...byKey.values()];
}

// The Editor picker lists device items AND the private library (the
// old picker only saw device items, so a 14-file library showed 1).
// Rows already open as device items appear once, by mediaId.
export function editorPickerOptions(items, libraryRows) {
  const openMediaIds = new Set((items || []).map((item) => item.mediaId).filter(Boolean));
  const local = (items || [])
    .filter((item) => item.kind !== "audio")
    .map((item) => ({
      value: "item:" + item.id,
      label: item.name + " (" + item.kind + ")",
      mediaId: item.mediaId || "",
      provenance: provenanceForItem(item),
    }));
  const library = (libraryRows || [])
    .filter((row) => row && !row.deletion_requested_at &&
      row.content_kind !== "audio" && !openMediaIds.has(row.id))
    .map((row) => ({
      value: "library:" + row.id,
      label: row.file_name + " (" + row.content_kind + ")",
      mediaId: row.id,
      provenance: row.provenance || "uploaded",
    }));
  return [...local, ...library];
}

// Durable project snapshot: selected asset identity (mediaId +
// provenance), generator prompt and caption. Bytes are never stored
// here; the asset re-opens from its private-library row on restore.
export function serializeProjectSnapshot({ selected, prompt, caption } = {}) {
  return JSON.stringify({
    v: 1,
    selected: selected ? {
      mediaId: selected.mediaId || "",
      name: selected.name || "",
      kind: selected.kind || "image",
      provenance: provenanceForItem(selected),
    } : null,
    prompt: prompt ? {
      title: prompt.title || "",
      description: prompt.description || "",
      style: prompt.style || "interstellar",
      exactCaption: prompt.exactCaption || "",
    } : null,
    caption: caption || "",
  });
}

export function parseProjectSnapshot(raw) {
  try {
    const parsed = JSON.parse(raw || "null");
    if (!parsed || typeof parsed !== "object" || parsed.v !== 1) return null;
    return {
      selected: parsed.selected && typeof parsed.selected === "object" ? {
        mediaId: String(parsed.selected.mediaId || ""),
        name: String(parsed.selected.name || ""),
        kind: ["image", "video", "audio"].includes(parsed.selected.kind)
          ? parsed.selected.kind : "image",
        provenance: String(parsed.selected.provenance || "uploaded"),
      } : null,
      prompt: parsed.prompt && typeof parsed.prompt === "object" ? {
        title: String(parsed.prompt.title || ""),
        description: String(parsed.prompt.description || ""),
        style: String(parsed.prompt.style || "interstellar"),
        exactCaption: String(parsed.prompt.exactCaption || ""),
      } : null,
      caption: String(parsed.caption || ""),
    };
  } catch {
    return null;
  }
}

// Motion prompt for Turn into a video: derived from the image's own
// description, never an unrelated prefilled prompt. Empty description
// means an empty prompt with an honest placeholder.
export function motionPromptForImage(description) {
  const text = String(description || "").trim();
  if (!text) return "";
  return ("Animate this image: " + text).slice(0, 900);
}
