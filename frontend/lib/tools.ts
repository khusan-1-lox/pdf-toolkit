export type LocalText = { ru: string; en: string; uz: string };
export type CapabilityKey = "libreoffice" | "tesseract" | "ghostscript" | "weasyprint";
export type Tool = {
  slug: string;
  category: string;
  title: LocalText;
  description: LocalText;
  icon: string;
  color: string;
  popular?: boolean;
  requires?: CapabilityKey;
};

export const CATEGORIES: { id: string; title: LocalText; icon: string }[] = [
  { id: "all", title: { ru: "Все инструменты", en: "All tools", uz: "Barcha vositalar" }, icon: "grid" },
  { id: "organize", title: { ru: "Страницы", en: "Organize", uz: "Sahifalar" }, icon: "layers" },
  { id: "optimize", title: { ru: "Оптимизация", en: "Optimize", uz: "Optimallashtirish" }, icon: "bolt" },
  { id: "convert", title: { ru: "Конвертация", en: "Convert", uz: "Konvertatsiya" }, icon: "rotate" },
  { id: "edit", title: { ru: "Редактирование", en: "Edit", uz: "Tahrirlash" }, icon: "pen" },
  { id: "security", title: { ru: "Защита", en: "Security", uz: "Xavfsizlik" }, icon: "shield" },
];

export const CAPABILITY_LABELS: Record<CapabilityKey, LocalText> = {
  libreoffice: { ru: "LibreOffice", en: "LibreOffice", uz: "LibreOffice" },
  tesseract: { ru: "Tesseract OCR", en: "Tesseract OCR", uz: "Tesseract OCR" },
  ghostscript: { ru: "Ghostscript", en: "Ghostscript", uz: "Ghostscript" },
  weasyprint: { ru: "WeasyPrint", en: "WeasyPrint", uz: "WeasyPrint" },
};

const tool = (
  slug: string,
  category: string,
  icon: string,
  color: string,
  ru: string,
  en: string,
  uz: string,
  ruDesc: string,
  enDesc: string,
  uzDesc: string,
  options: { popular?: boolean; requires?: CapabilityKey } = {}
): Tool => ({
  slug,
  category,
  icon,
  color,
  title: { ru, en, uz },
  description: { ru: ruDesc, en: enDesc, uz: uzDesc },
  popular: options.popular,
  requires: options.requires,
});

export const READER_TOOL = tool(
  "reader",
  "edit",
  "book-open",
  "violet",
  "PDF Ридер",
  "PDF Reader",
  "PDF O'quvchi",
  "Вкладки, организация страниц, поиск, закладки, слои, вложения и свойства PDF.",
  "Tabs, page organization, search, bookmarks, layers, attachments and PDF properties.",
  "Varaqalar, sahifalarni tartiblash, qidiruv, xatcho'plar, qatlamlar, ilovalar va PDF xususiyatlari.",
  { popular: true }
);

