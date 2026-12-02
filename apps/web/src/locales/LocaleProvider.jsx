import { createContext, useContext, useEffect, useState } from "react";
import { interfaceLanguages, interfaceMessage, resolveInterfaceLanguage } from "./locale";

const storageKey = "ifund-interface-language";
const LocaleContext = createContext({
  language: "en",
  preference: "",
  browserLanguages: [],
  setPreference() {},
  t: (english) => english,
});

function savedPreference() {
  try {
    const value = localStorage.getItem(storageKey);
    return Object.hasOwn(interfaceLanguages, value) ? value : "";
  } catch {
    return "";
  }
}

export function LocaleProvider({ children }) {
  const [preference, setValue] = useState(savedPreference);
  const [browserLanguages, setBrowserLanguages] = useState(() => navigator.languages);
  useEffect(() => {
    const update = () => setBrowserLanguages(navigator.languages);
    const sync = (event) => {
      if (event.key === storageKey || event.key === null) setValue(savedPreference());
    };
    window.addEventListener("languagechange", update);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("languagechange", update);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const language = resolveInterfaceLanguage(preference, browserLanguages);
  function setPreference(value) {
    const next = Object.hasOwn(interfaceLanguages, value) ? value : "";
    setValue(next);
    try {
      if (next) localStorage.setItem(storageKey, next);
      else localStorage.removeItem(storageKey);
    } catch {
      // Preferences still apply in the current tab when storage is blocked.
    }
  }
  const t = (english) => interfaceMessage(language, english);
  return <LocaleContext.Provider value={{ language, preference, browserLanguages, setPreference, t }}>{children}</LocaleContext.Provider>;
}

export function useInterfaceLanguage() {
  return useContext(LocaleContext);
}

export function InterfaceLanguageSelect() {
  const { language, preference, setPreference, t } = useInterfaceLanguage();
  return (
    <label lang={language} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
      <span key={language}>{t("Language")}</span>
      <select
        value={preference}
        onChange={(event) => setPreference(event.target.value)}
        className="min-h-11 min-w-0 max-w-full rounded-lg border border-input bg-background px-2 text-foreground"
      >
        <option value="">{t("Browser default")}</option>
        {Object.entries(interfaceLanguages).map(([code, label]) => (
          <option key={code} value={code} lang={code} translate="no">{label}</option>
        ))}
      </select>
    </label>
  );
}
