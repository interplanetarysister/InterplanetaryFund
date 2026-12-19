import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, Copy, Download, Mail } from "lucide-react";
import {
  MEDIA_KIT_ONE_LINER, MEDIA_KIT_SHORT, MEDIA_KIT_STANDARD, MEDIA_KIT_FOUNDER,
  MEDIA_KIT_POSITIONING, MEDIA_KIT_FACTS, MEDIA_KIT_ASSETS, MEDIA_KIT_COLORS,
  MEDIA_KIT_LINKS, MEDIA_KIT_PACK_FILES,
} from "@/lib/mediaKit.mjs";
import { buildStoredZip } from "@/lib/mediaKitZip.mjs";
import { HEADSHOT_JPEG_BASE64, HEADSHOT_DATA_URI } from "@/lib/mediaKitHeadshot.mjs";

function headshotBytes() {
  const bin = atob(HEADSHOT_JPEG_BASE64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

// Media kit (owner directive 2026-12-18): everything press, partners and
// sponsors need in one place — copy-ready boilerplate, founder bio, verified
// fact sheet, logo downloads, brand colors/fonts, and a one-tap zip pack
// assembled in the browser from same-origin static files.
function CopyBlock({ label, text }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { setCopied(false); }
  }
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-bold">{label}</h3>
        <button type="button" onClick={copy} aria-live="polite" aria-label={`Copy ${label}`}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-input px-4 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {copied ? <><Check className="h-5 w-5" aria-hidden="true" /> Copied</> : <><Copy className="h-5 w-5" aria-hidden="true" /> Copy</>}
        </button>
      </div>
      <p className="pt-2 text-sm leading-relaxed text-muted-foreground">{text}</p>
    </div>
  );
}

function Section({ title, children, open = false }) {
  return (
    <details open={open} className="rounded-2xl border border-border bg-card/60 p-4">
      <summary className="flex min-h-11 cursor-pointer items-center text-lg font-bold">{title}</summary>
      <div className="space-y-3 pt-3">{children}</div>
    </details>
  );
}

