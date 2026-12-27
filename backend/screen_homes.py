"""What was set on a mockup follows it when its screen changes identity.

A screen is « figma_1_3 » as long as nothing plans it, then « ml_new » once a Mapline project, a
diagram or a card of the tree takes its mockup. The links, the behaviours, the chat and the layout
are stored under the id of the screen, but they name the layers of the mockup: they go with it.

Stored in the project as:
    project["homes"] = {frame id: id of the screen its settings are stored under}
An undo brings back the homes together with the settings, so they are always moved from the right place.
"""
from __future__ import annotations

from typing import Any

KEPT_BY_SCREEN = ("behaviors", "chat", "layout")
# In a behaviour or an entry of the chat, the keys whose value is the id of a screen.
REFERENCES = ("target", "screen", "start")


def loose_id(frame_id: str) -> str:
    """The id of a mockup that no planned screen has taken."""
    return f"figma_{frame_id.replace(':', '_').replace(';', '_')}"


def _merge(kind: str, moved: Any, present: Any) -> Any:
    """Both have settings (a project from before the homes): what was set last, on the present screen, wins."""
    if not present or not moved:
        return present or moved
    if kind == "chat":
        return sorted([*moved, *present], key=lambda entry: entry.get("at") or "")
    merged = {**moved, **present}
    for key, value in moved.items():
        if isinstance(value, dict) and isinstance(present.get(key), dict):
            merged[key] = {**value, **present[key]}
    return merged


def _point_to(value: Any, renamed: dict[str, str]) -> Any:
    if isinstance(value, dict):
        return {key: renamed.get(item, item) if key in REFERENCES and isinstance(item, str) else _point_to(item, renamed) for key, item in value.items()}
    if isinstance(value, list):
        return [_point_to(item, renamed) for item in value]
    return value


def settle(project: dict[str, Any], screens: list[dict[str, Any]]) -> bool:
    """Moves the settings to the screens that show their mockups now (not saved here). True when
    something moved."""
    current = {screen["frame"]: screen["id"] for screen in screens if screen.get("frame")}
    ids = {screen["id"] for screen in screens}
    known = project.get("homes") or {}
    moves: dict[str, str] = {}
    for frame_id in {**known, **current}:
        loose = loose_id(frame_id)
        # A mockup no longer shown (removed, or the other format of a screen) keeps its settings under its own id.
        new = current.get(frame_id, loose)
        # Without a home (older projects), the settings lost under the id of the bare mockup are found again.
        old = known.get(frame_id) or (loose if loose not in ids else new)
        if old != new:
            moves[old] = new
    project["homes"] = {frame_id: current.get(frame_id, loose_id(frame_id)) for frame_id in {**known, **current}}
    if not moves:
        return False

    moved = False
    for kind in KEPT_BY_SCREEN:
        stored = project.get(kind) or {}
        leaving = {old: stored[old] for old in moves if stored.get(old)}
        if not leaving:
            continue
        kept = {key: value for key, value in stored.items() if key not in leaving}
        for old, value in leaving.items():
            kept[moves[old]] = _merge(kind, value, kept.get(moves[old]))
        project[kind] = kept
        moved = True

    # A link to a screen that still exists stays on it; only the ids that are gone are replaced.
    renamed = {old: new for old, new in moves.items() if old not in ids and new in ids}
    if not renamed:
        return moved
    for kind in ("behaviors", "chat"):
        after = _point_to(project.get(kind) or {}, renamed)
        if after != (project.get(kind) or {}):
            project[kind], moved = after, True
    profiles = _point_to(project.get("profiles") or [], renamed)
    if profiles != (project.get("profiles") or []):
        project["profiles"], moved = profiles, True
    overrides = project.get("overrides") or {}
    if overrides.get("start") in renamed:
        overrides["start"], moved = renamed[overrides["start"]], True
    by_screen = overrides.get("screens") or {}
    for old, new in renamed.items():
        spec = (by_screen.get(old) or {}).get("spec")
        if spec is not None and (by_screen.get(new) or {}).get("spec") is None:
            by_screen[old] = {key: value for key, value in by_screen[old].items() if key != "spec"}
            if not by_screen[old]:
                by_screen.pop(old)
            by_screen.setdefault(new, {})["spec"] = spec
            moved = True
    return moved
