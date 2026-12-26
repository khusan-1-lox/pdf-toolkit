import io
import json
import py_compile
import fitz
from PIL import Image


def _make_pdf(width=300, height=400, rotation=0, text="Hello world"):
    with fitz.open() as doc:
        page = doc.new_page(width=width, height=height)
        page.insert_text((40, 80), text, fontsize=16)
        if rotation:
            page.set_rotation(rotation)
        return doc.tobytes()


def _make_png(color=(255, 0, 0)):
    buf = io.BytesIO()
    Image.new("RGB", (60, 30), color).save(buf, format="PNG")
    return buf.getvalue()


def test_capabilities_endpoint(client):
    r = client.get("/api/capabilities")
    assert r.status_code == 200, r.text
    data = r.json()
    for key in ("libreoffice", "tesseract", "ghostscript", "weasyprint", "pikepdf", "python_docx", "openpyxl", "python_pptx"):
        assert key in data
        assert isinstance(data[key], bool)


def test_protect_and_unlock_roundtrip(client):
    pdf = _make_pdf(text="Secret content")
    r_prot = client.post(
        "/api/protect",
        files={"file": ("doc.pdf", pdf, "application/pdf")},
        data={"user_password": "secret123", "allow_print": "false", "allow_copy": "false"},
    )
    assert r_prot.status_code == 200, r_prot.text
    with fitz.open(stream=r_prot.content, filetype="pdf") as enc:
        assert enc.needs_pass

    r_unlock = client.post(
        "/api/unlock",
        files={"file": ("enc.pdf", r_prot.content, "application/pdf")},
        data={"password": "secret123"},
    )
    assert r_unlock.status_code == 200, r_unlock.text
    with fitz.open(stream=r_unlock.content, filetype="pdf") as dec:
        assert not dec.needs_pass
        assert "Secret content" in dec[0].get_text()


def test_sign_no_border_rectangle(client):
    pdf = _make_pdf()
    sig = _make_png((0, 0, 255))
    r = client.post(
        "/api/sign",
        files={"file": ("doc.pdf", pdf, "application/pdf"), "image": ("sig.png", sig, "image/png")},
        data={"position": "bottom-right", "opacity": "1"},
    )
    assert r.status_code == 200, r.text
    with fitz.open(stream=r.content, filetype="pdf") as doc:
        assert len(doc[0].get_images()) == 1
        assert len(doc[0].get_drawings()) == 0


def test_pdf_to_jpg_respects_dpi(client):
    import zipfile
    pdf = _make_pdf(width=200, height=200)
    r72 = client.post("/api/pdf-to-jpg", files={"file": ("a.pdf", pdf, "application/pdf")}, data={"dpi": "72"})
    r300 = client.post("/api/pdf-to-jpg", files={"file": ("a.pdf", pdf, "application/pdf")}, data={"dpi": "300"})
    assert r72.status_code == 200 and r300.status_code == 200
    with zipfile.ZipFile(io.BytesIO(r72.content)) as z1, zipfile.ZipFile(io.BytesIO(r300.content)) as z2:
        im72 = Image.open(io.BytesIO(z1.read("page_1.jpg")))
        im300 = Image.open(io.BytesIO(z2.read("page_1.jpg")))
        assert im300.width > im72.width * 3
        assert abs(im72.width - 200) <= 2


def test_redact_preserves_commas_in_json_array(client):
    pdf = _make_pdf(text="Client: Doe, John — Balance ok")
    r = client.post(
        "/api/redact",
        files={"file": ("a.pdf", pdf, "application/pdf")},
        data={"texts": json.dumps(["Doe, John"])},
    )
    assert r.status_code == 200, r.text
    with fitz.open(stream=r.content, filetype="pdf") as doc:
        txt = doc[0].get_text()
        assert "Doe, John" not in txt
        assert "Balance ok" in txt