export default function MediaKit() {
  const [packState, setPackState] = useState("idle");
  async function downloadPack() {
    setPackState("working");
    try {
      const files = [
        ...MEDIA_KIT_PACK_FILES.map((href) => ({ href, name: `ifund-media-kit/${href.split("/").pop()}` })),
        ...MEDIA_KIT_ASSETS.map((a) => ({ href: a.href, name: `ifund-media-kit/${a.file}` })),
      ];
      const entries = [];
      for (const file of files) {
        const res = await fetch(file.href);
        if (!res.ok) throw new Error(file.href);
        entries.push({ name: file.name, data: new Uint8Array(await res.arrayBuffer()) });
      }
      entries.push({ name: "ifund-media-kit/michelle-rogers-headshot.jpg", data: headshotBytes() });
      const blob = new Blob([buildStoredZip(entries)], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "ifund-media-kit.zip"; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setPackState("done");
    } catch { setPackState("error"); }
  }
  return (
    <main className="mx-auto max-w-3xl space-y-5 px-5 py-9 text-foreground sm:px-8">
      <header className="space-y-3 text-center">
        <p className="text-xs font-bold uppercase tracking-[.2em] text-cyan-600 dark:text-cyan-300">Press & partners</p>
        <h1 className="text-3xl font-bold sm:text-4xl">Interplanetary Fund media kit</h1>
        <p className="text-sm font-semibold">{MEDIA_KIT_POSITIONING[0]}</p>
        <p className="text-sm text-muted-foreground">{MEDIA_KIT_POSITIONING[1]}</p>
        <div className="flex flex-wrap justify-center gap-3">
          <button type="button" onClick={downloadPack} disabled={packState === "working"}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-cyan-600 px-6 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-cyan-300 dark:text-slate-950">
            <Download className="h-5 w-5" aria-hidden="true" />
            {packState === "working" ? "Building pack…" : "Download full kit (.zip)"}
          </button>
          <a href="mailto:support@interplanetaryfund.com"
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border-2 border-input px-5 font-semibold">
            <Mail className="h-5 w-5" aria-hidden="true" /> support@interplanetaryfund.com
          </a>
        </div>
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {packState === "done" && "Pack downloaded — boilerplate, fact sheet, founder bio, logos and headshot inside."}
          {packState === "error" && "Pack build hit a snag — every file below also downloads individually."}
        </p>
      </header>

      <Section title="Copy-ready boilerplate" open>
        <CopyBlock label="One-liner" text={MEDIA_KIT_ONE_LINER} />
        <CopyBlock label="Short (listings & bios)" text={MEDIA_KIT_SHORT} />
        <CopyBlock label="Standard (articles)" text={MEDIA_KIT_STANDARD} />
      </Section>

      <Section title="Founder" open>
        <div className="flex flex-col gap-4 sm:flex-row">
          <figure className="shrink-0">
            <img src={HEADSHOT_DATA_URI}
              alt="Michelle Rogers (Mikki), founder of Interplanetary Fund"
              className="h-48 w-48 rounded-2xl object-cover ring-1 ring-cyan-300/70" loading="lazy" />
            <figcaption className="pt-2 text-xs text-muted-foreground">
              Michelle Rogers (Mikki), founder of Interplanetary Fund.{" "}
              <a className="font-semibold underline underline-offset-4" href={HEADSHOT_DATA_URI} download="michelle-rogers-headshot.jpg">Download headshot</a>
            </figcaption>
          </figure>
          <div className="space-y-3">
            <CopyBlock label="Founder bio" text={MEDIA_KIT_FOUNDER} />
          </div>
        </div>
      </Section>

      <Section title="Fact sheet" open>
        <dl className="divide-y divide-border rounded-2xl border border-border bg-card">
          {MEDIA_KIT_FACTS.map(([term, value]) => (
            <div key={term} className="grid gap-1 p-3 sm:grid-cols-[10rem_1fr]">
              <dt className="font-bold">{term}</dt>
              <dd className="text-sm text-muted-foreground">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm">
          <a className="font-semibold underline underline-offset-4" href="/media-kit/fact-sheet.txt" download>Download fact sheet (.txt)</a>
          {" · "}
          <Link className="font-semibold underline underline-offset-4" to="/plans">Plans & fees</Link>
        </p>
      </Section>

      <Section title="Logos & brand artwork">
        <p className="text-sm text-muted-foreground">
          The planet mark is the logo — use it alone, no text inside it. Beside it, typeset
          “Interplanetary Fund” in Space Grotesk. Please don't stretch, recolor, or add effects.
        </p>
        <ul className="ifund-card-grid grid gap-3 sm:grid-cols-2">
          {MEDIA_KIT_ASSETS.map((asset) => (
            <li key={asset.href} className="rounded-2xl border border-border bg-card p-4">
              <img src={asset.href} alt="" aria-hidden="true" loading="lazy"
                className="h-24 w-full rounded-xl bg-[#080c19] object-contain p-2" />
              <p className="pt-2 text-sm font-semibold">{asset.name}</p>
              <a href={asset.href} download={asset.file}
                className="inline-flex min-h-11 items-center gap-2 font-semibold underline underline-offset-4">
                <Download className="h-5 w-5" aria-hidden="true" /> Download
              </a>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Colors & fonts">
        <ul className="ifund-card-grid grid gap-3 sm:grid-cols-3">
          {MEDIA_KIT_COLORS.map((color) => (
            <li key={color.hex} className="rounded-2xl border border-border bg-card p-3">
              <span aria-hidden="true" className="block h-12 rounded-xl border border-border" style={{ background: color.hex }} />
              <span className="block pt-2 text-sm font-bold">{color.name}</span>
              <span className="text-sm text-muted-foreground">{color.hex}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          Headlines: <strong className="text-foreground">Space Grotesk</strong>. Body:{" "}
          <strong className="text-foreground">Inter</strong>. Voice: clarity, warmth, precision —
          “Real people. Real impact. Real futures.”
        </p>
      </Section>

      <Section title="Key links">
        <ul className="space-y-2">
          {MEDIA_KIT_LINKS.map(([label, href]) => (
            <li key={href}>
              <a href={href} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{label}</a>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          Press contact: <a className="font-semibold underline underline-offset-4" href="mailto:support@interplanetaryfund.com">support@interplanetaryfund.com</a>
        </p>
      </Section>
    </main>
  );
}
