"""Choosing, change by change, what a new Figma export brings.

The two versions of a screen are compared as Figma wrote them (layers are matched by their id).
Each difference is a change with an id; a refused change is taken back in the new version before it
is stored: the rest of the app then sees an ordinary export. The next export still carries what was
refused, so it is offered again, unticked while it is the same.
"""
from __future__ import annotations

import copy
import hashlib
import json
from typing import Any

from figma_reader import default_page_id, iter_nodes, list_pages, load_figma
from wording import plural

GROUPS: dict[str, tuple[str, ...]] = {
    "text": ("characters", "characterStyleOverrides", "styleOverrideTable", "lineTypes", "lineIndentations"),
    "look": ("fills", "strokes", "strokeWeight", "strokeAlign", "strokeDashes", "individualStrokeWeights", "cornerRadius", "rectangleCornerRadii",
             "cornerSmoothing", "effects", "opacity", "style", "blendMode", "background", "backgroundColor", "styles", "fillGeometry", "strokeGeometry",
             "fillOverrideTable"),
    "layout": ("layoutMode", "layoutWrap", "paddingLeft", "paddingRight", "paddingTop", "paddingBottom", "itemSpacing", "counterAxisSpacing",
               "primaryAxisAlignItems", "counterAxisAlignItems", "counterAxisAlignContent", "primaryAxisSizingMode", "counterAxisSizingMode",
               "layoutAlign", "layoutGrow", "layoutSizingHorizontal", "layoutSizingVertical", "layoutPositioning", "constraints", "minWidth", "maxWidth",
               "minHeight", "maxHeight", "clipsContent", "overflowDirection"),
    "link": ("interactions", "reactions", "transitionNodeID", "transitionDuration", "transitionEasing"),
    "visible": ("visible",),
}
NAMED = {key for keys in GROUPS.values() for key in keys}
LOOK_WORDS = {
    "fills": "couleur", "background": "couleur", "backgroundColor": "couleur", "strokes": "bordure", "strokeWeight": "bordure", "strokeAlign": "bordure",
    "individualStrokeWeights": "bordure", "strokeDashes": "bordure", "cornerRadius": "arrondi", "rectangleCornerRadii": "arrondi", "effects": "ombre",
    "opacity": "opacité", "style": "police", "fillGeometry": "dessin", "strokeGeometry": "dessin", "styles": "couleur",
}
METADATA = ("components", "componentSets", "styles")
KEPT_PREFIX = "Gardé › "


def _children(node: dict[str, Any]) -> list[dict[str, Any]]:
    return [child for child in node.get("children") or [] if isinstance(child, dict)]


def _index(root: dict[str, Any]) -> dict[str, tuple[dict[str, Any], dict[str, Any] | None]]:
    """Layer id → (layer, its parent)."""
    found: dict[str, tuple[dict[str, Any], dict[str, Any] | None]] = {}
    stack: list[tuple[dict[str, Any], dict[str, Any] | None]] = [(root, None)]
    while stack:
        node, parent = stack.pop()
        found.setdefault(str(node.get("id")), (node, parent))
        stack.extend((child, node) for child in _children(node))
    return found


def _text_of(node: dict[str, Any]) -> str:
    return " ".join(str(item["characters"]) for item in iter_nodes(node) if item.get("characters")).strip()


def label(node: dict[str, Any]) -> str:
    text = str(node.get("characters") or "") or (_text_of(node) if node.get("type") in ("INSTANCE", "COMPONENT") else "")
    return " ".join(text.split())[:40] or str(node.get("name") or "calque")


def fingerprint(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]


def _own(node: dict[str, Any], keys: tuple[str, ...]) -> dict[str, Any]:
    return {key: node[key] for key in keys if key in node}


def _rest(node: dict[str, Any]) -> dict[str, Any]:
    """What no other change names: places and sizes that follow from the rest, layer names."""
    return {key: value for key, value in node.items() if key not in NAMED and key not in ("children", "id")}


