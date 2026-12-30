"""Routes of the tree: its cards, and the mockups placed on them."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import project_store as store
import tree as tree_ops
from api_common import assembly_of, open_project, save_screens
from prototype_builder import Assembly, _chosen_mapline

router = APIRouter(prefix="/api/projects/{project_id}")

def _tree_view(project: dict[str, Any], result: Assembly | None = None) -> dict[str, Any]:
    result = result or assembly_of(project)
    current = project.get("tree") or tree_ops.empty_tree()
    model_screens = {screen["id"] for screen in result.screens if not screen["excluded"]}
    return {
        **tree_ops.summary(current, result.frames),
        "exists": bool(project.get("tree")),
        "has_mapline": bool(project.get("mapline")),
        "mapline_name": (project.get("mapline") or {}).get("name"),
        "has_figma": bool(result.frames),
        "start": result.start if result.source == "tree" else None,
        "in_model": sorted(model_screens),
        "warnings": [warning for warning in result.warnings if result.source == "tree"],
    }


def _tree(project: dict[str, Any]) -> dict[str, Any]:
    if not project.get("tree"):
        raise HTTPException(status_code=404, detail="Créez d’abord le plan du prototype.")
    return project["tree"]


def _tree_change(project: dict[str, Any], change) -> dict[str, Any]:
    try:
        change(_tree(project))
    except tree_ops.TreeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    save_screens(project)
    return _tree_view(project)


@router.get("/tree")
def get_tree(project_id: str) -> dict[str, Any]:
    return _tree_view(open_project(project_id))


class TreeInit(BaseModel):
    # "mapline": the cards of the sitemap; "frames": one card per mockup; "empty": cards made by hand.
    origin: str = "mapline"
    replace: bool = False


@router.post("/tree")
def create_tree(project_id: str, payload: TreeInit) -> dict[str, Any]:
    project = open_project(project_id)
    if project.get("tree") and not payload.replace:
        raise HTTPException(status_code=409, detail="Le prototype a déjà un plan.")
    result = assembly_of(project)
    if payload.origin == "mapline":
        sitemap, _ = _chosen_mapline(project, store.read_mapline(project))
        if not sitemap:
            raise HTTPException(status_code=400, detail="Importez d’abord l’arborescence Mapline.")
        built = tree_ops.from_mapline(sitemap)
    elif payload.origin == "frames":
        built = tree_ops.from_frames(result.frames)
    elif payload.origin == "empty":
        built = tree_ops.empty_tree()
    else:
        raise HTTPException(status_code=422, detail="Origine inconnue.")
    placed = tree_ops.auto_place(built, result.frames)
    project["tree"] = built
    save_screens(project)
    return {**_tree_view(project), "auto_placed": placed}


@router.delete("/tree")
def delete_tree(project_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    project["tree"] = None
    save_screens(project)
    return _tree_view(project)


class CardCreate(BaseModel):
    name: str
    parent: str | None = None
    kind: str = "screen"
    is_global: bool = False


@router.post("/tree/cards")
def create_card(project_id: str, payload: CardCreate) -> dict[str, Any]:
    project = open_project(project_id)
    if not payload.name.strip():
        raise HTTPException(status_code=422, detail="Donnez un nom à la carte.")
    if not project.get("tree"):
        project["tree"] = tree_ops.empty_tree()
    return _tree_change(project, lambda current: tree_ops.add_card(current, payload.name, payload.parent, payload.kind, payload.is_global))


class CardUpdate(BaseModel):
    name: str | None = None
    # Absent: unchanged; "" : at the top of the tree; otherwise the id of the new parent.
    parent: str | None = None
    is_global: bool | None = None
    kind: str | None = None
    # Put before this card among its siblings ("" : at the end).
    before: str | None = None


@router.patch("/tree/cards/{card_id}")
def update_card(project_id: str, card_id: str, payload: CardUpdate) -> dict[str, Any]:
    project = open_project(project_id)
    parent: str | None | bool = False if payload.parent is None else (payload.parent or None)
    return _tree_change(project, lambda current: tree_ops.update_card(
        current, card_id, name=payload.name, parent=parent, is_global=payload.is_global, kind=payload.kind, before=payload.before))


@router.delete("/tree/cards/{card_id}")
def delete_card(project_id: str, card_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    return _tree_change(project, lambda current: tree_ops.delete_card(current, card_id))


class Placement(BaseModel):
    frame: str
    # None: back to the tray.
    card: str | None = None
    # "screen" or "state"; absent: the screen of an empty card, else a state.
    role: str | None = None
    state: str = ""


@router.put("/tree/place")
def place_frame(project_id: str, payload: Placement) -> dict[str, Any]:
    project = open_project(project_id)
    frames = assembly_of(project).frames
    if payload.frame not in frames:
        raise HTTPException(status_code=404, detail="Maquette introuvable : réimportez-la depuis Figma.")
    if payload.role not in (None, "screen", "state", "alt"):
        raise HTTPException(status_code=422, detail="Rôle inconnu.")

    def change(current: dict[str, Any]) -> None:
        if payload.card is None:
            tree_ops.unplace(current, payload.frame)
        else:
            name = payload.state or tree_ops.split_state(frames[payload.frame]["name"])[1] or frames[payload.frame]["name"]
            tree_ops.place(current, payload.frame, payload.card, payload.role, name)

    return _tree_change(project, change)


class StateName(BaseModel):
    name: str


@router.put("/tree/states/{frame_id}")
def rename_state(project_id: str, frame_id: str, payload: StateName) -> dict[str, Any]:
    project = open_project(project_id)
    return _tree_change(project, lambda current: tree_ops.rename_state(current, frame_id, payload.name))


@router.post("/tree/suggestions")
def accept_suggestions(project_id: str) -> dict[str, Any]:
    """Places every mockup of the tray where ProtoLab suggests."""
    project = open_project(project_id)
    frames = assembly_of(project).frames

    def change(current: dict[str, Any]) -> None:
        for frame_id, proposal in tree_ops.suggestions(current, frames).items():
            tree_ops.place(current, frame_id, proposal["card"], proposal["role"], proposal.get("state") or "")

    return _tree_change(project, change)
