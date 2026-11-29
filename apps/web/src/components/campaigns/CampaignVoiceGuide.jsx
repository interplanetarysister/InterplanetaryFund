import {useEffect,useRef,useState} from "react";
import {makeRecognition,speakAgent,stopSpeaking} from "@/lib/agentSpeech.mjs";
import {supportNeed} from "@/lib/supportNeeds.mjs";
// The question order is not a fixed script: before generating, the guide
// asks only for the field parameters still missing for the target field,
// in the order the shared missing-fields logic defines — and never asks
// for a parameter it already has. See lib/storyFieldAdjust.mjs.
import {nextMissingFieldQuestion} from "@/lib/storyFieldAdjust.mjs";
import {Mic,Volume2} from "lucide-react";

const QUESTIONS={
 mode:"Welcome. I am NEXUS, your iFund Chief of Staff. Would you like a quick campaign setup, or to go through each detail together?",
 details:"Tell me what you would like to make possible.",
 beneficiary:"Who or what will benefit from this goal? You can say skip.",
 need:"What funding, supplies, connections, or help would make the biggest difference? You can say skip.",
 goal:"What dollar amount would you like to raise if you choose to publish a donation campaign? Say a number, or skip if you are still exploring.",
 story:"What happened or inspired this goal? Tell me in your own words. You can say skip.",
 tone:"How would you like the story and artwork to feel: hopeful, practical, warm, bold, or something else? You can say skip.",
 audience:"Who should hear about this campaign first — who is it for? You can say skip.",
 deadline:"Is there a date this needs to happen by? Say a month and day, like December 15, or say skip.",
 location:"Where is this happening — a city or place supporters would recognize? You can say skip.",
 image:"Finally, would you rather upload your own photograph, or generate an original iFund illustration?"
};
// Voice steps are question ids; "goal" is the voice name for the
// goalAmount parameter the missing-fields logic uses.
const paramForStep=(stepId)=>stepId==="goal"?"goalAmount":stepId;
const stepForParam=(param)=>param==="goalAmount"?"goal":param;
export default function CampaignVoiceGuide({supportType,values={},targetField="story",onDetails,onBeneficiary,onNeed,onGoal,onStory,onTone,onAudience,onDeadline,onLocation,disabled=false}){
 const [step,setStep]=useState("mode");
 const [mode,setMode]=useState("");
 const [status,setStatus]=useState("");
 const [listening,setListening]=useState(false);
 const recognition=useRef(null);
 const token=useRef(0);
 // Parameters the organizer skipped this session: never asked again.
 const skipped=useRef(new Set());
 // Current field values from the parent (updated as answers land).
 const valuesRef=useRef(values);
 valuesRef.current=values;
 useEffect(()=>()=>{token.current++;recognition.current?.abort();stopSpeaking();},[]);
 // The next question is the first parameter still missing for the target
 // field — never a parameter already filled or already skipped. When
 // nothing is missing, the guide moves to the cover-image question.
 function nextQuestionStep(currentMode,valuesOverride,skippedOverride){
  const skippedParams=new Set(skippedOverride??skipped.current);
  // Non-cash support never asks for a dollar goal (as before: the goal
  // question only followed when the support type is cash).
  const cashSupport=supportNeed(supportType).cash===true;
  if(!cashSupport)skippedParams.add("goalAmount");
  const next=nextMissingFieldQuestion(valuesOverride??valuesRef.current,targetField,{
   detailed:currentMode==="detailed",
   skipped:skippedParams,
  });
  return next?stepForParam(next.key):"image";
 }
 function chooseMode(nextMode){
  setMode(nextMode);
  const next=nextQuestionStep(nextMode);
  setStep(next);
  say(QUESTIONS[next]);
 }
 function say(text){const utterance=text||QUESTIONS[step];setStatus(utterance);speakAgent(utterance,"nexus");}
 function answer(value){
  const text=value.trim();if(!text)return;
  if(step==="mode"){
   if(/\b(quick|short|fast|simple)\b/i.test(text)){chooseMode("quick");return;}
   if(/\b(detailed|step.by.step|in.depth|thorough|guided)\b/i.test(text)){chooseMode("detailed");return;}
   say("Please say quick, or detailed, or select one of the buttons.");return;
  }
  const skip=/^(skip|pass|not now|i don.t know|unsure)$/i.test(text);
  const updatedValues={...valuesRef.current};
  if(skip){
   skipped.current=new Set([...skipped.current,paramForStep(step)]);
  } else if(step==="details"){onDetails(text.slice(0,1500));updatedValues.details=text;}
  else if(step==="beneficiary"){onBeneficiary(text.slice(0,100));updatedValues.beneficiary=text;}
  else if(step==="need"){onNeed(text.slice(0,100));updatedValues.need=text;}
  else if(step==="story"){onStory(text.slice(0,15000));updatedValues.story=text;}
  else if(step==="tone"){onTone(text.slice(0,200));updatedValues.tone=text;}
  else if(step==="audience"){onAudience?.(text.slice(0,200));updatedValues.audience=text;}
  else if(step==="location"){onLocation?.(text.slice(0,160));updatedValues.location=text;}
  else if(step==="deadline"){
   const parsed=Date.parse(text);
   if(Number.isNaN(parsed)){say("I could not turn that into a date. Try a month and day, like December 15, or say skip.");return;}
   const date=new Date(parsed);
   const iso=date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-"+String(date.getDate()).padStart(2,"0");
   onDeadline?.(iso);updatedValues.deadline=iso;
  }
  else if(step==="goal"){
   const amount=text.replace(/,/g,"").match(/\b\d+(?:\.\d{1,2})?\b/);
   if(!amount||!(Number(amount[0])>0)){say("Please say a dollar amount in numbers, such as one hundred written as 100, or say skip.");return;}
   onGoal(amount[0]);updatedValues.goalAmount=amount[0];
  }
  if(step==="image"){
   const imageAction=/\b(upload|my photo|my picture|camera)\b/i.test(text)?"upload":
     /\b(generate|create|illustration|art|ai image)\b/i.test(text)?"generate":"review";
   setStep("done");
   const nextMessage=imageAction==="upload"?"Choose Upload your cover below to select a photograph you own.":
     imageAction==="generate"?"Open the original iFund illustration option under the cover image to choose an art style and generate it.":
     "Choose a cover option when you are ready. Your answers remain editable.";
   say(nextMessage+" Nothing is published until you review and confirm it.");
   document.getElementById("campaign-cover")?.scrollIntoView({behavior:"smooth",block:"center"});
   return;
  }
  const next=nextQuestionStep(mode,updatedValues,skipped.current);setStep(next);
  say(QUESTIONS[next]||"Your details have been entered. Review your information and save a private draft, then choose when to publish.");
 }
 function startListen(){
  if(disabled||listening)return;
  stopSpeaking();
  const current=++token.current;
  let recognized=false;
  const item=makeRecognition({
    onText:({final})=>{
      if(current!==token.current||!final||recognized)return;
      recognized=true;answer(final);
    },
    onError:message=>{if(current===token.current){setStatus(message);setListening(false);}},
    onEnd:()=>{if(current===token.current){recognition.current=null;setListening(false);}}
  });
  if(!item){setStatus("Your browser does not support speech recognition. You can still use the existing form.");return;}
  recognition.current=item;
  try{item.start();setListening(true);setStatus("Listening for your answer…");}
  catch{setStatus("Microphone access is unavailable. You can type in the form instead.");}
 }
 if(step==="done")return <div role="status" className="space-y-2 text-sm text-muted-foreground">
   <p>Your answers have been placed in the campaign editor. Review your draft and choose an illustration or photo when you are ready.</p>
   <button type="button" onClick={()=>{skipped.current=new Set();setStep("mode");setMode("");}} className="min-h-11 rounded-lg border border-border px-3">Start voice guide again</button>
 </div>;
 return <details className="rounded-xl border border-cyan-400/35 p-3" aria-label="NEXUS spoken campaign walkthrough">
   <summary className="cursor-pointer text-sm font-semibold">Have NEXUS guide me by voice (optional)</summary>
   <p className="mt-3 text-xs text-muted-foreground">Answer each question aloud. You stay in control; spoken answers only fill draft fields. No microphone is kept constantly active, and voice answers do not authorize publication.</p>
   <p className="mt-3 font-medium">{QUESTIONS[step]}</p>
   {step==="mode"&&<div className="mt-2 flex flex-wrap gap-2">
     <button type="button" disabled={disabled} onClick={()=>chooseMode("quick")} className="min-h-11 rounded-lg border border-border px-3">Quick setup</button>
     <button type="button" disabled={disabled} onClick={()=>chooseMode("detailed")} className="min-h-11 rounded-lg border border-border px-3">Detailed guidance</button>
   </div>}
   <div className="mt-3 flex flex-wrap gap-2">
     <button type="button" disabled={disabled||listening} onClick={startListen} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-cyan-400/50 px-4 text-sm font-semibold disabled:opacity-50"><Mic size={17}/> {listening?"Listening…":"Answer by voice"}</button>
     <button type="button" disabled={disabled} onClick={()=>say()} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-sm font-semibold"><Volume2 size={17}/> Hear question</button>
     {step!=="mode"&&<button type="button" disabled={disabled} onClick={()=>answer("skip")} className="min-h-11 rounded-xl border border-border px-3 text-sm">Skip</button>}
   </div>
   {status&&<p role="status" className="mt-2 text-xs text-muted-foreground">{status}</p>}
 </details>;
}
