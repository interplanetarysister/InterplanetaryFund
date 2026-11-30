import React from "react";
import { COSMIC_EVENTS, COSMIC_EVENT_NONE } from "@/lib/cosmicEvents";

// One fixed, non-interactive layer that paints the page's cosmic event
// behind the content. Pure CSS: no images, no canvas, no network, and the
// animations move transform/opacity only. The layer is aria-hidden and
// pointer-events-none, so it can never intercept a tap or be read aloud.
// `prefers-reduced-motion` freezes every animation to a static frame
// (see styles-cosmic-events.css).
//
// Mounted once per page: as the first child of Layout's <main> for app
// routes, and as the first child of each public page's root. It paints
// above the page's own background and below everything that follows it
// in DOM order.

const LAYERS = {
  supernova: ["ce-stars", "ce-burst-core", "ce-burst-ring", "ce-burst-rays"],
  comet: ["ce-stars", "ce-comet-head", "ce-comet-tail"],
  eclipse: ["ce-stars", "ce-eclipse-corona", "ce-eclipse-disc"],
  "lunar-eclipse": ["ce-stars", "ce-lunar-glow", "ce-lunar-disc"],
  "solar-flare": ["ce-stars", "ce-flare-arc", "ce-flare-ember ce-ember-1", "ce-flare-ember ce-ember-2"],
  nebula: ["ce-stars", "ce-nebula ce-nebula-1", "ce-nebula ce-nebula-2", "ce-nebula ce-nebula-3"],
  galaxy: ["ce-stars", "ce-galaxy-core", "ce-galaxy-spiral"],
  "planetary-alignment": ["ce-stars", "ce-orbit ce-orbit-1", "ce-orbit ce-orbit-2", "ce-orbit ce-orbit-3"],
  pulsar: ["ce-stars", "ce-pulsar-core", "ce-pulsar-beam"],
  "meteor-shower": ["ce-stars", "ce-meteor ce-meteor-1", "ce-meteor ce-meteor-2", "ce-meteor ce-meteor-3"],
  aurora: ["ce-stars", "ce-aurora ce-aurora-1", "ce-aurora ce-aurora-2"],
  "black-hole": ["ce-stars", "ce-accretion", "ce-hole"],
  starfield: ["ce-stars"],
};

export default function CosmicEventBackground({ event }) {
  if (!event || event === COSMIC_EVENT_NONE || !COSMIC_EVENTS.includes(event)) return null;
  return (
    <div aria-hidden="true" data-cosmic-event={event} className="cosmic-event">
      {LAYERS[event].map((layer) => (
        <div key={layer} className={layer} />
      ))}
    </div>
  );
}
