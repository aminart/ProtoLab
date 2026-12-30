"""The comments sent back on a prototype shared as one file: a file of comments per person, read here.

The file shared (« Partager pour avis », main.py) keeps the comments in the browser of the person, who
downloads them and sends them back. Sent again with more comments, the file completes what was received."""
from __future__ import annotations

import json
import re
from typing import Any

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel

import project_store as store

router = APIRouter(prefix="/api/projects/{project_id}/comments")

FORMAT = "protolab-commentaires"
MAX_FILE = 5 * 1024 * 1024
MAX_COMMENTS = 1000
_ID = re.compile(r"[a-zA-Z0-9_-]{1,64}")


class CommentsError(ValueError):
    pass


def _project(project_id: str) -> None:
    try:
        store.load_project(project_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Projet introuvable.") from exc


def _text(value: Any, limit: int) -> str:
    return value.strip()[:limit] if isinstance(value, str) else ""


def _part(value: Any) -> float:
    return min(max(float(value), 0.0), 1.0) if isinstance(value, (int, float)) and not isinstance(value, bool) and value == value else 0.0


def read_comments(raw: Any, project_id: str) -> dict[str, Any]:
    """What a file says, checked: {"run", "author", "items"}."""
    if not isinstance(raw, dict) or raw.get("format") != FORMAT:
        raise CommentsError("Ce n’est pas un fichier de commentaires ProtoLab.")
    if raw.get("project") != project_id:
        raise CommentsError("Ces commentaires viennent d’un autre projet.")
    if not isinstance(raw.get("run"), str) or not _ID.fullmatch(raw["run"]) or not isinstance(raw.get("comments"), list):
        raise CommentsError("Ce fichier de commentaires est abîmé.")
    items: dict[str, dict[str, Any]] = {}
    for item in raw["comments"][:MAX_COMMENTS]:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not _ID.fullmatch(item["id"]):
            continue
        text, screen = _text(item.get("text"), 2000), _text(item.get("screen"), 200)
        if text and screen:
            items[item["id"]] = {"id": item["id"], "screen": screen, "screen_name": _text(item.get("screen_name"), 200) or screen, "x": _part(item.get("x")), "y": _part(item.get("y")), "text": text}
    if not items:
        raise CommentsError("Ce fichier ne contient aucun commentaire.")
    return {"run": raw["run"], "author": _text(raw.get("author"), 60) or "Sans nom", "items": list(items.values())}


def _view(project_id: str) -> dict[str, Any]:
    received = sorted(store.list_records(project_id, "comments"), key=lambda record: record["received_at"])
    return {"comments": [{**item, "file": record["id"], "author": record["author"]} for record in received for item in record["items"] if not item.get("removed")]}


@router.get("")
def list_comments(project_id: str) -> dict[str, Any]:
    _project(project_id)
    return _view(project_id)


@router.post("")
def import_comments(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """One file refused does not stop the others."""
    _project(project_id)
    added, errors = 0, []
    for file in files[:200]:
        try:
            content = file.file.read(MAX_FILE + 1)
            if len(content) > MAX_FILE:
                raise CommentsError("Fichier trop gros.")
            try:
                raw = json.loads(content.decode("utf-8-sig"))
            except (ValueError, RecursionError) as exc:
                raise CommentsError("Ce n’est pas un fichier de commentaires ProtoLab.") from exc
            told = read_comments(raw, project_id)
            record = next((item for item in store.list_records(project_id, "comments") if item["run"] == told["run"]), None) \
                or {"id": store.new_id(), "run": told["run"], "received_at": store.now(), "items": []}
            # Already received: what was handled or deleted here stays so.
            known = {item["id"]: item for item in record["items"]}
            added += sum(item["id"] not in known for item in told["items"])
            record["author"] = told["author"]
            record["items"] = list({**known, **{item["id"]: {**{key: known.get(item["id"], {})[key] for key in ("done", "removed") if key in known.get(item["id"], {})}, **item} for item in told["items"]}}.values())
            store.save_record(project_id, "comments", record)
        except CommentsError as exc:
            errors.append({"file": file.filename or "fichier", "message": str(exc)})
    return {**_view(project_id), "added": added, "import_errors": errors}


class CommentChange(BaseModel):
    done: bool | None = None
    removed: bool | None = None


@router.patch("/{file_id}/{comment_id}")
def change_comment(project_id: str, file_id: str, comment_id: str, payload: CommentChange) -> dict[str, Any]:
    _project(project_id)
    try:
        record = store.load_record(project_id, "comments", file_id)
        item = next(item for item in record["items"] if item["id"] == comment_id)
    except (store.NotFound, StopIteration) as exc:
        raise HTTPException(status_code=404, detail="Commentaire introuvable.") from exc
    item.update(payload.model_dump(exclude_none=True))
    store.save_record(project_id, "comments", record)
    return _view(project_id)
