import React from "react";
import { COSMIC_EVENTS, COSMIC_EVENT_NONE } from "@/lib/cosmicEvents";
import { photoForEvent } from "@/lib/cosmicPhotos.mjs";
import CosmicPhotoCredit from "./CosmicPhotoCredit";

// Compatibility seam for individual pages; the route shell paints the photo
// once, and pages without LegalFooter can place a readable credit here.
export default function CosmicEventBackground({ event, showCredit = false }) {
  if (!event || event === COSMIC_EVENT_NONE || !COSMIC_EVENTS.includes(event)) return null;
  return <>
    <div aria-hidden="true" data-cosmic-event={event} className="cosmic-event" />
    {showCredit && <CosmicPhotoCredit photoKey={photoForEvent(event)} className="ifund-standalone-credit" />}
  </>;
}
