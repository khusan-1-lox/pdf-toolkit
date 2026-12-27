"""Document inspection, metadata editing, attachments, in-place text edit, redaction and annotations for PDF Workbench."""

import json
import logging
import math
import re
from contextlib import contextmanager
from urllib.parse import quote

import fitz
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

from ..config import MAX_FILE_SIZE

router = APIRouter()
MAX_PAGES = 100_000
MAX_ITEMS = 50_000
MAX_JSON = 50 * 1024 * 1024
MAX_INSPECT_FONT_PAGES = 100
MAX_INSPECT_FORM_PAGES = 200
MAX_INSPECT_ANNOT_PAGES = 200


def _bad(message: str):
    raise HTTPException(400, message)


async def _read(upload: UploadFile, limit: int = MAX_FILE_SIZE) -> bytes:
    chunks: list[bytes] = []
    total = 0
    chunk_size = 4 * 1024 * 1024
    while True:
        chunk = await upload.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > limit:
            raise HTTPException(413, "File too large")
        chunks.append(chunk)
    data = b"".join(chunks)
    if not data:
        _bad("Empty file")
    return data


async def _open_pdf(upload: UploadFile, password: str = "") -> tuple[fitz.Document, bytes, bool]:
    data = await _read(upload)
    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception:
        _bad("Invalid PDF")
    if not doc.is_pdf:
        doc.close()
        _bad("Invalid PDF")
    was_encrypted = bool(doc.is_encrypted)
    if doc.needs_pass:
        authenticated = bool(password and doc.authenticate(password) != 0)
        if not authenticated:
            doc.close()
            raise HTTPException(401, "Password required")
    if not 0 < len(doc) <= MAX_PAGES:
        doc.close()
        _bad(f"PDF must contain 1–{MAX_PAGES} pages")
    return doc, data, was_encrypted


@contextmanager
def _guard():
    try:
        yield
    except HTTPException:
        raise
    except Exception as exc:
        logging.getLogger(__name__).exception("Workbench operation failed: %s", exc)
        raise HTTPException(400, "Cannot process this PDF document") from exc


def _json(value: str, expected: type, name: str):
    if len(value) > MAX_JSON:
        raise HTTPException(413, f"{name} is too large")
    try:
        parsed = json.loads(value)
    except (ValueError, RecursionError):
        _bad(f"Invalid {name} JSON")
    if not isinstance(parsed, expected) or len(parsed) > MAX_ITEMS:
        _bad(f"{name} must be a {expected.__name__} with at most {MAX_ITEMS} items")
    return parsed


def _color(value: object, default: str = "#1f2333") -> tuple[float, float, float]:
    raw = str(value).strip() if value is not None else default
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", raw):
        raw = default
    return (int(raw[1:3], 16) / 255.0, int(raw[3:5], 16) / 255.0, int(raw[5:7], 16) / 255.0)


def _int_to_hex(color_int: int) -> str:
    try:
        c = int(color_int) & 0xFFFFFF
        return f"#{c:06x}"
    except Exception:
        return "#1f2333"


def _clamp01(v: float) -> float:
    if not math.isfinite(v):
        return 0.0
    return max(0.0, min(1.0, float(v)))


def _num(value: object, default: float, minimum: float, maximum: float) -> float:
    try:
        n = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return default
    if not math.isfinite(n):
        return default
    return max(minimum, min(maximum, n))


def _visual_norm_to_rect(page: fitz.Page, x: float, y: float, w: float, h: float) -> fitz.Rect:
    pw = max(1.0, float(page.rect.width))
    ph = max(1.0, float(page.rect.height))
    x0 = _clamp01(x) * pw
    y0 = _clamp01(y) * ph
    x1 = _clamp01(x + max(0.0, w)) * pw
    y1 = _clamp01(y + max(0.0, h)) * ph
    visual = fitz.Rect(min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1))
    if page.rotation % 360:
        return (visual * page.derotation_matrix).normalize()
    return visual


