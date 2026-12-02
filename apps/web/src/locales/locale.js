import catalogs from "./navigation.json" with { type: "json" };

export const interfaceLanguages = { en: "English", es: "Español", fr: "Français" };

export function resolveInterfaceLanguage(preference, browserLanguages = []) {
  if (Object.hasOwn(interfaceLanguages, preference)) return preference;
  for (const language of browserLanguages) {
    const base = language.toLowerCase().split("-")[0];
    if (Object.hasOwn(interfaceLanguages, base)) return base;
  }
  return "en";
}

export function interfaceMessage(language, english) {
  return Object.hasOwn(catalogs, language) && Object.hasOwn(catalogs[language], english)
    ? catalogs[language][english]
    : english;
}
