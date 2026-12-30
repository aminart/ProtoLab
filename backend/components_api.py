"""Routes of the components: states, animation and look, set once for all their instances."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import components as component_ops
import project_store as store
from api_common import assembly_of, open_project
from library_reader import merged_components
from prototype_builder import build_model

router = APIRouter(prefix="/api/projects/{project_id}")

def _components_view(project: dict[str, Any]) -> dict[str, Any]:
    global_library = store.load_global_library()
    model = build_model(project, assembly_of(project), global_library)
    library = component_ops.library_sets(merged_components(project.get("library")) + merged_components(global_library))
    items = component_ops.catalog(model, project.get("components"), library)
    for item in items:
        item["report"] = component_ops.figma_report(item)
    return {"items": items, "kinds": component_ops.KINDS, "states": component_ops.STATE_LABELS, "editable": list(component_ops.EDITABLE)}


@router.get("/components")
def list_components(project_id: str) -> dict[str, Any]:
    return _components_view(open_project(project_id))


class ComponentChange(BaseModel):
    kind: str | None = None
    reset_kind: bool = False
    animation: str | None = None
    reviewed: bool | None = None
    custom_states: list[dict[str, Any]] | None = None
    # state id → {"props": {...} | None | "auto", "style": {layer path: {css: value}}}, or None to reset the state.
    states: dict[str, Any] | None = None
    # Back to Figma: every state as found by name, no change of look.
    reset: bool = False


@router.patch("/components/{key}")
def update_component(project_id: str, key: str, payload: ComponentChange) -> dict[str, Any]:
    project = open_project(project_id)
    saved = project.setdefault("components", {}) or {}
    project["components"] = saved
    if payload.reset:
        fiche = {k: v for k, v in (saved.get(key) or {}).items() if k in ("kind", "animation", "custom_states")}
    else:
        change: dict[str, Any] = {}
        if payload.reset_kind:
            change["kind"] = None
        elif payload.kind is not None:
            change["kind"] = payload.kind
        for name in ("animation", "reviewed", "custom_states", "states"):
            if getattr(payload, name) is not None:
                change[name] = getattr(payload, name)
        try:
            fiche = component_ops.update(saved, key, change)
        except component_ops.ComponentError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    if fiche:
        saved[key] = fiche
    else:
        saved.pop(key, None)
    store.save_project(project)
    return _components_view(project)
