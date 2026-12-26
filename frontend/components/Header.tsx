"use client";

import { useLocale } from "next-intl";
import { Link, usePathname } from "@/navigation";
import { getTool } from "@/lib/tools";
import { resolveLang, tr } from "@/lib/i18n-helper";
import { useApp } from "./Providers";
import LocaleSwitcher from "./LocaleSwitcher";
import Icon from "./Icon";

export function Header() {
  const lang = resolveLang(useLocale());
  const pathname = usePathname();
  const {
    theme,
    toggleTheme,
    setCommandOpen,
    sidebarOpen,
    setSidebarOpen,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    capabilities,
  } = useApp();

  const toolMatch = pathname.match(/^\/tools\/([^/]+)/);
  const currentTool = toolMatch ? getTool(toolMatch[1]) : undefined;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="topbar-icon-btn mobile-menu-btn"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-label={tr(lang, "Открыть меню", "Toggle menu", "Menyuni ochish")}
        >
          <Icon name="menu" size={18} />
        </button>
        <button
          type="button"
          className="topbar-icon-btn desktop-collapse-btn"
          onClick={toggleSidebarCollapsed}
          aria-label={
            sidebarCollapsed
              ? tr(lang, "Развернуть боковую панель", "Expand sidebar", "Yon panelni yoyish")
              : tr(lang, "Свернуть боковую панель", "Collapse sidebar", "Yon panelni yig'ish")
          }
          title={
            sidebarCollapsed
              ? tr(lang, "Развернуть панель", "Expand sidebar", "Panelni yoyish")
              : tr(lang, "Свернуть панель", "Collapse sidebar", "Panelni yig'ish")
          }
        >
          <Icon name="panel-left" size={18} />
        </button>
        <nav className="breadcrumb" aria-label={tr(lang, "Навигация", "Breadcrumb", "Navigatsiya")}>
          <Link href="/" className="breadcrumb-root">
            PDF Toolkit
          </Link>
          {currentTool && (
            <>
              <span className="breadcrumb-sep">/</span>
              <span className="breadcrumb-current">{currentTool.title[lang]}</span>
            </>
          )}
        </nav>
      </div>

      <div className="topbar-right">
        <button
          type="button"
          className="cmd-trigger"
          onClick={() => setCommandOpen(true)}
          aria-label={tr(lang, "Поиск инструментов", "Search tools", "Vositalarni qidirish")}
        >
          <Icon name="search" size={15} />
          <span className="cmd-trigger-label">
            {tr(lang, "Поиск инструментов…", "Search tools…", "Vosita qidirish…")}
          </span>
          <kbd>Ctrl K</kbd>
        </button>

        <span
          className={`status-pill ${capabilities ? "online" : ""}`}
          title={
            capabilities
              ? tr(
                  lang,
                  "Локальный сервер PDF Toolkit подключён",
                  "Local PDF Toolkit engine is ready",
                  "Mahalliy PDF Toolkit serveri tayyor"
                )
              : tr(lang, "Локальный режим", "Local mode", "Mahalliy rejim")
          }
        >
          <span className="status-dot" />
          <span className="status-pill-text">{tr(lang, "Локально", "Local", "Mahalliy")}</span>
        </span>

        <button
          type="button"
          className="topbar-icon-btn theme-toggle-btn"
          onClick={toggleTheme}
          aria-label={
            theme === "dark"
              ? tr(lang, "Светлая тема", "Switch to light theme", "Yorug' mavzuga o'tish")
              : tr(lang, "Тёмная тема", "Switch to dark theme", "Tungi mavzuga o'tish")
          }
          title={
            theme === "dark"
              ? tr(lang, "Светлая тема", "Light theme", "Yorug' mavzu")
              : tr(lang, "Тёмная тема", "Dark theme", "Tungi mavzu")
          }
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} size={17} />
        </button>

        <LocaleSwitcher />
      </div>
    </header>
  );
}

export default Header;
