"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { PreviewPage, previewPdf, responseError } from "@/lib/api";
import { openPdfDocument, type PDFDocumentProxy } from "@/lib/pdfjs";
import { resolveLang, tr } from "@/lib/i18n-helper";

export type EditItem = {
  type: string;
  page: number;
  unit: "normalized";
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  width?: number;
  height?: number;
  text?: string;
  fontSize?: number;
  color?: string;
  fill?: string;
  opacity?: number;
  lineWidth?: number;
  points?: number[][];
  name?: string;
  value?: string;
  choices?: string[];
};

type FormChoice = string | { value: string; label: string };
type FormField = {
  page: number;
  name: string;
  type: string;
  value: string;
  readonly: boolean;
  checked?: boolean;
  choices?: FormChoice[];
};

type Props = {
  locale: string;
  file: File;
  pages: PreviewPage[];
  forms: boolean;
  items: EditItem[];
  onItems: (items: EditItem[]) => void;
  values: Record<string, string | boolean>;
  onValues: (values: Record<string, string | boolean>) => void;
  image?: File;
  onImage: (file: File) => void;
};

const ZOOMS = [0.75, 1, 1.25, 1.5, 2];

export function DocumentEditor({
  locale,
  file,
  pages,
  forms,
  items,
  onItems,
  values,
  onValues,
  image,
  onImage,
}: Props) {
  const lang = resolveLang(locale);
  const t = (ru: string, en: string, uz: string) => tr(lang, ru, en, uz);

  const [pageIndex, setPageIndex] = useState(0);
  const [mode, setMode] = useState<string>("text");
  const [text, setText] = useState("");
  const [choicesText, setChoicesText] = useState("");
  const [color, setColor] = useState("#1f2333");
  const [sizeInput, setSizeInput] = useState("18");
  const [strokeWidth, setStrokeWidth] = useState(2.5);
  const [fill, setFill] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [draft, setDraft] = useState<EditItem | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [redoStack, setRedoStack] = useState<EditItem[][]>([]);
  const [fields, setFields] = useState<FormField[]>([]);
  const [formError, setFormError] = useState("");
  const [inspecting, setInspecting] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [hiResThumbs, setHiResThumbs] = useState<Record<number, string>>({});
  const [pdfProxy, setPdfProxy] = useState<PDFDocumentProxy | null>(null);
  const [pdfCanvasReady, setPdfCanvasReady] = useState(false);
  const [hintError, setHintError] = useState("");

  const start = useRef<number[] | null>(null);
  const dragAction = useRef<{
    kind: "move" | "resize";
    index: number;
    origin: number[];
    origItem: EditItem;
  } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);

  const safePages = pages.length > 0 ? pages : [];
  const current = safePages[Math.min(pageIndex, Math.max(0, safePages.length - 1))];
  const pageNum = (current?.page ?? 0) + 1;
  const width = current?.width || 595;
  const height = current?.height || 842;
  const parsedSize = Math.max(6, Math.min(144, Number(sizeInput) || 18));

  const commitItems = (next: EditItem[]) => {
    setRedoStack([]);
    onItems(next);
  };

  const undo = () => {
    if (!items.length) return;
    setRedoStack((prev) => [items, ...prev]);
    onItems(items.slice(0, -1));
    setSelectedIdx(null);
  };

  const redo = () => {
    if (!redoStack.length) return;
    const [restored, ...rest] = redoStack;
    setRedoStack(rest);
    onItems(restored);
  };

  // Load PDF.js document once for crisp vector page rendering
  useEffect(() => {
    let cancelled = false;
    let instance: PDFDocumentProxy | null = null;
    openPdfDocument(file)
      .then((doc) => {
        if (cancelled) {
          doc.destroy().catch(() => {});
          return;
        }
        instance = doc;
        setPdfProxy(doc);
      })
      .catch(() => {
        setPdfProxy(null);
      });
    return () => {
      cancelled = true;
      instance?.destroy().catch(() => {});
    };
  }, [file]);

  // Render active page via PDF.js at sharp HiDPI resolution
  useEffect(() => {
    if (!pdfProxy || !canvasRef.current) {
      setPdfCanvasReady(false);
      return;
    }
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    (async () => {
      try {
        const page = await pdfProxy.getPage(pageNum);
        if (cancelled) return;
        const vp0 = page.getViewport({ scale: 1 });
        const targetW = Math.min(1200, Math.round(595 * zoom * Math.min(window.devicePixelRatio || 1, 2)));
        const renderScale = Math.max(1, targetW / Math.max(1, vp0.width));
        const vp = page.getViewport({ scale: renderScale });
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        task = page.render({ canvasContext: ctx, viewport: vp }) as unknown as {
          cancel: () => void;
          promise: Promise<void>;
        };
        await task.promise;
        if (!cancelled) setPdfCanvasReady(true);
      } catch {
        if (!cancelled) setPdfCanvasReady(false);
      }
    })();
    return () => {
      cancelled = true;
      try {
        task?.cancel();
      } catch {
        // ignore
      }
    };
  }, [pdfProxy, pageNum, zoom]);

  // Fallback high-res thumbnail from backend if PDF.js unavailable
  useEffect(() => {
    if (pdfProxy || !current || hiResThumbs[current.page]) return;
    const chunkOffset = Math.floor(current.page / 50) * 50;
    const controller = new AbortController();
    previewPdf(file, chunkOffset, controller.signal, 1200)
      .then((res) => {
        if (controller.signal.aborted) return;
        setHiResThumbs((prev) => {
          const next = { ...prev };
          res.pages.forEach((p) => {
            if (p.thumb) next[p.page] = p.thumb;
          });
          return next;
        });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [pdfProxy, file, current, hiResThumbs]);

  useEffect(() => {
    if (!image) {
      setImageUrl("");
      return;
    }
    const url = URL.createObjectURL(image);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  useEffect(() => {
    if (!forms) return;
    const controller = new AbortController();
    setInspecting(true);
    setFormError("");
    const fd = new FormData();
    fd.append("file", file);
    fetch("/api/pdf-forms/inspect", { method: "POST", body: fd, signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw await responseError(response);
        return response.json();
      })
      .then((data) => setFields(data.fields || []))
      .catch((error) => {
        if (!controller.signal.aborted) setFormError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setInspecting(false);
      });
    return () => controller.abort();
  }, [file, forms]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target;
      const typing =
        target instanceof HTMLElement &&
        (target.matches("input,textarea,select") || target.isContentEditable);
      if (typing) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "z")
      ) {
        e.preventDefault();
        redo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedIdx !== null) {
        e.preventDefault();
        commitItems(items.filter((_, idx) => idx !== selectedIdx));
        setSelectedIdx(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const uniqueFieldName = (preferred: string): string => {
    const used = new Set([
      ...fields.map((f) => f.name),
      ...items.map((i) => i.name).filter((n): n is string => Boolean(n)),
    ]);
    const clean = preferred.trim();
    if (clean && !used.has(clean)) return clean;
    const base = clean || "field";
    let n = 1;
    while (used.has(`${base}_${n}`)) n++;
    return `${base}_${n}`;
  };

  const point = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    ];
  };

  const make = (p: number[]): EditItem => {
    if (!forms && mode === "whiteout") {
      return {
        type: "rectangle",
        page: pageNum,
        unit: "normalized",
        x: p[0],
        y: p[1],
        width: 0,
        height: 0,
        color: "#ffffff",
        fill: "#ffffff",
        lineWidth: 0.5,
      };
    }
    if (!forms && mode === "highlight") {
      return {
        type: "highlight",
        page: pageNum,
        unit: "normalized",
        x: p[0],
        y: p[1],
        width: 0,
        height: 0,
        color: color === "#1f2333" ? "#facc15" : color,
        opacity: 0.35,
      };
    }
    if (!forms && mode === "line") {
      return {
        type: "line",
        page: pageNum,
        unit: "normalized",
        x: p[0],
        y: p[1],
        x2: p[0],
        y2: p[1],
        color,
        lineWidth: strokeWidth,
      };
    }
    const base: EditItem = {
      type: mode,
      page: pageNum,
      unit: "normalized",
      x: p[0],
      y: p[1],
      color,
      fontSize: parsedSize,
      lineWidth: strokeWidth,
    };
    if (forms) {
      base.name = uniqueFieldName(text);
      if (mode === "choice") {
        base.choices = choicesText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (!base.choices.length) {
          base.choices = [t("Вариант 1", "Option 1", "Variant 1"), t("Вариант 2", "Option 2", "Variant 2")];
        }
      }
    } else {
      base.text = text;
      if (mode === "rectangle" && fill) base.fill = color;
    }
    return base;
  };

  const renderItem = (item: EditItem, idx: number, isDraft = false) => {
    const x = (item.x || 0) * width;
    const y = (item.y || 0) * height;
    const w = (item.width || 0) * width;
    const h = (item.height || 0) * height;
    const isSel = !isDraft && selectedIdx === idx;
    const canResize = isSel && ["rectangle", "highlight", "image", "text", "checkbox", "choice"].includes(item.type) && (forms || item.type !== "text");

    const resizeHandle = canResize ? (
      <rect
        data-resize-index={idx}
        x={x + w - 5}
        y={y + h - 5}
        width={10}
        height={10}
        rx={2}
        fill="#5b4ee6"
        stroke="#fff"
        strokeWidth={1.5}
        style={{ cursor: "nwse-resize" }}
      />
    ) : null;

    const outline = isSel ? (
      <rect
        x={x - 3}
        y={item.type === "text" && !forms ? y - (item.fontSize || 16) : y - 3}
        width={
          item.type === "text" && !forms
            ? Math.max(40, (item.text?.length || 1) * (item.fontSize || 16) * 0.58)
            : Math.max(12, w + 6)
        }
        height={item.type === "text" && !forms ? (item.fontSize || 16) + 8 : Math.max(12, h + 6)}
        fill="none"
        stroke="#5b4ee6"
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
    ) : null;

    if (forms) {
      return (
        <g key={isDraft ? "draft" : idx} data-item-index={isDraft ? undefined : idx} style={{ cursor: mode === "select" ? "move" : undefined }}>
          <rect x={x} y={y} width={w} height={h} fill="#5b4ee622" stroke="#5b4ee6" strokeDasharray="5 3" strokeWidth={isSel ? 2 : 1.2} />
          <text x={x + 4} y={y + 14} fontSize={11} fill="#4b3ed1">
            {item.name}
          </text>
          {item.type === "checkbox" && (
            <path d={`M ${x + 4} ${y + h / 2} l ${w / 4} ${h / 4} l ${w / 2} ${-h / 2}`} fill="none" stroke="#5b4ee6" />
          )}
          {item.type === "choice" && (
            <text x={x + Math.max(4, w - 14)} y={y + h / 2 + 4} fontSize={10} fill="#5b4ee6">
              ▾
            </text>
          )}
          {resizeHandle}
        </g>
      );
    }

    if (item.type === "text") {
      return (
        <g
          key={isDraft ? "draft" : idx}
          data-item-index={isDraft ? undefined : idx}
          style={{ cursor: mode === "select" ? "move" : undefined }}
          onDoubleClick={() => {
            if (isDraft) return;
            const nextText = window.prompt(t("Изменить текст", "Edit text", "Matnni tahrirlash"), item.text || "");
            if (nextText !== null && nextText.trim()) {
              commitItems(items.map((it, i) => (i === idx ? { ...it, text: nextText } : it)));
            }
          }}
        >
          {outline}
          <text x={x} y={y} fontSize={item.fontSize} fill={item.color} fontFamily="Arial, sans-serif">
            {item.text}
          </text>
        </g>
      );
    }

    if (item.type === "highlight") {
      return (
        <g key={isDraft ? "draft" : idx} data-item-index={isDraft ? undefined : idx} style={{ cursor: mode === "select" ? "move" : undefined }}>
          {outline}
          <rect x={x} y={y} width={w} height={h} fill={item.color || "#facc15"} fillOpacity={item.opacity ?? 0.35} stroke="none" />
          {resizeHandle}
        </g>
      );
    }

    if (item.type === "line") {
      return (
        <g key={isDraft ? "draft" : idx} data-item-index={isDraft ? undefined : idx}>
          <line
            x1={x}
            y1={y}
            x2={(item.x2 ?? item.x ?? 0) * width}
            y2={(item.y2 ?? item.y ?? 0) * height}
            stroke={item.color}
            strokeWidth={item.lineWidth || 2}
            strokeLinecap="round"
          />
        </g>
      );
    }

    if (item.type === "freehand") {
      return (
        <polyline
          key={isDraft ? "draft" : idx}
          points={item.points?.map((p) => `${p[0] * width},${p[1] * height}`).join(" ")}
          stroke={item.color}
          strokeWidth={item.lineWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      );
    }

    if (item.type === "image") {
      return (
        <g key={isDraft ? "draft" : idx} data-item-index={isDraft ? undefined : idx} style={{ cursor: mode === "select" ? "move" : undefined }}>
          {outline}
          <image href={imageUrl} x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid meet" />
          {resizeHandle}
        </g>
      );
    }

    return (
      <g key={isDraft ? "draft" : idx} data-item-index={isDraft ? undefined : idx} style={{ cursor: mode === "select" ? "move" : undefined }}>
        {outline}
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          fill={item.fill || "none"}
          stroke={item.color === "#ffffff" && item.fill === "#ffffff" ? "#cbd5e1" : item.color}
          strokeDasharray={item.color === "#ffffff" && item.fill === "#ffffff" && isDraft ? "4 3" : undefined}
          strokeWidth={item.lineWidth}
        />
        {resizeHandle}
      </g>
    );
  };

  const tools = forms
    ? [
        ["select", t("Выбор", "Select", "Tanlash"), "move"],
        ["text", t("Текстовое поле", "Text field", "Matn maydoni"), "text"],
        ["checkbox", t("Флажок", "Checkbox", "Belgi"), "check"],
        ["choice", t("Список", "Dropdown", "Ro'yxat"), "chevron-down"],
      ]
    : [
        ["select", t("Выбор", "Select", "Tanlash"), "move"],
        ["text", t("Текст", "Text", "Matn"), "text"],
        ["highlight", t("Маркер", "Highlight", "Marker"), "highlighter"],
        ["whiteout", t("Ластик", "Whiteout", "O'chirgich"), "eraser"],
        ["rectangle", t("Фигура", "Shape", "Shakl"), "square"],
        ["line", t("Линия", "Line", "Chiziq"), "minus"],
        ["freehand", t("Рисовать", "Draw", "Chizish"), "pen"],
        ["image", t("Фото", "Image", "Rasm"), "image"],
      ];

  const fallbackSrc = current ? hiResThumbs[current.page] || current.thumb : "";

  return (
    <div className="document-editor">
      {forms && (
        <div className="form-fields">
          <h3>{t("Существующие поля документа", "Existing document fields", "Hujjatdagi mavjud maydonlar")}</h3>
          {inspecting && <p role="status" className="option-note">{t("Читаем поля формы…", "Reading form fields…", "Maydonlar o'qilmoqda…")}</p>}
          {formError && <p role="alert" className="workspace-error">{formError}</p>}
          {!inspecting && !formError && fields.length === 0 && (
            <p className="option-note">
              {t(
                "В документе пока нет полей. Выберите тип поля ниже и протяните рамку на странице.",
                "No form fields yet. Pick a field type below and drag a rectangle on the page.",
                "Hujjatda hali maydonlar yo'q. Quyida maydon turini tanlang va sahifada to'rtburchak chizing."
              )}
            </p>
          )}
          {fields.map((field, fIdx) => {
            const unsupported = ["RadioButton", "Signature", "PushButton"].includes(field.type);
            const normalizedChoices = (field.choices || []).map((c) =>
              typeof c === "string" ? { value: c, label: c } : { value: c.value, label: c.label }
            );
            return (
              <label key={`${field.page}-${field.name}-${fIdx}`} className={field.type === "CheckBox" ? "check-field" : "field"}>
                <span>
                  {field.name}{" "}
                  <small>
                    · {t("стр.", "p.", "sah.")} {field.page}
                    {field.readonly ? ` · ${t("только чтение", "read-only", "faqat o'qish")}` : ""}
                    {unsupported ? ` · ${field.type}` : ""}
                  </small>
                </span>
                {field.type === "CheckBox" ? (
                  <input
                    type="checkbox"
                    disabled={field.readonly}
                    checked={Boolean(values[field.name] ?? field.checked)}
                    onChange={(e) => onValues({ ...values, [field.name]: e.target.checked })}
                  />
                ) : normalizedChoices.length > 0 ? (
                  <select
                    disabled={field.readonly}
                    value={String(values[field.name] ?? field.value ?? normalizedChoices[0].value)}
                    onChange={(e) => onValues({ ...values, [field.name]: e.target.value })}
                  >
                    {normalizedChoices.map((choice) => (
                      <option key={choice.value} value={choice.value}>
                        {choice.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    disabled={field.readonly || unsupported}
                    value={String(values[field.name] ?? field.value ?? "")}
                    onChange={(e) => onValues({ ...values, [field.name]: e.target.value })}
                    placeholder={unsupported ? t("Тип не поддерживается", "Unsupported field type", "Qo'llab-quvvatlanmaydi") : undefined}
                  />
                )}
              </label>
            );
          })}
        </div>
      )}

      <div className="editor-toolbar" role="toolbar" aria-label={t("Инструменты редактора", "Editor tools", "Tahrirlagich vositalari")}>
        <div className="editor-tool-group">
          {tools.map(([key, label, icon]) => (
            <button
              type="button"
              key={key}
              className={mode === key ? "editor-tool active" : "editor-tool"}
              aria-pressed={mode === key}
              onClick={() => {
                setMode(key);
                setHintError("");
                if (key === "highlight" && color === "#1f2333") setColor("#facc15");
                if (key !== "highlight" && color === "#facc15") setColor("#1f2333");
              }}
            >
              <Icon name={icon} size={14} />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="editor-tool-group">
          <button type="button" className="icon-button" disabled={!items.length} onClick={undo} aria-label={t("Отменить", "Undo", "Bekor qilish")} title="Ctrl+Z">
            <Icon name="undo" size={16} />
          </button>
          <button type="button" className="icon-button" disabled={!redoStack.length} onClick={redo} aria-label={t("Повторить", "Redo", "Qaytarish")} title="Ctrl+Y">
            <Icon name="redo" size={16} />
          </button>
          <button type="button" className="icon-button" disabled={zoom <= ZOOMS[0]} onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])} aria-label={t("Уменьшить масштаб", "Zoom out", "Kichiklashtirish")}>
            <Icon name="zoom-out" size={16} />
          </button>
          <span className="zoom-label">{Math.round(zoom * 100)}%</span>
          <button type="button" className="icon-button" disabled={zoom >= ZOOMS[ZOOMS.length - 1]} onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])} aria-label={t("Увеличить масштаб", "Zoom in", "Kattalashtirish")}>
            <Icon name="zoom-in" size={16} />
          </button>
        </div>
      </div>

      {mode !== "select" && mode !== "whiteout" && (
        <div className="editor-settings">
          {(forms || mode === "text") && (
            <label className="field">
              <span>{forms ? t("Название поля", "Field name", "Maydon nomi") : t("Текст для вставки", "Text to insert", "Qo'shiladigan matn")}</span>
              <input
                ref={textInputRef}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (hintError) setHintError("");
                }}
                placeholder={forms ? t("Авто или своё имя", "Auto or custom name", "Avto yoki nom") : t("Введите текст…", "Enter text…", "Matn kiriting…")}
              />
            </label>
          )}
          {forms && mode === "choice" && (
            <label className="field">
              <span>{t("Варианты (через запятую)", "Choices (comma-separated)", "Variantlar (vergul bilan)")}</span>
              <input value={choicesText} onChange={(e) => setChoicesText(e.target.value)} placeholder={t("Да, Нет, Возможно", "Yes, No, Maybe", "Ha, Yo'q")} />
            </label>
          )}
          {!forms && mode !== "image" && (
            <>
              <label className="field editor-compact-field">
                <span>{t("Цвет", "Color", "Rang")}</span>
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
              </label>
              {mode === "text" && (
                <label className="field editor-compact-field">
                  <span>{t("Размер", "Size", "Shrift")}</span>
                  <input
                    type="number"
                    min={6}
                    max={144}
                    step={1}
                    value={sizeInput}
                    onChange={(e) => setSizeInput(e.target.value)}
                    onBlur={() => setSizeInput(String(parsedSize))}
                  />
                </label>
              )}
              {["rectangle", "line", "freehand"].includes(mode) && (
                <label className="field editor-compact-field">
                  <span>{t("Толщина", "Stroke", "Qalinlik")}</span>
                  <input
                    type="number"
                    min={0.5}
                    max={20}
                    step={0.5}
                    value={strokeWidth}
                    onChange={(e) => setStrokeWidth(Math.max(0.5, Math.min(20, Number(e.target.value) || 2)))}
                  />
                </label>
              )}
              {mode === "rectangle" && (
                <label className="check-field editor-fill-check">
                  <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} />
                  <span>{t("Заливка", "Fill", "Bo'yash")}</span>
                </label>
              )}
            </>
          )}
          {!forms && mode === "image" && (
            <label className="field">
              <span>{t("Файл изображения", "Image file", "Rasm fayli")}</span>
              <input
                type="file"
                accept="image/png,image/jpeg"
                onChange={(e) => {
                  if (e.target.files?.[0]) {
                    onImage(e.target.files[0]);
                    setHintError("");
                  }
                }}
              />
            </label>
          )}
        </div>
      )}

      {hintError && (
        <p className="editor-inline-warn" role="alert">
          <Icon name="alert" size={14} />
          {hintError}
        </p>
      )}

      <p className="editor-hint">
        {mode === "select"
          ? t(
              "Перетаскивайте элементы или тяните за синий угол для изменения размера. Двойной клик по тексту — редактировать.",
              "Drag items to move or pull the corner handle to resize. Double-click text to edit.",
              "Elementlarni sudrang yoki burchagidan o'lchamini o'zgartiring. Matnni tahrirlash uchun ikki marta bosing."
            )
          : mode === "whiteout"
          ? t(
              "Протяните белую рамку поверх опечатки или лишнего текста, чтобы скрыть его.",
              "Drag a white box over a typo or unwanted text to mask it cleanly.",
              "Xato yoki keraksiz matn ustiga oq ramka tortib yopib qo'ying."
            )
          : mode === "highlight"
          ? t(
              "Протяните полупрозрачный маркер поверх нужной строки.",
              "Drag a translucent highlight over important text.",
              "Muhim matn ustidan shaffof marker torting."
            )
          : forms
          ? t("Протяните рамку на странице, чтобы создать интерактивное поле.", "Drag a rectangle to create an interactive field.", "Interaktiv maydon yaratish uchun sahifada ramka torting.")
          : mode === "text"
          ? t("Введите текст выше и кликните по странице.", "Enter text above and click on the page.", "Yuqorida matn kiriting va sahifaga bosing.")
          : mode === "freehand"
          ? t("Рисуйте прямо на странице мышью или пальцем.", "Draw directly on the page with mouse or touch.", "Sichqoncha yoki barmoq bilan sahifaga chizing.")
          : t("Протяните рамку или линию на странице.", "Drag a shape or line on the page.", "Sahifada shakl yoki chiziq torting.")}
      </p>

      <div className="editor-pagination">
        <button type="button" className="icon-button" disabled={pageIndex === 0} onClick={() => setPageIndex((i) => i - 1)} aria-label={t("Предыдущая страница", "Previous page", "Oldingi sahifa")}>
          <Icon name="chevron-left" size={16} />
        </button>
        <label>
          {t("Страница", "Page", "Sahifa")}{" "}
          <select value={pageIndex} onChange={(e) => setPageIndex(Number(e.target.value))}>
            {safePages.map((page, i) => (
              <option key={page.page} value={i}>
                {page.page + 1}
              </option>
            ))}
          </select>{" "}
          / {safePages.length}
        </label>
        <button type="button" className="icon-button" disabled={pageIndex >= safePages.length - 1} onClick={() => setPageIndex((i) => i + 1)} aria-label={t("Следующая страница", "Next page", "Keyingi sahifa")}>
          <Icon name="chevron-right" size={16} />
        </button>
      </div>

      {current && (
        <div className="editor-canvas-viewport">
          <div
            className="editor-canvas"
            style={{
              aspectRatio: `${width}/${height}`,
              width: `${Math.round(zoom * 100)}%`,
              maxWidth: `${Math.round(595 * zoom)}px`,
            }}
          >
            {pdfProxy && (
              <canvas
                ref={canvasRef}
                className="editor-pdf-canvas"
                style={{ opacity: pdfCanvasReady ? 1 : 0 }}
              />
            )}
            {(!pdfProxy || !pdfCanvasReady) && fallbackSrc && (
              <img src={fallbackSrc} alt={t("Страница PDF", "PDF page", "PDF sahifa")} draggable={false} />
            )}
            <svg
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={t("Область редактирования PDF", "PDF editing area", "PDF tahrirlash maydoni")}
              style={{ cursor: mode === "select" ? "default" : "crosshair" }}
              onPointerDown={(e) => {
                const p = point(e);
                if (mode === "select") {
                  const resizeHit = (e.target as Element).closest?.("[data-resize-index]");
                  const rStr = resizeHit?.getAttribute("data-resize-index");
                  if (rStr !== null && rStr !== undefined) {
                    const idx = Number(rStr);
                    dragAction.current = { kind: "resize", index: idx, origin: p, origItem: { ...items[idx] } };
                    e.currentTarget.setPointerCapture(e.pointerId);
                    return;
                  }
                  const hit = (e.target as Element).closest?.("[data-item-index]");
                  const idxStr = hit?.getAttribute("data-item-index");
                  if (idxStr !== null && idxStr !== undefined) {
                    const idx = Number(idxStr);
                    setSelectedIdx(idx);
                    dragAction.current = { kind: "move", index: idx, origin: p, origItem: { ...items[idx] } };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } else {
                    setSelectedIdx(null);
                  }
                  return;
                }
                if (!forms && mode === "text" && !text.trim()) {
                  setHintError(t("Сначала введите текст в поле выше.", "Enter text in the field above first.", "Avval yuqoridagi maydonga matn kiriting."));
                  textInputRef.current?.focus();
                  return;
                }
                if (mode === "image" && !image) {
                  setHintError(t("Сначала выберите файл изображения.", "Choose an image file first.", "Avval rasm faylini tanlang."));
                  return;
                }
                setHintError("");
                e.currentTarget.setPointerCapture(e.pointerId);
                if (!forms && mode === "text") {
                  commitItems([...items, make(p)]);
                  return;
                }
                start.current = p;
                setDraft({
                  ...make(p),
                  ...(mode === "freehand" ? { points: [p] } : mode === "line" ? { x2: p[0], y2: p[1] } : { width: 0, height: 0 }),
                });
              }}
              onPointerMove={(e) => {
                if (dragAction.current) {
                  const p = point(e);
                  const { kind, index, origin, origItem } = dragAction.current;
                  const dx = p[0] - origin[0];
                  const dy = p[1] - origin[1];
                  if (kind === "resize") {
                    const nextW = Math.max(0.02, Math.min(1 - (origItem.x || 0), (origItem.width || 0.05) + dx));
                    const nextH = Math.max(0.015, Math.min(1 - (origItem.y || 0), (origItem.height || 0.03) + dy));
                    onItems(items.map((it, idx) => (idx === index ? { ...it, width: nextW, height: nextH } : it)));
                  } else {
                    const maxX = 1 - (origItem.width || 0);
                    const maxY = 1 - (origItem.height || 0);
                    onItems(
                      items.map((it, idx) =>
                        idx === index
                          ? {
                              ...it,
                              x: Math.max(0, Math.min(maxX, (origItem.x || 0) + dx)),
                              y: Math.max(0, Math.min(maxY, (origItem.y || 0) + dy)),
                            }
                          : it
                      )
                    );
                  }
                  return;
                }
                if (!start.current) return;
                const p = point(e);
                const s = start.current;
                setDraft((previous) => {
                  if (!previous) return null;
                  if (mode === "freehand") return { ...previous, points: [...(previous.points || []), p] };
                  if (mode === "line") return { ...previous, x2: p[0], y2: p[1] };
                  return {
                    ...previous,
                    x: Math.min(p[0], s[0]),
                    y: Math.min(p[1], s[1]),
                    width: Math.abs(p[0] - s[0]),
                    height: Math.abs(p[1] - s[1]),
                  };
                });
              }}
              onPointerUp={() => {
                if (dragAction.current) {
                  dragAction.current = null;
                  return;
                }
                if (draft) {
                  const validLine =
                    draft.type === "line" &&
                    Math.hypot((draft.x2 ?? 0) - (draft.x ?? 0), (draft.y2 ?? 0) - (draft.y ?? 0)) > 0.01;
                  const validFreehand = (draft.points?.length || 0) > 1;
                  const validBox = (draft.width || 0) > 0.005 && (draft.height || 0) > 0.005;
                  if (validLine || validFreehand || validBox) commitItems([...items, draft]);
                }
                start.current = null;
                setDraft(null);
              }}
              onPointerCancel={() => {
                dragAction.current = null;
                start.current = null;
                setDraft(null);
              }}
            >
              {items.map((item, globalIdx) =>
                item.page === pageNum ? renderItem(item, globalIdx) : null
              )}
              {draft && renderItem(draft, -1, true)}
            </svg>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <div className="edit-list">
          <h3>
            {t("Добавленные элементы", "Added items", "Qo'shilgan elementlar")} · {items.length}
          </h3>
          {items.map((item, i) => (
            <div
              key={i}
              className={selectedIdx === i ? "edit-list-row selected" : "edit-list-row"}
              onClick={() => {
                setSelectedIdx(i);
                const pi = safePages.findIndex((p) => p.page + 1 === item.page);
                if (pi >= 0) setPageIndex(pi);
              }}
            >
              <span>
                {i + 1}.{" "}
                {item.name ||
                  item.text ||
                  ({
                    rectangle: item.fill === "#ffffff" ? t("Ластик", "Whiteout", "O'chirgich") : t("Фигура", "Shape", "Shakl"),
                    highlight: t("Маркер", "Highlight", "Marker"),
                    line: t("Линия", "Line", "Chiziq"),
                    freehand: t("Рисунок", "Drawing", "Chizma"),
                    image: t("Изображение", "Image", "Rasm"),
                  }[item.type] || item.type)}{" "}
                <small>
                  · {t("стр.", "p.", "sah.")} {item.page}
                </small>
              </span>
              <button
                className="icon-button"
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  commitItems(items.filter((_, index) => index !== i));
                  if (selectedIdx === i) setSelectedIdx(null);
                }}
                aria-label={t("Удалить элемент", "Remove item", "Elementni o'chirish")}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
