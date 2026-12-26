"use client";

import { useState, type ReactNode } from "react";
import { useLocale } from "next-intl";
import { Link, usePathname } from "@/navigation";
import { CATEGORIES, READER_TOOL, TOOLS, WORKFLOW_TOOL } from "@/lib/tools";
import { resolveLang, tr } from "@/lib/i18n-helper";
import { useApp } from "./Providers";
import Header from "./Header";
import { CommandPalette } from "./CommandPalette";
import Icon from "./Icon";

export default function AppShell({ children }: { children: ReactNode }) {
  const lang = resolveLang(useLocale());
  const pathname = usePathname();
  const { recentTools, sidebarOpen, setSidebarOpen, sidebarCollapsed } = useApp();
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    organize: true,
    optimize: true,
    convert: false,
    edit: true,
    security: false,
  });

  const activeMatch = pathname.match(/^\/tools\/([^/]+)/);
  const activeSlug = activeMatch
    ? activeMatch[1] === "repair"
      ? "repair-pdf"
      : activeMatch[1] === "pdfa"
      ? "pdf-to-pdfa"
      : activeMatch[1]
    : null;

  const isReaderRoute = activeSlug === "reader";

  const toggleGroup = (id: string) =>
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));

  const closeMobile = () => setSidebarOpen(false);

  const recentItems = recentTools
    .map((slug) => TOOLS.find((t) => t.slug === slug) || (slug === "workflows" ? WORKFLOW_TOOL : undefined))
    .filter((t): t is (typeof TOOLS)[number] => Boolean(t))
    .slice(0, 4);

  return (
    <div
      className={`app-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""} ${
        sidebarOpen ? "sidebar-mobile-open" : ""
      } ${isReaderRoute ? "reader-mode" : ""}`}
    >
      <div className="sidebar-backdrop" onClick={closeMobile} aria-hidden="true" />
      <aside
        className="sidebar"
        aria-label={tr(lang, "Навигация по инструментам", "Tool navigation", "Vositalar navigatsiyasi")}
      >
        <div className="sidebar-brand">
          <Link href="/" className="brand" onClick={closeMobile} aria-label="PDF Toolkit">
            <span className="brand-mark">
              <Icon name="layers" size={18} />
            </span>
            <span className="brand-text">
              pdf<span className="brand-light">toolkit</span>
              <span className="brand-dot">.</span>
            </span>
          </Link>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={closeMobile}
            aria-label={tr(lang, "Закрыть меню", "Close menu", "Menyuni yopish")}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <nav className="sidebar-scroll">
          <div className="sidebar-primary">
            <Link
              href="/"
              onClick={closeMobile}
              className={`sidebar-link ${pathname === "/" ? "active" : ""}`}
              title={tr(lang, "Все инструменты", "All tools", "Barcha vositalar")}
            >
              <Icon name="home" size={17} />
              <span className="sidebar-label">{tr(lang, "Все инструменты", "All tools", "Barcha vositalar")}</span>
              <span className="sidebar-count">{TOOLS.length}</span>
            </Link>
            <Link
              href="/tools/reader"
              onClick={closeMobile}
              className={`sidebar-link ${activeSlug === "reader" ? "active" : ""}`}
              title={READER_TOOL.title[lang]}
            >
              <Icon name="book-open" size={17} />
              <span className="sidebar-label">{READER_TOOL.title[lang]}</span>
            </Link>
            <Link
              href="/tools/workflows"
              onClick={closeMobile}
              className={`sidebar-link ${activeSlug === "workflows" ? "active" : ""}`}
              title={WORKFLOW_TOOL.title[lang]}
            >
              <Icon name="workflow" size={17} />
              <span className="sidebar-label">{WORKFLOW_TOOL.title[lang]}</span>
            </Link>
          </div>

          {recentItems.length > 0 && (
            <div className="sidebar-section">
              <div className="sidebar-section-title">
                <span>{tr(lang, "Недавние", "Recent", "So'nggi")}</span>
              </div>
              {recentItems.map((tool) => (
                <Link
                  key={`recent-${tool.slug}`}
                  href={`/tools/${tool.slug}`}
                  onClick={closeMobile}
                  className={`sidebar-link ${activeSlug === tool.slug ? "active" : ""}`}
                  title={tool.title[lang]}
                >
                  <span className={`sidebar-dot-icon tone-${tool.color}`}>
                    <Icon name={tool.icon} size={14} />
                  </span>
                  <span className="sidebar-label">{tool.title[lang]}</span>
                </Link>
              ))}
            </div>
          )}

          {CATEGORIES.filter((c) => c.id !== "all").map((cat) => {
            const catTools = TOOLS.filter((t) => t.category === cat.id);
            const hasActive = catTools.some((t) => t.slug === activeSlug);
            const expanded = sidebarCollapsed || openGroups[cat.id] || hasActive;
            return (
              <div className="sidebar-section" key={cat.id}>
                <button
                  type="button"
                  className="sidebar-group-btn"
                  onClick={() => toggleGroup(cat.id)}
                  aria-expanded={expanded}
                >
                  <span className="sidebar-label">{cat.title[lang]}</span>
                  <Icon
                    name={expanded ? "chevron-down" : "chevron-right"}
                    size={13}
                    className="sidebar-chevron"
                  />
                </button>
                {expanded && (
                  <div className="sidebar-group-list">
                    {catTools.map((tool) => (
                      <Link
                        key={tool.slug}
                        href={`/tools/${tool.slug}`}
                        onClick={closeMobile}
                        className={`sidebar-link ${activeSlug === tool.slug ? "active" : ""}`}
                        title={tool.title[lang]}
                      >
                        <span className={`sidebar-dot-icon tone-${tool.color}`}>
                          <Icon name={tool.icon} size={14} />
                        </span>
                        <span className="sidebar-label">{tool.title[lang]}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-link sidebar-footer-btn"
            onClick={() => {
              closeMobile();
              setPrivacyOpen(true);
            }}
            title={tr(lang, "Политика конфиденциальности", "Privacy Policy", "Maxfiylik siyosati")}
          >
            <Icon name="shield" size={16} />
            <span className="sidebar-label">
              {tr(lang, "Конфиденциальность", "Privacy", "Maxfiylik")}
            </span>
          </button>
        </div>
      </aside>

      <div className="app-content">
        <Header />
        <main className={isReaderRoute ? "reader-main" : "site-main"}>{children}</main>
        {!isReaderRoute && (
          <footer className="site-footer">
            <button
              type="button"
              className="footer-privacy-link"
              onClick={() => setPrivacyOpen(true)}
            >
              <Icon name="shield" size={14} />
              <span>
                {tr(lang, "Политика конфиденциальности", "Privacy Policy", "Maxfiylik siyosati")}
              </span>
            </button>
          </footer>
        )}
      </div>
      <CommandPalette />
      {privacyOpen && (
        <div
          className="cmd-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, "Политика конфиденциальности", "Privacy Policy", "Maxfiylik siyosati")}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPrivacyOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setPrivacyOpen(false);
          }}
        >
          <div className="privacy-modal">
            <div className="privacy-modal-head">
              <div className="privacy-modal-title">
                <span className="tool-icon-sm tone-violet">
                  <Icon name="shield" size={16} />
                </span>
                <h2>
                  {tr(lang, "Политика конфиденциальности", "Privacy Policy", "Maxfiylik siyosati")}
                </h2>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setPrivacyOpen(false)}
                aria-label={tr(lang, "Закрыть", "Close", "Yopish")}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
            <div className="privacy-modal-body">
              <p>
                {tr(
                  lang,
                  "PDF Toolkit обрабатывает документы локально на вашем устройстве или сервере без передачи файлов в сторонние облачные сервисы.",
                  "PDF Toolkit processes your documents locally on your device or server without uploading them to third-party cloud services.",
                  "PDF Toolkit hujjatlaringizni uchinchi tomon bulut xizmatlariga yubormasdan, qurilmangiz yoki serveringizda mahalliy qayta ishlaydi."
                )}
              </p>
              <ul>
                <li>
                  {tr(
                    lang,
                    "Файлы не сохраняются надолго: временные копии автоматически удаляются через 5 минут после обработки.",
                    "No permanent storage: temporary files are automatically removed within 5 minutes after processing.",
                    "Fayllar doimiy saqlanmaydi: vaqtinchalik nusxalar qayta ishlashdan keyin 5 daqiqa ichida avtomatik o'chiriladi."
                  )}
                </li>
                <li>
                  {tr(
                    lang,
                    "Встроенный PDF Ридер открывает и отображает документы прямо в оперативной памяти браузера/приложения.",
                    "The built-in PDF Reader opens and renders files directly in memory without uploading them anywhere.",
                    "O'rnatilgan PDF O'quvchi fayllarni hech qayerga yuklamasdan, to'g'ridan-to'g'ri xotirada ochadi."
                  )}
                </li>
                <li>
                  {tr(
                    lang,
                    "Без аккаунтов, рекламы, аналитики и отслеживания ваших действий.",
                    "No accounts, ads, analytics, telemetry, or tracking of any kind.",
                    "Hisoblar, reklama, analitika va foydalanuvchi kuzatuvi mavjud emas."
                  )}
                </li>
              </ul>
            </div>
            <div className="privacy-modal-foot">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setPrivacyOpen(false)}
              >
                {tr(lang, "Понятно", "Got it", "Tushunarli")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
