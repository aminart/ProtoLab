"""Changes of layout made in ProtoLab, without going back to Figma: a block moved up or down among
its siblings, hidden, or duplicated. Saved per screen:

    project["layout"][screen_id] = {"order": {parent_id: [child ids]}, "hidden": [node ids], "copies": {node_id: n},
                                    "added": [block, …], "texts": {node_id: text}}   (free_screens.py)
                                    "editable": {node_id: bool},   (editable.py)
                                    "kept": {node_id: {variable: value}}}   (kept_values.py)

Applied to the screen's tree when the model is built; listed as differences with Figma.
"""
from __future__ import annotations

import copy
from typing import Any

OPERATIONS = ("up", "down", "hide", "show", "duplicate", "unduplicate", "after")


class LayoutError(ValueError):
    pass


def _find(root: dict[str, Any], node_id: str) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    stack = [(root, None)]
    while stack:
        node, parent = stack.pop()
        if node.get("id") == node_id:
            return node, parent
        stack.extend((child, node) for child in node.get("children") or [])
    return None, None


def change(layout: dict[str, Any], root: dict[str, Any], node_id: str, operation: str, after: str | None = None) -> dict[str, Any]:
    """Applies one operation to the saved layout of a screen (root: the screen as in Figma, with
    the copies already made). « after »: put right after this sibling (None: first)."""
    if operation not in OPERATIONS:
        raise LayoutError("Opération inconnue.")
    layout = copy.deepcopy(layout or {})
    shown = apply(root, layout, keep_hidden=True)
    node, parent = _find(shown, node_id)
    if node is None or (parent is None and operation != "show"):
        raise LayoutError("Ce bloc n’existe plus dans la maquette.")
    if operation in ("up", "down"):
        ids = [child["id"] for child in parent.get("children") or []]
        index = ids.index(node_id)
        other = index - 1 if operation == "up" else index + 1
        if 0 <= other < len(ids):
            ids[index], ids[other] = ids[other], ids[index]
            layout.setdefault("order", {})[parent["id"]] = ids
    elif operation == "after":
        ids = [child["id"] for child in parent.get("children") or [] if child["id"] != node_id]
        if after is not None and after not in ids:
            raise LayoutError("Ce bloc ne peut changer de place que parmi ses voisins.")
        ids.insert(ids.index(after) + 1 if after is not None else 0, node_id)
        layout.setdefault("order", {})[parent["id"]] = ids
    elif operation == "hide":
        layout["hidden"] = sorted(set(layout.get("hidden") or []) | {node_id})
    elif operation == "show":
        layout["hidden"] = [item for item in layout.get("hidden") or [] if item != node_id]
    elif operation == "duplicate":
        original = node_id.split("~c")[0]
        layout.setdefault("copies", {})[original] = int((layout.get("copies") or {}).get(original, 0)) + 1
    elif operation == "unduplicate":
        original = node_id.split("~c")[0]
        count = int((layout.get("copies") or {}).get(original, 0)) - 1
        if count > 0:
            layout["copies"][original] = count
        else:
            (layout.get("copies") or {}).pop(original, None)
    return {key: value for key, value in layout.items() if value}


def _copy(node: dict[str, Any], suffix: str) -> dict[str, Any]:
    out = {**node, "id": f"{node['id']}{suffix}"}
    if node.get("input"):
        # The copy of a field is typed in its own box.
        out["input"] = {**node["input"], **{key: f"{node['input'][key]}{suffix}" for key in ("box", "valueText") if node["input"].get(key)}}
    if node.get("children"):
        out["children"] = [_copy(child, suffix) for child in node["children"]]
    return out


def apply(root: dict[str, Any] | None, layout: dict[str, Any] | None, keep_hidden: bool = True) -> dict[str, Any] | None:
    """The screen with its layout changes. Hidden blocks are kept, marked, so that the editor can
    show them faded and put them back; the player leaves them out."""
    if not root or not layout:
        return root
    order = layout.get("order") or {}
    hidden = set(layout.get("hidden") or [])
    copies = layout.get("copies") or {}

    def visit(node: dict[str, Any]) -> dict[str, Any]:
        node = dict(node)
        if node["id"] in hidden:
            node["layout_hidden"] = True
        children = []
        for child in node.get("children") or []:
            children.append(visit(child))
            for index in range(int(copies.get(child["id"], 0))):
                duplicate = visit(_copy(child, f"~c{index + 1}"))
                duplicate["layout_copy"] = True
                children.append(duplicate)
        children = [child for child in children if child is not None]
        if node.get("children") is not None:
            wanted = order.get(node["id"])
            if wanted:
                rank = {node_id: index for index, node_id in enumerate(wanted)}
                # A block the order does not know (come from Figma since, or a copy) follows the one before it.
                keys, last = {}, -1
                for index, child in enumerate(children):
                    last = rank.get(child["id"], last)
                    keys[child["id"]] = (last, 0 if child["id"] in rank else 1, index)
                children = sorted(children, key=lambda child: keys[child["id"]])
            node["children"] = [child for child in children if child is not None]
        if not keep_hidden and node.get("layout_hidden"):
            return None  # type: ignore[return-value]
        return node

    return visit(root)


def differences(root: dict[str, Any] | None, layout: dict[str, Any] | None) -> list[str]:
    """The layout changes of a screen, said for the user."""
    if not root or not layout:
        return []
    names: dict[str, str] = {}
    labels: dict[str, str] = {}
    stack = [root]
    while stack:
        node = stack.pop()
        names[node["id"]] = node.get("name") or "Bloc"
        labels[node["id"]] = (node.get("input") or {}).get("label") or (node.get("input") or {}).get("placeholder") or ""
        stack.extend(node.get("children") or [])
    # Only the changes that still apply: a block removed from Figma since is left out.
    lines = []
    for parent_id in layout.get("order") or {}:
        if parent_id in names:
            lines.append(f"Ordre des blocs changé dans « {names[parent_id]} »")
    for node_id in layout.get("hidden") or []:
        if node_id.split("~c")[0] in names:
            lines.append(f"« {names[node_id.split('~c')[0]]} » masqué")
    for node_id, count in (layout.get("copies") or {}).items():
        if node_id in names:
            lines.append(f"« {names[node_id]} » dupliqué ({count})")
    for node_id, text in (layout.get("texts") or {}).items():
        if node_id in names:
            lines.append(f"Texte changé : « {text[:40]}{'…' if len(text) > 40 else ''} »")
    for node_id, on in (layout.get("editable") or {}).items():
        if node_id in names:
            lines.append(f"« {labels.get(node_id) or names[node_id]} » {'devient un champ' if on else 'n’est plus un champ'}")
    for node_id, values in (layout.get("kept") or {}).items():
        if node_id.split("~c")[0] in names:
            lines.append(f"« {names[node_id.split('~c')[0]]} » retient : {', '.join(str(value) for value in values.values())}")
    for block in layout.get("added") or []:
        lines.append(f"« {names.get(block['id'], 'Bloc')} » ajouté")
    return lines
