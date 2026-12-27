"use client";

import { useRef, useState } from "react";
import type { PdfAnnotationInfo, PdfTextLine, WorkbenchOp } from "@/lib/workbench-api";
import { resolveLang, tr } from "@/lib/i18n-helper";
import Icon from "../Icon";
import { createOpId, type EditorSettings, type EditorTool } from "./types";

type DraftBox = {
  x: number;
  y: number;
  x2: number;
  y2: number;
  points?: [number, number][];
};

type InlinePopover =
  | {
      kind: "edit_text";
      line: PdfTextLine;
      text: string;
      fontSize: number;
      color: string;
    }
  | {
      kind: "add_text" | "note";
      x: number;
      y: number;
      text: string;
      fontSize: number;
      color: string;
    };

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function normRect(x1: number, y1: number, x2: number, y2: number) {
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  return {
    x: left,
    y: top,
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

export function PageOverlayLayer({
  locale,
  slotId,
  scale,
  editorTool,
  editorSettings,
  pageOps,
  existingAnnots,
  textLines,
  selectedOpId,
  onSelectOp,
  onAddOp,
  onDeleteOp,
}: {
  locale: string;
  slotId: string;
  scale: number;
  editorTool: EditorTool;
  editorSettings: EditorSettings;
  pageOps: WorkbenchOp[];
  existingAnnots: PdfAnnotationInfo[];
  textLines: PdfTextLine[];
  selectedOpId: string | null;
  onSelectOp: (id: string | null) => void;
  onAddOp: (op: WorkbenchOp) => void;
  onDeleteOp: (id: string) => void;
}) {
  const lang = resolveLang(locale);
  const t = (ru: string, en: string, uz: string) => tr(lang, ru, en, uz);

  const rootRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<DraftBox | null>(null);
  const [popover, setPopover] = useState<InlinePopover | null>(null);

  const interactive = editorTool !== "select";
  const dragMode = ["redact", "highlight", "underline", "arrow", "freehand"].includes(editorTool);

  const getNormPoint = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    const el = rootRef.current;
    if (!el) return [0, 0];
    const r = el.getBoundingClientRect();
    return [clamp01((e.clientX - r.left) / Math.max(1, r.width)), clamp01((e.clientY - r.top) / Math.max(1, r.height))];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragMode || e.button !== 0) return;
    if ((e.target as HTMLElement).closest(".wb-op-del, .wb-inline-popover")) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = getNormPoint(e);
    setDraft(editorTool === "freehand" ? { x, y, x2: x, y2: y, points: [[x, y]] } : { x, y, x2: x, y2: y });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draft) return;
    const [x2, y2] = getNormPoint(e);
    if (editorTool === "freehand") {
      setDraft((prev) =>
        prev ? { ...prev, x2, y2, points: [...(prev.points || []), [x2, y2]] } : null
      );
    } else {
      setDraft((prev) => (prev ? { ...prev, x2, y2 } : null));
    }
  };

  const handlePointerUp = () => {
    if (!draft) return;
    const current = draft;
    setDraft(null);
    const rect = normRect(current.x, current.y, current.x2, current.y2);

    if (editorTool === "redact") {
      if (rect.width < 0.006 || rect.height < 0.006) return;
      onAddOp({
        id: createOpId(),
        slotId,
        type: "redact_rect",
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        fill: "#000000",
      });
    } else if (editorTool === "highlight") {
      if (rect.width < 0.008 || rect.height < 0.004) return;
      onAddOp({
        id: createOpId(),
        slotId,
        type: "highlight",
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        color: editorSettings.color === "#1f2333" || editorSettings.color === "#000000" ? "#facc15" : editorSettings.color,
        opacity: editorSettings.opacity,
      });
    } else if (editorTool === "underline") {
      if (rect.width < 0.01) return;
      onAddOp({
        id: createOpId(),
        slotId,
        type: "underline",
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: Math.max(0.008, rect.height),
        color: editorSettings.color,
        lineWidth: editorSettings.lineWidth,
      });
    } else if (editorTool === "arrow") {
      if (Math.hypot(current.x2 - current.x, current.y2 - current.y) < 0.015) return;
      onAddOp({
        id: createOpId(),
        slotId,
        type: "arrow",
        x: current.x,
        y: current.y,
        x2: current.x2,
        y2: current.y2,
        color: editorSettings.color,
        lineWidth: editorSettings.lineWidth,
      });
    } else if (editorTool === "freehand") {
      const pts = current.points || [];
      if (pts.length < 2) return;
      onAddOp({
        id: createOpId(),
        slotId,
        type: "freehand",
        points: pts,
        color: editorSettings.color,
        lineWidth: editorSettings.lineWidth,
      });
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".wb-inline-popover, .wb-op-del, .wb-text-line-hit, .wb-existing-pin")) {
      return;
    }
    if (editorTool === "select") {
      onSelectOp(null);
      return;
    }
    const [x, y] = getNormPoint(e);
    if (editorTool === "note") {
      setPopover({ kind: "note", x, y, text: "", fontSize: editorSettings.fontSize, color: editorSettings.color });
    } else if (editorTool === "add-text") {
      setPopover({ kind: "add_text", x, y, text: "", fontSize: editorSettings.fontSize, color: editorSettings.color });
    } else if (editorTool === "stamp") {
      const w = 0.28;
      const h = 0.068;
      onAddOp({
        id: createOpId(),
        slotId,
        type: "stamp",
        x: clamp01(Math.min(x - w / 2, 1 - w)),
        y: clamp01(Math.min(y - h / 2, 1 - h)),
        width: w,
        height: h,
        text: (editorSettings.stampText || "APPROVED").trim().toUpperCase(),
        color: editorSettings.color,
      });
    }
  };

  const commitPopover = () => {
    if (!popover) return;
    if (popover.kind === "edit_text") {
      onAddOp({
        id: createOpId(),
        slotId,
        type: "edit_text",
        x: popover.line.x,
        y: popover.line.y,
        width: popover.line.width,
        height: popover.line.height,
        text: popover.text,
        originalText: popover.line.text,
        fontSize: popover.fontSize,
        color: popover.color,
        bgColor: "#ffffff",
      });
    } else if (popover.kind === "add_text" && popover.text.trim()) {
      onAddOp({
        id: createOpId(),
        slotId,
        type: "add_text",
        x: popover.x,
        y: popover.y,
        text: popover.text.trim(),
        fontSize: popover.fontSize,
        color: popover.color,
      });
    } else if (popover.kind === "note" && popover.text.trim()) {
      onAddOp({
        id: createOpId(),
        slotId,
        type: "note",
        x: popover.x,
        y: popover.y,
        text: popover.text.trim(),
        author: editorSettings.author || "PDF Toolkit",
      });
    }
    setPopover(null);
  };

  const hasSvgVectors =
    pageOps.some((op) => op.type === "arrow" || op.type === "freehand") ||
    Boolean(draft && (editorTool === "arrow" || editorTool === "freehand"));

  const markerId = `wb-arrow-${slotId}`;

  return (
    <div
      ref={rootRef}
      className={`wb-overlay ${interactive ? `active tool-${editorTool}` : "passive"}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDraft(null)}
      onClick={handleClick}
    >
      {/* Existing PDF annotations */}
      {existingAnnots.map((annot) => (
        <div
          key={annot.id}
          className="wb-existing-pin"
          style={{
            left: `${annot.rect[0] * 100}%`,
            top: `${annot.rect[1] * 100}%`,
          }}
          title={`${annot.author ? `${annot.author}: ` : ""}${annot.content || annot.type}`}
        >
          <Icon name="comment" size={12} />
        </div>
      ))}

      {/* Edit-text line hit targets */}
      {editorTool === "edit-text" &&
        textLines.map((line) => (
          <button
            key={line.id}
            type="button"
            className="wb-text-line-hit"
            style={{
              left: `${line.x * 100}%`,
              top: `${line.y * 100}%`,
              width: `${Math.max(line.width * 100, 1.5)}%`,
              height: `${Math.max(line.height * 100, 1.4)}%`,
            }}
            title={t("Нажмите, чтобы изменить строку", "Click to edit this line", "Satrni tahrirlash uchun bosing")}
            onClick={(e) => {
              e.stopPropagation();
              setPopover({
                kind: "edit_text",
                line,
                text: line.text,
                fontSize: Math.max(6, Math.round(line.fontSize)),
                color: line.color || editorSettings.color,
              });
            }}
          />
        ))}

      {/* Vector SVG layer for arrows and freehand paths */}
      {hasSvgVectors && (
        <svg className="wb-svg-layer" viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs>
            {pageOps
              .filter((op): op is Extract<WorkbenchOp, { type: "arrow" }> => op.type === "arrow")
              .map((op) => (
                <marker
                  key={op.id}
                  id={`${markerId}-${op.id}`}
                  markerWidth="6"
                  markerHeight="6"
                  refX="5"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0,0 L6,3 L0,6 Z" fill={op.color} />
                </marker>
              ))}
          </defs>
          {pageOps.map((op) => {
            if (op.type === "arrow") {
              return (
                <line
                  key={op.id}
                  x1={op.x * 100}
                  y1={op.y * 100}
                  x2={op.x2 * 100}
                  y2={op.y2 * 100}
                  stroke={op.color}
                  strokeWidth={Math.max(0.35, op.lineWidth * 0.2)}
                  markerEnd={`url(#${markerId}-${op.id})`}
                />
              );
            }
            if (op.type === "freehand") {
              const pts = op.points.map(([px, py]) => `${px * 100},${py * 100}`).join(" ");
              return (
                <polyline
                  key={op.id}
                  points={pts}
                  fill="none"
                  stroke={op.color}
                  strokeWidth={Math.max(0.35, op.lineWidth * 0.2)}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            }
            return null;
          })}
          {draft && editorTool === "arrow" && (
            <line
              x1={draft.x * 100}
              y1={draft.y * 100}
              x2={draft.x2 * 100}
              y2={draft.y2 * 100}
              stroke={editorSettings.color}
              strokeWidth={Math.max(0.35, editorSettings.lineWidth * 0.2)}
              strokeDasharray="1.2,0.8"
            />
          )}
          {draft && editorTool === "freehand" && draft.points && (
            <polyline
              points={draft.points.map(([px, py]) => `${px * 100},${py * 100}`).join(" ")}
              fill="none"
              stroke={editorSettings.color}
              strokeWidth={Math.max(0.35, editorSettings.lineWidth * 0.2)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      )}

      {/* Pending operation previews */}
      {pageOps.map((op) => {
        const isSelected = selectedOpId === op.id;

        if (op.type === "edit_text") {
          return (
            <div
              key={op.id}
              className={`wb-op-box wb-edit-preview ${isSelected ? "selected" : ""}`}
              style={{
                left: `${op.x * 100}%`,
                top: `${op.y * 100}%`,
                minWidth: `${op.width * 100}%`,
                minHeight: `${op.height * 100}%`,
                fontSize: `${Math.max(8, op.fontSize * scale)}px`,
                color: op.color,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectOp(op.id);
              }}
            >
              <span>{op.text || " "}</span>
              <button
                type="button"
                className="wb-op-del"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteOp(op.id);
                }}
                aria-label={t("Удалить правку", "Remove edit", "O'zgarishni o'chirish")}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          );
        }

        if (op.type === "add_text") {
          return (
            <div
              key={op.id}
              className={`wb-op-box wb-addtext-preview ${isSelected ? "selected" : ""}`}
              style={{
                left: `${op.x * 100}%`,
                top: `${op.y * 100}%`,
                fontSize: `${Math.max(8, op.fontSize * scale)}px`,
                color: op.color,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectOp(op.id);
              }}
            >
              <span>{op.text}</span>
              <button
                type="button"
                className="wb-op-del"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteOp(op.id);
                }}
                aria-label={t("Удалить текст", "Remove text", "Matnni o'chirish")}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          );
        }

        if (op.type === "redact_rect") {
          return (
            <div
              key={op.id}
              className={`wb-op-box wb-redact-preview ${isSelected ? "selected" : ""}`}
              style={{
                left: `${op.x * 100}%`,
                top: `${op.y * 100}%`,
                width: `${op.width * 100}%`,
                height: `${op.height * 100}%`,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectOp(op.id);
              }}
            >
              <span>REDACT</span>
              <button
                type="button"
                className="wb-op-del"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteOp(op.id);
                }}
                aria-label={t("Удалить цензуру", "Remove redaction", "Senzurani o'chirish")}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          );
        }

        if (op.type === "highlight") {
          return (
            <div
              key={op.id}
              className={`wb-op-box wb-highlight-preview ${isSelected ? "selected" : ""}`}
              style={{
                left: `${op.x * 100}%`,
                top: `${op.y * 100}%`,
                width: `${op.width * 100}%`,
                height: `${op.height * 100}%`,
                background: op.color,
                opacity: op.opacity,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectOp(op.id);
              }}
            >
              <button
                type="button"
                className="wb-op-del"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteOp(op.id);
                }}
                aria-label={t("Удалить выделение", "Remove highlight", "Belgilashni o'chirish")}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          );
        }

        if (op.type === "underline") {
          return (
            <div
              key={op.id}
              className={`wb-op-box wb-underline-preview ${isSelected ? "selected" : ""}`}
              style={{
                left: `${op.x * 100}%`,
                top: `${(op.y + op.height) * 100}%`,
                width: `${op.width * 100}%`,
                borderBottom: `${Math.max(2, op.lineWidth)}px solid ${op.color}`,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectOp(op.id);
              }}
            >
              <button
                type="button"
                className="wb-op-del"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteOp(op.id);
                }}
                aria-label={t("Удалить линию", "Remove underline", "Chiziqni o'chirish")}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          );
        }

        if (op.type === "stamp") {
          return (
            <div
              key={op.id}
              className={`wb-op-box wb-stamp-preview ${isSelected ? "selected" : ""}`}
              style={{
                left: `${op.x * 100}%`,
                top: `${op.y * 100}%`,
                width: `${op.width * 100}%`,
                height: `${op.height * 100}%`,
                color: op.color,
                borderColor: op.color,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectOp(op.id);
              }}
            >
              <span>{op.text}</span>
              <button
                type="button"
                className="wb-op-del"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteOp(op.id);
                }}
                aria-label={t("Удалить штамп", "Remove stamp", "Shtampni o'chirish")}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          );
        }

        if (op.type === "note") {
          return (
            <div
              key={op.id}
              className={`wb-op-box wb-note-pin ${isSelected ? "selected" : ""}`}
              style={{ left: `${op.x * 100}%`, top: `${op.y * 100}%` }}
              title={`${op.author}: ${op.text}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelectOp(op.id);
              }}
            >
              <Icon name="comment" size={13} />
              <button
                type="button"
                className="wb-op-del"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteOp(op.id);
                }}
                aria-label={t("Удалить заметку", "Remove note", "Izohni o'chirish")}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          );
        }

        // Delete handle badge for arrow / freehand
        const handlePos =
          op.type === "arrow"
            ? { left: op.x2 * 100, top: op.y2 * 100 }
            : { left: (op.points[0]?.[0] ?? 0) * 100, top: (op.points[0]?.[1] ?? 0) * 100 };
        return (
          <button
            key={op.id}
            type="button"
            className="wb-op-del wb-vector-del"
            style={{ left: `${handlePos.left}%`, top: `${handlePos.top}%` }}
            onClick={(e) => {
              e.stopPropagation();
              onDeleteOp(op.id);
            }}
            aria-label={t("Удалить элемент", "Remove element", "Elementni o'chirish")}
          >
            <Icon name="close" size={11} />
          </button>
        );
      })}

      {/* Live drag rectangle preview */}
      {draft && (editorTool === "redact" || editorTool === "highlight" || editorTool === "underline") && (() => {
        const r = normRect(draft.x, draft.y, draft.x2, draft.y2);
        return (
          <div
            className={`wb-draft-rect tool-${editorTool}`}
            style={{
              left: `${r.x * 100}%`,
              top: `${r.y * 100}%`,
              width: `${r.width * 100}%`,
              height: `${Math.max(r.height * 100, editorTool === "underline" ? 0.4 : 0)}%`,
              borderColor: editorTool === "redact" ? "#dc2626" : editorSettings.color,
              background:
                editorTool === "redact"
                  ? "rgba(0,0,0,0.65)"
                  : editorTool === "highlight"
                  ? `${editorSettings.color}55`
                  : "transparent",
            }}
          />
        );
      })()}

      {/* Inline edit / add-text / note popover */}
      {popover && (() => {
        const px = popover.kind === "edit_text" ? popover.line.x : popover.x;
        const py = popover.kind === "edit_text" ? popover.line.y + popover.line.height : popover.y;
        const leftPct = Math.min(Math.max(px * 100, 2), 62);
        const topPct = Math.min(Math.max(py * 100 + 1, 2), 78);
        return (
          <div
            className="wb-inline-popover"
            style={{ left: `${leftPct}%`, top: `${topPct}%` }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <strong>
              {popover.kind === "edit_text"
                ? t("Изменить текст", "Edit text", "Matnni tahrirlash")
                : popover.kind === "note"
                ? t("Новая заметка", "New comment", "Yangi izoh")
                : t("Добавить текст", "Add text", "Matn qo'shish")}
            </strong>
            <textarea
              autoFocus
              rows={popover.kind === "note" ? 3 : 2}
              value={popover.text}
              onChange={(e) => setPopover({ ...popover, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  commitPopover();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setPopover(null);
                }
              }}
              placeholder={
                popover.kind === "note"
                  ? t("Текст комментария…", "Comment text…", "Izoh matni…")
                  : t("Введите текст…", "Enter text…", "Matn kiriting…")
              }
            />
            {popover.kind !== "note" && (
              <div className="wb-popover-row">
                <label>
                  <span>px</span>
                  <input
                    type="number"
                    min={6}
                    max={120}
                    value={popover.fontSize}
                    onChange={(e) =>
                      setPopover({ ...popover, fontSize: Math.max(6, Math.min(120, Number(e.target.value) || 12)) })
                    }
                  />
                </label>
                <input
                  type="color"
                  value={popover.color}
                  onChange={(e) => setPopover({ ...popover, color: e.target.value })}
                />
              </div>
            )}
            <div className="wb-popover-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setPopover(null)}>
                {t("Отмена", "Cancel", "Bekor")}
              </button>
              <button type="button" className="btn btn-primary" onClick={commitPopover}>
                {t("Готово", "Apply", "Qo'llash")}
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
