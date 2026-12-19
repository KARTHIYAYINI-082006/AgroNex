import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "@/locales/en.json";
import hi from "@/locales/hi.json";

export const LANG_KEY = "terraiq.lang";
export type Lang = "en" | "hi";

const saved = localStorage.getItem(LANG_KEY) as Lang | null;

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, hi: { translation: hi } },
  lng: saved ?? "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  returnNull: false,
});

i18n.on("languageChanged", (lng) => {
  document.documentElement.lang = lng;
});
document.documentElement.lang = i18n.language;

export function setLang(lng: Lang, persist = true) {
  if (persist) localStorage.setItem(LANG_KEY, lng);
  void i18n.changeLanguage(lng);
}

export function hasSavedLang() {
  return localStorage.getItem(LANG_KEY) !== null;
}

/** Pick name_en / name_hi from master data according to the current language. */
export function nameOf(o: { name_en?: string; name_hi?: string } | undefined | null): string {
  if (!o) return "";
  return (i18n.language === "hi" ? o.name_hi : o.name_en) ?? o.name_en ?? "";
}

export default i18n;
