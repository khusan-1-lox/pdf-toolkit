"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "@/lib/pdfjs";
import type { PdfAnnotationInfo, PdfTextLine, WorkbenchOp } from "@/lib/workbench-api";
import { PageOverlayLayer } from "./PageOverlayLayer";
import type { EditorSettings, EditorTool, OptionalContentConfigLike } from "./types";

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

type TextRun = {
  str: string;
  left: number;
  top: number;
  width: number;
  height: number;
  fontSize: number;
};

export function PageCanvas({
  locale = "ru",
  pdf,
  slotId,
  sourcePage,
  displayNumber,
  slotRotation,
  viewRotation,
  scale,
  searchQuery,
  isVisible,
  baseWidth,
  baseHeight,
  optionalContentConfig,
  layerVersion,
  editorTool = "select",
  editorSettings,
  pageOps = [],
  existingAnnots = [],
  textLines = [],
  selectedOpId = null,
  onSelectOp,
  onAddOp,
  onDeleteOp,
  onRegisterEl,
}: {
  locale?: string;
  pdf: PDFDocumentProxy;
  slotId: string;
  sourcePage: number;
  displayNumber: number;
  slotRotation: number;
  viewRotation: number;
  scale: number;
  searchQuery: string;
  isVisible: boolean;
  baseWidth: number;
  baseHeight: number;
  optionalContentConfig: OptionalContentConfigLike | null;
  layerVersion: number;
  editorTool?: EditorTool;
  editorSettings?: EditorSettings;
  pageOps?: WorkbenchOp[];
  existingAnnots?: PdfAnnotationInfo[];
  textLines?: PdfTextLine[];
  selectedOpId?: string | null;
  onSelectOp?: (id: string | null) => void;
  onAddOp?: (op: WorkbenchOp) => void;
  onDeleteOp?: (id: string) => void;
  onRegisterEl: (displayPage: number, el: HTMLDivElement | null) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [textRuns, setTextRuns] = useState<TextRun[]>([]);
  const totalRotation = (((slotRotation + viewRotation) % 360) + 360) % 360;
  const [dimensions, setDimensions] = useState<{ w: number; h: number }>({
    w: Math.round((totalRotation % 180 !== 0 ? baseHeight : baseWidth) * scale),
    h: Math.round((totalRotation % 180 !== 0 ? baseWidth : baseHeight) * scale),
  });

  useEffect(() => {
    const swapped = totalRotation % 180 !== 0;
    setDimensions({
      w: Math.round((swapped ? baseHeight : baseWidth) * scale),
      h: Math.round((swapped ? baseWidth : baseHeight) * scale),
    });
  }, [baseWidth, baseHeight, scale, totalRotation]);

  useEffect(() => {
    if (!isVisible) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    (async () => {
      try {
        const page = await pdf.getPage(sourcePage);
        if (cancelled) return;
        const pageRotation = (((page.rotate + totalRotation) % 360) + 360) % 360;
        const viewport = page.getViewport({ scale, rotation: pageRotation });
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
        const renderParams: Record<string, unknown> = { canvasContext: ctx, viewport };
        if (optionalContentConfig) {
          renderParams.optionalContentConfigPromise = Promise.resolve(optionalContentConfig);
        }
        renderTask = page.render(renderParams as Parameters<typeof page.render>[0]) as unknown as {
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
  }, [pdf, sourcePage, scale, totalRotation, isVisible, optionalContentConfig, layerVersion]);

  const showOverlay =
    editorSettings &&
    onAddOp &&
    onDeleteOp &&
    onSelectOp &&
    (editorTool !== "select" || pageOps.length > 0 || existingAnnots.length > 0);

  return (
    <div
      ref={(el) => onRegisterEl(displayNumber, el)}
      data-page-number={displayNumber}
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
      {showOverlay && (
        <PageOverlayLayer
          locale={locale}
          slotId={slotId}
          scale={scale}
          editorTool={editorTool}
          editorSettings={editorSettings}
          pageOps={pageOps}
          existingAnnots={existingAnnots}
          textLines={textLines}
          selectedOpId={selectedOpId}
          onSelectOp={onSelectOp}
          onAddOp={onAddOp}
          onDeleteOp={onDeleteOp}
        />
      )}
      <span className="reader-page-badge">{displayNumber}</span>
    </div>
  );
}
