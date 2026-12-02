// A video that plays with its attached sound clip. The video file itself
// stays silent — the clip is a separate audio file played in sync with it
// (play/pause/seek/ended are mirrored, drift is corrected while playing).
// Music and effects repeat under a longer video; a voice clip plays once.
// When there is no soundtrack, or the clip cannot be loaded, the video
// simply plays without sound and says so — nothing is faked as embedded.
import { useEffect, useRef, useState } from "react";
import { getVideoSoundtrack, clipAudioBlobUrl, clipLoops, clampGain } from "@/api/audioClips";

export default function VideoWithSoundtrack({ videoSrc, videoMediaId, className = "", label = "Video" }) {
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const audioUrlRef = useRef("");
  const [soundtrack, setSoundtrack] = useState(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [audioError, setAudioError] = useState("");

  useEffect(() => {
    let alive = true;
    setSoundtrack(null);
    setAudioUrl("");
    setAudioError("");
    if (audioUrlRef.current) { URL.revokeObjectURL(audioUrlRef.current); audioUrlRef.current = ""; }
    if (!videoMediaId) return () => { alive = false; };
    (async () => {
      try {
        const found = await getVideoSoundtrack(videoMediaId);
        if (!alive) return;
        if (!found?.clip_id) { setSoundtrack(null); return; }
        setSoundtrack(found);
        const url = await clipAudioBlobUrl(found.clip_id);
        if (!alive) { URL.revokeObjectURL(url); return; }
        audioUrlRef.current = url;
        setAudioUrl(url);
      } catch {
        if (alive) setAudioError("The sound clip could not be loaded — the video plays without sound.");
      }
    })();
    return () => {
      alive = false;
      if (audioUrlRef.current) { URL.revokeObjectURL(audioUrlRef.current); audioUrlRef.current = ""; }
    };
  }, [videoMediaId]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = clampGain(soundtrack?.gain, 0.8);
    audio.loop = clipLoops(soundtrack?.clip?.layer);
  }, [audioUrl, soundtrack]);

  function syncAudioToVideo() {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (!video || !audio || !audioUrl) return;
    if (Math.abs(audio.currentTime - video.currentTime) > 0.3) audio.currentTime = video.currentTime;
  }

  function onPlay() {
    const audio = audioRef.current;
    if (audio && audioUrl) { syncAudioToVideo(); audio.play().catch(() => {}); }
  }
  function onPause() {
    const audio = audioRef.current;
    if (audio) audio.pause();
  }
  function onEnded() {
    const audio = audioRef.current;
    if (audio) { audio.pause(); audio.currentTime = 0; }
  }

  return (
    <div className={className}>
      <video
        ref={videoRef}
        src={videoSrc}
        controls
        playsInline
        preload="metadata"
        aria-label={label}
        className="w-full rounded-xl bg-black"
        onPlay={onPlay}
        onPause={onPause}
        onSeeking={syncAudioToVideo}
        onTimeUpdate={syncAudioToVideo}
        onEnded={onEnded}
      />
      {audioUrl && <audio ref={audioRef} src={audioUrl} preload="auto" className="hidden" />}
      {soundtrack?.clip_id ? (
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          Playing with sound: {soundtrack.clip?.title || "sound clip"}
          {soundtrack.clip?.layer ? ` (${soundtrack.clip.layer})` : ""}.
          The clip plays with the video here; the video file itself has no sound baked in.
        </p>
      ) : audioError ? (
        <p className="mt-2 text-xs text-amber-600" role="status">{audioError}</p>
      ) : null}
    </div>
  );
}
