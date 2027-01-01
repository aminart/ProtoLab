"""Routes of the prototype itself: as it is now, its frozen versions, its exports."""
from __future__ import annotations

import hashlib
import json
from collections import OrderedDict
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

import automatic
import export_react
import fonts
import project_store as store
import shared_react
from api_common import assembly_of, open_project, safe_filename
from export_html import build_html, PlayerMissing
from prototype_builder import build_model

router = APIRouter(prefix="/api/projects/{project_id}")

# What the editor was last sent: for each copy, a mark of each screen. The oldest are forgotten.
_sent: OrderedDict[str, dict[str, str]] = OrderedDict()
SENT_KEPT = 40


@router.get("/prototype")
def prototype(project_id: str, since: str | None = None) -> Response:
    """The prototype. With `since` (empty the first time), the answer carries a `copy`: given back at the
    next request, the screens that did not change are only named (`same`), not sent again."""
    project = open_project(project_id)
    model = build_model(project, assembly_of(project), store.load_global_library())
    if since is None:
        return Response(json.dumps(model, ensure_ascii=False), media_type="application/json")
    known = _sent.get(since) or {}
    marks, screens = {}, []
    for screen in model["screens"]:
        text = json.dumps(screen, ensure_ascii=False)
        mark = marks[screen["id"]] = hashlib.sha256(text.encode()).hexdigest()
        screens.append(json.dumps({"id": screen["id"], "same": True}) if known.get(screen["id"]) == mark else text)
    copy = store.new_id()
    _sent[copy] = marks
    while len(_sent) > SENT_KEPT:
        _sent.popitem(last=False)
    head = json.dumps({**{key: value for key, value in model.items() if key != "screens"}, "copy": copy}, ensure_ascii=False)
    return Response(f'{head[:-1]}, "screens": [{", ".join(screens)}]}}', media_type="application/json")


class VersionPayload(BaseModel):
    label: str = ""


@router.post("/versions")
def freeze(project_id: str, payload: VersionPayload) -> dict[str, Any]:
    project = open_project(project_id)
    model = build_model(project, assembly_of(project), store.load_global_library())
    if not model["screens"]:
        raise HTTPException(status_code=400, detail="Le prototype n’a aucun écran à figer.")
    version = {
        "id": store.new_id(),
        "label": payload.label.strip() or f"Version {len(project.get('versions') or []) + 1}",
        "created_at": store.now(),
        "screens": len(model["screens"]),
    }
    model = {**automatic.without(model), "version": version}
    store.save_version(project_id, version["id"], model)
    project.setdefault("versions", []).insert(0, version)
    store.save_project(project)
    return version


