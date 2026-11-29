// WAV export for the Media Studio mix: 16-bit PCM, plain functions so
// the byte layout is unit-testable without a browser. The browser renders
// the mix with OfflineAudioContext and hands the finished channels here;
// nothing is encoded as MP3, and no loudness claim is attached to the file.
export function encodeWavPCM16({ channels, sampleRate }) {
  const rate = Number(sampleRate);
  if (!Number.isFinite(rate) || rate <= 0)
    throw new Error("A sample rate is required to export audio.");
  if (!Array.isArray(channels) || channels.length === 0)
    throw new Error("No audio channels to export.");
  const length = channels[0]?.length ?? 0;
  for (const channel of channels) {
    if (!channel || channel.length !== length)
      throw new Error("Audio channels must all be the same length.");
  }
  const bytesPerSample = 2;
  const blockAlign = channels.length * bytesPerSample;
  const dataBytes = length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeString = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let i = 0; i < length; i += 1) {
    for (const channel of channels) {
      const sample = Math.max(-1, Math.min(1, channel[i] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
}
