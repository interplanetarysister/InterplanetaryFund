import React from "react";
import CampaignCard from "@/components/campaigns/CampaignCard";
import { splitCampaignContent } from "@/lib/campaignEmbed";
import { splitLinkedText } from "@/lib/linkifyText.mjs";

function LinkedText({text}){
  // splitLinkedText keeps sentence punctuation out of the href, so a body
  // ending "…/discover." links to /discover, not the dead /discover. path.
  return <div className="whitespace-pre-wrap break-words text-sm leading-7 text-stone-700">{splitLinkedText(text).map((part,i)=>
    part.type==="link"?<a key={i} href={part.value} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline break-all">{part.value}</a>:<React.Fragment key={i}>{part.value}</React.Fragment>)}</div>;
}

export default function CampaignEmbeddedText({ body, campaigns = [] }) {
  const byId = new Map((campaigns||[]).map(c=>[c.id,c]));
  return <div className="space-y-4">
    {splitCampaignContent(body).map((block,index)=>block.type==="text"?
      <LinkedText key={index} text={block.value} />:
      <div key={index} className="max-w-sm">
        {byId.get(block.id) ? <CampaignCard campaign={byId.get(block.id)}/> :
          <p role="status" className="text-slate-600 text-sm">Embedded campaign unavailable.</p>}
      </div>)}
  </div>;
}