def _visual_norm_to_point(page: fitz.Page, x: float, y: float) -> fitz.Point:
    pw = max(1.0, float(page.rect.width))
    ph = max(1.0, float(page.rect.height))
    pt = fitz.Point(_clamp01(x) * pw, _clamp01(y) * ph)
    if page.rotation % 360:
        return pt * page.derotation_matrix
    return pt


def _rect_to_visual_norm(page: fitz.Page, rect: fitz.Rect) -> list[float]:
    visual = (rect * page.rotation_matrix).normalize() if page.rotation % 360 else rect.normalize()
    pw = max(1.0, float(page.rect.width))
    ph = max(1.0, float(page.rect.height))
    x = _clamp01(visual.x0 / pw)
    y = _clamp01(visual.y0 / ph)
    x2 = _clamp01(visual.x1 / pw)
    y2 = _clamp01(visual.y1 / ph)
    return [round(x, 5), round(y, 5), round(max(0.0, x2 - x), 5), round(max(0.0, y2 - y), 5)]


def _normalize_glyphs(text: str, font: fitz.Font) -> str:
    out = text
    for ch in ("\u02bb", "\u02bc", "\u2018", "\u2019"):
        if ch in out and font.has_glyph(ord(ch)) == 0:
            out = out.replace(ch, "'")
    return out


def _safe_insert_text(
    page: fitz.Page,
    rect_or_pt,
    text: str,
    fontsize: float,
    color: tuple[float, float, float],
    cjk_cache: dict,
    textbox: bool = False,
    align: int = 0,
):
    if not text:
        return
    needs_unicode = any(ord(c) > 255 for c in text)
    if needs_unicode:
        if cjk_cache.get("font") is None:
            cjk_cache["font"] = fitz.Font("cjk")
        font = cjk_cache["font"]
        page.insert_font(fontname="unicode", fontbuffer=font.buffer)
        font_name = "unicode"
        cjk_cache["used_unicode"] = True
    else:
        font = fitz.Font("helv")
        font_name = "helv"

    clean = _normalize_glyphs(text, font)
    # After apostrophe normalization, re-check if unicode font is still needed
    if textbox and isinstance(rect_or_pt, fitz.Rect):
        rc = page.insert_textbox(
            rect_or_pt,
            clean,
            fontsize=fontsize,
            fontname=font_name,
            color=color,
            align=align,
        )
        if rc < 0:
            # Fallback to single baseline insertion so text is never silently dropped
            baseline_y = rect_or_pt.y0 + max(fontsize * 0.85, rect_or_pt.height * 0.78)
            page.insert_text(
                fitz.Point(rect_or_pt.x0, baseline_y),
                clean.replace("\n", " "),
                fontsize=max(4.0, fontsize),
                fontname=font_name,
                color=color,
            )
    else:
        pt = rect_or_pt if isinstance(rect_or_pt, fitz.Point) else fitz.Point(rect_or_pt.x0, rect_or_pt.y1 - 2)
        page.insert_text(
            pt,
            clean,
            fontsize=max(4.0, fontsize),
            fontname=font_name,
            color=color,
        )


def _content_disposition(filename: str) -> str:
    clean = re.sub(r"[\r\n\x00/\\]+", "_", filename).strip() or "attachment"
    ascii_fallback = re.sub(r"[^A-Za-z0-9._-]+", "_", clean).strip("._") or "attachment"
    encoded = quote(clean, safe="._-")
    return f'attachment; filename="{ascii_fallback}"; filename*=UTF-8\'\'{encoded}'


def _permissions(doc: fitz.Document, is_encrypted: bool) -> dict[str, bool]:
    if not is_encrypted:
        return {
            "print": True,
            "modify": True,
            "copy": True,
            "annotate": True,
            "form": True,
            "accessibility": True,
            "assemble": True,
            "printHq": True,
        }
    perm = int(doc.permissions)
    flags = {
        "print": getattr(fitz, "PDF_PERM_PRINT", 4),
        "modify": getattr(fitz, "PDF_PERM_MODIFY", 8),
        "copy": getattr(fitz, "PDF_PERM_COPY", 16),
        "annotate": getattr(fitz, "PDF_PERM_ANNOTATE", 32),
        "form": getattr(fitz, "PDF_PERM_FORM", 256),
        "accessibility": getattr(fitz, "PDF_PERM_ACCESSIBILITY", 512),
        "assemble": getattr(fitz, "PDF_PERM_ASSEMBLE", 1024),
        "printHq": getattr(fitz, "PDF_PERM_PRINT_HQ", 2048),
    }
    return {key: bool(perm & flag) for key, flag in flags.items()}


