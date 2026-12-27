import SearchableSelect from '@/components/ui/SearchableSelect';
import { useState } from 'react';
export default function ProjectEntry({draft,campaigns=[],onNew,onUpload,onContinue,onCampaign,onLibrary}) {
 const [campaign,setCampaign]=useState('');
 return <section className="ifund-project-entry" aria-label="Choose a project">
  <h2 className="text-xl font-bold">What are you working on?</h2>
  <div className="grid gap-2 sm:grid-cols-2">
   <button type="button" className="ifund-project-entry-action" onClick={onNew}>New project <small>Start with an idea</small></button>
   <label className="ifund-project-entry-action cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2">Upload <small>Open a photo, video or audio file</small><input type="file" accept="image/*,video/*,audio/*" className="sr-only" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)onUpload(file);}}/></label>
   <button type="button" className="ifund-project-entry-action" onClick={onContinue} disabled={!draft}>Continue saved project <small>{draft?.name||'No on-device draft'}</small></button>
   <button type="button" className="ifund-project-entry-action" onClick={onLibrary}>Open saved media <small>Choose from your library</small></button>
  </div>
  <SearchableSelect label="Choose a campaign" value={campaign} options={[{value:'',label:'Choose campaign…'},...campaigns.map(c=>({value:c.id,label:c.title||'Untitled campaign'}))]} onChange={setCampaign}/>
  <button type="button" disabled={!campaign} className="ifund-project-entry-action" onClick={()=>onCampaign(campaign)}>Start for this campaign</button>
 </section>;
}