@router.get("/versions/{version_id}")
def get_version(project_id: str, version_id: str) -> dict[str, Any]:
    open_project(project_id)
    try:
        return store.load_version(project_id, version_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Version introuvable.") from exc


@router.delete("/versions/{version_id}")
def delete_version(project_id: str, version_id: str) -> list[dict[str, Any]]:
    project = open_project(project_id)
    project["versions"] = [item for item in project.get("versions") or [] if item["id"] != version_id]
    store.delete_version(project_id, version_id)
    store.save_project(project)
    return project["versions"]


@router.get("/export")
def export(project_id: str, version: str | None = None) -> Response:
    project = open_project(project_id)
    if version:
        model = get_version(project_id, version)
        label = model.get("version", {}).get("label", "")
    else:
        model = build_model(project, assembly_of(project), store.load_global_library())
        label = "brouillon"
    title = f"{project['name']} – {label}" if label else project["name"]
    try:
        content = build_html(_embed_images(project_id, model), title)
    except PlayerMissing as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    filename = f"{safe_filename(project['name'], 'prototype')}-{safe_filename(label, 'version')}.html"
    return Response(content=content, media_type="text/html; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/tests/{test_id}/export")
def export_test(project_id: str, test_id: str) -> Response:
    """The test of a participant as one HTML file, on the frozen version of the test."""
    project = open_project(project_id)
    try:
        test = store.load_record(project_id, "tests", test_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Test introuvable.") from exc
    if not test["tasks"] or any(not task["instruction"] for task in test["tasks"]):
        raise HTTPException(status_code=422, detail="Écrivez d’abord ce que doit faire le participant.")
    model = get_version(project_id, test["version_id"])
    asked = {
        "project": project_id, "test": test["id"], "copy": store.new_id(), "version": test["version_id"], "version_label": test.get("version_label") or "",
        "profile": test.get("profile"), "scenario": test.get("scenario") or "normal", "device": test.get("device") or "auto", "tasks": test["tasks"],
    }
    try:
        content = build_html(_embed_images(project_id, model), project["name"], asked)
    except PlayerMissing as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    filename = f"test-{safe_filename(test['name'], 'prototype')}.html"
    return Response(content=content, media_type="text/html; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/export-review")
def export_review(project_id: str) -> Response:
    """The prototype as it is now, to send to someone who comments on its screens."""
    project = open_project(project_id)
    model = build_model(project, assembly_of(project), store.load_global_library())
    if not model["screens"]:
        raise HTTPException(status_code=400, detail="Aucun écran à partager : ajoutez-en un d’abord.")
    try:
        content = build_html(_embed_images(project_id, model), project["name"], review={"project": project_id, "copy": store.new_id()})
    except PlayerMissing as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    filename = f"{safe_filename(project['name'], 'prototype')}-a-commenter.html"
    return Response(content=content, media_type="text/html; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/export-react")
def export_react_project(project_id: str) -> Response:
    """The prototype as a React project (a zip): one file per screen, the components of the user, the data."""
    project = open_project(project_id)
    model = build_model(project, assembly_of(project), store.load_global_library())
    if not model["screens"]:
        raise HTTPException(status_code=400, detail="Aucun écran à exporter : ajoutez-en un d’abord.")
    prefix = f"/api/projects/{project_id}/images/"
    names: dict[str, str] = {}
    images: dict[str, bytes] = {}
    for ref, url in (model.get("images") or {}).items():
        if isinstance(url, str) and url.startswith(prefix):
            name = url[len(prefix):]
            try:
                images[name] = store.image_path(project_id, name).read_bytes()
            except (store.NotFound, OSError):
                continue
            names[ref] = name
    font_files = _font_files(project_id, model)
    model["fonts"] = [{**font, "file": path.name} for font, path in font_files]
    files = export_react.build_files(model, project["name"], shared_react.everything(project)["stored"], names)
    folder = f"{safe_filename(project['name'], 'prototype')}-react"
    return Response(content=export_react.build_zip(files, images, folder, {path.name: path.read_bytes() for _, path in font_files}), media_type="application/zip", headers={"Content-Disposition": f'attachment; filename="{folder}.zip"'})


def _embed_images(project_id: str, model: dict[str, Any]) -> dict[str, Any]:
    """The exported file works offline: the images of the project go inside it."""
    import base64

    prefix = f"/api/projects/{project_id}/images/"

    def inline(url: Any) -> Any:
        if not isinstance(url, str) or not url.startswith(prefix):
            return url
        name = url[len(prefix):]
        try:
            path = store.image_path(project_id, name)
        except store.NotFound:
            return None
        mime = store.IMAGE_TYPES.get(name.rsplit(".", 1)[-1].lower(), "image/png")
        return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()

    model = {**automatic.without(model), "images": {ref: inline(url) for ref, url in (model.get("images") or {}).items()}}
    model["images"] = {ref: url for ref, url in model["images"].items() if url}
    model["screens"] = [{**screen, "reference": None} for screen in model.get("screens") or []]
    model["fonts"] = [{**font, "url": f"data:{fonts.TYPES[path.suffix[1:]]};base64," + base64.b64encode(path.read_bytes()).decode()}
                      for font, path in _font_files(project_id, model)]
    return model


def _font_files(project_id: str, model: dict[str, Any]) -> list[tuple[dict[str, str], Path]]:
    """The fonts a prototype loads, with their file."""
    found = []
    for font in model.get("fonts") or []:
        name = font["url"].rsplit("/", 1)[-1]
        try:
            path = store.font_path(project_id, name) if font["url"].startswith("/api/projects/") else fonts.delivered_path(name)
        except store.NotFound:
            continue
        if path and path.is_file():
            found.append((font, path))
    return found
