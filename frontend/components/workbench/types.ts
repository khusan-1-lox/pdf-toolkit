import type { PDFDocumentProxy } from "@/lib/pdfjs";
import type { FormFieldInfo, PageSlot, PdfInspectResult, WorkbenchOp } from "@/lib/workbench-api";

export type ViewMode = "continuous" | "single" | "spread";
export type ReadTheme = "normal" | "sepia" | "night";
export type LeftPanelTab = "pages" | "outline" | "layers" | "attachments";
export type InspectorTab = "info" | "comments" | "forms" | "fonts" | "security";
export type EditorTool =
  | "select"
  | "edit-text"
  | "add-text"
  | "redact"
  | "highlight"
  | "underline"
  | "note"
  | "stamp"
  | "arrow"
  | "freehand";

export type EditorSettings = {
  color: string;
  fontSize: number;
  lineWidth: number;
  opacity: number;
  stampText: string;
  author: string;
};

export type TabSnapshot = {
  pages: PageSlot[];
  ops: WorkbenchOp[];
};

export type OutlineEntry = {
  title: string;
  page: number | null;
  level: number;
};

export type SearchMatch = {
  displayPage: number;
  sourcePage: number;
  count: number;
};

export type LayerItem = {
  id: string;
  name: string;
  visible: boolean;
};

export type OptionalContentConfigLike = {
  getGroups?: () => Record<string, { name?: string }> | null;
  isVisible?: (id: string) => boolean;
  setVisibility?: (id: string, visible: boolean) => void;
};

export type DocumentTab = {
  id: string;
  file: File;
  name: string;
  size: number;
  password?: string;
  pdf: PDFDocumentProxy;
  optionalContentConfig: OptionalContentConfigLike | null;
  layers: LayerItem[];
  layerVersion: number;
  numSourcePages: number;
  pages: PageSlot[];
  ops: WorkbenchOp[];
  history: TabSnapshot[];
  future: TabSnapshot[];
  dirty: boolean;
  baseSize: { w: number; h: number };
  currentPage: number;
  scale: number;
  viewRotation: number;
  viewMode: ViewMode;
  outline: OutlineEntry[];
  inspect: PdfInspectResult | null;
  inspectLoading: boolean;
  inspectError: string;
  formFields: FormFieldInfo[] | null;
  formLoading: boolean;
  formValues: Record<string, string | boolean>;
};

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

let slotCounter = 0;
export function createPageSlots(numPages: number): PageSlot[] {
  return Array.from({ length: numPages }, (_, i) => ({
    id: `slot-${Date.now()}-${++slotCounter}-${i + 1}`,
    sourcePage: i + 1,
    rotation: 0,
  }));
}

export function clonePageSlot(slot: PageSlot): PageSlot {
  return {
    id: `slot-${Date.now()}-${++slotCounter}-${slot.sourcePage}`,
    sourcePage: slot.sourcePage,
    rotation: slot.rotation,
  };
}

let opCounter = 0;
export function createOpId(): string {
  return `op-${Date.now()}-${++opCounter}`;
}

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  color: "#dc2626",
  fontSize: 16,
  lineWidth: 2.5,
  opacity: 0.35,
  stampText: "APPROVED",
  author: "PDF Toolkit",
};
