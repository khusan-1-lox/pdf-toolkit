"use client";

import { useState } from "react";
import { resolveLang, tr } from "@/lib/i18n-helper";
import Icon from "../Icon";
import type { EditorSettings, EditorTool } from "./types";

const COLOR_SWATCHES = ["#1f2333", "#dc2626", "#2563eb", "#059669", "#facc15", "#000000"];

export function EditorRibbon({
  locale,
  tool,
  settings,
  redacting,
  onSelectTool,
  onChangeSettings,
  onToggleFindReplace,
  onRedactPhrase,
}: {
  locale: string;
  tool: EditorTool;
  settings: EditorSettings;
  redacting: boolean;
  onSelectTool: (tool: EditorTool) => void;
  onChangeSettings: (patch: Partial<EditorSettings>) => void;
  onToggleFindReplace: () => void;
  onRedactPhrase: (phrase: string) => void;
}) {
  const lang = resolveLang(locale);
  const t = (ru: string, en: string, uz: string) => tr(lang, ru, en, uz);
  const [redactPhrase, setRedactPhrase] = useState("");

  const tools: { id: EditorTool; icon: string; label: string; tip: string }[] = [
    { id: "select", icon: "pointer", label: t("Курсор", "Select", "Kursor"), tip: t("Выделение текста", "Select text", "Matn tanlash") },
    { id: "edit-text", icon: "pencil", label: t("Правка", "Edit text", "Tahrirlash"), tip: t("Редактировать текст в PDF", "Edit existing text in PDF", "PDF ichidagi matnni tahrirlash") },
    { id: "add-text", icon: "type", label: t("Текст", "Text", "Matn"), tip: t("Добавить новый текст", "Add new text", "Yangi matn qo'shish") },
    { id: "redact", icon: "redact", label: t("Цензура", "Redact", "Senzura"), tip: t("Физически скрыть текст/область", "Permanently redact area", "Matn/hududni butunlay o'chirish") },
    { id: "highlight", icon: "highlighter", label: t("Маркер", "Highlight", "Marker"), tip: t("Выделить цветом", "Highlight area", "Rang bilan ajratish") },
    { id: "underline", icon: "underline", label: t("Линия", "Underline", "Chiziq"), tip: t("Подчеркнуть", "Underline", "Tagiga chizish") },
    { id: "note", icon: "comment", label: t("Заметка", "Note", "Izoh"), tip: t("Оставить комментарий", "Add sticky note", "Izoh qoldirish") },
    { id: "stamp", icon: "stamp", label: t("Штамп", "Stamp", "Shtamp"), tip: t("Поставить штамп", "Place stamp", "Shtamp qo'yish") },
    { id: "arrow", icon: "arrow-up-right", label: t("Стрелка", "Arrow", "Strelka"), tip: t("Нарисовать стрелку", "Draw arrow", "Strelka chizish") },
    { id: "freehand", icon: "pen", label: t("Перо", "Draw", "Chizish"), tip: t("Свободное рисование", "Freehand drawing", "Erkin chizish") },
  ];

  const stampPresets =
    lang === "ru"
      ? ["УТВЕРЖДЕНО", "ЧЕРНОВИК", "КОНФИДЕНЦИАЛЬНО", "ПРОВЕРЕНО", "ФИНАЛ"]
      : lang === "uz"
      ? ["TASDIQLANGAN", "QORALAMA", "MAXFIY", "TEKSHIRILDI", "YAKUNIY"]
      : ["APPROVED", "DRAFT", "CONFIDENTIAL", "REVIEWED", "FINAL"];

  const showColor = !["select", "note"].includes(tool);
  const showFontSize = tool === "add-text" || tool === "edit-text";
  const showStroke = tool === "arrow" || tool === "freehand" || tool === "underline";

  return (
    <div className="wb-ribbon" role="toolbar" aria-label={t("Панель редактирования PDF", "PDF editing toolbar", "PDF tahrirlash paneli")}>
      <div className="wb-ribbon-tools">
        {tools.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`wb-ribbon-btn ${tool === item.id ? "active" : ""} ${item.id === "redact" ? "redact-accent" : ""}`}
            onClick={() => onSelectTool(item.id)}
            title={item.tip}
            aria-pressed={tool === item.id}
          >
            <Icon name={item.icon} size={14} />
            <span>{item.label}</span>
          </button>
        ))}

        <span className="wb-ribbon-sep" aria-hidden="true" />

        <button
          type="button"
          className="wb-ribbon-btn"
          onClick={onToggleFindReplace}
          title={t("Найти и заменить (Ctrl+H)", "Find & Replace (Ctrl+H)", "Topish va almashtirish (Ctrl+H)")}
        >
          <Icon name="replace" size={14} />
          <span>{t("Замена", "Replace", "Almashtirish")}</span>
        </button>
      </div>

      <div className="wb-ribbon-opts">
        {showColor && (
          <div className="wb-color-group" aria-label={t("Цвет", "Color", "Rang")}>
            {COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                className={`wb-swatch ${settings.color.toLowerCase() === hex ? "active" : ""}`}
                style={{ background: hex }}
                onClick={() => onChangeSettings({ color: hex })}
                aria-label={hex}
              />
            ))}
            <input
              type="color"
              className="wb-color-picker"
              value={settings.color}
              onChange={(e) => onChangeSettings({ color: e.target.value })}
              title={t("Свой цвет", "Custom color", "Boshqa rang")}
            />
          </div>
        )}

        {showFontSize && (
          <label className="wb-inline-ctrl">
            <span>{t("Кегль", "Size", "O'lcham")}</span>
            <input
              type="number"
              min={6}
              max={120}
              value={settings.fontSize}
              onChange={(e) =>
                onChangeSettings({ fontSize: Math.max(6, Math.min(120, Number(e.target.value) || 14)) })
              }
            />
          </label>
        )}

        {showStroke && (
          <label className="wb-inline-ctrl">
            <span>{t("Толщ.", "Width", "Qalinlik")}</span>
            <select
              value={String(settings.lineWidth)}
              onChange={(e) => onChangeSettings({ lineWidth: Number(e.target.value) || 2.5 })}
            >
              <option value="1.5">1.5px</option>
              <option value="2.5">2.5px</option>
              <option value="4">4px</option>
              <option value="6">6px</option>
            </select>
          </label>
        )}

        {tool === "stamp" && (
          <div className="wb-stamp-opts">
            <select
              value={stampPresets.includes(settings.stampText) ? settings.stampText : "__custom__"}
              onChange={(e) => {
                if (e.target.value !== "__custom__") onChangeSettings({ stampText: e.target.value });
              }}
              aria-label={t("Шаблон штампа", "Stamp preset", "Shtamp shabloni")}
            >
              {stampPresets.map((preset) => (
                <option key={preset} value={preset}>
                  {preset}
                </option>
              ))}
              {!stampPresets.includes(settings.stampText) && (
                <option value="__custom__">{t("Свой", "Custom", "Maxsus")}</option>
              )}
            </select>
            <input
              className="wb-ribbon-input"
              value={settings.stampText}
              onChange={(e) => onChangeSettings({ stampText: e.target.value })}
              maxLength={40}
              placeholder={t("Текст штампа", "Stamp text", "Shtamp matni")}
            />
          </div>
        )}

        {tool === "redact" && (
          <form
            className="wb-redact-form"
            onSubmit={(e) => {
              e.preventDefault();
              const clean = redactPhrase.trim();
              if (!clean) return;
              onRedactPhrase(clean);
              setRedactPhrase("");
            }}
          >
            <input
              className="wb-ribbon-input"
              value={redactPhrase}
              onChange={(e) => setRedactPhrase(e.target.value)}
              placeholder={t("Скрыть фразу во всём PDF…", "Redact phrase across PDF…", "PDF bo'ylab iborani yashirish…")}
            />
            <button type="submit" className="btn wb-redact-btn" disabled={!redactPhrase.trim() || redacting}>
              {redacting ? "…" : t("Скрыть", "Redact", "Yashirish")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
