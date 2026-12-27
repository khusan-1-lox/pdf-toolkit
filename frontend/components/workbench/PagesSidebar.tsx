"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "@/lib/pdfjs";
import type { PageSlot, PdfAttachmentInfo } from "@/lib/workbench-api";
import { downloadPdfAttachment, saveOrganizedPdf } from "@/lib/workbench-api";
import { resolveLang, tr } from "@/lib/i18n-helper";
import Icon from "../Icon";
import {
  formatBytes,
  triggerBlobDownload,
  type LayerItem,
  type LeftPanelTab,
  type OptionalContentConfigLike,
  type OutlineEntry,
} from "./types";

function ThumbnailCard({
  pdf,
  slot,
  displayNumber,
  active,
  selected,
  canDelete,
  dropPosition,
  isDragging,
  optionalContentConfig,
  layerVersion,
  t,
  onSelectPage,
  onToggleSelect,
  onRotate,
  onDuplicate,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  pdf: PDFDocumentProxy;
  slot: PageSlot;
  displayNumber: number;
  active: boolean;
  selected: boolean;
  canDelete: boolean;
  dropPosition: "before" | "after" | null;
  isDragging: boolean;
  optionalContentConfig: OptionalContentConfigLike | null;
  layerVersion: number;
  t: (ru: string, en: string, uz: string) => string;
  onSelectPage: () => void;
  onToggleSelect: () => void;
  onRotate: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(displayNumber <= 12);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || visible) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: "240px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    (async () => {
      try {
        const page = await pdf.getPage(slot.sourcePage);
        if (cancelled) return;
        const rot = (((page.rotate + slot.rotation) % 360) + 360) % 360;
        const vp0 = page.getViewport({ scale: 1, rotation: rot });
        const scale = Math.min(0.24, 152 / Math.max(1, vp0.width));
        const vp = page.getViewport({ scale, rotation: rot });
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const params: Record<string, unknown> = { canvasContext: ctx, viewport: vp };
        if (optionalContentConfig) {
          params.optionalContentConfigPromise = Promise.resolve(optionalContentConfig);
        }
        task = page.render(params as Parameters<typeof page.render>[0]) as unknown as {
          cancel: () => void;
          promise: Promise<void>;
        };
        await task.promise;
      } catch {
        // ignore cancelled render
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
  }, [pdf, slot.sourcePage, slot.rotation, visible, optionalContentConfig, layerVersion]);

  const cls = [
    "wb-thumb-card",
    active ? "active" : "",
    selected ? "selected" : "",
    isDragging ? "dragging" : "",
    dropPosition === "before" ? "drop-before" : "",
    dropPosition === "after" ? "drop-after" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      ref={cardRef}
      className={cls}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <div className="wb-thumb-top">
        <label
          className="wb-thumb-check"
          onClick={(e) => e.stopPropagation()}
          title={t("Выбрать страницу", "Select page", "Sahifani tanlash")}
        >
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelect}
            aria-label={`${t("Выбрать страницу", "Select page", "Sahifani tanlash")} ${displayNumber}`}
          />
        </label>
        <span className="wb-thumb-drag" aria-hidden="true">
          <Icon name="grip" size={13} />
        </span>
        <div className="wb-thumb-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="wb-thumb-act"
            onClick={onRotate}
            title={t("Повернуть на 90°", "Rotate 90°", "90° aylantirish")}
            aria-label={t("Повернуть страницу", "Rotate page", "Sahifani aylantirish")}
          >
            <Icon name="rotate" size={12} />
          </button>
          <button
            type="button"
            className="wb-thumb-act"
            onClick={onDuplicate}
            title={t("Дублировать страницу", "Duplicate page", "Sahifani nusxalash")}
            aria-label={t("Дублировать страницу", "Duplicate page", "Sahifani nusxalash")}
          >
            <Icon name="copy" size={12} />
          </button>
          <button
            type="button"
            className="wb-thumb-act danger"
            disabled={!canDelete}
            onClick={onDelete}
            title={t("Удалить страницу", "Delete page", "Sahifani o'chirish")}
            aria-label={t("Удалить страницу", "Delete page", "Sahifani o'chirish")}
          >
            <Icon name="trash" size={12} />
          </button>
        </div>
      </div>

      <button
        type="button"
        className="wb-thumb-body"
        onClick={onSelectPage}
        aria-current={active ? "page" : undefined}
      >
        <div className="reader-thumb-box">
          <canvas ref={canvasRef} />
        </div>
        <span className="wb-thumb-num">
          {displayNumber}
          {slot.sourcePage !== displayNumber && (
            <small className="wb-thumb-src"> (#{slot.sourcePage})</small>
          )}
          {slot.rotation !== 0 && <small className="wb-thumb-rot"> {slot.rotation}°</small>}
        </span>
      </button>
    </div>
  );
}

