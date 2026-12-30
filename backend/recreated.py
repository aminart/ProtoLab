"""A screen or a layer drawn again in Figma has a new id: it is recognised, and takes back the id it
had in the project. Everything set on it (links, fields, layout, place in the tree, tests) then stays.

A screen is recognised by its name, its width and what it holds; a layer by its place among the
layers, its name, its text and where it is drawn. In doubt nothing is recognised: a link lost is
said in the dialog of the reimport, a link on the wrong button would go unseen.
"""
from __future__ import annotations

import re
from typing import Any

import reimport_choice
from context_reader import normalize
from figma_reader import iter_nodes

BOXES = ("FRAME", "GROUP", "INSTANCE", "COMPONENT")
ID = re.compile(r"^I?\d+:\d+(;\d+:\d+)*$")


def _kind(node: dict[str, Any]) -> str:
    return "BOX" if node.get("type") in BOXES else str(node.get("type"))


def _children(node: dict[str, Any]) -> list[dict[str, Any]]:
    return [child for child in node.get("children") or [] if isinstance(child, dict)]


def _text(node: dict[str, Any]) -> str:
    return normalize(" ".join(str(item["characters"]) for item in iter_nodes(node) if item.get("characters")))


def _box(node: dict[str, Any]) -> tuple[float, float, float, float] | None:
    box = node.get("absoluteBoundingBox")
    if not isinstance(box, dict) or not box.get("width") or not box.get("height"):
        return None
    return float(box.get("x") or 0), float(box.get("y") or 0), float(box["width"]), float(box["height"])


def _same_place(old: dict[str, Any], new: dict[str, Any], old_frame: dict[str, Any], new_frame: dict[str, Any]) -> bool:
    boxes = [_box(old), _box(new), _box(old_frame), _box(new_frame)]
    if None in boxes:
        return False
    a, b, fa, fb = boxes
    ax, ay, bx, by = a[0] - fa[0], a[1] - fa[1], b[0] - fb[0], b[1] - fb[1]
    shared = max(0.0, min(ax + a[2], bx + b[2]) - max(ax, bx)) * max(0.0, min(ay + a[3], by + b[3]) - max(ay, by))
    return shared / (a[2] * a[3] + b[2] * b[3] - shared) >= 0.5


def _layers(old_frame: dict[str, Any], new_frame: dict[str, Any]) -> dict[str, str]:
    """New layer id → id of the layer it was, for those of a screen that were drawn again."""
    before = {str(node.get("id")): node for node in iter_nodes(old_frame)}
    after = {str(node.get("id")): node for node in iter_nodes(new_frame)}
    found: dict[str, str] = {}
    taken: set[str] = set()

    def lost(node: dict[str, Any]) -> bool:
        return str(node.get("id")) not in after and str(node.get("id")) not in taken

    def fresh(node: dict[str, Any]) -> bool:
        return str(node.get("id")) not in before and str(node.get("id")) not in found

    def alike(old: dict[str, Any], new: dict[str, Any]) -> bool:
        if _kind(old) != _kind(new):
            return False
        was, now = _text(old), _text(new)
        return was == now or _same_place(old, new, old_frame, new_frame)

    def pair(old: dict[str, Any], new: dict[str, Any]) -> None:
        found[str(new.get("id"))] = str(old.get("id"))
        taken.add(str(old.get("id")))
        inside(old, new)

    def inside(old: dict[str, Any], new: dict[str, Any]) -> None:
        """The children of a layer known on both sides: same name and text first, then same name and place."""
        gone, come = [child for child in _children(old) if lost(child)], [child for child in _children(new) if fresh(child)]
        for test in (lambda a, b: a.get("name") == b.get("name") and _text(a) == _text(b), lambda a, b: a.get("name") == b.get("name"),
                     lambda a, b: bool(_text(a)) and _text(a) == _text(b)):
            for child in list(come):
                match = next((item for item in gone if test(item, child) and alike(item, child)), None)
                if match is not None:
                    gone.remove(match)
                    come.remove(child)
                    pair(match, child)

    for node_id, node in after.items():
        if node_id in before:
            inside(before[node_id], node)
    if new_frame.get("id") != old_frame.get("id"):
        inside(old_frame, new_frame)
    # Moved elsewhere in the screen: only when one layer alone has this name and this text, on both sides.
    def alone(nodes: list[dict[str, Any]]) -> dict[tuple[str, str, str], dict[str, Any]]:
        keyed: dict[tuple[str, str, str], list[dict[str, Any]]] = {}
        for node in nodes:
            if _text(node):
                keyed.setdefault((_kind(node), str(node.get("name")), _text(node)), []).append(node)
        return {key: items[0] for key, items in keyed.items() if len(items) == 1}

    gone, come = alone([node for node in before.values() if lost(node)]), alone([node for node in after.values() if fresh(node)])
    for key, node in come.items():
        if key in gone and lost(gone[key]) and fresh(node):
            pair(gone[key], node)
    return found


