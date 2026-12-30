"""Routes of the images and the fonts of the mockups."""
from __future__ import annotations

import io
import re
import zipfile
from typing import Any

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

import fonts
import project_store as store
import removals
from api_common import assembly_of, open_project, read_upload_bytes, zip_entries
from overview import overview

router = APIRouter()

FRAME_ID = re.compile(r"^I?\d+[:_-]\d+(?:;\d+[:_-]\d+)*$")
IMAGE_EXTENSIONS = tuple(f".{ext}" for ext in store.IMAGE_TYPES)


def _save_image(project: dict[str, Any], stem: str, extension: str, content: bytes, frames: dict[str, str], kind: str | None = None) -> str:
    """An image of the mockup (a fill, named after its Figma image reference) or the render of a
    frame by Figma (named after the frame id, or its name), for the fidelity check."""
    images = project.setdefault("images", {"fills": {}, "renders": {}})
    name = store.image_file_name(stem, extension)
    frame_id = None
    if kind != "fill":
        if FRAME_ID.match(stem):
            frame_id = re.sub(r"(\d+)[_-](\d+)", r"\1:\2", stem)
        else:
            frame_id = frames.get(normalize_name(stem))
        frame_id = (project.get("figma_same") or {}).get(frame_id or "", frame_id)
    if kind == "render" and frame_id is None:
        frame_id = stem
    store.write_image(project["id"], ("render-" if frame_id else "") + name, content)
    if frame_id:
        images["renders"][frame_id] = "render-" + name
        return "render"
    images["fills"][stem] = name
    return "fill"


def normalize_name(text: str) -> str:
    from context_reader import normalize

    return normalize(text)


