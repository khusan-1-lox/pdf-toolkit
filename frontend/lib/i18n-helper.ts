export type Lang = "ru" | "en" | "uz";

export function resolveLang(locale: string): Lang {
  if (locale === "ru") return "ru";
  if (locale === "uz") return "uz";
  return "en";
}

export function tr(lang: Lang, ru: string, en: string, uz: string): string {
  return lang === "ru" ? ru : lang === "uz" ? uz : en;
}
