"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveLang, tr } from "@/lib/i18n-helper";
import { openPdfDocument, type PDFDocumentProxy } from "@/lib/pdfjs";
import {
  applyWorkbenchChanges,
  fetchPageText,
  fillFormsWorkbench,
  inspectFormsWorkbench,
  inspectPdf,
  saveOrganizedPdf,
  updatePdfMetadata,
  type PageSlot,
  type PdfMetadataFields,
  type PdfTextLine,
  type WorkbenchOp,
} from "@/lib/workbench-api";
import { useApp } from "./Providers";
import Icon from "./Icon";
import { PageCanvas } from "./workbench/PageCanvas";
import { PagesSidebar } from "./workbench/PagesSidebar";
import { InspectorPanel } from "./workbench/InspectorPanel";
import { EditorRibbon } from "./workbench/EditorRibbon";
import {
  clonePageSlot,
  createPageSlots,
  DEFAULT_EDITOR_SETTINGS,
  triggerBlobDownload,
  type DocumentTab,
  type EditorSettings,
  type EditorTool,
  type InspectorTab,
  type LayerItem,
  type LeftPanelTab,
  type OptionalContentConfigLike,
  type OutlineEntry,
  type ReadTheme,
  type SearchMatch,
} from "./workbench/types";
import "./reader.css";

const STORAGE_PREFIX = "pdf-toolkit-reader-pos:";

let tabSeq = 0;

function isPasswordError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = "name" in err ? String((err as { name?: unknown }).name || "") : "";
  const msg = "message" in err ? String((err as { message?: unknown }).message || "") : "";
  return name === "PasswordException" || /password/i.test(msg);
}

function isWrongPasswordError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? Number((err as { code?: unknown }).code) : 0;
  const msg = "message" in err ? String((err as { message?: unknown }).message || "") : "";
  return code === 2 || /incorrect password/i.test(msg);
}

async function parseOutline(
  doc: PDFDocumentProxy,
  fallbackTitle: string
): Promise<OutlineEntry[]> {
  try {
    const rawOutline = await doc.getOutline();
    if (!rawOutline?.length) return [];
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
          // ignore unresolvable destination
        }
        flat.push({ title: item.title || fallbackTitle, page: pageNum, level });
        if (item.items?.length) await walk(item.items, level + 1);
      }
    };
    await walk(rawOutline, 0);
    return flat;
  } catch {
    return [];
  }
}

async function parseOptionalContent(
  doc: PDFDocumentProxy
): Promise<{ config: OptionalContentConfigLike | null; layers: LayerItem[] }> {
  try {
    if (typeof doc.getOptionalContentConfig !== "function") {
      return { config: null, layers: [] };
    }
    const cfg = (await doc.getOptionalContentConfig({ intent: "display" })) as OptionalContentConfigLike | null;
    if (!cfg || typeof cfg.getGroups !== "function") {
      return { config: null, layers: [] };
    }
    const groups = cfg.getGroups();
    if (!groups || typeof groups !== "object") {
      return { config: null, layers: [] };
    }
    const layers: LayerItem[] = Object.entries(groups).map(([id, group]) => ({
      id,
      name: group?.name || id,
      visible: typeof cfg.isVisible === "function" ? Boolean(cfg.isVisible(id)) : true,
    }));
    return { config: layers.length ? cfg : null, layers };
  } catch {
    return { config: null, layers: [] };
  }
}

function pagesChanged(tab: DocumentTab): boolean {
  return (
    tab.pages.length !== tab.numSourcePages ||
    tab.pages.some((p, idx) => p.sourcePage !== idx + 1 || p.rotation !== 0)
  );
}

function buildBackendOps(tab: DocumentTab): Record<string, unknown>[] {
  const slotPageMap = new Map<string, number>();
  tab.pages.forEach((p, idx) => slotPageMap.set(p.id, idx + 1));

  const out: Record<string, unknown>[] = [];
  for (const op of tab.ops) {
    const page = slotPageMap.get(op.slotId);
    if (!page) continue;
    const { id: _id, slotId: _slotId, ...rest } = op as Record<string, unknown>;
    void _id;
    void _slotId;
    delete rest.originalText;
    out.push({ ...rest, page });
  }
  return out;
}

type PendingPasswordPrompt = {
  file: File;
  wrongPassword: boolean;
  replaceTabId?: string;
};

type ClosedTabEntry = {
  file: File;
  password?: string;
};

type ToastState = {
  message: string;
  isError: boolean;
};

