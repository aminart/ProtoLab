"""Routes of the libraries of components: that of a project, and the one shared by all."""
from __future__ import annotations

import io
import json
import zipfile
from typing import Any

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel

import project_store as store
import react_components as react
import removals
import shared_react
from api_common import open_project, read_upload_bytes, zip_entries
from library_reader import add_files, library_summary, LibraryError, merged_components, merged_tokens, read_library, remove_file
from overview import overview

router = APIRouter()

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
        raw = read_upload_bytes(upload)
        if name.lower().endswith(".zip"):
            try:
                with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                    for entry in zip_entries(archive, errors, name):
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


@router.post("/api/projects/{project_id}/library")
def upload_project_library(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    project = open_project(project_id)
    imported, errors = _read_library_files(files)
    project["library"] = add_files(project.get("library"), imported, store.now())
    store.save_project(project)
    return {**overview(project), "imported": len(imported), "import_errors": errors}


@router.delete("/api/projects/{project_id}/library/files/{file_id}")
def delete_project_library_file(project_id: str, file_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    removals.take_away(project, "library_file", file_id)
    store.save_project(project)
    return overview(project)


@router.delete("/api/projects/{project_id}/library")
def delete_project_library(project_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    removals.take_away(project, "library")
    store.save_project(project)
    return overview(project)


# --- Global library ----------------------------------------------------------------------------


@router.get("/api/libraries/global")
def global_library() -> dict[str, Any] | None:
    return _global_view(store.load_global_library())


@router.post("/api/libraries/global")
def upload_global_library(files: list[UploadFile] = File(...)) -> dict[str, Any]:
    imported, errors = _read_library_files(files)
    library = add_files(store.load_global_library(), imported, store.now())
    store.save_global_library(library)
    return {"library": _global_view(library), "imported": len(imported), "import_errors": errors}


@router.delete("/api/libraries/global/files/{file_id}")
def delete_global_library_file(file_id: str) -> dict[str, Any] | None:
    library = remove_file(store.load_global_library(), file_id)
    store.save_global_library(library)
    return _global_view(library)


@router.delete("/api/libraries/global")
def delete_global_library() -> None:
    store.save_global_library(None)


# --- React components of the design system ---------------------------------------------------------


@router.get("/api/libraries/react")
def shared_components() -> dict[str, Any]:
    return shared_react.summary()


class SharedFiles(BaseModel):
    # Compiled in the browser, as for a project (compose_api.ReactFiles).
    files: list[dict[str, Any]]


@router.post("/api/libraries/react/files")
def add_shared_components(payload: SharedFiles) -> dict[str, Any]:
    try:
        return shared_react.summary(shared_react.add(payload.files))
    except react.ReactError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.delete("/api/libraries/react/files")
def delete_shared_component(path: str | None = None) -> dict[str, Any]:
    """One file, or all of them without a path."""
    if not shared_react.remove(path):
        raise HTTPException(status_code=404, detail="Fichier introuvable.")
    return shared_react.summary()