def test_crop_rotated_page_and_rect_mm(client):
    pdf = _make_pdf(width=300, height=400, rotation=90)
    r = client.post(
        "/api/crop",
        files={"file": ("rot.pdf", pdf, "application/pdf")},
        data={"mode": "margins", "top": "10", "bottom": "10", "left": "10", "right": "10", "unit": "pt", "pages": "all"},
    )
    assert r.status_code == 200, r.text
    with fitz.open(stream=r.content, filetype="pdf") as doc:
        assert abs(doc[0].rect.width - 380) < 1.0
        assert abs(doc[0].rect.height - 280) < 1.0

    # rect + mm
    pdf2 = _make_pdf(width=595, height=842)
    r2 = client.post(
        "/api/crop",
        files={"file": ("mm.pdf", pdf2, "application/pdf")},
        data={"mode": "rect", "x": "10", "y": "10", "w": "50", "h": "50", "unit": "mm", "pages": "all"},
    )
    assert r2.status_code == 200, r2.text
    with fitz.open(stream=r2.content, filetype="pdf") as doc2:
        expected = 50 * 2.83464567
        assert abs(doc2[0].cropbox.width - expected) < 1.0
        assert abs(doc2[0].cropbox.height - expected) < 1.0


def test_edit_pdf_on_rotated_page(client):
    pdf = _make_pdf(width=300, height=400, rotation=90)
    ops = [
        {"type": "text", "page": 1, "x": 0.2, "y": 0.2, "unit": "normalized", "text": "ROT_OK", "fontSize": 14},
        {"type": "rectangle", "page": 1, "x": 0.5, "y": 0.5, "width": 0.2, "height": 0.2, "unit": "normalized"},
    ]
    r = client.post(
        "/api/edit-pdf",
        files={"file": ("rot.pdf", pdf, "application/pdf")},
        data={"operations": json.dumps(ops)},
    )
    assert r.status_code == 200, r.text
    with fitz.open(stream=r.content, filetype="pdf") as doc:
        assert "ROT_OK" in doc[0].get_text()
        assert len(doc[0].get_drawings()) == 1


def test_page_numbers_start_number_total(client):
    with fitz.open() as doc:
        for _ in range(3):
            doc.new_page(width=300, height=400)
        pdf = doc.tobytes()
    r = client.post(
        "/api/page-numbers",
        files={"file": ("p.pdf", pdf, "application/pdf")},
        data={"format": "1 / N", "startNumber": "5", "fontSize": "12.0"},
    )
    assert r.status_code == 200, r.text
    with fitz.open(stream=r.content, filetype="pdf") as doc:
        assert "5 / 7" in doc[0].get_text()
        assert "7 / 7" in doc[2].get_text()


def test_preview_max_dim(client):
    pdf = _make_pdf(width=600, height=800)
    r = client.post(
        "/api/preview",
        files={"file": ("p.pdf", pdf, "application/pdf")},
        data={"offset": "0", "limit": "1", "max_dim": "1200"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["pages"][0]["thumb"].startswith("data:image/jpeg;base64,")


def test_edit_pdf_highlight_line_and_opacity(client):
    pdf = _make_pdf(width=300, height=400)
    ops = [
        {"type": "highlight", "page": 1, "x": 0.1, "y": 0.2, "width": 0.4, "height": 0.05, "unit": "normalized", "color": "#facc15", "opacity": 0.35},
        {"type": "line", "page": 1, "x": 0.1, "y": 0.5, "x2": 0.8, "y2": 0.5, "unit": "normalized", "color": "#ef4444", "lineWidth": 3},
        {"type": "rectangle", "page": 1, "x": 0.1, "y": 0.6, "width": 0.3, "height": 0.15, "unit": "normalized", "color": "#2563eb", "fill": "#93c5fd", "opacity": 0.5},
    ]
    r = client.post(
        "/api/edit-pdf",
        files={"file": ("doc.pdf", pdf, "application/pdf")},
        data={"operations": json.dumps(ops)},
    )
    assert r.status_code == 200, r.text
    with fitz.open(stream=r.content, filetype="pdf") as doc:
        assert len(doc[0].get_drawings()) == 3


def test_mcp_server_syntax():
    py_compile.compile(r"d:\123213\pdf-toolkit\mcp\server.py", doraise=True)