def _span_style_at_rect(spans: list[dict], target_rect: fitz.Rect) -> tuple[float, tuple[float, float, float], str]:
    best = None
    best_area = 0.0
    for s in spans:
        sr = fitz.Rect(s["bbox"])
        inter = sr & target_rect
        area = inter.get_area() if not inter.is_empty else 0.0
        if area > best_area:
            best_area = area
            best = s
    if best is None:
        return 12.0, (0.0, 0.0, 0.0), ""
    size = float(best.get("size") or 12.0)
    hex_col = _int_to_hex(int(best.get("color") or 0))
    return size, _color(hex_col, "#000000"), str(best.get("text") or "")


@router.post("/api/workbench/inspect")
async def inspect_workbench(file: UploadFile = File(...), password: str = Form("")):
    doc, data, was_encrypted = await _open_pdf(file, password)
    with _guard(), doc:
        raw_meta = doc.metadata or {}
        is_encrypted = bool(was_encrypted or raw_meta.get("encryption"))
        metadata = {
            key: str(raw_meta.get(key) or "")
            for key in (
                "title",
                "author",
                "subject",
                "keywords",
                "creator",
                "producer",
                "creationDate",
                "modDate",
            )
        }
        first_rect = doc[0].rect
        page_size = {
            "widthPt": round(float(first_rect.width), 1),
            "heightPt": round(float(first_rect.height), 1),
        }

        fonts: list[dict[str, object]] = []
        seen_fonts: set[tuple[str, str, bool]] = set()
        for page_idx in range(min(len(doc), MAX_INSPECT_FONT_PAGES)):
            for font in doc.get_page_fonts(page_idx):
                ext = font[1] if len(font) > 1 else ""
                ftype = str(font[2] or "") if len(font) > 2 else ""
                basefont = str(font[3] or "") if len(font) > 3 else ""
                fname = str(font[4] or "") if len(font) > 4 else ""
                encoding = str(font[5] or "") if len(font) > 5 else ""
                display_name = basefont or fname or "Unknown"
                embedded = bool(ext and str(ext) != "n/a")
                key = (display_name, ftype, embedded)
                if key not in seen_fonts:
                    seen_fonts.add(key)
                    fonts.append(
                        {
                            "name": display_name,
                            "type": ftype,
                            "encoding": encoding,
                            "embedded": embedded,
                        }
                    )

        attachments: list[dict[str, object]] = []
        for emb_name in doc.embfile_names():
            info = doc.embfile_info(emb_name) or {}
            attachments.append(
                {
                    "name": emb_name,
                    "filename": str(info.get("filename") or emb_name),
                    "size": int(info.get("size") or info.get("length") or 0),
                    "desc": str(info.get("description") or info.get("desc") or ""),
                }
            )

        layers: list[dict[str, object]] = []
        ocgs = doc.get_ocgs() or {}
        for xref, info in ocgs.items():
            layers.append(
                {
                    "xref": int(xref),
                    "name": str(info.get("name") or f"Layer {xref}"),
                    "on": bool(info.get("on", True)),
                }
            )

        form_field_count = 0
        for page_idx in range(min(len(doc), MAX_INSPECT_FORM_PAGES)):
            widgets = list(doc[page_idx].widgets() or [])
            form_field_count += len(widgets)

        annotations: list[dict[str, object]] = []
        for page_idx in range(min(len(doc), MAX_INSPECT_ANNOT_PAGES)):
            pg = doc[page_idx]
            for annot in pg.annots() or []:
                info = annot.info or {}
                atype = annot.type[1] if annot.type and len(annot.type) > 1 else "Annotation"
                annotations.append(
                    {
                        "id": f"annot-{page_idx + 1}-{annot.xref}",
                        "page": page_idx + 1,
                        "type": str(atype),
                        "author": str(info.get("title") or ""),
                        "content": str(info.get("content") or ""),
                        "rect": _rect_to_visual_norm(pg, annot.rect),
                    }
                )

        return {
            "pageCount": len(doc),
            "pdfVersion": str(raw_meta.get("format") or "PDF"),
            "fileSize": len(data),
            "isEncrypted": is_encrypted,
            "encryption": str(raw_meta.get("encryption")) if raw_meta.get("encryption") else None,
            "permissions": _permissions(doc, is_encrypted),
            "metadata": metadata,
            "pageSize": page_size,
            "fonts": fonts,
            "attachments": attachments,
            "layers": layers,
            "formFieldCount": form_field_count,
            "annotations": annotations,
        }


