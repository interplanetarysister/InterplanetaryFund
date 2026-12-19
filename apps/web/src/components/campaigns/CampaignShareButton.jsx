import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Share2, Copy, Check, Mail, Code2 } from "lucide-react";
import {
  campaignShareUrl, campaignEmbedSnippet, shareTargets, buildSharePayload, canUseWebShare, publicShareOrigin, shareWithImage,
} from "@/lib/campaignShare";
import { isNativeBundle, shareWithDevice } from "@/lib/nativeApi";

// Public share kit for a campaign. Sharing is a plain browser action: it opens
// the visitor's own share sheet or a third-party compose page with a
// pre-filled, percent-encoded link. Nothing is sent to IFund and no tracking
// identifier is added, so this works for anonymous visitors too.
export default function CampaignShareButton({ campaign, ownerView = false }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [embedCopied, setEmbedCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const alive = useRef(true);
  // Per-instance ids: MyCampaigns renders one share kit per active
  // campaign, so literal panel/embed ids would duplicate in the list.
  const uid = useId();
  const panelId = `campaign-share-panel-${uid}`;
  const embedHeadingId = `campaign-embed-heading-${uid}`;
  const embedCodeId = `campaign-embed-code-${uid}`;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const shareOrigin = publicShareOrigin(typeof window === "undefined" ? undefined : window.location.origin);
  const url = campaignShareUrl(campaign?.id, shareOrigin);
  // Only a published campaign has a public page worth sharing.
  if (campaign?.status !== "active" || !url) return null;

  const targets = shareTargets(campaign, url);
  const embedSnippet = campaignEmbedSnippet(campaign, shareOrigin);
  const shareSheetAvailable = isNativeBundle() || canUseWebShare(typeof navigator === "undefined" ? undefined : navigator);

  async function copy() {
    setNotice("");
    try {
      await navigator.clipboard.writeText(url);
      if (!alive.current) return;
      setCopied(true);
      setTimeout(() => { if (alive.current) setCopied(false); }, 2500);
    } catch {
      // Clipboard access can be denied; never claim the link was copied.
      if (alive.current) setNotice("Copying is unavailable in this browser. Select the link and copy it manually.");
    }
  }

  async function copyEmbed() {
    setNotice("");
    try {
      await navigator.clipboard.writeText(embedSnippet);
      if (!alive.current) return;
      setEmbedCopied(true);
      setTimeout(() => { if (alive.current) setEmbedCopied(false); }, 2500);
    } catch {
      // The snippet is shown in a selectable field, so a blocked clipboard is
      // not a dead end: never claim it was copied.
      if (alive.current) setNotice("Copying is unavailable in this browser. Select the embed code and copy it manually.");
    }
  }

  async function nativeShare() {
    setNotice("");
    try {
      const payload = buildSharePayload(campaign, url);
      if (isNativeBundle()) {
        await shareWithDevice(payload);
      } else {
        // Attach the campaign's cover image when the device supports file
        // sharing; falls back to the link (preview carries the same image
        // via server-injected og:image).
        await shareWithImage({ ...payload, imageUrl: campaign?.cover_image_url, origin: shareOrigin });
      }
    } catch (cause) {
      // A user dismissing the sheet is not an error worth reporting.
      if (alive.current && cause?.name !== "AbortError" && !/cancel/i.test(String(cause?.message || ""))) {
        setNotice("Your device could not open the share sheet.");
      }
    }
  }

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4">
      <button
        type="button"
        onClick={() => { setOpen((value) => !value); setNotice(""); }}
        aria-expanded={open}
        aria-controls={panelId}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-stone-200 px-4 py-3 font-semibold text-stone-800 hover:border-primary/40"
      >
        <Share2 aria-hidden="true" className="h-4 w-4" />
        {open ? "Close sharing options" : ownerView ? "Connect and publish updates" : <span>Signal Boost<span className="block text-xs font-medium opacity-75">Help share this campaign!</span></span>}
      </button>

      {open && (
        <div id={panelId} className="mt-3 space-y-3">
          <p className="text-xs text-stone-500">
            {ownerView
              ? "Share this published campaign now, or manage your connected accounts to prepare updates. Opening a share option does not publish a post."
              : "Help this fundraiser reach more people. Choose where to share its public link. Nothing is posted for you, and no account connection is needed."}
          </p>
          {ownerView && <Link to="/connections" className="inline-flex min-h-11 items-center rounded-xl border border-primary/30 px-4 py-2 text-sm font-semibold text-primary">Manage connected platforms</Link>}
          <ul className="space-y-2">
            {shareSheetAvailable && (
              <li>
                <button
                  type="button"
                  onClick={nativeShare}
                  className="inline-flex min-h-11 w-full items-center gap-2 rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium"
                >
                  <Share2 aria-hidden="true" className="h-4 w-4" /> Share with your device
                </button>
              </li>
            )}
            {targets.map((target) => (
              <li key={target.id}>
                <a
                  href={target.href}
                  target={target.id === "email" ? undefined : "_blank"}
                  rel={target.id === "email" ? undefined : "noopener noreferrer"}
                  className="inline-flex min-h-11 w-full items-center gap-2 rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium"
                >
                  {target.id === "email" ? <Mail aria-hidden="true" className="h-4 w-4" /> : <Share2 aria-hidden="true" className="h-4 w-4" />}
                  {target.label}
                </a>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={copy}
                className="inline-flex min-h-11 w-full items-center gap-2 rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium"
              >
                {copied ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
                {copied ? "Link copied" : "Copy link"}
              </button>
            </li>
          </ul>
          <p className="break-all rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600">{url}</p>
          <section aria-labelledby={embedHeadingId} className="space-y-2 border-t border-stone-200 pt-3">
            <h3 id={embedHeadingId} className="text-sm font-semibold text-stone-800">Embed this campaign</h3>
            <p className="text-xs text-stone-500">
              Paste this code into your own website to show a live campaign card. It is a plain iframe with no script. It always links back to the public campaign page.
            </p>
            <label htmlFor={embedCodeId} className="sr-only">Embed code</label>
            <textarea id={embedCodeId} readOnly rows={3} value={embedSnippet} onFocus={(event) => event.target.select()} className="w-full resize-none rounded-xl border border-stone-200 bg-stone-50 p-3 font-mono text-xs text-stone-700" />
            <button type="button" onClick={copyEmbed} className="inline-flex min-h-11 w-full items-center gap-2 rounded-xl border border-stone-200 px-4 py-2 text-sm font-medium">
              {embedCopied ? <Check aria-hidden="true" className="h-4 w-4" /> : <Code2 aria-hidden="true" className="h-4 w-4" />}
              {embedCopied ? "Embed code copied" : "Copy embed code"}
            </button>
          </section>
          {notice && <p role="alert" className="text-xs text-destructive">{notice}</p>}
        </div>
      )}
    </div>
  );
}
