// Share options for editorial articles/publications (B9). Same honest
// pattern as CampaignShareButton: the visitor's own share sheet or a
// third-party compose page with a pre-filled, percent-encoded link.
// Nothing is posted for them. The copy label reverts after a few seconds
// and the result is announced in a live region; a blocked clipboard is
// reported, never claimed as copied.
import { useEffect, useRef, useState } from "react";
import { Share2, Copy, Check, Mail } from "lucide-react";
import { shareTargets, canUseWebShare, publicShareOrigin, shareWithImage } from "@/lib/campaignShare";

export default function ArticleShare({ title, summary = "", path, image = "" }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const alive = useRef(true);
  const timer = useRef(null);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; if (timer.current) clearTimeout(timer.current); };
  }, []);

  const origin = publicShareOrigin(typeof window === "undefined" ? undefined : window.location.origin);
  const url = origin + path;
  const targets = shareTargets({ title, summary }, url);
  const shareSheetAvailable = canUseWebShare(typeof navigator === "undefined" ? undefined : navigator);

  async function copy() {
    setNotice("");
    try {
      await navigator.clipboard.writeText(url);
      if (!alive.current) return;
      setCopied(true);
      setNotice("Link copied to your clipboard.");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => { if (alive.current) { setCopied(false); setNotice(""); } }, 2500);
    } catch {
      if (alive.current) setNotice("Copying is unavailable in this browser. Select the link below and copy it manually.");
    }
  }

  async function deviceShare() {
    setNotice("");
    try {
      // Attach the story's own image when the device supports file
      // sharing; shareWithImage falls back to the link (whose preview
      // carries the same image via server-injected og:image).
      await shareWithImage({ title, text: summary || title, url, imageUrl: image, origin });
    } catch (cause) {
      if (alive.current && cause?.name !== "AbortError") {
        setNotice("Your device could not open the share sheet. Use one of the options below.");
      }
    }
  }

  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls="article-share-panel"
        onClick={() => { setOpen(value => !value); setNotice(""); }}
        className="inline-flex min-h-11 items-center rounded-xl border px-4 py-2 text-sm font-semibold">
        <Share2 aria-hidden="true" className="mr-2 h-4 w-4" />
        {open ? "Close sharing options" : "Share this story"}
      </button>
      {open && (
        <div id="article-share-panel" className="mt-3 space-y-2">
          <p className="text-xs text-slate-500">
            Choose where to share this public link. Nothing is posted for you, and no account connection is needed.
          </p>
          <ul className="space-y-2">
            {shareSheetAvailable && (
              <li>
                <button type="button" onClick={deviceShare}
                  className="inline-flex min-h-11 w-full items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium">
                  <Share2 aria-hidden="true" className="h-4 w-4" /> Share with your device
                </button>
              </li>
            )}
            {targets.map(target => (
              <li key={target.id}>
                <a href={target.href}
                  target={target.id === "email" ? undefined : "_blank"}
                  rel={target.id === "email" ? undefined : "noopener noreferrer"}
                  className="inline-flex min-h-11 w-full items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium">
                  {target.id === "email"
                    ? <Mail aria-hidden="true" className="h-4 w-4" />
                    : <Share2 aria-hidden="true" className="h-4 w-4" />}
                  {target.label}
                </a>
              </li>
            ))}
            <li>
              <button type="button" onClick={copy}
                className="inline-flex min-h-11 w-full items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium">
                {copied ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
                {copied ? "Link copied" : "Copy link"}
              </button>
            </li>
          </ul>
          <p className="break-all rounded-xl bg-stone-50 px-3 py-2 text-xs text-slate-600">{url}</p>
        </div>
      )}
      <p role="status" aria-live="polite" className="mt-2 text-sm">{notice}</p>
    </div>
  );
}