@router.post("/api/projects/{project_id}/images")
def upload_images(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """Images of the mockup and renders of the frames: image files, or a .zip of them."""
    project = open_project(project_id)
    result = assembly_of(project)
    frames = {normalize_name(frame["name"]): frame_id for frame_id, frame in result.frames.items()}
    counts = {"fill": 0, "render": 0}
    errors: list[dict[str, str]] = []

    def take(filename: str, content: bytes) -> None:
        base = filename.replace("\\", "/").rsplit("/", 1)[-1]
        if "." not in base or not base.lower().endswith(IMAGE_EXTENSIONS):
            errors.append({"file": base, "message": "pas une image (png, jpg, webp, gif, svg)"})
            return
        if len(content) > 15_000_000:
            errors.append({"file": base, "message": "image trop lourde (15 Mo au plus)"})
            return
        stem, extension = base.rsplit(".", 1)
        counts[_save_image(project, stem, extension, content, frames)] += 1

    for upload in files:
        raw = read_upload_bytes(upload)
        name = upload.filename or "image.png"
        if name.lower().endswith(".zip"):
            try:
                with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                    for info in zip_entries(archive, errors, name):
                        if not info.is_dir() and not info.filename.startswith("__MACOSX") and not info.filename.lower().endswith(".json"):
                            take(info.filename, archive.read(info))
            except zipfile.BadZipFile:
                errors.append({"file": name, "message": "archive illisible"})
        else:
            take(name, raw)
    if not counts["fill"] and not counts["render"]:
        raise HTTPException(status_code=422, detail="; ".join(f"{e['file']} : {e['message']}" for e in errors[:5]) or "Aucune image.")
    store.save_project(project)
    return {**overview(project), "imported": counts["fill"] + counts["render"], "import_errors": errors}


@router.get("/api/projects/{project_id}/images/{name}")
def get_image(project_id: str, name: str) -> FileResponse:
    try:
        path = store.image_path(project_id, name)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Image introuvable.") from exc
    # An SVG can hold a script: opened on its own, it is shown without running anything.
    return FileResponse(path, media_type=store.IMAGE_TYPES.get(name.rsplit(".", 1)[-1].lower(), "image/png"),
                        headers={"Cache-Control": "max-age=3600", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox"})


@router.delete("/api/projects/{project_id}/images")
def delete_images(project_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    removals.take_away(project, "images")
    store.save_project(project)
    return overview(project)


@router.post("/api/projects/{project_id}/fonts")
def upload_fonts(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """The fonts of the mockups that are not on the computer: files, or a .zip of them."""
    project = open_project(project_id)
    errors: list[dict[str, str]] = []
    added = 0

    def take(filename: str, content: bytes) -> None:
        nonlocal added
        base = filename.replace("\\", "/").rsplit("/", 1)[-1]
        found = fonts.describe(base, content) if base.lower().endswith(fonts.EXTENSIONS) and len(content) <= 15_000_000 else None
        if not found:
            errors.append({"file": base, "message": "pas une police lisible (.woff2, .woff, .ttf, .otf, 15 Mo au plus)"})
            return
        font_id = store.new_id()
        file = f"{font_id}.{base.rsplit('.', 1)[-1].lower()}"
        store.write_font(project["id"], file, content)
        # The same style again replaces the one before.
        same = lambda item: (item["family"], item["weight"], item["style"]) == (found["family"], found["weight"], found["style"])
        project["fonts"] = [item for item in project.get("fonts") or [] if not same(item)] + [{"id": font_id, "file": file, **found}]
        added += 1

    for upload in files:
        raw = read_upload_bytes(upload)
        name = upload.filename or "police"
        if name.lower().endswith(".zip"):
            try:
                with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                    for info in zip_entries(archive, errors, name):
                        if not info.is_dir() and "__MACOSX" not in info.filename and info.filename.lower().endswith(fonts.EXTENSIONS):
                            take(info.filename, archive.read(info))
            except zipfile.BadZipFile:
                errors.append({"file": name, "message": "archive illisible"})
        else:
            take(name, raw)
    if not added:
        raise HTTPException(status_code=422, detail="; ".join(f"{e['file']} : {e['message']}" for e in errors[:5]) or "Aucune police.")
    store.save_project(project)
    return {**overview(project), "imported": added, "import_errors": errors}


@router.delete("/api/projects/{project_id}/fonts/{font_id}")
def delete_font(project_id: str, font_id: str) -> dict[str, Any]:
    """The file stays in the folder of the project, so that « Annuler » brings the font back."""
    project = open_project(project_id)
    project["fonts"] = [item for item in project.get("fonts") or [] if item["id"] != font_id]
    store.save_project(project)
    return overview(project)


@router.get("/api/projects/{project_id}/fonts/{name}")
def get_font(project_id: str, name: str) -> FileResponse:
    try:
        path = store.font_path(project_id, name)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Police introuvable.") from exc
    return FileResponse(path, media_type=fonts.TYPES[name.rsplit(".", 1)[-1]], headers={"Cache-Control": "max-age=86400"})


@router.get("/api/fonts/{name}")
def get_delivered_font(name: str) -> FileResponse:
    path = fonts.delivered_path(name)
    if path is None or not path.is_file():
        raise HTTPException(status_code=404, detail="Police introuvable.")
    return FileResponse(path, media_type="font/woff2", headers={"Cache-Control": "max-age=86400"})


def embedded_images(project: dict[str, Any], payload: Any) -> int:
    """Images joined to a Figma export by the script: {"images": {ref: data URL}, "renders": {frame id: data URL}}."""
    import base64

    if not isinstance(payload, dict):
        return 0
    count = 0
    for key, kind in (("images", "fill"), ("renders", "render")):
        entries = payload.get(key)
        if not isinstance(entries, dict):
            continue
        for ref, url in entries.items():
            match = re.match(r"^data:image/(png|jpeg|webp|gif|svg\+xml);base64,(.+)$", str(url), re.S)
            if not match:
                continue
            extension = {"jpeg": "jpg", "svg+xml": "svg"}.get(match.group(1), match.group(1))
            try:
                content = base64.b64decode(match.group(2))
            except ValueError:
                continue
            _save_image(project, re.sub(r"[^A-Za-z0-9:;_-]", "-", str(ref))[:120], extension, content, {}, kind)
            count += 1
    return count