export function PdfReader({ locale }: { locale: string }) {
  const lang = resolveLang(locale);
  const t = (ru: string, en: string, uz: string) => tr(lang, ru, en, uz);
  const { recordRecentTool, consumePendingFile } = useApp();

  const [tabs, setTabs] = useState<DocumentTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [closedTabs, setClosedTabs] = useState<ClosedTabEntry[]>([]);

  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [leftPanelTab, setLeftPanelTab] = useState<LeftPanelTab>("pages");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("info");
  const [readTheme, setReadTheme] = useState<ReadTheme>("normal");
  const [readMode, setReadMode] = useState(false);

  // Stage 2 Edit Studio state
  const [editStudioOpen, setEditStudioOpen] = useState(false);
  const [editorTool, setEditorTool] = useState<EditorTool>("select");
  const [editorSettings, setEditorSettings] = useState<EditorSettings>(() => ({
    ...DEFAULT_EDITOR_SETTINGS,
    stampText: lang === "ru" ? "УТВЕРЖДЕНО" : lang === "uz" ? "TASDIQLANGAN" : "APPROVED",
  }));
  const [selectedOpId, setSelectedOpId] = useState<string | null>(null);
  const [textLinesCache, setTextLinesCache] = useState<Record<string, PdfTextLine[]>>({});
  const fetchingTextKeysRef = useRef<Set<string>>(new Set());

  const [pageInput, setPageInput] = useState("1");
  const [visiblePages, setVisiblePages] = useState<Set<number>>(new Set([1, 2, 3]));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [redacting, setRedacting] = useState(false);
  const [error, setError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Search & Replace state
  const [searchOpen, setSearchOpen] = useState(false);
  const [findReplaceOpen, setFindReplaceOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [replaceCaseSensitive, setReplaceCaseSensitive] = useState(false);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [matchCursor, setMatchCursor] = useState(0);
  const [searching, setSearching] = useState(false);

  // Password prompt modal
  const [passwordPrompt, setPasswordPrompt] = useState<PendingPasswordPrompt | null>(null);
  const [passwordInput, setPasswordInput] = useState("");

  // Toast
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const pageEls = useRef<Map<number, HTMLDivElement>>(new Map());
  const tabsRef = useRef<DocumentTab[]>([]);

  useEffect(() => {
    tabsRef.current = tabs;
  }, [tabs]);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) || null;

  const notify = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const toggleLeftPanel = useCallback(() => {
    setLeftPanelOpen((prev) => {
      const next = !prev;
      if (next && typeof window !== "undefined" && window.innerWidth < 980) {
        setInspectorOpen(false);
      }
      return next;
    });
  }, []);

  const toggleInspectorPanel = useCallback(() => {
    setInspectorOpen((prev) => {
      const next = !prev;
      if (next && typeof window !== "undefined" && window.innerWidth < 980) {
        setLeftPanelOpen(false);
      }
      return next;
    });
  }, []);

  const clearTabTextCache = useCallback((tabId: string) => {
    const prefix = `${tabId}:`;
    setTextLinesCache((prev) => {
      const next: Record<string, PdfTextLine[]> = {};
      let changed = false;
      Object.entries(prev).forEach(([k, v]) => {
        if (k.startsWith(prefix)) changed = true;
        else next[k] = v;
      });
      return changed ? next : prev;
    });
    Array.from(fetchingTextKeysRef.current).forEach((k) => {
      if (k.startsWith(prefix)) fetchingTextKeysRef.current.delete(k);
    });
  }, []);

  const registerEl = useCallback((displayPage: number, el: HTMLDivElement | null) => {
    if (el) pageEls.current.set(displayPage, el);
    else pageEls.current.delete(displayPage);
  }, []);

  const updateTab = useCallback((tabId: string, updater: (tab: DocumentTab) => DocumentTab) => {
    setTabs((prev) => prev.map((tab) => (tab.id === tabId ? updater(tab) : tab)));
  }, []);

  const runInspect = useCallback(
    async (tabId: string, file: File, password?: string) => {
      updateTab(tabId, (tab) => ({ ...tab, inspectLoading: true, inspectError: "" }));
      try {
        const result = await inspectPdf(file, password);
        updateTab(tabId, (tab) => ({
          ...tab,
          inspect: result,
          inspectLoading: false,
          inspectError: "",
        }));
      } catch (e) {
        updateTab(tabId, (tab) => ({
          ...tab,
          inspectLoading: false,
          inspectError:
            e instanceof Error
              ? e.message
              : t(
                  "Не удалось проанализировать документ",
                  "Failed to inspect document",
                  "Hujjatni tahlil qilib bo'lmadi"
                ),
        }));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [updateTab]
  );

  const openFile = useCallback(
    async (
      nextFile: File,
      options?: { password?: string; replaceTabId?: string; keepPage?: number; keepScale?: number }
    ): Promise<boolean> => {
      setError("");
      setLoading(true);
      try {
        const doc = await openPdfDocument(nextFile, options?.password);
        const firstPage = await doc.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        const vpW = viewportRef.current?.clientWidth || window.innerWidth - 380;
        const fitScale =
          options?.keepScale ??
          Number(Math.max(0.6, Math.min(2.0, (vpW - 72) / Math.max(1, vp.width))).toFixed(2));

        let startPage = options?.keepPage ?? 1;
        if (!options?.replaceTabId) {
          try {
            const saved = Number(localStorage.getItem(`${STORAGE_PREFIX}${nextFile.name}:${nextFile.size}`));
            if (saved >= 1 && saved <= doc.numPages) startPage = saved;
          } catch {
            // ignore
          }
        }
        startPage = Math.max(1, Math.min(doc.numPages, startPage));

        const [outline, ocg] = await Promise.all([
          parseOutline(doc, t("Раздел", "Section", "Bo'lim")),
          parseOptionalContent(doc),
        ]);

        const tabId = options?.replaceTabId || `tab-${Date.now()}-${++tabSeq}`;
        if (options?.replaceTabId) {
          clearTabTextCache(options.replaceTabId);
        }

        const newTab: DocumentTab = {
          id: tabId,
          file: nextFile,
          name: nextFile.name,
          size: nextFile.size,
          password: options?.password,
          pdf: doc,
          optionalContentConfig: ocg.config,
          layers: ocg.layers,
          layerVersion: 0,
          numSourcePages: doc.numPages,
          pages: createPageSlots(doc.numPages),
          ops: [],
          history: [],
          future: [],
          dirty: false,
          baseSize: { w: vp.width, h: vp.height },
          currentPage: startPage,
          scale: fitScale,
          viewRotation: 0,
          viewMode: "continuous",
          outline,
          inspect: null,
          inspectLoading: true,
          inspectError: "",
          formFields: null,
          formLoading: false,
          formValues: {},
        };

        if (options?.replaceTabId) {
          const old = tabsRef.current.find((item) => item.id === options.replaceTabId);
          setTabs((prev) =>
            prev.map((item) =>
              item.id === options.replaceTabId
                ? {
                    ...newTab,
                    viewMode: item.viewMode,
                    viewRotation: item.viewRotation,
                  }
                : item
            )
          );
          if (old?.pdf && old.pdf !== doc) {
            old.pdf.destroy().catch(() => {});
          }
        } else {
          setTabs((prev) => [...prev, newTab]);
          setActiveTabId(tabId);
        }

        setSelectedOpId(null);
        pageEls.current.clear();
        setPageInput(String(startPage));
        setVisiblePages(
          new Set([
            Math.max(1, startPage - 1),
            startPage,
            Math.min(doc.numPages, startPage + 1),
            Math.min(doc.numPages, startPage + 2),
          ])
        );
        setPasswordPrompt(null);
        setPasswordInput("");
        void runInspect(tabId, nextFile, options?.password);
        return true;
      } catch (e) {
        if (isPasswordError(e)) {
          setPasswordPrompt({
            file: nextFile,
            wrongPassword: isWrongPasswordError(e) && Boolean(options?.password),
            replaceTabId: options?.replaceTabId,
          });
          setPasswordInput("");
          return false;
        }
        const msg =
          e instanceof Error
            ? e.message
            : t("Не удалось открыть PDF-файл.", "Failed to open PDF file.", "PDF faylni ochib bo'lmadi.");
        setError(msg);
        notify(msg, true);
        return false;
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clearTabTextCache, notify, runInspect]
  );

  const openMultipleFiles = useCallback(
    async (fileList: File[]) => {
      const pdfs = fileList.filter((f) => f.name.toLowerCase().endsWith(".pdf") || f.type.includes("pdf"));
      if (!pdfs.length) return;
      for (const f of pdfs) {
        const ok = await openFile(f);
        if (!ok) break;
      }
    },
    [openFile]
  );

  useEffect(() => {
    recordRecentTool("reader");
    const handoff = consumePendingFile();
    if (handoff && (handoff.type.includes("pdf") || handoff.name.toLowerCase().endsWith(".pdf"))) {
      void openFile(handoff);
    }
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      tabsRef.current.forEach((tab) => {
        tab.pdf.destroy().catch(() => {});
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset per-tab transient refs when switching tabs
  useEffect(() => {
    pageEls.current.clear();
    setSelectedOpId(null);
    if (!activeTab) return;
    setPageInput(String(activeTab.currentPage));
    setVisiblePages(
      new Set([
        Math.max(1, activeTab.currentPage - 1),
        activeTab.currentPage,
        Math.min(activeTab.pages.length, activeTab.currentPage + 1),
        Math.min(activeTab.pages.length, activeTab.currentPage + 2),
      ])
    );
    setMatches([]);
    setMatchCursor(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTabId]);

  // Persist reading position
  useEffect(() => {
    if (!activeTab || !activeTab.pages.length) return;
    setPageInput(String(activeTab.currentPage));
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${activeTab.name}:${activeTab.size}`, String(activeTab.currentPage));
    } catch {
      // ignore
    }
  }, [activeTab?.id, activeTab?.name, activeTab?.size, activeTab?.currentPage, activeTab?.pages.length]);

  // Lazy-load interactive AcroForm fields when Forms inspector tab is opened
  useEffect(() => {
    if (!inspectorOpen || inspectorTab !== "forms" || !activeTab) return;
    if (activeTab.inspect?.isEncrypted || activeTab.formFields !== null || activeTab.formLoading) return;
    const targetId = activeTab.id;
    const targetFile = activeTab.file;
    updateTab(targetId, (tab) => ({ ...tab, formLoading: true }));
    inspectFormsWorkbench(targetFile)
      .then((res) => {
        const initValues: Record<string, string | boolean> = {};
        res.fields.forEach((f) => {
          if (f.type.toLowerCase().includes("check")) initValues[f.name] = Boolean(f.checked);
          else initValues[f.name] = String(f.value ?? "");
        });
        updateTab(targetId, (tab) => ({
          ...tab,
          formFields: res.fields,
          formLoading: false,
          formValues: initValues,
        }));
      })
      .catch(() => {
        updateTab(targetId, (tab) => ({ ...tab, formFields: [], formLoading: false }));
      });
  }, [inspectorOpen, inspectorTab, activeTab?.id, activeTab?.formFields, activeTab?.formLoading, activeTab?.inspect?.isEncrypted, activeTab?.file, updateTab]);

  const displayPagesToRender: number[] = useMemo(() => {
    if (!activeTab || !activeTab.pages.length) return [];
    const total = activeTab.pages.length;
    if (activeTab.viewMode === "single") return [Math.min(activeTab.currentPage, total)];
    if (activeTab.viewMode === "spread") {
      const cur = Math.min(activeTab.currentPage, total);
      const left = cur % 2 === 0 ? cur - 1 : cur;
      return left + 1 <= total ? [left, left + 1] : [left];
    }
    return Array.from({ length: total }, (_, i) => i + 1);
  }, [activeTab]);

  // Lazy-fetch page text lines for in-place editing
  useEffect(() => {
    if (!activeTab || editorTool !== "edit-text" || !editStudioOpen) return;
    displayPagesToRender.forEach((displayNum) => {
      if (activeTab.viewMode === "continuous" && !visiblePages.has(displayNum)) return;
      const slot = activeTab.pages[displayNum - 1];
      if (!slot) return;
      const totalRot = (((slot.rotation + activeTab.viewRotation) % 360) + 360) % 360;
      const cacheKey = `${activeTab.id}:${slot.sourcePage}:${totalRot}`;
      if (textLinesCache[cacheKey] || fetchingTextKeysRef.current.has(cacheKey)) return;
      fetchingTextKeysRef.current.add(cacheKey);
      fetchPageText(activeTab.file, slot.sourcePage, totalRot, activeTab.password)
        .then((res) => {
          setTextLinesCache((prev) => ({ ...prev, [cacheKey]: res.lines }));
        })
        .catch(() => {
          setTextLinesCache((prev) => ({ ...prev, [cacheKey]: [] }));
        })
        .finally(() => {
          fetchingTextKeysRef.current.delete(cacheKey);
        });
    });
  }, [activeTab, editorTool, editStudioOpen, displayPagesToRender, visiblePages, textLinesCache]);

  const jumpToPage = useCallback(
    (displayPage: number) => {
      if (!activeTab) return;
      const total = activeTab.pages.length || 1;
      const target = Math.max(1, Math.min(total, displayPage));
      updateTab(activeTab.id, (tab) => ({ ...tab, currentPage: target }));
      setPageInput(String(target));
      setVisiblePages((prev) =>
        new Set([...Array.from(prev), target, Math.max(1, target - 1), Math.min(total, target + 1)])
      );
      if (activeTab.viewMode === "continuous") {
        requestAnimationFrame(() => {
          pageEls.current.get(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }
    },
    [activeTab, updateTab]
  );

  // Lazy-render visible pages & track active page in continuous mode
  useEffect(() => {
    if (!activeTab || activeTab.viewMode !== "continuous") return;
    const root = viewportRef.current;
    if (!root) return;
    const total = activeTab.pages.length;
    const obs = new IntersectionObserver(
      (entries) => {
        setVisiblePages((prev) => {
          const next = new Set(prev);
          entries.forEach((entry) => {
            const p = Number((entry.target as HTMLElement).dataset.pageNumber);
            if (entry.isIntersecting && p) {
              next.add(p);
              if (p > 1) next.add(p - 1);
              if (p < total) next.add(p + 1);
            }
          });
          return next;
        });
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) {
          const p = Number((visible[0].target as HTMLElement).dataset.pageNumber);
          if (p) {
            updateTab(activeTab.id, (tab) => (tab.currentPage === p ? tab : { ...tab, currentPage: p }));
          }
        }
      },
      { root, rootMargin: "450px 0px", threshold: [0.1, 0.45, 0.75] }
    );
    pageEls.current.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [activeTab?.id, activeTab?.viewMode, activeTab?.scale, activeTab?.pages.length, updateTab]);

  // Full-text search across active tab's current pages order
  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!activeTab || !q) {
      setMatches([]);
      setMatchCursor(0);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const pdfDoc = activeTab.pdf;
    const slots = activeTab.pages;
    const timer = setTimeout(async () => {
      const found: SearchMatch[] = [];
      const textCache = new Map<number, string>();
      for (let i = 0; i < slots.length; i++) {
        if (cancelled) return;
        const src = slots[i].sourcePage;
        try {
          let full = textCache.get(src);
          if (full === undefined) {
            const page = await pdfDoc.getPage(src);
            const content = await page.getTextContent();
            full = content.items
              .map((it) => ("str" in it ? it.str : ""))
              .join(" ")
              .toLowerCase();
            textCache.set(src, full);
          }
          let count = 0;
          let pos = 0;
          while ((pos = full.indexOf(q, pos)) !== -1) {
            count++;
            pos += q.length;
          }
          if (count > 0) found.push({ displayPage: i + 1, sourcePage: src, count });
        } catch {
          // ignore
        }
      }
      if (!cancelled) {
        setMatches(found);
        setMatchCursor(0);
        setSearching(false);
        if (found[0]) jumpToPage(found[0].displayPage);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab?.id, activeTab?.pages, searchQuery]);

  // ---- Unified Undo/Redo mutations (pages + editor ops) ----
  const isTabDirty = (tab: DocumentTab, nextPages: PageSlot[], nextOps: WorkbenchOp[]) => {
    if (nextOps.length > 0) return true;
    return (
      nextPages.length !== tab.numSourcePages ||
      nextPages.some((p, i) => p.sourcePage !== i + 1 || p.rotation !== 0)
    );
  };

  const applyPageMutation = useCallback(
    (tabId: string, mutate: (pages: PageSlot[]) => PageSlot[], nextPage?: number) => {
      updateTab(tabId, (tab) => {
        const updated = mutate(tab.pages);
        if (!updated.length) return tab;
        const clampedPage =
          nextPage !== undefined
            ? Math.max(1, Math.min(updated.length, nextPage))
            : Math.max(1, Math.min(updated.length, tab.currentPage));
        return {
          ...tab,
          history: [...tab.history.slice(-49), { pages: tab.pages, ops: tab.ops }],
          future: [],
          pages: updated,
          currentPage: clampedPage,
          dirty: isTabDirty(tab, updated, tab.ops),
        };
      });
    },
    [updateTab]
  );

  const handleAddOp = useCallback(
    (op: WorkbenchOp) => {
      if (!activeTab) return;
      updateTab(activeTab.id, (tab) => {
        const nextOps = [...tab.ops, op];
        return {
          ...tab,
          history: [...tab.history.slice(-49), { pages: tab.pages, ops: tab.ops }],
          future: [],
          ops: nextOps,
          dirty: true,
        };
      });
      setSelectedOpId(op.id);
    },
    [activeTab, updateTab]
  );

  const handleDeleteOp = useCallback(
    (opId: string) => {
      if (!activeTab) return;
      updateTab(activeTab.id, (tab) => {
        const nextOps = tab.ops.filter((o) => o.id !== opId);
        return {
          ...tab,
          history: [...tab.history.slice(-49), { pages: tab.pages, ops: tab.ops }],
          future: [],
          ops: nextOps,
          dirty: isTabDirty(tab, tab.pages, nextOps),
        };
      });
      setSelectedOpId((prev) => (prev === opId ? null : prev));
    },
    [activeTab, updateTab]
  );

  const handleReorderPages = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (!activeTab || fromIdx === toIdx) return;
      applyPageMutation(
        activeTab.id,
        (pages) => {
          const next = [...pages];
          const [moved] = next.splice(fromIdx, 1);
          next.splice(toIdx, 0, moved);
          return next;
        },
        toIdx + 1
      );
    },
    [activeTab, applyPageMutation]
  );

  const handleRotatePages = useCallback(
    (ids: string[], delta: number) => {
      if (!activeTab || !ids.length) return;
      const set = new Set(ids);
      applyPageMutation(activeTab.id, (pages) =>
        pages.map((p) => (set.has(p.id) ? { ...p, rotation: (((p.rotation + delta) % 360) + 360) % 360 } : p))
      );
    },
    [activeTab, applyPageMutation]
  );

  const handleDuplicatePage = useCallback(
    (id: string) => {
      if (!activeTab) return;
      const idx = activeTab.pages.findIndex((p) => p.id === id);
      if (idx === -1) return;
      applyPageMutation(
        activeTab.id,
        (pages) => {
          const next = [...pages];
          next.splice(idx + 1, 0, clonePageSlot(pages[idx]));
          return next;
        },
        idx + 2
      );
    },
    [activeTab, applyPageMutation]
  );

  const handleDeletePages = useCallback(
    (ids: string[]) => {
      if (!activeTab || !ids.length) return;
      const set = new Set(ids);
      if (activeTab.pages.length - set.size < 1) {
        notify(
          t("В документе должна остаться хотя бы 1 страница", "At least 1 page must remain", "Hujjatda kamida 1 ta sahifa qolishi kerak"),
          true
        );
        return;
      }
      applyPageMutation(activeTab.id, (pages) => pages.filter((p) => !set.has(p.id)));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeTab, applyPageMutation, notify]
  );

  const handleUndo = useCallback(() => {
    if (!activeTab || !activeTab.history.length) return;
    updateTab(activeTab.id, (tab) => {
      const previous = tab.history[tab.history.length - 1];
      return {
        ...tab,
        pages: previous.pages,
        ops: previous.ops,
        history: tab.history.slice(0, -1),
        future: [{ pages: tab.pages, ops: tab.ops }, ...tab.future.slice(0, 49)],
        currentPage: Math.min(tab.currentPage, previous.pages.length),
        dirty: isTabDirty(tab, previous.pages, previous.ops),
      };
    });
  }, [activeTab, updateTab]);

  const handleRedo = useCallback(() => {
    if (!activeTab || !activeTab.future.length) return;
    updateTab(activeTab.id, (tab) => {
      const next = tab.future[0];
      return {
        ...tab,
        pages: next.pages,
        ops: next.ops,
        history: [...tab.history, { pages: tab.pages, ops: tab.ops }],
        future: tab.future.slice(1),
        currentPage: Math.min(tab.currentPage, next.pages.length),
        dirty: isTabDirty(tab, next.pages, next.ops),
      };
    });
  }, [activeTab, updateTab]);

  const handleToggleLayer = useCallback(
    (layerId: string) => {
      if (!activeTab || !activeTab.optionalContentConfig) return;
      const layer = activeTab.layers.find((l) => l.id === layerId);
      if (!layer) return;
      const nextVisible = !layer.visible;
      try {
        activeTab.optionalContentConfig.setVisibility?.(layerId, nextVisible);
      } catch {
        return;
      }
      updateTab(activeTab.id, (tab) => ({
        ...tab,
        layers: tab.layers.map((l) => (l.id === layerId ? { ...l, visible: nextVisible } : l)),
        layerVersion: tab.layerVersion + 1,
      }));
    },
    [activeTab, updateTab]
  );

  // ---- Atomic Save (pages + edits + redactions + annotations) ----
  const handleSave = useCallback(async () => {
    if (!activeTab || saving) return;
    setSaving(true);
    try {
      const order = pagesChanged(activeTab)
        ? activeTab.pages.map((p) => ({ page: p.sourcePage, rotation: p.rotation }))
        : null;
      const backendOps = buildBackendOps(activeTab);

      let blob: Blob;
      if (order || backendOps.length > 0) {
        const res = await applyWorkbenchChanges(activeTab.file, backendOps, order, activeTab.password);
        blob = res.blob;
      } else {
        blob = activeTab.file;
      }

      const savedFile = new File([blob], activeTab.name, { type: "application/pdf" });
      triggerBlobDownload(blob, activeTab.name);
      await openFile(savedFile, {
        password: activeTab.password,
        replaceTabId: activeTab.id,
        keepPage: Math.min(activeTab.currentPage, activeTab.pages.length),
        keepScale: activeTab.scale,
      });
      notify(t("Документ сохранён", "Document saved", "Hujjat saqlandi"));
    } catch (e) {
      notify(
        e instanceof Error
          ? e.message
          : t("Не удалось сохранить PDF", "Failed to save PDF", "PDF faylni saqlab bo'lmadi"),
        true
      );
    } finally {
      setSaving(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, saving, openFile, notify]);

  // ---- Find & Replace across document ----
  const handleReplaceAll = useCallback(async () => {
    const findText = searchQuery;
    if (!activeTab || !findText.trim() || replacing) return;
    setReplacing(true);
    try {
      const order = pagesChanged(activeTab)
        ? activeTab.pages.map((p) => ({ page: p.sourcePage, rotation: p.rotation }))
        : null;
      const backendOps = [
        ...buildBackendOps(activeTab),
        {
          type: "replace_text",
          find: findText,
          replace: replaceQuery,
          caseSensitive: replaceCaseSensitive,
        },
      ];
      const { blob, replaceCount } = await applyWorkbenchChanges(
        activeTab.file,
        backendOps,
        order,
        activeTab.password
      );
      if (replaceCount === 0) {
        notify(
          t("Совпадений для замены не найдено", "No matches found to replace", "Almashtirish uchun moslik topilmadi"),
          true
        );
        return;
      }
      const updatedFile = new File([blob], activeTab.name, { type: "application/pdf" });
      await openFile(updatedFile, {
        password: activeTab.password,
        replaceTabId: activeTab.id,
        keepPage: activeTab.currentPage,
        keepScale: activeTab.scale,
      });
      notify(
        t(
          `Заменено вхождений: ${replaceCount}`,
          `Replaced ${replaceCount} occurrence(s)`,
          `Almashtirildi: ${replaceCount}`
        )
      );
    } catch (e) {
      notify(
        e instanceof Error
          ? e.message
          : t("Не удалось выполнить замену", "Failed to replace text", "Matnni almashtirib bo'lmadi"),
        true
      );
    } finally {
      setReplacing(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, searchQuery, replaceQuery, replaceCaseSensitive, replacing, openFile, notify]);

  // ---- Quick Redact Phrase across document ----
  const handleRedactPhrase = useCallback(
    async (phrase: string) => {
      if (!activeTab || !phrase.trim() || redacting) return;
      setRedacting(true);
      try {
        const order = pagesChanged(activeTab)
          ? activeTab.pages.map((p) => ({ page: p.sourcePage, rotation: p.rotation }))
          : null;
        const backendOps = [
          ...buildBackendOps(activeTab),
          { type: "redact_text", text: phrase.trim(), fill: "#000000" },
        ];
        const { blob, redactCount } = await applyWorkbenchChanges(
          activeTab.file,
          backendOps,
          order,
          activeTab.password
        );
        if (redactCount === 0) {
          notify(
            t("Фраза не найдена в документе", "Phrase not found in document", "Ibora hujjatda topilmadi"),
            true
          );
          return;
        }
        const updatedFile = new File([blob], activeTab.name, { type: "application/pdf" });
        await openFile(updatedFile, {
          password: activeTab.password,
          replaceTabId: activeTab.id,
          keepPage: activeTab.currentPage,
          keepScale: activeTab.scale,
        });
        notify(
          t(
            `Физически скрыто совпадений: ${redactCount}`,
            `Permanently redacted ${redactCount} match(es)`,
            `Butunlay yashirildi: ${redactCount}`
          )
        );
      } catch (e) {
        notify(
          e instanceof Error
            ? e.message
            : t("Не удалось скрыть текст", "Failed to redact phrase", "Matnni yashirib bo'lmadi"),
          true
        );
      } finally {
        setRedacting(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeTab, redacting, openFile, notify]
  );

  // ---- Save metadata from Inspector ----
  const handleSaveMetadata = useCallback(
    async (meta: Pick<PdfMetadataFields, "title" | "author" | "subject" | "keywords">) => {
      if (!activeTab) return;
      try {
        let sourceFile = activeTab.file;
        if (activeTab.dirty) {
          const order = pagesChanged(activeTab)
            ? activeTab.pages.map((p) => ({ page: p.sourcePage, rotation: p.rotation }))
            : null;
          const res = await applyWorkbenchChanges(
            activeTab.file,
            buildBackendOps(activeTab),
            order,
            activeTab.password
          );
          sourceFile = new File([res.blob], activeTab.name, { type: "application/pdf" });
        }
        const blob = await updatePdfMetadata(sourceFile, meta, activeTab.password);
        const updatedFile = new File([blob], activeTab.name, { type: "application/pdf" });
        triggerBlobDownload(blob, activeTab.name);
        await openFile(updatedFile, {
          password: activeTab.password,
          replaceTabId: activeTab.id,
          keepPage: activeTab.currentPage,
          keepScale: activeTab.scale,
        });
        notify(t("Метаданные обновлены", "Metadata updated", "Metama'lumotlar yangilandi"));
      } catch (e) {
        notify(
          e instanceof Error
            ? e.message
            : t("Не удалось обновить метаданные", "Failed to update metadata", "Metama'lumotlarni yangilab bo'lmadi"),
          true
        );
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeTab, openFile, notify]
  );

  // ---- Save interactive AcroForms from Inspector ----
  const handleSaveForms = useCallback(async () => {
    if (!activeTab) return;
    try {
      let sourceFile = activeTab.file;
      if (activeTab.dirty) {
        const order = pagesChanged(activeTab)
          ? activeTab.pages.map((p) => ({ page: p.sourcePage, rotation: p.rotation }))
          : null;
        const res = await applyWorkbenchChanges(
          activeTab.file,
          buildBackendOps(activeTab),
          order,
          activeTab.password
        );
        sourceFile = new File([res.blob], activeTab.name, { type: "application/pdf" });
      }
      const blob = await fillFormsWorkbench(sourceFile, activeTab.formValues);
      const updatedFile = new File([blob], activeTab.name, { type: "application/pdf" });
      triggerBlobDownload(blob, activeTab.name);
      await openFile(updatedFile, {
        password: activeTab.password,
        replaceTabId: activeTab.id,
        keepPage: activeTab.currentPage,
        keepScale: activeTab.scale,
      });
      notify(t("Формы сохранены", "Form fields saved", "Formalar saqlandi"));
    } catch (e) {
      notify(
        e instanceof Error
          ? e.message
          : t("Не удалось сохранить формы", "Failed to save form fields", "Formalarni saqlab bo'lmadi"),
        true
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, openFile, notify]);

  // ---- Close / Reopen Tabs ----
  const closeTab = useCallback(
    (tabId: string) => {
      const target = tabsRef.current.find((item) => item.id === tabId);
      if (!target) return;
      if (target.dirty) {
        const ok = window.confirm(
          t(
            `В файле «${target.name}» есть несохранённые изменения. Закрыть вкладку?`,
            `"${target.name}" has unsaved changes. Close this tab?`,
            `"${target.name}" faylida saqlanmagan o'zgarishlar bor. Varaqani yopasizmi?`
          )
        );
        if (!ok) return;
      }
      clearTabTextCache(tabId);
      setClosedTabs((prev) => [{ file: target.file, password: target.password }, ...prev.slice(0, 9)]);
      target.pdf.destroy().catch(() => {});
      setTabs((prev) => {
        const idx = prev.findIndex((item) => item.id === tabId);
        const remaining = prev.filter((item) => item.id !== tabId);
        if (activeTabId === tabId) {
          const nextTab = remaining[Math.min(idx, remaining.length - 1)] || null;
          setActiveTabId(nextTab?.id ?? null);
        }
        return remaining;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeTabId, clearTabTextCache]
  );

  const reopenClosedTab = useCallback(() => {
    const [latest, ...rest] = closedTabs;
    if (!latest) return;
    setClosedTabs(rest);
    void openFile(latest.file, { password: latest.password });
  }, [closedTabs, openFile]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && e.shiftKey && key === "t" && closedTabs.length) {
        e.preventDefault();
        reopenClosedTab();
        return;
      }
      if (e.key === "F4") {
        e.preventDefault();
        if (e.shiftKey) toggleLeftPanel();
        else toggleInspectorPanel();
        return;
      }
      if (e.key === "Escape") {
        if (passwordPrompt) {
          setPasswordPrompt(null);
          return;
        }
        if (readMode) {
          setReadMode(false);
          return;
        }
        if (searchOpen) {
          setSearchOpen(false);
          setFindReplaceOpen(false);
          setSearchQuery("");
          return;
        }
        if (editorTool !== "select") {
          setEditorTool("select");
          return;
        }
      }
      if (!activeTab) return;

      if (mod && key === "f") {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      if (mod && key === "h") {
        e.preventDefault();
        setSearchOpen(true);
        setFindReplaceOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      if (mod && key === "s") {
        e.preventDefault();
        void handleSave();
        return;
      }

      const target = e.target;
      const inInput = target instanceof HTMLElement && target.matches("input,textarea,select");
      if (inInput) return;

      if (mod && key === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (mod && (key === "y" || (key === "z" && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        if (activeTab.viewMode !== "continuous") {
          e.preventDefault();
          jumpToPage(activeTab.currentPage + (activeTab.viewMode === "spread" ? 2 : 1));
        }
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        if (activeTab.viewMode !== "continuous") {
          e.preventDefault();
          jumpToPage(activeTab.currentPage - (activeTab.viewMode === "spread" ? 2 : 1));
        }
      } else if (mod && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        updateTab(activeTab.id, (tab) => ({ ...tab, scale: Math.min(3, Number((tab.scale + 0.15).toFixed(2))) }));
      } else if (mod && e.key === "-") {
        e.preventDefault();
        updateTab(activeTab.id, (tab) => ({ ...tab, scale: Math.max(0.4, Number((tab.scale - 0.15).toFixed(2))) }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    activeTab,
    closedTabs.length,
    searchOpen,
    readMode,
    editorTool,
    passwordPrompt,
    handleSave,
    handleUndo,
    handleRedo,
    jumpToPage,
    reopenClosedTab,
    toggleInspectorPanel,
    toggleLeftPanel,
    updateTab,
  ]);

  // Ctrl+Wheel zoom inside viewport
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !activeTab) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      updateTab(activeTab.id, (tab) => {
        const delta = e.deltaY < 0 ? 0.1 : -0.1;
        return { ...tab, scale: Math.max(0.4, Math.min(3.0, Number((tab.scale + delta).toFixed(2)))) };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [activeTab?.id, updateTab]);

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

  const printFile = async () => {
    if (!activeTab) return;
    try {
      const targetFile = activeTab.dirty
        ? new File([await saveOrganizedPdf(activeTab.file, activeTab.pages)], activeTab.name, {
            type: "application/pdf",
          })
        : activeTab.file;
      const url = URL.createObjectURL(targetFile);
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
    } catch {
      // ignore print errors
    }
  };

  const fitWidth = () => {
    if (!activeTab) return;
    const vpW = viewportRef.current?.clientWidth || window.innerWidth - 360;
    const divisor = activeTab.viewMode === "spread" ? 2 : 1;
    const w = activeTab.viewRotation % 180 !== 0 ? activeTab.baseSize.h : activeTab.baseSize.w;
    const nextScale = Number(Math.max(0.4, Math.min(3.0, (vpW - 72) / (Math.max(1, w) * divisor))).toFixed(2));
    updateTab(activeTab.id, (tab) => ({ ...tab, scale: nextScale }));
  };

  const onDropFile = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length) void openMultipleFiles(files);
  };

  const activeQuery = searchOpen ? searchQuery.trim() : "";

  return (
    <div
      ref={rootRef}
      className={`reader-shell theme-${readTheme} ${readMode ? "wb-read-mode" : ""}`}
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
        multiple
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          if (picked.length) void openMultipleFiles(picked);
          e.target.value = "";
        }}
      />

      {!activeTab ? (
        <div className={`reader-empty ${dragActive ? "drag-active" : ""}`}>
          <div className="reader-empty-card">
            <div className="reader-empty-icon">
              <Icon name="book-open" size={32} />
            </div>
            <h1>{t("PDF Ридер и Студия", "PDF Reader & Workbench", "PDF O'quvchi va Studiya")}</h1>
            <p>
              {t(
                "Открывайте несколько PDF во вкладках, редактируйте текст прямо внутри файла, ставьте штампы и заметки, используйте цензуру (Redact), заполняйте формы и организуйте страницы.",
                "Open multiple PDFs in tabs, edit existing text in place, add stamps and notes, permanently redact content, fill forms and organize pages.",
                "Bir nechta PDF fayllarni varaqalarda oching, matnni ichidan tahrirlang, shtamp va izoh qo'shing, senzura qiling, formalarni to'ldiring va sahifalarni tartiblang."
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
              {closedTabs.length > 0 && (
                <button type="button" className="btn btn-secondary" onClick={reopenClosedTab}>
                  <Icon name="rotate-ccw" size={15} />
                  {t("Вернуть закрытую вкладку", "Reopen closed tab", "Yopilgan varaqani ochish")}
                </button>
              )}
            </div>
            <small>
              {t(
                "Можно перетащить сразу несколько PDF · 100% локально",
                "Drop multiple PDFs at once · 100% local",
                "Bir nechta PDF faylni tashlashingiz mumkin · 100% mahalliy"
              )}
            </small>
          </div>
        </div>
      ) : (
        <>
          {/* Multi-tab bar */}
          {!readMode && (
            <div className="wb-tabbar" role="tablist" aria-label={t("Открытые документы", "Open documents", "Ochiq hujjatlar")}>
              <div className="wb-tabs-scroll">
                {tabs.map((tab) => (
                  <div
                    key={tab.id}
                    role="tab"
                    tabIndex={0}
                    aria-selected={tab.id === activeTab.id}
                    className={`wb-tab ${tab.id === activeTab.id ? "active" : ""}`}
                    onClick={() => setActiveTabId(tab.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setActiveTabId(tab.id);
                      }
                    }}
                  >
                    {tab.dirty && (
                      <span
                        className="wb-tab-dirty"
                        title={t("Есть несохранённые изменения", "Unsaved changes", "Saqlanmagan o'zgarishlar bor")}
                      />
                    )}
                    <Icon name="file" size={13} className="wb-tab-icon" />
                    <span className="wb-tab-name" title={tab.name}>
                      {tab.name}
                    </span>
                    <small className="wb-tab-pages">{tab.pages.length}</small>
                    <button
                      type="button"
                      className="wb-tab-close"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      aria-label={t("Закрыть вкладку", "Close tab", "Varaqani yopish")}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="wb-tab-add"
                onClick={() => fileInputRef.current?.click()}
                title={t("Открыть ещё PDF", "Open another PDF", "Yana PDF ochish")}
                aria-label={t("Открыть новый PDF", "Open new PDF", "Yangi PDF ochish")}
              >
                <Icon name="plus" size={15} />
              </button>
            </div>
          )}

          {/* Main Toolbar */}
          {!readMode && (
            <div className="reader-toolbar">
              <div className="reader-tb-group">
                <button
                  type="button"
                  className={`reader-tb-btn ${leftPanelOpen ? "active" : ""}`}
                  onClick={toggleLeftPanel}
                  title={t("Левая панель (Shift+F4)", "Left sidebar (Shift+F4)", "Chap panel (Shift+F4)")}
                  aria-label={t("Боковая панель страниц", "Toggle pages panel", "Sahifalar paneli")}
                >
                  <Icon name="panel-left" size={16} />
                </button>
                <button
                  type="button"
                  className="reader-tb-btn"
                  disabled={!activeTab.history.length}
                  onClick={handleUndo}
                  title={t("Отменить (Ctrl+Z)", "Undo (Ctrl+Z)", "Bekor qilish (Ctrl+Z)")}
                  aria-label={t("Отменить", "Undo", "Bekor qilish")}
                >
                  <Icon name="undo" size={15} />
                </button>
                <button
                  type="button"
                  className="reader-tb-btn"
                  disabled={!activeTab.future.length}
                  onClick={handleRedo}
                  title={t("Повторить (Ctrl+Y)", "Redo (Ctrl+Y)", "Qaytarish (Ctrl+Y)")}
                  aria-label={t("Повторить", "Redo", "Qaytarish")}
                >
                  <Icon name="redo" size={15} />
                </button>
                <button
                  type="button"
                  className={`reader-tb-btn wb-save-btn ${activeTab.dirty ? "dirty" : ""}`}
                  disabled={saving}
                  onClick={() => void handleSave()}
                  title={t("Сохранить PDF (Ctrl+S)", "Save PDF (Ctrl+S)", "PDF saqlash (Ctrl+S)")}
                >
                  <Icon name={saving ? "loader" : "save"} size={15} />
                  {activeTab.dirty && <span className="wb-save-label">{t("Сохранить", "Save", "Saqlash")}</span>}
                </button>
              </div>

              <div className="reader-tb-group">
                <button
                  type="button"
                  className="reader-tb-btn"
                  disabled={activeTab.currentPage <= 1}
                  onClick={() => jumpToPage(activeTab.currentPage - (activeTab.viewMode === "spread" ? 2 : 1))}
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
                      else setPageInput(String(activeTab.currentPage));
                    }}
                    aria-label={t("Номер страницы", "Page number", "Sahifa raqami")}
                  />
                  <span>/ {activeTab.pages.length}</span>
                </form>
                <button
                  type="button"
                  className="reader-tb-btn"
                  disabled={activeTab.currentPage >= activeTab.pages.length}
                  onClick={() => jumpToPage(activeTab.currentPage + (activeTab.viewMode === "spread" ? 2 : 1))}
                  aria-label={t("Следующая страница", "Next page", "Keyingi sahifa")}
                >
                  <Icon name="chevron-right" size={16} />
                </button>
              </div>

              <div className="reader-tb-group">
                <button
                  type="button"
                  className="reader-tb-btn"
                  onClick={() =>
                    updateTab(activeTab.id, (tab) => ({
                      ...tab,
                      scale: Math.max(0.4, Number((tab.scale - 0.15).toFixed(2))),
                    }))
                  }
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
                  {Math.round(activeTab.scale * 100)}%
                </button>
                <button
                  type="button"
                  className="reader-tb-btn"
                  onClick={() =>
                    updateTab(activeTab.id, (tab) => ({
                      ...tab,
                      scale: Math.min(3.0, Number((tab.scale + 0.15).toFixed(2))),
                    }))
                  }
                  aria-label={t("Увеличить", "Zoom in", "Kattalashtirish")}
                >
                  <Icon name="zoom-in" size={16} />
                </button>
              </div>

              <div className="reader-tb-group">
                <div className="reader-segmented" role="group" aria-label={t("Режим просмотра", "View mode", "Ko'rinish rejimi")}>
                  <button
                    type="button"
                    className={activeTab.viewMode === "continuous" ? "active" : ""}
                    onClick={() => updateTab(activeTab.id, (tab) => ({ ...tab, viewMode: "continuous" }))}
                    title={t("Непрерывная лента", "Continuous scroll", "Uzluksiz lentada")}
                  >
                    <Icon name="list" size={15} />
                  </button>
                  <button
                    type="button"
                    className={activeTab.viewMode === "single" ? "active" : ""}
                    onClick={() => updateTab(activeTab.id, (tab) => ({ ...tab, viewMode: "single" }))}
                    title={t("Одна страница", "Single page", "Bitta sahifa")}
                  >
                    <Icon name="square" size={14} />
                  </button>
                  <button
                    type="button"
                    className={activeTab.viewMode === "spread" ? "active" : ""}
                    onClick={() => updateTab(activeTab.id, (tab) => ({ ...tab, viewMode: "spread" }))}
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
                  onClick={() =>
                    updateTab(activeTab.id, (tab) => ({
                      ...tab,
                      viewRotation: (tab.viewRotation + 90) % 360,
                    }))
                  }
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
                  title={t("Поиск (Ctrl+F)", "Search (Ctrl+F)", "Qidiruv (Ctrl+F)")}
                >
                  <Icon name="search" size={15} />
                </button>
                <button
                  type="button"
                  className="reader-tb-btn"
                  onClick={() => setReadMode(true)}
                  title={t("Режим чтения без панелей", "Distraction-free Read mode", "Chalg'itmaydigan o'qish rejimi")}
                >
                  <Icon name="book-open" size={15} />
                </button>
                <button
                  type="button"
                  className="reader-tb-btn"
                  onClick={() => void printFile()}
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
                  className={`reader-tb-btn ${inspectorOpen ? "active" : ""}`}
                  onClick={toggleInspectorPanel}
                  title={t("Инспектор свойств (F4)", "Document inspector (F4)", "Hujjat inspektori (F4)")}
                  aria-label={t("Свойства документа", "Toggle inspector", "Inspektor paneli")}
                >
                  <Icon name="panel-right" size={16} />
                </button>
                <button
                  type="button"
                  className={`btn ${editStudioOpen ? "btn-primary" : "btn-secondary"} reader-edit-btn`}
                  onClick={() =>
                    setEditStudioOpen((prev) => {
                      const next = !prev;
                      if (!next) setEditorTool("select");
                      return next;
                    })
                  }
                  aria-pressed={editStudioOpen}
                >
                  <Icon name="pen" size={14} />
                  <span>{t("Редактировать", "Edit Studio", "Tahrirlash")}</span>
                </button>
              </div>
            </div>
          )}

          {/* Stage 2 Edit Studio Ribbon */}
          {editStudioOpen && !readMode && (
            <EditorRibbon
              locale={locale}
              tool={editorTool}
              settings={editorSettings}
              redacting={redacting}
              onSelectTool={setEditorTool}
              onChangeSettings={(patch) => setEditorSettings((prev) => ({ ...prev, ...patch }))}
              onToggleFindReplace={() => {
                setSearchOpen(true);
                setFindReplaceOpen((v) => !v);
                requestAnimationFrame(() => searchInputRef.current?.focus());
              }}
              onRedactPhrase={(phrase) => void handleRedactPhrase(phrase)}
            />
          )}

          {readMode && (
            <button
              type="button"
              className="wb-readmode-exit"
              onClick={() => setReadMode(false)}
              title={t("Выйти из режима чтения (Esc)", "Exit Read mode (Esc)", "O'qish rejimidan chiqish (Esc)")}
            >
              <Icon name="minimize" size={14} />
              <span>{t("Выйти из режима чтения", "Exit Read mode", "Rejimdan chiqish")}</span>
            </button>
          )}

          {/* Search & Replace Bar */}
          {searchOpen && !readMode && (
            <div className="reader-search-bar wb-search-wrap">
              <div className="wb-search-row">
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
                      jumpToPage(matches[next].displayPage);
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
                    jumpToPage(matches[prev].displayPage);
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
                    jumpToPage(matches[next].displayPage);
                  }}
                >
                  <Icon name="chevron-down" size={15} />
                </button>
                <button
                  type="button"
                  className={`reader-tb-btn ${findReplaceOpen ? "active" : ""}`}
                  onClick={() => setFindReplaceOpen((v) => !v)}
                  title={t("Найти и заменить (Ctrl+H)", "Find & Replace (Ctrl+H)", "Topish va almashtirish (Ctrl+H)")}
                >
                  <Icon name="replace" size={14} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => {
                    setSearchOpen(false);
                    setFindReplaceOpen(false);
                    setSearchQuery("");
                  }}
                >
                  <Icon name="close" size={15} />
                </button>
              </div>

              {findReplaceOpen && (
                <form
                  className="wb-replace-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleReplaceAll();
                  }}
                >
                  <Icon name="replace" size={14} />
                  <input
                    value={replaceQuery}
                    onChange={(e) => setReplaceQuery(e.target.value)}
                    placeholder={t("Заменить на…", "Replace with…", "Almashtirish…")}
                  />
                  <label className="wb-case-toggle">
                    <input
                      type="checkbox"
                      checked={replaceCaseSensitive}
                      onChange={(e) => setReplaceCaseSensitive(e.target.checked)}
                    />
                    <span>{t("Учитывать регистр", "Match case", "Registr")}</span>
                  </label>
                  <button
                    type="submit"
                    className="btn btn-primary wb-replace-btn"
                    disabled={!searchQuery.trim() || replacing}
                  >
                    {replacing
                      ? t("Заменяем…", "Replacing…", "Almashtirilmoqda…")
                      : t("Заменить все", "Replace all", "Hammasini almashtirish")}
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="reader-body">
            {leftPanelOpen && !readMode && (
              <PagesSidebar
                locale={locale}
                activeTab={leftPanelTab}
                onChangeTab={setLeftPanelTab}
                file={activeTab.file}
                fileName={activeTab.name}
                fileSize={activeTab.size}
                password={activeTab.password}
                pdf={activeTab.pdf}
                pages={activeTab.pages}
                currentPage={activeTab.currentPage}
                outline={activeTab.outline}
                layers={activeTab.layers}
                optionalContentConfig={activeTab.optionalContentConfig}
                layerVersion={activeTab.layerVersion}
                attachments={activeTab.inspect?.attachments || []}
                inspectLoading={activeTab.inspectLoading}
                inspectError={activeTab.inspectError}
                onJumpToDisplayPage={jumpToPage}
                onReorderPages={handleReorderPages}
                onRotatePages={handleRotatePages}
                onDuplicatePage={handleDuplicatePage}
                onDeletePages={handleDeletePages}
                onToggleLayer={handleToggleLayer}
                onNotify={notify}
              />
            )}

            <div ref={viewportRef} className={`reader-viewport mode-${activeTab.viewMode}`}>
              <div className={`reader-pages-container mode-${activeTab.viewMode}`}>
                {displayPagesToRender.map((displayNum) => {
                  const slot = activeTab.pages[displayNum - 1];
                  if (!slot) return null;
                  const totalRot = (((slot.rotation + activeTab.viewRotation) % 360) + 360) % 360;
                  const cacheKey = `${activeTab.id}:${slot.sourcePage}:${totalRot}`;
                  const pageOps = activeTab.ops.filter((op) => op.slotId === slot.id);
                  const existingAnnots = (activeTab.inspect?.annotations || []).filter(
                    (a) => a.page === slot.sourcePage
                  );
                  return (
                    <PageCanvas
                      key={`${activeTab.id}-${slot.id}`}
                      locale={locale}
                      pdf={activeTab.pdf}
                      slotId={slot.id}
                      sourcePage={slot.sourcePage}
                      displayNumber={displayNum}
                      slotRotation={slot.rotation}
                      viewRotation={activeTab.viewRotation}
                      scale={activeTab.scale}
                      searchQuery={activeQuery}
                      isVisible={activeTab.viewMode !== "continuous" || visiblePages.has(displayNum)}
                      baseWidth={activeTab.baseSize.w}
                      baseHeight={activeTab.baseSize.h}
                      optionalContentConfig={activeTab.optionalContentConfig}
                      layerVersion={activeTab.layerVersion}
                      editorTool={editStudioOpen ? editorTool : "select"}
                      editorSettings={editorSettings}
                      pageOps={pageOps}
                      existingAnnots={existingAnnots}
                      textLines={textLinesCache[cacheKey] || []}
                      selectedOpId={selectedOpId}
                      onSelectOp={setSelectedOpId}
                      onAddOp={handleAddOp}
                      onDeleteOp={handleDeleteOp}
                      onRegisterEl={registerEl}
                    />
                  );
                })}
              </div>
            </div>

            {inspectorOpen && !readMode && (
              <InspectorPanel
                locale={locale}
                fileName={activeTab.name}
                fileSize={activeTab.size}
                pages={activeTab.pages}
                inspect={activeTab.inspect}
                loading={activeTab.inspectLoading}
                error={activeTab.inspectError}
                ops={activeTab.ops}
                formFields={activeTab.formFields}
                formLoading={activeTab.formLoading}
                formValues={activeTab.formValues}
                activeTab={inspectorTab}
                onChangeTab={setInspectorTab}
                onSaveMetadata={handleSaveMetadata}
                onJumpToDisplayPage={jumpToPage}
                onDeleteOp={handleDeleteOp}
                onChangeFormValue={(name, val) =>
                  updateTab(activeTab.id, (tab) => ({
                    ...tab,
                    formValues: { ...tab.formValues, [name]: val },
                  }))
                }
                onSaveForms={handleSaveForms}
                onClose={() => setInspectorOpen(false)}
              />
            )}
          </div>
        </>
      )}

      {/* Password prompt modal */}
      {passwordPrompt && (
        <div className="wb-modal-backdrop" role="dialog" aria-modal="true">
          <form
            className="wb-password-modal"
            onSubmit={(e) => {
              e.preventDefault();
              void openFile(passwordPrompt.file, {
                password: passwordInput,
                replaceTabId: passwordPrompt.replaceTabId,
              });
            }}
          >
            <div className="wb-modal-head">
              <Icon name="lock" size={20} />
              <h3>{t("Защищённый PDF", "Protected PDF", "Himoyalangan PDF")}</h3>
            </div>
            <p>
              {t(
                `Файл «${passwordPrompt.file.name}» защищён паролем.`,
                `"${passwordPrompt.file.name}" is password-protected.`,
                `"${passwordPrompt.file.name}" parol bilan himoyalangan.`
              )}
            </p>
            {passwordPrompt.wrongPassword && (
              <div className="workspace-error" role="alert">
                {t("Неверный пароль. Попробуйте снова.", "Incorrect password. Please try again.", "Noto'g'ri parol. Qaytadan urining.")}
              </div>
            )}
            <input
              type="password"
              autoFocus
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder={t("Введите пароль", "Enter password", "Parolni kiriting")}
            />
            <div className="wb-modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setPasswordPrompt(null);
                  setPasswordInput("");
                }}
              >
                {t("Отмена", "Cancel", "Bekor qilish")}
              </button>
              <button type="submit" className="btn btn-primary" disabled={!passwordInput || loading}>
                {t("Открыть", "Unlock", "Ochish")}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toast notification */}
      {toast && (
        <div className={`wb-toast ${toast.isError ? "error" : ""}`} role="status">
          <Icon name={toast.isError ? "alert" : "check-circle"} size={15} />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
