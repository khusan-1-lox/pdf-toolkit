import json
import fitz


def _make_pdf(
    width=400,
    height=600,
    text="Hello Workbench",
    metadata=None,
    attachment=None,
    password=None,
    permissions=None,
    pages=1,
):
    with fitz.open() as doc:
        for i in range(pages):
            page = doc.new_page(width=width, height=height)
            label = text if pages == 1 else f"{text} P{i + 1}"
            page.insert_text((40, 80), label, fontsize=14)
        if metadata:
            doc.set_metadata(metadata)
        if attachment:
            name, content, filename, desc = attachment
            doc.embfile_add(name, content, filename=filename, desc=desc)
        if password:
            save_kwargs = {
                "encryption": fitz.PDF_ENCRYPT_AES_256,
                "user_pw": password,
                "owner_pw": password + "_owner",
            }
            if permissions is not None:
                save_kwargs["permissions"] = permissions
            return doc.tobytes(**save_kwargs)
        return doc.tobytes()


def test_inspect_basic_pdf(client):
    pdf = _make_pdf(
        width=595,
        height=842,
        text="Workbench inspection test",
        metadata={
            "title": "Sample Book",
            "author": "Alice",
            "subject": "Testing",
            "keywords": "pdf, workbench",
        },
    )
    r = client.post(
        "/api/workbench/inspect",
        files={"file": ("sample.pdf", pdf, "application/pdf")},
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["pageCount"] == 1
    assert "PDF" in data["pdfVersion"]
    assert data["fileSize"] == len(pdf)
    assert data["isEncrypted"] is False
    assert data["pageSize"]["widthPt"] == 595.0
    assert data["pageSize"]["heightPt"] == 842.0
    assert data["metadata"]["title"] == "Sample Book"
    assert data["metadata"]["author"] == "Alice"
    assert data["metadata"]["subject"] == "Testing"
    assert data["metadata"]["keywords"] == "pdf, workbench"
    assert all(data["permissions"].values())
    assert len(data["fonts"]) >= 1
    assert data["formFieldCount"] == 0
    assert data["attachments"] == []
    assert data["layers"] == []
    assert data["annotations"] == []


def test_inspect_encrypted_pdf_requires_password_and_unlocks(client):
    pdf = _make_pdf(
        text="Protected document",
        password="secret",
        permissions=fitz.PDF_PERM_PRINT,
    )
    r_denied = client.post(
        "/api/workbench/inspect",
        files={"file": ("enc.pdf", pdf, "application/pdf")},
    )
    assert r_denied.status_code == 401

    r_ok = client.post(
        "/api/workbench/inspect",
        files={"file": ("enc.pdf", pdf, "application/pdf")},
        data={"password": "secret"},
    )
    assert r_ok.status_code == 200, r_ok.text
    data = r_ok.json()
    assert data["isEncrypted"] is True
    assert data["pageCount"] == 1
    assert data["permissions"]["print"] is True
    assert data["permissions"]["copy"] is False


def test_update_metadata_roundtrip(client):
    pdf = _make_pdf(metadata={"title": "Old Title", "author": "Old Author"})
    r_upd = client.post(
        "/api/workbench/metadata",
        files={"file": ("doc.pdf", pdf, "application/pdf")},
        data={
            "title": "New Title",
            "author": "New Author",
            "subject": "Updated Subject",
            "keywords": "one, two",
        },
    )
    assert r_upd.status_code == 200, r_upd.text
    assert r_upd.headers["content-type"].startswith("application/pdf")

    r_insp = client.post(
        "/api/workbench/inspect",
        files={"file": ("updated.pdf", r_upd.content, "application/pdf")},
    )
    assert r_insp.status_code == 200, r_insp.text
    meta = r_insp.json()["metadata"]
    assert meta["title"] == "New Title"
    assert meta["author"] == "New Author"
    assert meta["subject"] == "Updated Subject"
    assert meta["keywords"] == "one, two"


def test_inspect_and_download_attachment(client):
    payload = b"hello embedded attachment bytes 12345"
    pdf = _make_pdf(attachment=("notes_id", payload, "notes.txt", "Attached notes"))

    r_insp = client.post(
        "/api/workbench/inspect",
        files={"file": ("with_att.pdf", pdf, "application/pdf")},
    )
    assert r_insp.status_code == 200, r_insp.text
    atts = r_insp.json()["attachments"]
    assert len(atts) == 1
    assert atts[0]["name"] == "notes_id"
    assert atts[0]["filename"] == "notes.txt"
    assert atts[0]["size"] == len(payload)
    assert atts[0]["desc"] == "Attached notes"

    r_dl = client.post(
        "/api/workbench/attachment",
        files={"file": ("with_att.pdf", pdf, "application/pdf")},
        data={"name": "notes_id"},
    )
    assert r_dl.status_code == 200, r_dl.text
    assert r_dl.content == payload
    assert "notes.txt" in r_dl.headers.get("content-disposition", "")

    r_missing = client.post(
        "/api/workbench/attachment",
        files={"file": ("with_att.pdf", pdf, "application/pdf")},
        data={"name": "does_not_exist"},
    )
    assert r_missing.status_code == 404


def test_page_text_returns_normalized_lines(client):
    pdf = _make_pdf(width=500, height=700, text="Line Alpha Content")
    r = client.post(
        "/api/workbench/page-text",
        files={"file": ("txt.pdf", pdf, "application/pdf")},
        data={"page": "1", "rotation": "0"},
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["page"] == 1
    assert data["width"] == 500.0
    assert data["height"] == 700.0
    assert len(data["lines"]) >= 1
    line = data["lines"][0]
    assert "Line Alpha Content" in line["text"]
    assert 0 <= line["x"] <= 1 and 0 <= line["y"] <= 1
    assert 0 < line["width"] <= 1 and 0 < line["height"] <= 1
    assert line["fontSize"] >= 10


def test_apply_edit_text_and_find_replace_with_cyrillic(client):
    pdf = _make_pdf(width=595, height=842, text="OldHeader tokenABC keepThis")
    # Fetch line coords
    r_pt = client.post(
        "/api/workbench/page-text",
        files={"file": ("doc.pdf", pdf, "application/pdf")},
        data={"page": "1"},
    )
    line = r_pt.json()["lines"][0]

    # First replace tokenABC -> UPDATED
    r_rep = client.post(
        "/api/workbench/apply",
        files={"file": ("doc.pdf", pdf, "application/pdf")},
        data={
            "operations": json.dumps([
                {"type": "replace_text", "find": "tokenABC", "replace": "UPDATED", "caseSensitive": True},
            ])
        },
    )
    assert r_rep.status_code == 200, r_rep.text
    assert int(r_rep.headers.get("X-Replace-Count", "0")) == 1
    with fitz.open(stream=r_rep.content, filetype="pdf") as d:
        txt = d[0].get_text()
        assert "tokenABC" not in txt
        assert "UPDATED" in txt

    # Then in-place edit text with Cyrillic
    r_edit = client.post(
        "/api/workbench/apply",
        files={"file": ("doc.pdf", pdf, "application/pdf")},
        data={
            "operations": json.dumps([
                {
                    "type": "edit_text",
                    "page": 1,
                    "x": line["x"],
                    "y": line["y"],
                    "width": line["width"],
                    "height": line["height"],
                    "text": "Новый текст oʻzbek",
                    "fontSize": line["fontSize"],
                    "color": "#112233",
                }
            ])
        },
    )
    assert r_edit.status_code == 200, r_edit.text
    with fitz.open(stream=r_edit.content, filetype="pdf") as d:
        txt = d[0].get_text()
        assert "OldHeader" not in txt
        assert "Новый текст" in txt


def test_apply_redact_rect_and_redact_text_physically_removes_text(client):
    pdf = _make_pdf(width=595, height=842, text="Public SECRET-42 Visible")
    r_pt = client.post(
        "/api/workbench/page-text",
        files={"file": ("sec.pdf", pdf, "application/pdf")},
        data={"page": "1"},
    )
    line = r_pt.json()["lines"][0]

    # Redact phrase
    r_phrase = client.post(
        "/api/workbench/apply",
        files={"file": ("sec.pdf", pdf, "application/pdf")},
        data={"operations": json.dumps([{"type": "redact_text", "text": "SECRET-42"}])},
    )
    assert r_phrase.status_code == 200, r_phrase.text
    assert int(r_phrase.headers.get("X-Redact-Count", "0")) == 1
    with fitz.open(stream=r_phrase.content, filetype="pdf") as d:
        txt = d[0].get_text()
        assert "SECRET-42" not in txt
        assert "Public" in txt

    # Redact rectangle covering entire line
    r_rect = client.post(
        "/api/workbench/apply",
        files={"file": ("sec.pdf", pdf, "application/pdf")},
        data={
            "operations": json.dumps([
                {
                    "type": "redact_rect",
                    "page": 1,
                    "x": line["x"],
                    "y": line["y"],
                    "width": line["width"],
                    "height": line["height"],
                    "fill": "#000000",
                }
            ])
        },
    )
    assert r_rect.status_code == 200, r_rect.text
    with fitz.open(stream=r_rect.content, filetype="pdf") as d:
        assert "SECRET-42" not in d[0].get_text()
        assert "Public" not in d[0].get_text()


def test_apply_annotations_stamp_arrow_note_and_inspect_annots(client):
    pdf = _make_pdf(width=595, height=842, text="Review target")
    ops = [
        {"type": "note", "page": 1, "x": 0.5, "y": 0.2, "text": "Check clause 3", "author": "Reviewer"},
        {"type": "stamp", "page": 1, "x": 0.3, "y": 0.4, "width": 0.25, "height": 0.07, "text": "APPROVED", "color": "#059669"},
        {"type": "highlight", "page": 1, "x": 0.05, "y": 0.08, "width": 0.3, "height": 0.03, "color": "#facc15", "opacity": 0.35},
        {"type": "underline", "page": 1, "x": 0.05, "y": 0.12, "width": 0.25, "height": 0.01, "color": "#dc2626", "lineWidth": 2},
        {"type": "arrow", "page": 1, "x": 0.1, "y": 0.5, "x2": 0.4, "y2": 0.6, "color": "#2563eb", "lineWidth": 2.5},
        {"type": "freehand", "page": 1, "points": [[0.1, 0.7], [0.2, 0.72], [0.3, 0.69]], "color": "#1f2333", "lineWidth": 2},
        {"type": "add_text", "page": 1, "x": 0.1, "y": 0.8, "text": "Added Footer", "fontSize": 12, "color": "#1f2333"},
    ]
    r_apply = client.post(
        "/api/workbench/apply",
        files={"file": ("ann.pdf", pdf, "application/pdf")},
        data={"operations": json.dumps(ops)},
    )
    assert r_apply.status_code == 200, r_apply.text

    r_insp = client.post(
        "/api/workbench/inspect",
        files={"file": ("ann_out.pdf", r_apply.content, "application/pdf")},
    )
    assert r_insp.status_code == 200, r_insp.text
    annots = r_insp.json()["annotations"]
    assert len(annots) == 1
    assert annots[0]["content"] == "Check clause 3"
    assert annots[0]["author"] == "Reviewer"

    with fitz.open(stream=r_apply.content, filetype="pdf") as d:
        txt = d[0].get_text()
        assert "APPROVED" in txt
        assert "Added Footer" in txt


def test_apply_combined_page_order_and_edits(client):
    pdf = _make_pdf(width=400, height=600, text="Doc", pages=3)
    r = client.post(
        "/api/workbench/apply",
        files={"file": ("multi.pdf", pdf, "application/pdf")},
        data={
            "page_order": json.dumps([
                {"page": 3, "rotation": 90},
                {"page": 1, "rotation": 0},
            ]),
            "operations": json.dumps([
                {"type": "note", "page": 1, "x": 0.2, "y": 0.2, "text": "Moved first", "author": "Tester"},
            ]),
        },
    )
    assert r.status_code == 200, r.text
    with fitz.open(stream=r.content, filetype="pdf") as d:
        assert len(d) == 2
        assert "P3" in d[0].get_text()
        assert d[0].rotation == 90
        assert "P1" in d[1].get_text()
        annots = list(d[0].annots() or [])
        assert len(annots) == 1
        assert annots[0].info.get("content") == "Moved first"
