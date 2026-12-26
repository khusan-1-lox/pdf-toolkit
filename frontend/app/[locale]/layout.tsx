import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import Providers from "../../components/Providers";
import AppShell from "../../components/AppShell";
import "../globals.css";

export async function generateMetadata({
  params: { locale },
}: {
  params: { locale: string };
}): Promise<Metadata> {
  const title =
    locale === "ru"
      ? "PDF Toolkit — Удобная работа с PDF"
      : locale === "uz"
      ? "PDF Toolkit — Qulay PDF ish maydoni"
      : "PDF Toolkit — Easy PDF Workspace";
  const description =
    locale === "ru"
      ? "Читайте, редактируйте, объединяйте, сжимайте и конвертируйте PDF локально."
      : locale === "uz"
      ? "PDF fayllarni mahalliy o'qing, tahrirlang, birlashtiring, siqing va konvertatsiya qiling."
      : "Read, edit, merge, compress and convert PDFs locally and privately.";
  return {
    title,
    description,
    alternates: { languages: { en: "/en", ru: "/ru", uz: "/uz", "x-default": "/en" } },
  };
}

export function generateStaticParams() {
  return [{ locale: "en" }, { locale: "ru" }, { locale: "uz" }];
}

const themeInitScript = `try{var t=localStorage.getItem('pdf-toolkit-theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t}else if(window.matchMedia('(prefers-color-scheme:dark)').matches){document.documentElement.dataset.theme='dark'}}catch(e){}`;

export default async function LocaleLayout({
  children,
  params: { locale },
}: {
  children: React.ReactNode;
  params: { locale: string };
}) {
  setRequestLocale(locale);
  const messages = await getMessages();
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <NextIntlClientProvider messages={messages}>
          <Providers>
            <AppShell>{children}</AppShell>
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