export const TOOLS: Tool[] = [
  READER_TOOL,
  tool(
    "edit-pdf",
    "edit",
    "pen",
    "amber",
    "Редактор PDF",
    "Edit PDF",
    "PDF Tahrirlagich",
    "Добавляйте текст, маркер, ластик, фигуры, линии, рисунки и изображения.",
    "Add text, highlights, whiteout, shapes, lines, drawings and images.",
    "Matn, marker, o'chirgich, shakl, chiziq, rasm va chizmalar qo'shing.",
    { popular: true }
  ),
  tool(
    "merge",
    "organize",
    "merge",
    "violet",
    "Объединить PDF",
    "Merge PDF",
    "PDF birlashtirish",
    "Соберите несколько документов в один в нужном порядке.",
    "Combine multiple documents into one in any order.",
    "Bir nechta PDF fayllarni kerakli tartibda bitta hujjatga birlashtiring.",
    { popular: true }
  ),
  tool(
    "split",
    "organize",
    "split",
    "rose",
    "Разделить PDF",
    "Split PDF",
    "PDF ajratish",
    "Сохраните выбранные страницы как отдельные PDF в ZIP.",
    "Split selected pages into separate PDFs in a ZIP archive.",
    "Tanlangan sahifalarni alohida PDF fayllar qilib ZIP arxivga saqlang.",
    { popular: true }
  ),
  tool(
    "compress",
    "optimize",
    "compress",
    "green",
    "Сжать PDF",
    "Compress PDF",
    "PDF siqish",
    "Уменьшите размер файла с контролем качества.",
    "Reduce file size with adjustable image quality.",
    "Tasvir sifatini saqlagan holda PDF fayl hajmini kamaytiring.",
    { popular: true }
  ),
  tool(
    "pdf-to-word",
    "convert",
    "word",
    "blue",
    "PDF в Word",
    "PDF to Word",
    "PDF → Word",
    "Превратите PDF в редактируемый документ DOCX.",
    "Convert a PDF into an editable DOCX document.",
    "PDF hujjatni tahrirlanadigan DOCX faylga aylantiring.",
    { popular: true }
  ),
  tool(
    "jpg-to-pdf",
    "convert",
    "image",
    "amber",
    "Изображения в PDF",
    "Images to PDF",
    "Rasmlardan PDF",
    "Соберите JPG, PNG, WebP, BMP и TIFF в PDF.",
    "Turn JPG, PNG, WebP, BMP and TIFF images into a PDF.",
    "JPG, PNG, WebP, BMP va TIFF rasmlarni PDF hujjatga yig'ing.",
    { popular: true }
  ),
  tool(
    "sign",
    "security",
    "pen",
    "violet",
    "Подписать PDF",
    "Sign PDF",
    "PDF imzolash",
    "Нарисуйте или загрузите визуальную подпись.",
    "Draw or upload a signature and place it on pages.",
    "Imzoni chizing yoki yuklang va sahifalarga joylashtiring.",
    { popular: true }
  ),
  tool(
    "pdf-to-jpg",
    "convert",
    "image",
    "rose",
    "PDF в JPG",
    "PDF to JPG",
    "PDF → JPG",
    "Сохраните страницы документа как JPG (72–300 dpi).",
    "Export PDF pages as JPG images (72–300 dpi).",
    "PDF sahifalarini JPG rasmlar sifatida saqlang (72–300 dpi)."
  ),
  tool(
    "organize-pdf",
    "organize",
    "organize",
    "violet",
    "Организовать PDF",
    "Organize PDF",
    "Sahifalarni tartiblash",
    "Меняйте порядок, поворачивайте, дублируйте и удаляйте страницы.",
    "Reorder, rotate, duplicate and remove pages.",
    "Sahifalarni tartiblang, aylantiring, nusxalang yoki o'chiring."
  ),
  tool(
    "extract-pages",
    "organize",
    "extract",
    "blue",
    "Извлечь страницы",
    "Extract pages",
    "Sahifalarni ajratib olish",
    "Сохраните выбранные страницы в один новый PDF.",
    "Save selected pages into a single new PDF.",
    "Tanlangan sahifalarni bitta yangi PDF faylga saqlang."
  ),
  tool(
    "delete",
    "organize",
    "trash",
    "rose",
    "Удалить страницы",
    "Remove pages",
    "Sahifalarni o'chirish",
    "Уберите лишние страницы и оставьте только нужное.",
    "Remove unwanted pages and keep what matters.",
    "Keraksiz sahifalarni olib tashlang, faqat muhimlarini qoldiring."
  ),
  tool(
    "rotate",
    "organize",
    "rotate",
    "violet",
    "Повернуть PDF",
    "Rotate PDF",
    "PDF aylantirish",
    "Поверните один или несколько PDF на 90°, 180° или 270°.",
    "Rotate one or more PDFs by 90°, 180° or 270°.",
    "Bir yoki bir nechta PDF faylni 90°, 180° yoki 270° ga aylantiring."
  ),
  tool(
    "word-to-pdf",
    "convert",
    "word",
    "blue",
    "Word в PDF",
    "Word to PDF",
    "Word → PDF",
    "Преобразуйте DOC и DOCX в PDF через LibreOffice.",
    "Convert DOC and DOCX files to PDF via LibreOffice.",
    "DOC va DOCX fayllarni LibreOffice orqali PDF ga aylantiring.",
    { requires: "libreoffice" }
  ),
  tool(
    "excel-to-pdf",
    "convert",
    "sheet",
    "green",
    "Excel в PDF",
    "Excel to PDF",
    "Excel → PDF",
    "Превратите таблицы XLS и XLSX в PDF через LibreOffice.",
    "Convert XLS and XLSX spreadsheets to PDF via LibreOffice.",
    "XLS va XLSX jadvallarni LibreOffice orqali PDF ga aylantiring.",
    { requires: "libreoffice" }
  ),
  tool(
    "pdf-to-excel",
    "convert",
    "sheet",
    "green",
    "PDF в Excel",
    "PDF to Excel",
    "PDF → Excel",
    "Извлеките таблицы и текст из PDF в XLSX.",
    "Extract tables and text from a PDF into XLSX.",
    "PDF ichidagi jadvallar va matnni XLSX faylga chiqaring."
  ),
  tool(
    "ppt-to-pdf",
    "convert",
    "slides",
    "amber",
    "PowerPoint в PDF",
    "PowerPoint to PDF",
    "PowerPoint → PDF",
    "Конвертируйте PPT и PPTX в PDF через LibreOffice.",
    "Convert PPT and PPTX presentations to PDF via LibreOffice.",
    "PPT va PPTX taqdimotlarni LibreOffice orqali PDF ga aylantiring.",
    { requires: "libreoffice" }
  ),
  tool(
    "pdf-to-ppt",
    "convert",
    "slides",
    "amber",
    "PDF в PowerPoint",
    "PDF to PowerPoint",
    "PDF → PowerPoint",
    "Поместите каждую страницу на слайд с сохранением пропорций.",
    "Place each PDF page onto a slide preserving aspect ratio.",
    "Har bir PDF sahifasini proporsiyasini saqlagan holda slaydga joylang."
  ),
  tool(
    "html-to-pdf",
    "convert",
    "code",
    "blue",
    "HTML в PDF",
    "HTML to PDF",
    "HTML → PDF",
    "Преобразуйте URL, HTML-код или файл в PDF.",
    "Convert a URL, HTML code or HTML file into a PDF.",
    "URL manzil, HTML kod yoki faylni PDF ga aylantiring.",
    { requires: "weasyprint" }
  ),
  tool(
    "pdf-to-markdown",
    "convert",
    "markdown",
    "slate",
    "PDF в Markdown",
    "PDF to Markdown",
    "PDF → Markdown",
    "Извлеките текст, заголовки и таблицы в .md файл.",
    "Extract text, headings and tables into a .md file.",
    "Matn, sarlavha va jadvallarni .md faylga ajratib oling."
  ),
  tool(
    "pdf-to-pdfa",
    "convert",
    "archive",
    "violet",
    "PDF в PDF/A",
    "PDF to PDF/A",
    "PDF → PDF/A",
    "Подготовьте документ в архивный формат PDF/A-2b.",
    "Convert to archival PDF/A-2b via Ghostscript.",
    "Hujjatni uzoq muddat saqlash uchun PDF/A-2b formatiga o'tkazing.",
    { requires: "ghostscript" }
  ),
  tool(
    "watermark",
    "edit",
    "watermark",
    "blue",
    "Водяной знак",
    "Watermark",
    "Suv belgisi",
    "Добавьте текст или логотип на страницы документа.",
    "Add a text or logo watermark onto your pages.",
    "Sahifalarga matn yoki logotip ko'rinishida suv belgisi qo'ying."
  ),
  tool(
    "page-numbers",
    "edit",
    "numbers",
    "violet",
    "Номера страниц",
    "Page numbers",
    "Sahifa raqamlari",
    "Добавьте аккуратную нумерацию в выбранном формате.",
    "Add clean page numbering in your chosen format.",
    "Kerakli formatda tartibli sahifa raqamlarini qo'shing."
  ),
  tool(
    "crop",
    "edit",
    "crop",
    "amber",
    "Обрезать PDF",
    "Crop PDF",
    "PDF kesish",
    "Уберите поля или выделите прямоугольную область.",
    "Trim margins or keep a specific rectangular area.",
    "Chetlarni qirqing yoki kerakli to'rtburchak sohani qoldiring."
  ),
  tool(
    "pdf-forms",
    "edit",
    "form",
    "blue",
    "PDF-формы",
    "PDF forms",
    "PDF formalar",
    "Заполняйте формы и создавайте интерактивные поля.",
    "Fill existing forms or add new interactive fields.",
    "Mavjud formalarni to'ldiring yoki yangi interaktiv maydonlar qo'shing."
  ),
  tool(
    "ocr-pdf",
    "optimize",
    "ocr",
    "green",
    "Распознать текст",
    "OCR PDF",
    "Matnni tanish (OCR)",
    "Сделайте сканированный PDF доступным для поиска.",
    "Make scanned PDFs searchable with Tesseract OCR.",
    "Skanerlangan PDF fayllarni qidiriladigan matnga aylantiring.",
    { requires: "tesseract" }
  ),
  tool(
    "repair-pdf",
    "optimize",
    "repair",
    "amber",
    "Восстановить PDF",
    "Repair PDF",
    "PDF tiklash",
    "Пересоберите структуру повреждённого документа.",
    "Rebuild the structure of a damaged PDF file.",
    "Shikastlangan PDF hujjat tuzilishini qayta tiklang."
  ),
  tool(
    "scan-to-pdf",
    "organize",
    "scan",
    "green",
    "Сканировать в PDF",
    "Scan to PDF",
    "PDF ga skanerlash",
    "Сфотографируйте документ или загрузите снимки.",
    "Take a photo of a document or upload images.",
    "Hujjatni suratga oling yoki rasmlarni yuklab PDF yarating."
  ),
  tool(
    "protect",
    "security",
    "lock",
    "rose",
    "Защитить PDF",
    "Protect PDF",
    "PDF himoyalash",
    "Зашифруйте PDF паролем и настройте права доступа.",
    "Encrypt a PDF with a password and reader permissions.",
    "PDF faylni parol bilan shifrlang va ruxsatlarni sozlang."
  ),
  tool(
    "unlock",
    "security",
    "unlock",
    "green",
    "Разблокировать PDF",
    "Unlock PDF",
    "PDF qulfdan chiqarish",
    "Снимите пароль или ограничения доступа с документа.",
    "Remove a password or restrictions from a PDF.",
    "Parolni bilgan holda himoya va cheklovlarni olib tashlang."
  ),
  tool(
    "redact",
    "security",
    "redact",
    "slate",
    "Скрыть данные",
    "Redact PDF",
    "Ma'lumotlarni yashirish",
    "Безвозвратно удалите конфиденциальный текст и картинки.",
    "Permanently remove sensitive text and images.",
    "Maxfiy matn va rasmlarni PDF dan butunlay o'chirib tashlang."
  ),
  tool(
    "compare",
    "edit",
    "compare",
    "violet",
    "Сравнить PDF",
    "Compare PDF",
    "PDF solishtirish",
    "Сравните два документа постранично с подсветкой отличий.",
    "Compare two PDFs page by page with highlighted diffs.",
    "Ikki PDF hujjatni sahifama-sahifa farqlari bilan solishtiring."
  ),
];

export const WORKFLOW_TOOL = tool(
  "workflows",
  "organize",
  "workflow",
  "violet",
  "Цепочки действий",
  "Workflows",
  "Amallar zanjiri",
  "Применяйте несколько операций к документу за один запуск.",
  "Chain multiple operations on your document in one run.",
  "Bir nechta amalni hujjatga ketma-ket bitta bosishda qo'llang."
);

export const getTool = (slug: string) => {
  const normalized = slug === "repair" ? "repair-pdf" : slug === "pdfa" ? "pdf-to-pdfa" : slug;
  return (
    TOOLS.find((t) => t.slug === normalized) ||
    (normalized === "workflows" ? WORKFLOW_TOOL : undefined)
  );
};

export const FOLLOW_UP_SLUGS = ["reader", "edit-pdf", "compress", "protect", "watermark", "page-numbers", "rotate", "sign"];
