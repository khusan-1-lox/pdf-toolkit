"use client";

import { useEffect, useMemo, useState } from "react";
import type {
  FormFieldInfo,
  PageSlot,
  PdfInspectResult,
  PdfMetadataFields,
  WorkbenchOp,
} from "@/lib/workbench-api";
import { resolveLang, tr } from "@/lib/i18n-helper";
import Icon from "../Icon";
import { formatBytes, type InspectorTab } from "./types";

const PT_TO_MM = 0.352778;

export function InspectorPanel({
  locale,
  fileName,
  fileSize,
  pages,
  inspect,
  loading,
  error,
  ops,
  formFields,
  formLoading,
  formValues,
  activeTab,
  onChangeTab,
  onSaveMetadata,
  onJumpToDisplayPage,
  onDeleteOp,
  onChangeFormValue,
  onSaveForms,
  onClose,
}: {
  locale: string;
  fileName: string;
  fileSize: number;
  pages: PageSlot[];
  inspect: PdfInspectResult | null;
  loading: boolean;
  error: string;
  ops: WorkbenchOp[];
  formFields: FormFieldInfo[] | null;
  formLoading: boolean;
  formValues: Record<string, string | boolean>;
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  onSaveMetadata: (
    meta: Pick<PdfMetadataFields, "title" | "author" | "subject" | "keywords">
  ) => Promise<void>;
  onJumpToDisplayPage: (page: number) => void;
  onDeleteOp: (id: string) => void;
  onChangeFormValue: (name: string, value: string | boolean) => void;
  onSaveForms: () => Promise<void>;
  onClose: () => void;
}) {
  const lang = resolveLang(locale);
  const t = (ru: string, en: string, uz: string) => tr(lang, ru, en, uz);

  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [subject, setSubject] = useState("");
  const [keywords, setKeywords] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);
  const [savingForms, setSavingForms] = useState(false);
  const [commentFilter, setCommentFilter] = useState<"all" | "notes" | "edits" | "redactions">("all");

  useEffect(() => {
    setTitle(inspect?.metadata.title || "");
    setAuthor(inspect?.metadata.author || "");
    setSubject(inspect?.metadata.subject || "");
    setKeywords(inspect?.metadata.keywords || "");
  }, [inspect?.metadata.title, inspect?.metadata.author, inspect?.metadata.subject, inspect?.metadata.keywords]);

  const slotToDisplayPage = useMemo(() => {
    const map = new Map<string, number>();
    pages.forEach((p, idx) => map.set(p.id, idx + 1));
    return map;
  }, [pages]);

  const sourceToDisplayPage = useMemo(() => {
    const map = new Map<number, number>();
    pages.forEach((p, idx) => {
      if (!map.has(p.sourcePage)) map.set(p.sourcePage, idx + 1);
    });
    return map;
  }, [pages]);

  const existingAnnots = inspect?.annotations || [];
  const totalCommentCount = existingAnnots.length + ops.length;
  const formCount = formFields ? formFields.length : inspect?.formFieldCount || 0;

  const opLabel = (type: WorkbenchOp["type"]) => {
    switch (type) {
      case "edit_text":
        return t("Правка текста", "Text edit", "Matn tahriri");
      case "add_text":
        return t("Новый текст", "Added text", "Yangi matn");
      case "redact_rect":
        return t("Цензура", "Redaction", "Senzura");
      case "highlight":
        return t("Маркер", "Highlight", "Marker");
      case "underline":
        return t("Подчёркивание", "Underline", "Tag chiziq");
      case "note":
        return t("Заметка", "Note", "Izoh");
      case "stamp":
        return t("Штамп", "Stamp", "Shtamp");
      case "arrow":
        return t("Стрелка", "Arrow", "Strelka");
      case "freehand":
        return t("Рисунок", "Drawing", "Chizma");
    }
  };

  const opSnippet = (op: WorkbenchOp) => {
    if ("text" in op && op.text) return op.text;
    if (op.type === "redact_rect") return t("Область скрытия", "Redacted area", "Yashirilgan hudud");
    if (op.type === "highlight") return t("Выделение цветом", "Highlighted region", "Rangli belgi");
    if (op.type === "underline") return t("Линия подчёркивания", "Underlined region", "Tagiga chizilgan");
    if (op.type === "arrow") return t("Стрелка", "Arrow annotation", "Strelka");
    return t("Свободный штрих", "Freehand stroke", "Erkin chiziq");
  };

  const filteredOps = ops.filter((op) => {
    if (commentFilter === "all") return true;
    if (commentFilter === "notes") return op.type === "note" || op.type === "highlight" || op.type === "underline" || op.type === "stamp";
    if (commentFilter === "edits") return op.type === "edit_text" || op.type === "add_text" || op.type === "arrow" || op.type === "freehand";
    return op.type === "redact_rect";
  });

  const filteredExisting = commentFilter === "all" || commentFilter === "notes" ? existingAnnots : [];

  const handleMetaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMeta(true);
    try {
      await onSaveMetadata({ title, author, subject, keywords });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleFormsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingForms(true);
    try {
      await onSaveForms();
    } finally {
      setSavingForms(false);
    }
  };

  const permRows: { key: keyof NonNullable<PdfInspectResult["permissions"]>; label: string }[] = [
    { key: "print", label: t("Печать", "Print", "Chop etish") },
    { key: "printHq", label: t("Высокое качество печати", "High-quality print", "Yuqori sifatli chop") },
    { key: "copy", label: t("Копирование текста", "Copy text", "Matn nusxalash") },
    { key: "modify", label: t("Изменение документа", "Modify document", "Hujjatni o'zgartirish") },
    { key: "annotate", label: t("Комментарии и правки", "Annotate", "Izoh va belgilar") },
    { key: "form", label: t("Заполнение форм", "Fill forms", "Formalarni to'ldirish") },
    { key: "assemble", label: t("Сборка страниц", "Assemble pages", "Sahifalarni yig'ish") },
    { key: "accessibility", label: t("Чтение с экрана", "Accessibility", "Ekran o'quvchisi") },
  ];

  const groupedForms = useMemo(() => {
    const groups = new Map<number, FormFieldInfo[]>();
    (formFields || []).forEach((f) => {
      const list = groups.get(f.page) || [];
      list.push(f);
      groups.set(f.page, list);
    });
    return Array.from(groups.entries()).sort((a, b) => a[0] - b[0]);
  }, [formFields]);

  return (
    <aside className="wb-inspector" aria-label={t("Свойства документа", "Document inspector", "Hujjat xususiyatlari")}>
      <div className="wb-inspector-head">
        <strong>{t("Инспектор", "Inspector", "Inspektor")}</strong>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label={t("Закрыть инспектор", "Close inspector", "Inspektorni yopish")}
        >
          <Icon name="close" size={15} />
        </button>
      </div>

      <div className="wb-sidebar-tabs wb-inspector-tabs-5" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "info"}
          className={activeTab === "info" ? "active" : ""}
          onClick={() => onChangeTab("info")}
          title={t("Свойства", "Info", "Ma'lumot")}
        >
          <Icon name="info" size={14} />
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "comments"}
          className={activeTab === "comments" ? "active" : ""}
          onClick={() => onChangeTab("comments")}
          title={t("Комментарии и правки", "Comments & Edits", "Izoh va o'zgarishlar")}
        >
          <Icon name="comment" size={14} />
          {totalCommentCount > 0 && <em className="wb-tab-badge">{totalCommentCount}</em>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "forms"}
          className={activeTab === "forms" ? "active" : ""}
          onClick={() => onChangeTab("forms")}
          title={t("Формы", "Forms", "Formalar")}
        >
          <Icon name="form" size={14} />
          {formCount > 0 && <em className="wb-tab-badge">{formCount}</em>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "fonts"}
          className={activeTab === "fonts" ? "active" : ""}
          onClick={() => onChangeTab("fonts")}
          title={t("Шрифты", "Fonts", "Shriftlar")}
        >
          <Icon name="fonts" size={14} />
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "security"}
          className={activeTab === "security" ? "active" : ""}
          onClick={() => onChangeTab("security")}
          title={t("Защита", "Security", "Himoya")}
        >
          <Icon name="shield" size={14} />
        </button>
      </div>

      <div className="wb-panel-scroll wb-inspector-body">
        {loading && !inspect ? (
          <p className="reader-outline-empty">
            {t("Анализ документа…", "Inspecting document…", "Hujjat tahlil qilinmoqda…")}
          </p>
        ) : error && !inspect ? (
          <p className="reader-outline-empty">{error}</p>
        ) : null}

        {activeTab === "info" && (
          <>
            <dl className="wb-meta-grid">
              <dt>{t("Файл", "File", "Fayl")}</dt>
              <dd title={fileName}>{fileName}</dd>
              <dt>{t("Размер", "Size", "Hajmi")}</dt>
              <dd>{formatBytes(inspect?.fileSize ?? fileSize)}</dd>
              <dt>{t("Страниц", "Pages", "Sahifalar")}</dt>
              <dd>{inspect?.pageCount ?? pages.length}</dd>
              {inspect?.pdfVersion && (
                <>
                  <dt>{t("Версия", "Version", "Versiya")}</dt>
                  <dd>{inspect.pdfVersion}</dd>
                </>
              )}
              {inspect?.pageSize && (
                <>
                  <dt>{t("Формат", "Page size", "O'lchami")}</dt>
                  <dd>
                    {Math.round(inspect.pageSize.widthPt * PT_TO_MM)} ×{" "}
                    {Math.round(inspect.pageSize.heightPt * PT_TO_MM)} mm
                    <small>
                      {" "}
                      ({inspect.pageSize.widthPt} × {inspect.pageSize.heightPt} pt)
                    </small>
                  </dd>
                </>
              )}
              {inspect && (
                <>
                  <dt>{t("Поля форм", "Form fields", "Forma maydonlari")}</dt>
                  <dd>{inspect.formFieldCount}</dd>
                </>
              )}
              {inspect?.metadata.creator && (
                <>
                  <dt>{t("Создатель", "Creator", "Yaratuvchi")}</dt>
                  <dd>{inspect.metadata.creator}</dd>
                </>
              )}
              {inspect?.metadata.producer && (
                <>
                  <dt>{t("Генератор", "Producer", "Generator")}</dt>
                  <dd>{inspect.metadata.producer}</dd>
                </>
              )}
            </dl>

            {inspect && (
              <form className="wb-props-form" onSubmit={handleMetaSubmit}>
                <h4>{t("Редактировать метаданные", "Edit metadata", "Metama'lumotlarni tahrirlash")}</h4>
                <label>
                  <span>{t("Заголовок", "Title", "Sarlavha")}</span>
                  <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={1000} />
                </label>
                <label>
                  <span>{t("Автор", "Author", "Muallif")}</span>
                  <input value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={1000} />
                </label>
                <label>
                  <span>{t("Тема", "Subject", "Mavzu")}</span>
                  <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={2000} />
                </label>
                <label>
                  <span>{t("Ключевые слова", "Keywords", "Kalit so'zlar")}</span>
                  <input value={keywords} onChange={(e) => setKeywords(e.target.value)} maxLength={2000} />
                </label>
                <button type="submit" className="btn btn-primary wb-save-meta-btn" disabled={savingMeta}>
                  <Icon name={savingMeta ? "loader" : "save"} size={14} />
                  <span>
                    {savingMeta
                      ? t("Сохраняем…", "Saving…", "Saqlanmoqda…")
                      : t("Применить и сохранить", "Apply & Save", "Qo'llash va saqlash")}
                  </span>
                </button>
              </form>
            )}
          </>
        )}

        {activeTab === "comments" && (
          <div className="wb-comments-pane">
            <div className="wb-filter-pills">
              {(
                [
                  ["all", t("Все", "All", "Barchasi")],
                  ["notes", t("Заметки", "Notes", "Izohlar")],
                  ["edits", t("Правки", "Edits", "Tahrir")],
                  ["redactions", t("Цензура", "Redact", "Senzura")],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={commentFilter === key ? "active" : ""}
                  onClick={() => setCommentFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {filteredOps.length === 0 && filteredExisting.length === 0 ? (
              <p className="reader-outline-empty">
                {t(
                  "Нет комментариев или правок. Откройте «Редактировать» на верхней панели.",
                  "No comments or edits yet. Click Edit in the toolbar to add some.",
                  "Hozircha izoh yoki tahrir yo'q. Yuqoridagi Tahrirlash tugmasini bosing."
                )}
              </p>
            ) : (
              <div className="wb-comment-list">
                {filteredOps.map((op) => {
                  const displayPage = slotToDisplayPage.get(op.slotId) ?? 1;
                  return (
                    <div
                      key={op.id}
                      className={`wb-comment-card pending ${op.type === "redact_rect" ? "redact" : ""}`}
                      onClick={() => onJumpToDisplayPage(displayPage)}
                    >
                      <div className="wb-comment-head">
                        <span className="wb-comment-type">{opLabel(op.type)}</span>
                        <span className="wb-chip muted">
                          {t("стр.", "p.", "s.")} {displayPage}
                        </span>
                        <button
                          type="button"
                          className="wb-mini-btn danger"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteOp(op.id);
                          }}
                          title={t("Удалить", "Delete", "O'chirish")}
                        >
                          <Icon name="trash" size={12} />
                        </button>
                      </div>
                      <p>{opSnippet(op)}</p>
                      <small className="wb-unsaved-tag">
                        {t("Не сохранено", "Unsaved", "Saqlanmagan")}
                      </small>
                    </div>
                  );
                })}

                {filteredExisting.map((annot) => {
                  const displayPage = sourceToDisplayPage.get(annot.page) ?? annot.page;
                  return (
                    <div
                      key={annot.id}
                      className="wb-comment-card"
                      onClick={() => onJumpToDisplayPage(displayPage)}
                    >
                      <div className="wb-comment-head">
                        <span className="wb-comment-type">{annot.type}</span>
                        <span className="wb-chip muted">
                          {t("стр.", "p.", "s.")} {displayPage}
                        </span>
                      </div>
                      {annot.author && <small className="wb-comment-author">{annot.author}</small>}
                      <p>{annot.content || t("Без текста", "No text", "Matnsiz")}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === "forms" && (
          <div className="wb-forms-pane">
            {inspect?.isEncrypted ? (
              <p className="reader-outline-empty">
                {t(
                  "Редактирование форм недоступно для зашифрованного PDF.",
                  "Form editing is unavailable for encrypted PDFs.",
                  "Shifrlangan PDF da formalarni tahrirlab bo'lmaydi."
                )}
              </p>
            ) : formLoading ? (
              <p className="reader-outline-empty">
                {t("Загрузка полей формы…", "Loading form fields…", "Forma maydonlari yuklanmoqda…")}
              </p>
            ) : !formFields || formFields.length === 0 ? (
              <p className="reader-outline-empty">
                {t(
                  "В этом PDF нет интерактивных полей формы.",
                  "This PDF has no interactive form fields.",
                  "Ushbu PDF da interaktiv forma maydonlari yo'q."
                )}
              </p>
            ) : (
              <form className="wb-forms-form" onSubmit={handleFormsSubmit}>
                {groupedForms.map(([pg, fields]) => (
                  <div key={pg} className="wb-form-group">
                    <button
                      type="button"
                      className="wb-form-group-head"
                      onClick={() => onJumpToDisplayPage(sourceToDisplayPage.get(pg) ?? pg)}
                    >
                      {t(`Страница ${pg}`, `Page ${pg}`, `${pg}-sahifa`)}
                    </button>
                    {fields.map((field) => {
                      const val = formValues[field.name];
                      const typeLower = field.type.toLowerCase();
                      if (typeLower.includes("check")) {
                        const checked =
                          typeof val === "boolean" ? val : Boolean(field.checked);
                        return (
                          <label key={field.name} className="wb-form-check">
                            <input
                              type="checkbox"
                              disabled={field.readonly}
                              checked={checked}
                              onChange={(e) => onChangeFormValue(field.name, e.target.checked)}
                            />
                            <span>{field.name}</span>
                          </label>
                        );
                      }
                      if (field.choices && field.choices.length > 0) {
                        const currentVal =
                          typeof val === "string" ? val : String(field.value ?? "");
                        return (
                          <label key={field.name} className="wb-form-field">
                            <span>{field.name}</span>
                            <select
                              disabled={field.readonly}
                              value={currentVal}
                              onChange={(e) => onChangeFormValue(field.name, e.target.value)}
                            >
                              {field.choices.map((c, idx) => {
                                const cv = typeof c === "string" ? c : c.value;
                                const cl = typeof c === "string" ? c : c.label;
                                return (
                                  <option key={`${cv}-${idx}`} value={cv}>
                                    {cl}
                                  </option>
                                );
                              })}
                            </select>
                          </label>
                        );
                      }
                      const strVal =
                        typeof val === "string" ? val : String(field.value ?? "");
                      return (
                        <label key={field.name} className="wb-form-field">
                          <span>{field.name}</span>
                          <input
                            disabled={field.readonly}
                            value={strVal}
                            onChange={(e) => onChangeFormValue(field.name, e.target.value)}
                          />
                        </label>
                      );
                    })}
                  </div>
                ))}
                <button type="submit" className="btn btn-primary wb-save-meta-btn" disabled={savingForms}>
                  <Icon name={savingForms ? "loader" : "save"} size={14} />
                  <span>
                    {savingForms
                      ? t("Сохраняем формы…", "Saving forms…", "Formalar saqlanmoqda…")
                      : t("Сохранить формы", "Apply & Save Forms", "Formalarni saqlash")}
                  </span>
                </button>
              </form>
            )}
          </div>
        )}

        {activeTab === "fonts" && inspect && (
          <div className="wb-fonts-list">
            {inspect.fonts.length === 0 ? (
              <p className="reader-outline-empty">
                {t("Встроенные шрифты не найдены.", "No fonts detected.", "Shriftlar topilmadi.")}
              </p>
            ) : (
              inspect.fonts.map((font, idx) => (
                <div key={`${font.name}-${idx}`} className="wb-font-row">
                  <div className="wb-font-info">
                    <strong title={font.name}>{font.name}</strong>
                    <span>
                      {font.type || "—"}
                      {font.encoding ? ` · ${font.encoding}` : ""}
                    </span>
                  </div>
                  <span className={`wb-chip ${font.embedded ? "ok" : "muted"}`}>
                    {font.embedded
                      ? t("Встроен", "Embedded", "Ichida")
                      : t("Внешний", "External", "Tashqi")}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === "security" && inspect && (
          <div className="wb-security-section">
            <div className="wb-sec-summary">
              <Icon name={inspect.isEncrypted ? "lock" : "unlock"} size={16} />
              <div>
                <strong>
                  {inspect.isEncrypted
                    ? t("Документ зашифрован", "Encrypted document", "Shifrlangan hujjat")
                    : t("Без шифрования", "Unencrypted", "Shifrlanmagan")}
                </strong>
                {inspect.encryption && <span>{inspect.encryption}</span>}
              </div>
            </div>

            <h4>{t("Разрешения", "Permissions", "Ruxsatlar")}</h4>
            <div className="wb-perm-grid">
              {permRows.map(({ key, label }) => {
                const allowed = inspect.permissions[key];
                return (
                  <div key={key} className={`wb-perm-row ${allowed ? "ok" : "denied"}`}>
                    <span>{label}</span>
                    <em className={`wb-chip ${allowed ? "ok" : "denied"}`}>
                      {allowed
                        ? t("Да", "Allowed", "Ruxsat")
                        : t("Нет", "Restricted", "Taqiq")}
                    </em>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