def changes(old: dict[str, Any], new: dict[str, Any]) -> list[dict[str, Any]]:
    """The differences between two versions of a screen, each with an id, what it is, and the layers it touches."""
    before, after = _index(old), _index(new)
    found: list[dict[str, Any]] = []
    adjusted: list[str] = []
    skipped: set[str] = set()  # layers of an instance that changed variant: they come with it

    def add(kind: str, node_id: str, text: str, detail: str, value: Any, nodes: list[str] | None = None) -> None:
        found.append({"id": f"{kind}:{node_id}", "kind": kind, "node": node_id, "label": text, "detail": detail, "print": fingerprint(value), "nodes": nodes or [node_id]})

    def visit(node: dict[str, Any]) -> None:
        node_id = str(node.get("id"))
        was, was_parent = before[node_id]
        parent = after[node_id][1]
        if parent is not None and was_parent is not None and str(parent.get("id")) != str(was_parent.get("id")):
            add("moved", node_id, label(node), f"déplacé dans « {parent.get('name')} »", parent.get("id"))
        if node.get("componentId") != was.get("componentId") or node.get("type") != was.get("type"):
            both = [str(item.get("id")) for item in (*iter_nodes(was), *iter_nodes(node))]
            skipped.update(both)
            add("variant", node_id, label(was), "autre variante ou autre composant", node, list(dict.fromkeys(both)))
            return
        for kind, keys in GROUPS.items():
            mine, theirs = _own(was, keys), _own(node, keys)
            if mine == theirs:
                continue
            if kind == "text":
                same = was.get("characters") == node.get("characters")
                detail = "mise en forme du texte" if same else f"« {str(was.get('characters') or '')[:60]} » → « {str(node.get('characters') or '')[:60]} »"
            elif kind == "look":
                words = [LOOK_WORDS.get(key, "apparence") for key in keys if mine.get(key) != theirs.get(key)]
                detail = ", ".join(dict.fromkeys(words))
            elif kind == "visible":
                detail = "masqué" if node.get("visible") is False else "affiché"
            else:
                detail = {"layout": "disposition et marges", "link": "lien du prototype Figma"}[kind]
            add(kind, node_id, str(node.get("name") or label(node)) if kind == "text" else label(node), detail, theirs)
        if _rest(was) != _rest(node):
            adjusted.append(node_id)
        old_ids = [str(child.get("id")) for child in _children(was)]
        new_ids = [str(child.get("id")) for child in _children(node)]
        common = [item for item in new_ids if item in old_ids]
        if common != [item for item in old_ids if item in new_ids]:
            add("order", node_id, label(node), "ordre des blocs", new_ids)
        for child in _children(node):
            child_id = str(child.get("id"))
            if child_id in before:
                visit(child)
            else:
                add("added", child_id, label(child), f"ajouté dans « {node.get('name')} »", child, [str(item.get("id")) for item in iter_nodes(child)])

    visit(new)
    for node_id, (node, parent) in before.items():
        if node_id not in after and node_id not in skipped and parent is not None and str(parent.get("id")) in after:
            add("removed", node_id, label(node), f"retiré de « {parent.get('name')} »", None, [str(item.get("id")) for item in iter_nodes(node)])
    if adjusted:
        text = plural(len(adjusted), "position ou taille ajustée", "positions ou tailles ajustées")
        found.append({"id": "rest:", "kind": "rest", "node": adjusted[0], "label": text, "detail": "suite des autres changements",
                      "print": fingerprint([_rest(after[item][0]) for item in adjusted]), "nodes": adjusted})
    return found


def _detach(root: dict[str, Any], node_id: str) -> None:
    for node in list(iter_nodes(root)):
        if node.get("children"):
            node["children"] = [child for child in node["children"] if not (isinstance(child, dict) and str(child.get("id")) == node_id)]


def _attach(root: dict[str, Any], node: dict[str, Any], old_parent: dict[str, Any]) -> None:
    """Puts a layer back beside the sibling it followed. Layers that now live elsewhere are left where they are."""
    target = _index(root).get(str(old_parent.get("id")))
    if target is None:
        return
    present = set(_index(root))
    node = copy.deepcopy(node)
    if str(node.get("id")) in present:
        return
    for inner in iter_nodes(node):
        if inner.get("children"):
            inner["children"] = [child for child in inner["children"] if str(child.get("id")) not in present]
    siblings = target[0].setdefault("children", [])
    order = [str(child.get("id")) for child in _children(old_parent)]
    ids = [str(child.get("id")) for child in siblings]
    place = 0
    for earlier in reversed(order[:order.index(str(node.get("id")))]):
        if earlier in ids:
            place = ids.index(earlier) + 1
            break
    siblings.insert(place, node)


