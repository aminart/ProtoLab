"""What the routes share: the project asked for, the files received, the assembled screens, the errors of the model, the captures."""
from __future__ import annotations

import json
import re
import unicodedata
import zipfile
from typing import Any

import httpx
import openai
from fastapi import HTTPException, UploadFile

import assembly_cache
import project_store as store
import screen_homes
import shared_react
from ai_activity import Stopped
from openai_client import get_missing_settings, is_custom_configured, ModelAnswerError, vision_enabled
from prototype_builder import assemble, Assembly
from settings_store import get_effective_settings

def open_project(project_id: str) -> dict[str, Any]:
    try:
        return store.load_project(project_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Projet introuvable.") from exc


MAX_UPLOAD = 300 * 1024 * 1024
MAX_ZIP_ENTRY = 50 * 1024 * 1024
MAX_ZIP_TOTAL = 500 * 1024 * 1024


def read_upload_bytes(file: UploadFile) -> bytes:
    """An uploaded file, refused beyond 300 Mo (a Figma export of a whole project stays far below)."""
    raw = file.file.read(MAX_UPLOAD + 1)
    if len(raw) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail=f"« {file.filename} » est trop lourd (300 Mo au plus).")
    return raw


def zip_entries(archive: zipfile.ZipFile, errors: list[dict[str, str]], name: str) -> list[zipfile.ZipInfo]:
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


def read_upload(file: UploadFile) -> str:
    raw = read_upload_bytes(file)
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("latin-1")


def read_json_upload(file: UploadFile) -> Any:
    try:
        return json.loads(read_upload(file))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"« {file.filename} » n’est pas un JSON valide ({exc}).") from exc


def assembly_of(project: dict[str, Any], global_library: dict[str, Any] | None = None) -> Assembly:
    """The screens of a project, from all its sources. The library shared by all is read when not given."""
    context = store.read_text(project["id"], "context.md") if project.get("context") else None
    inputs = (context, store.read_specs(project), global_library or store.load_global_library(), store.read_mapline(project), shared_react.everything(project))
    context, specs, library, mapline, react = inputs
    return assembly_cache.assembled(project, inputs, lambda files: assemble(project, context, specs, files, library, mapline, react))


def save_screens(project: dict[str, Any]) -> None:
    """Saves a change that can give other ids to the screens: what was set on each mockup follows it."""
    screen_homes.settle(project, assembly_of(project).screens)
    store.save_project(project)


def require_llm() -> None:
    if not is_custom_configured():
        raise HTTPException(
            status_code=503,
            detail=f"Paramètres de connexion incomplets : {', '.join(get_missing_settings())}. Renseignez-les dans Paramètres.",
        )


def _delay(seconds: float) -> str:
    return f"{round(seconds / 60)} min" if seconds >= 120 else f"{round(seconds)} s"


def model_error(exc: Exception) -> HTTPException:
    from settings_api import diagnose

    if isinstance(exc, Stopped):
        return HTTPException(status_code=499, detail="Demande arrêtée. Rien n’a changé.")
    if isinstance(exc, ModelAnswerError):
        return HTTPException(status_code=502, detail=f"Réponse du modèle inexploitable : {exc}")
    name = type(exc).__name__
    if "Timeout" in name:
        return HTTPException(status_code=504, detail=f"Le modèle n’a donné aucun signe pendant {_delay(get_effective_settings().timeout)}. Réessayez, ou augmentez le délai dans Paramètres.")
    if isinstance(exc, httpx.HTTPError):
        return HTTPException(status_code=502, detail="La connexion au modèle s’est interrompue avant la fin de sa réponse. Vérifiez que le service tourne encore, puis réessayez.")
    if isinstance(exc, openai.APIConnectionError) or isinstance(exc, openai.APIStatusError) and exc.status_code in (401, 403, 404):
        return HTTPException(status_code=502, detail=diagnose(exc, get_effective_settings())["message"])
    return HTTPException(status_code=502, detail=f"Échec de l’appel au modèle : {exc}")


def safe_filename(title: str, fallback: str) -> str:
    ascii_title = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^A-Za-z0-9]+", "-", ascii_title).strip("-").lower()[:60] or fallback


IMAGE_URL = re.compile(r"^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$")
MAX_IMAGE_CHARS = 6_000_000


def capture(value: str | None) -> str | None:
    """A capture sent by the interface (data URL), kept only when the model reads images."""
    if not value or not vision_enabled():
        return None
    if len(value) > MAX_IMAGE_CHARS or not IMAGE_URL.match(value):
        raise HTTPException(status_code=422, detail="Capture d’écran illisible ou trop lourde.")
    return value
