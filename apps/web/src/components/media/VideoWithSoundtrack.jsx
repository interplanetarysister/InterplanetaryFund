// A video that plays with its attached sound clip. The video file itself
// stays silent — the clip is a separate audio file played in sync with it
// (play/pause/seek/ended are mirrored, drift is corrected while playing).
// Music and effects repeat under a longer video; a voice clip plays once.
// When there is no soundtrack, or the clip cannot be loaded, the video
// simply plays without sound and says so — nothing is faked as embedded.
import { useEffect, useRef, useState } from "react";
import { getVideoSoundtrack, clipAudioBlobUrl, clipLoops, clampGain, audioSessionToken } from "@/api/audioClips";
import { useAuthSession } from "@/hooks/useAuthSession";
import AudioVisualizer from "./AudioVisualizer";

export default function VideoWithSoundtrack({ videoSrc, videoMediaId, className = "", label = "Video", externalVideoRef, videoClassName, videoStyle, onLoadedMetadata, compact = false }) {
  const { user } = useAuthSession();
  const internalVideoRef = useRef(null);
  const videoRef = externalVideoRef || internalVideoRef;
  const audioRef = useRef(null);
  const audioUrlRef = useRef("");
  const [soundtrack, setSoundtrack] = useState(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [audioError, setAudioError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    function changed(event) {
      if (event.detail?.videoMediaId === videoMediaId) setRevision(value => value + 1);
    }
    window.addEventListener("ifund-soundtrack-changed", changed);
    return () => window.removeEventListener("ifund-soundtrack-changed", changed);
  }, [videoMediaId]);

  useEffect(() => {
    let alive = true;
    audioRef.current?.pause();
    setSoundtrack(null);
    setAudioUrl("");
    setAudioError("");
    if (audioUrlRef.current) { URL.revokeObjectURL(audioUrlRef.current); audioUrlRef.current = ""; }
    if (!videoMediaId) return () => { alive = false; };
    (async () => {
      try {
        const token = await audioSessionToken().catch(() => null);
        const found = await getVideoSoundtrack(videoMediaId, { token });
        if (!alive) return;
        if (!found?.clip_id) { setSoundtrack(null); return; }
        setSoundtrack(found);
        const url = await clipAudioBlobUrl(found.clip_id, { token });
        if (!alive) { URL.revokeObjectURL(url); return; }
        audioUrlRef.current = url;
        setAudioUrl(url);
      } catch {
        if (alive) setAudioError("The attached sound clip could not be loaded, so only sound already in the video file (if any) will play.");
      }
    })();
    return () => {
      alive = false;
      audioRef.current?.pause();
      if (audioUrlRef.current) { URL.revokeObjectURL(audioUrlRef.current); audioUrlRef.current = ""; }
    };
  }, [videoMediaId, user?.id, revision]);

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
    const duration = audio.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const target = clipLoops(soundtrack?.clip?.layer) ? video.currentTime % duration : Math.min(video.currentTime, duration);
    if (Math.abs(audio.currentTime - target) > 0.3) audio.currentTime = target;
  }

  function onAudioCanPlay(){
    if(videoRef.current && !videoRef.current.paused){syncAudioToVideo();audioRef.current?.play().catch(()=>{});}
  }
  function onPlay() {
    setPlaying(true);
    const audio = audioRef.current;
    if (audio && audioUrl) { syncAudioToVideo(); audio.play().catch(() => {}); }
  }
  function onPause() {
    setPlaying(false);
    const audio = audioRef.current;
    if (audio) audio.pause();
  }
  function onEnded() {
    setPlaying(false);
    const audio = audioRef.current;
    if (audio) { audio.pause(); audio.currentTime = 0; }
  }

  return (
    <div className={compact ? "relative h-full w-full" : className}>
      <div className={compact ? "h-full w-full" : soundtrack?.clip_id ? "ifund-video-sound-frame" : ""}>
      <video
        ref={videoRef}
        src={videoSrc}
        controls
        playsInline
        preload="metadata"
        aria-label={label}
        className={videoClassName || "w-full rounded-xl bg-black"}
        style={videoStyle}
        onLoadedMetadata={onLoadedMetadata}
        onPlay={onPlay}
        onPause={onPause}
        onSeeking={syncAudioToVideo}
        onTimeUpdate={syncAudioToVideo}
        onEnded={onEnded}
      />
      </div>
      {audioUrl && <audio ref={audioRef} src={audioUrl} preload="auto" onCanPlay={onAudioCanPlay} className="hidden" />}
      {compact ? (soundtrack?.clip_id || audioError ? <span role="status" className="pointer-events-none absolute left-1 top-1 max-w-[90%] rounded bg-black/80 px-2 py-1 text-xs text-white">{audioError ? "Attached sound unavailable" : audioUrl ? "Sound attached" : "Loading sound…"}</span> : null) : soundtrack?.clip_id && audioUrl ? (
        <>
          <p className="mt-3">
            <span className="ifund-sound-pill">
              Sound attached: {soundtrack.clip?.title || "sound clip"}
              {soundtrack.clip?.layer ? ` (${soundtrack.clip.layer})` : ""}
            </span>
          </p>
          <AudioVisualizer audioRef={audioRef} playing={playing} label={soundtrack.clip?.title || "Sound clip"} />
          <p className="mt-2 text-xs text-muted-foreground">
            The attached clip plays in sync with the video here.
            It is not baked into the video file, so a downloaded copy will not include this clip.
          </p>
        </>
      ) : audioError ? (
        <p className="mt-2 text-xs text-amber-600" role="status">{audioError}</p>
      ) : soundtrack?.clip_id ? (
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          Loading the attached sound clip…
        </p>
      ) : null}
    </div>
  );
}