@router.post("/api/workbench/page-text")
async def workbench_page_text(
    file: UploadFile = File(...),
    page: int = Form(...),
    rotation: int = Form(0),
    password: str = Form(""),
):
    if page < 1:
        _bad("page must be >= 1")
    if rotation % 90 != 0:
        _bad("rotation must be a multiple of 90")
    doc, _, _ = await _open_pdf(file, password)
    with _guard(), doc:
        if page > len(doc):
            _bad(f"page must be between 1 and {len(doc)}")
        pg = doc[page - 1]
        if rotation:
            pg.set_rotation((pg.rotation + rotation) % 360)
        lines_out: list[dict[str, object]] = []
        raw = pg.get_text("dict", sort=True)
        idx = 0
        for block in raw.get("blocks", []):
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                spans = [s for s in line.get("spans", []) if s.get("text")]
                if not spans:
                    continue
                text = "".join(s.get("text", "") for s in spans).strip()
                if not text:
                    continue
                dominant = next((s for s in spans if s.get("text", "").strip()), spans[0])
                norm = _rect_to_visual_norm(pg, fitz.Rect(line["bbox"]))
                if norm[2] <= 0 or norm[3] <= 0:
                    continue
                idx += 1
                lines_out.append(
                    {
                        "id": f"p{page}-l{idx}",
                        "text": text,
                        "x": norm[0],
                        "y": norm[1],
                        "width": norm[2],
                        "height": norm[3],
                        "fontSize": round(float(dominant.get("size") or 12.0), 1),
                        "color": _int_to_hex(int(dominant.get("color") or 0)),
                    }
                )
        return {
            "page": page,
            "width": round(float(pg.rect.width), 1),
            "height": round(float(pg.rect.height), 1),
            "lines": lines_out,
        }


