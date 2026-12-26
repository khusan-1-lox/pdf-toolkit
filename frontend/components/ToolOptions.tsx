"use client";
import { useRef, useState } from "react";
import { resolveLang, tr } from "@/lib/i18n-helper";
import Icon from "./Icon";

export type Options = Record<string, string | boolean | File>;

export function defaultOptions(slug: string): Options {
  const shared: Options = {
    pages: "",
    quality: "medium",
    angle: "90",
    lang: "rus+eng",
    position: "center",
    opacity: "0.3",
    fontSize: "36",
    color: "#5b4ee6",
    rotation: "45",
    mode: "margins",
    unit: "pt",
    top: "0",
    bottom: "0",
    left: "0",
    right: "0",
    x: "0",
    y: "0",
    w: "200",
    h: "100",
    format: "1 / N",
    margin: "20",
    startNumber: "1",
    page: "all",
    dpi: "150",
    orientation: "auto",
    pageSize: "A4",
    hide_images: false,
    allow_print: true,
    allow_copy: true,
    allow_modify: true,
    allow_annotate: true,
    htmlMode: "url",
  };
  if (slug === "page-numbers") return { ...shared, position: "bottom-center", fontSize: "12", color: "#222533" };
  if (slug === "sign") return { ...shared, position: "bottom-right", opacity: "1", w: "150", h: "65", customPosition: false };
  if (slug === "crop") return { ...shared, pages: "all", top: "20", bottom: "20", left: "20", right: "20" };
  if (["jpg-to-pdf", "scan-to-pdf"].includes(slug)) return { ...shared, margin: "none", orientation: "auto" };
  return shared;
}

type Props = {
  slug: string;
  locale: string;
  options: Options;
  onChange: (key: string, value: string | boolean | File) => void;
  onBatchChange?: (patch: Record<string, string | boolean | File>) => void;
};

