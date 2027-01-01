"""Projects and libraries, saved as files in the per-user settings folder.

    <config>/projects/<id>/project.json     sources, choices, what the model added, versions
    <config>/projects/<id>/context.md       document de contexte (SpecGen)
    <config>/projects/<id>/specs/<id>.md    specifications (SpecGen)
    <config>/projects/<id>/figma/<id>.json  maquette (JSON de l'API Figma), un fichier par export
    <config>/projects/<id>/mapline.json     arborescence et flows du projet Mapline
    <config>/projects/<id>/react.json       composants React importés (source et code compilé)
    <config>/projects/<id>/versions/<id>.json   prototype figé
    <config>/projects/<id>/tests/<id>.json      test utilisateur (version figée et tâches)
    <config>/projects/<id>/sessions/<id>.json   séance d'un participant (clics, écrans, notes)
    <config>/projects/<id>/history/         changements à annuler ou à rétablir
    <config>/projects/<id>/trash/<id>/      fichiers retirés, gardés tant que leur retrait peut être annulé
    <config>/libraries/global.json          design system global (composants + tokens)
Everything stays on this computer.
"""
from __future__ import annotations

import json
import re
import shutil
import uuid
from contextvars import ContextVar
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app_paths import config_dir

SAFE_ID = re.compile(r"^[a-z0-9_-]{1,64}$")


class NotFound(LookupError):
    pass


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def _projects_dir() -> Path:
    return config_dir() / "projects"


def project_dir(project_id: str) -> Path:
    if not SAFE_ID.match(project_id):
        raise NotFound(project_id)
    return _projects_dir() / project_id


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    temporary.replace(path)


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


# --- Projects -----------------------------------------------------------------------


def list_projects() -> list[dict[str, Any]]:
    projects = []
    if _projects_dir().is_dir():
        for folder in _projects_dir().iterdir():
            try:
                project = read_json(folder / "project.json")
            except (OSError, ValueError):
                continue
            projects.append({key: project.get(key) for key in ("id", "name", "created_at", "updated_at")})
    return sorted(projects, key=lambda project: project.get("updated_at") or "", reverse=True)


def create_project(name: str) -> dict[str, Any]:
    project = {
        "id": new_id(),
        "name": name.strip() or "Nouveau projet",
        "created_at": now(),
        "updated_at": now(),
        "context": None,
        "specs": [],
        "figma_files": [],
        "mapline": None,
        "library": None,
        "overrides": {"screens": {}, "start": None},
        "analysis": None,
        "behaviors": {},
        "chat": {},
        "versions": [],
    }
    save_project(project)
    return project


def load_project(project_id: str) -> dict[str, Any]:
    try:
        return read_json(project_dir(project_id) / "project.json")
    except (OSError, ValueError) as exc:
        raise NotFound(project_id) from exc


# --- Undo and redo for the whole project -----------------------------------------------------------
# A request that changes the project names its change (see changes.py); the first save of the request
# keeps the project as it was, so that « Annuler » can bring it back. Only the choices made in
# ProtoLab come back: the imported files (Figma, Mapline, images, specs) stay as they are, except
# those the change removed or replaced, which come back too (see removals.py).

HISTORY_SIZE = 40
FILE_KEYS = ("figma", "figma_files", "mapline", "images", "specs", "context", "library", "versions", "data_files", "figma_refused", "figma_previous", "react", "name", "id", "created_at")
CHANGE: ContextVar[dict[str, Any] | None] = ContextVar("protolab_change", default=None)


def _history_path(project_id: str, which: str) -> Path:
    return project_dir(project_id) / "history" / f"{which}.json"


def _read_history(project_id: str, which: str) -> list[dict[str, Any]]:
    try:
        return read_json(_history_path(project_id, which))
    except (OSError, ValueError):
        return []


def _write_stacks(project_id: str, undo: list[dict[str, Any]], redo: list[dict[str, Any]]) -> None:
    import removals  # here: it reads and writes with this module

    write_json(_history_path(project_id, "undo"), undo)
    write_json(_history_path(project_id, "redo"), redo)
    removals.purge(project_id, [undo, redo])


def _remember(project_id: str) -> None:
    change = CHANGE.get()
    if not change or change.get("recorded"):
        return
    change["recorded"] = True
    try:
        before = read_json(project_dir(project_id) / "project.json")
    except (OSError, ValueError):
        return
    stack = _read_history(project_id, "undo")[-(HISTORY_SIZE - 1):]
    stack.append({"id": new_id(), "label": change["label"], "at": now(), "project": before, **({"removed": change["removed"]} if change.get("removed") else {})})
    _write_stacks(project_id, stack, [])


def save_project(project: dict[str, Any]) -> None:
    _remember(project["id"])
    project["updated_at"] = now()
    write_json(project_dir(project["id"]) / "project.json", project)


