export async function responseError(response: Response): Promise<Error> {
  const text = await response.text();
  try {
    const data = JSON.parse(text);
    const detail = data.detail || data.message;
    return new Error(
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
        ? detail.map((item: { msg?: string }) => item.msg || "Invalid value").join("; ")
        : text
    );
  } catch {
    return new Error(text || `Request failed (${response.status})`);
  }
}

export type ToolResult = {
  blob: Blob;
  filename: string | null;
  originalSize: number | null;
  compressedSize: number | null;
};

function parseContentDisposition(header: string | null): string | null {
  if (!header) return null;
  const utf8Match = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const match = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  return match ? match[1].trim() : null;
}

export async function callTool(
  slug: string,
  files: File[],
  opts: Record<string, unknown> = {}
): Promise<ToolResult> {
  const fd = new FormData();
  const multi =
    ["merge", "organize-pdf", "jpg-to-pdf", "scan-to-pdf"].includes(slug) ||
    (slug === "rotate" && files.length > 1);
  const field = multi ? "files" : "file";
  files.forEach((file) => fd.append(field, file));
  Object.entries(opts).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    fd.append(
      key,
      value instanceof Blob
        ? value
        : typeof value === "object"
        ? JSON.stringify(value)
        : String(value)
    );
  });
  const response = await fetch(`/api/${slug}`, { method: "POST", body: fd });
  if (!response.ok) throw await responseError(response);
  const origHeader = response.headers.get("X-Original-Size");
  const compHeader = response.headers.get("X-Compressed-Size");
  return {
    blob: await response.blob(),
    filename: parseContentDisposition(response.headers.get("Content-Disposition")),
    originalSize: origHeader ? Number(origHeader) : null,
    compressedSize: compHeader ? Number(compHeader) : null,
  };
}

export type ComparisonPage = {
  index: number;
  diff: boolean;
  text_diff?: boolean;
  visual_diff?: boolean;
  left_thumb: string;
  right_thumb: string;
  left_text: string;
  right_text: string;
  text_truncated?: boolean;
};

export type Comparison = {
  pages: ComparisonPage[];
  leftPageCount?: number;
  rightPageCount?: number;
  comparedPages?: number;
};

export async function callCompare(file1: File, file2: File): Promise<Comparison> {
  const fd = new FormData();
  fd.append("file1", file1);
  fd.append("file2", file2);
  const response = await fetch("/api/compare", { method: "POST", body: fd });
  if (!response.ok) throw await responseError(response);
  return response.json();
}

export type PreviewPage = { page: number; thumb: string; width?: number; height?: number };

export async function previewPdf(
  file: File,
  offset = 0,
  signal?: AbortSignal,
  maxDim = 500
): Promise<{ pages: PreviewPage[]; numPages: number; hasMore?: boolean }> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("offset", String(offset));
  fd.append("limit", "50");
  fd.append("max_dim", String(maxDim));
  const response = await fetch("/api/preview", { method: "POST", body: fd, signal });
  if (!response.ok) throw await responseError(response);
  return response.json();
}

export type Capabilities = Record<string, boolean>;

export async function fetchCapabilities(signal?: AbortSignal): Promise<Capabilities | null> {
  try {
    const response = await fetch("/api/capabilities", { signal, cache: "no-store" });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}
