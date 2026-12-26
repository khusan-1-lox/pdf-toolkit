"use client";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { PdfReader } from "@/components/PdfReader";

export default function ToolPage({
  params,
}: {
  params: { locale: string; slug: string };
}) {
  if (params.slug === "reader") {
    return <PdfReader key="reader" locale={params.locale} />;
  }
  // Key only by slug so switching RU/UZ/EN preserves uploaded files, edits, and results.
  return <ToolWorkspace key={params.slug} locale={params.locale} slug={params.slug} />;
}
