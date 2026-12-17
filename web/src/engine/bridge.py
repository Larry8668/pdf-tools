"""Runs file_kit inside Pyodide for the website.

Documents are written once to /docs/<key>/<name> by the worker. Each op reads
them by key, writes its results to /out, and returns JSON-friendly data. The PDF
work itself is file_kit's own code, so the website and the CLI behave the same.
"""

from __future__ import annotations

import dataclasses
import json
import logging
import os
import shutil
import traceback

import pymupdf

from file_kit.compress import compress_pdf
from file_kit.edit_text import edit_text
from file_kit.merge import merge_files
from file_kit.redact import redact_pdf
from file_kit.redact_area import PageArea, redact_areas
from file_kit.remove_pages import remove_pages
from file_kit.render_page import render_page

DOCS = "/docs"
OUT = "/out"


class _Collect(logging.Handler):
    def __init__(self) -> None:
        super().__init__(logging.INFO)
        self.records: list[dict[str, str]] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append({"level": record.levelname.lower(), "message": record.getMessage()})


_log = _Collect()
_root = logging.getLogger("file_kit")
_root.addHandler(_log)
_root.setLevel(logging.INFO)


def _path(key: str) -> str:
    folder = os.path.join(DOCS, key)
    return os.path.join(folder, os.listdir(folder)[0])


def _out(name: str) -> str:
    return os.path.join(OUT, name)


def op_info(doc: str) -> dict:
    with pymupdf.open(_path(doc)) as pdf:
        if pdf.needs_pass:
            raise ValueError("This PDF is password-protected. Open it with its password, "
                             "save an unlocked copy, and try again.")
        pages = [{"w": p.rect.width, "h": p.rect.height} for p in pdf]
        has_text = any(p.get_text("text").strip() for p in pdf.pages(0, min(5, pdf.page_count)))
    return {"pages": pages, "hasText": has_text}


def op_thumbs(doc: str, pages: list[int], width: int) -> dict:
    with pymupdf.open(_path(doc)) as pdf:
        for n in pages:
            page = pdf[n - 1]
            zoom = width / max(page.rect.width, 1)
            pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
            pix.save(_out(f"{n}.png"))
    return {}


def op_merge(docs: list[str]) -> dict:
    merge_files([_path(d) for d in docs], _out("merged.pdf"))
    with pymupdf.open(_out("merged.pdf")) as pdf:
        return {"pages": pdf.page_count}


def op_remove_pages(doc: str, pages: str) -> dict:
    remove_pages(_path(doc), pages, _out("result.pdf"))
    with pymupdf.open(_out("result.pdf")) as pdf:
        return {"pages": pdf.page_count}


def op_compress(doc: str, size_percent: float | None = None,
                image_quality: int | None = None) -> dict:
    before, after = compress_pdf(_path(doc), _out("result.pdf"),
                                 size_percent=size_percent, image_quality=image_quality)
    return {"before": before, "after": after}


def op_edit_text(doc: str, replacements: list[list[str]], pages: str | None = None,
                 ignore_case: bool = False, dry_run: bool = False) -> dict:
    report = edit_text(_path(doc), _out("result.pdf"), [tuple(r) for r in replacements],
                       pages=pages or None, ignore_case=ignore_case, dry_run=dry_run)
    return dataclasses.asdict(report)


def op_redact(doc: str, terms: list[str], mode: str = "black",
              replacement: str | None = None) -> dict:
    count = redact_pdf(_path(doc), terms, _out("result.pdf"), mode=mode,
                       replacement=replacement or None)
    return {"count": count}


def op_redact_area(doc: str, areas: list[list[float]], mode: str = "black") -> dict:
    """Areas are [page, x0, y0, x1, y1] in points on the page as displayed."""
    with pymupdf.open(_path(doc)) as pdf:
        derotate = [pdf[int(a[0]) - 1].derotation_matrix for a in areas]
    page_areas = [
        PageArea(int(a[0]), pymupdf.Rect(a[1:5]) * m) for a, m in zip(areas, derotate)
    ]
    count = redact_areas(_path(doc), page_areas, _out("result.pdf"), mode=mode)
    return {"count": count}


def op_render(doc: str, pages: list[int], scale: float = 2.0,
              grid_size: int | None = None) -> dict:
    for n in pages:
        render_page(_path(doc), n, _out(f"page-{n}.png"), scale=scale, grid_size=grid_size)
    return {}


def op_to_png(doc: str) -> dict:
    """Decode an image the browser can't (TIFF, for example) with Pillow."""
    from PIL import Image, ImageOps

    with Image.open(_path(doc)) as im:
        im = ImageOps.exif_transpose(im)
        im.convert("RGBA").save(_out("image.png"))
    return {}


OPS = {name[3:]: fn for name, fn in globals().items() if name.startswith("op_")}


def call(op: str, args_json: str) -> str:
    shutil.rmtree(OUT, ignore_errors=True)
    os.makedirs(OUT)
    _log.records.clear()
    try:
        result = OPS[op](**json.loads(args_json))
        return json.dumps({"ok": True, "result": result, "log": _log.records})
    except (ValueError, FileNotFoundError, RuntimeError) as e:
        return json.dumps({"ok": False, "error": str(e), "log": _log.records})
    except Exception as e:  # noqa: BLE001 - report anything to the page
        return json.dumps({
            "ok": False,
            "error": f"Something went wrong: {type(e).__name__}: {e}",
            "trace": traceback.format_exc(),
            "log": _log.records,
        })
