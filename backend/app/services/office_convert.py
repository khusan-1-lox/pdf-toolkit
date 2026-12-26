import asyncio
import glob
import os
import re
import shutil
import subprocess
import tempfile
import fitz  # PyMuPDF

SEMAPHORE = asyncio.Semaphore(max(1, int(os.getenv("OFFICE_CONVERT_SEMAPHORE", "3"))))
TIMEOUT = max(10, int(os.getenv("OFFICE_CONVERT_TIMEOUT", "60")))

_XML_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


def _clean_xml_text(text: str) -> str:
    return _XML_CTRL_RE.sub("", text or "")


def find_libreoffice() -> str | None:
    found = shutil.which("soffice") or shutil.which("libreoffice")
    if found:
        return found
    candidates = [
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
    ]
    candidates.extend(glob.glob(r"C:\Program Files\LibreOffice*\program\soffice.exe"))
    for path in candidates:
        if os.path.isfile(path):
            return path
    return None


def _run_libreoffice(soffice: str, input_path: str, out_dir: str, timeout: int) -> subprocess.CompletedProcess:
    profile_dir = tempfile.mkdtemp(prefix="lo-profile-")
    try:
        profile_uri = "file:///" + os.path.abspath(profile_dir).replace("\\", "/").lstrip("/")
        return subprocess.run(
            [
                soffice,
                f"-env:UserInstallation={profile_uri}",
                "--headless",
                "--invisible",
                "--norestore",
                "--convert-to",
                "pdf",
                "--outdir",
                out_dir,
                input_path,
            ],
            capture_output=True,
            timeout=timeout,
        )
    finally:
        shutil.rmtree(profile_dir, ignore_errors=True)


async def convert_office_to_pdf(input_path: str, out_dir: str, timeout: int = TIMEOUT) -> str:
    soffice = find_libreoffice()
    if not soffice:
        raise FileNotFoundError("LibreOffice (soffice) is not installed on the server")
    async with SEMAPHORE:
        proc = await asyncio.to_thread(_run_libreoffice, soffice, input_path, out_dir, timeout)
        if proc.returncode != 0:
            err = (proc.stderr or b"").decode("utf-8", errors="replace")[:500]
            raise RuntimeError(f"LibreOffice failed: {err}")
        base = os.path.splitext(os.path.basename(input_path))[0] + ".pdf"
        out = os.path.join(out_dir, base)
        if not os.path.exists(out):
            candidates = [os.path.join(out_dir, f) for f in os.listdir(out_dir) if f.lower().endswith(".pdf")]
            if not candidates:
                raise RuntimeError("Conversion produced no PDF")
            out = candidates[0]
        return out


def convert_pdf_to_docx(pdf_path: str, out_path: str) -> None:
    with fitz.open(pdf_path) as check:
        if check.needs_pass:
            raise ValueError("Encrypted PDF not supported")
        if len(check) == 0:
            raise ValueError("PDF has no pages")

    # Try pdf2docx for high-fidelity layout preservation (tables, columns, fonts)
    try:
        from pdf2docx import Converter

        cv = Converter(pdf_path)
        try:
            cv.convert(out_path, start=0, end=None)
        finally:
            cv.close()
        if os.path.exists(out_path) and os.path.getsize(out_path) > 500:
            return
    except Exception:
        pass

    # Fallback: text + images via PyMuPDF + python-docx
    from docx import Document
    from docx.shared import Inches

    word = Document()
    with fitz.open(pdf_path) as doc:
        for page in doc:
            text = _clean_xml_text(page.get_text())
            if text.strip():
                word.add_paragraph(text)
            for img in page.get_images(full=True):
                img_path = out_path + f"_tmp_{page.number}_{img[0]}.png"
                pix = None
                try:
                    pix = fitz.Pixmap(doc, img[0])
                    if pix.n - pix.alpha > 3:
                        pix = fitz.Pixmap(fitz.csRGB, pix)
                    pix.save(img_path)
                    width_in = max(0.5, min(6.0, pix.w / 150.0))
                    word.add_picture(img_path, width=Inches(width_in))
                except Exception:
                    continue
                finally:
                    pix = None
                    if os.path.exists(img_path):
                        try:
                            os.remove(img_path)
                        except OSError:
                            pass
    word.save(out_path)