def merge(old: dict[str, Any], new: dict[str, Any], refused: set[str]) -> dict[str, Any]:
    """The new version of a screen without the refused changes."""
    listed = changes(old, new)
    kept = [change for change in listed if change["id"] in refused]
    if len(kept) == len(listed):
        return copy.deepcopy(old)
    out = copy.deepcopy(new)
    before = _index(old)
    # In this order: what goes, what comes back, what changes inside, then the order of the blocks.
    rank = {"added": 0, "moved": 1, "removed": 2, "variant": 3, "order": 5}
    for change in sorted(kept, key=lambda item: rank.get(item["kind"], 4)):
        kind, node_id = change["kind"], change["node"]
        was, was_parent = before.get(node_id, (None, None))
        if kind == "added":
            _detach(out, node_id)
            continue
        if kind == "removed":
            _attach(out, was, was_parent)
            continue
        if kind == "moved":
            current = _index(out).get(node_id)
            if current:
                node = current[0]
                _detach(out, node_id)
                _attach(out, {**node, "children": node.get("children")} if node.get("children") else node, was_parent)
            continue
        now = _index(out)
        if kind == "rest":
            for item in change["nodes"]:
                if item in now and item in before:
                    node = now[item][0]
                    for key in list(_rest(node)):
                        node.pop(key)
                    node.update(copy.deepcopy(_rest(before[item][0])))
            continue
        if node_id not in now:
            continue
        node = now[node_id][0]
        if kind == "variant":
            node.clear()
            node.update(copy.deepcopy(was))
        elif kind == "order":
            order = {item: place for place, item in enumerate(str(child.get("id")) for child in _children(was))}
            known = sorted((child for child in _children(node) if str(child.get("id")) in order), key=lambda child: order[str(child.get("id"))])
            node["children"] = [known.pop(0) if str(child.get("id")) in order else child for child in _children(node)]
        else:
            for key in GROUPS[kind]:
                node.pop(key, None)
            node.update(copy.deepcopy(_own(was, GROUPS[kind])))
    return out


# --- Screens inside the files -----------------------------------------------------------------------


def frames_of(payload: Any, page_id: str | None = None) -> dict[str, dict[str, Any]]:
    """The screens of an export, as they are in it (changing one changes the export)."""
    pages = list_pages(load_figma(payload))
    wanted = page_id if any(page["id"] == page_id for page in pages) else default_page_id(pages)
    page = next((page for page in pages if page["id"] == wanted), None)
    return {str(frame.get("id")): frame for frame in (page or {}).get("_frames", [])}


def metadata_of(payload: dict[str, Any]) -> dict[str, dict[str, Any]]:
    figma = load_figma(payload)
    return {"components": dict(figma.components), "componentSets": dict(figma.component_sets), "styles": dict(figma.styles)}


def current_frames(files: list[tuple[dict[str, Any], Any]]) -> dict[str, dict[str, Any]]:
    """Screen id → {"frame", "meta" (component names…), "file"}: the version in the project (the last file wins)."""
    found = {}
    for meta, payload in files:
        try:
            frames = frames_of(payload, meta.get("page_id"))
        except ValueError:
            continue
        names = metadata_of(payload)
        for frame_id, frame in frames.items():
            found[frame_id] = {"frame": frame, "meta": names, "file": meta["name"]}
    return found


def _drop(payload: dict[str, Any], frame_id: str) -> None:
    if isinstance(payload.get("nodes"), dict):
        payload["nodes"] = {key: entry for key, entry in payload["nodes"].items()
                            if not (isinstance(entry, dict) and str((entry.get("document") or {}).get("id")) == frame_id)}
        for entry in payload["nodes"].values():
            if isinstance(entry, dict) and isinstance(entry.get("document"), dict):
                _detach(entry["document"], frame_id)
    root = payload.get("document") if isinstance(payload.get("document"), dict) else payload
    if root.get("children"):
        _detach(root, frame_id)


def choose(payload: dict[str, Any], current: dict[str, dict[str, Any]], refused: dict[str, list[str] | str]) -> dict[str, Any] | None:
    """An export with the refusals applied (screen id → "all", or the ids of the refused changes); None when nothing of it is left."""
    payload = copy.deepcopy(payload)
    frames = frames_of(payload)
    borrowed: dict[str, dict[str, Any]] = {key: {} for key in METADATA}
    for frame_id, frame in frames.items():
        choice = refused.get(frame_id)
        if not choice:
            continue
        known = current.get(frame_id)
        if known is None:
            if choice == "all":
                _drop(payload, frame_id)
            continue
        merged = copy.deepcopy(known["frame"]) if choice == "all" else merge(known["frame"], frame, set(choice))
        frame.clear()
        frame.update(merged)
        for key in METADATA:
            borrowed[key].update(known["meta"][key])
    # The layers taken back may use components the new export no longer names.
    for key, values in borrowed.items():
        if values:
            payload[key] = {**values, **metadata_of(payload)[key]}
    try:
        return payload if frames_of(payload) else None
    except ValueError:
        return None


def kept_export(frame_id: str, known: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """A screen gone from Figma but kept: an export of its own."""
    name = str(known["frame"].get("name") or "Écran").replace("/", "-")[:80]
    return f"{KEPT_PREFIX}{name} · {frame_id}.json", {"nodes": {frame_id: {"document": copy.deepcopy(known["frame"]), **known["meta"]}}}