def _alike_screens(old: dict[str, Any], new: dict[str, Any]) -> bool:
    """Half of what the smaller one holds is in the other, and they have the same width."""
    a, b = _box(old), _box(new)
    if a and b and abs(a[2] - b[2]) > 0.1 * max(a[2], b[2]):
        return False
    held = [{(_kind(node), str(node.get("name")), normalize(str(node.get("characters") or ""))) for node in iter_nodes(frame) if node is not frame} for frame in (old, new)]
    smaller = min(len(held[0]), len(held[1]))
    return smaller > 0 and len(held[0] & held[1]) >= smaller / 2


def recognise(current: dict[str, dict[str, Any]], incoming: list[Any], known: dict[str, str] | None = None) -> dict[str, str]:
    """New id → id in the project, for the screens and the layers of these exports. « known »: what
    earlier imports recognised."""
    frames: dict[str, dict[str, Any]] = {}
    for payload in incoming:
        try:
            frames.update(reimport_choice.frames_of(payload))
        except ValueError:
            continue
    present = {str(node.get("id")) for frame in frames.values() for node in iter_nodes(frame)}
    mapping = {new: old for new, old in (known or {}).items() if new in present and old not in present}
    # Two layers never take the same id.
    taken: set[str] = set()
    mapping = {new: old for new, old in mapping.items() if not (old in taken or taken.add(old))}

    def names(items: dict[str, dict[str, Any]]) -> dict[str, list[str]]:
        out: dict[str, list[str]] = {}
        for frame_id, frame in items.items():
            out.setdefault(normalize(str(frame.get("name") or "")), []).append(frame_id)
        return out

    gone = names({frame_id: entry["frame"] for frame_id, entry in current.items() if frame_id not in frames})
    come = names({frame_id: frame for frame_id, frame in frames.items() if frame_id not in current})
    for name, ids in come.items():
        olds = gone.get(name) or []
        if name and len(ids) == 1 and len(olds) == 1 and ids[0] not in mapping and olds[0] not in taken and _alike_screens(current[olds[0]]["frame"], frames[ids[0]]):
            mapping[ids[0]] = olds[0]
            taken.add(olds[0])
    for frame_id, frame in frames.items():
        entry = current.get(mapping.get(frame_id, frame_id))
        if entry is None:
            continue
        for new, old in _layers(entry["frame"], renamed(frame, mapping) if mapping else frame).items():
            if new not in mapping and old not in taken and old not in present:
                mapping[new] = old
                taken.add(old)
    return mapping


def renamed(value: Any, mapping: dict[str, str]) -> Any:
    """An export with the ids of the project, wherever they are named (layers, links, images of the screens)."""
    if isinstance(value, dict):
        return {(mapping.get(key, key) if key[:1] in "I0123456789" else key): renamed(item, mapping) for key, item in value.items()}
    if isinstance(value, list):
        return [renamed(item, mapping) for item in value]
    if isinstance(value, str) and len(value) < 400 and ID.match(value):
        return mapping.get(value, value)
    return value
