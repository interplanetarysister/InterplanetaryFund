// "Sound for your videos" — the Media Studio Audio tab section. Pick one of
// the member's saved videos, hear it with its current soundtrack, and add
// or change the sound with SoundtrackPicker. Saved videos come from the
// private media library; generated videos land there when they finish.
import { useEffect, useRef, useState } from "react";
import { authClient } from "@/api/auth";
import { listMyMedia, downloadMyMedia } from "@/api/memberMedia";
import SoundtrackPicker from "./SoundtrackPicker";
import VideoWithSoundtrack from "./VideoWithSoundtrack";
import CollapsibleSection from "@/components/ui/CollapsibleSection";

export default function VideoSoundtrackSection({projectItem, onChooseLibrary, onSaveVideo, saving=false}={}) {
  if(onChooseLibrary) return (
    <CollapsibleSection title="Sound for your video" accent="violet" ariaLabel="Sound for your selected video"
      description="Sound plays in the shared Eclipse player. It is not baked into downloaded video files.">
      {projectItem?.kind==="video" && projectItem.mediaId ? (
        <SoundtrackPicker key={projectItem.mediaId} videoMediaId={projectItem.mediaId} videoTitle={projectItem.name}/>
      ) : projectItem?.kind==="video" && projectItem.file ? (
        <button type="button" className="ifund-interactive min-h-11 rounded-xl border border-input px-4 font-semibold" disabled={saving} onClick={onSaveVideo}>{saving?"Saving…":"Save video to attach sound"}</button>
      ) : (
        <button type="button" className="ifund-interactive min-h-11 rounded-xl border border-input px-4 font-semibold" onClick={onChooseLibrary}>Choose a saved video from Library</button>
      )}
    </CollapsibleSection>
  );
  return <SavedVideoSoundtrackSection/>;
}
function SavedVideoSoundtrackSection() {
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [loadingVideo, setLoadingVideo] = useState(false);
  const videoUrlRef = useRef("");
  const mounted = useRef(true);
  const selectionRevision = useRef(0);

  useEffect(() => {
    mounted.current = true;
    (async () => {
      try {
        const rows = await listMyMedia(authClient());
        if (!mounted.current) return;
        setVideos(rows.filter((row) => row.content_kind === "video" && !row.deletion_requested_at));
      } catch (cause) {
        if (mounted.current) setError(cause?.message || "Your saved videos could not be loaded.");
      } finally {
        if (mounted.current) setLoading(false);
      }
    })();
    return () => {
      mounted.current = false;
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    };
  }, []);

  async function chooseVideo(id) {
    const request = ++selectionRevision.current;
    setSelectedId(id);
    setVideoUrl("");
    if (videoUrlRef.current) { URL.revokeObjectURL(videoUrlRef.current); videoUrlRef.current = ""; }
    if (!id) { setLoadingVideo(false); return; }
    const row = videos.find((entry) => entry.id === id);
    if (!row) return;
    setLoadingVideo(true);
    setError("");
    try {
      const blob = await downloadMyMedia(authClient(), row);
      if (!mounted.current || request !== selectionRevision.current) return;
      const url = URL.createObjectURL(blob);
      videoUrlRef.current = url;
      setVideoUrl(url);
    } catch (cause) {
      if (mounted.current && request === selectionRevision.current) setError(cause?.message || "That video could not be loaded for preview.");
    } finally {
      if (mounted.current && request === selectionRevision.current) setLoadingVideo(false);
    }
  }

  const selected = videos.find((entry) => entry.id === selectedId) || null;
  const filtered = videos.filter(video => video.id === selectedId || video.file_name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <CollapsibleSection title="Sound for your videos" accent="violet" ariaLabel="Sound for your videos"
      description="Attach narration, music, or effects to a saved video and hear it with live sound bars.">
      <p className="text-sm text-muted-foreground">
        Add a sound clip to a saved video — your own uploaded audio, a generated narration, or a clip
        an administrator shared with all members. The clip plays with the video everywhere
        it is watched on IFund. The clip is not baked into the video file, so a downloaded copy will not include it.
      </p>
      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">Loading your saved videos…</p>
      ) : videos.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No saved videos yet. Create or upload one in the Video tab. It will appear here.
        </p>
      ) : (
        <>
          <label className="block text-sm font-medium">Find a video
            <input type="search" inputMode="search" autoComplete="off" value={search} onChange={e => setSearch(e.target.value)} className="mt-2 w-full rounded-xl border border-input bg-background px-4 py-2 text-sm" placeholder="Search saved videos" />
          </label>
          <label className="block text-sm font-medium">Choose a video
            <select value={selectedId} onChange={(e) => void chooseVideo(e.target.value)}
              className="mt-2 w-full rounded-xl border border-input bg-background px-4 py-3 text-sm">
              <option value="">Choose a video…</option>
              {filtered.map((video) => (
                <option key={video.id} value={video.id}>{video.file_name}</option>
              ))}
            </select>
          </label>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {loadingVideo && <p role="status" className="text-sm text-muted-foreground">Loading video preview…</p>}
          {selected && videoUrl && (
            <VideoWithSoundtrack videoSrc={videoUrl} videoMediaId={selected.id} label={`Preview ${selected.file_name}`} />
          )}
          {selected && (
            <SoundtrackPicker key={selected.id} videoMediaId={selected.id} videoTitle={selected.file_name} />
          )}
        </>
      )}
    </CollapsibleSection>
  );
}
