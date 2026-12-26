from fastapi import APIRouter, UploadFile, File, Form, HTTPException, BackgroundTasks
from fastapi.responses import FileResponse
import uuid
import os
import shutil
import time
import io
import zipfile
import tempfile

from ..config import TMP_ROOT, MAX_FILE_SIZE, RETENTION_SECONDS

router = APIRouter()


def schedule_delete(path: str):
    """Delete temp dir after RETENTION_SECONDS (300s = 5 min). Non-blocking."""
    import threading

    def _del():
        time.sleep(RETENTION_SECONDS)
        dir_path = os.path.dirname(path)
        if os.path.exists(dir_path):
            shutil.rmtree(dir_path, ignore_errors=True)

    threading.Thread(target=_del, daemon=True).start()


@router.post("/api/pdf-to-jpg")
async def pdf_to_jpg(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    dpi: str = Form(default="150"),
):
    try:
        dpi_int = int(round(float(str(dpi).strip().replace(",", "."))))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid dpi: must be between 72 and 300")
    if not (72 <= dpi_int <= 300):
        raise HTTPException(status_code=400, detail="Invalid dpi: must be between 72 and 300")

    data = await file.read()
    if len(data) > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="File too large")
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="Empty file")

    uid = str(uuid.uuid4())
    d = os.path.join(TMP_ROOT, uid)
    os.makedirs(d, exist_ok=True)

    in_path = os.path.join(d, "input.pdf")
    zip_path = os.path.join(d, "result.zip")

    try:
        with open(in_path, "wb") as f:
            f.write(data)
    except Exception as e:
        shutil.rmtree(d, ignore_errors=True)
        raise HTTPException(status_code=400, detail=f"Failed to save input: {e}")

    images = None
    # Try pdf2image first
    pdf2image_error = None
    try:
        from pdf2image import convert_from_path

        # pdf2image requires poppler
        images = convert_from_path(in_path, dpi=dpi_int)
        if not images:
            raise ValueError("pdf2image produced no images")
    except Exception as e:
        pdf2image_error = e
        images = None

    # Fallback to PyMuPDF if pdf2image failed or not available
    if images is None:
        try:
            import fitz  # PyMuPDF alias
        except ImportError:
            try:
                import pymupdf as fitz
            except ImportError:
                fitz = None

        if fitz is None:
            shutil.rmtree(d, ignore_errors=True)
            raise HTTPException(
                status_code=500,
                detail=f"PDF rendering unavailable (poppler not found): {pdf2image_error}",
            )

        doc = None
        try:
            doc = fitz.open(in_path)
            if doc.needs_pass:
                raise HTTPException(status_code=400, detail="Encrypted PDF not supported")
            if len(doc) == 0:
                raise HTTPException(status_code=400, detail="PDF has no pages")
            # Render each page to PIL Image via pixmap
            from PIL import Image

            scale = dpi_int / 72.0
            mat = fitz.Matrix(scale, scale)
            images = []
            for page in doc:
                pix = page.get_pixmap(matrix=mat, alpha=False, colorspace=fitz.csRGB)
                img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                images.append(img)
            if not images:
                raise HTTPException(status_code=400, detail="PDF has no pages")
        except HTTPException:
            shutil.rmtree(d, ignore_errors=True)
            raise
        except Exception as e:
            shutil.rmtree(d, ignore_errors=True)
            msg = str(e).lower()
            if "password" in msg or "encrypt" in msg:
                raise HTTPException(status_code=400, detail="Encrypted PDF not supported")
            raise HTTPException(status_code=400, detail=f"Invalid PDF: {e}")
        finally:
            if doc is not None:
                try:
                    doc.close()
                except Exception:
                    pass

    # At this point images is list of PIL Images
    try:
        from PIL import Image

        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
            for idx, img in enumerate(images, start=1):
                # Ensure RGB for JPEG
                if img.mode != "RGB":
                    # Handle RGBA/LA/P
                    if img.mode == "RGBA":
                        bg = Image.new("RGB", img.size, (255, 255, 255))
                        bg.paste(img, mask=img.split()[3])
                        img = bg
                    elif img.mode == "LA":
                        bg = Image.new("RGB", img.size, (255, 255, 255))
                        # LA: split L and A
                        l, a = img.split()
                        rgb = Image.merge("RGB", [l, l, l])
                        bg.paste(rgb, mask=a)
                        img = bg
                    else:
                        img = img.convert("RGB")
                buf = io.BytesIO()
                img.save(buf, format="JPEG", quality=95)
                buf.seek(0)
                z.writestr(f"page_{idx}.jpg", buf.read())
    except HTTPException:
        shutil.rmtree(d, ignore_errors=True)
        raise
    except Exception as e:
        shutil.rmtree(d, ignore_errors=True)
        raise HTTPException(status_code=400, detail=f"PDF to JPG failed: {e}")

    if not os.path.exists(zip_path) or os.path.getsize(zip_path) == 0:
        shutil.rmtree(d, ignore_errors=True)
        raise HTTPException(status_code=500, detail="Failed to create ZIP")

    background_tasks.add_task(schedule_delete, zip_path)
    return FileResponse(zip_path, filename="pdf_to_jpg.zip", media_type="application/zip")
