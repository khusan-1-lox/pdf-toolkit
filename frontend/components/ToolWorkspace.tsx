"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, Link } from "@/navigation";
import { DropZone, getAcceptForSlug } from "@/components/DropZone";
import { Icon } from "@/components/Icon";
import { FOLLOW_UP_SLUGS, getTool } from "@/lib/tools";
import { resolveLang, tr } from "@/lib/i18n-helper";
import { callTool, callCompare, type Comparison, previewPdf, type PreviewPage } from "@/lib/api";
import { defaultOptions, type Options, ToolOptions } from "@/components/ToolOptions";
import { DocumentEditor, type EditItem } from "@/components/DocumentEditor";
import { PageOverlay } from "./PageOverlay";
import { useApp } from "./Providers";
import "./workspace.css";

type PageItem = PreviewPage & { id: string; file: File; rotation: number };
type WorkflowStep = { id: number; slug: string; options: Options };

const workflowTools = ["compress", "rotate", "page-numbers", "watermark", "crop", "protect"];
const inputKeys: Record<string, string[]> = {
  split: ["pages"],
  delete: ["pages"],
  "extract-pages": ["pages"],
  compress: ["quality"],
  rotate: ["angle"],
  watermark: ["text", "image", "position", "opacity", "fontSize", "color", "rotation"],
  "page-numbers": ["position", "format", "fontSize", "color", "margin", "startNumber"],
  crop: ["mode", "pages", "unit", "top", "bottom", "left", "right", "x", "y", "w", "h"],
  protect: ["user_password", "owner_password", "allow_print", "allow_copy", "allow_modify", "allow_annotate"],
  unlock: ["password"],
  redact: ["texts", "hide_images"],
  sign: ["image", "position", "opacity", "page"],
  "pdf-to-jpg": ["dpi"],
  "jpg-to-pdf": ["orientation", "pageSize", "margin"],
  "scan-to-pdf": ["orientation", "pageSize", "margin"],
  "ocr-pdf": ["lang"],
};

function requestOptions(slug: string, options: Options): Record<string, unknown> {
  if (slug === "html-to-pdf") {
    const htmlMode = String(options.htmlMode || "url");
    if (htmlMode === "url") return { url: String(options.url || "").trim() };
    if (htmlMode === "html") return { html: String(options.html || "").trim() };
    return {};
  }
  const keys = [
    ...(inputKeys[slug] || []),
    ...(slug === "sign" && options.customPosition ? ["x", "y", "w", "h"] : []),
  ];
  const values: Record<string, unknown> = Object.fromEntries(keys.map((key) => [key, options[key]]));
  if (slug === "redact" && typeof values.texts === "string") {
    const lines = values.texts
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    values.texts = lines.length ? JSON.stringify(lines) : "";
  }
  return values;
}

function buildFilename(slug: string, inputFiles: File[], serverName: string | null, blob: Blob): string {
  const mime = blob.type || "";
  const extFromServer = serverName?.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  const ext =
    extFromServer ||
    (mime.includes("zip")
      ? "zip"
      : slug === "pdf-to-word"
      ? "docx"
      : slug === "pdf-to-excel"
      ? "xlsx"
      : slug === "pdf-to-ppt"
      ? "pptx"
      : slug === "pdf-to-markdown"
      ? "md"
      : mime.includes("jpeg")
      ? "jpg"
      : "pdf");
  const base = inputFiles[0]?.name ? inputFiles[0].name.replace(/\.[^.]+$/, "") : "";
  const safeBase = base ? base.slice(0, 80) : "document";
  return `${safeBase}-${slug}.${ext}`;
}

function selectedPages(value: string, total: number): Set<number> {
  const selected = new Set<number>();
  for (const part of value.split(",")) {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) continue;
    const start = Number(match[1]);
    const end = Number(match[2] || match[1]);
    for (let n = start; n <= Math.min(end, total); n++) if (n > 0) selected.add(n);
  }
  return selected;
}

function formatPages(nums: number[]): string {
  const sorted = Array.from(new Set(nums)).sort((a, b) => a - b);
  if (!sorted.length) return "";
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
      continue;
    }
    ranges.push(start === prev ? String(start) : `${start}-${prev}`);
    start = cur;
    prev = cur;
  }
  return ranges.join(", ");
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function computeLineDiff(left: string, right: string): { leftLines: { text: string; kind: "same" | "removed" }[]; rightLines: { text: string; kind: "same" | "added" }[] } {
  const a = (left || "").split(/\r?\n/);
  const b = (right || "").split(/\r?\n/);
  const rightSet = new Set(b);
  const leftSet = new Set(a);
  return {
    leftLines: a.map((text) => ({ text, kind: rightSet.has(text) ? "same" : "removed" })),
    rightLines: b.map((text) => ({ text, kind: leftSet.has(text) ? "same" : "added" })),
  };
}

