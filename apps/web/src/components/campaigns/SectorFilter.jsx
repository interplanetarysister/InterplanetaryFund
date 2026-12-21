import React from "react";
import { NATURE_CREDITS, SECTORS } from "@/lib/sectorThemes.mjs";
import { HUBBLE_LICENSE, HUBBLE_SCENES } from "@/lib/hubbleArt.mjs";

// Star Chart sector filters: All / Care / Renewal / Innovation /
// Shelter / Creative. Each sector filters real campaigns by their
// stored category (see sectorThemes.mjs) — counts are the caller's
// real campaign counts, never invented.
export default function SectorFilter({ value, onChange, counts = null }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filter missions by Star Chart sector">
      {SECTORS.map((sector) => (
        <button
          key={sector.id}
          type="button"
          data-sector={sector.id}
          aria-pressed={value === sector.id}
          onClick={() => onChange(sector.id)}
          className="ifund-sector ifund-sector-filter ifund-interactive min-h-11 rounded-full border border-border bg-card px-4 py-1.5 text-sm font-semibold text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {sector.label}
          {counts && Number.isFinite(counts[sector.id]) ? (
            <span className="ifund-tabular ml-1.5 text-xs opacity-75">{counts[sector.id]}</span>
          ) : null}
          <span className="sr-only"> — {sector.sub}</span>
        </button>
      ))}
    </div>
  );
}

// Photo credits for the bundled free-license nature backdrops.
export function NatureCredits() {
  return (
    <details className="ifund-log rounded-2xl border border-border bg-card px-5 py-3">
      <summary className="text-sm font-semibold text-foreground">Photo credits — nature backdrops</summary>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        Sector backdrops are free-license nature photographs, resized for IFund. They are
        scenery only — never a campaign&rsquo;s own photo.
        The lunar eclipse is original CSS artwork drawn for IFund, not a
        photograph.
      </p>
      <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
        {NATURE_CREDITS.map((credit) => (
          <li key={credit.key}>
            {credit.title} — {credit.author}, {credit.license}.{credit.retina ? ` Retina variant: ${credit.retina}.` : ""}{" "}
            <a href={credit.source} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">Source</a>
          </li>
        ))}
      </ul>
    </details>
  );
}

// Full image credits for the Help article (/help/image-credits).
// Mikki 2026-12-20: image credits live in Help, not the Fueling Bay.
// Hubble scenes also keep their full linked credit with each artwork
// surface (ESA/Hubble CC BY 4.0 requires the credit clear, visible,
// in full, and not disassociated from the image).
export function ImageCredits() {
  return (
    <div className="mt-6 space-y-6">
      <section aria-labelledby="image-credits-hubble">
        <h2 id="image-credits-hubble" className="font-display text-xl">Space artwork — ESA/Hubble</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          These scenes are resized and cropped for IFund surfaces; some wide banners are
          AI-recreated adaptations of the credited image and are labeled as such where they
          appear. No endorsement by NASA, ESA, or STScI is implied. License:{" "}
          <a href={HUBBLE_LICENSE.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">{HUBBLE_LICENSE.name}</a>
          {" · "}
          <a href={HUBBLE_LICENSE.policy} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">ESA/Hubble copyright policy</a>
        </p>
        <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
          {Object.values(HUBBLE_SCENES).map((scene) => (
            <li key={scene.id}>
              {scene.title}:{" "}
              <a href={scene.source} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">{scene.credit}</a>
              {" · "}
              <a href={HUBBLE_LICENSE.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">{HUBBLE_LICENSE.name}</a>
              {" · cropped/resized"}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="image-credits-nature">
        <h2 id="image-credits-nature" className="font-display text-xl">Nature backdrops</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Sector backdrops are free-license nature photographs, resized for IFund. They are
          scenery only — never a campaign&rsquo;s own photo. The lunar eclipse is original
          CSS artwork drawn for IFund, not a photograph.
        </p>
        <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
          {NATURE_CREDITS.map((credit) => (
            <li key={credit.key}>
              {credit.title} — {credit.author}, {credit.license}.{credit.retina ? ` Retina variant: ${credit.retina}.` : ""}{" "}
              <a href={credit.source} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">Source</a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
