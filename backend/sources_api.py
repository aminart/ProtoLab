"""Routes of the documents a prototype starts from: context, specs, Mapline, and the folder dropped in the app."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel

import folder_sort
import project_store as store
import removals
import tree as tree_ops
from api_common import open_project, read_json_upload, read_upload, read_upload_bytes, save_screens, zip_entries
from mapline_reader import MaplineError, read_mapline
from overview import overview
from prototype_builder import _chosen_mapline, spec_title

router = APIRouter()

@router.post("/api/projects/{project_id}/context")
def upload_context(project_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    project = open_project(project_id)
    markdown = read_upload(file)
    if not markdown.strip():
        raise HTTPException(status_code=422, detail="Le document de contexte est vide.")
    store.write_text(project_id, "context.md", markdown)
    project["context"] = {"name": file.filename or "contexte.md", "imported_at": store.now()}
    save_screens(project)
    return overview(project)


@router.delete("/api/projects/{project_id}/context")
def delete_context(project_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    removals.take_away(project, "context")
    save_screens(project)
    return overview(project)


@router.post("/api/projects/{project_id}/specs")
def upload_spec(project_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    project = open_project(project_id)
    markdown = read_upload(file)
    name = file.filename or "spec.md"
    existing = next((spec for spec in project["specs"] if spec["name"] == name), None)
    spec = existing or {"id": store.new_id(), "name": name}
    spec.update({"title": spec_title(markdown, name.rsplit(".", 1)[0]), "imported_at": store.now()})
    store.write_text(project_id, f"specs/{spec['id']}.md", markdown)
    if not existing:
        project["specs"].append(spec)
    store.save_project(project)
    return overview(project)


@router.delete("/api/projects/{project_id}/specs/{spec_id}")
def delete_spec(project_id: str, spec_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    removals.take_away(project, "spec", spec_id)
    store.save_project(project)
    return overview(project)


@router.post("/api/folder/sort")
def sort_folder(files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """What each file of a dropped folder is, so that the app imports it at the right place."""
    out = []
    for upload in files:
        name = (upload.filename or "fichier").replace("\\", "/")
        kinds, message = folder_sort.kinds_of(name, read_upload_bytes(upload), lambda archive, label=name: zip_entries(archive, [], label))
        out.append({"kinds": kinds, "message": message})
    return {"files": out}


@router.post("/api/projects/{project_id}/mapline")
def upload_mapline(project_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    """The Mapline project: its sitemap gives the screens to make; its flows, when chosen, the path."""
    project = open_project(project_id)
    try:
        data = read_mapline(read_json_upload(file))
    except MaplineError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    previous = project.get("mapline") or {}
    sitemap_ids = [item["id"] for item in data["sitemaps"]]
    flow_ids = {item["id"] for item in data["flows"]}
    store.write_mapline(project_id, data)
    project["mapline"] = {
        "name": file.filename or "projet.mapline",
        "imported_at": store.now(),
        "sitemap_id": previous.get("sitemap_id") if previous.get("sitemap_id") in sitemap_ids else sitemap_ids[0],
        "flows": [flow for flow in previous.get("flows") or [] if flow in flow_ids],
    }
    _refresh_tree_from_mapline(project, data)
    save_screens(project)
    return overview(project)


class MaplineChoice(BaseModel):
    sitemap_id: str | None = None
    flows: list[str] | None = None


@router.put("/api/projects/{project_id}/mapline")
def choose_mapline(project_id: str, payload: MaplineChoice) -> dict[str, Any]:
    project = open_project(project_id)
    data = store.read_mapline(project)
    if not data:
        raise HTTPException(status_code=404, detail="Aucune arborescence Mapline importée.")
    if payload.sitemap_id is not None:
        if not any(item["id"] == payload.sitemap_id for item in data["sitemaps"]):
            raise HTTPException(status_code=404, detail="Arborescence introuvable.")
        project["mapline"]["sitemap_id"] = payload.sitemap_id
    if payload.flows is not None:
        known = {item["id"] for item in data["flows"]}
        project["mapline"]["flows"] = [flow for flow in payload.flows if flow in known]
    if payload.sitemap_id is not None:
        _refresh_tree_from_mapline(project, data)
    save_screens(project)
    return overview(project)


@router.delete("/api/projects/{project_id}/mapline")
def delete_mapline(project_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    removals.take_away(project, "mapline")
    save_screens(project)
    return overview(project)


def _refresh_tree_from_mapline(project: dict[str, Any], mapline: dict[str, Any]) -> None:
    """A tree made from Mapline follows a new import: new cards appear, mockups stay placed."""
    current = project.get("tree") or {}
    if current.get("source") != "mapline":
        return
    sitemap, _ = _chosen_mapline(project, mapline)
    if sitemap:
        project["tree"] = tree_ops.from_mapline(sitemap, current)