export function PagesSidebar({
  locale,
  activeTab,
  onChangeTab,
  file,
  fileName,
  fileSize,
  password,
  pdf,
  pages,
  currentPage,
  outline,
  layers,
  optionalContentConfig,
  layerVersion,
  attachments,
  inspectLoading,
  inspectError,
  onJumpToDisplayPage,
  onReorderPages,
  onRotatePages,
  onDuplicatePage,
  onDeletePages,
  onToggleLayer,
  onNotify,
}: {
  locale: string;
  activeTab: LeftPanelTab;
  onChangeTab: (tab: LeftPanelTab) => void;
  file: File;
  fileName: string;
  fileSize: number;
  password?: string;
  pdf: PDFDocumentProxy;
  pages: PageSlot[];
  currentPage: number;
  outline: OutlineEntry[];
  layers: LayerItem[];
  optionalContentConfig: OptionalContentConfigLike | null;
  layerVersion: number;
  attachments: PdfAttachmentInfo[];
  inspectLoading: boolean;
  inspectError: string;
  onJumpToDisplayPage: (page: number) => void;
  onReorderPages: (fromIdx: number, toIdx: number) => void;
  onRotatePages: (ids: string[], delta: number) => void;
  onDuplicatePage: (id: string) => void;
  onDeletePages: (ids: string[]) => void;
  onToggleLayer: (layerId: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const lang = resolveLang(locale);
  const t = (ru: string, en: string, uz: string) => tr(lang, ru, en, uz);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ idx: number; pos: "before" | "after" } | null>(null);
  const [bookmarkQuery, setBookmarkQuery] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [downloadingAtt, setDownloadingAtt] = useState<string | null>(null);

  // Drop stale selections whenever pages array changes (undo/redo/delete/tab switch)
  useEffect(() => {
    const valid = new Set(pages.map((p) => p.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => valid.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [pages]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleExtractSelected = async () => {
    const chosen = pages.filter((p) => selectedSet.has(p.id));
    if (!chosen.length) return;
    setExtracting(true);
    try {
      const blob = await saveOrganizedPdf(file, chosen);
      const base = fileName.replace(/\.pdf$/i, "");
      triggerBlobDownload(blob, `${base}-extracted.pdf`);
      onNotify(
        t(
          `Извлечено страниц: ${chosen.length}`,
          `Extracted ${chosen.length} page(s)`,
          `${chosen.length} ta sahifa ajratildi`
        )
      );
    } catch (e) {
      onNotify(
        e instanceof Error
          ? e.message
          : t("Не удалось извлечь страницы", "Failed to extract pages", "Sahifalarni ajratib bo'lmadi"),
        true
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleDeleteSelected = () => {
    if (!selectedIds.length) return;
    if (selectedIds.length >= pages.length) {
      onNotify(
        t("В документе должна остаться хотя бы 1 страница", "At least 1 page must remain", "Hujjatda kamida 1 ta sahifa qolishi kerak"),
        true
      );
      return;
    }
    onDeletePages(selectedIds);
    setSelectedIds([]);
  };

  // Filter outline entries while keeping ancestor headings visible
  const filteredOutline = useMemo(() => {
    const q = bookmarkQuery.trim().toLowerCase();
    if (!q) return outline.map((entry, idx) => ({ entry, idx, matched: false }));

    const keep = new Set<number>();
    const matchedIndices = new Set<number>();
    const stack: { idx: number; level: number }[] = [];

    outline.forEach((entry, idx) => {
      while (stack.length && stack[stack.length - 1].level >= entry.level) {
        stack.pop();
      }
      if (entry.title.toLowerCase().includes(q)) {
        matchedIndices.add(idx);
        keep.add(idx);
        stack.forEach((ancestor) => keep.add(ancestor.idx));
      }
      stack.push({ idx, level: entry.level });
    });

    return outline
      .map((entry, idx) => ({ entry, idx, matched: matchedIndices.has(idx) }))
      .filter((item) => keep.has(item.idx));
  }, [outline, bookmarkQuery]);

  const sourceToDisplayPage = useMemo(() => {
    const map = new Map<number, number>();
    pages.forEach((p, i) => {
      if (!map.has(p.sourcePage)) map.set(p.sourcePage, i + 1);
    });
    return map;
  }, [pages]);

  const handleDownloadAttachment = async (att: PdfAttachmentInfo) => {
    setDownloadingAtt(att.name);
    try {
      const result = await downloadPdfAttachment(file, att.name, password);
      triggerBlobDownload(result.blob, result.filename || att.filename);
    } catch (e) {
      onNotify(
        e instanceof Error
          ? e.message
          : t("Не удалось скачать вложение", "Failed to download attachment", "Ilovani yuklab bo'lmadi"),
        true
      );
    } finally {
      setDownloadingAtt(null);
    }
  };

  return (
    <aside className="reader-sidebar wb-sidebar">
      <div className="wb-sidebar-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "pages"}
          className={activeTab === "pages" ? "active" : ""}
          onClick={() => onChangeTab("pages")}
          title={t("Страницы", "Pages", "Sahifalar")}
        >
          <Icon name="grid" size={14} />
          <span>{t("Стр.", "Pages", "Sah.")}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "outline"}
          className={activeTab === "outline" ? "active" : ""}
          onClick={() => onChangeTab("outline")}
          title={t("Закладки", "Bookmarks", "Xatcho'plar")}
        >
          <Icon name="bookmark" size={14} />
          <span>{t("Огл.", "Outline", "Mund.")}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "layers"}
          className={activeTab === "layers" ? "active" : ""}
          onClick={() => onChangeTab("layers")}
          title={t("Слои", "Layers", "Qatlamlar")}
        >
          <Icon name="layers" size={14} />
          {layers.length > 0 && <em className="wb-tab-badge">{layers.length}</em>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "attachments"}
          className={activeTab === "attachments" ? "active" : ""}
          onClick={() => onChangeTab("attachments")}
          title={t("Вложения", "Attachments", "Ilovalar")}
        >
          <Icon name="paperclip" size={14} />
          {attachments.length > 0 && <em className="wb-tab-badge">{attachments.length}</em>}
        </button>
      </div>

      {activeTab === "pages" && (
        <>
          {selectedIds.length > 0 && (
            <div className="wb-select-bar">
              <span className="wb-select-count">
                {t(`Выбрано: ${selectedIds.length}`, `${selectedIds.length} selected`, `Tanlangan: ${selectedIds.length}`)}
              </span>
              <div className="wb-select-btns">
                <button
                  type="button"
                  className="wb-mini-btn"
                  onClick={() => onRotatePages(selectedIds, 90)}
                  title={t("Повернуть выбранные", "Rotate selected", "Tanlanganlarni aylantirish")}
                >
                  <Icon name="rotate" size={13} />
                </button>
                <button
                  type="button"
                  className="wb-mini-btn"
                  disabled={extracting}
                  onClick={handleExtractSelected}
                  title={t("Извлечь в новый PDF", "Extract to new PDF", "Yangi PDF ga ajratish")}
                >
                  <Icon name="extract" size={13} />
                </button>
                <button
                  type="button"
                  className="wb-mini-btn danger"
                  disabled={selectedIds.length >= pages.length}
                  onClick={handleDeleteSelected}
                  title={t("Удалить выбранные", "Delete selected", "Tanlanganlarni o'chirish")}
                >
                  <Icon name="trash" size={13} />
                </button>
                <button
                  type="button"
                  className="wb-mini-btn"
                  onClick={() => setSelectedIds([])}
                  title={t("Снять выделение", "Clear selection", "Tanlovni bekor qilish")}
                >
                  <Icon name="close" size={13} />
                </button>
              </div>
            </div>
          )}

          <div className="reader-thumbs-list">
            {pages.map((slot, idx) => (
              <ThumbnailCard
                key={slot.id}
                pdf={pdf}
                slot={slot}
                displayNumber={idx + 1}
                active={idx + 1 === currentPage}
                selected={selectedSet.has(slot.id)}
                canDelete={pages.length > 1}
                isDragging={dragIdx === idx}
                dropPosition={dropTarget && dropTarget.idx === idx ? dropTarget.pos : null}
                optionalContentConfig={optionalContentConfig}
                layerVersion={layerVersion}
                t={t}
                onSelectPage={() => onJumpToDisplayPage(idx + 1)}
                onToggleSelect={() => toggleSelect(slot.id)}
                onRotate={() => onRotatePages([slot.id], 90)}
                onDuplicate={() => onDuplicatePage(slot.id)}
                onDelete={() => onDeletePages([slot.id])}
                onDragStart={(e) => {
                  setDragIdx(idx);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", String(idx));
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos = e.clientY - rect.top < rect.height / 2 ? "before" : "after";
                  if (!dropTarget || dropTarget.idx !== idx || dropTarget.pos !== pos) {
                    setDropTarget({ idx, pos });
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const fromRaw = dragIdx ?? Number(e.dataTransfer.getData("text/plain"));
                  if (Number.isInteger(fromRaw) && fromRaw >= 0 && fromRaw < pages.length) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const after = e.clientY - rect.top >= rect.height / 2;
                    let target = idx + (after ? 1 : 0);
                    if (fromRaw < target) target -= 1;
                    if (fromRaw !== target) onReorderPages(fromRaw, target);
                  }
                  setDragIdx(null);
                  setDropTarget(null);
                }}
                onDragEnd={() => {
                  setDragIdx(null);
                  setDropTarget(null);
                }}
              />
            ))}
          </div>
        </>
      )}

      {activeTab === "outline" && (
        <div className="wb-panel-scroll">
          {outline.length > 0 && (
            <div className="wb-outline-search">
              <Icon name="search" size={13} />
              <input
                value={bookmarkQuery}
                onChange={(e) => setBookmarkQuery(e.target.value)}
                placeholder={t("Фильтр закладок…", "Filter bookmarks…", "Xatcho'plarni filtrlash…")}
              />
              {bookmarkQuery && (
                <button
                  type="button"
                  className="wb-clear-btn"
                  onClick={() => setBookmarkQuery("")}
                  aria-label={t("Очистить", "Clear", "Tozalash")}
                >
                  <Icon name="close" size={12} />
                </button>
              )}
            </div>
          )}
          <div className="reader-outline-list">
            {outline.length === 0 ? (
              <p className="reader-outline-empty">
                {t("В этом PDF нет оглавления.", "This PDF has no outline.", "Ushbu PDF da mundarija yo'q.")}
              </p>
            ) : filteredOutline.length === 0 ? (
              <p className="reader-outline-empty">
                {t("Ничего не найдено.", "No matching bookmarks.", "Mos xatcho'plar topilmadi.")}
              </p>
            ) : (
              filteredOutline.map(({ entry, idx, matched }) => {
                const displayPage = entry.page !== null ? sourceToDisplayPage.get(entry.page) ?? null : null;
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`reader-outline-item ${displayPage === currentPage ? "active" : ""} ${
                      matched ? "matched" : ""
                    }`}
                    style={{ paddingLeft: `${10 + Math.min(entry.level, 4) * 14}px` }}
                    disabled={displayPage === null}
                    onClick={() => displayPage && onJumpToDisplayPage(displayPage)}
                  >
                    <span title={entry.title}>{entry.title}</span>
                    {displayPage !== null && <small>{displayPage}</small>}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeTab === "layers" && (
        <div className="wb-panel-scroll wb-list-pad">
          {layers.length === 0 ? (
            <p className="reader-outline-empty">
              {t("В этом PDF нет слоёв (OCG).", "This PDF has no optional layers.", "Ushbu PDF da qatlamlar (OCG) yo'q.")}
            </p>
          ) : (
            layers.map((layer) => (
              <button
                key={layer.id}
                type="button"
                className={`wb-layer-item ${layer.visible ? "on" : "off"}`}
                onClick={() => onToggleLayer(layer.id)}
              >
                <Icon name={layer.visible ? "eye" : "eye-off"} size={15} />
                <span title={layer.name}>{layer.name}</span>
              </button>
            ))
          )}
        </div>
      )}

      {activeTab === "attachments" && (
        <div className="wb-panel-scroll wb-list-pad">
          {inspectLoading ? (
            <p className="reader-outline-empty">{t("Загрузка вложений…", "Loading attachments…", "Ilovalar yuklanmoqda…")}</p>
          ) : inspectError ? (
            <p className="reader-outline-empty">{inspectError}</p>
          ) : attachments.length === 0 ? (
            <p className="reader-outline-empty">
              {t("В этом PDF нет вложений.", "This PDF has no attachments.", "Ushbu PDF da ilovalar yo'q.")}
            </p>
          ) : (
            attachments.map((att) => (
              <div key={att.name} className="wb-attachment-item">
                <div className="wb-attachment-meta">
                  <strong title={att.filename}>{att.filename}</strong>
                  <span>
                    {formatBytes(att.size)}
                    {att.desc ? ` · ${att.desc}` : ""}
                  </span>
                </div>
                <button
                  type="button"
                  className="wb-mini-btn"
                  disabled={downloadingAtt === att.name}
                  onClick={() => handleDownloadAttachment(att)}
                  title={t("Скачать", "Download", "Yuklab olish")}
                  aria-label={t("Скачать вложение", "Download attachment", "Ilovani yuklab olish")}
                >
                  <Icon name={downloadingAtt === att.name ? "loader" : "download"} size={14} />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      <div className="reader-file-meta">
        <strong title={fileName}>{fileName}</strong>
        <span>
          {pages.length} {t("стр.", "pages", "sah.")} · {formatBytes(fileSize)}
        </span>
      </div>
    </aside>
  );
}
