"""Routes of the Figma exports: what a reimport would change, the import, the way back."""
from __future__ import annotations

import io
import json
import zipfile
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

import folder_sort
import lost_values
import project_store as store
import recreated
import reimport_choice
import removals
import shared_react
import tree as tree_ops
from api_common import assembly_of, open_project, read_upload, read_upload_bytes, save_screens, zip_entries
from media_api import embedded_images
from overview import overview
from prototype_builder import assemble, build_model

router = APIRouter(prefix="/api/projects/{project_id}")

def _unzipped(files: list[UploadFile]) -> list[UploadFile]:
    """The exports of screens, those of a zip taken out of it."""
    out = []
    for upload in files:
        name = (upload.filename or "").replace("\\", "/")
        if not name.lower().endswith(".zip"):
            out.append(upload)
            continue
        try:
            with zipfile.ZipFile(io.BytesIO(read_upload_bytes(upload))) as archive:
                for info in zip_entries(archive, [], name):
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
            payloads.append(json.loads(read_upload(upload)))
            lost_values.restore(payloads[-1])
        except ValueError:
            payloads.append(None)
    same = recreated.recognise(current, [part for payload in payloads if payload is not None for _, part in _split_export("", payload)], project.get("figma_same")) if current else {}
    return [recreated.renamed(payload, same) if same and payload is not None else payload for payload in payloads], same


@router.post("/figma/preview")
def preview_figma(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """What importing these exports would change, without importing them."""
    from figma_reader import FigmaError, default_page_id, list_pages, load_figma
    from reimport import compare

    project = open_project(project_id)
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
    before_result = assembly_of(project)
    after_result = assemble(project, context, store.read_specs(project), after, global_library, store.read_mapline(project), shared_react.everything(project))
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
    embedded_images(project, payload)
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


@router.post("/figma")
def upload_figma(project_id: str, files: list[UploadFile] = File(...), refused: str = Form("")) -> dict[str, Any]:
    """Adds Figma exports: one screen, several, or a page per file. A file imported again under the
    same name replaces the previous one; a frame found again replaces its earlier version. « refused »
    holds the changes left out in the dialog of the reimport (see reimport_choice.py)."""
    project = open_project(project_id)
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

            embedded_images(project, {key: payload.get(key) for key in ("images", "renders")})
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
    save_screens(project)
    return {**overview(project), "imported": added, "import_errors": errors}


@router.post("/figma/revert")
def revert_figma(project_id: str) -> dict[str, Any]:
    """The mockups as they were before the last import (and back again)."""
    project = open_project(project_id)
    if not store.swap_figma(project):
        raise HTTPException(status_code=409, detail="Aucun réimport à annuler.")
    save_screens(project)
    return overview(project)


class PagePayload(BaseModel):
    page_id: str


@router.put("/figma/{file_id}/page")
def choose_page(project_id: str, file_id: str, payload: PagePayload) -> dict[str, Any]:
    project = open_project(project_id)
    meta = next((meta for meta in store.figma_files(project) if meta["id"] == file_id), None)
    if meta is None:
        raise HTTPException(status_code=404, detail="Export Figma introuvable.")
    meta["page_id"] = payload.page_id
    save_screens(project)
    return overview(project)


@router.delete("/figma/{file_id}")
def delete_figma(project_id: str, file_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    if any(meta["id"] == file_id for meta in store.figma_files(project)):
        removals.take_away(project, "figma", file_id)
        save_screens(project)
    return overview(project)
