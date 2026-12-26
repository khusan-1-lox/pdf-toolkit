"use client";
import { useLocale } from "next-intl";
import { usePathname, useRouter } from "@/navigation";
import type { Lang } from "@/lib/i18n-helper";

const LOCALES: { code: Lang; label: string; title: string }[] = [
  { code: "ru", label: "RU", title: "Русский" },
  { code: "uz", label: "UZ", title: "O'zbekcha" },
  { code: "en", label: "EN", title: "English" },
];

export default function LocaleSwitcher() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();

  return (
    <div className="locale-switcher" role="group" aria-label="Language switcher">
      {LOCALES.map((item) => (
        <button
          key={item.code}
          type="button"
          className={`locale-pill ${locale === item.code ? "active" : ""}`}
          onClick={() => {
            if (locale !== item.code) router.replace(pathname, { locale: item.code });
          }}
          aria-pressed={locale === item.code}
          title={item.title}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
