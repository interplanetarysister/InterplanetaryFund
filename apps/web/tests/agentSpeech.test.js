import test from "node:test";
import assert from "node:assert/strict";
import { AGENT_VOICE_PROFILES, speechRecognitionConstructor, makeRecognition, speakAgent, stopSpeaking, canSpeak, selectNarrationVoice } from "../src/lib/agentSpeech.mjs";

test("nine named agents have distinct speech styles",()=>{
  assert.equal(Object.keys(AGENT_VOICE_PROFILES).length,9);
  const signatures=Object.values(AGENT_VOICE_PROFILES).map(({pitch,rate,voiceHint})=>[pitch,rate,voiceHint].join(":"));
  assert.equal(new Set(signatures).size,9);
});

test("speech uses a consistent warm narration voice when the browser offers one",()=>{
  const voices=[
    {name:"Microsoft David Online (Natural) - English (United States)",lang:"en-US",localService:false},
    {name:"Microsoft Jenny Online (Natural) - English (United States)",lang:"en-US",localService:false},
    {name:"Google UK English Male",lang:"en-GB",localService:true}
  ];
  assert.equal(selectNarrationVoice(voices),voices[1]);
  assert.equal(selectNarrationVoice([{name:"Deutsch",lang:"de-DE"}]).name,"Deutsch");
});
test("unsupported browsers fail closed without recording or speech",()=>{
  assert.equal(speechRecognitionConstructor({}),null);
  assert.equal(makeRecognition({browser:{}}),null);
  assert.equal(canSpeak({}),false);
  assert.equal(speakAgent("hello","nexus",{browser:{}}),false);
  stopSpeaking({});
});
test("speech transcription remains a draft and requires explicit user send",()=>{
  let recognized=null;
  class Recognition {
    start(){this.started=true;}
    abort(){this.aborted=true;}
  }
  const browser={SpeechRecognition:Recognition};
  const input=makeRecognition({browser,onText:value=>{recognized=value}});
  assert.equal(input.interimResults,true);
  assert.equal(input.continuous,false);
  input.start();
  input.onresult({resultIndex:0,results:[Object.assign([{transcript:"Please review my campaign"}],{isFinal:true})]});
  assert.deepEqual(recognized,{final:"Please review my campaign",interim:""});
  input.abort();
  assert.equal(input.aborted,true);
});
test("speech synthesis cancels previous audio and obeys agent profiles",async()=>{
  const calls=[];
  class SpeechSynthesisUtterance { constructor(text){this.text=text;} }
  const browser={SpeechSynthesisUtterance,speechSynthesis:{
    cancel(){calls.push("cancel");},
    speak(utterance){calls.push(utterance);},
    getVoices(){return [{name:"Test",lang:"en-GB",localService:true}]}
  }};
  assert.equal(speakAgent("Hello there","story",{browser}),true);
  await new Promise(resolve=>setTimeout(resolve,200));
  assert.equal(calls[0],"cancel");
  assert.equal(calls[1].text,"Hello there");
  assert.equal(calls[1].rate,AGENT_VOICE_PROFILES.story.rate);
  assert.equal(calls[1].pitch,AGENT_VOICE_PROFILES.story.pitch);
  stopSpeaking(browser);
  assert.equal(calls.at(-1),"cancel");
});

test("speak is deferred past cancel so Chrome/Edge do not drop the utterance",async()=>{
  const calls=[];
  class SpeechSynthesisUtterance { constructor(text){this.text=text;} }
  const browser={SpeechSynthesisUtterance,speechSynthesis:{
    cancel(){calls.push("cancel");},
    speak(utterance){calls.push(utterance);},
    getVoices(){return []}
  }};
  assert.equal(speakAgent("Hello there","nexus",{browser}),true);
  // Regression: the old code called speak() in the same task as cancel(),
  // which Chrome/Edge silently discard — talk-back stayed silent while the
  // Voice toggle showed on. Nothing may be spoken synchronously.
  assert.deepEqual(calls,["cancel"]);
  await new Promise(resolve=>setTimeout(resolve,200));
  assert.equal(calls.length,2);
  assert.equal(calls[1].text,"Hello there");
});

test("stopping before the deferred speak cancels it instead of speaking late",async()=>{
  const calls=[];
  class SpeechSynthesisUtterance { constructor(text){this.text=text;} }
  const browser={SpeechSynthesisUtterance,speechSynthesis:{
    cancel(){calls.push("cancel");},
    speak(utterance){calls.push(utterance);},
    getVoices(){return []}
  }};
  assert.equal(speakAgent("Hello there","nexus",{browser}),true);
  stopSpeaking(browser);
  await new Promise(resolve=>setTimeout(resolve,200));
  assert.deepEqual(calls,["cancel","cancel"]);
});

test("agents select one consistent narration voice when several are available",async()=>{
  class SpeechSynthesisUtterance {constructor(text){this.text=text;}}
  const chosen=[];
  const voices=Array.from({length:9},(_,index)=>({name:"Voice "+index,lang:"en-US",localService:true}));
  const browser={SpeechSynthesisUtterance,speechSynthesis:{
    cancel(){},getVoices(){return voices;},speak(utterance){chosen.push(utterance.voice?.name)}
  }};
  for(const agent of Object.keys(AGENT_VOICE_PROFILES)) {
    assert.equal(speakAgent("Hello",agent,{browser}),true);
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  assert.equal(new Set(chosen).size,1);
  assert.equal(chosen[0],"Voice 0");
});