@router.post("/api/workbench/apply")
async def workbench_apply(
    file: UploadFile = File(...),
    operations: str = Form("[]"),
    page_order: str = Form(""),
    password: str = Form(""),
):
    ops = _json(operations, list, "operations")
    order = _json(page_order, list, "page_order") if page_order.strip() else []
    src, _, _ = await _open_pdf(file, password)
    with _guard(), src:
        if order:
            doc = fitz.open()
            for entry in order:
                if not isinstance(entry, dict):
                    doc.close()
                    _bad("Each page_order entry must be an object")
                pnum = entry.get("page")
                rot = entry.get("rotation", 0)
                if type(pnum) is not int or not 1 <= pnum <= len(src):
                    doc.close()
                    _bad("Invalid page number in page_order")
                if type(rot) is not int or rot % 90 != 0:
                    doc.close()
                    _bad("rotation must be a multiple of 90")
                doc.insert_pdf(src, from_page=pnum - 1, to_page=pnum - 1)
                doc[-1].set_rotation((src[pnum - 1].rotation + rot) % 360)
            if src.metadata:
                doc.set_metadata(src.metadata)
        else:
            doc = src

        try:
            replace_count = 0
            redact_count = 0
            cjk_cache: dict = {"font": None, "used_unicode": False}

            for raw_op in ops:
                if not isinstance(raw_op, dict):
                    _bad("Each operation must be an object")
                kind = raw_op.get("type")

                if kind == "replace_text":
                    find_str = str(raw_op.get("find") or "")
                    replace_str = str(raw_op.get("replace") or "")
                    if not find_str:
                        _bad("replace_text requires non-empty find text")
                    case_sensitive = bool(raw_op.get("caseSensitive", False))
                    target_page_num = raw_op.get("page")
                    if isinstance(target_page_num, int) and 1 <= target_page_num <= len(doc):
                        target_pages = [doc[target_page_num - 1]]
                    else:
                        target_pages = list(doc)
                    for pg in target_pages:
                        hits = pg.search_for(find_str)
                        if not hits:
                            continue
                        raw_dict = pg.get_text("dict")
                        spans = [
                            s
                            for b in raw_dict.get("blocks", [])
                            if b.get("type") == 0
                            for ln in b.get("lines", [])
                            for s in ln.get("spans", [])
                        ]
                        matched: list[tuple[fitz.Rect, float, tuple[float, float, float]]] = []
                        for r in hits:
                            fsize, fcol, _ = _span_style_at_rect(spans, r)
                            if case_sensitive:
                                clip_text = pg.get_text("text", clip=r + (-0.5, -0.5, 0.5, 0.5)).strip()
                                if find_str not in clip_text and clip_text != find_str:
                                    continue
                            matched.append((r, fsize, fcol))
                        if not matched:
                            continue
                        for r, _, _ in matched:
                            pad = fitz.Rect(r.x0 - 0.5, r.y0 - 0.5, r.x1 + 0.5, r.y1 + 0.5)
                            pg.add_redact_annot(pad, fill=(1, 1, 1))
                        pg.apply_redactions(images=0, graphics=0)
                        for r, fsize, fcol in matched:
                            if replace_str:
                                _safe_insert_text(
                                    pg,
                                    fitz.Point(r.x0, r.y1 - max(1.5, fsize * 0.16)),
                                    replace_str,
                                    fsize,
                                    fcol,
                                    cjk_cache,
                                    textbox=False,
                                )
                            replace_count += 1
                    continue

                if kind == "redact_text":
                    phrase = str(raw_op.get("text") or "").strip()
                    if not phrase:
                        _bad("redact_text requires non-empty text")
                    fill_rgb = _color(raw_op.get("fill"), "#000000")
                    target_page_num = raw_op.get("page")
                    if isinstance(target_page_num, int) and 1 <= target_page_num <= len(doc):
                        target_pages = [doc[target_page_num - 1]]
                    else:
                        target_pages = list(doc)
                    for pg in target_pages:
                        hits = pg.search_for(phrase)
                        if not hits:
                            continue
                        for r in hits:
                            pg.add_redact_annot(r, fill=fill_rgb)
                            redact_count += 1
                        pg.apply_redactions()
                    continue

                page_num = raw_op.get("page")
                if type(page_num) is not int or not 1 <= page_num <= len(doc):
                    _bad(f"Invalid page number for {kind}")
                pg = doc[page_num - 1]

                if kind == "edit_text":
                    rect = _visual_norm_to_rect(
                        pg,
                        _num(raw_op.get("x"), 0, 0, 1),
                        _num(raw_op.get("y"), 0, 0, 1),
                        _num(raw_op.get("width"), 0.1, 0.001, 1),
                        _num(raw_op.get("height"), 0.03, 0.001, 1),
                    )
                    padded = fitz.Rect(rect.x0 - 0.6, rect.y0 - 0.6, rect.x1 + 0.6, rect.y1 + 0.6)
                    bg = _color(raw_op.get("bgColor"), "#ffffff")
                    pg.add_redact_annot(padded, fill=bg)
                    pg.apply_redactions(images=0, graphics=0)
                    new_text = str(raw_op.get("text") or "")
                    if new_text.strip():
                        fsize = _num(raw_op.get("fontSize"), 12, 4, 200)
                        fcol = _color(raw_op.get("color"), "#1f2333")
                        # Expand right edge to page margin so slightly longer replacement text fits cleanly
                        insert_rect = fitz.Rect(
                            rect.x0,
                            rect.y0,
                            max(rect.x1, float(pg.cropbox.x1) - 12 if not pg.rotation % 360 else rect.x1 + 40),
                            max(rect.y1, rect.y0 + fsize * 1.45),
                        )
                        _safe_insert_text(pg, insert_rect, new_text, fsize, fcol, cjk_cache, textbox=True)

                elif kind == "add_text":
                    text = str(raw_op.get("text") or "")
                    if not text.strip():
                        continue
                    pt = _visual_norm_to_point(pg, _num(raw_op.get("x"), 0.1, 0, 1), _num(raw_op.get("y"), 0.1, 0, 1))
                    fsize = _num(raw_op.get("fontSize"), 16, 4, 200)
                    fcol = _color(raw_op.get("color"), "#1f2333")
                    _safe_insert_text(pg, pt, text, fsize, fcol, cjk_cache, textbox=False)

                elif kind == "redact_rect":
                    rect = _visual_norm_to_rect(
                        pg,
                        _num(raw_op.get("x"), 0, 0, 1),
                        _num(raw_op.get("y"), 0, 0, 1),
                        _num(raw_op.get("width"), 0.1, 0.001, 1),
                        _num(raw_op.get("height"), 0.03, 0.001, 1),
                    )
                    pg.add_redact_annot(rect, fill=_color(raw_op.get("fill"), "#000000"))
                    pg.apply_redactions()
                    redact_count += 1

                elif kind == "highlight":
                    rect = _visual_norm_to_rect(
                        pg,
                        _num(raw_op.get("x"), 0, 0, 1),
                        _num(raw_op.get("y"), 0, 0, 1),
                        _num(raw_op.get("width"), 0.1, 0.001, 1),
                        _num(raw_op.get("height"), 0.02, 0.001, 1),
                    )
                    opacity = _num(raw_op.get("opacity"), 0.35, 0.05, 1.0)
                    pg.draw_rect(rect, color=None, fill=_color(raw_op.get("color"), "#facc15"), fill_opacity=opacity, width=0)

                elif kind == "underline":
                    rect = _visual_norm_to_rect(
                        pg,
                        _num(raw_op.get("x"), 0, 0, 1),
                        _num(raw_op.get("y"), 0, 0, 1),
                        _num(raw_op.get("width"), 0.1, 0.001, 1),
                        _num(raw_op.get("height"), 0.01, 0.0, 1),
                    )
                    lw = _num(raw_op.get("lineWidth"), 2.0, 0.5, 20.0)
                    pg.draw_line(
                        fitz.Point(rect.x0, rect.y1),
                        fitz.Point(rect.x1, rect.y1),
                        color=_color(raw_op.get("color"), "#dc2626"),
                        width=lw,
                    )

                elif kind == "note":
                    note_text = str(raw_op.get("text") or "").strip()
                    if not note_text:
                        continue
                    pt = _visual_norm_to_point(pg, _num(raw_op.get("x"), 0.1, 0, 1), _num(raw_op.get("y"), 0.1, 0, 1))
                    annot = pg.add_text_annot(pt, note_text[:4000])
                    annot.set_info(title=str(raw_op.get("author") or "PDF Toolkit")[:120])
                    annot.update()

                elif kind == "stamp":
                    label = str(raw_op.get("text") or "APPROVED").strip().upper()[:60]
                    rect = _visual_norm_to_rect(
                        pg,
                        _num(raw_op.get("x"), 0.2, 0, 1),
                        _num(raw_op.get("y"), 0.2, 0, 1),
                        _num(raw_op.get("width"), 0.24, 0.04, 1),
                        _num(raw_op.get("height"), 0.065, 0.02, 1),
                    )
                    col = _color(raw_op.get("color"), "#dc2626")
                    pg.draw_rect(rect, color=col, fill=col, fill_opacity=0.08, width=2.0)
                    inner = fitz.Rect(rect.x0 + 3, rect.y0 + 3, rect.x1 - 3, rect.y1 - 3)
                    if inner.width > 4 and inner.height > 4:
                        pg.draw_rect(inner, color=col, fill=None, width=0.8)
                    fsize = max(8.0, min(22.0, inner.height * 0.48))
                    text_box = fitz.Rect(inner.x0 + 2, inner.y0 + max(0.0, (inner.height - fsize * 1.25) / 2), inner.x1 - 2, inner.y1)
                    _safe_insert_text(pg, text_box, label, fsize, col, cjk_cache, textbox=True, align=1)

                elif kind == "arrow":
                    p1 = _visual_norm_to_point(pg, _num(raw_op.get("x"), 0.1, 0, 1), _num(raw_op.get("y"), 0.1, 0, 1))
                    p2 = _visual_norm_to_point(pg, _num(raw_op.get("x2"), 0.3, 0, 1), _num(raw_op.get("y2"), 0.3, 0, 1))
                    col = _color(raw_op.get("color"), "#dc2626")
                    lw = _num(raw_op.get("lineWidth"), 2.5, 0.5, 30.0)
                    pg.draw_line(p1, p2, color=col, width=lw)
                    dx = p2.x - p1.x
                    dy = p2.y - p1.y
                    angle = math.atan2(dy, dx)
                    head_len = max(8.0, lw * 4.0)
                    spread = math.radians(28)
                    left = fitz.Point(p2.x - head_len * math.cos(angle - spread), p2.y - head_len * math.sin(angle - spread))
                    right = fitz.Point(p2.x - head_len * math.cos(angle + spread), p2.y - head_len * math.sin(angle + spread))
                    pg.draw_line(p2, left, color=col, width=lw)
                    pg.draw_line(p2, right, color=col, width=lw)

                elif kind == "freehand":
                    pts_raw = raw_op.get("points")
                    if not isinstance(pts_raw, list) or len(pts_raw) < 2:
                        continue
                    pts = [
                        _visual_norm_to_point(pg, _num(p[0], 0, 0, 1), _num(p[1], 0, 0, 1))
                        for p in pts_raw[:10000]
                        if isinstance(p, (list, tuple)) and len(p) >= 2
                    ]
                    if len(pts) >= 2:
                        pg.draw_polyline(
                            pts,
                            color=_color(raw_op.get("color"), "#2563eb"),
                            width=_num(raw_op.get("lineWidth"), 2.5, 0.5, 30.0),
                        )
                else:
                    _bad(f"Unknown workbench operation: {kind}")

            if cjk_cache["used_unicode"]:
                try:
                    doc.subset_fonts()
                except Exception:
                    pass

            output = doc.tobytes(garbage=3, deflate=True)
            if len(output) > MAX_FILE_SIZE * 4:
                raise HTTPException(413, "Result is too large")
            return Response(
                output,
                media_type="application/pdf",
                headers={
                    "Content-Disposition": 'attachment; filename="edited.pdf"',
                    "X-Replace-Count": str(replace_count),
                    "X-Redact-Count": str(redact_count),
                },
            )
        finally:
            if doc is not src:
                doc.close()


