// Mobile-friendly sound picker for one video: choose a clip from your own
// clips or the shared library, upload audio, or generate a narration — then
// attach it as the video's soundtrack. Administrators can also share one of
// their own clips with every account holder from here.
//
// The soundtrack is a link, not a baked-in audio track: the video file
// stays silent on its own and the clip plays with it wherever the video is
// watched (see VideoWithSoundtrack). Music and effects repeat under a
// longer video; a voice clip plays once.
import { useEffect, useRef, useState } from "react";
import { authClient } from "@/api/auth";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { uploadMyMedia, validateLibraryFile } from "@/api/memberMedia";
import MediaLibraryLink from "@/components/media/MediaLibraryLink";
import {
  listSoundClips, registerSoundClip, narrateSoundClip, shareSoundClip, unshareSoundClip, renameSoundClip, deleteSoundClip,
  clipAudioBlobUrl, getVideoSoundtrack, setVideoSoundtrack, audioSessionToken,
  AUDIO_LAYER_LABELS, NARRATION_LANGS, clampGain,
} from "@/api/audioClips";

const button = "min-h-11 rounded-xl border border-input bg-background px-4 py-3 text-sm font-semibold disabled:opacity-50";
const primaryButton = "min-h-11 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50";

export default function SoundtrackPicker({ videoMediaId, videoTitle = "this video", onAttached }) {
  const { user } = useAuthSession();
  const adminStatus = useAdminAccess(user);
  const [clips, setClips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [current, setCurrent] = useState(null);
  const [gain, setGain] = useState(0.8);
  const [busy, setBusy] = useState("");
  const [previewId, setPreviewId] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const previewUrlRef = useRef("");
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadLayer, setUploadLayer] = useState("music");
  const [narrationText, setNarrationText] = useState("");
  const [narrationLang, setNarrationLang] = useState("en");
  const [search, setSearch] = useState("");
  const [editingClip, setEditingClip] = useState(null);
  const [confirmRemoval, setConfirmRemoval] = useState(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    setCurrent(null); setGain(0.8); setPreviewId(""); setPreviewUrl("");
    setEditingClip(null); setConfirmRemoval(null); setNotice("");
    (async () => {
      setLoading(true);
      setError("");
      try {
        const [found, track] = await Promise.all([
          listSoundClips(),
          getVideoSoundtrack(videoMediaId),
        ]);
        if (!active) return;
        setClips(found);
        if (track?.clip_id) {
          setCurrent(track);
          setGain(clampGain(track.gain, 0.8));
        }
      } catch (cause) {
        if (active) setError(cause?.message || "Sound clips could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      mounted.current = false;
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, [videoMediaId]);

  async function refresh() {
    try {
      const found = await listSoundClips();
      if (mounted.current) setClips(found);
    } catch { /* list already shown; a failed refresh keeps the last list */ }
  }

  async function persistAttachment(clipId, level) {
    const saved = await setVideoSoundtrack(videoMediaId, { clipId, gain: clampGain(level, 0.8) });
    if (mounted.current) {
      setCurrent(saved);
      onAttached?.(saved);
      window.dispatchEvent(new CustomEvent("ifund-soundtrack-changed", { detail: { videoMediaId } }));
    }
    return saved;
  }

  async function attach(clipId, level = gain) {
    if (!clipId || busy) return;
    setBusy("attach");
    setError("");
    setNotice("");
    try {
      const saved = await persistAttachment(clipId, level);
      const clip = clips.find((entry) => entry.id === clipId);
      if (mounted.current) {
        setNotice(`Sound attached — ${videoTitle} now plays with “${saved.clip?.title || clip?.title || "sound clip"}”.`);
      }
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "The sound could not be attached.");
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  async function saveClipName(event) {
    event.preventDefault();
    const title = editingClip?.title?.trim();
    if (!editingClip || !title || busy) return;
    setBusy("rename-" + editingClip.id); setError(""); setNotice("");
    try {
      const changed = await renameSoundClip(editingClip.id, title);
      if (mounted.current) {
        setClips(items => items.map(item => item.id === changed.id ? changed : item));
        setCurrent(item => item?.clip_id === changed.id ? { ...item, clip: changed } : item);
        setEditingClip(null); setNotice("Clip name saved.");
      }
    } catch (cause) { if (mounted.current) setError(cause?.message || "The clip name could not be saved."); }
    finally { if (mounted.current) setBusy(""); }
  }

  async function removeClip(id) {
    if (busy || confirmRemoval !== id) return;
    setBusy("delete-" + id); setError(""); setNotice("");
    try {
      await deleteSoundClip(id);
      if (mounted.current) {
        setClips(items => items.filter(item => item.id !== id));
        if (previewId === id) {
          setPreviewId(""); setPreviewUrl("");
          if (previewUrlRef.current) { URL.revokeObjectURL(previewUrlRef.current); previewUrlRef.current = ""; }
        }
        setConfirmRemoval(null); setNotice("Clip removed. Its source file remains in your private media library.");
      }
    } catch (cause) { if (mounted.current) setError(cause?.message || "The clip could not be removed."); }
    finally { if (mounted.current) setBusy(""); }
  }

  async function removeSoundtrack() {
    if (busy) return;
    setBusy("remove");
    setError("");
    setNotice("");
    try {
      await setVideoSoundtrack(videoMediaId, { clipId: null });
      if (mounted.current) {
        setCurrent(null);
        setNotice("Attached sound removed. Only sound already in the video file (if any) will play.");
        onAttached?.({ clip_id: null });
        window.dispatchEvent(new CustomEvent("ifund-soundtrack-changed", { detail: { videoMediaId } }));
      }
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "The sound could not be removed.");
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  async function preview(clip) {
    if (previewId === clip.id) {
      setPreviewId("");
      setPreviewUrl("");
      if (previewUrlRef.current) { URL.revokeObjectURL(previewUrlRef.current); previewUrlRef.current = ""; }
      return;
    }
    setError("");
    try {
      const token = await audioSessionToken();
      const url = await clipAudioBlobUrl(clip.id, { token });
      if (!mounted.current) { URL.revokeObjectURL(url); return; }
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = url;
      setPreviewUrl(url);
      setPreviewId(clip.id);
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "That clip could not be played.");
    }
  }

  async function share(clip) {
    if (busy) return;
    setBusy("share-" + clip.id);
    setError("");
    try {
      const updated = clip.shared
        ? await unshareSoundClip(clip.id)
        : await shareSoundClip(clip.id);
      if (mounted.current) {
        setClips((current) => current.map((entry) => (entry.id === clip.id ? updated : entry)));
        setNotice(updated.shared
          ? `“${clip.title}” is now in the shared library for all members.`
          : `“${clip.title}” is no longer shared.`);
      }
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "The clip could not be shared.");
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  async function uploadClip(file) {
    if (!file || busy) return;
    const problem = validateLibraryFile(file);
    if (problem) { setError(problem); return; }
    const title = (uploadTitle.trim() || file.name.replace(/\.[^.]+$/, "").slice(0, 120)).trim();
    setBusy("upload");
    setError("");
    setNotice("");
    try {
      const receipt = await uploadMyMedia(authClient(), file);
      const clip = await registerSoundClip({ mediaId: receipt.id, title, layer: uploadLayer });
      if (mounted.current) {
        setClips((current) => [clip, ...current]);
        setUploadTitle("");
        setNotice(`“${clip.title}” is ready — tap Attach to add it to ${videoTitle}.`);
      }
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "That audio file could not be added.");
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  async function generateNarration(event) {
    event?.preventDefault();
    if (busy) return;
    if (narrationText.trim().length < 10 || narrationText.trim().length > 500) {
      setError("Narration text must be 10 to 500 characters.");
      return;
    }
    setBusy("narrate");
    setError("");
    setNotice("");
    try {
      const clip = await narrateSoundClip({ text: narrationText.trim(), lang: narrationLang });
      // Narration spends the same shared AI creation allowance as images
      // and video, so the balance every studio surface shows must refresh
      // now — otherwise the member sees creations they no longer have and
      // image generation then fails with a surprise "allowance used" error.
      window.dispatchEvent(new Event("ifund-ai-creation-completed"));
      if (!mounted.current) return;
      setClips((current) => [clip, ...current]);
      setNarrationText("");
      try {
        await persistAttachment(clip.id, gain);
        if (mounted.current) setNotice(`Narration generated and attached to ${videoTitle}.`);
      } catch (cause) {
        if (mounted.current) {
          setNotice("Narration saved to your clips, but attachment was not confirmed.");
          setError(cause?.message || "Choose the saved clip and retry attaching it.");
        }
      }
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "The narration could not be generated.");
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  const matches = clip => `${clip.title || ""} ${AUDIO_LAYER_LABELS[clip.layer] || clip.layer || ""}`.toLowerCase().includes(search.trim().toLowerCase());
  const mine = clips.filter((clip) => clip.owner_id === user?.id && matches(clip));
  const shared = clips.filter((clip) => clip.owner_id !== user?.id && matches(clip));
  const isAdmin = adminStatus === "admin";

  if (loading) return <p role="status" className="text-sm text-muted-foreground">Loading sound clips…</p>;

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}

      <section className="space-y-3 rounded-xl border border-border p-4" aria-label="Current soundtrack">
        <h3 className="font-semibold">Sound for {videoTitle}</h3>
        {current?.clip_id ? (
          <>
            <p className="text-sm">
              Attached: {current.clip?.title || "sound clip"}
              {current.clip?.layer ? ` (${AUDIO_LAYER_LABELS[current.clip.layer] || current.clip.layer})` : ""}
            </p>
            <label className="block text-sm font-medium">Sound level: {Math.round(gain * 100)}%
              <input type="range" min={0} max={100} value={Math.round(gain * 100)} aria-label="Sound level"
                className="mt-2 w-full"
                onChange={(e) => setGain(Number(e.target.value) / 100)} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primaryButton} disabled={busy === "attach"} onClick={() => attach(current.clip_id, gain)}>
                {busy === "attach" ? "Saving…" : "Save sound level"}
              </button>
              <button type="button" className={button} disabled={busy === "remove"} onClick={removeSoundtrack}>
                {busy === "remove" ? "Removing…" : "Remove sound"}
              </button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No attached sound clip yet. Pick a clip below to add one; any sound already in the video file still plays.</p>
        )}
      </section>

      <section className="space-y-3" aria-label="Your sound clips">
        <h3 className="font-semibold">Your clips</h3>
        <label className="block text-sm font-medium">Find a sound clip
          <input type="search" inputMode="search" autoComplete="off" value={search} onChange={event => setSearch(event.target.value)} className="mt-1 w-full rounded-xl border border-input bg-background px-3 py-2" placeholder="Search title or layer" />
        </label>
        {mine.length === 0 ? (
          <p className="text-sm text-muted-foreground">{search ? "No matching clips." : "You have no sound clips yet. Upload audio or generate a narration below."}</p>
        ) : (
          <ul className="space-y-2">
            {mine.map((clip) => (
              <li key={clip.id} className="space-y-2 rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{clip.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {AUDIO_LAYER_LABELS[clip.layer] || clip.layer}
                      {clip.source === "generated" ? " · Generated narration" : clip.source === "tone" ? " · Tone" : " · Uploaded"}
                      {clip.duration_seconds ? ` · ${Math.round(clip.duration_seconds)}s` : ""}
                      {clip.shared ? " · Shared with all members" : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={button} onClick={() => preview(clip)}>
                      {previewId === clip.id ? "Hide preview" : "Listen"}
                    </button>
                    <button type="button" className={primaryButton} disabled={busy === "attach" || current?.clip_id === clip.id} onClick={() => attach(clip.id)}>
                      {current?.clip_id === clip.id ? "Attached" : "Attach"}
                    </button>
                    <button type="button" className={button} disabled={Boolean(busy)} onClick={() => { setEditingClip({ id: clip.id, title: clip.title }); setConfirmRemoval(null); setNotice(""); setError(""); }}>Rename</button>
                    <button type="button" className={button} disabled={Boolean(busy) || current?.clip_id === clip.id} onClick={() => { setConfirmRemoval(clip.id); setEditingClip(null); setNotice(""); setError(""); }}>Remove clip</button>
                    {isAdmin && (
                      <button type="button" className={button} disabled={busy === "share-" + clip.id} onClick={() => share(clip)}>
                        {clip.shared ? "Unshare" : "Share with all members"}
                      </button>
                    )}
                  </div>
                </div>
                {editingClip?.id === clip.id && <form className="flex flex-wrap gap-2" onSubmit={saveClipName}>
                  <input aria-label="New clip name" value={editingClip.title} maxLength={120} required onChange={e => setEditingClip({ id: clip.id, title: e.target.value })} className="min-w-0 flex-1 rounded-xl border border-input bg-background px-3 py-2" />
                  <button type="submit" className={primaryButton} disabled={Boolean(busy) || !editingClip.title.trim()}>Save name</button>
                  <button type="button" className={button} disabled={Boolean(busy)} onClick={() => { setEditingClip(null); setNotice(""); }}>Cancel</button>
                </form>}
                {confirmRemoval === clip.id && <div className="space-y-2" role="group" aria-label="Confirm clip removal">
                  <p className="text-sm">Remove this clip from your sound list? The original audio file stays in your media library.</p>
                  <button type="button" className={button} disabled={Boolean(busy)} onClick={() => removeClip(clip.id)}>Confirm remove</button>{" "}
                  <button type="button" className={button} disabled={Boolean(busy)} onClick={() => setConfirmRemoval(null)}>Cancel</button>
                </div>}
                {previewId === clip.id && previewUrl && (
                  <audio src={previewUrl} controls preload="auto" className="w-full" aria-label={`Preview ${clip.title}`} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {shared.length > 0 && (
        <section className="space-y-3" aria-label="Shared sound library">
          <h3 className="font-semibold">Shared library — added by administrators</h3>
          <ul className="space-y-2">
            {shared.map((clip) => (
              <li key={clip.id} className="space-y-2 rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{clip.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {AUDIO_LAYER_LABELS[clip.layer] || clip.layer}
                      {clip.duration_seconds ? ` · ${Math.round(clip.duration_seconds)}s` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={button} onClick={() => preview(clip)}>
                      {previewId === clip.id ? "Hide preview" : "Listen"}
                    </button>
                    <button type="button" className={primaryButton} disabled={busy === "attach" || current?.clip_id === clip.id} onClick={() => attach(clip.id)}>
                      {current?.clip_id === clip.id ? "Attached" : "Attach"}
                    </button>
                  </div>
                </div>
                {previewId === clip.id && previewUrl && (
                  <audio src={previewUrl} controls preload="auto" className="w-full" aria-label={`Preview ${clip.title}`} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3 rounded-xl border border-border p-4" aria-label="Add a sound clip">
        <h3 className="font-semibold">Add a clip</h3>
        <label className="block text-sm font-medium">Clip name (optional — uses the file name if blank)
          <input value={uploadTitle} onChange={(e) => setUploadTitle(e.target.value)} maxLength={120}
            placeholder="e.g. Warm welcome music"
            className="mt-2 w-full rounded-xl border border-input bg-background px-4 py-3 text-sm" />
        </label>
        <label className="block text-sm font-medium">Layer
          <select value={uploadLayer} onChange={(e) => setUploadLayer(e.target.value)}
            className="mt-2 w-full rounded-xl border border-input bg-background px-4 py-3 text-sm">
            <option value="voice">Voice</option>
            <option value="music">Music</option>
            <option value="effects">Effects</option>
          </select>
        </label>
        <label className="block text-sm font-medium">Upload audio (MP3, WAV, OGG or M4A, up to 16 MB)
          <input type="file" accept="audio/*" className="mt-2 w-full rounded-xl border border-input bg-background p-3 text-sm"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0] || null;
              e.currentTarget.value = "";
              if (file) void uploadClip(file);
            }} />
        </label>
        <p className="text-xs text-muted-foreground">Only upload audio you have the right to use. Uploaded clips are stored in your private media library and count toward its limits.</p>
        <MediaLibraryLink label="Open your media library" hint="Your uploaded clips live here" />
      </section>

      <form onSubmit={generateNarration} className="space-y-3 rounded-xl border border-border p-4" aria-label="Generate narration">
        <h3 className="font-semibold">Generate a narration</h3>
        <p className="text-sm text-muted-foreground">
          AI reads your words aloud (up to 500 characters) and attaches the narration to this video.
          It uses the same free weekly AI allowance as artwork and video generation.
        </p>
        <label className="block text-sm font-medium">What should the narration say?
          <textarea value={narrationText} onChange={(e) => setNarrationText(e.target.value)}
            rows={3} minLength={10} maxLength={500} required
            placeholder="Help a family recover this winter with warm meals and a safe place to stay."
            className="mt-2 w-full rounded-xl border border-input bg-background px-4 py-3 text-sm" />
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-sm font-medium">Language
            <select value={narrationLang} onChange={(e) => setNarrationLang(e.target.value)}
              className="mt-2 rounded-xl border border-input bg-background px-4 py-3 text-sm">
              {NARRATION_LANGS.map((lang) => <option key={lang.id} value={lang.id}>{lang.label}</option>)}
            </select>
          </label>
          <button type="submit" className={primaryButton} disabled={busy === "narrate" || narrationText.trim().length < 10}>
            {busy === "narrate" ? "Generating…" : "Generate and attach"}
          </button>
        </div>
      </form>
    </div>
  );
}