export function ToolOptions({ slug, locale, options, onChange, onBatchChange }: Props) {
  const lang = resolveLang(locale);
  const t = (ru: string, en: string, uz: string) => tr(lang, ru, en, uz);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showPwd, setShowPwd] = useState(false);

  const patch = (values: Record<string, string | boolean | File>) => {
    if (onBatchChange) onBatchChange(values);
    else Object.entries(values).forEach(([k, v]) => onChange(k, v));
  };

  const text = (
    key: string,
    label: string,
    type = "text",
    hint?: string,
    required = false,
    min?: number,
    max?: number,
    step?: string
  ) => (
    <label className="field" key={key}>
      <span>{label}</span>
      <input
        type={type}
        value={String(options[key] ?? "")}
        onChange={(e) => onChange(key, e.target.value)}
        required={required}
        min={min}
        max={max}
        step={type === "number" ? step ?? "any" : undefined}
        placeholder={hint}
      />
      {hint && <small>{hint}</small>}
    </label>
  );

  const passwordField = (key: string, label: string, required = false) => (
    <label className="field" key={key}>
      <span>{label}</span>
      <div className="password-input-wrap">
        <input
          type={showPwd ? "text" : "password"}
          value={String(options[key] ?? "")}
          onChange={(e) => onChange(key, e.target.value)}
          required={required}
          placeholder="••••••••"
        />
        <button
          type="button"
          className="password-toggle"
          onClick={() => setShowPwd((v) => !v)}
          aria-label={
            showPwd
              ? t("Скрыть пароль", "Hide password", "Parolni yashirish")
              : t("Показать пароль", "Show password", "Parolni ko'rsatish")
          }
        >
          <Icon name={showPwd ? "eye-off" : "eye"} size={15} />
        </button>
      </div>
    </label>
  );

  const select = (key: string, label: string, values: [string, string][]) => (
    <label className="field" key={key}>
      <span>{label}</span>
      <select value={String(options[key] ?? "")} onChange={(e) => onChange(key, e.target.value)}>
        {values.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );

  const check = (key: string, label: string) => (
    <label className="check-field" key={key}>
      <input
        type="checkbox"
        checked={Boolean(options[key])}
        onChange={(e) => onChange(key, e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );

  const hasImageFile = typeof File !== "undefined" && options.image instanceof File;

  const image = (
    <div className="field">
      <span>{t("Изображение PNG или JPG", "PNG or JPG image", "PNG yoki JPG rasm")}</span>
      <input
        ref={fileInputRef}
        className="file-input"
        type="file"
        accept="image/png,image/jpeg"
        onChange={(e) => e.target.files?.[0] && onChange("image", e.target.files[0])}
      />
      {hasImageFile && (
        <div className="selected-inline-file">
          <small title={(options.image as File).name}>{(options.image as File).name}</small>
          <button
            type="button"
            className="icon-button"
            aria-label={t("Удалить изображение", "Remove image", "Rasmni o'chirish")}
            onClick={() => {
              onChange("image", "");
              if (fileInputRef.current) fileInputRef.current.value = "";
            }}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
    </div>
  );

  const posLabels = [
    t("Слева сверху", "Top left", "Yuqori chap"),
    t("Сверху", "Top center", "Yuqori markaz"),
    t("Справа сверху", "Top right", "Yuqori o'ng"),
    t("Слева", "Center left", "Chap markaz"),
    t("По центру", "Center", "Markaz"),
    t("Справа", "Center right", "O'ng markaz"),
    t("Слева снизу", "Bottom left", "Pastki chap"),
    t("Снизу", "Bottom center", "Pastki markaz"),
    t("Справа снизу", "Bottom right", "Pastki o'ng"),
  ];
  const posIds = [
    "top-left",
    "top-center",
    "top-right",
    "center-left",
    "center",
    "center-right",
    "bottom-left",
    "bottom-center",
    "bottom-right",
  ];

  const position = (
    <fieldset className="position-field">
      <legend>{t("Расположение", "Position", "Joylashuv")}</legend>
      <div className="position-picker">
        {posIds.map((p, i) => {
          const disabled =
            ["center-left", "center-right"].includes(p) ||
            (slug === "watermark" && ["top-center", "bottom-center"].includes(p));
          return (
            <button
              key={p}
              type="button"
              aria-label={posLabels[i]}
              title={
                disabled
                  ? t("Не поддерживается", "Not supported", "Qo'llab-quvvatlanmaydi")
                  : posLabels[i]
              }
              disabled={disabled}
              aria-pressed={options.position === p}
              onClick={() => onChange("position", p)}
            >
              <span />
            </button>
          );
        })}
      </div>
    </fieldset>
  );

  const opacity = (
    <label className="field">
      <span>
        {t("Непрозрачность", "Opacity", "Shaffoflik")} <b>{Math.round(Number(options.opacity) * 100)}%</b>
      </span>
      <input
        type="range"
        min="0.1"
        max="1"
        step="0.05"
        value={String(options.opacity)}
        onChange={(e) => onChange("opacity", e.target.value)}
      />
    </label>
  );

  const htmlMode = String(options.htmlMode || "url");

  return (
    <div className="tool-options">
      {["split", "delete", "extract-pages"].includes(slug) && (
        <>
          {text(
            "pages",
            t("Номера страниц", "Page numbers", "Sahifa raqamlari"),
            "text",
            t(
              "Например: 1, 3-5. Или кликните по миниатюрам слева.",
              "Example: 1, 3-5. Or click thumbnails on the left.",
              "Masalan: 1, 3-5. Yoki chapdagi sahifalarni bosing."
            ),
            true
          )}
          <p className="option-note">
            {slug === "split"
              ? t(
                  "Каждая выбранная страница сохранится отдельным PDF в ZIP-архиве.",
                  "Each selected page becomes a separate PDF inside a ZIP archive.",
                  "Tanlangan har bir sahifa ZIP arxivda alohida PDF sifatida saqlanadi."
                )
              : slug === "delete"
              ? t(
                  "Выбранные страницы будут удалены из копии документа.",
                  "Selected pages will be removed from the output PDF.",
                  "Tanlangan sahifalar hujjat nusxasidan o'chiriladi."
                )
              : t(
                  "Выбранные страницы объединятся в один новый PDF.",
                  "Selected pages will be saved together as one new PDF.",
                  "Tanlangan sahifalar bitta yangi PDF faylga saqlanadi."
                )}
          </p>
        </>
      )}

      {slug === "compress" && (
        <>
          <div className="segmented-cards" role="radiogroup" aria-label={t("Уровень сжатия", "Compression level", "Siqish darajasi")}>
            {[
              ["low", t("Сильное", "Strong", "Kuchli"), t("Минимум веса (JPG 45%)", "Smallest size (JPG 45%)", "Eng kichik hajm (JPG 45%)")],
              ["medium", t("Баланс", "Balanced", "Muvozanatli"), t("Оптимально (JPG 70%)", "Recommended (JPG 70%)", "Tavsiya etiladi (JPG 70%)")],
              ["high", t("Высокое", "High quality", "Yuqori sifat"), t("Чёткие фото (JPG 90%)", "Sharp images (JPG 90%)", "Tiniq rasmlar (JPG 90%)")],
            ].map(([val, title, sub]) => (
              <button
                key={val}
                type="button"
                role="radio"
                aria-checked={options.quality === val}
                className={`segment-card ${options.quality === val ? "active" : ""}`}
                onClick={() => onChange("quality", val)}
              >
                <strong>{title}</strong>
                <small>{sub}</small>
              </button>
            ))}
          </div>
          <p className="option-note">
            {t(
              "Если документ уже оптимизирован, вернём исходный файл без увеличения веса.",
              "If compression doesn't shrink the file, the original PDF is returned unchanged.",
              "Agar fayl kichraymasa, asl PDF o'zgarishsiz qaytariladi."
            )}
          </p>
        </>
      )}

      {slug === "rotate" &&
        select("angle", t("Поворот по часовой стрелке", "Clockwise rotation", "Soat strelkasi bo'yicha"), [
          ["90", "90°"],
          ["180", "180°"],
          ["270", "270°"],
        ])}

      {slug === "watermark" && (
        <>
          {text("text", t("Текст водяного знака", "Watermark text", "Suv belgisi matni"), "text", t("Например: КОНФИДЕНЦИАЛЬНО", "Example: CONFIDENTIAL", "Masalan: MAXFIY"))}
          {image}
          {position}
          {opacity}
          <div className="field-row">
            {text("fontSize", t("Размер, pt", "Font size", "Shrift, pt"), "number", undefined, false, 8, 200, "1")}
            {text("color", t("Цвет", "Color", "Rang"), "color")}
          </div>
          {text("rotation", t("Угол поворота, °", "Rotation, °", "Burchak, °"), "number", undefined, false, -360, 360, "1")}
        </>
      )}

      {slug === "page-numbers" && (
        <>
          {position}
          {select("format", t("Формат", "Format", "Format"), [
            ["1", "1, 2, 3…"],
            ["1 / N", "1 / 10"],
            ["Page 1", "Page 1"],
            ["Page 1 of N", "Page 1 of 10"],
          ])}
          <div className="field-row">
            {text("startNumber", t("Начать с", "Start at", "Boshlash"), "number", undefined, false, 1, 100000, "1")}
            {text("fontSize", t("Размер, pt", "Font size", "Shrift, pt"), "number", undefined, false, 6, 72, "1")}
          </div>
          <div className="field-row">
            {text("margin", t("Отступ, pt", "Margin, pt", "Chet, pt"), "number", undefined, false, 0, 100, "1")}
            {text("color", t("Цвет", "Color", "Rang"), "color")}
          </div>
        </>
      )}

      {slug === "crop" && (
        <>
          {select("mode", t("Способ обрезки", "Crop mode", "Kesish usuli"), [
            ["margins", t("Убрать поля", "Remove margins", "Chetlarni qirqish")],
            ["rect", t("Оставить область", "Keep a rectangle", "Sohani qoldirish")],
          ])}
          {select("unit", t("Единицы измерения", "Units", "O'lchov birligi"), [
            ["pt", "pt"],
            ["mm", t("мм", "mm", "mm")],
          ])}
          {options.mode === "margins" && (
            <div className="preset-row">
              <button type="button" className="preset-btn" onClick={() => patch({ unit: "mm", top: "10", bottom: "10", left: "10", right: "10" })}>
                {t("−10 мм", "−10 mm", "−10 mm")}
              </button>
              <button type="button" className="preset-btn" onClick={() => patch({ unit: "pt", top: "20", bottom: "20", left: "20", right: "20" })}>
                {t("−20 pt", "−20 pt", "−20 pt")}
              </button>
              <button type="button" className="preset-btn" onClick={() => patch({ top: "0", bottom: "0", left: "0", right: "0" })}>
                {t("Сбросить", "Reset", "Tozalash")}
              </button>
            </div>
          )}
          <div className="field-row">
            {(options.mode === "margins"
              ? [
                  ["top", t("Сверху", "Top", "Yuqori")],
                  ["bottom", t("Снизу", "Bottom", "Pastki")],
                  ["left", t("Слева", "Left", "Chap")],
                  ["right", t("Справа", "Right", "O'ng")],
                ]
              : [
                  ["x", "X"],
                  ["y", "Y"],
                  ["w", t("Ширина", "Width", "Kenglik")],
                  ["h", t("Высота", "Height", "Balandlik")],
                ]
            ).map(([key, label]) => text(key, label, "number", undefined, false, 0, undefined, "any"))}
          </div>
          {text("pages", t("Страницы", "Pages", "Sahifalar"), "text", t("all — все; или 1,3-5", "all — all pages; or 1,3-5", "all — hammasi; yoki 1,3-5"))}
        </>
      )}

      {slug === "protect" && (
        <>
          {passwordField("user_password", t("Пароль для открытия", "Password to open", "Ochish paroli"), true)}
          {passwordField("owner_password", t("Пароль владельца (необяз.)", "Owner password (optional)", "Ega paroli (ixtiyoriy)"))}
          <p className="option-note">{t("Разрешения для читателя", "Reader permissions", "O'quvchi ruxsatlari")}</p>
          {check("allow_print", t("Печать", "Printing", "Chop etish"))}
          {check("allow_copy", t("Копирование текста", "Copying text", "Matn nusxalash"))}
          {check("allow_modify", t("Редактирование", "Editing", "Tahrirlash"))}
          {check("allow_annotate", t("Комментарии", "Annotations", "Izohlar"))}
        </>
      )}

      {slug === "unlock" && (
        <>
          {passwordField("password", t("Пароль документа", "Document password", "Hujjat paroli"))}
          <p className="option-note">
            {t(
              "Если у файла ограничены только права, пароль можно оставить пустым.",
              "If the PDF only has permission restrictions, leave the password empty.",
              "Agar faylda faqat ruxsat cheklovlari bo'lsa, parolni bo'sh qoldirish mumkin."
            )}
          </p>
        </>
      )}

      {slug === "redact" && (
        <>
          <label className="field">
            <span>{t("Фразы для скрытия", "Phrases to redact", "Yashiriladigan iboralar")}</span>
            <textarea
              rows={5}
              value={String(options.texts ?? "")}
              onChange={(e) => onChange("texts", e.target.value)}
              placeholder={t(
                "Каждая фраза с новой строки (можно с запятыми)",
                "One phrase per line (commas allowed)",
                "Har bir ibora yangi qatordan (vergul bo'lishi mumkin)"
              )}
            />
          </label>
          {check("hide_images", t("Удалить все изображения", "Remove all images", "Barcha rasmlarni o'chirish"))}
          <p className="option-note">
            {t(
              "Выбранный текст и картинки удаляются из PDF безвозвратно.",
              "Matched text and images are permanently removed from the PDF.",
              "Tanlangan matn va rasmlar PDF dan butunlay o'chiriladi."
            )}
          </p>
        </>
      )}

      {slug === "sign" && (
        <>
          {image}
          <SignaturePad
            locale={locale}
            onSave={(file) => {
              onChange("image", file);
              if (fileInputRef.current) fileInputRef.current.value = "";
            }}
            onClear={() => {
              onChange("image", "");
              if (fileInputRef.current) fileInputRef.current.value = "";
            }}
          />
          {position}
          {opacity}
          {text("page", t("Страницы подписи", "Signature pages", "Imzo sahifalari"), "text", t("all — все; или 1,3-5", "all — all pages; or 1,3-5", "all — hammasi; yoki 1,3-5"))}
          {check("customPosition", t("Точные координаты, pt", "Exact coordinates, pt", "Aniq koordinatalar, pt"))}
          {options.customPosition && (
            <div className="field-row">
              {[
                ["x", "X"],
                ["y", "Y"],
                ["w", t("Ширина", "Width", "Kenglik")],
                ["h", t("Высота", "Height", "Balandlik")],
              ].map(([key, label]) => text(key, label, "number", undefined, false, 0, undefined, "any"))}
            </div>
          )}
          <p className="option-note">
            {t(
              "Добавляется визуальная подпись без криптографического сертификата.",
              "Adds a visual signature without a cryptographic certificate.",
              "Kriptografik sertifikatsiz vizual imzo qo'yiladi."
            )}
          </p>
        </>
      )}

      {slug === "pdf-to-jpg" &&
        select("dpi", t("Качество (разрешение)", "Resolution (DPI)", "Sifat (DPI)"), [
          ["72", t("72 dpi · компактно", "72 dpi · smaller files", "72 dpi · ixcham")],
          ["150", t("150 dpi · стандарт", "150 dpi · standard", "150 dpi · standart")],
          ["300", t("300 dpi · для печати", "300 dpi · print quality", "300 dpi · chop etish")],
        ])}

      {["jpg-to-pdf", "scan-to-pdf"].includes(slug) && (
        <>
          {select("orientation", t("Ориентация", "Orientation", "Yo'nalish"), [
            ["auto", t("Авто (по фото)", "Auto (match image)", "Avto (rasmga mos)")],
            ["portrait", t("Книжная", "Portrait", "Kitobiy")],
            ["landscape", t("Альбомная", "Landscape", "Albomli")],
          ])}
          {select("pageSize", t("Размер страницы", "Page size", "Sahifa o'lchami"), [
            ["A4", "A4"],
            ["A3", "A3"],
            ["Letter", "Letter"],
            ["fit", t("По размеру изображения", "Fit image", "Rasmga mos")],
          ])}
          {select("margin", t("Поля", "Margins", "Hoshiyalar"), [
            ["none", t("Без полей", "No margins", "Hoshiyasiz")],
            ["small", t("Маленькие", "Small", "Kichik")],
            ["medium", t("Средние", "Medium", "O'rta")],
            ["large", t("Большие", "Large", "Katta")],
          ])}
        </>
      )}

      {slug === "ocr-pdf" && (
        <>
          {select("lang", t("Язык документа", "Document language", "Hujjat tili"), [
            ["rus+eng", t("Русский и английский", "Russian and English", "Rus va ingliz")],
            ["eng", t("Английский", "English", "Ingliz")],
            ["rus", t("Русский", "Russian", "Rus")],
            ["uzb+eng", t("Узбекский и английский", "Uzbek and English", "O'zbek va ingliz")],
          ])}
          <p className="option-note">
            {t(
              "Требуется Tesseract OCR с нужными языковыми пакетами.",
              "Requires Tesseract OCR with matching language data.",
              "Tegishli til paketlari bilan Tesseract OCR kerak."
            )}
          </p>
        </>
      )}

      {slug === "html-to-pdf" && (
        <>
          <div className="mode-tabs" role="tablist" aria-label={t("Источник HTML", "HTML source", "HTML manbasi")}>
            {[
              ["url", "URL"],
              ["html", t("HTML-код", "HTML code", "HTML kod")],
              ["file", t("Файл", "HTML file", "Fayl")],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                role="tab"
                aria-selected={htmlMode === val}
                className={`mode-tab ${htmlMode === val ? "active" : ""}`}
                onClick={() => onChange("htmlMode", val)}
              >
                {label}
              </button>
            ))}
          </div>
          {htmlMode === "url" && text("url", t("Адрес страницы", "Web page URL", "Veb-sahifa URL"), "url", "https://example.com")}
          {htmlMode === "html" && (
            <label className="field">
              <span>{t("HTML-разметка", "HTML markup", "HTML kodi")}</span>
              <textarea
                rows={7}
                value={String(options.html ?? "")}
                onChange={(e) => onChange("html", e.target.value)}
                placeholder="<h1>Salom!</h1>"
              />
            </label>
          )}
          {htmlMode === "file" && (
            <p className="option-note">
              {t(
                "Загрузите локальный .html или .htm файл слева.",
                "Upload a local .html or .htm file on the left.",
                "Chap tomonda .html yoki .htm fayl yuklang."
              )}
            </p>
          )}
        </>
      )}

      {["word-to-pdf", "excel-to-pdf", "ppt-to-pdf"].includes(slug) && (
        <p className="option-note">
          {t(
            "Конвертация выполняется через LibreOffice.",
            "Converted using LibreOffice.",
            "LibreOffice orqali konvertatsiya qilinadi."
          )}
        </p>
      )}
      {slug === "pdf-to-word" && (
        <p className="option-note">
          {t(
            "Текстовый PDF конвертируется в DOCX. Для сканов сначала запустите OCR.",
            "Text PDFs convert to DOCX. Run OCR on scanned files first.",
            "Matnli PDF DOCX ga aylanadi. Skanlar uchun avval OCR ishlating."
          )}
        </p>
      )}
      {slug === "pdf-to-excel" && (
        <p className="option-note">
          {t(
            "Таблицы извлекаются в листы XLSX. Для сканов сначала запустите OCR.",
            "Tables extract to XLSX sheets. Run OCR on scanned files first.",
            "Jadvallar XLSX varaqlariga chiqariladi. Skanlar uchun avval OCR ishlating."
          )}
        </p>
      )}
      {slug === "pdf-to-ppt" && (
        <p className="option-note">
          {t(
            "Каждая страница помещается на слайд 16:9 с сохранением пропорций.",
            "Each page is placed on a 16:9 slide preserving its aspect ratio.",
            "Har bir sahifa proporsiyasini saqlab 16:9 slaydga joylanadi."
          )}
        </p>
      )}
      {slug === "pdf-to-pdfa" && (
        <p className="option-note">
          {t(
            "Преобразует документ в архивный формат PDF/A-2b. Требуется Ghostscript.",
            "Converts to archival PDF/A-2b. Requires Ghostscript.",
            "PDF/A-2b arxiv formatiga o'tkazadi. Ghostscript kerak."
          )}
        </p>
      )}
      {slug === "repair-pdf" && (
        <p className="option-note">
          {t(
            "Пересобирает таблицу ссылок и читаемые страницы через PyMuPDF и pikepdf.",
            "Rebuilds xref tables and readable pages via PyMuPDF and pikepdf.",
            "PyMuPDF va pikepdf orqali shikastlangan PDF tuzilishini tiklaydi."
          )}
        </p>
      )}
      {["merge", "organize-pdf"].includes(slug) && (
        <p className="option-note">
          {t(
            "Перетаскивайте страницы или используйте кнопки под миниатюрами.",
            "Drag pages or use the buttons below each thumbnail.",
            "Sahifalarni sudrang yoki pastdagi tugmalar bilan tartiblang."
          )}
        </p>
      )}
      {slug === "pdf-to-markdown" && (
        <p className="option-note">
          {t(
            "Извлекает заголовки, абзацы и таблицы в .md файл.",
            "Extracts headings, paragraphs and tables to .md.",
            "Sarlavha, matn va jadvallarni .md faylga ajratadi."
          )}
        </p>
      )}
      {slug === "compare" && (
        <p className="option-note">
          {t(
            "Первый файл — оригинал, второй — новая версия.",
            "First file is the original, second is the updated version.",
            "1-fayl — asl nusxa, 2-fayl — yangi versiya."
          )}
        </p>
      )}
    </div>
  );
}

function SignaturePad({
  locale,
  onSave,
  onClear,
}: {
  locale: string;
  onSave: (file: File) => void;
  onClear: () => void;
}) {
  const lang = resolveLang(locale);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  const drawPoint = (e: React.PointerEvent<HTMLCanvasElement>, start: boolean) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const x = ((e.clientX - rect.left) * el.width) / rect.width;
    const y = ((e.clientY - rect.top) * el.height) / rect.height;
    if (start) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.strokeStyle = "#181a24";
      ctx.lineWidth = 3.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    } else {
      ctx.lineTo(x, y);
      ctx.stroke();
    }
  };

  return (
    <div className="signature-pad">
      <p>{tr(lang, "Или нарисуйте подпись", "Or draw your signature", "Yoki imzoni chizing")}</p>
      <canvas
        ref={canvas}
        width={600}
        height={240}
        aria-label={tr(lang, "Поле для рисования подписи", "Draw signature", "Imzo chizish maydoni")}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawPoint(e, true);
          drawing.current = true;
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          drawPoint(e, false);
        }}
        onPointerUp={() => {
          if (!drawing.current) return;
          drawing.current = false;
          canvas.current?.toBlob((blob) => {
            if (blob) onSave(new File([blob], "signature.png", { type: "image/png" }));
          });
        }}
        onPointerCancel={() => {
          drawing.current = false;
        }}
      />
      <button
        type="button"
        className="text-action"
        onClick={() => {
          canvas.current?.getContext("2d")?.clearRect(0, 0, 600, 240);
          onClear();
        }}
      >
        {tr(lang, "Очистить рисунок", "Clear drawing", "Chizmani tozalash")}
      </button>
    </div>
  );
}
