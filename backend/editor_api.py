"""Routes of the editor: behaviours, links, chat and fidelity, screen by screen."""
from __future__ import annotations

from typing import Any, Callable

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import automatic
import chat_editor
import link_ideas
import project_store as store
import reimport_choice
from ai_enrichment import enrich_screen
from api_common import assembly_of, capture, model_error, open_project, require_llm
from compose_api import change_editable, Editable
from openai_client import vision_enabled
from prototype_builder import build_model
from screens_api import structure

router = APIRouter(prefix="/api/projects/{project_id}")

def _screen_context(project: dict[str, Any], screen_id: str) -> tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]], str | None]:
    result = assembly_of(project)
    screen = next((item for item in result.screens if item["id"] == screen_id and not item["excluded"]), None)
    if screen is None:
        raise HTTPException(status_code=404, detail="Écran introuvable.")
    root = result.roots.get(screen["frame"] or "")
    if root is None:
        raise HTTPException(status_code=400, detail="Cet écran n’a pas encore de maquette : importez son JSON Figma pour le rendre interactif.")
    frame_to_screen = {item["frame"]: item["id"] for item in result.screens if item["frame"] and not item["excluded"]}
    from prototype_builder import _resolve_navigation

    root = _resolve_navigation(root, screen, frame_to_screen)
    screens = [{"id": item["id"], "name": item["name"]} for item in result.screens if not item["excluded"]]
    spec = store.read_specs(project).get(screen["spec"] or "") if screen["spec"] else None
    note = (screen.get("mapline") or {}).get("note")
    if note:
        spec = (spec + "\n\n" if spec else "") + f"Contenu attendu (arborescence Mapline) : {note}"
    return screen, root, screens, spec


# --- Behaviours -------------------------------------------------------------------------------------


def _refused(project: dict[str, Any], screen_id: str) -> dict[str, Any]:
    """What the designer turned off on a screen (automatic.py): it outlives what is set there."""
    marks = ((project.get("behaviors") or {}).get(screen_id) or {}).get("off")
    return {"off": marks} if marks else {}


def _read_alone(project: dict[str, Any], screen_id: str) -> Callable[[], list[dict[str, Any]]]:
    """What reacts by itself on a screen, as the project is when it is asked."""
    def read() -> list[dict[str, Any]]:
        model = build_model(project, assembly_of(project), store.load_global_library())
        return next((screen["automatic"] for screen in model["screens"] if screen["id"] == screen_id), [])
    return read


