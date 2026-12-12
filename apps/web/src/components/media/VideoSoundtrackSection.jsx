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

export default function VideoSoundtrackSection() {
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [loadingVideo, setLoadingVideo] = useState(false);
  const videoUrlRef = useRef("");
  const mounted = useRef(true);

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
    setSelectedId(id);
    setVideoUrl("");
    if (videoUrlRef.current) { URL.revokeObjectURL(videoUrlRef.current); videoUrlRef.current = ""; }
    if (!id) return;
    const row = videos.find((entry) => entry.id === id);
    if (!row) return;
    setLoadingVideo(true);
    setError("");
    try {
      const blob = await downloadMyMedia(authClient(), row);
      if (!mounted.current) return;
      const url = URL.createObjectURL(blob);
      videoUrlRef.current = url;
      setVideoUrl(url);
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "That video could not be loaded for preview.");
    } finally {
      if (mounted.current) setLoadingVideo(false);
    }
  }

  const selected = videos.find((entry) => entry.id === selectedId) || null;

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
          No saved videos yet. Generate one in the Generator tab or upload one in the Editor tab. It will appear here.
        </p>
      ) : (
        <>
          <label className="block text-sm font-medium">Choose a video
            <select value={selectedId} onChange={(e) => void chooseVideo(e.target.value)}
              className="mt-2 w-full rounded-xl border border-input bg-background px-4 py-3 text-sm">
              <option value="">Choose a video…</option>
              {videos.map((video) => (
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
            <SoundtrackPicker videoMediaId={selected.id} videoTitle={selected.file_name} />
          )}
        </>
      )}
    </CollapsibleSection>
  );
}