"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "@/navigation";
import { TOOLS, WORKFLOW_TOOL } from "@/lib/tools";
import { resolveLang, tr } from "@/lib/i18n-helper";
import { useApp } from "./Providers";
import Icon from "./Icon";

const ALL_TOOLS = [WORKFLOW_TOOL, ...TOOLS];

export function CommandPalette() {
  const lang = resolveLang(useLocale());
  const router = useRouter();
  const { commandOpen, setCommandOpen, recentTools } = useApp();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      const recent = recentTools
        .map((slug) => ALL_TOOLS.find((t) => t.slug === slug))
        .filter((t): t is (typeof ALL_TOOLS)[number] => Boolean(t));
      const rest = ALL_TOOLS.filter((t) => !recentTools.includes(t.slug));
      return [...recent, ...rest];
    }
    return ALL_TOOLS.filter((t) =>
      `${t.title.ru} ${t.title.en} ${t.title.uz} ${t.description.ru} ${t.description.en} ${t.description.uz} ${t.slug}`
        .toLowerCase()
        .includes(q)
    );
  }, [query, recentTools]);

  useEffect(() => {
    if (commandOpen) {
      setQuery("");
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [commandOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!commandOpen) return null;

  const select = (slug: string) => {
    setCommandOpen(false);
    router.push(`/tools/${slug}`);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setCommandOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === "Enter" && items[activeIndex]) {
      e.preventDefault();
      select(items[activeIndex].slug);
    }
  };

  return (
    <div
      className="cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, "Быстрый поиск инструментов", "Quick tool switcher", "Tezkor qidiruv")}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setCommandOpen(false);
      }}
    >
      <div className="cmd-dialog" onKeyDown={onKeyDown}>
        <div className="cmd-input-wrap">
          <Icon name="search" size={18} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr(lang, "Перейти к инструменту…", "Jump to a tool…", "Vositaga o'tish…")}
            aria-label={tr(lang, "Поиск инструментов", "Search tools", "Vositalarni qidirish")}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="cmd-list" role="listbox">
          {items.length === 0 ? (
            <div className="cmd-empty">
              {tr(lang, "Инструмент не найден", "No matching tool found", "Mos vosita topilmadi")}
            </div>
          ) : (
            items.map((tool, index) => {
              const isRecent = !query && recentTools.includes(tool.slug);
              return (
                <button
                  key={tool.slug}
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  className={`cmd-item ${index === activeIndex ? "active" : ""}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => select(tool.slug)}
                >
                  <span className={`tool-icon-sm tone-${tool.color}`}>
                    <Icon name={tool.icon} size={16} />
                  </span>
                  <span className="cmd-item-text">
                    <strong>{tool.title[lang]}</strong>
                    <small>{tool.description[lang]}</small>
                  </span>
                  {isRecent && <span className="cmd-tag">{tr(lang, "Недавнее", "Recent", "So'nggi")}</span>}
                </button>
              );
            })
          )}
        </div>
        <div className="cmd-footer">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> {tr(lang, "выбор", "navigate", "tanlash")}
          </span>
          <span>
            <kbd>Enter</kbd> {tr(lang, "открыть", "open", "ochish")}
          </span>
          <span>
            <kbd>Ctrl</kbd>+<kbd>K</kbd> {tr(lang, "поиск", "toggle", "qidiruv")}
          </span>
        </div>
      </div>
    </div>
  );
}
