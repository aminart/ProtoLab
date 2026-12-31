"""React components of the design system: imported once, there in every project.

    <config>/libraries/react.json = {"react": {"files", "components"}, "links": {figma_key: link}, "stored": {path: {"source", "code", "at"}}}

Same shapes as those of a project (react_components.py). Their paths start with PREFIX, so neither
their files nor their identifiers are ever mixed up with those of a project. A link to one of them is
shared too: a component of Figma keeps its key from one mockup to the next. What a project chose for
itself wins, « keep the Figma layers » included.
"""
from __future__ import annotations

from typing import Any

import project_store as store
import react_components as react
from react_components import PREFIX
from react_imports import missing


def is_shared(path: str) -> bool:
    return path.startswith(PREFIX)


def load() -> dict[str, Any]:
    saved = store.load_shared_react() or {}
    return {"react": saved.get("react") or {"files": [], "components": []}, "links": saved.get("links") or {}, "stored": saved.get("stored") or {}}


def summary(shared: dict[str, Any] | None = None) -> dict[str, Any]:
    """For the page of the design system: the paths as the user knows them."""
    shared = shared or load()
    known = shared["react"]
    return {"files": [{**item, "path": item["path"].removeprefix(PREFIX)} for item in known["files"]],
            "components": [{"id": item["id"], "name": item["name"], "file": item["file"].removeprefix(PREFIX)} for item in known["components"]],
            "missing": missing(shared["stored"], True)}


def add(files: list[dict[str, Any]]) -> dict[str, Any]:
    """`files`: with or without the prefix. Raises ReactError."""
    shared = load()
    named = [{**item, "path": item["path"] if is_shared(item["path"]) else PREFIX + item["path"]} if isinstance(item.get("path"), str) else item for item in files]
    shared["react"] = react.add_files(shared["react"], shared["stored"], named, store.now())
    store.save_shared_react(shared)
    return shared


def remove(path: str | None) -> bool:
    """One file, or all of them (None). The links stay: imported again, the components find them back."""
    shared = load()
    if path is None:
        shared["stored"] = {}
    elif shared["stored"].pop(path if is_shared(path) else PREFIX + path, None) is None:
        return False
    shared["react"] = react.describe(shared["react"], shared["stored"])
    store.save_shared_react(shared)
    return True


def set_link(key: str, link: dict[str, Any] | None) -> None:
    shared = load()
    if link is None:
        shared["links"].pop(key, None)
    else:
        shared["links"][key] = link
    store.save_shared_react(shared)


def everything(project: dict[str, Any]) -> dict[str, Any]:
    """What a project can use: its own components, then those of the design system (« shared »), and the links in force."""
    own, shared = project.get("react") or {"files": [], "components": []}, load()
    components = [*own["components"], *({**item, "shared": True} for item in shared["react"]["components"])]
    known = {item["id"] for item in components}
    common = {key: link for key, link in shared["links"].items() if link.get("component") in known}
    mine = {key: link for key, link in (project.get("react_links") or {}).items() if link.get("component") is None or link["component"] in known}
    return {"saved": {"files": own["files"], "components": components}, "stored": {**store.read_react(project), **shared["stored"]},
            "links": {**common, **mine}, "common": common, "mine": mine}


def neighbours(project: dict[str, Any], path: str | None) -> dict[str, dict[str, str]]:
    """The files a file can import: those of the same place."""
    return load()["stored"] if path and is_shared(path) else store.read_react(project)
