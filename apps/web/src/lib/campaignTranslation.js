// The browser downloads models for supported language pairs and runs them locally.
const languages = "ar bg bn cs da de el en es fi fr he hi hr hu id it ja kn ko lt mr nl no pl pt ro ru sk sl sv ta te th tr uk vi zh zh-Hant".split(" ");

export function preferredCampaignLanguage(preferences = []) {
  for (const preference of preferences) {
    try {
      const locale = new Intl.Locale(preference);
      const code = locale.language === "zh" && locale.maximize().script === "Hant"
        ? "zh-Hant"
        : locale.language;
      if (languages.includes(code)) return code;
    } catch {
      // Ignore malformed browser preferences.
    }
  }
  return "";
}

export function campaignLanguageOptions(locale) {
  const names = new Intl.DisplayNames([locale || "en"], { type: "language" });
  const options = languages.map((code) => ({ code, label: names.of(code) }));
  return options.sort((a, b) => a.label.localeCompare(b.label, locale || "en"));
}

export async function translateCampaign(campaign, targetLanguage, { signal, allowDownload }) {
  const translator = globalThis.Translator;
  const detector = globalThis.LanguageDetector;
  if (!translator || !detector) throw new Error("Use your browser’s page translation to translate this campaign.");

  const detectorStatus = await detector.availability();
  if (detectorStatus === "unavailable" || (!allowDownload && detectorStatus !== "available")) return null;

  const fields = ["title", "summary", "story"];
  const source = fields.map((field) => campaign[field]).filter(Boolean).join("\n");
  if (!source.trim()) return null;

  const languageDetector = await detector.create({ signal });
  let sourceLanguage;
  try {
    const [match] = await languageDetector.detect(source, { signal });
    sourceLanguage = preferredCampaignLanguage([match?.detectedLanguage]);
  } finally {
    languageDetector.destroy();
  }

  if (!sourceLanguage || sourceLanguage === targetLanguage) return null;
  const pair = { sourceLanguage, targetLanguage };
  const availability = await translator.availability(pair);
  if (availability === "unavailable") {
    if (allowDownload) throw new Error("This language pair is unavailable. Try your browser’s page translation.");
    return null;
  }
  if (!allowDownload && availability !== "available") return null;

  const engine = await translator.create({ ...pair, signal });
  try {
    const translated = {};
    for (const field of fields) {
      if (campaign[field]?.trim()) translated[field] = await engine.translate(campaign[field], { signal });
    }
    return { ...campaign, ...translated, language: targetLanguage };
  } finally {
    engine.destroy();
  }
}
