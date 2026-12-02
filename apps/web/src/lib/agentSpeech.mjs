// Browser-local speech adapters. No raw audio is uploaded or persisted by this module.
// Speech is optional; typed chat works without these browser capabilities.
// The browser's speech recognition or synthesis implementation may use remote services.
export const AGENT_VOICE_PROFILES = Object.freeze({
  nexus: {pitch:0.94,rate:0.94,voiceHint:"en-US"},
  story: {pitch:1.08,rate:0.93,voiceHint:"en-GB"},
  echo: {pitch:1.06,rate:1.02,voiceHint:"en-US"},
  pulse: {pitch:1.01,rate:1.06,voiceHint:"en-AU"},
  orbit: {pitch:0.90,rate:0.90,voiceHint:"en-US"},
  polaris: {pitch:0.95,rate:0.91,voiceHint:"en-GB"},
  forge: {pitch:1.00,rate:1.04,voiceHint:"en-US"},
  link: {pitch:0.92,rate:0.96,voiceHint:"en-CA"},
  discover: {pitch:1.07,rate:0.98,voiceHint:"en-IE"}
});
// Delay between cancelling the previous utterance and queueing the next one
// (see speakAgent). Long enough for Chrome/Edge to finish clearing the
// queue, short enough that talk-back still feels immediate.
const SPEAK_AFTER_CANCEL_MS = 120;
let pendingSpeak = null;

// Prefer the warm, clear female narration style used for the public iFund
// companion when the visitor's browser provides a named voice for it. Voice
// inventories are device-specific, so this remains a browser-local choice
// rather than uploading audio or claiming an exact voice clone.
const NARRATION_VOICE_HINT = /\b(?:aria|ava|allison|emma|hazel|jenny|karen|libby|moira|serena|samantha|sonia|susan|victoria|zira)\b/i;
const NATURAL_VOICE_HINT = /\b(?:natural|neural|online|enhanced|premium)\b/i;
export function selectNarrationVoice(voices=[]){
  const english=voices.filter(voice=>String(voice?.lang||"").toLowerCase().startsWith("en"));
  const candidates=english.length ? english : voices;
  if(!candidates.length) return null;
  return [...candidates].sort((a,b)=>{
    const score=voice=>
      (NARRATION_VOICE_HINT.test(String(voice?.name||"")) ? 16 : 0) +
      (NATURAL_VOICE_HINT.test(String(voice?.name||"")) ? 8 : 0) +
      (voice?.default ? 2 : 0) +
      (voice?.localService ? 1 : 0);
    return score(b)-score(a) || String(a.name).localeCompare(String(b.name));
  })[0];
}
export const speechRecognitionConstructor = (browser=typeof window === "undefined" ? null : window) =>
  browser?.SpeechRecognition || browser?.webkitSpeechRecognition || null;
export const canSpeak = (browser=typeof window === "undefined" ? null : window) =>
  Boolean(browser?.speechSynthesis && browser?.SpeechSynthesisUtterance);
export function makeRecognition({onText,onError,onEnd,browser=typeof window==="undefined"?null:window}){
  const Constructor=speechRecognitionConstructor(browser);
  if(!Constructor) return null;
  const recognition=new Constructor();
  recognition.lang="en-US";
  recognition.continuous=false;
  recognition.interimResults=true;
  recognition.maxAlternatives=1;
  recognition.onresult=event=>{
    let final="",interim="";
    for(let i=event.resultIndex;i<event.results.length;i++){
      const phrase=event.results[i]?.[0]?.transcript || "";
      if(event.results[i].isFinal) final+=phrase; else interim+=phrase;
    }
    onText?.({final:final.trim(),interim:interim.trim()});
  };
  recognition.onerror=event=>onError?.(["not-allowed","service-not-allowed"].includes(event.error)?"Allow microphone access in your browser’s site permissions, then click the microphone again. You can still type.":"Speech recognition is unavailable. Please type instead.");
  recognition.onend=()=>onEnd?.();
  return recognition;
}
export function speakAgent(text,agent,{browser=typeof window==="undefined"?null:window,onEnd}={}){
  if(!canSpeak(browser) || typeof text!=="string" || !text.trim()) return false;
  const profile=AGENT_VOICE_PROFILES[agent] || AGENT_VOICE_PROFILES.nexus;
  const synth=browser.speechSynthesis;
  // A speak queued in the same task as cancel() is dropped by Chrome/Edge:
  // the cancel clears the queue after the new utterance lands, so talk-back
  // stayed silent even though the Voice toggle was on and speakAgent
  // returned true. Queue the speak on a short delay so the cancel has taken
  // effect first, and let stopSpeaking() cancel the pending speak too.
  if (pendingSpeak) { clearTimeout(pendingSpeak); pendingSpeak = null; }
  synth.cancel();
  const utterance=new browser.SpeechSynthesisUtterance(text.slice(0,6000));
  utterance.lang=profile.voiceHint;
  utterance.rate=profile.rate;
  utterance.pitch=profile.pitch;
  const voices=synth.getVoices?.() || [];
  // Use one recognizably consistent narration voice across the public site
  // wherever the browser offers it. Agent cadence remains distinct below.
  utterance.voice=selectNarrationVoice(voices);
  if(utterance.voice) utterance.lang=utterance.voice.lang;
  utterance.onend=()=>onEnd?.();
  utterance.onerror=()=>onEnd?.();
  pendingSpeak=setTimeout(()=>{
    pendingSpeak=null;
    try {
      // A previous utterance can leave the synth paused; resume so the
      // queued utterance actually plays instead of sitting in the queue.
      synth.resume?.();
      synth.speak(utterance);
    } catch { onEnd?.(); }
  },SPEAK_AFTER_CANCEL_MS);
  return true;
}
export function stopSpeaking(browser=typeof window==="undefined"?null:window){
  if (pendingSpeak) { clearTimeout(pendingSpeak); pendingSpeak = null; }
  browser?.speechSynthesis?.cancel();
}
