import { responseError } from "./api";

export type PdfMetadataFields = {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  creationDate: string;
  modDate: string;
};

export type PdfPermissions = {
  print: boolean;
  modify: boolean;
  copy: boolean;
  annotate: boolean;
  form: boolean;
  accessibility: boolean;
  assemble: boolean;
  printHq: boolean;
};

export type PdfFontInfo = {
  name: string;
  type: string;
  encoding: string;
  embedded: boolean;
};

export type PdfAttachmentInfo = {
  name: string;
  filename: string;
  size: number;
  desc: string;
};

export type PdfLayerInfo = {
  xref: number;
  name: string;
  on: boolean;
};

export type PdfAnnotationInfo = {
  id: string;
  page: number;
  type: string;
  author: string;
  content: string;
  rect: [number, number, number, number];
};

export type PdfTextLine = {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  color: string;
};

export type FormFieldChoice = string | { value: string; label: string };

export type FormFieldInfo = {
  page: number;
  name: string;
  type: string;
  value: string | boolean | null;
  rect: number[];
  readonly: boolean;
  checked?: boolean;
  choices?: FormFieldChoice[];
};

export type PdfInspectResult = {
  pageCount: number;
  pdfVersion: string;
  fileSize: number;
  isEncrypted: boolean;
  encryption: string | null;
  permissions: PdfPermissions;
  metadata: PdfMetadataFields;
  pageSize: { widthPt: number; heightPt: number };
  fonts: PdfFontInfo[];
  attachments: PdfAttachmentInfo[];
  layers: PdfLayerInfo[];
  formFieldCount: number;
  annotations?: PdfAnnotationInfo[];
};

export type PageSlot = {
  id: string;
  sourcePage: number;
  rotation: number;
};

export type WorkbenchOp =
  | {
      id: string;
      slotId: string;
      type: "edit_text";
      x: number;
      y: number;
      width: number;
      height: number;
      text: string;
      originalText: string;
      fontSize: number;
      color: string;
      bgColor?: string;
    }
  | {
      id: string;
      slotId: string;
      type: "add_text";
      x: number;
      y: number;
      text: string;
      fontSize: number;
      color: string;
    }
  | {
      id: string;
      slotId: string;
      type: "redact_rect";
      x: number;
      y: number;
      width: number;
      height: number;
      fill: string;
    }
  | {
      id: string;
      slotId: string;
      type: "highlight";
      x: number;
      y: number;
      width: number;
      height: number;
      color: string;
      opacity: number;
    }
  | {
      id: string;
      slotId: string;
      type: "underline";
      x: number;
      y: number;
      width: number;
      height: number;
      color: string;
      lineWidth: number;
    }
  | {
      id: string;
      slotId: string;
      type: "note";
      x: number;
      y: number;
      text: string;
      author: string;
    }
  | {
      id: string;
      slotId: string;
      type: "stamp";
      x: number;
      y: number;
      width: number;
      height: number;
      text: string;
      color: string;
    }
  | {
      id: string;
      slotId: string;
      type: "arrow";
      x: number;
      y: number;
      x2: number;
      y2: number;
      color: string;
      lineWidth: number;
    }
  | {
      id: string;
      slotId: string;
      type: "freehand";
      points: [number, number][];
      color: string;
      lineWidth: number;
    };

function parseFilename(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8Match = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const match = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  return match ? match[1].trim() : fallback;
}

export async function inspectPdf(
  file: File,
  password?: string,
  signal?: AbortSignal
): Promise<PdfInspectResult> {
  const fd = new FormData();
  fd.append("file", file);
  if (password) fd.append("password", password);
  const response = await fetch("/api/workbench/inspect", { method: "POST", body: fd, signal });
  if (!response.ok) throw await responseError(response);
  return response.json();
}

export async function updatePdfMetadata(
  file: File,
  meta: Pick<PdfMetadataFields, "title" | "author" | "subject" | "keywords">,
  password?: string
): Promise<Blob> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("title", meta.title);
  fd.append("author", meta.author);
  fd.append("subject", meta.subject);
  fd.append("keywords", meta.keywords);
  if (password) fd.append("password", password);
  const response = await fetch("/api/workbench/metadata", { method: "POST", body: fd });
  if (!response.ok) throw await responseError(response);
  return response.blob();
}

export async function downloadPdfAttachment(
  file: File,
  name: string,
  password?: string
): Promise<{ blob: Blob; filename: string }> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("name", name);
  if (password) fd.append("password", password);
  const response = await fetch("/api/workbench/attachment", { method: "POST", body: fd });
  if (!response.ok) throw await responseError(response);
  return {
    blob: await response.blob(),
    filename: parseFilename(response.headers.get("Content-Disposition"), name),
  };
}

export async function saveOrganizedPdf(file: File, pages: PageSlot[]): Promise<Blob> {
  const fd = new FormData();
  fd.append("files", file);
  fd.append(
    "order",
    JSON.stringify(pages.map((p) => ({ file: 0, page: p.sourcePage, rotation: p.rotation })))
  );
  const response = await fetch("/api/organize-pdf", { method: "POST", body: fd });
  if (!response.ok) throw await responseError(response);
  return response.blob();
}

export async function fetchPageText(
  file: File,
  page: number,
  rotation = 0,
  password?: string
): Promise<{ page: number; width: number; height: number; lines: PdfTextLine[] }> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("page", String(page));
  fd.append("rotation", String(rotation));
  if (password) fd.append("password", password);
  const response = await fetch("/api/workbench/page-text", { method: "POST", body: fd });
  if (!response.ok) throw await responseError(response);
  return response.json();
}

export async function applyWorkbenchChanges(
  file: File,
  operations: Record<string, unknown>[],
  pageOrder?: { page: number; rotation: number }[] | null,
  password?: string
): Promise<{ blob: Blob; replaceCount: number; redactCount: number }> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("operations", JSON.stringify(operations));
  if (pageOrder && pageOrder.length) {
    fd.append("page_order", JSON.stringify(pageOrder));
  }
  if (password) fd.append("password", password);
  const response = await fetch("/api/workbench/apply", { method: "POST", body: fd });
  if (!response.ok) throw await responseError(response);
  return {
    blob: await response.blob(),
    replaceCount: Number(response.headers.get("X-Replace-Count") || "0"),
    redactCount: Number(response.headers.get("X-Redact-Count") || "0"),
  };
}

export async function inspectFormsWorkbench(
  file: File
): Promise<{ pageCount: number; fields: FormFieldInfo[] }> {
  const fd = new FormData();
  fd.append("file", file);
  const response = await fetch("/api/pdf-forms/inspect", { method: "POST", body: fd });
  if (!response.ok) throw await responseError(response);
  return response.json();
}

export async function fillFormsWorkbench(
  file: File,
  values: Record<string, string | boolean>
): Promise<Blob> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("values", JSON.stringify(values));
  const response = await fetch("/api/pdf-forms", { method: "POST", body: fd });
  if (!response.ok) throw await responseError(response);
  return response.blob();
}
