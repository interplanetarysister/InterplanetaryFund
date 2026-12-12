// Colorful live audio visualizer attached to a playing sound clip — the
// prototype's audio-visual bars, driven by the real clip through a Web
// Audio analyser (never a fake animation presented as measurement). The
// analyser is inserted between the media element and the speakers, so the
// sound the member hears is the sound being drawn. If Web Audio is
// unavailable the bars rest flat and the status text says so plainly.
// Decorative canvas: aria-hidden, with the state carried in text beside it.
import { useEffect, useRef, useState } from "react";

const BAR_COUNT = 48;
// Cosmic spectrum: cyan → violet → fuchsia → amber across the bars.
function barColor(index, level) {
  const hue = 190 + (index / BAR_COUNT) * 190; // 190 (cyan) → 380≡20 (amber)
  return `hsl(${hue % 360} 90% ${45 + level * 25}%)`;
}

export default function AudioVisualizer({ audioRef, playing, label = "Sound clip" }) {
  const canvasRef = useRef(null);
  const graphRef = useRef({ ctx: null, analyser: null, source: null, raf: 0 });
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const draw = (levels) => {
      const context = canvas.getContext("2d");
      if (!context) return;
      const { width, height } = canvas;
      context.clearRect(0, 0, width, height);
      const gap = 2;
      const barWidth = (width - gap * (BAR_COUNT - 1)) / BAR_COUNT;
      for (let i = 0; i < BAR_COUNT; i += 1) {
        const level = Math.min(1, Math.max(0.04, levels[i] || 0));
        const barHeight = level * height;
        context.fillStyle = barColor(i, level);
        context.beginPath();
        context.roundRect(i * (barWidth + gap), height - barHeight, barWidth, barHeight, 2);
        context.fill();
      }
    };
    draw(new Array(BAR_COUNT).fill(0.04));
    if (!playing) return undefined;

    const audio = audioRef?.current;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!audio || !AudioContextClass) {
      setSupported(false);
      return undefined;
    }
    const graph = graphRef.current;
    try {
      if (!graph.ctx) {
        graph.ctx = new AudioContextClass();
        graph.analyser = graph.ctx.createAnalyser();
        graph.analyser.fftSize = 256;
        graph.analyser.smoothingTimeConstant = 0.75;
        graph.source = graph.ctx.createMediaElementSource(audio);
        graph.source.connect(graph.analyser);
        graph.analyser.connect(graph.ctx.destination);
      }
      void graph.ctx.resume().catch(() => {});
    } catch {
      // A media element can only be tapped once; if another visualizer
      // already owns it, rest flat instead of breaking playback.
      setSupported(false);
      return undefined;
    }
    const bins = new Uint8Array(graph.analyser.frequencyBinCount);
    const tick = () => {
      graph.analyser.getByteFrequencyData(bins);
      const levels = [];
      for (let i = 0; i < BAR_COUNT; i += 1) {
        // Log-spaced bins so bass does not swamp the whole picture.
        const bin = Math.floor(Math.pow(i / BAR_COUNT, 1.6) * bins.length * 0.85);
        levels.push((bins[bin] || 0) / 255);
      }
      draw(levels);
      graph.raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(graph.raf);
  }, [audioRef, playing]);

  return (
    <div className="ifund-audio-visualizer">
      <canvas
        ref={canvasRef}
        width={640}
        height={72}
        className="h-[72px] w-full"
        aria-hidden="true"
      />
      <p className="mt-1 text-xs text-muted-foreground" role="status">
        {supported
          ? playing
            ? `${label} is playing — bars show its real sound, measured live.`
            : `${label} attached. Press play on the video and the bars will show its sound.`
          : `${label} attached. This browser cannot draw the live sound bars, but the clip still plays with the video.`}
      </p>
    </div>
  );
}