@router.post("/api/workbench/metadata")
async def update_workbench_metadata(
    file: UploadFile = File(...),
    title: str = Form(""),
    author: str = Form(""),
    subject: str = Form(""),
    keywords: str = Form(""),
    password: str = Form(""),
):
    doc, _, _ = await _open_pdf(file, password)
    with _guard(), doc:
        current = dict(doc.metadata or {})
        current.update(
            {
                "title": title[:1000],
                "author": author[:1000],
                "subject": subject[:2000],
                "keywords": keywords[:2000],
            }
        )
        doc.set_metadata(current)
        output = doc.tobytes(garbage=3, deflate=True)
        if len(output) > MAX_FILE_SIZE * 4:
            raise HTTPException(413, "Result is too large")
        return Response(
            output,
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="updated.pdf"'},
        )


@router.post("/api/workbench/attachment")
async def download_workbench_attachment(
    file: UploadFile = File(...),
    name: str = Form(...),
    password: str = Form(""),
):
    doc, _, _ = await _open_pdf(file, password)
    with _guard(), doc:
        if name not in doc.embfile_names():
            raise HTTPException(404, "Attachment not found")
        info = doc.embfile_info(name) or {}
        filename = str(info.get("filename") or name)
        content = doc.embfile_get(name)
        return Response(
            content,
            media_type="application/octet-stream",
            headers={"Content-Disposition": _content_disposition(filename)},
        )
