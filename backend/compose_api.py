"""Routes of the screens composed in ProtoLab (free_screens.py) and of the React components (react_components.py)."""
from __future__ import annotations

import re
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import components as component_ops
import drawn_tables
import editable
import figma_to_react
import free_screens
import kept_values
import project_store as store
import react_components as react
import removals
import shared_react
from api_common import assembly_of, open_project, save_screens
from figma_reader import iter_nodes
from prototype_builder import Assembly, build_model
from react_imports import missing
from library_reader import merged_components, theme_from

router = APIRouter(prefix="/api/projects/{project_id}")


# --- Screens composed in ProtoLab ------------------------------------------------------------------------


@router.get("/free-screens")
def list_screens(project_id: str) -> dict[str, Any]:
    """The screens, and what they can be made of: the components of the libraries and of the mockups."""
    project = open_project(project_id)
    global_library = store.load_global_library()
    result = assembly_of(project, global_library)
    in_screens = {screen["frame"]: screen["id"] for screen in result.screens if screen["frame"]}
    return {"screens": [{**screen, "screen": in_screens.get(free_screens.frame_id(screen["id"]))} for screen in project.get("free_screens") or []],
            "added": {screen_id: layout["added"] for screen_id, layout in (project.get("layout") or {}).items() if layout.get("added")},
            "palette": palette_of(project, global_library, result),
            "react": react_palette(project)}


def react_palette(project: dict[str, Any]) -> list[dict[str, Any]]:
    return [{**item, "props": react.all_props(item)} for item in shared_react.everything(project)["saved"]["components"]]


def palette_of(project: dict[str, Any], global_library: dict[str, Any] | None, result: Assembly) -> list[dict[str, Any]]:
    """The components of the libraries and of the mockups: variants, properties at rest, texts."""
    palette = []
    for key, variants in free_screens.sources([project.get("library"), global_library], result.roots).items():
        rest = component_ops.rest_variant(variants)
        texts = [{"layer": layer["path"], "name": layer["name"], "text": layer["text"]} for layer in component_ops.layers_of(rest["tree"]) if layer.get("text")]
        palette.append({"key": key, "name": variants[0]["name"], "props": rest["props"], "variants": [item["props"] for item in variants], "texts": texts})
    return sorted(palette, key=lambda item: item["name"].lower())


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
    project = open_project(project_id)
    screens = project.setdefault("free_screens", [])
    if len(screens) >= free_screens.MAX_SCREENS:
        raise HTTPException(status_code=422, detail=f"{free_screens.MAX_SCREENS} écrans libres au plus.")
    screen = _cleaned(payload.model_dump(), store.new_id())
    screens.append(screen)
    save_screens(project)
    return list_screens(project_id) | {"created": screen["id"]}


def _position(project: dict[str, Any], screen_id: str) -> int:
    for index, screen in enumerate(project.get("free_screens") or []):
        if screen["id"] == screen_id:
            return index
    raise HTTPException(status_code=404, detail="Écran introuvable.")


