"""Routes of the settings of a prototype: links made alone, transitions, variables, test profiles."""
from __future__ import annotations

import re
import unicodedata
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import project_store as store
from api_common import assembly_of, open_project
from figma_reader import iter_nodes
from overview import overview
from prototype_builder import build_model

router = APIRouter(prefix="/api/projects/{project_id}")

def _autowire_view(project: dict[str, Any]) -> dict[str, Any]:
    from prototype_builder import autowire_rules

    model = build_model(project, assembly_of(project), store.load_global_library())
    counts = {"children": 0, "back": 0, "next": 0}
    for screen in model["screens"]:
        for node in iter_nodes(screen.get("root") or {}):
            nav = node.get("nav") or {}
            if nav.get("from_flow"):
                kind = nav.get("rule") or "children"
                counts[kind] = counts.get(kind, 0) + 1
    return {"rules": autowire_rules(project), "counts": counts, "total": sum(counts.values())}


@router.get("/autowire")
def get_autowire(project_id: str) -> dict[str, Any]:
    return _autowire_view(open_project(project_id))


class AutowirePayload(BaseModel):
    children: bool | None = None
    back: bool | None = None
    next: bool | None = None


@router.put("/autowire")
def set_autowire(project_id: str, payload: AutowirePayload) -> dict[str, Any]:
    project = open_project(project_id)
    rules = dict(project.get("autowire") or {})
    for key in ("children", "back", "next"):
        if getattr(payload, key) is not None:
            rules[key] = getattr(payload, key)
    project["autowire"] = rules
    store.save_project(project)
    return _autowire_view(project)


# --- Settings of the prototype and its variables -------------------------------------------------


PROTOTYPE_DEFAULTS = {"transition": "slide", "loading": True, "loading_ms": 800, "gestures": True}


def _settings(project: dict[str, Any]) -> dict[str, Any]:
    return {**PROTOTYPE_DEFAULTS, **(project.get("prototype") or {})}


class SettingsPayload(BaseModel):
    transition: str | None = None
    loading: bool | None = None
    loading_ms: int | None = None
    gestures: bool | None = None


@router.get("/settings")
def get_settings(project_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    return {"settings": _settings(project), "variables": project.get("variables") or []}


@router.put("/settings")
def put_settings(project_id: str, payload: SettingsPayload) -> dict[str, Any]:
    project = open_project(project_id)
    settings = dict(project.get("prototype") or {})
    if payload.transition is not None:
        if payload.transition not in ("none", "fade", "slide", "smart"):
            raise HTTPException(status_code=422, detail="Transition inconnue.")
        settings["transition"] = payload.transition
    if payload.loading is not None:
        settings["loading"] = payload.loading
    if payload.gestures is not None:
        settings["gestures"] = payload.gestures
    if payload.loading_ms is not None:
        settings["loading_ms"] = max(200, min(payload.loading_ms, 5000))
    project["prototype"] = settings
    store.save_project(project)
    return {"settings": _settings(project), "variables": project.get("variables") or []}


class VariablesPayload(BaseModel):
    variables: list[dict[str, Any]]


@router.put("/variables")
def put_variables(project_id: str, payload: VariablesPayload) -> dict[str, Any]:
    """The variables of the prototype: oui/non, a choice among values, or a number."""
    project = open_project(project_id)
    cleaned, seen = [], set()
    for item in payload.variables:
        name = re.sub(r"[^a-z0-9_]", "", unicodedata.normalize("NFKD", str(item.get("name") or "")).encode("ascii", "ignore").decode().lower().replace(" ", "_"))[:30]
        if not name or name in seen:
            continue
        seen.add(name)
        kind = item.get("type") if item.get("type") in ("bool", "choice", "number") else "bool"
        options = [str(option).strip()[:40] for option in item.get("options") or [] if str(option).strip()][:12] if kind == "choice" else []
        if kind == "choice" and not options:
            raise HTTPException(status_code=422, detail=f"« {name} » : donnez au moins une valeur.")
        initial = item.get("initial")
        if kind == "bool":
            initial = bool(initial)
        elif kind == "number":
            try:
                initial = float(initial or 0)
            except (TypeError, ValueError):
                initial = 0
            initial = int(initial) if float(initial).is_integer() else initial
        else:
            initial = initial if initial in options else options[0]
        cleaned.append({"name": name, "label": str(item.get("label") or name)[:40], "type": kind, "options": options, "initial": initial})
    project["variables"] = cleaned
    store.save_project(project)
    return {"settings": _settings(project), "variables": cleaned}


# --- Test profiles --------------------------------------------------------------------------------


class ProfileItem(BaseModel):
    id: str | None = None
    name: str
    start: str | None = None


class ProfilesPayload(BaseModel):
    profiles: list[ProfileItem]


@router.put("/profiles")
def update_profiles(project_id: str, payload: ProfilesPayload) -> dict[str, Any]:
    """Test profiles (requester, manager…): each can start on its own screen, and elements can be
    shown to some profiles only."""
    from ai_enrichment import slug

    project = open_project(project_id)
    profiles, used = [], set()
    for item in payload.profiles[:20]:
        name = item.name.strip()[:60]
        if not name:
            continue
        base = item.id if item.id and store.SAFE_ID.match(item.id) else (slug(name) or "profil")
        profile_id, counter = base, 2
        while profile_id in used:
            profile_id, counter = f"{base}_{counter}", counter + 1
        used.add(profile_id)
        profiles.append({"id": profile_id, "name": name, "start": item.start or None})
    project["profiles"] = profiles
    store.save_project(project)
    return overview(project)
