import { useEffect, useState } from 'react';

export default function PromptDock({ questions, values, onChange, disabled=false, compact=false, onGenerate, generateLabel }) {
  const [index,setIndex]=useState(0),[open,setOpen]=useState(true);
  useEffect(()=>setIndex(0),[questions.map(q=>q.id).join('|')]);
  if (!questions.length) return null;
  const active=Math.min(index,questions.length-1),question=questions[active];
  return <section className="ifund-project-prompt" aria-label="Project prompt">
    <div className="flex items-center justify-between gap-2"><button type="button" className="min-h-9 font-semibold" aria-expanded={open} aria-controls="studio-prompt-field" onClick={()=>setOpen(x=>!x)}>{open?'Collapse prompt':'Open prompt'}</button><span className="text-xs text-muted-foreground">{active+1} / {questions.length}</span></div>
    {open && <div id="studio-prompt-field" className="space-y-1">
      <label className="block text-sm font-semibold" htmlFor="studio-prompt-answer">{question.label}</label>
      <textarea rows={compact?1:2} id="studio-prompt-answer" className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" maxLength={question.max||900} value={values[question.id]||''} disabled={disabled} onChange={e=>onChange(question.id,e.target.value)} />
      <div className="flex justify-between gap-2"><button type="button" className="min-h-10 px-2 text-sm" disabled={active===0} onClick={()=>setIndex(active-1)}>Back</button>{active+1<questions.length?<button type="button" className="min-h-10 rounded-lg border border-input px-3 text-sm font-semibold" onClick={()=>setIndex(active+1)}>Next question</button>:<button type="button" className="min-h-10 rounded-lg border border-input px-3 text-sm font-semibold" onClick={()=>setOpen(false)}>Done</button>}{onGenerate&&<button type="button" className="min-h-10 rounded-lg bg-primary px-3 text-sm text-primary-foreground" onClick={onGenerate}>{generateLabel||'Generate'}</button>}</div>
    </div>}
  </section>;
}