function ImageThumb({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url ? <img src={url} alt={file.name} className="file-thumb-img" /> : <Icon name="image" size={18} />;
}

export function ToolWorkspace({ slug: rawSlug, locale }: { slug: string; locale: string }) {
  const slug = rawSlug === "repair" ? "repair-pdf" : rawSlug === "pdfa" ? "pdf-to-pdfa" : rawSlug;
  const language = resolveLang(locale);
  const t = (ru: string, en: string, uz?: string) => tr(language, ru, en, uz ?? en);
  const router = useRouter();
  const { recordRecentTool, setPendingFile, consumePendingFile } = useApp();
  const tool = getTool(slug);

  const [files, setFiles] = useState<File[]>([]);
  const [options, setOptions] = useState<Options>(() => defaultOptions(slug));
  const [pages, setPages] = useState<PageItem[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<{
    url: string;
    blob: Blob;
    name: string;
    bytes: number;
    originalBytes?: number | null;
  } | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [items, setItems] = useState<EditItem[]>([]);
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({});
  const [editorImage, setEditorImage] = useState<File>();
  const [workflow, setWorkflow] = useState<WorkflowStep[]>([
    { id: 1, slug: "compress", options: defaultOptions("compress") },
  ]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [pageLimit, setPageLimit] = useState(50);

  const knownFiles = useRef(new Map<File, number>());
  const nextId = useRef(1);
  const nextStepId = useRef(2);
  const lastSelectedPage = useRef<number | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const sorted = ["merge", "organize-pdf"].includes(slug);
  const selectable = ["split", "delete", "extract-pages"].includes(slug);
  const editor = ["edit-pdf", "pdf-forms"].includes(slug);
  const images = ["jpg-to-pdf", "scan-to-pdf"].includes(slug);
  const multiple = sorted || images || slug === "rotate" || slug === "compare";
  const skipPreview =
    images || ["word-to-pdf", "excel-to-pdf", "ppt-to-pdf", "html-to-pdf", "unlock", "compare", "repair-pdf"].includes(slug);

  const htmlMode = String(options.htmlMode || "url");
  const selection = useMemo(() => selectedPages(String(options.pages || ""), pages.length), [options.pages, pages.length]);

  const invalidates = () => {
    setResult(null);
    setComparison(null);
    setError("");
  };

  // Record recent tool and pick up any file handed off from another tool.
  useEffect(() => {
    recordRecentTool(slug);
    const handoff = consumePendingFile();
    if (handoff) {
      const acceptsPdf = !["jpg-to-pdf", "scan-to-pdf", "word-to-pdf", "excel-to-pdf", "ppt-to-pdf", "html-to-pdf"].includes(slug);
      if (acceptsPdf && handoff.type.includes("pdf")) {
        setFiles([handoff]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    return () => {
      if (result) URL.revokeObjectURL(result.url);
    };
  }, [result]);

  useEffect(() => {
    if (result || comparison) {
      resultRef.current?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "nearest",
      });
    }
  }, [result, comparison]);

  useEffect(() => {
    const controller = new AbortController();
    setPreviewError("");
    setPages((existing) => existing.filter((page) => files.includes(page.file)));
    if (!files.length || skipPreview) {
      setPreviewLoading(false);
      return () => controller.abort();
    }
    const newFiles = files.filter((file) => !knownFiles.current.has(file));
    if (!newFiles.length) {
      setPreviewLoading(false);
      return () => controller.abort();
    }
    setPreviewLoading(true);
    (async () => {
      for (const file of newFiles) {
        try {
          const preview = await previewPdf(file, 0, controller.signal);
          if (controller.signal.aborted) return;
          const id = nextId.current++;
          knownFiles.current.set(file, id);
          const loaded = new Map(preview.pages.map((page) => [page.page, page]));
          const entries = Array.from({ length: preview.numPages }, (_, page) => ({
            page,
            thumb: "",
            ...loaded.get(page),
            id: `${id}-${page}`,
            file,
            rotation: 0,
          }));
          setPages((previous) => [...previous, ...entries]);
        } catch (e) {
          if (!controller.signal.aborted) setPreviewError(e instanceof Error ? e.message : String(e));
        }
      }
      if (!controller.signal.aborted) setPreviewLoading(false);
    })();
    return () => controller.abort();
  }, [files, skipPreview]);

  const changeOption = (key: string, value: string | boolean | File) => {
    setOptions((previous) => ({ ...previous, [key]: value }));
    invalidates();
  };

  const batchChangeOptions = (patch: Record<string, string | boolean | File>) => {
    setOptions((previous) => ({ ...previous, ...patch }));
    invalidates();
  };

  const addFiles = (incoming: File[]) => {
    invalidates();
    setItems([]);
    setFormValues({});
    setEditorImage(undefined);
    lastSelectedPage.current = null;
    if (slug === "compare" && files.length + incoming.length > 2) {
      setError(t("Для сравнения нужны ровно два файла.", "Choose exactly two files to compare."));
      return;
    }
    if (!multiple) {
      knownFiles.current.clear();
      setPages([]);
      setFiles(incoming.slice(0, 1));
      return;
    }
    setFiles((previous) => (slug === "compare" ? [...previous, ...incoming].slice(0, 2) : [...previous, ...incoming]));
  };

  const removeFile = (index: number) => {
    invalidates();
    const removed = files[index];
    knownFiles.current.delete(removed);
    setFiles((previous) => previous.filter((_, i) => i !== index));
    setItems([]);
    setFormValues({});
  };

  const reorderFile = (from: number, to: number) => {
    if (to < 0 || to >= files.length) return;
    invalidates();
    const nextFiles = [...files];
    const [moved] = nextFiles.splice(from, 1);
    nextFiles.splice(to, 0, moved);
    setFiles(nextFiles);
    if (sorted) {
      setPages((prev) => {
        const byFile = new Map<File, PageItem[]>();
        prev.forEach((p) => {
          const list = byFile.get(p.file) || [];
          list.push(p);
          byFile.set(p.file, list);
        });
        return nextFiles.flatMap((f) => byFile.get(f) || []);
      });
    }
  };

  const movePage = (id: string, target: number) => {
    invalidates();
    setPages((previous) => {
      const from = previous.findIndex((page) => page.id === id);
      if (from < 0 || target < 0 || target >= previous.length) return previous;
      const next = [...previous];
      next.splice(target, 0, ...next.splice(from, 1));
      return next;
    });
  };

  const loadMore = async () => {
    setPreviewLoading(true);
    setPreviewError("");
    try {
      for (const file of files) {
        const pending = pages.find((page) => page.file === file && !page.thumb);
        if (!pending) continue;
        const data = await previewPdf(file, pending.page);
        const updated = new Map(data.pages.map((page) => [page.page, page]));
        setPages((previous) =>
          previous.map((page) =>
            page.file === file && updated.has(page.page) ? { ...page, ...updated.get(page.page) } : page
          )
        );
        break;
      }
      setPageLimit((previous) => previous + 50);
    } catch (e) {
      setPreviewError(e instanceof Error ? e.message : String(e));
    } finally {
      setPreviewLoading(false);
    }
  };

  const validateStep = (stepSlug: string, opts: Options): string | null => {
    if (stepSlug === "watermark" && !String(opts.text || "").trim() && !(opts.image instanceof Blob)) {
      return t("Для водяного знака укажите текст или изображение.", "Watermark requires text or an image.");
    }
    if (stepSlug === "protect" && !String(opts.user_password || "").trim()) {
      return t("Для защиты PDF укажите пароль.", "Protect PDF requires a password.");
    }
    if (stepSlug === "crop") {
      if (opts.mode === "margins") {
        const sum = ["top", "bottom", "left", "right"].reduce((acc, k) => acc + Math.max(0, Number(opts[k]) || 0), 0);
        if (sum <= 0) return t("Для обрезки полей задайте хотя бы одно ненулевое значение.", "Crop margins must include at least one positive value.");
      } else if ((Number(opts.w) || 0) <= 0 || (Number(opts.h) || 0) <= 0) {
        return t("Для обрезки области ширина и высота должны быть больше нуля.", "Crop rectangle width and height must be positive.");
      }
    }
    return null;
  };

  const canSubmit =
    !busy &&
    (slug === "html-to-pdf"
      ? (htmlMode === "url" && Boolean(String(options.url || "").trim())) ||
        (htmlMode === "html" && Boolean(String(options.html || "").trim())) ||
        (htmlMode === "file" && files.length > 0)
      : files.length > 0) &&
    !(sorted && previewLoading);

  const execute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    invalidates();

    if (slug === "html-to-pdf") {
      if (htmlMode === "url" && !String(options.url || "").trim()) {
        setError(t("Введите адрес страницы (URL).", "Enter a web page URL."));
        return;
      }
      if (htmlMode === "html" && !String(options.html || "").trim()) {
        setError(t("Вставьте HTML-разметку.", "Paste HTML markup."));
        return;
      }
      if (htmlMode === "file" && !files.length) {
        setError(t("Загрузите HTML-файл.", "Upload an HTML file."));
        return;
      }
    } else if (!files.length) {
      setError(t("Сначала добавьте файл.", "Add a file first."));
      return;
    }

    if (slug === "compare" && files.length !== 2) {
      setError(t("Добавьте два PDF для сравнения.", "Add two PDFs to compare."));
      return;
    }
    if (sorted && (!pages.length || files.some((file) => !knownFiles.current.has(file)))) {
      setError(
        t(
          "Не удалось прочитать страницы всех файлов. Удалите повреждённый файл и попробуйте снова.",
          "Could not read all files. Remove the invalid file and try again."
        )
      );
      return;
    }
    if (slug === "watermark" && !String(options.text || "").trim() && !(options.image instanceof Blob)) {
      setError(t("Введите текст или добавьте изображение водяного знака.", "Enter watermark text or add an image."));
      return;
    }
    if (slug === "sign" && !(options.image instanceof Blob)) {
      setError(t("Загрузите или нарисуйте подпись.", "Upload or draw your signature."));
      return;
    }
    if (slug === "redact" && !String(options.texts || "").trim() && !options.hide_images) {
      setError(t("Укажите текст или выберите удаление изображений.", "Enter text or select image removal."));
      return;
    }
    if (slug === "edit-pdf" && !items.length) {
      setError(t("Добавьте текст, изображение, фигуру или рисунок на страницу.", "Add text, an image, a shape or a drawing to the page."));
      return;
    }
    if (slug === "pdf-forms" && !items.length && !Object.keys(formValues).length) {
      setError(t("Заполните хотя бы одно поле или создайте новое на странице.", "Fill at least one field or create a new one on the page."));
      return;
    }
    if (slug === "workflows") {
      if (!workflow.length) {
        setError(t("Добавьте хотя бы один шаг.", "Add at least one step."));
        return;
      }
      for (let i = 0; i < workflow.length; i++) {
        const step = workflow[i];
        if (step.slug === "protect" && i < workflow.length - 1) {
          setError(t("Защиту паролем поставьте последним шагом.", "Password protection must be the last step."));
          return;
        }
        const err = validateStep(step.slug, step.options);
        if (err) {
          setError(`${t("Шаг", "Step")} ${i + 1}: ${err}`);
          return;
        }
      }
    }

    setBusy(true);
    setProgress(t("Обрабатываем документ…", "Processing your document…"));
    try {
      if (slug === "compare") {
        setOnlyChanged(false);
        setComparison(await callCompare(files[0], files[1]));
        return;
      }
      let finalBlob: Blob;
      let serverName: string | null = null;
      let originalBytes: number | null = null;

      if (slug === "workflows") {
        let current = files[0];
        originalBytes = current.size;
        for (let i = 0; i < workflow.length; i++) {
          const step = workflow[i];
          setProgress(
            `${t("Шаг", "Step")} ${i + 1} / ${workflow.length}: ${getTool(step.slug)?.title[language] || step.slug}`
          );
          const stepResult = await callTool(step.slug, [current], requestOptions(step.slug, step.options));
          if (!stepResult.blob.type.includes("pdf")) {
            throw new Error(t("Этот шаг не вернул PDF.", "This step did not return a PDF."));
          }
          current = new File([stepResult.blob], "workflow.pdf", { type: "application/pdf" });
        }
        finalBlob = current;
        serverName = "workflow.pdf";
      } else {
        const opts = requestOptions(slug, options);
        if (sorted) {
          opts.order = pages.map((page) => ({
            file: files.indexOf(page.file),
            page: page.page + (slug === "organize-pdf" ? 1 : 0),
            ...(slug === "organize-pdf" ? { rotation: page.rotation } : {}),
          }));
        }
        if (slug === "edit-pdf") {
          opts.operations = items;
          if (editorImage) opts.image = editorImage;
        }
        if (slug === "pdf-forms") {
          opts.fields = items;
          opts.values = formValues;
        }
        const uploadFiles = slug === "html-to-pdf" && htmlMode !== "file" ? [] : files;
        const apiSlug = slug === "scan-to-pdf" ? "jpg-to-pdf" : slug;
        const res = await callTool(apiSlug, uploadFiles, opts);
        finalBlob = res.blob;
        serverName = res.filename;
        originalBytes = res.originalSize ?? (files[0]?.size || null);
      }

      setResult({
        url: URL.createObjectURL(finalBlob),
        blob: finalBlob,
        name: buildFilename(slug, files, serverName, finalBlob),
        bytes: finalBlob.size,
        originalBytes,
      });
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      setError(
        /Failed to fetch|fetch failed/i.test(detail)
          ? t(
              "Сервер недоступен. Проверьте подключение и попробуйте снова.",
              "The server is unavailable. Check your connection and try again."
            )
          : detail
      );
    } finally {
      setBusy(false);
      setProgress("");
    }
  };

  const continueWithTool = (nextSlug: string) => {
    if (!result || !result.blob.type.includes("pdf")) return;
    const nextFile = new File([result.blob], result.name, { type: "application/pdf" });
    setPendingFile(nextFile);
    router.push(`/tools/${nextSlug}`);
  };

  const startOver = () => {
    invalidates();
    knownFiles.current.clear();
    setFiles([]);
    setPages([]);
    setItems([]);
    setFormValues({});
    setEditorImage(undefined);
    lastSelectedPage.current = null;
  };

  const moveWorkflowStep = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= workflow.length) return;
    invalidates();
    setWorkflow((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handlePageClick = (pageIndex0: number, shiftKey: boolean) => {
    if (!selectable) return;
    const pageNum1 = pageIndex0 + 1;
    const next = new Set(selection);
    if (shiftKey && lastSelectedPage.current !== null) {
      const [from, to] = [Math.min(lastSelectedPage.current, pageNum1), Math.max(lastSelectedPage.current, pageNum1)];
      for (let n = from; n <= to; n++) next.add(n);
    } else if (next.has(pageNum1)) {
      next.delete(pageNum1);
    } else {
      next.add(pageNum1);
    }
    lastSelectedPage.current = pageNum1;
    changeOption("pages", formatPages(Array.from(next)));
  };

  if (!tool) {
    return (
      <div className="tool-workspace">
        <h1>{t("Инструмент не найден", "Tool not found")}</h1>
        <Link href="/" className="btn btn-secondary">
          {t("Все инструменты", "All tools")}
        </Link>
      </div>
    );
  }

  const savingsPct =
    result && slug === "compress" && result.originalBytes && result.bytes < result.originalBytes
      ? Math.round((1 - result.bytes / result.originalBytes) * 100)
      : null;

  const isPdfResult = Boolean(result?.blob.type.includes("pdf"));
  const compareDiffCount = comparison ? comparison.pages.filter((p) => p.diff).length : 0;
  const visibleComparePages = comparison
    ? onlyChanged
      ? comparison.pages.filter((p) => p.diff)
      : comparison.pages
    : [];

  return (
    <div className="tool-workspace">
      <div className="workspace-topbar">
        <Link className="workspace-back" href="/">
          <Icon name="arrow-left" size={15} />
          {t("Все инструменты", "All tools", "Barcha vositalar")}
        </Link>
      </div>

      <header className="tool-heading">
        <div className={`tool-heading-icon tone-${tool.color}`}>
          <Icon name={tool.icon} size={26} />
        </div>
        <div className="tool-heading-copy">
          <h1>{tool.title[language]}</h1>
          <p>{tool.description[language]}</p>
        </div>
      </header>

      <div ref={resultRef}>
        {result && (
          <section className="result-panel" aria-live="polite">
            <div className="result-main">
              <span className="result-check">
                <Icon name="check" size={22} />
              </span>
              <div className="result-info">
                <strong>{t("Готово к скачиванию", "Ready to download", "Yuklab olishga tayyor")}</strong>
                <p>
                  {result.name} · {formatSize(result.bytes)}
                  {savingsPct !== null && savingsPct > 0 ? ` · −${savingsPct}%` : ""}
                </p>
              </div>
              <div className="result-actions">
                <a className="btn btn-primary" href={result.url} download={result.name}>
                  <Icon name="download" size={16} />
                  {t("Скачать", "Download", "Yuklab olish")}
                </a>
                {isPdfResult && (
                  <button type="button" className="btn btn-secondary" onClick={() => continueWithTool("reader")}>
                    <Icon name="book-open" size={15} />
                    {t("Открыть в ридере", "Open in Reader", "O'quvchida ochish")}
                  </button>
                )}
                <button type="button" className="btn btn-secondary" onClick={startOver}>
                  <Icon name="refresh" size={15} />
                  {t("Новый файл", "New file", "Yangi fayl")}
                </button>
              </div>
            </div>
            {isPdfResult && (
              <div className="result-followup">
                <span>{t("Продолжить с этим PDF:", "Continue with this PDF:", "Shu PDF bilan davom etish:")}</span>
                <div className="followup-chips">
                  {FOLLOW_UP_SLUGS.filter((s) => s !== slug)
                    .slice(0, 6)
                    .map((nextSlug) => {
                      const nextTool = getTool(nextSlug);
                      if (!nextTool) return null;
                      return (
                        <button
                          key={nextSlug}
                          type="button"
                          className="followup-chip"
                          onClick={() => continueWithTool(nextSlug)}
                        >
                          <Icon name={nextTool.icon} size={13} />
                          {nextTool.title[language]}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </section>
        )}
      </div>

      <form onSubmit={execute} className="workspace-grid">
        <section className="workspace-panel">
          <div className="workspace-panel-heading">
            <div>
              <h2>
                {files.length
                  ? t("Документы", "Documents", "Hujjatlar")
                  : t("Добавьте файл", "Add your file", "Fayl qo'shing")}
              </h2>
              <p>
                {files.length
                  ? `${files.length} ${t("файл(ов)", "file(s)", "fayl")} · ${formatSize(files.reduce((sum, f) => sum + f.size, 0))}`
                  : slug === "html-to-pdf" && htmlMode !== "file"
                  ? t("Режим ввода выбран справа — загрузка файла не требуется.", "Input mode is selected on the right — no file upload needed.", "Kiritish rejimi o'ngda tanlangan — fayl yuklash shart emas.")
                  : t("Перетащите документ или выберите с диска.", "Drop a document or browse your device.", "Hujjatni tashlang yoki qurilmadan tanlang.")}
              </p>
            </div>
            {files.length > 0 && !busy && (
              <button className="text-action" type="button" onClick={startOver}>
                {t("Очистить", "Clear", "Tozalash")}
              </button>
            )}
          </div>

          <fieldset disabled={busy} className="workspace-inputs">
            {!(slug === "compare" && files.length >= 2) && !(slug === "html-to-pdf" && htmlMode !== "file") && (
              <DropZone
                onFiles={addFiles}
                maxFiles={slug === "compare" ? Math.max(1, 2 - files.length) : multiple ? undefined : 1}
                multiple={multiple}
                compact={files.length > 0}
                accept={getAcceptForSlug(images ? "jpg-to-pdf" : slug)}
              />
            )}

            {slug === "scan-to-pdf" && (
              <label className="camera-upload btn btn-secondary">
                <Icon name="camera" size={16} />
                {t("Сфотографировать документ", "Take a photo")}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/bmp,image/tiff"
                  capture="environment"
                  onChange={(e) => e.target.files && addFiles(Array.from(e.target.files))}
                />
              </label>
            )}

            {slug === "html-to-pdf" && htmlMode !== "file" && (
              <div className="workspace-empty compact-empty">
                <Icon name="code" size={28} />
                <div>
                  <strong>
                    {htmlMode === "url"
                      ? t("Введите URL веб-страницы в панели справа", "Enter a web page URL in the panel on the right")
                      : t("Вставьте HTML-код в панели справа", "Paste your HTML code in the panel on the right")}
                  </strong>
                  <p>{t("Готовый PDF появится сверху после обработки.", "Your PDF will appear above once converted.")}</p>
                </div>
              </div>
            )}

            {files.length > 0 && (
              <ul className="workspace-files">
                {files.map((file, i) => (
                  <li key={`${file.name}-${file.lastModified}-${i}`}>
                    <span className={`workspace-file-icon ${images ? "is-image" : ""}`}>
                      {images ? <ImageThumb file={file} /> : <Icon name="file" size={18} />}
                    </span>
                    <div className="workspace-file-meta">
                      <strong title={file.name}>{file.name}</strong>
                      <small>
                        {slug === "compare" ? `${i === 0 ? t("Оригинал", "Original") : t("Новая версия", "New version")} · ` : ""}
                        {formatSize(file.size)}
                      </small>
                    </div>
                    {multiple && files.length > 1 && (
                      <div className="file-order-btns">
                        <button
                          type="button"
                          className="icon-button"
                          disabled={i === 0}
                          aria-label={t("Переместить файл выше", "Move file up")}
                          onClick={() => reorderFile(i, i - 1)}
                        >
                          <Icon name="chevron-up" size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          disabled={i === files.length - 1}
                          aria-label={t("Переместить файл ниже", "Move file down")}
                          onClick={() => reorderFile(i, i + 1)}
                        >
                          <Icon name="chevron-down" size={15} />
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => removeFile(i)}
                      aria-label={`${t("Удалить", "Remove")} ${file.name}`}
                    >
                      <Icon name="close" size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {previewError && (
              <div className="preview-warning" role="status">
                {t("Предпросмотр недоступен: ", "Preview unavailable: ")}
                {previewError}
              </div>
            )}

            {previewLoading && (
              <p className="preview-loading" role="status">
                <span className="workspace-spinner" />
                {t("Загружаем предпросмотр страниц…", "Loading page previews…")}
              </p>
            )}

            {pages.length > 0 && (
              <>
                <div className="page-grid-heading">
                  <h3>
                    {editor
                      ? t("Редактор документа", "Document editor")
                      : `${t("Страницы", "Pages")} · ${pages.length}`}
                  </h3>
                  {selectable && (
                    <div className="page-select-actions">
                      <button
                        type="button"
                        className="text-action"
                        onClick={() => changeOption("pages", `1-${pages.length}`)}
                      >
                        {t("Все", "All")}
                      </button>
                      <button
                        type="button"
                        className="text-action"
                        onClick={() => {
                          const inverted: number[] = [];
                          for (let n = 1; n <= pages.length; n++) if (!selection.has(n)) inverted.push(n);
                          changeOption("pages", formatPages(inverted));
                        }}
                      >
                        {t("Инверт.", "Invert")}
                      </button>
                      <button
                        type="button"
                        className="text-action"
                        onClick={() => changeOption("pages", "")}
                      >
                        {t("Снять", "None")}
                      </button>
                    </div>
                  )}
                </div>

                {editor && files[0] ? (
                  <DocumentEditor
                    key={`${files[0].name}-${files[0].lastModified}-${files[0].size}`}
                    locale={language}
                    file={files[0]}
                    pages={pages}
                    forms={slug === "pdf-forms"}
                    items={items}
                    onItems={(next) => {
                      setItems(next);
                      invalidates();
                    }}
                    values={formValues}
                    onValues={(next) => {
                      setFormValues(next);
                      invalidates();
                    }}
                    image={editorImage}
                    onImage={(file) => {
                      setEditorImage(file);
                      invalidates();
                    }}
                  />
                ) : (
                  <div className="pdf-page-grid">
                    {pages.slice(0, pageLimit).map((page, i) => {
                      const deg = (page.rotation + (slug === "rotate" ? Number(options.angle) : 0)) % 360;
                      const sideways = deg === 90 || deg === 270;
                      const isSelected = selectable && selection.has(page.page + 1);
                      const imgStyle = {
                        transform: `rotate(${deg}deg)${sideways ? " scale(0.72)" : ""}`,
                      };
                      const previewContent = (
                        <>
                          {page.thumb ? (
                            <img
                              src={page.thumb}
                              alt={`${t("Страница", "Page")} ${page.page + 1}`}
                              style={imgStyle}
                              draggable={false}
                            />
                          ) : (
                            <span className="pdf-page-placeholder">
                              <Icon name="file" size={26} />
                              {page.page + 1}
                            </span>
                          )}
                          <PageOverlay slug={slug} options={options} page={page} total={pages.length} />
                          {selectable && (
                            <span className="page-check">{isSelected && <Icon name="check" size={12} />}</span>
                          )}
                        </>
                      );

                      return (
                        <article
                          key={page.id}
                          className={`pdf-page-card ${isSelected ? "selected" : ""} ${
                            dragId === page.id ? "dragging" : ""
                          } ${dragOverId === page.id && dragId !== page.id ? "drag-over" : ""}`}
                          draggable={sorted}
                          onDragStart={() => setDragId(page.id)}
                          onDragOver={(e) => {
                            if (sorted) {
                              e.preventDefault();
                              if (dragOverId !== page.id) setDragOverId(page.id);
                            }
                          }}
                          onDragLeave={() => {
                            if (dragOverId === page.id) setDragOverId(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragId) movePage(dragId, i);
                            setDragId(null);
                            setDragOverId(null);
                          }}
                          onDragEnd={() => {
                            setDragId(null);
                            setDragOverId(null);
                          }}
                        >
                          {selectable ? (
                            <button
                              className="pdf-page-preview clickable"
                              type="button"
                              aria-pressed={isSelected}
                              aria-label={`${t("Выбрать страницу", "Select page")} ${page.page + 1}`}
                              onClick={(e) => handlePageClick(page.page, e.shiftKey)}
                            >
                              {previewContent}
                            </button>
                          ) : (
                            <div className="pdf-page-preview">{previewContent}</div>
                          )}
                          <div className="page-caption">
                            <strong>{page.page + 1}</strong>
                            {sorted && <small title={page.file.name}>{page.file.name}</small>}
                          </div>
                          {sorted && (
                            <div className="page-controls">
                              <button
                                type="button"
                                className="icon-button"
                                disabled={i === 0}
                                onClick={() => movePage(page.id, i - 1)}
                                aria-label={t("Страницу влево", "Move page left")}
                              >
                                <Icon name="chevron-left" size={14} />
                              </button>
                              <button
                                type="button"
                                className="icon-button"
                                disabled={i === pages.length - 1}
                                onClick={() => movePage(page.id, i + 1)}
                                aria-label={t("Страницу вправо", "Move page right")}
                              >
                                <Icon name="chevron-right" size={14} />
                              </button>
                              {slug === "organize-pdf" && (
                                <>
                                  <button
                                    type="button"
                                    className="icon-button"
                                    onClick={() => {
                                      invalidates();
                                      setPages((prev) =>
                                        prev.map((item) =>
                                          item.id === page.id
                                            ? { ...item, rotation: (item.rotation + 90) % 360 }
                                            : item
                                        )
                                      );
                                    }}
                                    aria-label={t("Повернуть страницу", "Rotate page")}
                                  >
                                    <Icon name="rotate" size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-button"
                                    disabled={pages.length === 1}
                                    onClick={() => {
                                      invalidates();
                                      setPages((prev) => prev.filter((item) => item.id !== page.id));
                                    }}
                                    aria-label={t("Удалить страницу", "Delete page")}
                                  >
                                    <Icon name="trash" size={14} />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}

                {(pages.some((page) => !page.thumb) || pages.length > pageLimit) && (
                  <button
                    type="button"
                    className="btn btn-secondary load-pages"
                    disabled={previewLoading}
                    onClick={loadMore}
                  >
                    {t("Показать ещё страницы", "Show more pages")}
                  </button>
                )}
              </>
            )}

            {slug === "compare" && comparison && (
              <section className="comparison-panel">
                <div className="comparison-header">
                  <div>
                    <h2>{t("Результат сравнения", "Comparison results")}</h2>
                    <p>
                      {compareDiffCount} / {comparison.pages.length}{" "}
                      {t("страниц с отличиями", "pages differ")}
                      {comparison.leftPageCount !== undefined &&
                        comparison.rightPageCount !== undefined &&
                        comparison.leftPageCount !== comparison.rightPageCount &&
                        ` · ${comparison.leftPageCount} vs ${comparison.rightPageCount} ${t("стр.", "pages")}`}
                    </p>
                  </div>
                  <label className="check-field">
                    <input
                      type="checkbox"
                      checked={onlyChanged}
                      onChange={(e) => setOnlyChanged(e.target.checked)}
                    />
                    <span>{t("Только изменённые", "Changed only")}</span>
                  </label>
                </div>

                {visibleComparePages.length === 0 ? (
                  <div className="comparison-identical">
                    <Icon name="check-circle" size={20} />
                    <span>{t("Отличий не найдено.", "No differences found.")}</span>
                  </div>
                ) : (
                  visibleComparePages.map((page) => {
                    const diff = computeLineDiff(page.left_text, page.right_text);
                    return (
                      <article className={`comparison-page ${page.diff ? "has-diff" : ""}`} key={page.index}>
                        <div className="comparison-page-head">
                          <h3>
                            {t("Страница", "Page")} {page.index + 1}
                          </h3>
                          <div className="diff-badges">
                            {!page.diff && <span className="diff-badge same">{t("Без изменений", "Identical")}</span>}
                            {page.text_diff && <span className="diff-badge text">{t("Текст", "Text diff")}</span>}
                            {page.visual_diff && <span className="diff-badge visual">{t("Визуально", "Visual diff")}</span>}
                          </div>
                        </div>
                        <div className="comparison-columns">
                          <div>
                            <h4>{t("Оригинал", "Original")}</h4>
                            {page.left_thumb ? (
                              <img
                                src={page.left_thumb.startsWith("data:") ? page.left_thumb : `data:image/png;base64,${page.left_thumb}`}
                                alt={t("Оригинал", "Original")}
                              />
                            ) : (
                              <div className="missing-page-box">{t("Страница отсутствует", "Missing page")}</div>
                            )}
                            <details open={Boolean(page.text_diff)}>
                              <summary>
                                {t("Текст страницы", "Page text")}
                                {page.text_truncated ? ` (${t("усечено", "truncated")})` : ""}
                              </summary>
                              <div className="diff-pre">
                                {diff.leftLines.map((line, li) => (
                                  <div key={li} className={line.kind === "removed" ? "diff-line removed" : "diff-line"}>
                                    {line.text || " "}
                                  </div>
                                ))}
                              </div>
                            </details>
                          </div>
                          <div>
                            <h4>{t("Новая версия", "New version")}</h4>
                            {page.right_thumb ? (
                              <img
                                src={page.right_thumb.startsWith("data:") ? page.right_thumb : `data:image/png;base64,${page.right_thumb}`}
                                alt={t("Новая версия", "New version")}
                              />
                            ) : (
                              <div className="missing-page-box">{t("Страница отсутствует", "Missing page")}</div>
                            )}
                            <details open={Boolean(page.text_diff)}>
                              <summary>
                                {t("Текст страницы", "Page text")}
                                {page.text_truncated ? ` (${t("усечено", "truncated")})` : ""}
                              </summary>
                              <div className="diff-pre">
                                {diff.rightLines.map((line, li) => (
                                  <div key={li} className={line.kind === "added" ? "diff-line added" : "diff-line"}>
                                    {line.text || " "}
                                  </div>
                                ))}
                              </div>
                            </details>
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
              </section>
            )}
          </fieldset>
        </section>

        <aside className="options-panel">
          <div className="options-heading">
            <Icon name="settings" size={16} />
            <h2>{t("Настройки", "Settings", "Sozlamalar")}</h2>
          </div>

          <div className="options-body">
            <fieldset disabled={busy} className="workspace-inputs">
              {slug === "workflows" ? (
                <div className="workflow-builder">
                  <p className="option-note">
                    {t(
                      "Шаги выполняются сверху вниз. Результат каждого шага передаётся следующему.",
                      "Steps run top to bottom. Each output feeds into the next step."
                    )}
                  </p>
                  {workflow.map((step, i) => (
                    <div className="workflow-step" key={step.id}>
                      <div className="workflow-step-heading">
                        <b>{i + 1}</b>
                        <select
                          aria-label={t("Инструмент шага", "Step tool")}
                          value={step.slug}
                          onChange={(e) => {
                            invalidates();
                            setWorkflow((prev) =>
                              prev.map((item) =>
                                item.id === step.id
                                  ? { ...item, slug: e.target.value, options: defaultOptions(e.target.value) }
                                  : item
                              )
                            );
                          }}
                        >
                          {workflowTools.map((name) => (
                            <option key={name} value={name}>
                              {getTool(name)?.title[language] || name}
                            </option>
                          ))}
                        </select>
                        <button
                          className="icon-button"
                          type="button"
                          disabled={i === 0}
                          aria-label={t("Выше", "Move up")}
                          onClick={() => moveWorkflowStep(i, -1)}
                        >
                          <Icon name="chevron-up" size={14} />
                        </button>
                        <button
                          className="icon-button"
                          type="button"
                          disabled={i === workflow.length - 1}
                          aria-label={t("Ниже", "Move down")}
                          onClick={() => moveWorkflowStep(i, 1)}
                        >
                          <Icon name="chevron-down" size={14} />
                        </button>
                        <button
                          className="icon-button"
                          type="button"
                          aria-label={t("Удалить шаг", "Remove step")}
                          onClick={() => {
                            invalidates();
                            setWorkflow((prev) => prev.filter((item) => item.id !== step.id));
                          }}
                        >
                          <Icon name="close" size={15} />
                        </button>
                      </div>
                      <ToolOptions
                        slug={step.slug}
                        locale={language}
                        options={step.options}
                        onChange={(key, value) => {
                          invalidates();
                          setWorkflow((prev) =>
                            prev.map((item) =>
                              item.id === step.id ? { ...item, options: { ...item.options, [key]: value } } : item
                            )
                          );
                        }}
                        onBatchChange={(patch) => {
                          invalidates();
                          setWorkflow((prev) =>
                            prev.map((item) =>
                              item.id === step.id ? { ...item, options: { ...item.options, ...patch } } : item
                            )
                          );
                        }}
                      />
                    </div>
                  ))}
                  <button
                    className="btn btn-secondary"
                    type="button"
                    disabled={workflow.length >= 6}
                    onClick={() => {
                      invalidates();
                      const id = nextStepId.current++;
                      setWorkflow((prev) => [
                        ...prev,
                        { id, slug: "rotate", options: defaultOptions("rotate") },
                      ]);
                    }}
                  >
                    <Icon name="plus" size={16} />
                    {t("Добавить шаг", "Add step")}
                  </button>
                </div>
              ) : editor ? (
                <p className="option-note">
                  {slug === "pdf-forms"
                    ? t(
                        "Заполните поля существующей формы или создайте текстовые поля, флажки и выпадающие списки прямо на странице.",
                        "Fill existing fields or draw new text fields, checkboxes and dropdowns directly on the page."
                      )
                    : t(
                        "Добавляйте текст, изображения, фигуры и рисунки поверх страниц. Используйте режим «Выбор» для перемещения элементов.",
                        "Place text, images, shapes and drawings on your pages. Switch to Select mode to move items."
                      )}
                </p>
              ) : (
                <ToolOptions
                  slug={slug}
                  locale={language}
                  options={options}
                  onChange={changeOption}
                  onBatchChange={batchChangeOptions}
                />
              )}
            </fieldset>
          </div>

          <div className="options-footer">
            {error && (
              <div className="workspace-error" role="alert">
                <strong>{t("Ошибка обработки", "Could not process file")}</strong>
                <p>{error}</p>
              </div>
            )}
            <button className="btn btn-primary workspace-submit" type="submit" disabled={!canSubmit}>
              {busy ? (
                <>
                  <span className="workspace-spinner" />
                  {t("Обработка…", "Processing…")}
                </>
              ) : (
                <>
                  <span>
                    {slug === "compare"
                      ? t("Сравнить документы", "Compare documents", "Hujjatlarni solishtirish")
                      : slug === "workflows"
                      ? t("Запустить цепочку", "Run workflow", "Zanjirni ishga tushirish")
                      : t("Применить", "Process file", "Bajarish")}
                  </span>
                  <Icon name="arrow-right" size={17} />
                </>
              )}
            </button>
            {busy && progress && (
              <p className="processing-status" role="status" aria-live="polite">
                {progress}
              </p>
            )}
            <p className="workspace-privacy">
              <Icon name="shield" size={13} />
              <span>{t("Обработка выполняется локально", "Processed locally with auto-cleanup", "Mahalliy tarzda qayta ishlanadi")}</span>
            </p>
          </div>
        </aside>
      </form>
    </div>
  );
}
