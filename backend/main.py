"""HTTP API of ProtoLab, and the compiled interface (frontend/dist) served from the same process."""
from __future__ import annotations

import asyncio
import io
import json
import re
import zipfile
import unicodedata
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import chat_editor
import folder_sort
import fonts
import link_ideas
import project_store as store
from data_import import DataError, edited_records, read_data_file
from ai_enrichment import KINDS, analyze_context, enrich_screen
from app_info import APP_ID, APP_NAME, VERSION
from app_paths import frontend_dist_dir
from export_html import PlayerMissing, build_html
import export_react
from mapline_reader import MaplineError, count_screens, linked_cards, read_mapline
from library_reader import LibraryError, add_files, library_summary, merged_components, merged_tokens, read_library, remove_file, theme_from
from openai_client import ModelAnswerError, get_missing_settings, get_model_name, is_custom_configured, vision_enabled
import removals
import compose_api
import screen_homes
import lost_values
import recreated
import reimport_choice
import screen_match
import react_writer
import screen_writer
import securite
import tree as tree_ops
import components as component_ops
import layout as layout_ops
from prototype_builder import Assembly, _chosen_mapline, assemble, build_model, figma_summary, spec_title
from settings_api import router as settings_router
from figma_reader import iter_nodes
from comments_api import router as comments_router
from user_tests_api import router as user_tests_router

FRONTEND_DIST = frontend_dist_dir()

app = FastAPI(title="ProtoLab API", version=VERSION)
app.include_router(settings_router)
app.include_router(user_tests_router)
app.include_router(comments_router)
app.include_router(compose_api.router)

# The changes « Annuler » can take back, named for the user.
UNDOABLE = [
    ("PUT", r"/tree/place$", "Maquette rangée"), ("POST", r"/tree/suggestions$", "Maquettes rangées selon les suggestions"),
    ("POST", r"/tree/cards$", "Carte ajoutée"), ("PATCH", r"/tree/cards/[^/]+$", "Carte modifiée"), ("DELETE", r"/tree/cards/[^/]+$", "Carte supprimée"),
    ("PUT", r"/tree/states/[^/]+$", "État renommé"), ("POST", r"/tree$", "Plan créé"), ("DELETE", r"/tree$", "Plan supprimé"),
    ("PATCH", r"/components/[^/]+$", "Composant modifié"), ("PUT", r"/autowire$", "Liens automatiques modifiés"),
    ("PUT", r"/screens/[^/]+$", "Écran modifié"), ("PUT", r"/start$", "Écran de départ changé"),
    ("POST", r"/screens/[^/]+/links$", "Lien modifié"), ("POST", r"/screens/[^/]+/behaviors$", "Interaction modifiée"),
    ("DELETE", r"/screens/[^/]+/behaviors/.+$", "Interaction retirée"), ("DELETE", r"/screens/[^/]+/behaviors$", "Interactions de l’écran retirées"),
    ("POST", r"/screens/[^/]+/chat$", "Modification par le chat"), ("POST", r"/chat/[^/]+/undo$", "Demande au chat annulée"), ("POST", r"/screens/[^/]+/enrich$", "Écran rendu interactif"),
    ("POST", r"/link-ideas$", "Liens ajoutés"),
    ("PUT", r"/profiles$", "Profils modifiés"), ("PUT", r"/layout/[^/]+$", "Mise en page modifiée"), ("DELETE", r"/layout/[^/]+$", "Mise en page remise comme dans Figma"),
    ("POST", r"/data$", "Données importées"), ("PUT", r"/data/[^/]+/labels$", "Données renommées"), ("POST", r"/data/generate$", "Données générées"), ("DELETE", r"/data/[^/]+$", "Données retirées"), ("POST", r"/analyze$", "Analyse du contexte"),
    ("POST", r"/free-screens$", "Écran libre créé"), ("PUT", r"/free-screens/[^/]+$", "Écran libre modifié"), ("PUT", r"/added/[^/]+$", "Blocs de l’écran modifiés"), ("PUT", r"/texts/[^/]+$", "Texte modifié"), ("PUT", r"/editable/[^/]+$", "Champ modifié"), ("DELETE", r"/free-screens/[^/]+$", "Écran libre supprimé"),
    ("PUT", r"/react/links/[^/]+$", "Composant relié à React"), ("DELETE", r"/react/links/[^/]+$", "Lien avec React retiré"),
    ("PUT", r"/variables$", "Variables modifiées"), ("PUT", r"/settings$", "Réglage du prototype modifié"),
    ("DELETE", r"/figma/[^/]+$", "Maquettes Figma retirées"), ("DELETE", r"/images$", "Images retirées"), ("DELETE", r"/fonts/[^/]+$", "Police retirée"), ("DELETE", r"/mapline$", "Arborescence Mapline retirée"),
    ("DELETE", r"/context$", "Document de contexte retiré"), ("DELETE", r"/specs/[^/]+$", "Spec retirée"),
    ("DELETE", r"/library/files/[^/]+$", "Fichier de bibliothèque retiré"), ("DELETE", r"/library$", "Bibliothèque retirée"),
    ("DELETE", r"/react/files$", "Fichier React retiré"),
]
PROJECT_PATH = re.compile(r"^/api/projects/[a-z0-9_-]+(/.*)$")


PROJECT_LOCKS: dict[str, asyncio.Lock] = {}


@app.middleware("http")
async def name_the_change(request, call_next):
    """Names the change a request makes, so that its save can be undone. The changes of one
    project are made one after the other: two quick clicks never overwrite each other."""
    label = None
    match = PROJECT_PATH.match(request.url.path)
    changing = request.method in ("POST", "PUT", "PATCH", "DELETE")
    if match and changing:
        label = next((name for method, pattern, name in UNDOABLE if method == request.method and re.search(pattern, match.group(1))), None)
    token = store.CHANGE.set({"label": label} if label else None)
    try:
        if match and changing:
            project_id = request.url.path.split("/")[3]
            async with PROJECT_LOCKS.setdefault(project_id, asyncio.Lock()):
                return await call_next(request)
        return await call_next(request)
    finally:
        store.CHANGE.reset(token)


# Added last, so it runs first: a request refused here never reaches the project.
securite.proteger(app, APP_NAME)


# --- Helpers ---------------------------------------------------------------------------


def _project(project_id: str) -> dict[str, Any]:
    try:
        return store.load_project(project_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Projet introuvable.") from exc


MAX_UPLOAD = 300 * 1024 * 1024
MAX_ZIP_ENTRY = 50 * 1024 * 1024
MAX_ZIP_TOTAL = 500 * 1024 * 1024


def _read_bytes(file: UploadFile) -> bytes:
    """An uploaded file, refused beyond 300 Mo (a Figma export of a whole project stays far below)."""
    raw = file.file.read(MAX_UPLOAD + 1)
    if len(raw) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail=f"« {file.filename} » est trop lourd (300 Mo au plus).")
    return raw


def _zip_entries(archive: zipfile.ZipFile, errors: list[dict[str, str]], name: str) -> list[zipfile.ZipInfo]:
    """The entries of an archive that can be read safely: none over 50 Mo once unpacked, 500 Mo in all
    (an archive made to explode in memory is stopped)."""
    entries, total = [], 0
    for info in archive.infolist():
        if info.file_size > MAX_ZIP_ENTRY:
            errors.append({"file": f"{name} › {info.filename}", "message": "fichier trop lourd une fois décompressé (50 Mo au plus)"})
            continue
        total += info.file_size
        if total > MAX_ZIP_TOTAL:
            errors.append({"file": name, "message": "archive trop lourde une fois décompressée (500 Mo au plus)"})
            break
        entries.append(info)
    return entries


def _read_upload(file: UploadFile) -> str:
    raw = _read_bytes(file)
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("latin-1")


def _read_json_upload(file: UploadFile) -> Any:
    try:
        return json.loads(_read_upload(file))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"« {file.filename} » n’est pas un JSON valide ({exc}).") from exc


def _assembly(project: dict[str, Any]) -> Assembly:
    context = store.read_text(project["id"], "context.md") if project.get("context") else None
    return assemble(project, context, store.read_specs(project), store.read_figma_files(project), store.load_global_library(),
                    store.read_mapline(project), store.read_react(project))


def _save_screens(project: dict[str, Any]) -> None:
    """Saves a change that can give other ids to the screens: what was set on each mockup follows it."""
    screen_homes.settle(project, _assembly(project).screens)
    store.save_project(project)


def _require_llm() -> None:
    if not is_custom_configured():
        raise HTTPException(
            status_code=503,
            detail=f"Paramètres de connexion incomplets : {', '.join(get_missing_settings())}. Renseignez-les dans Paramètres.",
        )


def _model_error(exc: Exception) -> HTTPException:
    if isinstance(exc, ModelAnswerError):
        return HTTPException(status_code=502, detail=f"Réponse du modèle inexploitable : {exc}")
    name = type(exc).__name__
    if "Timeout" in name:
        return HTTPException(status_code=504, detail="Le modèle n’a pas répondu à temps. Réessayez, ou augmentez le délai dans Paramètres.")
    return HTTPException(status_code=502, detail=f"Échec de l’appel au modèle : {exc}")


