"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "@/navigation";
import { resolveLang, tr } from "@/lib/i18n-helper";
import { openPdfDocument, type PDFDocumentProxy } from "@/lib/pdfjs";
import { useApp } from "./Providers";
import Icon from "./Icon";
import "./reader.css";

type ViewMode = "continuous" | "single" | "spread";
type ReadTheme = "normal" | "sepia" | "night";
type OutlineEntry = { title: string; page: number | null; level: number };
type SearchMatch = { page: number; count: number };

const STORAGE_PREFIX = "pdf-toolkit-reader-pos:";

function formatBytes(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightTextNode(text: string, query: string): React.ReactNode {
  if (!query) return text;
  const re = new RegExp(`(${escapeRegExp(query)})`, "gi");
  const parts = text.split(re);
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="reader-mark">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

type TextRun = { str: string; left: number; top: number; width: number; height: number; fontSize: number };

function PdfPageCanvas({
  pdf,
  pageNumber,
  scale,
  rotation,
  searchQuery,
  isVisible,
  baseWidth,
  baseHeight,
  onRegisterEl,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  rotation: number;
  searchQuery: string;
  isVisible: boolean;
  baseWidth: number;
  baseHeight: number;
  onRegisterEl: (page: number, el: HTMLDivElement | null) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [textRuns, setTextRuns] = useState<TextRun[]>([]);
  const [dimensions, setDimensions] = useState<{ w: number; h: number }>({
    w: baseWidth * scale,
    h: baseHeight * scale,
  });

  useEffect(() => {
    const swapped = rotation % 180 !== 0;
    setDimensions({
      w: Math.round((swapped ? baseHeight : baseWidth) * scale),
      h: Math.round((swapped ? baseWidth : baseHeight) * scale),
    });
  }, [baseWidth, baseHeight, scale, rotation]);

  useEffect(() => {
    if (!isVisible) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        setDimensions({ w: Math.round(viewport.width), h: Math.round(viewport.height) });

        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.round(viewport.width)}px`;
        canvas.style.height = `${Math.round(viewport.height)}px`;

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvasContext: ctx, viewport }) as unknown as {
          cancel: () => void;
          promise: Promise<void>;
        };
        await renderTask.promise;
        if (cancelled) return;

        // Build selectable text layer
        const content = await page.getTextContent();
        if (cancelled) return;
        const pdfjs = await import("pdfjs-dist");
        const runs: TextRun[] = [];
        for (const item of content.items) {
          if (!("str" in item) || !item.str) continue;
          const tx = pdfjs.Util.transform(viewport.transform, item.transform);
          const fontHeight = Math.hypot(tx[2], tx[3]) || 12;
          runs.push({
            str: item.str,
            left: tx[4],
            top: tx[5] - fontHeight,
            width: Math.max(0, (item.width || 0) * scale),
            height: fontHeight,
            fontSize: fontHeight,
          });
        }
        setTextRuns(runs);
      } catch {
        // Ignore cancelled renders
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // ignore
      }
    };
  }, [pdf, pageNumber, scale, rotation, isVisible]);

  return (
    <div
      ref={(el) => onRegisterEl(pageNumber, el)}
      data-page-number={pageNumber}
      className="reader-page-card"
      style={{ width: dimensions.w, height: dimensions.h }}
    >
      <canvas ref={canvasRef} className="reader-page-canvas" />
      <div className="reader-text-layer">
        {textRuns.map((run, idx) => (
          <span
            key={idx}
            style={{
              left: `${run.left}px`,
              top: `${run.top}px`,
              fontSize: `${run.fontSize}px`,
              height: `${run.height}px`,
              minWidth: run.width > 0 ? `${run.width}px` : undefined,
            }}
          >
            {searchQuery ? highlightTextNode(run.str, searchQuery) : run.str}
          </span>
        ))}
      </div>
      <span className="reader-page-badge">{pageNumber}</span>
    </div>
  );
}

function ThumbnailItem({
  pdf,
  pageNumber,
  active,
  onClick,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  active: boolean;
  onClick: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(pageNumber <= 12);

  useEffect(() => {
    const el = btnRef.current;
    if (!el || visible) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: "200px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const vp0 = page.getViewport({ scale: 1 });
        const scale = Math.min(0.24, 148 / Math.max(1, vp0.width));
        const vp = page.getViewport({ scale });
        const canvas = ref.current;
        if (!canvas) return;
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdf, pageNumber, visible]);

  return (
    <button
      ref={btnRef}
      type="button"
      className={`reader-thumb-item ${active ? "active" : ""}`}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
    >
      <div className="reader-thumb-box">
        <canvas ref={ref} />
      </div>
      <span>{pageNumber}</span>
    </button>
  );
}

export function PdfReader({ locale }: { locale: string }) {
  const lang = resolveLang(locale);
  const t = (ru: string, en: string, uz: string) => tr(lang, ru, en, uz);
  const router = useRouter();
  const { recordRecentTool, setPendingFile, consumePendingFile } = useApp();

  const [file, setFile] = useState<File | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [baseSize, setBaseSize] = useState({ w: 595, h: 842 });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [scale, setScale] = useState(1.25);
  const [rotation, setRotation] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode>("continuous");
  const [readTheme, setReadTheme] = useState<ReadTheme>("normal");
  const [panelOpen, setPanelOpen] = useState(true);
  const [panelTab, setPanelTab] = useState<"thumbs" | "outline">("thumbs");
  const [outline, setOutline] = useState<OutlineEntry[]>([]);
  const [visiblePages, setVisiblePages] = useState<Set<number>>(new Set([1, 2, 3]));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Search state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [matchCursor, setMatchCursor] = useState(0);
  const [searching, setSearching] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const pageEls = useRef<Map<number, HTMLDivElement>>(new Map());
  const pdfRef = useRef<PDFDocumentProxy | null>(null);

  const registerEl = useCallback((page: number, el: HTMLDivElement | null) => {
    if (el) pageEls.current.set(page, el);
    else pageEls.current.delete(page);
  }, []);

  const loadFile = useCallback(async (nextFile: File) => {
    setError("");
    setLoading(true);
    setOutline([]);
    setMatches([]);
    setSearchQuery("");
    pageEls.current.clear();
    try {
      if (pdfRef.current) {
        try {
          await pdfRef.current.destroy();
        } catch {
          // ignore
        }
      }
      const doc = await openPdfDocument(nextFile);
      pdfRef.current = doc;
      const firstPage = await doc.getPage(1);
      const vp = firstPage.getViewport({ scale: 1 });
      setBaseSize({ w: vp.width, h: vp.height });
      setFile(nextFile);
      setPdf(doc);
      setNumPages(doc.numPages);
      setRotation(0);

      // Fit width nicely on initial load
      const vpW = viewportRef.current?.clientWidth || window.innerWidth - 360;
      const fitScale = Math.max(0.6, Math.min(2.0, (vpW - 64) / Math.max(1, vp.width)));
      setScale(Number(fitScale.toFixed(2)));

      // Restore last read page
      let startPage = 1;
      try {
        const saved = Number(localStorage.getItem(`${STORAGE_PREFIX}${nextFile.name}:${nextFile.size}`));
        if (saved >= 1 && saved <= doc.numPages) startPage = saved;
      } catch {
        // ignore
      }
      setCurrentPage(startPage);
      setPageInput(String(startPage));
      setVisiblePages(new Set([Math.max(1, startPage - 1), startPage, Math.min(doc.numPages, startPage + 1), Math.min(doc.numPages, startPage + 2)]));

      // Parse document outline / table of contents
      try {
        const rawOutline = await doc.getOutline();
        if (rawOutline?.length) {
          const flat: OutlineEntry[] = [];
          const walk = async (items: typeof rawOutline, level: number) => {
            for (const item of items) {
              let pageNum: number | null = null;
              try {
                let dest = item.dest;
                if (typeof dest === "string") dest = await doc.getDestination(dest);
                if (Array.isArray(dest) && dest[0]) {
                  pageNum = (await doc.getPageIndex(dest[0] as never)) + 1;
                }
              } catch {
                // ignore unresolvable dest
              }
              flat.push({ title: item.title || t("Раздел", "Section", "Bo'lim"), page: pageNum, level });
              if (item.items?.length) await walk(item.items, level + 1);
            }
          };
          await walk(rawOutline, 0);
          setOutline(flat);
        }
      } catch {
        // ignore outline errors
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t("Не удалось открыть PDF-файл.", "Failed to open PDF file.", "PDF faylni ochib bo'lmadi.")
      );
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    recordRecentTool("reader");
    const handoff = consumePendingFile();
    if (handoff && handoff.type.includes("pdf")) {
      loadFile(handoff);
    }
    return () => {
      if (pdfRef.current) {
        pdfRef.current.destroy().catch(() => {});
        pdfRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist reading position
  useEffect(() => {
    if (!file || !numPages) return;
    setPageInput(String(currentPage));
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${file.name}:${file.size}`, String(currentPage));
    } catch {
      // ignore
    }
  }, [currentPage, file, numPages]);

  // Lazy-render visible pages & track active page in continuous mode
  useEffect(() => {
    if (!pdf || viewMode !== "continuous") return;
    const root = viewportRef.current;
    if (!root) return;
    const obs = new IntersectionObserver(
      (entries) => {
        setVisiblePages((prev) => {
          const next = new Set(prev);
          entries.forEach((entry) => {
            const p = Number((entry.target as HTMLElement).dataset.pageNumber);
            if (entry.isIntersecting && p) {
              next.add(p);
              if (p > 1) next.add(p - 1);
              if (p < numPages) next.add(p + 1);
            }
          });
          return next;
        });
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) {
          const p = Number((visible[0].target as HTMLElement).dataset.pageNumber);
          if (p) setCurrentPage(p);
        }
      },
      { root, rootMargin: "450px 0px", threshold: [0.1, 0.45, 0.75] }
    );
    pageEls.current.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [pdf, numPages, viewMode, scale]);

  const jumpToPage = useCallback(
    (page: number) => {
      const target = Math.max(1, Math.min(numPages || 1, page));
      setCurrentPage(target);
      setPageInput(String(target));
      setVisiblePages((prev) => new Set([...Array.from(prev), target, Math.max(1, target - 1), Math.min(numPages, target + 1)]));
      if (viewMode === "continuous") {
        requestAnimationFrame(() => {
          pageEls.current.get(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }
    },
    [numPages, viewMode]
  );

  // Full-text search across all PDF pages
  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!pdf || !q) {
      setMatches([]);
      setMatchCursor(0);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      const found: SearchMatch[] = [];
      for (let p = 1; p <= pdf.numPages; p++) {
        if (cancelled) return;
        try {
          const page = await pdf.getPage(p);
          const content = await page.getTextContent();
          const full = content.items
            .map((it) => ("str" in it ? it.str : ""))
            .join(" ")
            .toLowerCase();
          let count = 0;
          let pos = 0;
          while ((pos = full.indexOf(q, pos)) !== -1) {
            count++;
            pos += q.length;
          }
          if (count > 0) found.push({ page: p, count });
        } catch {
          // ignore
        }
      }
      if (!cancelled) {
        setMatches(found);
        setMatchCursor(0);
        setSearching(false);
        if (found[0]) jumpToPage(found[0].page);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pdf, searchQuery, jumpToPage]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && pdf) {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      if (e.key === "Escape" && searchOpen) {
        setSearchOpen(false);
        setSearchQuery("");
        return;
      }
      const target = e.target;
      if (target instanceof HTMLElement && target.matches("input,textarea,select")) return;
      if (!pdf) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        if (viewMode !== "continuous") {
          e.preventDefault();
          jumpToPage(currentPage + (viewMode === "spread" ? 2 : 1));
        }
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        if (viewMode !== "continuous") {
          e.preventDefault();
          jumpToPage(currentPage - (viewMode === "spread" ? 2 : 1));
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        setScale((s) => Math.min(3, Number((s + 0.15).toFixed(2))));
      } else if ((e.ctrlKey || e.metaKey) && e.key === "-") {
        e.preventDefault();
        setScale((s) => Math.max(0.4, Number((s - 0.15).toFixed(2))));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pdf, searchOpen, viewMode, currentPage, jumpToPage]);

  // Ctrl+Wheel zoom inside viewport
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setScale((s) => {
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        return Math.max(0.4, Math.min(3.0, Number((s + delta).toFixed(2))));
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [pdf]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await rootRef.current?.requestFullscreen();
    } catch {
      // ignore
    }
  };

  const printFile = () => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const iframe = document.createElement("iframe");
    iframe.style.display = "none";
    iframe.src = url;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(url);
        }, 60_000);
      }
    };
  };

  const openInEditor = () => {
    if (!file) return;
    setPendingFile(file);
    router.push("/tools/edit-pdf");
  };

  const fitWidth = () => {
    const vpW = viewportRef.current?.clientWidth || window.innerWidth - 360;
    const divisor = viewMode === "spread" ? 2 : 1;
    const w = rotation % 180 !== 0 ? baseSize.h : baseSize.w;
    setScale(Number(Math.max(0.4, Math.min(3.0, (vpW - 72) / (Math.max(1, w) * divisor))).toFixed(2)));
  };

  const onDropFile = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped && dropped.name.toLowerCase().endsWith(".pdf")) {
      loadFile(dropped);
    }
  };

  const pagesToRender: number[] = (() => {
    if (!numPages) return [];
    if (viewMode === "single") return [currentPage];
    if (viewMode === "spread") {
      const left = currentPage % 2 === 0 ? currentPage - 1 : currentPage;
      return left + 1 <= numPages ? [left, left + 1] : [left];
    }
    return Array.from({ length: numPages }, (_, i) => i + 1);
  })();

  const activeQuery = searchOpen ? searchQuery.trim() : "";

  return (
    <div
      ref={rootRef}
      className={`reader-shell theme-${readTheme}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={onDropFile}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) loadFile(picked);
          e.target.value = "";
        }}
      />

      {!pdf ? (
        <div className={`reader-empty ${dragActive ? "drag-active" : ""}`}>
          <div className="reader-empty-card">
            <div className="reader-empty-icon">
              <Icon name="book-open" size={32} />
            </div>
            <h1>{t("Встроенный PDF Ридер", "Built-in PDF Reader", "O'rnatilgan PDF O'quvchi")}</h1>
            <p>
              {t(
                "Читайте PDF без браузера: чёткий рендер, выделение и поиск текста, оглавление, сепия и ночной режим.",
                "Read PDFs right here: sharp rendering, text selection, search, contents, sepia and night mode.",
                "PDF fayllarni shu yerda o'qing: tiniq ko'rinish, matn tanlash va qidirish, mundarija, sepiya va tungi rejim."
              )}
            </p>
            {error && (
              <div className="workspace-error" role="alert">
                {error}
              </div>
            )}
            <div className="reader-empty-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
              >
                {loading ? (
                  <>
                    <span className="workspace-spinner" />
                    {t("Открываем…", "Opening…", "Ochilmoqda…")}
                  </>
                ) : (
                  <>
                    <Icon name="file-open" size={17} />
                    {t("Открыть PDF", "Open PDF", "PDF ochish")}
                  </>
                )}
              </button>
            </div>
            <small>
              {t(
                "или просто перетащите файл сюда · 100% локально",
                "or drag and drop a file here · 100% local",
                "yoki faylni shu yerga tashlang · 100% mahalliy"
              )}
            </small>
          </div>
        </div>
      ) : (
        <>
          <div className="reader-toolbar">
            <div className="reader-tb-group">
              <button
                type="button"
                className={`reader-tb-btn ${panelOpen ? "active" : ""}`}
                onClick={() => setPanelOpen((v) => !v)}
                title={t("Миниатюры и оглавление", "Thumbnails & outline", "Miniatyura va mundarija")}
                aria-label={t("Боковая панель страниц", "Toggle pages panel", "Sahifalar paneli")}
              >
                <Icon name="panel-left" size={16} />
              </button>
              <button
                type="button"
                className="reader-tb-btn"
                onClick={() => fileInputRef.current?.click()}
                title={t("Открыть другой PDF", "Open another PDF", "Boshqa PDF ochish")}
              >
                <Icon name="file-open" size={16} />
                <span className="reader-tb-label">{file?.name}</span>
              </button>
            </div>

            <div className="reader-tb-group">
              <button
                type="button"
                className="reader-tb-btn"
                disabled={currentPage <= 1}
                onClick={() => jumpToPage(currentPage - (viewMode === "spread" ? 2 : 1))}
                aria-label={t("Предыдущая страница", "Previous page", "Oldingi sahifa")}
              >
                <Icon name="chevron-left" size={16} />
              </button>
              <form
                className="reader-page-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = Number(pageInput);
                  if (Number.isFinite(n)) jumpToPage(n);
                }}
              >
                <input
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  onBlur={() => {
                    const n = Number(pageInput);
                    if (Number.isFinite(n) && n >= 1) jumpToPage(n);
                    else setPageInput(String(currentPage));
                  }}
                  aria-label={t("Номер страницы", "Page number", "Sahifa raqami")}
                />
                <span>/ {numPages}</span>
              </form>
              <button
                type="button"
                className="reader-tb-btn"
                disabled={currentPage >= numPages}
                onClick={() => jumpToPage(currentPage + (viewMode === "spread" ? 2 : 1))}
                aria-label={t("Следующая страница", "Next page", "Keyingi sahifa")}
              >
                <Icon name="chevron-right" size={16} />
              </button>
            </div>

            <div className="reader-tb-group">
              <button
                type="button"
                className="reader-tb-btn"
                onClick={() => setScale((s) => Math.max(0.4, Number((s - 0.15).toFixed(2))))}
                aria-label={t("Уменьшить", "Zoom out", "Kichiklashtirish")}
              >
                <Icon name="zoom-out" size={16} />
              </button>
              <button
                type="button"
                className="reader-tb-btn reader-zoom-text"
                onClick={fitWidth}
                title={t("По ширине экрана", "Fit width", "Kenglikka moslash")}
              >
                {Math.round(scale * 100)}%
              </button>
              <button
                type="button"
                className="reader-tb-btn"
                onClick={() => setScale((s) => Math.min(3.0, Number((s + 0.15).toFixed(2))))}
                aria-label={t("Увеличить", "Zoom in", "Kattalashtirish")}
              >
                <Icon name="zoom-in" size={16} />
              </button>
            </div>

            <div className="reader-tb-group">
              <div className="reader-segmented" role="group" aria-label={t("Режим просмотра", "View mode", "Ko'rinish rejimi")}>
                <button
                  type="button"
                  className={viewMode === "continuous" ? "active" : ""}
                  onClick={() => setViewMode("continuous")}
                  title={t("Непрерывная лента", "Continuous scroll", "Uzluksiz lentada")}
                >
                  <Icon name="list" size={15} />
                </button>
                <button
                  type="button"
                  className={viewMode === "single" ? "active" : ""}
                  onClick={() => setViewMode("single")}
                  title={t("Одна страница", "Single page", "Bitta sahifa")}
                >
                  <Icon name="square" size={14} />
                </button>
                <button
                  type="button"
                  className={viewMode === "spread" ? "active" : ""}
                  onClick={() => setViewMode("spread")}
                  title={t("Две страницы", "Two-page spread", "Ikki sahifa")}
                >
                  <Icon name="columns" size={15} />
                </button>
              </div>

              <div className="reader-segmented" role="group" aria-label={t("Тема чтения", "Reading theme", "O'qish rejimi")}>
                <button
                  type="button"
                  className={readTheme === "normal" ? "active" : ""}
                  onClick={() => setReadTheme("normal")}
                  title={t("Обычный", "Normal", "Oddiy")}
                >
                  <Icon name="sun" size={14} />
                </button>
                <button
                  type="button"
                  className={readTheme === "sepia" ? "active" : ""}
                  onClick={() => setReadTheme("sepia")}
                  title={t("Сепия", "Sepia", "Sepiya")}
                >
                  <Icon name="book-open" size={14} />
                </button>
                <button
                  type="button"
                  className={readTheme === "night" ? "active" : ""}
                  onClick={() => setReadTheme("night")}
                  title={t("Ночной режим", "Night mode", "Tungi rejim")}
                >
                  <Icon name="moon" size={14} />
                </button>
              </div>

              <button
                type="button"
                className="reader-tb-btn"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                title={t("Повернуть вид на 90°", "Rotate view 90°", "Ko'rinishni 90° aylantirish")}
              >
                <Icon name="rotate" size={15} />
              </button>
              <button
                type="button"
                className={`reader-tb-btn ${searchOpen ? "active" : ""}`}
                onClick={() => {
                  setSearchOpen((v) => !v);
                  if (!searchOpen) requestAnimationFrame(() => searchInputRef.current?.focus());
                }}
                title={t("Поиск по тексту (Ctrl+F)", "Search text (Ctrl+F)", "Matn bo'yicha qidirish (Ctrl+F)")}
              >
                <Icon name="search" size={15} />
              </button>
              <button
                type="button"
                className="reader-tb-btn"
                onClick={printFile}
                title={t("Печать", "Print", "Chop etish")}
              >
                <Icon name="printer" size={15} />
              </button>
              <button
                type="button"
                className="reader-tb-btn"
                onClick={toggleFullscreen}
                title={t("Полный экран", "Fullscreen", "To'liq ekran")}
              >
                <Icon name={isFullscreen ? "minimize" : "maximize"} size={15} />
              </button>
              <button
                type="button"
                className="btn btn-primary reader-edit-btn"
                onClick={openInEditor}
              >
                <Icon name="pen" size={14} />
                <span>{t("Редактировать", "Edit PDF", "Tahrirlash")}</span>
              </button>
            </div>
          </div>

          {searchOpen && (
            <div className="reader-search-bar">
              <Icon name="search" size={15} />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("Поиск в документе…", "Search in document…", "Hujjat ichida qidirish…")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && matches.length) {
                    const next = e.shiftKey
                      ? (matchCursor - 1 + matches.length) % matches.length
                      : (matchCursor + 1) % matches.length;
                    setMatchCursor(next);
                    jumpToPage(matches[next].page);
                  }
                }}
              />
              <span className="reader-search-count">
                {searching
                  ? t("Поиск…", "Searching…", "Qidirilmoqda…")
                  : searchQuery.trim()
                  ? matches.length
                    ? `${matchCursor + 1} / ${matches.length} ${t("стр.", "pages", "sah.")}`
                    : t("Не найдено", "No matches", "Topilmadi")
                  : ""}
              </span>
              <button
                type="button"
                className="icon-button"
                disabled={!matches.length}
                onClick={() => {
                  const prev = (matchCursor - 1 + matches.length) % matches.length;
                  setMatchCursor(prev);
                  jumpToPage(matches[prev].page);
                }}
              >
                <Icon name="chevron-up" size={15} />
              </button>
              <button
                type="button"
                className="icon-button"
                disabled={!matches.length}
                onClick={() => {
                  const next = (matchCursor + 1) % matches.length;
                  setMatchCursor(next);
                  jumpToPage(matches[next].page);
                }}
              >
                <Icon name="chevron-down" size={15} />
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery("");
                }}
              >
                <Icon name="close" size={15} />
              </button>
            </div>
          )}

          <div className="reader-body">
            {panelOpen && (
              <aside className="reader-sidebar">
                <div className="reader-sidebar-tabs">
                  <button
                    type="button"
                    className={panelTab === "thumbs" ? "active" : ""}
                    onClick={() => setPanelTab("thumbs")}
                  >
                    <Icon name="grid" size={14} />
                    {t("Страницы", "Pages", "Sahifalar")}
                  </button>
                  <button
                    type="button"
                    className={panelTab === "outline" ? "active" : ""}
                    onClick={() => setPanelTab("outline")}
                  >
                    <Icon name="bookmark" size={14} />
                    {t("Оглавление", "Contents", "Mundarija")}
                  </button>
                </div>

                {panelTab === "thumbs" ? (
                  <div className="reader-thumbs-list">
                    {Array.from({ length: numPages }, (_, i) => i + 1).map((p) => (
                      <ThumbnailItem
                        key={p}
                        pdf={pdf}
                        pageNumber={p}
                        active={p === currentPage}
                        onClick={() => jumpToPage(p)}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="reader-outline-list">
                    {outline.length === 0 ? (
                      <p className="reader-outline-empty">
                        {t("В этом PDF нет оглавления.", "This PDF has no outline.", "Ushbu PDF da mundarija yo'q.")}
                      </p>
                    ) : (
                      outline.map((entry, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className={`reader-outline-item ${entry.page === currentPage ? "active" : ""}`}
                          style={{ paddingLeft: `${10 + Math.min(entry.level, 4) * 14}px` }}
                          disabled={entry.page === null}
                          onClick={() => entry.page && jumpToPage(entry.page)}
                        >
                          <span>{entry.title}</span>
                          {entry.page !== null && <small>{entry.page}</small>}
                        </button>
                      ))
                    )}
                  </div>
                )}

                {file && (
                  <div className="reader-file-meta">
                    <strong title={file.name}>{file.name}</strong>
                    <span>
                      {numPages} {t("стр.", "pages", "sah.")} · {formatBytes(file.size)}
                    </span>
                  </div>
                )}
              </aside>
            )}

            <div ref={viewportRef} className={`reader-viewport mode-${viewMode}`}>
              <div className={`reader-pages-container mode-${viewMode}`}>
                {pagesToRender.map((p) => (
                  <PdfPageCanvas
                    key={`${file?.name}-${file?.size}-${p}`}
                    pdf={pdf}
                    pageNumber={p}
                    scale={scale}
                    rotation={rotation}
                    searchQuery={activeQuery}
                    isVisible={viewMode !== "continuous" || visiblePages.has(p)}
                    baseWidth={baseSize.w}
                    baseHeight={baseSize.h}
                    onRegisterEl={registerEl}
                  />
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
