"""Routes of the screens: the structure, the layout, a screen described in words, the choice of a mockup."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import compose_api
import layout as layout_ops
import project_store as store
import react_writer
import screen_match
import screen_writer
import shared_react
import tree as tree_ops
from ai_enrichment import KINDS
from api_common import assembly_of, capture, model_error, open_project, require_llm, save_screens
from figma_reader import iter_nodes
from library_reader import theme_from
from overview import analysis_summary

router = APIRouter(prefix="/api/projects/{project_id}")

@router.get("/structure")
def structure(project_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    result = assembly_of(project)
    behaviors = project.get("behaviors") or {}
    return {
        "modules": result.modules,
        "screens": [
            {**screen, "frame_name": (result.frames.get(screen["frame"] or "") or {}).get("name"),
             "enriched": behaviors.get(screen["id"], {}).get("at"),
             "behavior_counts": {key: len(behaviors.get(screen["id"], {}).get(key) or {}) for key in KINDS}}
            for screen in result.screens
        ],
        "start": result.start,
        "warnings": result.warnings,
        "frames": [{"id": frame_id, "name": frame["name"]} for frame_id, frame in result.frames.items()],
        "specs": [{"id": spec["id"], "name": spec["name"], "title": spec.get("title")} for spec in project.get("specs") or []],
        "inventory": result.inventory,
        "mermaid_error": result.mermaid_error,
        "has_context": bool(project.get("context")),
        "has_figma": bool(result.frames),
        "analysis": analysis_summary(project),
        "decisions": result.structure.get("decisions") or [],
        "source": result.source,
        "missing_extras": result.missing_extras,
    }


class LayoutPayload(BaseModel):
    node: str
    # up, down, hide, show, duplicate, unduplicate, after (right after a sibling; none: first)
    op: str
    after: str | None = None


def _figma_root(project: dict[str, Any], screen_id: str) -> dict[str, Any]:
    result = assembly_of(project)
    screen = next((item for item in result.screens if item["id"] == screen_id), None)
    root = result.roots.get((screen or {}).get("frame") or "")
    if root is None:
        raise HTTPException(status_code=404, detail="Cet écran n’a pas de maquette.")
    return root


@router.put("/layout/{screen_id}")
def change_layout(project_id: str, screen_id: str, payload: LayoutPayload) -> dict[str, Any]:
    """Moves, hides or duplicates a block of a screen, without going back to Figma."""
    project = open_project(project_id)
    root = _figma_root(project, screen_id)
    layouts = project.setdefault("layout", {}) or {}
    project["layout"] = layouts
    try:
        updated = layout_ops.change(layouts.get(screen_id) or {}, root, payload.node, payload.op, payload.after)
    except layout_ops.LayoutError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if updated:
        layouts[screen_id] = updated
    else:
        layouts.pop(screen_id, None)
    store.save_project(project)
    return {"changes": layout_ops.differences(root, updated)}


@router.delete("/layout/{screen_id}")
def reset_layout(project_id: str, screen_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    (project.get("layout") or {}).pop(screen_id, None)
    store.save_project(project)
    return {"changes": []}


class Description(BaseModel):
    text: str


@router.post("/screens/{screen_id}/describe")
def describe_blocks(project_id: str, screen_id: str, payload: Description) -> dict[str, Any]:
    """Blocks for a screen, written by the model from a description. Nothing is saved: the editor adds
    them like the blocks of the palette, as one change."""
    if not payload.text.strip():
        raise HTTPException(status_code=422, detail="Décrivez ce qu’il faut ajouter.")
    require_llm()
    project = open_project(project_id)
    result = assembly_of(project)
    screen = next((item for item in result.screens if item["id"] == screen_id), None)
    if screen is None or screen["frame"] not in result.roots:
        raise HTTPException(status_code=404, detail="Écran introuvable.")
    frame = result.frames[screen["frame"]]
    present = [node["text"].strip()[:80] for node in iter_nodes(result.roots[screen["frame"]]) if node.get("type") == "text" and (node.get("text") or "").strip()]
    palette = compose_api.palette_of(project, store.load_global_library(), result)
    try:
        blocks, left = screen_writer.write(payload.text, {"name": screen["name"], "width": frame["width"], "height": frame["height"]}, present, palette, compose_api.react_palette(project))
    except Exception as exc:  # noqa: BLE001 - said to the user, whatever the service answered
        raise model_error(exc) from exc
    if not blocks:
        raise HTTPException(status_code=502, detail="Le modèle n’a proposé aucun bloc utilisable. Précisez votre demande et réessayez.")
    return {"blocks": blocks, "left_out": left}


class ReactWish(BaseModel):
    text: str
    # The file to change (path and code, as in the editor, saved or not); neither for a new component.
    path: str | None = None
    source: str | None = None
    # What the preview says of this code.
    error: str = ""


@router.post("/react/write")
def write_react_component(project_id: str, payload: ReactWish) -> dict[str, Any]:
    """The code of a React component, written or changed by the model. Nothing is saved: the editor shows it first."""
    project = open_project(project_id)
    if not payload.text.strip():
        raise HTTPException(status_code=422, detail="Décrivez ce que le composant doit faire.")
    require_llm()
    theme = theme_from([project.get("library"), store.load_global_library()])
    try:
        return react_writer.write(payload.text.strip(), payload.path, payload.source, payload.error, theme, shared_react.neighbours(project, payload.path))
    except Exception as exc:  # noqa: BLE001 - said to the user, whatever the service answered
        raise model_error(exc) from exc


class ScreenPayload(BaseModel):
    # Absent: unchanged. "auto": automatic choice. "none": nothing. Otherwise an id.
    frame: str | None = None
    spec: str | None = None
    excluded: bool | None = None
    name: str | None = None


@router.put("/screens/{screen_id}")
def update_screen(project_id: str, screen_id: str, payload: ScreenPayload) -> dict[str, Any]:
    project = open_project(project_id)
    current_tree = project.get("tree") or {}
    if payload.frame is not None and current_tree.get("cards"):
        # With a tree, choosing the mockup of a screen is placing it on its card.
        try:
            card = tree_ops.find(current_tree, screen_id)
        except tree_ops.TreeError as exc:
            raise HTTPException(status_code=422, detail="Rangez cette maquette depuis le plan.") from exc
        if payload.frame in ("none", "auto"):
            if card.get("screen"):
                tree_ops.unplace(current_tree, card["screen"])
        else:
            tree_ops.place(current_tree, payload.frame, screen_id, "screen")
        payload.frame = None
    overrides = project.setdefault("overrides", {}).setdefault("screens", {})
    override = overrides.setdefault(screen_id, {})
    for key in ("frame", "spec"):
        value = getattr(payload, key)
        if value == "auto":
            override.pop(key, None)
        elif value is not None:
            override[key] = value
    if payload.excluded is not None:
        override["excluded"] = payload.excluded
    if payload.name is not None:
        if payload.name.strip():
            override["name"] = payload.name.strip()
        else:
            override.pop("name", None)
    if not override:
        overrides.pop(screen_id, None)
    save_screens(project)
    return structure(project_id)


class StartPayload(BaseModel):
    screen: str | None = None


@router.put("/start")
def update_start(project_id: str, payload: StartPayload) -> dict[str, Any]:
    project = open_project(project_id)
    project.setdefault("overrides", {})["start"] = payload.screen
    store.save_project(project)
    return structure(project_id)


class MatchPayload(BaseModel):
    # Capture of each frame to place, by screen id, for a model that reads images.
    images: dict[str, str] = {}


@router.post("/match")
def match_screens(project_id: str, payload: MatchPayload) -> dict[str, Any]:
    """Which frame outside the structure is which planned screen: proposals to confirm one by one."""
    project = open_project(project_id)
    require_llm()
    result = assembly_of(project)
    names = {screen["id"]: screen["name"] for screen in result.screens}
    candidates = [
        {"id": screen["id"], "name": screen["name"], "frame": screen["frame"], "texts": screen_match.screen_texts(result.roots.get(screen["frame"] or ""))}
        for screen in result.screens if screen["kind"] == "figma_only" and not screen["excluded"]
    ]
    targets = [
        {"id": screen["id"], "name": screen["name"], "kind": "écran", "parent": names.get((screen.get("mapline") or {}).get("parent") or ""),
         "note": (screen.get("mapline") or {}).get("note", "")}
        for screen in result.screens if screen["kind"] == "deduced" and not screen["excluded"]
    ] + [
        {"id": extra["id"], "name": extra["name"], "kind": screen_match.KIND_LABELS.get(extra.get("extra_kind") or "", "fenêtre"),
         "parent": names.get(extra.get("parent") or ""), "note": ""}
        for extra in result.missing_extras
    ]
    if not candidates or not targets:
        raise HTTPException(status_code=400, detail="Rien à rapprocher : il faut des maquettes hors structure et des écrans prévus sans maquette.")
    images = [capture(payload.images.get(item["id"])) for item in candidates[:screen_match.MAX_CANDIDATES_WITH_IMAGES]]
    with_images = bool(images) and all(images)
    candidates = candidates[: screen_match.MAX_CANDIDATES_WITH_IMAGES if with_images else screen_match.MAX_CANDIDATES]
    try:
        proposals = screen_match.propose(candidates, targets, [image for image in images if image] if with_images else None)
    except Exception as exc:  # noqa: BLE001
        raise model_error(exc) from exc
    return {"proposals": proposals, "with_images": with_images, "candidates": len(candidates)}