def history(project_id: str) -> dict[str, Any]:
    undo, redo = _read_history(project_id, "undo"), _read_history(project_id, "redo")
    return {"undo": [item["label"] for item in reversed(undo)][:10], "redo": [item["label"] for item in reversed(redo)][:10],
            "last": undo[-1].get("id") if undo else None}


def step_history(project_id: str, backwards: bool) -> str | None:
    """Undoes (or redoes) the last change; returns its label, None when there is nothing to do."""
    import removals

    source, target = ("undo", "redo") if backwards else ("redo", "undo")
    stack = _read_history(project_id, source)
    if not stack:
        return None
    item = stack.pop()
    current = load_project(project_id)
    restored = {**item["project"], **{key: current[key] for key in FILE_KEYS if key in current}}
    label, removed = item["label"], item.get("removed")
    if removed and removed["kind"] == "react_files":
        if not removals.swap_code(restored, item["project"], removed):
            label += " (code React gardé tel quel)"
            removed = None
    elif removed and backwards:
        if not removals.put_back(restored, item["project"], removed):
            label += " (remplacé depuis : gardé tel quel)"
            removed = None
    elif removed:
        removed = removals.take_away(restored, removed["kind"], removed.get("target"))
    other = _read_history(project_id, target)[-(HISTORY_SIZE - 1):]
    other.append({"id": item.get("id") or new_id(), "label": item["label"], "at": now(), "project": current, **({"removed": removed} if removed else {})})
    restored["updated_at"] = now()
    write_json(project_dir(project_id) / "project.json", restored)
    _write_stacks(project_id, *((stack, other) if backwards else (other, stack)))
    return label


def delete_project(project_id: str) -> None:
    folder = project_dir(project_id)
    if not folder.is_dir():
        raise NotFound(project_id)
    shutil.rmtree(folder)


def write_text(project_id: str, relative: str, content: str) -> None:
    path = project_dir(project_id) / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def read_text(project_id: str, relative: str) -> str | None:
    try:
        return (project_dir(project_id) / relative).read_text(encoding="utf-8")
    except OSError:
        return None


def figma_files(project: dict[str, Any]) -> list[dict[str, Any]]:
    """Figma exports of the project (one screen, several, or a page each). Projects of 0.1.0 had a
    single figma.json: it becomes the first file of the list, saved under figma/."""
    if "figma_files" not in project:
        files = []
        legacy = project_dir(project["id"]) / "figma.json"
        if project.get("figma") and legacy.is_file():
            target = project_dir(project["id"]) / "figma" / "principal.json"
            target.parent.mkdir(parents=True, exist_ok=True)
            legacy.replace(target)
            files.append({"id": "principal", **{k: v for k, v in project["figma"].items() if k in ("name", "imported_at", "page_id")}})
        project["figma_files"] = files
        project.pop("figma", None)
        save_project(project)
    return project["figma_files"]


def write_figma_file(project_id: str, file_id: str, payload: Any) -> None:
    if not SAFE_ID.match(file_id):
        raise NotFound(file_id)
    write_json(project_dir(project_id) / "figma" / f"{file_id}.json", payload)


def figma_path(project_id: str, file_id: str) -> Path:
    return project_dir(project_id) / "figma" / f"{file_id}.json"


def read_figma_files(project: dict[str, Any]) -> list[tuple[dict[str, Any], Any]]:
    loaded = []
    for meta in figma_files(project):
        path = figma_path(project["id"], meta["id"])
        if path.is_file():
            try:
                loaded.append((meta, read_json(path)))
            except (OSError, ValueError):
                continue
    return loaded


def delete_figma_file(project_id: str, file_id: str) -> None:
    if SAFE_ID.match(file_id):
        (project_dir(project_id) / "figma" / f"{file_id}.json").unlink(missing_ok=True)


def backup_figma(project: dict[str, Any]) -> None:
    """Keeps the mockups as they are before an import, so that it can be taken back."""
    folder = project_dir(project["id"])
    files = [dict(meta) for meta in figma_files(project)]
    if not files:
        return
    shutil.rmtree(folder / "figma_previous", ignore_errors=True)
    if (folder / "figma").is_dir():
        shutil.copytree(folder / "figma", folder / "figma_previous")
    project["figma_previous"] = {"at": now(), "files": files}


def swap_figma(project: dict[str, Any]) -> bool:
    """Exchanges the mockups with those of before the last import."""
    folder = project_dir(project["id"])
    previous = project.get("figma_previous")
    if not previous or not (folder / "figma_previous").is_dir():
        return False
    project["figma_previous"] = {"at": now(), "files": figma_files(project)}
    project["figma_files"] = previous["files"]
    (folder / "figma").rename(folder / "figma_swap")
    (folder / "figma_previous").rename(folder / "figma")
    (folder / "figma_swap").rename(folder / "figma_previous")
    return True


def write_mapline(project_id: str, data: dict[str, Any]) -> None:
    write_json(project_dir(project_id) / "mapline.json", data)