@router.put("/free-screens/{screen_id}")
def update_screen(project_id: str, screen_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    project = open_project(project_id)
    index = _position(project, screen_id)
    screen = _cleaned(payload, screen_id)
    if screen != project["free_screens"][index]:
        renamed = screen["name"] != project["free_screens"][index]["name"]
        project["free_screens"][index] = screen
        (save_screens if renamed else store.save_project)(project)
    return screen


@router.delete("/free-screens/{screen_id}")
def delete_screen(project_id: str, screen_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    project["free_screens"].pop(_position(project, screen_id))
    save_screens(project)
    return list_screens(project_id)


# --- Blocks and texts changed in a mockup of Figma ----------------------------------------------------------


def _set_layout(project: dict[str, Any], screen_id: str, **changes: Any) -> None:
    layouts = project.get("layout") or {}
    layout = {key: value for key, value in {**(layouts.get(screen_id) or {}), **changes}.items() if value}
    project["layout"] = {key: value for key, value in {**layouts, screen_id: layout}.items() if value}


class Added(BaseModel):
    blocks: list[dict[str, Any]]


@router.put("/added/{screen_id}")
def update_added(project_id: str, screen_id: str, payload: Added) -> dict[str, Any]:
    """The blocks added to a mockup, all of them, each with its place."""
    project = open_project(project_id)
    result = assembly_of(project)
    screen = next((item for item in result.screens if item["id"] == screen_id), None)
    if screen is None or screen["frame"] not in result.roots:
        raise HTTPException(status_code=404, detail="Cet écran n’a pas de maquette.")
    try:
        blocks = free_screens.clean_added(payload.blocks)
    except free_screens.FreeScreenError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    layout = (project.get("layout") or {}).get(screen_id) or {}
    before = {block["id"]: (block["in"], block["after"]) for block in layout.get("added") or []}
    now = {block["id"]: (block["in"], block["after"]) for block in blocks}
    # A block that changed place no longer keeps the rank « Monter » or « Descendre » gave it.
    moved = {block_id for block_id, place in before.items() if now.get(block_id) != place}
    order = {parent: [child for child in children if child not in moved] for parent, children in (layout.get("order") or {}).items()}
    _set_layout(project, screen_id, added=blocks, order={parent: children for parent, children in order.items() if children})
    store.save_project(project)
    return {"blocks": blocks}


class NewText(BaseModel):
    node: str
    text: str


@router.put("/texts/{screen_id}")
def change_text(project_id: str, screen_id: str, payload: NewText) -> dict[str, Any]:
    """The text of a layer, written on the screen itself: in its block, or over the text of Figma."""
    project = open_project(project_id)
    result = assembly_of(project)
    screen = next((item for item in result.screens if item["id"] == screen_id), None)
    root = result.roots.get((screen or {}).get("frame") or "")
    if root is None:
        raise HTTPException(status_code=404, detail="Cet écran n’a pas de maquette.")
    text = payload.text[:4000]
    nodes = {node["id"]: node for node in iter_nodes(root)}
    # The placeholder of a text turned into a field (editable.py) is the text itself.
    marks = ((project.get("layout") or {}).get(screen_id) or {}).get("editable") or {}
    source = payload.node.split("~c")[0].removesuffix(editable.VALUE)
    if marks.get(source) and nodes.get(source, {}).get("input", {}).get("valueText") == source + editable.VALUE:
        payload.node = source
    owner = payload.node.partition("~")[0]
    layout = (project.get("layout") or {}).get(screen_id) or {}
    free = next((item for item in project.get("free_screens") or [] if free_screens.frame_id(item["id"]) == screen["frame"]), None)
    block = free_screens.find_block(free["blocks"] if free else layout.get("added") or [], owner)
    if block:
        if owner not in nodes or not free_screens.set_text(block, nodes[owner], payload.node, text):
            raise HTTPException(status_code=422, detail="Ce texte ne se change pas ici : réglez-le dans Propriétés.")
    else:
        node_id = payload.node if payload.node in nodes else payload.node.split("~c")[0]
        if (nodes.get(node_id) or {}).get("type") != "text" and not marks.get(node_id):
            raise HTTPException(status_code=404, detail="Ce texte n’est plus dans la maquette.")
        model = build_model(project, result, store.load_global_library())
        shown = next((item for item in model["screens"] if item["id"] == screen_id), {})
        bound = ((nodes.get(node_id) or {}).get("vars") or {}).get("text")
        if bound in (model.get("figma_variables") or {}) and node_id not in ((shown.get("behaviors") or {}).get("bindings") or {}):
            raise HTTPException(status_code=422, detail="Ce texte affiche une valeur retenue : sélectionnez-le pour voir d’où elle vient.")
        drawn_tables.follow_text(project, model, screen_id, node_id, text)
        _set_layout(project, screen_id, texts={**(layout.get("texts") or {}), node_id: text},
                    kept=kept_values.follow_text(layout.get("kept"), shown.get("root") or root, payload.node, text))
    store.save_project(project)
    return {"text": text}


class KeptValue(BaseModel):
    node: str
    variable: str
    value: str


@router.put("/kept/{screen_id}")
def change_kept(project_id: str, screen_id: str, payload: KeptValue) -> dict[str, Any]:
    """What a click on a layer keeps for the next screens (« Heure : 09:00 »)."""
    project = open_project(project_id)
    model = build_model(project, assembly_of(project), store.load_global_library())
    root = next((item["root"] for item in model["screens"] if item["id"] == screen_id), None)
    if root is None:
        raise HTTPException(status_code=404, detail="Cet écran n’a pas de maquette.")
    try:
        kept = kept_values.change(((project.get("layout") or {}).get(screen_id) or {}).get("kept"), root, payload.node, payload.variable, payload.value)
    except kept_values.NotKept as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    _set_layout(project, screen_id, kept=kept)
    store.save_project(project)
    return {"value": kept[payload.node][payload.variable]}


class Editable(BaseModel):
    node: str
    on: bool


@router.put("/editable/{screen_id}")
def change_editable(project_id: str, screen_id: str, payload: Editable) -> dict[str, Any]:
    """Makes a layer a field one types in, in the tests as in the prototype, or a plain layer again."""
    project = open_project(project_id)
    layouts = project.get("layout") or {}
    layout = layouts.get(screen_id) or {}
    plain = {**project, "layout": {**layouts, screen_id: {key: value for key, value in layout.items() if key != "editable"}}}
    result = assembly_of(plain)
    screen = next((item for item in result.screens if item["id"] == screen_id), None)
    root = result.roots.get((screen or {}).get("frame") or "")
    if root is None:
        raise HTTPException(status_code=404, detail="Cet écran n’a pas de maquette.")
    suffix = "".join(re.findall(r"~c\d+", payload.node))
    try:
        marks, field = editable.change(layout.get("editable"), root, re.sub(r"~c\d+", "", payload.node), payload.on)
    except editable.NotEditable as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    _set_layout(project, screen_id, editable=marks)
    # What the layer did no longer applies: a click in a field types in it; a plain layer has no rule to meet.
    behaviors = (project.get("behaviors") or {}).get(screen_id) or {}
    for kind in ("actions", "bindings") if payload.on else ("fields",):
        for key in {field, payload.node}:
            (behaviors.get(kind) or {}).pop(key, None)
    store.save_project(project)
    return {"node": field + suffix}


# --- React components ---------------------------------------------------------------------------------------


def _react_view(project: dict[str, Any]) -> dict[str, Any]:
    global_library = store.load_global_library()
    result = assembly_of(project, global_library)
    model = build_model(project, result, global_library)
    library = component_ops.library_sets(merged_components(project.get("library")) + merged_components(global_library))
    figma = react.figma_components([root for frame, root in result.roots.items()], component_ops.catalog(model, project.get("components"), library))
    known = shared_react.everything(project)
    # A link left aside by this project (« keep the Figma layers ») is what to propose again.
    return {**known["saved"], "links": known["links"], "missing": missing(known["stored"], False), "common_links": [key for key in known["common"] if key not in known["mine"]],
            "figma": [{**item, "suggestion": known["common"].get(item["key"]) or react.suggest(item, known["saved"]["components"])} for item in figma]}


@router.get("/react")
def get_react(project_id: str) -> dict[str, Any]:
    return _react_view(open_project(project_id))


class ReactFiles(BaseModel):
    # Compiled in the browser: "source" as written, "code" in CommonJS (or the CSS itself).
    files: list[dict[str, Any]]


@router.post("/react/files")
def add_react_files(project_id: str, payload: ReactFiles) -> dict[str, Any]:
    project = open_project(project_id)
    stored = store.read_react(project)
    before = dict(stored)
    shared = [item for item in payload.files if shared_react.is_shared(str(item.get("path") or ""))]
    if shared and len(shared) < len(payload.files):
        raise HTTPException(status_code=422, detail=f"Le dossier « {react.PREFIX} » est réservé au design system : renommez-le avant l’import.")
    try:
        if shared:
            shared_react.add(shared)
            return _react_view(project)
        project["react"] = react.add_files(project.get("react"), stored, payload.files, store.now())
    except react.ReactError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    removals.keep_code(project_id, {item["path"]: before.get(item["path"]) for item in payload.files})
    store.write_react(project_id, stored)
    store.save_project(project)
    return _react_view(project)


@router.post("/react/convert/{key}")
def convert_to_react(project_id: str, key: str) -> dict[str, Any]:
    """The code of a component of Figma, with the rules that link them. Nothing is saved: the editor shows it first."""
    project = open_project(project_id)
    global_library = store.load_global_library()
    model = build_model(project, assembly_of(project, global_library), global_library)
    library = component_ops.library_sets(merged_components(project.get("library")) + merged_components(global_library))
    item = next((item for item in component_ops.catalog(model, project.get("components"), library) if item["key"] == key), None)
    if item is None:
        raise HTTPException(status_code=404, detail="Composant introuvable.")
    rest = next((row["style"] for row in item["states"] if row["id"] == "rest"), None)
    made = figma_to_react.convert(item["name"], item["instance"], (model.get("variants") or {}).get(key) or library.get(key) or [], rest, theme_from([project.get("library"), global_library])["text"])
    taken = {path.lower() for path in store.read_react(project)}
    path, number = f"{made['name']}.tsx", 2
    while path.lower() in taken:
        path, number = f"{made['name']}{number}.tsx", number + 1
    return {**made, "path": path}


class ReactDraft(BaseModel):
    path: str
    source: str


@router.post("/react/read")
def read_react_draft(project_id: str, payload: ReactDraft) -> dict[str, Any]:
    """The components of a file being written, for its preview. Nothing is saved."""
    if len(payload.source) > react.MAX_FILE:
        raise HTTPException(status_code=422, detail="Ce fichier est trop lourd (3 Mo au plus).")
    stored = shared_react.neighbours(open_project(project_id), payload.path)
    others = [item["source"] for path, item in stored.items() if path != payload.path and path.lower().endswith(react.CODE)]
    return {"components": react.read_file(payload.path, payload.source, others)}


@router.get("/react/source")
def react_source(project_id: str, path: str) -> dict[str, str]:
    stored = shared_react.neighbours(open_project(project_id), path)
    if path not in stored:
        raise HTTPException(status_code=404, detail="Fichier introuvable.")
    return {"path": path, "source": stored[path]["source"]}


@router.get("/react/bundle")
def react_bundle(project_id: str) -> dict[str, Any]:
    """Every component, for the previews (the player only gets those the prototype uses)."""
    known = shared_react.everything(open_project(project_id))
    return react.player_bundle(known["saved"], known["stored"], known["links"])


@router.delete("/react/files")
def delete_react_file(project_id: str, path: str) -> dict[str, Any]:
    project = open_project(project_id)
    if path not in store.read_react(project):
        raise HTTPException(status_code=404, detail="Fichier introuvable.")
    removals.take_away(project, "react", path)
    store.save_project(project)
    return _react_view(project)


class ExtraProps(BaseModel):
    props: list[dict[str, Any]]


@router.put("/react/components/{component_id}/props")
def set_extra_props(project_id: str, component_id: str, payload: ExtraProps) -> dict[str, Any]:
    project = open_project(project_id)
    shared = shared_react.load()
    common = next((item for item in shared["react"]["components"] if item["id"] == component_id), None)
    component = common or next((item for item in (project.get("react") or {}).get("components") or [] if item["id"] == component_id), None)
    if component is None:
        raise HTTPException(status_code=404, detail="Composant introuvable.")
    try:
        extra = react.clean_extra(payload.props)
    except react.ReactError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    known = {prop["name"] for prop in component["props"]}
    component["extra"] = [prop for prop in extra if prop["name"] not in known]
    if common:
        store.save_shared_react(shared)
    else:
        store.save_project(project)
    return _react_view(project)


class LinkPayload(BaseModel):
    component: str | None = None
    props: dict[str, Any] | None = None


@router.put("/react/links/{key}")
def set_link(project_id: str, key: str, payload: LinkPayload) -> dict[str, Any]:
    """Links a component of Figma to a React one (component null: keep the Figma layers). A link to a
    component of the design system holds in every project."""
    project = open_project(project_id)
    if len(key) > 200:
        raise HTTPException(status_code=422, detail="Composant Figma inconnu.")
    components = shared_react.everything(project)["saved"]["components"]
    try:
        link = react.clean_link(payload.model_dump(), components)
    except react.ReactError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if any(item.get("shared") and item["id"] == link["component"] for item in components):
        shared_react.set_link(key, link)
        if (project.get("react_links") or {}).pop(key, None) is not None:
            store.save_project(project)
    else:
        project.setdefault("react_links", {})[key] = link
        store.save_project(project)
    return _react_view(project)


@router.delete("/react/links/{key}")
def delete_link(project_id: str, key: str) -> dict[str, Any]:
    """Takes away the link in force: that of the project, else the one all projects share."""
    project = open_project(project_id)
    known = shared_react.everything(project)
    if key in known["common"] and key not in known["mine"]:
        shared_react.set_link(key, None)
    elif (project.get("react_links") or {}).pop(key, None) is not None:
        store.save_project(project)
    return _react_view(project)
