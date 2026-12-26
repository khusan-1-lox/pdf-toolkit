"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "next-intl";
import { Link } from "@/navigation";
import Icon from "@/components/Icon";
import { CATEGORIES, TOOLS, type Tool } from "@/lib/tools";
import { resolveLang, tr } from "@/lib/i18n-helper";
import { useApp } from "@/components/Providers";

export default function Dashboard() {
  const lang = resolveLang(useLocale());
  const { recentTools } = useApp();
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      const target = e.target;
      const typing =
        target instanceof HTMLElement &&
        (target.matches("input,textarea,select") || target.isContentEditable);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === "Escape" && document.activeElement === searchRef.current) {
        setQuery("");
        searchRef.current?.blur();
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      TOOLS.filter(
        (tool) =>
          (category === "all" || tool.category === category) &&
          (!normalizedQuery ||
            `${tool.title.ru} ${tool.title.en} ${tool.title.uz} ${tool.description.ru} ${tool.description.en} ${tool.description.uz} ${tool.slug}`
              .toLowerCase()
              .includes(normalizedQuery))
      ),
    [category, normalizedQuery]
  );

  const recentItems = useMemo(
    () =>
      recentTools
        .map((slug) => TOOLS.find((t) => t.slug === slug))
        .filter((t): t is Tool => Boolean(t))
        .slice(0, 5),
    [recentTools]
  );

  const renderCard = (tool: Tool, index: number) => {
    return (
      <Link
        className="tool-card"
        href={`/tools/${tool.slug}`}
        key={tool.slug}
        style={{ ["--card-i" as string]: Math.min(index, 7) }}
      >
        <div className="tool-card-head">
          <span className={`tool-icon tone-${tool.color}`}>
            <Icon name={tool.icon} size={20} />
          </span>
          <div className="tool-card-badges">
            <span className="card-arrow">
              <Icon name="arrow-right" size={16} />
            </span>
          </div>
        </div>
        <h3>{tool.title[lang]}</h3>
        <p>{tool.description[lang]}</p>
      </Link>
    );
  };

  const showGrouped = category === "all" && !normalizedQuery;

  return (
    <div className="dashboard">
      <section className="dash-header">
        <div className="dash-title-block">
          <h1>{tr(lang, "Инструменты для PDF", "PDF Tools", "PDF vositalari")}</h1>
          <p>
            {tr(
              lang,
              `${TOOLS.length} инструментов · Локальная обработка · Без регистрации`,
              `${TOOLS.length} tools · Local processing · No sign-up`,
              `${TOOLS.length} ta vosita · Mahalliy qayta ishlash · Ro'yxatdan o'tmasdan`
            )}
          </p>
        </div>
        <div className="dash-actions">
          <label className="search-field">
            <Icon name="search" size={16} />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr(lang, "Найти инструмент…", "Find a tool…", "Vosita qidirish…")}
              aria-label={tr(lang, "Поиск инструментов", "Search tools", "Vositalarni qidirish")}
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={tr(lang, "Очистить поиск", "Clear search", "Qidiruvni tozalash")}
              >
                <Icon name="close" size={14} />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </label>
          <Link className="btn btn-primary dash-reader-btn" href="/tools/reader">
            <Icon name="book-open" size={16} />
            <span>{tr(lang, "Открыть ридер", "Open Reader", "PDF o'qish")}</span>
          </Link>
          <Link className="btn btn-secondary dash-workflow-btn" href="/tools/workflows">
            <Icon name="workflow" size={16} />
            <span>{tr(lang, "Цепочки", "Workflows", "Zanjirlar")}</span>
          </Link>
        </div>
      </section>

      {recentItems.length > 0 && showGrouped && (
        <section
          className="recent-strip"
          aria-label={tr(lang, "Недавние инструменты", "Recent tools", "So'nggi vositalar")}
        >
          <span className="recent-strip-label">
            <Icon name="clock" size={14} />
            {tr(lang, "Недавние:", "Recent:", "So'nggi:")}
          </span>
          <div className="recent-chips">
            {recentItems.map((tool) => (
              <Link href={`/tools/${tool.slug}`} key={tool.slug} className="recent-chip">
                <span className={`tool-icon-xs tone-${tool.color}`}>
                  <Icon name={tool.icon} size={13} />
                </span>
                <span>{tool.title[lang]}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div
        className="category-row"
        role="tablist"
        aria-label={tr(lang, "Категории", "Categories", "Kategoriyalar")}
      >
        {CATEGORIES.map((cat) => {
          const count = cat.id === "all" ? TOOLS.length : TOOLS.filter((t) => t.category === cat.id).length;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={category === cat.id}
              className={`category-tab ${category === cat.id ? "active" : ""}`}
              onClick={() => setCategory(cat.id)}
            >
              <Icon name={cat.icon} size={15} />
              <span>{cat.title[lang]}</span>
              <span className="cat-count">{count}</span>
            </button>
          );
        })}
      </div>

      {showGrouped ? (
        <div className="grouped-catalog">
          <section className="catalog-group">
            <div className="catalog-group-header">
              <h2>
                <Icon name="sparkles" size={16} />
                {tr(lang, "Популярные", "Quick access", "Ommabop")}
              </h2>
            </div>
            <div className="tool-grid">{TOOLS.filter((t) => t.popular).map(renderCard)}</div>
          </section>

          {CATEGORIES.filter((c) => c.id !== "all").map((cat) => {
            const catTools = TOOLS.filter((t) => t.category === cat.id);
            return (
              <section className="catalog-group" key={cat.id}>
                <div className="catalog-group-header">
                  <h2>
                    <Icon name={cat.icon} size={16} />
                    {cat.title[lang]}
                  </h2>
                  <span>{catTools.length}</span>
                </div>
                <div className="tool-grid">{catTools.map(renderCard)}</div>
              </section>
            );
          })}
        </div>
      ) : filtered.length > 0 ? (
        <section className="catalog-group">
          <div className="catalog-group-header">
            <h2>
              {normalizedQuery
                ? tr(lang, `Найдено: ${filtered.length}`, `${filtered.length} found`, `Topildi: ${filtered.length}`)
                : CATEGORIES.find((c) => c.id === category)?.title[lang]}
            </h2>
          </div>
          <div className="tool-grid">{filtered.map(renderCard)}</div>
        </section>
      ) : (
        <div className="empty-search">
          <Icon name="search" size={32} />
          <h3>{tr(lang, "Ничего не нашлось", "No matching tools", "Hech narsa topilmadi")}</h3>
          <p>
            {tr(
              lang,
              "Попробуйте другой запрос или сбросьте фильтр категорий.",
              "Try another search term or clear the category filter.",
              "Boshqa so'z bilan qidiring yoki kategoriya filtrini tozalang."
            )}
          </p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setCategory("all");
              setQuery("");
            }}
          >
            {tr(lang, "Показать все инструменты", "Show all tools", "Barcha vositalarni ko'rsatish")}
          </button>
        </div>
      )}
    </div>
  );
}
