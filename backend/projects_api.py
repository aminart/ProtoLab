"""Routes of the projects: list, create, rename, delete, undo and redo."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import project_store as store
import screen_homes
from api_common import assembly_of, open_project, save_screens
from overview import overview

router = APIRouter()

class ProjectPayload(BaseModel):
    name: str = ""
    # Mode direct: fields, buttons and data read in Figma; the import is ready to test.
    direct: bool | None = None


@router.get("/api/projects")
def projects() -> list[dict[str, Any]]:
    return store.list_projects()


@router.post("/api/projects")
def create_project(payload: ProjectPayload) -> dict[str, Any]:
    return overview(store.create_project(payload.name))


@router.get("/api/projects/{project_id}")
def project_overview(project_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    homes = project.get("homes")
    if screen_homes.settle(project, assembly_of(project).screens) or project["homes"] != (homes or {}):
        # A project from before the homes: the links it had lost are found again when it opens.
        store.save_project(project)
    return overview(project)


@router.patch("/api/projects/{project_id}")
def rename_project(project_id: str, payload: ProjectPayload) -> dict[str, Any]:
    project = open_project(project_id)
    project["name"] = payload.name.strip() or project["name"]
    if payload.direct is not None:
        project["direct"] = payload.direct
    store.save_project(project)
    return overview(project)


@router.delete("/api/projects/{project_id}")
def delete_project(project_id: str) -> dict[str, bool]:
    try:
        store.delete_project(project_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Projet introuvable.") from exc
    return {"ok": True}


@router.get("/api/projects/{project_id}/history")
def get_history(project_id: str) -> dict[str, Any]:
    open_project(project_id)
    return store.history(project_id)


class UndoPayload(BaseModel):
    # The change to undo, as « last » of the history named it: refused when another came after.
    expected: str | None = None


@router.post("/api/projects/{project_id}/undo")
def undo_change(project_id: str, payload: UndoPayload | None = None) -> dict[str, Any]:
    open_project(project_id)
    if payload and payload.expected and store.history(project_id)["last"] != payload.expected:
        raise HTTPException(status_code=409, detail="D’autres changements ont été faits depuis : passez par « Annuler », en haut de l’éditeur.")
    label = store.step_history(project_id, backwards=True)
    if label is None:
        raise HTTPException(status_code=409, detail="Rien à annuler.")
    save_screens(open_project(project_id))
    return {"label": label, **store.history(project_id)}


@router.post("/api/projects/{project_id}/redo")
def redo_change(project_id: str) -> dict[str, Any]:
    open_project(project_id)
    label = store.step_history(project_id, backwards=False)
    if label is None:
        raise HTTPException(status_code=409, detail="Rien à rétablir.")
    save_screens(open_project(project_id))
    return {"label": label, **store.history(project_id)}
