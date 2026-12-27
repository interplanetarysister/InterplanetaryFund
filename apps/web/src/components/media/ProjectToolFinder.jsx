import { useEffect, useRef, useState } from "react";
import SearchableSelect from "@/components/ui/SearchableSelect";

// A collapsed tool is still reachable: hidden mode panels are excluded,
// while CollapsibleSection's mounted hidden bodies are deliberately indexed.
function hiddenMode(element,root){
 for(let node=element;node&&node!==root;node=node.parentElement){
   if(node.getAttribute("aria-hidden")==="true")return true;
   if(node.hidden&&!node.classList.contains("ifund-collapsible-panel"))return true;
 }
 return false;
}
export default function ProjectToolFinder({viewportRef,mode,editing}) {
 const [options,setOptions]=useState([]);const nodes=useRef(new Map()), ids=useRef(new WeakMap()), counter=useRef(0);
 useEffect(()=>{
   const root=viewportRef.current;if(!root)return;
   let timer;
   function indexControls(){
     const entries=[], elements=new Map();
     for(const element of root.querySelectorAll("button, summary, input:not([type=hidden]), select, textarea, a[href]")){
       if(hiddenMode(element,root)||element.disabled)continue;
       const label=element.getAttribute("aria-label")||element.labels?.[0]?.textContent||element.closest("label")?.textContent||element.textContent||element.getAttribute("placeholder");
       if(!label?.trim())continue;
       const group=element.closest("fieldset")?.querySelector("legend")?.textContent||element.closest("details")?.querySelector("summary")?.textContent||element.closest(".ifund-collapsible")?.getAttribute("aria-label")||"";
       if(!ids.current.has(element))ids.current.set(element,String(++counter.current));
       const id=ids.current.get(element);
       elements.set(id,element);entries.push({value:id,label:label.trim().replace(/\s+/g," ").slice(0,140),hint:group.trim().slice(0,80)});
     }
     nodes.current=elements;setOptions(entries);
   }
   function schedule(){clearTimeout(timer);timer=setTimeout(indexControls,80)}
   indexControls();
   const observer=new MutationObserver(schedule);observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:["hidden","disabled","open","aria-label"]});
   return ()=>{observer.disconnect();clearTimeout(timer)};
 },[viewportRef,mode,editing]);
 function find(id){
   const element=nodes.current.get(id);if(!element?.isConnected)return;
   for(let parent=element.parentElement;parent&&parent!==viewportRef.current;parent=parent.parentElement){
     if(parent.tagName==="DETAILS")parent.open=true;
     if(parent.classList.contains("ifund-collapsible-panel")&&parent.hidden){
       const toggle=document.getElementById(parent.getAttribute("aria-labelledby"));
       if(toggle?.getAttribute("aria-expanded")==="false")toggle.click();
     }
   }
   requestAnimationFrame(()=>{element.scrollIntoView({block:"nearest",inline:"nearest"});element.focus({preventScroll:true})});
 }
 return <div className="ifund-project-finder"><SearchableSelect label="Find a tool" value="" options={options} onChange={find} placeholder="Type to find a control…"/></div>;
}