def convert_pdf_to_xlsx(pdf_path: str, out_path: str) -> None:
    with fitz.open(pdf_path) as check:
        if check.needs_pass:
            raise ValueError("Encrypted PDF not supported")
        if len(check) == 0:
            raise ValueError("PDF has no pages")

    from openpyxl import Workbook

    # Try pdfplumber table extraction for real tables
    try:
        import pdfplumber

        wb = Workbook()
        wb.remove(wb.active)
        with pdfplumber.open(pdf_path) as pdf:
            for pi, page in enumerate(pdf.pages):
                tables = page.extract_tables() or []
                if tables:
                    for ti, table in enumerate(tables):
                        ws = wb.create_sheet(title=f"P{pi+1}_T{ti+1}"[:31])
                        for r, row in enumerate(table):
                            for c, val in enumerate(row):
                                if isinstance(val, str):
                                    val = _clean_xml_text(val)
                                ws.cell(row=r + 1, column=c + 1, value=val)
                else:
                    text = _clean_xml_text(page.extract_text() or "")
                    if text.strip():
                        ws = wb.create_sheet(title=f"P{pi+1}_text"[:31])
                        row_idx = 1
                        for line in text.splitlines():
                            if line.strip():
                                ws.cell(row=row_idx, column=1, value=line)
                                row_idx += 1
        if len(wb.sheetnames) == 0:
            raise ValueError("No data extracted")
        wb.save(out_path)
        return
    except Exception:
        pass

    # Fallback: monotonic line dump via PyMuPDF
    wb = Workbook()
    ws = wb.active
    ws.title = "Sheet1"
    row_idx = 1
    with fitz.open(pdf_path) as doc:
        for i, page in enumerate(doc):
            text = _clean_xml_text(page.get_text())
            lines = [line for line in text.splitlines() if line.strip()]
            if not lines:
                continue
            if row_idx > 1:
                row_idx += 1  # blank separator row between pages
            ws.cell(row=row_idx, column=1, value=f"--- Page {i + 1} ---")
            row_idx += 1
            for line in lines:
                ws.cell(row=row_idx, column=1, value=line)
                row_idx += 1
    wb.save(out_path)


def convert_pdf_to_pptx(pdf_path: str, out_path: str) -> None:
    from pptx import Presentation

    with fitz.open(pdf_path) as doc:
        if doc.needs_pass:
            raise ValueError("Encrypted PDF not supported")
        if len(doc) == 0:
            raise ValueError("PDF has no pages")
        prs = Presentation()
        prs.slide_width = int(13.333 * 914400)
        prs.slide_height = int(7.5 * 914400)
        blank = prs.slide_layouts[6]
        slide_ratio = prs.slide_width / prs.slide_height
        for page in doc:
            pix = page.get_pixmap(dpi=150, alpha=False)
            img_path = out_path + f"_tmp_{page.number}.png"
            try:
                pix.save(img_path)
                slide = prs.slides.add_slide(blank)
                img_ratio = pix.width / max(1, pix.height)
                if img_ratio > slide_ratio:
                    pic_w = prs.slide_width
                    pic_h = int(pic_w / img_ratio)
                    left = 0
                    top = (prs.slide_height - pic_h) // 2
                else:
                    pic_h = prs.slide_height
                    pic_w = int(pic_h * img_ratio)
                    left = (prs.slide_width - pic_w) // 2
                    top = 0
                slide.shapes.add_picture(img_path, left, top, width=pic_w, height=pic_h)
            finally:
                if os.path.exists(img_path):
                    try:
                        os.remove(img_path)
                    except OSError:
                        pass
        prs.save(out_path)
