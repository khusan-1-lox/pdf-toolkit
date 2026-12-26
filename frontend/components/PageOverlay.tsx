"use client";
import { useEffect, useState } from "react";
import { PreviewPage } from "@/lib/api";
import { Options } from "./ToolOptions";

function matchesPageSpec(spec: unknown, pageNum1: number, total: number): boolean {
  const s = String(spec ?? "").trim().toLowerCase();
  if (!s || s === "all") return true;
  for (const part of s.split(",")) {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) continue;
    const start = Number(match[1]);
    const end = Number(match[2] || match[1]);
    if (pageNum1 >= start && pageNum1 <= Math.min(end, total)) return true;
  }
  return false;
}

/** Approximate placement preview synced with backend layout math. */
export function PageOverlay({
  slug,
  options,
  page,
  total,
}: {
  slug: string;
  options: Options;
  page: PreviewPage;
  total: number;
}) {
  const [image, setImage] = useState<{ url: string; width: number; height: number } | null>(null);

  useEffect(() => {
    if (!(options.image instanceof Blob)) {
      setImage(null);
      return;
    }
    const url = URL.createObjectURL(options.image);
    const img = new Image();
    let active = true;
    img.onload = () => {
      if (active) setImage({ url, width: img.naturalWidth, height: img.naturalHeight });
    };
    img.src = url;
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [options.image]);

  if (!["watermark", "page-numbers", "sign", "crop"].includes(slug)) return null;

  const pageNum1 = page.page + 1;
  if (slug === "crop" && !matchesPageSpec(options.pages, pageNum1, total)) return null;
  if (slug === "sign" && !matchesPageSpec(options.page, pageNum1, total)) return null;

  const width = page.width || 595;
  const height = page.height || 842;
  const position = String(options.position || "center");
  const margin = slug === "page-numbers" ? Number(options.margin) || 20 : slug === "sign" ? 10 : 20;
  const isLeft = position.endsWith("left");
  const isRight = position.endsWith("right");
  const isTop = position.startsWith("top");
  const isBottom = position.startsWith("bottom");
  const fontSize = Number(options.fontSize) || 12;
  const x = isLeft ? margin : isRight ? width - margin : width / 2;
  const y = isTop ? margin + fontSize : isBottom ? height - margin : height / 2 + fontSize * 0.3;

  let content: React.ReactNode = null;

  if (slug === "crop") {
    const multiplier = options.unit === "mm" ? 2.83464567 : 1;
    const v = (key: string) => Math.max(0, Number(options[key]) || 0) * multiplier;
    const left = options.mode === "rect" ? v("x") : v("left");
    const top = options.mode === "rect" ? v("y") : v("top");
    const w = options.mode === "rect" ? v("w") : width - left - v("right");
    const h = options.mode === "rect" ? v("h") : height - top - v("bottom");
    const safeW = Math.max(0, w);
    const safeH = Math.max(0, h);
    content = (
      <>
        <path
          d={`M0 0H${width}V${height}H0Z M${left} ${top}V${top + safeH}H${left + safeW}V${top}Z`}
          fill="#635bff"
          fillOpacity=".22"
          fillRule="evenodd"
        />
        <rect
          x={left}
          y={top}
          width={safeW}
          height={safeH}
          fill="none"
          stroke="#635bff"
          strokeWidth="2.5"
          strokeDasharray="8 5"
        />
      </>
    );
  } else if (slug === "page-numbers") {
    const startNum = Math.max(1, Number(options.startNumber) || 1);
    const number = startNum + page.page;
    const finalNum = startNum + total - 1;
    const format = String(options.format || "1");
    const text =
      format === "1 / N"
        ? `${number} / ${finalNum}`
        : format === "Page 1"
        ? `Page ${number}`
        : format === "Page 1 of N"
        ? `Page ${number} of ${finalNum}`
        : String(number);
    content = (
      <text
        x={x}
        y={y}
        textAnchor={isLeft ? "start" : isRight ? "end" : "middle"}
        fill={String(options.color)}
        fontSize={fontSize}
        fontFamily="Arial,sans-serif"
      >
        {text}
      </text>
    );
  } else {
    const rotation = Number(options.rotation) || 0;
    let imageWidth = image ? Math.min(slug === "sign" ? 150 : width * 0.3, image.width * 0.5) : 0;
    let imageHeight = image && image.width ? (imageWidth * image.height) / image.width : 0;
    if (image && imageWidth > 0 && imageHeight > 0) {
      const maxW = slug === "sign" ? width * 0.4 : width * 0.3;
      const maxH = slug === "sign" ? height * 0.2 : height * 0.3;
      const scale = Math.min(1, maxW / imageWidth, maxH / imageHeight);
      imageWidth *= scale;
      imageHeight *= scale;
    }
    const drawW = options.customPosition ? Math.max(0, Number(options.w) || 0) : imageWidth;
    const drawH = options.customPosition ? Math.max(0, Number(options.h) || 0) : imageHeight;
    const ix = options.customPosition
      ? Number(options.x) || 0
      : isLeft
      ? margin
      : isRight
      ? width - margin - drawW
      : (width - drawW) / 2;
    const iy = options.customPosition
      ? Number(options.y) || 0
      : isTop
      ? margin
      : isBottom
      ? height - margin - drawH
      : (height - drawH) / 2;
    const imgCx = ix + drawW / 2;
    const imgCy = iy + drawH / 2;

    content = (
      <g opacity={Number(options.opacity) || 1}>
        {slug === "watermark" && options.text && (
          <text
            x={x}
            y={y}
            textAnchor={isLeft ? "start" : isRight ? "end" : "middle"}
            fill={String(options.color)}
            fontSize={fontSize}
            fontFamily="Arial,sans-serif"
            transform={`rotate(${-rotation},${x},${y})`}
          >
            {String(options.text)}
          </text>
        )}
        {image && (
          <image
            href={image.url}
            x={ix}
            y={iy}
            width={drawW}
            height={drawH}
            preserveAspectRatio="xMidYMid meet"
            transform={slug === "watermark" && rotation ? `rotate(${-rotation},${imgCx},${imgCy})` : undefined}
          />
        )}
      </g>
    );
  }

  return (
    <svg className="page-live-overlay" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {content}
    </svg>
  );
}