def _safe_filename(title: str, fallback: str) -> str:
    ascii_title = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^A-Za-z0-9]+", "-", ascii_title).strip("-").lower()[:60] or fallback


def _overview(project: dict[str, Any]) -> dict[str, Any]:
    result = _assembly(project)
    context = None
    if project.get("context"):
        document = result.context
        context = {
            **project["context"],
            "title": document.title if document else "",
            "sections": [section.title for section in document.sections if section.title and section.level <= 2] if document else [],
            "diagrams": len(document.mermaid) if document else 0,
            "screens": len(result.structure["screens"]),
            "modules": len([m for m in result.structure["modules"] if m["id"] != "_autres"]),
            "error": result.mermaid_error,
        }
    assigned = {screen["spec"]: screen["name"] for screen in result.screens if screen["spec"]}
    global_library = store.load_global_library()
    return {
        "id": project["id"],
        "name": project["name"],
        "updated_at": project.get("updated_at"),
        "context": context,
        "specs": [{**spec, "screen": assigned.get(spec["id"])} for spec in project.get("specs") or []],
        "figma": figma_summary(result) if result.files else None,
        "library": {**library_summary(project.get("library"), [global_library]), "inventory": result.inventory.get("counts")} if project.get("library") else None,
        "global_library": library_summary(global_library) if global_library else None,
        "analysis": _analysis_summary(project),
        "direct": bool(project.get("direct")),
        "versions": project.get("versions") or [],
        "figma_previous": (project.get("figma_previous") or {}).get("at"),
        "mapline": _mapline_summary(project, result),
        "images": _images_summary(project, result),
        "fonts": [{key: item[key] for key in ("id", "family", "weight", "style")} for item in project.get("fonts") or []],
        "profiles": project.get("profiles") or [],
        "suggested_profiles": [item.get("name", "") for item in (project.get("analysis") or {}).get("profiles") or []
                               if item.get("name") and item.get("name") not in {p["name"] for p in project.get("profiles") or []}],
    }


def _images_summary(project: dict[str, Any], result: Assembly) -> dict[str, Any]:
    images = project.get("images") or {}
    fills = images.get("fills") or {}
    used = {(node.get("image") or {}).get("ref") for root in result.roots.values() for node in iter_nodes(root) if isinstance(node.get("image"), dict)}
    used.discard("")
    used.discard(None)
    renders = images.get("renders") or {}
    return {
        "fills": len(fills),
        "renders": sum(1 for frame_id in renders if frame_id in result.frames),
        "used": len(used),
        "missing": sorted(ref for ref in used if ref not in fills)[:50],
        "missing_count": sum(1 for ref in used if ref not in fills),
    }


def _mapline_summary(project: dict[str, Any], result: Assembly) -> dict[str, Any] | None:
    choice = project.get("mapline")
    data = store.read_mapline(project) if choice else None
    if not choice or not data:
        return None
    sitemaps = data.get("sitemaps") or []
    current = next((item for item in sitemaps if item["id"] == choice.get("sitemap_id")), sitemaps[0] if sitemaps else None)
    planned = [screen for screen in result.screens if screen.get("mapline")]
    return {
        "name": choice.get("name", ""),
        "imported_at": choice.get("imported_at", ""),
        "title": data.get("title", ""),
        "sitemap_id": current["id"] if current else None,
        "sitemaps": [{"id": item["id"], "name": item["name"], "screens": count_screens(item["sitemap"])} for item in sitemaps],
        "flows": [{"id": item["id"], "name": item["name"], "linked": linked_cards(current["sitemap"], item["id"]) if current else 0,
                   "used": item["id"] in (choice.get("flows") or [])} for item in data.get("flows") or []],
        "screens": len(planned),
        "with_mockup": sum(1 for screen in planned if screen["frame"]),
        "missing_extras": len(result.missing_extras),
        "outside": sum(1 for screen in result.screens if screen["kind"] == "figma_only" and not screen["excluded"]),
    }


def _analysis_summary(project: dict[str, Any]) -> dict[str, Any] | None:
    analysis = project.get("analysis")
    if not analysis:
        return None
    return {
        "at": analysis.get("at"),
        "entities": [{"name": e["name"], "label": e["label"], "fields": len(e["fields"]), "records": len((analysis.get("seed") or {}).get(e["name"]) or [])} for e in analysis.get("entities") or []],
        "profiles": analysis.get("profiles") or [],
        "warnings": analysis.get("warnings") or [],
    }


# --- Portal contract and settings ---------------------------------------------------------


@app.get("/health")
def portal_health() -> dict[str, str]:
    """Portal contract: answers as soon as the server is up, whatever the AI settings."""
    return {"status": "ok", "app": APP_ID, "name": APP_NAME, "version": VERSION}


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"configured": is_custom_configured(), "missing": get_missing_settings(), "model": get_model_name(), "version": VERSION,
            "vision": vision_enabled()}


# --- Projects ------------------------------------------------------------------------------


class ProjectPayload(BaseModel):
    name: str = ""
    # Mode direct: fields, buttons and data read in Figma; the import is ready to test.
    direct: bool | None = None


@app.get("/api/projects")
def projects() -> list[dict[str, Any]]:
    return store.list_projects()


@app.post("/api/projects")
def create_project(payload: ProjectPayload) -> dict[str, Any]:
    return _overview(store.create_project(payload.name))


@app.get("/api/projects/{project_id}")
def project_overview(project_id: str) -> dict[str, Any]:
    project = _project(project_id)
    homes = project.get("homes")
    if screen_homes.settle(project, _assembly(project).screens) or project["homes"] != (homes or {}):
        # A project from before the homes: the links it had lost are found again when it opens.
        store.save_project(project)
    return _overview(project)


@app.patch("/api/projects/{project_id}")
def rename_project(project_id: str, payload: ProjectPayload) -> dict[str, Any]:
    project = _project(project_id)
    project["name"] = payload.name.strip() or project["name"]
    if payload.direct is not None:
        project["direct"] = payload.direct
    store.save_project(project)
    return _overview(project)


