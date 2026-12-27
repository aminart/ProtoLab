"""Routes of the screens composed in ProtoLab (free_screens.py) and of the React components (react_components.py)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import components as component_ops
import free_screens
import project_store as store
import react_components as react
from prototype_builder import Assembly, assemble, build_model
from library_reader import merged_components

router = APIRouter(prefix="/api/projects/{project_id}")


def _project(project_id: str) -> dict[str, Any]:
    try:
        return store.load_project(project_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Projet introuvable.") from exc


def _assembly(project: dict[str, Any], global_library: dict[str, Any] | None) -> Assembly:
    context = store.read_text(project["id"], "context.md") if project.get("context") else None
    return assemble(project, context, store.read_specs(project), store.read_figma_files(project), global_library, store.read_mapline(project), store.read_react(project))


# --- Screens composed in ProtoLab ------------------------------------------------------------------------


@router.get("/free-screens")
def list_screens(project_id: str) -> dict[str, Any]:
    """The screens, and what they can be made of: the components of the libraries and of the mockups."""
    project = _project(project_id)
    global_library = store.load_global_library()
    result = _assembly(project, global_library)
    palette = []
    for key, variants in free_screens.sources([project.get("library"), global_library], result.roots).items():
        rest = component_ops.rest_variant(variants)
        texts = [{"layer": layer["path"], "name": layer["name"], "text": layer["text"]} for layer in component_ops.layers_of(rest["tree"]) if layer.get("text")]
        palette.append({"key": key, "name": variants[0]["name"], "props": rest["props"], "variants": [item["props"] for item in variants], "texts": texts})
    in_screens = {screen["frame"]: screen["id"] for screen in result.screens if screen["frame"]}
    return {"screens": [{**screen, "screen": in_screens.get(free_screens.frame_id(screen["id"]))} for screen in project.get("free_screens") or []],
            "palette": sorted(palette, key=lambda item: item["name"].lower()),
            "react": [{**item, "props": react.all_props(item)} for item in (project.get("react") or {}).get("components") or []]}


class NewScreen(BaseModel):
    name: str = ""
    width: int = 390
    height: int = 844


def _cleaned(raw: dict[str, Any], screen_id: str) -> dict[str, Any]:
    try:
        return free_screens.clean(raw, screen_id)
    except free_screens.FreeScreenError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/free-screens")
def create_screen(project_id: str, payload: NewScreen) -> dict[str, Any]:
    project = _project(project_id)
    screens = project.setdefault("free_screens", [])
    if len(screens) >= free_screens.MAX_SCREENS:
        raise HTTPException(status_code=422, detail=f"{free_screens.MAX_SCREENS} écrans libres au plus.")
    screen = _cleaned(payload.model_dump(), store.new_id())
    screens.append(screen)
    store.save_project(project)
    return list_screens(project_id) | {"created": screen["id"]}


def _position(project: dict[str, Any], screen_id: str) -> int:
    for index, screen in enumerate(project.get("free_screens") or []):
        if screen["id"] == screen_id:
            return index
    raise HTTPException(status_code=404, detail="Écran introuvable.")


@router.put("/free-screens/{screen_id}")
def update_screen(project_id: str, screen_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    project = _project(project_id)
    index = _position(project, screen_id)
    screen = _cleaned(payload, screen_id)
    if screen != project["free_screens"][index]:
        project["free_screens"][index] = screen
        store.save_project(project)
    return screen


@router.delete("/free-screens/{screen_id}")
def delete_screen(project_id: str, screen_id: str) -> dict[str, Any]:
    project = _project(project_id)
    project["free_screens"].pop(_position(project, screen_id))
    store.save_project(project)
    return list_screens(project_id)


# --- React components ---------------------------------------------------------------------------------------


def _react_view(project: dict[str, Any]) -> dict[str, Any]:
    global_library = store.load_global_library()
    result = _assembly(project, global_library)
    model = build_model(project, result, global_library)
    library = component_ops.library_sets(merged_components(project.get("library")) + merged_components(global_library))
    figma = react.figma_components([root for frame, root in result.roots.items()], component_ops.catalog(model, project.get("components"), library))
    saved = project.get("react") or {"files": [], "components": []}
    return {**saved, "links": project.get("react_links") or {},
            "figma": [{**item, "suggestion": react.suggest(item, saved["components"])} for item in figma]}


@router.get("/react")
def get_react(project_id: str) -> dict[str, Any]:
    return _react_view(_project(project_id))


class ReactFiles(BaseModel):
    # Compiled in the browser: "source" as written, "code" in CommonJS (or the CSS itself).
    files: list[dict[str, Any]]


@router.post("/react/files")
def add_react_files(project_id: str, payload: ReactFiles) -> dict[str, Any]:
    project = _project(project_id)
    stored = store.read_react(project)
    try:
        project["react"] = react.add_files(project.get("react"), stored, payload.files, store.now())
    except react.ReactError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    store.write_react(project_id, stored)
    store.save_project(project)
    return _react_view(project)


@router.get("/react/source")
def react_source(project_id: str, path: str) -> dict[str, str]:
    stored = store.read_react(_project(project_id))
    if path not in stored:
        raise HTTPException(status_code=404, detail="Fichier introuvable.")
    return {"path": path, "source": stored[path]["source"]}


@router.get("/react/bundle")
def react_bundle(project_id: str) -> dict[str, Any]:
    """Every component, for the previews (the player only gets those the prototype uses)."""
    project = _project(project_id)
    return react.player_bundle(project.get("react") or {}, store.read_react(project), project.get("react_links") or {})


@router.delete("/react/files")
def delete_react_file(project_id: str, path: str) -> dict[str, Any]:
    project = _project(project_id)
    stored = store.read_react(project)
    if stored.pop(path, None) is None:
        raise HTTPException(status_code=404, detail="Fichier introuvable.")
    project["react"] = react.describe(project.get("react"), stored)
    store.write_react(project_id, stored)
    store.save_project(project)
    return _react_view(project)


class ExtraProps(BaseModel):
    props: list[dict[str, Any]]


@router.put("/react/components/{component_id}/props")
def set_extra_props(project_id: str, component_id: str, payload: ExtraProps) -> dict[str, Any]:
    project = _project(project_id)
    component = next((item for item in (project.get("react") or {}).get("components") or [] if item["id"] == component_id), None)
    if component is None:
        raise HTTPException(status_code=404, detail="Composant introuvable.")
    try:
        extra = react.clean_extra(payload.props)
    except react.ReactError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    known = {prop["name"] for prop in component["props"]}
    component["extra"] = [prop for prop in extra if prop["name"] not in known]
    store.save_project(project)
    return _react_view(project)


class LinkPayload(BaseModel):
    component: str | None = None
    props: dict[str, Any] | None = None


@router.put("/react/links/{key}")
def set_link(project_id: str, key: str, payload: LinkPayload) -> dict[str, Any]:
    """Links a component of Figma to a React one (component null: keep the Figma layers)."""
    project = _project(project_id)
    if len(key) > 200:
        raise HTTPException(status_code=422, detail="Composant Figma inconnu.")
    try:
        link = react.clean_link(payload.model_dump(), (project.get("react") or {}).get("components") or [])
    except react.ReactError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    project.setdefault("react_links", {})[key] = link
    store.save_project(project)
    return _react_view(project)


@router.delete("/react/links/{key}")
def delete_link(project_id: str, key: str) -> dict[str, Any]:
    project = _project(project_id)
    if (project.get("react_links") or {}).pop(key, None) is not None:
        store.save_project(project)
    return _react_view(project)