@router.post("/screens/{screen_id}/enrich")
def enrich(project_id: str, screen_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    require_llm()
    result = assembly_of(project)
    screen = next((item for item in result.screens if item["id"] == screen_id and not item["excluded"]), None)
    if screen is None:
        raise HTTPException(status_code=404, detail="Écran introuvable.")
    root = result.roots.get(screen["frame"] or "")
    if root is None:
        raise HTTPException(status_code=400, detail="Cet écran n’a pas de maquette : il est généré en version simple.")
    specs = store.read_specs(project)
    entities = (project.get("analysis") or {}).get("entities") or []
    screens = [{"id": item["id"], "name": item["name"]} for item in result.screens if not item["excluded"]]
    excerpt = ""
    if result.context and not screen["spec"]:
        excerpt = result.context.text_without_diagrams(6000)
    try:
        behaviors, dropped = enrich_screen(screen, root, specs.get(screen["spec"] or ""), entities, screens, excerpt)
    except Exception as exc:  # noqa: BLE001
        raise model_error(exc) from exc
    kept = _refused(project, screen_id)
    project.setdefault("behaviors", {})[screen_id] = {**behaviors, **kept, "dropped": dropped, "at": store.now()}
    store.save_project(project)
    return {"screen": screen_id, "counts": {key: len(value) for key, value in behaviors.items()}, "dropped": dropped}


@router.delete("/screens/{screen_id}/behaviors")
def clear_behaviors(project_id: str, screen_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    kept = _refused(project, screen_id)
    (project.get("behaviors") or {}).pop(screen_id, None)
    if kept:
        project["behaviors"][screen_id] = kept
    store.save_project(project)
    return structure(project_id)


class BehaviorPayload(BaseModel):
    kind: str
    key: str
    # The behaviour as the model would write it (without "node"/"container"); null removes it.
    value: dict[str, Any] | None = None


@router.post("/screens/{screen_id}/behaviors")
def set_behavior(project_id: str, screen_id: str, payload: BehaviorPayload) -> dict[str, Any]:
    """The properties panel: one behaviour set without the model, undoable."""
    project = open_project(project_id)
    screen, root, screens, _ = _screen_context(project, screen_id)
    model = build_model(project, assembly_of(project), store.load_global_library())
    extra = [entity for entity in model["entities"] if entity.get("from_figma")]
    if model.get("typed_fields"):
        extra.append({"name": "saisie", "label": "Saisie", "fields": [{"name": item["name"], "label": item["label"], "type": "text"} for item in model["typed_fields"]]})
    try:
        entry = chat_editor.set_behavior(project, screen, root, payload.kind, payload.key, payload.value, screens, extra, _read_alone(project, screen_id))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    store.save_project(project)
    return entry


@router.delete("/screens/{screen_id}/behaviors/{kind}/{key}")
def remove_behavior(project_id: str, screen_id: str, kind: str, key: str) -> dict[str, Any]:
    project = open_project(project_id)
    screen, root, screens, _ = _screen_context(project, screen_id)
    entry = chat_editor.remove_behavior(project, screen, root, kind, key, screens, _read_alone(project, screen_id))
    if entry is None:
        raise HTTPException(status_code=404, detail="Comportement introuvable.")
    store.save_project(project)
    return entry


class AutomaticPayload(BaseModel):
    on: bool
    # Behaviours of a screen (« submit:4:8 »), or a family for the whole prototype.
    screen: str = ""
    ids: list[str] = []
    family: str | None = None


@router.put("/automatic")
def set_automatic(project_id: str, payload: AutomaticPayload) -> dict[str, bool]:
    """Turns on or off what ProtoLab does by itself."""
    project = open_project(project_id)
    if payload.family:
        try:
            automatic.set_family(project, payload.family, payload.on)
        except automatic.Unknown as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        store.save_project(project)
        return {"on": payload.on}
    items = [item for item in _read_alone(project, payload.screen)() if item["id"] in payload.ids]
    if not items or len(items) < len(set(payload.ids)):
        raise HTTPException(status_code=404, detail="Cet élément ne réagit plus tout seul.")
    held = next((item["held"] for item in items if item.get("held")), None)
    if held:
        raise HTTPException(status_code=422, detail=held)
    field = next((item["node"] for item in items if item["id"].startswith("field:")), None)
    if field:
        # Its switch was there before: « Champ à remplir ».
        change_editable(project_id, payload.screen, Editable(node=field, on=payload.on))
        return {"on": payload.on}
    behaviors = project.setdefault("behaviors", {}).setdefault(payload.screen, {})
    for item in items:
        automatic.set_one(behaviors, item["id"], payload.on)
    store.save_project(project)
    return {"on": payload.on}


# --- Links ------------------------------------------------------------------------------------------


def _positions(project: dict[str, Any]) -> dict[str, dict[str, float]]:
    """Screen id → where its mockup is on the Figma page."""
    from figma_reader import _box

    frames = reimport_choice.current_frames(store.read_figma_files(project))
    return {screen["id"]: _box(frames[screen["frame"]]["frame"]) for screen in assembly_of(project).screens if screen.get("frame") in frames}


@router.get("/link-ideas")
def get_link_ideas(project_id: str) -> dict[str, Any]:
    """The links that could be made, read in the mockups: offered, never made alone."""
    project = open_project(project_id)
    model = build_model(project, assembly_of(project), store.load_global_library())
    return {"ideas": link_ideas.ideas(model, _positions(project))}


class LinkIdea(BaseModel):
    screen: str
    node: str
    target: str


class LinkIdeas(BaseModel):
    links: list[LinkIdea]


@router.post("/link-ideas")
def accept_link_ideas(project_id: str, payload: LinkIdeas) -> dict[str, int]:
    project = open_project(project_id)
    model = build_model(project, assembly_of(project), store.load_global_library())
    count = link_ideas.accept(project, model, [item.model_dump() for item in payload.links])
    if count:
        store.save_project(project)
    return {"linked": count}


class LinkPayload(BaseModel):
    node: str
    # A screen id, "back" for the previous screen, or null to remove the link.
    target: str | None = None


@router.post("/screens/{screen_id}/links")
def set_link(project_id: str, screen_id: str, payload: LinkPayload) -> dict[str, Any]:
    """A link set without the model: kept in the history like a request of the chat, so undoable."""
    project = open_project(project_id)
    screen, root, screens, _ = _screen_context(project, screen_id)
    try:
        entry = chat_editor.set_link(project, screen, root, payload.node, payload.target, screens)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    store.save_project(project)
    return entry


# --- Chat -------------------------------------------------------------------------------------------


class ChatPayload(BaseModel):
    message: str
    selection: str | None = None
    # Capture of the screen as shown (data URL), for a model that reads images.
    image: str | None = None


@router.get("/screens/{screen_id}/chat")
def chat_history(project_id: str, screen_id: str) -> list[dict[str, Any]]:
    return ((open_project(project_id).get("chat") or {}).get(screen_id) or [])[-100:]


@router.post("/screens/{screen_id}/chat")
def chat(project_id: str, screen_id: str, payload: ChatPayload) -> dict[str, Any]:
    project = open_project(project_id)
    if not payload.message.strip():
        raise HTTPException(status_code=422, detail="La demande est vide.")
    require_llm()
    screen, root, screens, spec = _screen_context(project, screen_id)
    image = capture(payload.image)
    try:
        entry = chat_editor.ask(project, payload.message.strip()[:2000], screen, root, payload.selection, screens, spec, image=image)
    except Exception as exc:  # noqa: BLE001 - every failure of the model is reported the same way
        raise model_error(exc) from exc
    store.save_project(project)
    return entry


@router.post("/screens/{screen_id}/chat/{entry_id}/undo")
def chat_undo(project_id: str, screen_id: str, entry_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    try:
        entry = chat_editor.undo(project, screen_id, entry_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Demande introuvable.") from exc
    except chat_editor.UndoConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    store.save_project(project)
    return entry


# --- Fidelity ---------------------------------------------------------------------------------------


class FidelityPayload(BaseModel):
    image: str


@router.post("/screens/{screen_id}/fidelity")
def describe_fidelity(project_id: str, screen_id: str, payload: FidelityPayload) -> dict[str, Any]:
    """The differences between the Figma render of a screen and its capture in the prototype."""
    import base64

    import fidelity

    project = open_project(project_id)
    require_llm()
    if not vision_enabled():
        raise HTTPException(status_code=400, detail="Il faut un modèle qui lit les images (Paramètres → Options avancées).")
    result = assembly_of(project)
    screen = next((item for item in result.screens if item["id"] == screen_id), None)
    render_name = ((project.get("images") or {}).get("renders") or {}).get((screen or {}).get("frame") or "")
    if screen is None or not render_name:
        raise HTTPException(status_code=404, detail="Pas de rendu Figma pour cet écran : importez le rendu de l’écran (« Ajouter › Images et rendus Figma »).")
    try:
        path = store.image_path(project_id, render_name)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Rendu Figma introuvable.") from exc
    mime = store.IMAGE_TYPES.get(render_name.rsplit(".", 1)[-1].lower(), "image/png")
    reference = f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()
    image = capture(payload.image)
    try:
        differences = fidelity.describe(screen["name"], reference, image or "")
    except Exception as exc:  # noqa: BLE001
        raise model_error(exc) from exc
    return {"differences": differences}