@app.delete("/api/projects/{project_id}")
def delete_project(project_id: str) -> dict[str, bool]:
    try:
        store.delete_project(project_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Projet introuvable.") from exc
    return {"ok": True}


# --- Sources ---------------------------------------------------------------------------------


@app.post("/api/projects/{project_id}/context")
def upload_context(project_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    project = _project(project_id)
    markdown = _read_upload(file)
    if not markdown.strip():
        raise HTTPException(status_code=422, detail="Le document de contexte est vide.")
    store.write_text(project_id, "context.md", markdown)
    project["context"] = {"name": file.filename or "contexte.md", "imported_at": store.now()}
    _save_screens(project)
    return _overview(project)


@app.delete("/api/projects/{project_id}/context")
def delete_context(project_id: str) -> dict[str, Any]:
    project = _project(project_id)
    removals.take_away(project, "context")
    _save_screens(project)
    return _overview(project)


@app.post("/api/projects/{project_id}/specs")
def upload_spec(project_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    project = _project(project_id)
    markdown = _read_upload(file)
    name = file.filename or "spec.md"
    existing = next((spec for spec in project["specs"] if spec["name"] == name), None)
    spec = existing or {"id": store.new_id(), "name": name}
    spec.update({"title": spec_title(markdown, name.rsplit(".", 1)[0]), "imported_at": store.now()})
    store.write_text(project_id, f"specs/{spec['id']}.md", markdown)
    if not existing:
        project["specs"].append(spec)
    store.save_project(project)
    return _overview(project)


@app.delete("/api/projects/{project_id}/specs/{spec_id}")
def delete_spec(project_id: str, spec_id: str) -> dict[str, Any]:
    project = _project(project_id)
    removals.take_away(project, "spec", spec_id)
    store.save_project(project)
    return _overview(project)


@app.post("/api/folder/sort")
def sort_folder(files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """What each file of a dropped folder is, so that the app imports it at the right place."""
    out = []
    for upload in files:
        name = (upload.filename or "fichier").replace("\\", "/")
        kinds, message = folder_sort.kinds_of(name, _read_bytes(upload), lambda archive, label=name: _zip_entries(archive, [], label))
        out.append({"kinds": kinds, "message": message})
    return {"files": out}


def _unzipped(files: list[UploadFile]) -> list[UploadFile]:
    """The exports of screens, those of a zip taken out of it."""
    out = []
    for upload in files:
        name = (upload.filename or "").replace("\\", "/")
        if not name.lower().endswith(".zip"):
            out.append(upload)
            continue
        try:
            with zipfile.ZipFile(io.BytesIO(_read_bytes(upload))) as archive:
                for info in _zip_entries(archive, [], name):
                    if info.is_dir() or not info.filename.lower().endswith(".json") or "__MACOSX" in info.filename:
                        continue
                    raw = archive.read(info)
                    if folder_sort.kinds_of(info.filename, raw)[0] == ["figma"]:
                        out.append(UploadFile(io.BytesIO(raw), filename=info.filename))
        except zipfile.BadZipFile as exc:
            raise HTTPException(status_code=422, detail=f"« {name} » : archive illisible.") from exc
    return out


def _follow_name(files: list[dict[str, Any]], export_name: str) -> None:
    """A screen renamed in Figma replaces its earlier version, and keeps its place among the others."""
    if not export_name.startswith("Figma › ") or any(meta["name"] == export_name for meta in files):
        return
    ending = export_name.rsplit(" · ", 1)[-1]
    for meta in files:
        if meta["name"].startswith("Figma › ") and meta["name"].rsplit(" · ", 1)[-1] == ending:
            meta["name"] = export_name
            return


def _recognised(project: dict[str, Any], uploads: list[UploadFile], current: dict[str, dict[str, Any]]) -> tuple[list[Any], dict[str, str]]:
    """The exports read (None: not JSON), where what was drawn again in Figma has the id it had, and
    those ids (new → in the project)."""
    payloads: list[Any] = []
    for upload in uploads:
        try:
            payloads.append(json.loads(_read_upload(upload)))
            lost_values.restore(payloads[-1])
        except ValueError:
            payloads.append(None)
    same = recreated.recognise(current, [part for payload in payloads if payload is not None for _, part in _split_export("", payload)], project.get("figma_same")) if current else {}
    return [recreated.renamed(payload, same) if same and payload is not None else payload for payload in payloads], same


@app.post("/api/projects/{project_id}/figma/preview")
def preview_figma(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """What importing these exports would change, without importing them."""
    from figma_reader import FigmaError, default_page_id, list_pages, load_figma
    from reimport import compare

    project = _project(project_id)
    current = store.read_figma_files(project)
    after = list(current)
    errors = []
    files = _unzipped(files)
    payloads, same = _recognised(project, files, reimport_choice.current_frames(current))
    for index, upload in enumerate(files):
        name = (upload.filename or "maquette.json").replace("\\", "/")
        try:
            if payloads[index] is None:
                raise ValueError
            exports = _split_export(name, payloads[index])
            for part, (export_name, payload) in enumerate(exports):
                pages = list_pages(load_figma(payload))
                if isinstance(payload, dict):
                    payload = {key: value for key, value in payload.items() if key not in ("images", "renders")}
                frames = set(reimport_choice.frames_of(payload))
                # Screens kept from an earlier export: the new one takes over.
                after = [(meta, kept) for meta, kept in after if not _kept_frame(meta) in frames]
                _follow_name([meta for meta, _ in after], export_name)
                position = next((i for i, (meta, _) in enumerate(after) if meta["name"] == export_name), None)
                meta = {**(after[position][0] if position is not None else {"id": f"preview{index}-{part}", "name": export_name}), "page_id": default_page_id(pages)}
                if position is None:
                    after.append((meta, payload))
                else:
                    after[position] = (meta, payload)
        except ValueError as exc:
            errors.append({"file": name, "message": str(exc) if isinstance(exc, FigmaError) else "JSON invalide"})
    if errors and len(errors) == len(files):
        raise HTTPException(status_code=422, detail="; ".join(f"{error['file']} : {error['message']}" for error in errors[:5]))
    global_library = store.load_global_library()
    context = store.read_text(project["id"], "context.md") if project.get("context") else None
    before_result = _assembly(project)
    after_result = assemble(project, context, store.read_specs(project), after, global_library, store.read_mapline(project), store.read_react(project))
    diff = compare(project, before_result, after_result, build_model(project, before_result, global_library), build_model(project, after_result, global_library),
                   reimport_choice.current_frames(current), reimport_choice.current_frames(after), set(same.values()))
    if project.get("tree"):
        suggestions = tree_ops.suggestions(project["tree"], after_result.frames)
        names = {card["id"]: card["name"] for card in project["tree"].get("cards") or []}
        for item in diff["added"]:
            proposal = suggestions.get(item["frame"])
            item["suggestion"] = f"{names.get(proposal['card'])}{' (état)' if proposal['role'] == 'state' else ''}" if proposal else None
    return {**diff, "errors": errors, "first_import": not current}


def _add_figma_export(project: dict[str, Any], name: str, payload: Any) -> str | None:
    """Stores one Figma export in the project (the caller saves it). Returns why it was refused, or None."""
    from figma_reader import FigmaError, default_page_id, list_pages, load_figma

    try:
        pages = list_pages(load_figma(payload))
    except ValueError as exc:
        return str(exc) if isinstance(exc, FigmaError) else "JSON invalide"
    if not any(page["frames"] for page in pages):
        return "aucun écran trouvé : exportez un écran, ou la page qui contient les écrans"
    metas = store.figma_files(project)
    existing = next((meta for meta in metas if meta["name"] == name), None)
    meta = existing or {"id": store.new_id(), "name": name}
    meta.update({"imported_at": store.now(), "page_id": default_page_id(pages)})
    _embedded_images(project, payload)
    import figma_data

    figma_data.store_variables(project, payload)
    if isinstance(payload, dict):
        payload = {key: value for key, value in payload.items() if key not in ("images", "renders", "variables")}
    store.write_figma_file(project["id"], meta["id"], payload)
    if not existing:
        metas.append(meta)
    return None


# Screens exported by the Figma plugin « Proto Export » (figma-plugin/), current and earlier format.
PLUGIN_FORMATS = ("figma-rest-export", "protolab-figma-plugin")


def _split_export(name: str, payload: Any) -> list[tuple[str, Any]]:
    """The exports a file brings: one per screen for the plugin's (sending a screen again replaces
    only that one), else the file itself."""
    if not (isinstance(payload, dict) and payload.get("format") in PLUGIN_FORMATS and isinstance(payload.get("nodes"), dict)):
        return [(name, payload)]
    parts = []
    for node_id, entry in payload["nodes"].items():
        document = entry.get("document") if isinstance(entry, dict) else None
        screen = str((document or {}).get("name") or node_id).replace("/", "-")[:80]
        parts.append((f"Figma › {screen} · {node_id}.json", {"name": payload.get("name"), "nodes": {str(node_id): entry}}))
    return parts


def _kept_frame(meta: dict[str, Any]) -> str | None:
    """The screen a « Gardé › … » export holds."""
    if not meta["name"].startswith(reimport_choice.KEPT_PREFIX):
        return None
    return meta["name"].rsplit(" · ", 1)[-1].removesuffix(".json")


def _refusals(raw: str) -> dict[str, dict[str, str] | str]:
    """What the user left out: screen id → "all", or the refused changes with their print."""
    try:
        data = json.loads(raw) if raw else {}
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Choix du réimport illisibles.") from exc
    valid = isinstance(data, dict) and all(
        value == "all" or (isinstance(value, dict) and all(isinstance(item, str) for item in value.values())) for value in data.values())
    if not valid:
        raise HTTPException(status_code=422, detail="Choix du réimport illisibles.")
    return data


@app.post("/api/projects/{project_id}/figma")
def upload_figma(project_id: str, files: list[UploadFile] = File(...), refused: str = Form("")) -> dict[str, Any]:
    """Adds Figma exports: one screen, several, or a page per file. A file imported again under the
    same name replaces the previous one; a frame found again replaces its earlier version. « refused »
    holds the changes left out in the dialog of the reimport (see reimport_choice.py)."""
    project = _project(project_id)
    refusals = _refusals(refused)
    current = reimport_choice.current_frames(store.read_figma_files(project))
    store.backup_figma(project)
    choices = {frame: value if value == "all" else list(value) for frame, value in refusals.items()}
    skipped = 0
    errors: list[dict[str, str]] = []
    added = 0
    uploads = _unzipped(files)
    payloads, same = _recognised(project, uploads, current)
    if same:
        project["figma_same"] = {**(project.get("figma_same") or {}), **same}
    for upload, payload in zip(uploads, payloads):
        name = (upload.filename or "maquette.json").replace("\\", "/")
        if payload is None:
            errors.append({"file": name, "message": "JSON invalide"})
            continue
        from_plugin = isinstance(payload, dict) and payload.get("format") in PLUGIN_FORMATS and isinstance(payload.get("nodes"), dict)
        if from_plugin:
            # One export per screen: all are shown, and sending a screen again replaces only that one.
            import figma_data

            _embedded_images(project, {key: payload.get(key) for key in ("images", "renders")})
            figma_data.store_variables(project, payload)
            flows = [str(item.get("screenId")) for item in payload.get("flows") or [] if isinstance(item, dict) and item.get("screenId")]
            if flows:
                project["figma_flows"] = flows
            sent = left_out = 0
            for export_name, part in _split_export(name, payload):
                chosen = reimport_choice.choose(part, current, choices) if choices else part
                _follow_name(store.figma_files(project), export_name)
                message = _add_figma_export(project, export_name, chosen) if chosen else None
                left_out += chosen is None
                if message:
                    errors.append({"file": f"{name} › {export_name}", "message": message})
                elif chosen:
                    sent += 1
            skipped += left_out
            if not sent and not left_out:
                continue
        else:
            if choices:
                try:
                    chosen = reimport_choice.choose(payload, current, choices)
                except ValueError:
                    chosen = payload  # refused below, with its reason
                if chosen is None:
                    skipped += 1
                    continue
                payload = chosen
            message = _add_figma_export(project, name, payload)
            if message:
                errors.append({"file": name, "message": message})
                continue
        added += 1
        if from_plugin and not project.get("figma_source"):
            # A first export of the Proto Export plugin: the project goes to the direct mode (fields,
            # buttons and data read in the mockups; ready to test). It can be turned off in « Données ».
            source = payload.get("source") if isinstance(payload.get("source"), dict) else {}
            project["figma_source"] = {"file_key": source.get("fileKey"), "file_name": str(source.get("fileName") or "")}
            project["direct"] = True
    if not added and errors:
        raise HTTPException(status_code=422, detail="; ".join(f"{error['file']} : {error['message']}" for error in errors[:5]))
    # Gone from Figma but kept: each in an export of its own, until Figma brings it back.
    present = reimport_choice.current_frames([(meta, payload) for meta, payload in store.read_figma_files(project) if not _kept_frame(meta)])
    for meta in [meta for meta in store.figma_files(project) if _kept_frame(meta) in present]:
        store.delete_figma_file(project_id, meta["id"])
        project["figma_files"].remove(meta)
    held = {_kept_frame(meta) for meta in store.figma_files(project)}
    for frame_id, value in refusals.items():
        if value == "all" and frame_id in current and frame_id not in present and frame_id not in held:
            _add_figma_export(project, *reimport_choice.kept_export(frame_id, current[frame_id]))
    # Remembered: offered again unticked as long as Figma brings the same thing.
    project["figma_refused"] = {**(project.get("figma_refused") or {}), **{frame: value for frame, value in refusals.items() if isinstance(value, dict)}}
    _save_screens(project)
    return {**_overview(project), "imported": added, "import_errors": errors}


@app.post("/api/projects/{project_id}/figma/revert")
def revert_figma(project_id: str) -> dict[str, Any]:
    """The mockups as they were before the last import (and back again)."""
    project = _project(project_id)
    if not store.swap_figma(project):
        raise HTTPException(status_code=409, detail="Aucun réimport à annuler.")
    _save_screens(project)
    return _overview(project)


def _positions(project: dict[str, Any]) -> dict[str, dict[str, float]]:
    """Screen id → where its mockup is on the Figma page."""
    from figma_reader import _box

    frames = reimport_choice.current_frames(store.read_figma_files(project))
    return {screen["id"]: _box(frames[screen["frame"]]["frame"]) for screen in _assembly(project).screens if screen.get("frame") in frames}


@app.get("/api/projects/{project_id}/link-ideas")
def get_link_ideas(project_id: str) -> dict[str, Any]:
    """The links that could be made, read in the mockups: offered, never made alone."""
    project = _project(project_id)
    model = build_model(project, _assembly(project), store.load_global_library())
    return {"ideas": link_ideas.ideas(model, _positions(project))}


class LinkIdea(BaseModel):
    screen: str
    node: str
    target: str


class LinkIdeas(BaseModel):
    links: list[LinkIdea]


@app.post("/api/projects/{project_id}/link-ideas")
def accept_link_ideas(project_id: str, payload: LinkIdeas) -> dict[str, int]:
    project = _project(project_id)
    model = build_model(project, _assembly(project), store.load_global_library())
    count = link_ideas.accept(project, model, [item.model_dump() for item in payload.links])
    if count:
        store.save_project(project)
    return {"linked": count}


class PagePayload(BaseModel):
    page_id: str


@app.put("/api/projects/{project_id}/figma/{file_id}/page")
def choose_page(project_id: str, file_id: str, payload: PagePayload) -> dict[str, Any]:
    project = _project(project_id)
    meta = next((meta for meta in store.figma_files(project) if meta["id"] == file_id), None)
    if meta is None:
        raise HTTPException(status_code=404, detail="Export Figma introuvable.")
    meta["page_id"] = payload.page_id
    _save_screens(project)
    return _overview(project)


@app.delete("/api/projects/{project_id}/figma/{file_id}")
def delete_figma(project_id: str, file_id: str) -> dict[str, Any]:
    project = _project(project_id)
    if any(meta["id"] == file_id for meta in store.figma_files(project)):
        removals.take_away(project, "figma", file_id)
        _save_screens(project)
    return _overview(project)


FRAME_ID = re.compile(r"^I?\d+[:_-]\d+(?:;\d+[:_-]\d+)*$")
IMAGE_EXTENSIONS = tuple(f".{ext}" for ext in store.IMAGE_TYPES)


def _save_image(project: dict[str, Any], stem: str, extension: str, content: bytes, frames: dict[str, str], kind: str | None = None) -> str:
    """An image of the mockup (a fill, named after its Figma image reference) or the render of a
    frame by Figma (named after the frame id, or its name), for the fidelity check."""
    images = project.setdefault("images", {"fills": {}, "renders": {}})
    name = store.image_file_name(stem, extension)
    frame_id = None
    if kind != "fill":
        if FRAME_ID.match(stem):
            frame_id = re.sub(r"(\d+)[_-](\d+)", r"\1:\2", stem)
        else:
            frame_id = frames.get(normalize_name(stem))
        frame_id = (project.get("figma_same") or {}).get(frame_id or "", frame_id)
    if kind == "render" and frame_id is None:
        frame_id = stem
    store.write_image(project["id"], ("render-" if frame_id else "") + name, content)
    if frame_id:
        images["renders"][frame_id] = "render-" + name
        return "render"
    images["fills"][stem] = name
    return "fill"


def normalize_name(text: str) -> str:
    from context_reader import normalize

    return normalize(text)


@app.post("/api/projects/{project_id}/images")
def upload_images(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """Images of the mockup and renders of the frames: image files, or a .zip of them."""
    project = _project(project_id)
    result = _assembly(project)
    frames = {normalize_name(frame["name"]): frame_id for frame_id, frame in result.frames.items()}
    counts = {"fill": 0, "render": 0}
    errors: list[dict[str, str]] = []

    def take(filename: str, content: bytes) -> None:
        base = filename.replace("\\", "/").rsplit("/", 1)[-1]
        if "." not in base or not base.lower().endswith(IMAGE_EXTENSIONS):
            errors.append({"file": base, "message": "pas une image (png, jpg, webp, gif, svg)"})
            return
        if len(content) > 15_000_000:
            errors.append({"file": base, "message": "image trop lourde (15 Mo au plus)"})
            return
        stem, extension = base.rsplit(".", 1)
        counts[_save_image(project, stem, extension, content, frames)] += 1

    for upload in files:
        raw = _read_bytes(upload)
        name = upload.filename or "image.png"
        if name.lower().endswith(".zip"):
            try:
                with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                    for info in _zip_entries(archive, errors, name):
                        if not info.is_dir() and not info.filename.startswith("__MACOSX") and not info.filename.lower().endswith(".json"):
                            take(info.filename, archive.read(info))
            except zipfile.BadZipFile:
                errors.append({"file": name, "message": "archive illisible"})
        else:
            take(name, raw)
    if not counts["fill"] and not counts["render"]:
        raise HTTPException(status_code=422, detail="; ".join(f"{e['file']} : {e['message']}" for e in errors[:5]) or "Aucune image.")
    store.save_project(project)
    return {**_overview(project), "imported": counts["fill"] + counts["render"], "import_errors": errors}


@app.get("/api/projects/{project_id}/images/{name}")
def get_image(project_id: str, name: str) -> FileResponse:
    try:
        path = store.image_path(project_id, name)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Image introuvable.") from exc
    # An SVG can hold a script: opened on its own, it is shown without running anything.
    return FileResponse(path, media_type=store.IMAGE_TYPES.get(name.rsplit(".", 1)[-1].lower(), "image/png"),
                        headers={"Cache-Control": "max-age=3600", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox"})


@app.delete("/api/projects/{project_id}/images")
def delete_images(project_id: str) -> dict[str, Any]:
    project = _project(project_id)
    removals.take_away(project, "images")
    store.save_project(project)
    return _overview(project)


@app.post("/api/projects/{project_id}/fonts")
def upload_fonts(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """The fonts of the mockups that are not on the computer: files, or a .zip of them."""
    project = _project(project_id)
    errors: list[dict[str, str]] = []
    added = 0

    def take(filename: str, content: bytes) -> None:
        nonlocal added
        base = filename.replace("\\", "/").rsplit("/", 1)[-1]
        found = fonts.describe(base, content) if base.lower().endswith(fonts.EXTENSIONS) and len(content) <= 15_000_000 else None
        if not found:
            errors.append({"file": base, "message": "pas une police lisible (.woff2, .woff, .ttf, .otf, 15 Mo au plus)"})
            return
        font_id = store.new_id()
        file = f"{font_id}.{base.rsplit('.', 1)[-1].lower()}"
        store.write_font(project["id"], file, content)
        # The same style again replaces the one before.
        same = lambda item: (item["family"], item["weight"], item["style"]) == (found["family"], found["weight"], found["style"])
        project["fonts"] = [item for item in project.get("fonts") or [] if not same(item)] + [{"id": font_id, "file": file, **found}]
        added += 1

    for upload in files:
        raw = _read_bytes(upload)
        name = upload.filename or "police"
        if name.lower().endswith(".zip"):
            try:
                with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                    for info in _zip_entries(archive, errors, name):
                        if not info.is_dir() and "__MACOSX" not in info.filename and info.filename.lower().endswith(fonts.EXTENSIONS):
                            take(info.filename, archive.read(info))
            except zipfile.BadZipFile:
                errors.append({"file": name, "message": "archive illisible"})
        else:
            take(name, raw)
    if not added:
        raise HTTPException(status_code=422, detail="; ".join(f"{e['file']} : {e['message']}" for e in errors[:5]) or "Aucune police.")
    store.save_project(project)
    return {**_overview(project), "imported": added, "import_errors": errors}


@app.delete("/api/projects/{project_id}/fonts/{font_id}")
def delete_font(project_id: str, font_id: str) -> dict[str, Any]:
    """The file stays in the folder of the project, so that « Annuler » brings the font back."""
    project = _project(project_id)
    project["fonts"] = [item for item in project.get("fonts") or [] if item["id"] != font_id]
    store.save_project(project)
    return _overview(project)


@app.get("/api/projects/{project_id}/fonts/{name}")
def get_font(project_id: str, name: str) -> FileResponse:
    try:
        path = store.font_path(project_id, name)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Police introuvable.") from exc
    return FileResponse(path, media_type=fonts.TYPES[name.rsplit(".", 1)[-1]], headers={"Cache-Control": "max-age=86400"})


@app.get("/api/fonts/{name}")
def get_delivered_font(name: str) -> FileResponse:
    path = fonts.delivered_path(name)
    if path is None or not path.is_file():
        raise HTTPException(status_code=404, detail="Police introuvable.")
    return FileResponse(path, media_type="font/woff2", headers={"Cache-Control": "max-age=86400"})


def _embedded_images(project: dict[str, Any], payload: Any) -> int:
    """Images joined to a Figma export by the script: {"images": {ref: data URL}, "renders": {frame id: data URL}}."""
    import base64

    if not isinstance(payload, dict):
        return 0
    count = 0
    for key, kind in (("images", "fill"), ("renders", "render")):
        entries = payload.get(key)
        if not isinstance(entries, dict):
            continue
        for ref, url in entries.items():
            match = re.match(r"^data:image/(png|jpeg|webp|gif|svg\+xml);base64,(.+)$", str(url), re.S)
            if not match:
                continue
            extension = {"jpeg": "jpg", "svg+xml": "svg"}.get(match.group(1), match.group(1))
            try:
                content = base64.b64decode(match.group(2))
            except ValueError:
                continue
            _save_image(project, re.sub(r"[^A-Za-z0-9:;_-]", "-", str(ref))[:120], extension, content, {}, kind)
            count += 1
    return count


@app.post("/api/projects/{project_id}/mapline")
def upload_mapline(project_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    """The Mapline project: its sitemap gives the screens to make; its flows, when chosen, the path."""
    project = _project(project_id)
    try:
        data = read_mapline(_read_json_upload(file))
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
    _save_screens(project)
    return _overview(project)


class MaplineChoice(BaseModel):
    sitemap_id: str | None = None
    flows: list[str] | None = None


@app.put("/api/projects/{project_id}/mapline")
def choose_mapline(project_id: str, payload: MaplineChoice) -> dict[str, Any]:
    project = _project(project_id)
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
    _save_screens(project)
    return _overview(project)


@app.delete("/api/projects/{project_id}/mapline")
def delete_mapline(project_id: str) -> dict[str, Any]:
    project = _project(project_id)
    removals.take_away(project, "mapline")
    _save_screens(project)
    return _overview(project)


def _read_library_files(files: list[UploadFile]) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    """Every library file of the upload (a .zip counts for all the .json it holds). A file that is
    not recognised is reported and skipped: the others are imported."""
    imported: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []

    def take(name: str, raw: bytes) -> None:
        try:
            payload = json.loads(raw.decode("utf-8-sig"))
        except (UnicodeDecodeError, ValueError):
            errors.append({"file": name, "message": "JSON invalide"})
            return
        try:
            imported.append(read_library(payload, name))
        except LibraryError as exc:
            errors.append({"file": name, "message": str(exc)})

    for upload in files:
        name = (upload.filename or "bibliotheque.json").replace("\\", "/")
        raw = _read_bytes(upload)
        if name.lower().endswith(".zip"):
            try:
                with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                    for entry in _zip_entries(archive, errors, name):
                        entry_name = entry.filename
                        if entry.is_dir() or not entry_name.lower().endswith(".json") or "__MACOSX" in entry_name or entry_name.rsplit("/", 1)[-1].startswith("."):
                            continue
                        take(entry_name, archive.read(entry))
            except zipfile.BadZipFile:
                errors.append({"file": name, "message": "archive zip illisible"})
        else:
            take(name, raw)
    if not imported and errors:
        detail = "; ".join(f"{error['file']} : {error['message']}" for error in errors[:5])
        raise HTTPException(status_code=422, detail=f"Aucun fichier importé. {detail}")
    return imported, errors


def _global_view(library: dict[str, Any] | None) -> dict[str, Any] | None:
    if not library:
        return None
    tokens, _ = merged_tokens([library])
    return {
        **library_summary(library),
        "components_list": [{"name": c.get("set") or c.get("name", ""), "key": c.get("key", "")} for c in merged_components(library)][:500],
        "tokens_list": tokens[:800],
    }


@app.post("/api/projects/{project_id}/library")
def upload_project_library(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    project = _project(project_id)
    imported, errors = _read_library_files(files)
    project["library"] = add_files(project.get("library"), imported, store.now())
    store.save_project(project)
    return {**_overview(project), "imported": len(imported), "import_errors": errors}


@app.delete("/api/projects/{project_id}/library/files/{file_id}")
def delete_project_library_file(project_id: str, file_id: str) -> dict[str, Any]:
    project = _project(project_id)
    removals.take_away(project, "library_file", file_id)
    store.save_project(project)
    return _overview(project)


@app.delete("/api/projects/{project_id}/library")
def delete_project_library(project_id: str) -> dict[str, Any]:
    project = _project(project_id)
    removals.take_away(project, "library")
    store.save_project(project)
    return _overview(project)


# --- Global library ----------------------------------------------------------------------------


@app.get("/api/libraries/global")
def global_library() -> dict[str, Any] | None:
    return _global_view(store.load_global_library())


@app.post("/api/libraries/global")
def upload_global_library(files: list[UploadFile] = File(...)) -> dict[str, Any]:
    imported, errors = _read_library_files(files)
    library = add_files(store.load_global_library(), imported, store.now())
    store.save_global_library(library)
    return {"library": _global_view(library), "imported": len(imported), "import_errors": errors}


@app.delete("/api/libraries/global/files/{file_id}")
def delete_global_library_file(file_id: str) -> dict[str, Any] | None:
    library = remove_file(store.load_global_library(), file_id)
    store.save_global_library(library)
    return _global_view(library)


@app.delete("/api/libraries/global")
def delete_global_library() -> None:
    store.save_global_library(None)


# --- Undo / redo, and the wiring by the tree -------------------------------------------------------


@app.get("/api/projects/{project_id}/history")
def get_history(project_id: str) -> dict[str, Any]:
    _project(project_id)
    return store.history(project_id)


class UndoPayload(BaseModel):
    # The change to undo, as « last » of the history named it: refused when another came after.
    expected: str | None = None


@app.post("/api/projects/{project_id}/undo")
def undo_change(project_id: str, payload: UndoPayload | None = None) -> dict[str, Any]:
    _project(project_id)
    if payload and payload.expected and store.history(project_id)["last"] != payload.expected:
        raise HTTPException(status_code=409, detail="D’autres changements ont été faits depuis : passez par « Annuler », en haut de l’éditeur.")
    label = store.step_history(project_id, backwards=True)
    if label is None:
        raise HTTPException(status_code=409, detail="Rien à annuler.")
    _save_screens(_project(project_id))
    return {"label": label, **store.history(project_id)}


@app.post("/api/projects/{project_id}/redo")
def redo_change(project_id: str) -> dict[str, Any]:
    _project(project_id)
    label = store.step_history(project_id, backwards=False)
    if label is None:
        raise HTTPException(status_code=409, detail="Rien à rétablir.")
    _save_screens(_project(project_id))
    return {"label": label, **store.history(project_id)}


def _autowire_view(project: dict[str, Any]) -> dict[str, Any]:
    from prototype_builder import autowire_rules

    model = build_model(project, _assembly(project), store.load_global_library())
    counts = {"children": 0, "back": 0, "next": 0}
    for screen in model["screens"]:
        for node in iter_nodes(screen.get("root") or {}):
            nav = node.get("nav") or {}
            if nav.get("from_flow"):
                kind = nav.get("rule") or "children"
                counts[kind] = counts.get(kind, 0) + 1
    return {"rules": autowire_rules(project), "counts": counts, "total": sum(counts.values())}


@app.get("/api/projects/{project_id}/autowire")
def get_autowire(project_id: str) -> dict[str, Any]:
    return _autowire_view(_project(project_id))


class AutowirePayload(BaseModel):
    children: bool | None = None
    back: bool | None = None
    next: bool | None = None


@app.put("/api/projects/{project_id}/autowire")
def set_autowire(project_id: str, payload: AutowirePayload) -> dict[str, Any]:
    project = _project(project_id)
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


@app.get("/api/projects/{project_id}/settings")
def get_settings(project_id: str) -> dict[str, Any]:
    project = _project(project_id)
    return {"settings": _settings(project), "variables": project.get("variables") or []}


@app.put("/api/projects/{project_id}/settings")
def put_settings(project_id: str, payload: SettingsPayload) -> dict[str, Any]:
    project = _project(project_id)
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


@app.put("/api/projects/{project_id}/variables")
def put_variables(project_id: str, payload: VariablesPayload) -> dict[str, Any]:
    """The variables of the prototype: oui/non, a choice among values, or a number."""
    project = _project(project_id)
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


# --- Tree: cards and the mockups placed on them ---------------------------------------------------


def _refresh_tree_from_mapline(project: dict[str, Any], mapline: dict[str, Any]) -> None:
    """A tree made from Mapline follows a new import: new cards appear, mockups stay placed."""
    current = project.get("tree") or {}
    if current.get("source") != "mapline":
        return
    sitemap, _ = _chosen_mapline(project, mapline)
    if sitemap:
        project["tree"] = tree_ops.from_mapline(sitemap, current)


def _tree_view(project: dict[str, Any], result: Assembly | None = None) -> dict[str, Any]:
    result = result or _assembly(project)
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
    _save_screens(project)
    return _tree_view(project)


@app.get("/api/projects/{project_id}/tree")
def get_tree(project_id: str) -> dict[str, Any]:
    return _tree_view(_project(project_id))


class TreeInit(BaseModel):
    # "mapline": the cards of the sitemap; "frames": one card per mockup; "empty": cards made by hand.
    origin: str = "mapline"
    replace: bool = False


@app.post("/api/projects/{project_id}/tree")
def create_tree(project_id: str, payload: TreeInit) -> dict[str, Any]:
    project = _project(project_id)
    if project.get("tree") and not payload.replace:
        raise HTTPException(status_code=409, detail="Le prototype a déjà un plan.")
    result = _assembly(project)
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
    _save_screens(project)
    return {**_tree_view(project), "auto_placed": placed}


@app.delete("/api/projects/{project_id}/tree")
def delete_tree(project_id: str) -> dict[str, Any]:
    project = _project(project_id)
    project["tree"] = None
    _save_screens(project)
    return _tree_view(project)


class CardCreate(BaseModel):
    name: str
    parent: str | None = None
    kind: str = "screen"
    is_global: bool = False


@app.post("/api/projects/{project_id}/tree/cards")
def create_card(project_id: str, payload: CardCreate) -> dict[str, Any]:
    project = _project(project_id)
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


@app.patch("/api/projects/{project_id}/tree/cards/{card_id}")
def update_card(project_id: str, card_id: str, payload: CardUpdate) -> dict[str, Any]:
    project = _project(project_id)
    parent: str | None | bool = False if payload.parent is None else (payload.parent or None)
    return _tree_change(project, lambda current: tree_ops.update_card(
        current, card_id, name=payload.name, parent=parent, is_global=payload.is_global, kind=payload.kind, before=payload.before))


@app.delete("/api/projects/{project_id}/tree/cards/{card_id}")
def delete_card(project_id: str, card_id: str) -> dict[str, Any]:
    project = _project(project_id)
    return _tree_change(project, lambda current: tree_ops.delete_card(current, card_id))


class Placement(BaseModel):
    frame: str
    # None: back to the tray.
    card: str | None = None
    # "screen" or "state"; absent: the screen of an empty card, else a state.
    role: str | None = None
    state: str = ""


@app.put("/api/projects/{project_id}/tree/place")
def place_frame(project_id: str, payload: Placement) -> dict[str, Any]:
    project = _project(project_id)
    frames = _assembly(project).frames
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


@app.put("/api/projects/{project_id}/tree/states/{frame_id}")
def rename_state(project_id: str, frame_id: str, payload: StateName) -> dict[str, Any]:
    project = _project(project_id)
    return _tree_change(project, lambda current: tree_ops.rename_state(current, frame_id, payload.name))


@app.post("/api/projects/{project_id}/tree/suggestions")
def accept_suggestions(project_id: str) -> dict[str, Any]:
    """Places every mockup of the tray where ProtoLab suggests."""
    project = _project(project_id)
    frames = _assembly(project).frames

    def change(current: dict[str, Any]) -> None:
        for frame_id, proposal in tree_ops.suggestions(current, frames).items():
            tree_ops.place(current, frame_id, proposal["card"], proposal["role"], proposal.get("state") or "")

    return _tree_change(project, change)


# --- Structure -----------------------------------------------------------------------------------


@app.get("/api/projects/{project_id}/structure")
def structure(project_id: str) -> dict[str, Any]:
    project = _project(project_id)
    result = _assembly(project)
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
        "analysis": _analysis_summary(project),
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
    result = _assembly(project)
    screen = next((item for item in result.screens if item["id"] == screen_id), None)
    root = result.roots.get((screen or {}).get("frame") or "")
    if root is None:
        raise HTTPException(status_code=404, detail="Cet écran n’a pas de maquette.")
    return root


@app.put("/api/projects/{project_id}/layout/{screen_id}")
def change_layout(project_id: str, screen_id: str, payload: LayoutPayload) -> dict[str, Any]:
    """Moves, hides or duplicates a block of a screen, without going back to Figma."""
    project = _project(project_id)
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


@app.delete("/api/projects/{project_id}/layout/{screen_id}")
def reset_layout(project_id: str, screen_id: str) -> dict[str, Any]:
    project = _project(project_id)
    (project.get("layout") or {}).pop(screen_id, None)
    store.save_project(project)
    return {"changes": []}


class Description(BaseModel):
    text: str


@app.post("/api/projects/{project_id}/screens/{screen_id}/describe")
def describe_blocks(project_id: str, screen_id: str, payload: Description) -> dict[str, Any]:
    """Blocks for a screen, written by the model from a description. Nothing is saved: the editor adds
    them like the blocks of the palette, as one change."""
    if not payload.text.strip():
        raise HTTPException(status_code=422, detail="Décrivez ce qu’il faut ajouter.")
    _require_llm()
    project = _project(project_id)
    result = _assembly(project)
    screen = next((item for item in result.screens if item["id"] == screen_id), None)
    if screen is None or screen["frame"] not in result.roots:
        raise HTTPException(status_code=404, detail="Écran introuvable.")
    frame = result.frames[screen["frame"]]
    present = [node["text"].strip()[:80] for node in iter_nodes(result.roots[screen["frame"]]) if node.get("type") == "text" and (node.get("text") or "").strip()]
    palette = compose_api.palette_of(project, store.load_global_library(), result)
    try:
        blocks, left = screen_writer.write(payload.text, {"name": screen["name"], "width": frame["width"], "height": frame["height"]}, present, palette, compose_api.react_palette(project))
    except Exception as exc:  # noqa: BLE001 - said to the user, whatever the service answered
        raise _model_error(exc) from exc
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


@app.post("/api/projects/{project_id}/react/write")
def write_react_component(project_id: str, payload: ReactWish) -> dict[str, Any]:
    """The code of a React component, written or changed by the model. Nothing is saved: the editor shows it first."""
    project = _project(project_id)
    if not payload.text.strip():
        raise HTTPException(status_code=422, detail="Décrivez ce que le composant doit faire.")
    _require_llm()
    theme = theme_from([project.get("library"), store.load_global_library()])
    try:
        return react_writer.write(payload.text.strip(), payload.path, payload.source, payload.error, theme, store.read_react(project))
    except Exception as exc:  # noqa: BLE001 - said to the user, whatever the service answered
        raise _model_error(exc) from exc


class ScreenPayload(BaseModel):
    # Absent: unchanged. "auto": automatic choice. "none": nothing. Otherwise an id.
    frame: str | None = None
    spec: str | None = None
    excluded: bool | None = None
    name: str | None = None


@app.put("/api/projects/{project_id}/screens/{screen_id}")
def update_screen(project_id: str, screen_id: str, payload: ScreenPayload) -> dict[str, Any]:
    project = _project(project_id)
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
    _save_screens(project)
    return structure(project_id)


class StartPayload(BaseModel):
    screen: str | None = None


@app.put("/api/projects/{project_id}/start")
def update_start(project_id: str, payload: StartPayload) -> dict[str, Any]:
    project = _project(project_id)
    project.setdefault("overrides", {})["start"] = payload.screen
    store.save_project(project)
    return structure(project_id)


# --- Model: data and behaviours -------------------------------------------------------------------


@app.post("/api/projects/{project_id}/analyze")
def analyze(project_id: str) -> dict[str, Any]:
    project = _project(project_id)
    _require_llm()
    result = _assembly(project)
    if result.context is None:
        raise HTTPException(status_code=400, detail="Importez d’abord le document de contexte.")
    try:
        analysis, warnings = analyze_context(result.context, [s for s in result.screens if not s["excluded"]])
    except Exception as exc:  # noqa: BLE001 - every failure of the model is reported the same way
        raise _model_error(exc) from exc
    project["analysis"] = {**analysis, "warnings": warnings, "at": store.now()}
    store.save_project(project)
    return {"analysis": _analysis_summary(project)}


@app.post("/api/projects/{project_id}/screens/{screen_id}/enrich")
def enrich(project_id: str, screen_id: str) -> dict[str, Any]:
    project = _project(project_id)
    _require_llm()
    result = _assembly(project)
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
        raise _model_error(exc) from exc
    project.setdefault("behaviors", {})[screen_id] = {**behaviors, "dropped": dropped, "at": store.now()}
    store.save_project(project)
    return {"screen": screen_id, "counts": {key: len(value) for key, value in behaviors.items()}, "dropped": dropped}


@app.delete("/api/projects/{project_id}/screens/{screen_id}/behaviors")
def clear_behaviors(project_id: str, screen_id: str) -> dict[str, Any]:
    project = _project(project_id)
    (project.get("behaviors") or {}).pop(screen_id, None)
    store.save_project(project)
    return structure(project_id)


# --- Editor: chat, history, data ----------------------------------------------------------------------


def _screen_context(project: dict[str, Any], screen_id: str) -> tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]], str | None]:
    result = _assembly(project)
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


IMAGE_URL = re.compile(r"^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$")
MAX_IMAGE_CHARS = 6_000_000


def _image(value: str | None) -> str | None:
    """A capture sent by the interface (data URL), kept only when the model reads images."""
    if not value or not vision_enabled():
        return None
    if len(value) > MAX_IMAGE_CHARS or not IMAGE_URL.match(value):
        raise HTTPException(status_code=422, detail="Capture d’écran illisible ou trop lourde.")
    return value


class ChatPayload(BaseModel):
    message: str
    selection: str | None = None
    # Capture of the screen as shown (data URL), for a model that reads images.
    image: str | None = None


@app.get("/api/projects/{project_id}/screens/{screen_id}/chat")
def chat_history(project_id: str, screen_id: str) -> list[dict[str, Any]]:
    return ((_project(project_id).get("chat") or {}).get(screen_id) or [])[-100:]


@app.post("/api/projects/{project_id}/screens/{screen_id}/chat")
def chat(project_id: str, screen_id: str, payload: ChatPayload) -> dict[str, Any]:
    project = _project(project_id)
    if not payload.message.strip():
        raise HTTPException(status_code=422, detail="La demande est vide.")
    _require_llm()
    screen, root, screens, spec = _screen_context(project, screen_id)
    image = _image(payload.image)
    try:
        entry = chat_editor.ask(project, payload.message.strip()[:2000], screen, root, payload.selection, screens, spec, image=image)
    except Exception as exc:  # noqa: BLE001 - every failure of the model is reported the same way
        raise _model_error(exc) from exc
    store.save_project(project)
    return entry


@app.post("/api/projects/{project_id}/screens/{screen_id}/chat/{entry_id}/undo")
def chat_undo(project_id: str, screen_id: str, entry_id: str) -> dict[str, Any]:
    project = _project(project_id)
    try:
        entry = chat_editor.undo(project, screen_id, entry_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Demande introuvable.") from exc
    except chat_editor.UndoConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    store.save_project(project)
    return entry


class LinkPayload(BaseModel):
    node: str
    # A screen id, "back" for the previous screen, or null to remove the link.
    target: str | None = None


@app.post("/api/projects/{project_id}/screens/{screen_id}/links")
def set_link(project_id: str, screen_id: str, payload: LinkPayload) -> dict[str, Any]:
    """A link set without the model: kept in the history like a request of the chat, so undoable."""
    project = _project(project_id)
    screen, root, screens, _ = _screen_context(project, screen_id)
    try:
        entry = chat_editor.set_link(project, screen, root, payload.node, payload.target, screens)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    store.save_project(project)
    return entry


class BehaviorPayload(BaseModel):
    kind: str
    key: str
    # The behaviour as the model would write it (without "node"/"container"); null removes it.
    value: dict[str, Any] | None = None


@app.post("/api/projects/{project_id}/screens/{screen_id}/behaviors")
def set_behavior(project_id: str, screen_id: str, payload: BehaviorPayload) -> dict[str, Any]:
    """The properties panel: one behaviour set without the model, undoable."""
    project = _project(project_id)
    screen, root, screens, _ = _screen_context(project, screen_id)
    model = build_model(project, _assembly(project), store.load_global_library())
    extra = [entity for entity in model["entities"] if entity.get("from_figma")]
    if model.get("typed_fields"):
        extra.append({"name": "saisie", "label": "Saisie", "fields": [{"name": item["name"], "label": item["label"], "type": "text"} for item in model["typed_fields"]]})
    try:
        entry = chat_editor.set_behavior(project, screen, root, payload.kind, payload.key, payload.value, screens, extra)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    store.save_project(project)
    return entry


@app.delete("/api/projects/{project_id}/screens/{screen_id}/behaviors/{kind}/{key}")
def remove_behavior(project_id: str, screen_id: str, kind: str, key: str) -> dict[str, Any]:
    project = _project(project_id)
    screen, root, screens, _ = _screen_context(project, screen_id)
    entry = chat_editor.remove_behavior(project, screen, root, kind, key, screens)
    if entry is None:
        raise HTTPException(status_code=404, detail="Comportement introuvable.")
    store.save_project(project)
    return entry


class FidelityPayload(BaseModel):
    image: str


@app.post("/api/projects/{project_id}/screens/{screen_id}/fidelity")
def describe_fidelity(project_id: str, screen_id: str, payload: FidelityPayload) -> dict[str, Any]:
    """The differences between the Figma render of a screen and its capture in the prototype."""
    import base64

    import fidelity

    project = _project(project_id)
    _require_llm()
    if not vision_enabled():
        raise HTTPException(status_code=400, detail="Il faut un modèle qui lit les images (Paramètres → Options avancées).")
    result = _assembly(project)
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
    image = _image(payload.image)
    try:
        differences = fidelity.describe(screen["name"], reference, image or "")
    except Exception as exc:  # noqa: BLE001
        raise _model_error(exc) from exc
    return {"differences": differences}


class ProfileItem(BaseModel):
    id: str | None = None
    name: str
    start: str | None = None


class ProfilesPayload(BaseModel):
    profiles: list[ProfileItem]


@app.put("/api/projects/{project_id}/profiles")
def update_profiles(project_id: str, payload: ProfilesPayload) -> dict[str, Any]:
    """Test profiles (requester, manager…): each can start on its own screen, and elements can be
    shown to some profiles only."""
    from ai_enrichment import slug

    project = _project(project_id)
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
    return _overview(project)


class MatchPayload(BaseModel):
    # Capture of each frame to place, by screen id, for a model that reads images.
    images: dict[str, str] = {}


@app.post("/api/projects/{project_id}/match")
def match_screens(project_id: str, payload: MatchPayload) -> dict[str, Any]:
    """Which frame outside the structure is which planned screen: proposals to confirm one by one."""
    project = _project(project_id)
    _require_llm()
    result = _assembly(project)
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
    images = [_image(payload.images.get(item["id"])) for item in candidates[:screen_match.MAX_CANDIDATES_WITH_IMAGES]]
    with_images = bool(images) and all(images)
    candidates = candidates[: screen_match.MAX_CANDIDATES_WITH_IMAGES if with_images else screen_match.MAX_CANDIDATES]
    try:
        proposals = screen_match.propose(candidates, targets, [image for image in images if image] if with_images else None)
    except Exception as exc:  # noqa: BLE001
        raise _model_error(exc) from exc
    return {"proposals": proposals, "with_images": with_images, "candidates": len(candidates)}


@app.post("/api/projects/{project_id}/data")
def upload_data(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """Fictitious data from a spreadsheet (CSV) or a JSON file: one object per file, named after it."""
    project = _project(project_id)
    imported, errors = [], []
    for upload in files:
        try:
            imported.extend(read_data_file(upload.filename or "donnees.csv", _read_bytes(upload)))
        except DataError as exc:
            errors.append({"file": upload.filename or "", "message": str(exc)})
    if not imported:
        raise HTTPException(status_code=422, detail="; ".join(f"{error['file']} : {error['message']}" for error in errors) or "Aucune donnée.")
    analysis = project.get("analysis") or {"entities": [], "seed": {}, "profiles": []}
    names = {item["entity"]["name"] for item in imported}
    analysis["entities"] = [e for e in analysis.get("entities") or [] if e["name"] not in names] + [item["entity"] for item in imported]
    analysis["seed"] = {**(analysis.get("seed") or {}), **{item["entity"]["name"]: item["records"] for item in imported}}
    analysis["at"] = store.now()
    project["analysis"] = analysis
    store.save_project(project)
    return {"analysis": _analysis_summary(project), "import_errors": errors}


class LabelsPayload(BaseModel):
    label: str | None = None
    fields: dict[str, str] = {}


@app.put("/api/projects/{project_id}/data/{entity}/labels")
def rename_data(project_id: str, entity: str, payload: LabelsPayload) -> dict[str, Any]:
    """Names shown for an object and its fields (« Texte 1 » → « Objet »). The data keeps its internal names."""
    if not re.fullmatch(r"[a-z0-9_]{1,40}", entity):
        raise HTTPException(status_code=404, detail="Objet introuvable.")
    project = _project(project_id)
    labels = project.setdefault("data_labels", {})
    own = labels.setdefault(entity, {"label": None, "fields": {}})
    if payload.label is not None:
        own["label"] = payload.label.strip()[:60] or None
    for name, label in payload.fields.items():
        if re.fullmatch(r"[a-z0-9_]{1,40}", name):
            own["fields"][name] = label.strip()[:60] or None
    store.save_project(project)
    return {"ok": True}


class RecordsPayload(BaseModel):
    records: list[dict[str, Any]]


@app.put("/api/projects/{project_id}/data/{entity}")
def write_data(project_id: str, entity: str, payload: RecordsPayload) -> dict[str, Any]:
    """The records of an object, edited in its table. Each keeps its id, so the row drawn for it in the mockup."""
    project = _project(project_id)
    model = build_model(project, _assembly(project), store.load_global_library())
    known = next((item for item in model["entities"] if item["name"] == entity), None)
    if known is None:
        raise HTTPException(status_code=404, detail="Objet introuvable.")
    records = edited_records(known, payload.records)
    analysis = project.get("analysis") or {"entities": [], "seed": {}, "profiles": []}
    if not any(item["name"] == entity for item in analysis.get("entities") or []):
        analysis["entities"] = [*(analysis.get("entities") or []), {key: value for key, value in known.items() if key != "from_figma"}]
    analysis["seed"] = {**(analysis.get("seed") or {}), entity: records}
    analysis["at"] = store.now()
    project["analysis"] = analysis
    store.save_project(project)
    return {"analysis": _analysis_summary(project), "records": records}


class GeneratePayload(BaseModel):
    count: int = 12


@app.post("/api/projects/{project_id}/data/generate")
def generate_data(project_id: str, payload: GeneratePayload) -> dict[str, Any]:
    """Fictitious data written by the model for the objects of the mockups ({{…}}, lists), from the
    values of the mockup and the context document. It replaces the starting data of these objects;
    removing it brings back the values of the mockup."""
    import figma_data
    from openai_client import complete_json

    project = _project(project_id)
    _require_llm()
    model = build_model(project, _assembly(project), store.load_global_library())
    if not model["entities"]:
        raise HTTPException(status_code=400, detail="Aucun objet à remplir : nommez des calques {{objet.champ}} ou une liste {{objets[]}} dans Figma, ou importez un tableau.")
    count = max(3, min(int(payload.count or 12), 40))
    context = store.read_text(project["id"], "context.md") if project.get("context") else None
    try:
        raw = complete_json(figma_data.DATA_SYSTEM, figma_data.data_prompt(model, context, count))
    except Exception as exc:  # noqa: BLE001 - every failure of the model is reported the same way
        raise _model_error(exc) from exc
    entities, seed, warnings = figma_data.clean_generated([{key: value for key, value in entity.items() if key != "from_figma"} for entity in model["entities"]], raw)
    if not seed:
        raise HTTPException(status_code=502, detail="Le modèle n’a renvoyé aucune donnée exploitable. Réessayez.")
    analysis = project.get("analysis") or {"entities": [], "seed": {}, "profiles": []}
    names = {entity["name"] for entity in entities}
    analysis["entities"] = [e for e in analysis.get("entities") or [] if e["name"] not in names] + entities
    analysis["seed"] = {**(analysis.get("seed") or {}), **seed}
    analysis["at"] = store.now()
    project["analysis"] = analysis
    store.save_project(project)
    return {"analysis": _analysis_summary(project), "generated": {name: len(records) for name, records in seed.items()}, "warnings": warnings}


@app.delete("/api/projects/{project_id}/data/{entity}")
def delete_data(project_id: str, entity: str) -> dict[str, Any]:
    project = _project(project_id)
    analysis = project.get("analysis") or {}
    analysis["entities"] = [e for e in analysis.get("entities") or [] if e["name"] != entity]
    (analysis.get("seed") or {}).pop(entity, None)
    project["analysis"] = analysis
    store.save_project(project)
    return {"analysis": _analysis_summary(project)}


# --- Prototype, versions, export ---------------------------------------------------------------------


# --- Components: states, animation and look, set once for all their instances -----------------------


def _components_view(project: dict[str, Any]) -> dict[str, Any]:
    global_library = store.load_global_library()
    model = build_model(project, _assembly(project), global_library)
    library = component_ops.library_sets(merged_components(project.get("library")) + merged_components(global_library))
    items = component_ops.catalog(model, project.get("components"), library)
    for item in items:
        item["report"] = component_ops.figma_report(item)
    return {"items": items, "kinds": component_ops.KINDS, "states": component_ops.STATE_LABELS, "editable": list(component_ops.EDITABLE)}


@app.get("/api/projects/{project_id}/components")
def list_components(project_id: str) -> dict[str, Any]:
    return _components_view(_project(project_id))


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


@app.patch("/api/projects/{project_id}/components/{key}")
def update_component(project_id: str, key: str, payload: ComponentChange) -> dict[str, Any]:
    project = _project(project_id)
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


@app.get("/api/projects/{project_id}/prototype")
def prototype(project_id: str) -> dict[str, Any]:
    project = _project(project_id)
    return build_model(project, _assembly(project), store.load_global_library())


class VersionPayload(BaseModel):
    label: str = ""


@app.post("/api/projects/{project_id}/versions")
def freeze(project_id: str, payload: VersionPayload) -> dict[str, Any]:
    project = _project(project_id)
    model = build_model(project, _assembly(project), store.load_global_library())
    if not model["screens"]:
        raise HTTPException(status_code=400, detail="Le prototype n’a aucun écran à figer.")
    version = {
        "id": store.new_id(),
        "label": payload.label.strip() or f"Version {len(project.get('versions') or []) + 1}",
        "created_at": store.now(),
        "screens": len(model["screens"]),
    }
    model["version"] = version
    store.save_version(project_id, version["id"], model)
    project.setdefault("versions", []).insert(0, version)
    store.save_project(project)
    return version


@app.get("/api/projects/{project_id}/versions/{version_id}")
def get_version(project_id: str, version_id: str) -> dict[str, Any]:
    _project(project_id)
    try:
        return store.load_version(project_id, version_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Version introuvable.") from exc


@app.delete("/api/projects/{project_id}/versions/{version_id}")
def delete_version(project_id: str, version_id: str) -> list[dict[str, Any]]:
    project = _project(project_id)
    project["versions"] = [item for item in project.get("versions") or [] if item["id"] != version_id]
    store.delete_version(project_id, version_id)
    store.save_project(project)
    return project["versions"]


@app.get("/api/projects/{project_id}/export")
def export(project_id: str, version: str | None = None) -> Response:
    project = _project(project_id)
    if version:
        model = get_version(project_id, version)
        label = model.get("version", {}).get("label", "")
    else:
        model = build_model(project, _assembly(project), store.load_global_library())
        label = "brouillon"
    title = f"{project['name']} – {label}" if label else project["name"]
    try:
        content = build_html(_embed_images(project_id, model), title)
    except PlayerMissing as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    filename = f"{_safe_filename(project['name'], 'prototype')}-{_safe_filename(label, 'version')}.html"
    return Response(content=content, media_type="text/html; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@app.get("/api/projects/{project_id}/tests/{test_id}/export")
def export_test(project_id: str, test_id: str) -> Response:
    """The test of a participant as one HTML file, on the frozen version of the test."""
    project = _project(project_id)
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
    filename = f"test-{_safe_filename(test['name'], 'prototype')}.html"
    return Response(content=content, media_type="text/html; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@app.get("/api/projects/{project_id}/export-review")
def export_review(project_id: str) -> Response:
    """The prototype as it is now, to send to someone who comments on its screens."""
    project = _project(project_id)
    model = build_model(project, _assembly(project), store.load_global_library())
    if not model["screens"]:
        raise HTTPException(status_code=400, detail="Aucun écran à partager : ajoutez-en un d’abord.")
    try:
        content = build_html(_embed_images(project_id, model), project["name"], review={"project": project_id, "copy": store.new_id()})
    except PlayerMissing as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    filename = f"{_safe_filename(project['name'], 'prototype')}-a-commenter.html"
    return Response(content=content, media_type="text/html; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@app.get("/api/projects/{project_id}/export-react")
def export_react_project(project_id: str) -> Response:
    """The prototype as a React project (a zip): one file per screen, the components of the user, the data."""
    project = _project(project_id)
    model = build_model(project, _assembly(project), store.load_global_library())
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
    files = export_react.build_files(model, project["name"], store.read_react(project), names)
    folder = f"{_safe_filename(project['name'], 'prototype')}-react"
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

    model = {**model, "images": {ref: inline(url) for ref, url in (model.get("images") or {}).items()}}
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


# --- Interface ----------------------------------------------------------------------------------------

if FRONTEND_DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str) -> FileResponse:
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Route inconnue.")
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file() and FRONTEND_DIST in candidate.resolve().parents:
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST / "index.html")
