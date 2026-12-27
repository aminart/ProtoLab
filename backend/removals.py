"""What the bins of the editor remove (a Figma export, the images, the Mapline tree, a spec…), kept
aside so that « Annuler » brings it back, files included.

The files go to `trash/<id>/` in the folder of the project; the values come back from the copy of the
project the history keeps. A folder of the trash lives as long as the change it belongs to."""
from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

import project_store as store
from library_reader import _upgrade

# What replaces a value of the project once removed.
EMPTY: dict[str, Any] = {"context": None, "mapline": None, "library": None, "images": {"fills": {}, "renders": {}}}


def _paths(kind: str, target: str | None) -> list[str]:
    if kind in ("figma", "spec") and not (target and store.SAFE_ID.match(target)):
        return []
    return {"figma": [f"figma/{target}.json"], "spec": [f"specs/{target}.md"], "context": ["context.md"],
            "mapline": ["mapline.json"], "images": ["images"]}.get(kind, [])


def _list_of(project: dict[str, Any], kind: str) -> tuple[dict[str, Any], str]:
    """Where the removed item sits: a list of the project, or the files of its library."""
    if kind == "library_file":
        project["library"] = _upgrade(project.get("library"))
        return project["library"], "files"
    return project, {"figma": "figma_files", "spec": "specs"}[kind]


def take_away(project: dict[str, Any], kind: str, target: str | None = None) -> dict[str, Any]:
    """Removes it from the project (not saved here) and keeps its files aside. The change under way
    remembers it."""
    folder = store.project_dir(project["id"])
    trash = store.new_id()
    for relative in _paths(kind, target):
        source = folder / relative
        if source.exists():
            goal = folder / "trash" / trash / relative
            goal.parent.mkdir(parents=True, exist_ok=True)
            source.rename(goal)
    if kind == "react":
        import react_components as react

        stored = store.read_react(project)
        code = stored.pop(target or "", None)
        if code is not None:
            store.write_json(folder / "trash" / trash / "react.json", code)
        project["react"] = react.describe(project.get("react"), stored)
        store.write_react(project["id"], stored)
    elif kind in EMPTY:
        project[kind] = {key: dict(value) for key, value in EMPTY[kind].items()} if EMPTY[kind] else None
    else:
        holder, key = _list_of(project, kind)
        holder[key] = [item for item in holder.get(key) or [] if item["id"] != target]
        if kind == "library_file" and not holder[key]:
            project["library"] = None
    removed = {"kind": kind, "target": target, "trash": trash}
    change = store.CHANGE.get()
    if change is not None:
        change["removed"] = removed
    return removed


def _move_back(source: Path, goal: Path) -> None:
    """Never over a file imported since."""
    if source.is_dir():
        for item in source.iterdir():
            _move_back(item, goal / item.name)
    elif source.is_file() and not goal.exists():
        goal.parent.mkdir(parents=True, exist_ok=True)
        source.rename(goal)


def put_back(project: dict[str, Any], before: dict[str, Any], removed: dict[str, Any]) -> bool:
    """Brings back what was removed, beside what was imported since. False when something else took
    its place (another Mapline project, another context): that one stays."""
    kind, target = removed["kind"], removed.get("target")
    folder = store.project_dir(project["id"])
    trash = folder / "trash" / removed["trash"]
    if kind == "react":
        import react_components as react

        if not (trash / "react.json").is_file():
            return False
        stored = store.read_react(project)
        if target in stored:
            return False
        stored[target] = store.read_json(trash / "react.json")
        now = project.get("react") or {}
        known = {item["id"] for item in now.get("components") or []}
        # The settings of its components (« props » added by hand) come from the copy of the project.
        described = {**(before.get("react") or {}), **now}
        described["components"] = (now.get("components") or []) + [item for item in (before.get("react") or {}).get("components") or [] if item["id"] not in known]
        store.write_react(project["id"], stored)
        project["react"] = react.describe(described, stored)
        return True
    if kind == "images":
        old, now = before.get("images") or {}, project.get("images") or {}
        project["images"] = {**old, **now, **{key: {**(old.get(key) or {}), **(now.get(key) or {})} for key in ("fills", "renders")}}
    elif kind in EMPTY:
        if project.get(kind):
            return False
        project[kind] = before.get(kind)
    else:
        holder, key = _list_of(project, kind)
        items = list(holder.get(key) or [])
        old = [item for item in _list_of(before, kind)[0].get(key) or [] if item["id"] == target]
        if not old or any(item["id"] == target or item.get("name") == old[0].get("name") for item in items):
            return False
        place = next(index for index, item in enumerate(_list_of(before, kind)[0][key]) if item["id"] == target)
        items.insert(min(place, len(items)), old[0])
        holder[key] = items
    for relative in _paths(kind, target):
        _move_back(trash / relative, folder / relative)
    return True


def purge(project_id: str, stacks: list[list[dict[str, Any]]]) -> None:
    """Deletes the files kept for changes that left the history."""
    root = store.project_dir(project_id) / "trash"
    if not root.is_dir():
        return
    wanted = {item["removed"]["trash"] for stack in stacks for item in stack if item.get("removed")}
    for folder in root.iterdir():
        if folder.name not in wanted:
            shutil.rmtree(folder, ignore_errors=True)
