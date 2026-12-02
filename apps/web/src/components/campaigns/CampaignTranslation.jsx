import { useEffect, useState } from "react";
import { Languages } from "lucide-react";
import { campaignLanguageOptions, preferredCampaignLanguage, translateCampaign } from "@/lib/campaignTranslation";

export default function CampaignTranslation({ campaign, onTranslation }) {
  const [preferred] = useState(() => preferredCampaignLanguage(navigator.languages));
  const [language, setLanguage] = useState(preferred);
  const [selection, setSelection] = useState(null);
  const [status, setStatus] = useState("");
  const supported = Boolean(globalThis.Translator && globalThis.LanguageDetector);

  useEffect(() => {
    const controller = new AbortController();
    const target = selection?.language ?? preferred;
    onTranslation(null);
    setStatus("");
    if (supported && target) {
      if (selection) setStatus("Translating…");
      translateCampaign(campaign, target, {
        signal: controller.signal,
        allowDownload: Boolean(selection),
      }).then((translation) => {
        if (controller.signal.aborted) return;
        onTranslation(translation);
        setStatus(translation ? "Machine translated" : selection ? "Showing original text" : "");
      }).catch((error) => {
        if (controller.signal.aborted || !selection) return;
        setStatus(error.message.startsWith("This language pair")
          ? error.message
          : "Translation is unavailable. Try again or use your browser’s page translation.");
      });
    }
    return () => controller.abort();
  }, [campaign, onTranslation, preferred, selection, supported]);

  if (!supported) {
    return <p className="text-sm text-muted-foreground">To translate this campaign, use your browser’s page translation if available.</p>;
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Campaign translation language" value={language}
          onChange={(event) => setLanguage(event.target.value)}
          className="min-h-11 max-w-full rounded-lg border border-input bg-background px-3 text-sm">
          <option value="">Select language</option>
          {campaignLanguageOptions(preferred).map(({ code, label }) => (
            <option key={code} value={code} translate="no">{label}</option>
          ))}
        </select>
        <button type="button" disabled={!language}
          onClick={() => setSelection({ language })}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-primary/30 bg-card px-3 text-sm font-semibold text-primary disabled:opacity-50">
          <Languages className="h-4 w-4" aria-hidden="true" /> Translate
        </button>
        <button type="button" onClick={() => setSelection({ language: "" })}
          className="min-h-11 px-2 text-sm underline">Show original</button>
      </div>
      <p role="status" className="text-sm text-muted-foreground"><span key={status}>{status}</span></p>
    </div>
  );
}