def read_mapline(project: dict[str, Any]) -> dict[str, Any] | None:
    if not project.get("mapline"):
        return None
    try:
        return read_json(project_dir(project["id"]) / "mapline.json")
    except (OSError, ValueError):
        return None


# --- Images: fills of the mockup (by Figma image reference) and renders of the frames (by frame id) ---

IMAGE_TYPES = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp", "gif": "image/gif", "svg": "image/svg+xml"}
SAFE_FILE = re.compile(r"^[A-Za-z0-9_-]{1,120}\.(png|jpe?g|webp|gif|svg)$")


def image_file_name(stem: str, extension: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "-", stem)[:120] + "." + extension.lower()


def write_image(project_id: str, name: str, content: bytes) -> None:
    if not SAFE_FILE.match(name):
        raise NotFound(name)
    path = project_dir(project_id) / "images" / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)


def image_path(project_id: str, name: str) -> Path:
    if not SAFE_FILE.match(name):
        raise NotFound(name)
    path = project_dir(project_id) / "images" / name
    if not path.is_file():
        raise NotFound(name)
    return path


SAFE_FONT = re.compile(r"^[A-Za-z0-9_-]{1,120}\.(woff2?|ttf|otf)$")


def write_font(project_id: str, name: str, content: bytes) -> None:
    if not SAFE_FONT.match(name):
        raise NotFound(name)
    path = project_dir(project_id) / "fonts" / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)


def font_path(project_id: str, name: str) -> Path:
    path = project_dir(project_id) / "fonts" / name
    if not SAFE_FONT.match(name) or not path.is_file():
        raise NotFound(name)
    return path


def write_react(project_id: str, files: dict[str, dict[str, str]]) -> None:
    """The React components of the project: source and compiled code of each file."""
    write_json(project_dir(project_id) / "react.json", files)


def read_react(project: dict[str, Any]) -> dict[str, dict[str, str]]:
    if not project.get("react"):
        return {}
    try:
        return read_json(project_dir(project["id"]) / "react.json")
    except (OSError, ValueError):
        return {}


def read_specs(project: dict[str, Any]) -> dict[str, str]:
    specs = {}
    for spec in project.get("specs") or []:
        content = read_text(project["id"], f"specs/{spec['id']}.md")
        if content is not None:
            specs[spec["id"]] = content
    return specs


# --- Frozen versions ---------------------------------------------------------------------


def save_version(project_id: str, version_id: str, model: dict[str, Any]) -> None:
    write_json(project_dir(project_id) / "versions" / f"{version_id}.json", model)


def load_version(project_id: str, version_id: str) -> dict[str, Any]:
    if not SAFE_ID.match(version_id):
        raise NotFound(version_id)
    try:
        return read_json(project_dir(project_id) / "versions" / f"{version_id}.json")
    except (OSError, ValueError) as exc:
        raise NotFound(version_id) from exc


def delete_version(project_id: str, version_id: str) -> None:
    if SAFE_ID.match(version_id):
        (project_dir(project_id) / "versions" / f"{version_id}.json").unlink(missing_ok=True)


# --- User tests, their sessions and the comments received: one file each, out of the reach of « Annuler » ---------------


def _record_path(project_id: str, folder: str, record_id: str) -> Path:
    if folder not in ("tests", "sessions", "comments") or not SAFE_ID.match(record_id):
        raise NotFound(record_id)
    return project_dir(project_id) / folder / f"{record_id}.json"


def save_record(project_id: str, folder: str, record: dict[str, Any]) -> None:
    write_json(_record_path(project_id, folder, record["id"]), record)


def load_record(project_id: str, folder: str, record_id: str) -> dict[str, Any]:
    path = _record_path(project_id, folder, record_id)
    try:
        return read_json(path)
    except (OSError, ValueError) as exc:
        raise NotFound(record_id) from exc


def list_records(project_id: str, folder: str) -> list[dict[str, Any]]:
    records = []
    for path in sorted((project_dir(project_id) / folder).glob("*.json")):
        try:
            records.append(read_json(path))
        except (OSError, ValueError):
            continue
    return records


def delete_record(project_id: str, folder: str, record_id: str) -> None:
    _record_path(project_id, folder, record_id).unlink(missing_ok=True)


# --- Global library ------------------------------------------------------------------------


def _global_library_file() -> Path:
    return config_dir() / "libraries" / "global.json"


def load_global_library() -> dict[str, Any] | None:
    try:
        return read_json(_global_library_file())
    except (OSError, ValueError):
        return None


def _shared_react_file() -> Path:
    return config_dir() / "libraries" / "react.json"


def load_shared_react() -> dict[str, Any] | None:
    """The React components of the design system (see shared_react.py)."""
    try:
        return read_json(_shared_react_file())
    except (OSError, ValueError):
        return None


def save_shared_react(shared: dict[str, Any]) -> None:
    write_json(_shared_react_file(), shared)


def save_global_library(library: dict[str, Any] | None) -> None:
    if library is None:
        _global_library_file().unlink(missing_ok=True)
    else:
        write_json(_global_library_file(), library)
