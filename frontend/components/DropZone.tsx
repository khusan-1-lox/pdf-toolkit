"use client";
import { useCallback, useState } from "react";
import { useDropzone, type FileRejection } from "react-dropzone";
import { useParams } from "next/navigation";
import { useLocale } from "next-intl";
import { resolveLang, tr } from "@/lib/i18n-helper";
import Icon from "./Icon";

const PDF = { "application/pdf": [".pdf"] };

export function getAcceptForSlug(slug?: string): Record<string, string[]> {
  if (["jpg-to-pdf", "scan-to-pdf"].includes(slug || "")) {
    return {
      "image/jpeg": [".jpg", ".jpeg"],
      "image/png": [".png"],
      "image/webp": [".webp"],
      "image/bmp": [".bmp"],
      "image/tiff": [".tiff", ".tif"],
    };
  }
  if (slug === "word-to-pdf") {
    return {
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
      "application/msword": [".doc"],
    };
  }
  if (slug === "excel-to-pdf") {
    return {
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
      "application/vnd.ms-excel": [".xls"],
    };
  }
  if (slug === "ppt-to-pdf") {
    return {
      "application/vnd.openxmlformats-officedocument.presentationml.presentation": [".pptx"],
      "application/vnd.ms-powerpoint": [".ppt"],
    };
  }
  if (slug === "html-to-pdf") {
    return { "text/html": [".html", ".htm"] };
  }
  return PDF;
}

export function DropZone({
  onFiles,
  maxFiles,
  multiple = true,
  accept,
  compact = false,
  disabled = false,
}: {
  onFiles: (files: File[]) => void;
  maxFiles?: number;
  multiple?: boolean;
  accept?: Record<string, string[]>;
  compact?: boolean;
  disabled?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const lang = resolveLang(useLocale());
  const params = useParams() as { slug?: string };
  const resolvedAccept = accept ?? getAcceptForSlug(params?.slug);
  const isMultiple = maxFiles ? maxFiles > 1 : multiple;

  const onDrop = useCallback(
    (files: File[], rejections: FileRejection[]) => {
      setError(
        rejections.length
          ? rejections
              .map(
                (r) =>
                  `${r.file.name}: ` +
                  r.errors
                    .map((e) =>
                      e.code === "too-many-files" && maxFiles
                        ? tr(
                            lang,
                            `не более ${maxFiles} файлов`,
                            `up to ${maxFiles} files`,
                            `ko'pi bilan ${maxFiles} fayl`
                          )
                        : tr(lang, "неподдерживаемый формат", "unsupported format", "qo'llab-quvvatlanmaydigan format")
                    )
                    .join(", ")
              )
              .join("; ")
          : null
      );
      if (files.length) onFiles(files);
    },
    [onFiles, maxFiles, lang]
  );

  const { getRootProps, getInputProps, isDragActive, isDragReject } = useDropzone({
    onDrop,
    accept: resolvedAccept,
    maxFiles,
    multiple: isMultiple,
    disabled,
  });

  const extensions = Array.from(new Set(Object.values(resolvedAccept).flat()))
    .map((s) => s.slice(1).toUpperCase())
    .join(", ");

  const limitLabel = maxFiles
    ? tr(lang, `до ${maxFiles} ф.`, `up to ${maxFiles}`, `${maxFiles} tagacha`)
    : isMultiple
    ? tr(lang, "несколько файлов", "multiple files", "bir nechta fayl")
    : tr(lang, "1 файл", "1 file", "1 fayl");

  if (compact) {
    return (
      <div>
        <div
          {...getRootProps()}
          className={`drop-zone-compact ${isDragReject ? "drag-reject" : isDragActive ? "drag-active" : ""}`}
        >
          <input {...getInputProps()} />
          <Icon name={isMultiple ? "plus" : "refresh"} size={16} />
          <span>
            {isDragActive
              ? tr(lang, "Отпустите, чтобы добавить", "Drop to add", "Qo'shish uchun qo'yib yuboring")
              : isMultiple
              ? tr(
                  lang,
                  "Добавить ещё файлы или перетащите сюда",
                  "Add more files or drop them here",
                  "Yana fayl qo'shing yoki shu yerga tashlang"
                )
              : tr(lang, "Заменить файл", "Replace file", "Faylni almashtirish")}
          </span>
          <small>{extensions}</small>
        </div>
        {error && (
          <p role="alert" className="upload-error">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div>
      <div
        {...getRootProps()}
        className={`drop-zone ${isDragReject ? "drag-reject" : isDragActive ? "drag-active" : ""}`}
      >
        <input {...getInputProps()} />
        <div className="upload-orb">
          <Icon name="upload" size={24} />
        </div>
        <h3>
          {isDragActive
            ? tr(lang, "Отпустите файлы здесь", "Drop your files here", "Fayllarni shu yerga tashlang")
            : isMultiple
            ? tr(lang, "Перетащите файлы сюда", "Drop your files here", "Fayllarni shu yerga tashlang")
            : tr(lang, "Перетащите файл сюда", "Drop your file here", "Faylni shu yerga tashlang")}
        </h3>
        <p>{tr(lang, "или нажмите, чтобы выбрать с диска", "or click to browse your device", "yoki qurilmadan tanlash uchun bosing")}</p>
        <span className="btn btn-primary upload-action">
          <Icon name="plus" size={15} />
          {isMultiple
            ? tr(lang, "Выбрать файлы", "Choose files", "Fayllarni tanlash")
            : tr(lang, "Выбрать файл", "Choose file", "Fayl tanlash")}
        </span>
        <span className="upload-limits">
          {extensions} · {limitLabel}
        </span>
      </div>
      {error && (
        <p role="alert" className="upload-error">
          {error}
        </p>
      )}
    </div>
  );
}

export default DropZone;
