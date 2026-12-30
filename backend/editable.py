"""Layers one can type in. Figma knows no field: ProtoLab recognises one by its name (« Input »,
« Champ »…). Any other box or text becomes a field here, or a field recognised by mistake stops
being one:

    project["layout"][screen_id]["editable"] = {layer id: true | false}

The layer keeps its id, so its links, its rules and the import of the mockup again still find it.
"""
from __future__ import annotations

from typing import Any

from figma_reader import MULTILINE, iter_nodes, normalize

VALUE = "~value"
MAX_TEXTS = 3
# What places a layer among its neighbours: it stays on the field when a text becomes one.
PLACE = ("position", "left", "top", "right", "bottom", "zIndex", "flex", "flexGrow", "flexShrink", "alignSelf", "margin", "transform",
         "width", "minWidth", "maxWidth", "height", "minHeight", "maxHeight", "opacity")
PLACEHOLDER = {"fontSize": "16px", "lineHeight": "24px", "color": "#667085"}


class NotEditable(ValueError):
    pass


def _px(value: Any) -> float | None:
    try:
        return float(str(value).removesuffix("px"))
    except ValueError:
        return None


def _rect(node: dict[str, Any]) -> tuple[float, float, float, float] | None:
    """The place of a layer in a frame without auto layout."""
    style = node.get("style") or {}
    if style.get("position") != "absolute":
        return None
    left, top = _px(style.get("left")), _px(style.get("top"))
    if left is None or top is None:
        return None
    return left, top, _px(style.get("width")) or 0.0, _px(style.get("height")) or 0.0


def _texts(node: dict[str, Any]) -> list[dict[str, Any]]:
    return [item for item in iter_nodes(node) if item.get("type") == "text"]


def _drawn(node: dict[str, Any]) -> bool:
    """A box one sees: with a border, a background, a shadow."""
    style = node.get("style") or {}
    return any(style.get(key) not in (None, "", "none", "transparent") for key in ("border", "borderBottom", "borderTop", "boxShadow", "backgroundColor"))


def _over(box: dict[str, Any], siblings: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The text laid over an empty rectangle, in a frame without auto layout."""
    place = _rect(box)
    if box.get("children") or not place:
        return None
    for item in siblings:
        spot = _rect(item) if item.get("type") == "text" else None
        if spot and place[0] <= spot[0] < place[0] + place[2] and place[1] <= spot[1] < place[1] + place[3]:
            return item
    return None


def _parents(root: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {child["id"]: node for node in iter_nodes(root) for child in node.get("children") or []}


def field_of(root: dict[str, Any], node_id: str) -> str:
    """The layer that becomes the field: the box drawn around a text rather than the text itself."""
    nodes = {node["id"]: node for node in iter_nodes(root)}
    node = nodes.get(node_id)
    if node is None or node is root or node.get("type") not in ("box", "text"):
        raise NotEditable("Cet élément ne peut pas devenir un champ.")
    parents = _parents(root)
    around = parents[node_id]
    while around is not root:
        if around.get("role") == "input":
            return around["id"]
        around = parents[around["id"]]
    if node["type"] == "text":
        parent = parents[node_id]
        if parent is not root and len(_texts(parent)) == 1 and _drawn(parent):
            return parent["id"]
        under = next((item for item in parent.get("children") or [] if item.get("type") == "box" and _drawn(item) and _over(item, [node])), None)
        return under["id"] if under else node_id
    if len(_texts(node)) > MAX_TEXTS or (node.get("role") != "input" and any(item.get("role") == "input" for item in iter_nodes(node))):
        raise NotEditable("Cet élément en contient plusieurs : sélectionnez seulement le champ.")
    return node_id


def _label(field: dict[str, Any], parent: dict[str, Any] | None) -> str:
    """The text just before the field, or just above it: its label."""
    siblings = (parent or {}).get("children") or []
    index = next((at for at, item in enumerate(siblings) if item["id"] == field["id"]), 0)
    place = _rect(field)
    if place:
        above = [(place[1] - spot[1], item) for item in siblings if item.get("type") == "text" and (spot := _rect(item)) and 0 < place[1] - spot[1] <= 40 and abs(spot[0] - place[0]) <= 24]
        found = min(above, key=lambda entry: entry[0])[1] if above else None
    else:
        found = siblings[index - 1] if index and siblings[index - 1].get("type") == "text" else None
    text = str((found or {}).get("text") or "").strip()
    return text if len(text) <= 60 else ""


def add_value(box: dict[str, Any], field_id: str) -> dict[str, Any]:
    """The text a field without any (an empty box) is typed in."""
    value = {"id": f"{field_id}{VALUE}", "name": "Value", "type": "text", "text": "", "style": {**PLACEHOLDER, "width": "100%"}}
    style = box.setdefault("style", {})
    if not box.get("children") and style.get("display") != "flex":
        style.update({"display": "flex", "alignItems": "center", "padding": style.get("padding") or "0px 12px"})
    box["children"] = [value, *(box.get("children") or [])]
    return value


def _stretch(value: dict[str, Any], box: dict[str, Any]) -> None:
    """A text is as wide as what it says; what is typed takes the room there is."""
    style = dict(value.get("style") or {})
    if style.get("position") == "absolute":
        left = style.get("left", "12px")
        style.pop("width", None)
        width = _px((box.get("style") or {}).get("width"))
        style["width"] = f"{max(40.0, width - 2 * (_px(left) or 0)):g}px" if width else f"calc(100% - 2 * {left})"
    elif not (style.get("flex") or style.get("alignSelf") == "stretch"):
        style.pop("width", None)
        style.pop("flexShrink", None)
        row = (box.get("style") or {}).get("flexDirection", "row") == "row"
        style.update({"flex": "1 1 auto"} if row else {"alignSelf": "stretch"})
    value["style"] = style


def _make(node: dict[str, Any], parent: dict[str, Any] | None) -> dict[str, Any]:
    field = {key: item for key, item in node.items() if key not in ("nav", "reactions", "change", "spans", "text")}
    if node["type"] == "text":
        style = node.get("style") or {}
        place = {key: item for key, item in style.items() if key in PLACE}
        if "width" not in place and "flex" not in place and place.get("alignSelf") != "stretch":
            place["width"] = "200px"
        value = {"id": f"{node['id']}{VALUE}", "name": "Value", "type": "text", "text": node.get("text") or "",
                 "style": {**{key: item for key, item in style.items() if key not in PLACE}, "flex": "1 1 auto"}}
        field.update({"type": "box", "style": {"boxSizing": "border-box", **place, "display": "flex", "alignItems": "center"}, "children": [value]})
        box = field
    else:
        texts = _texts(field)
        box = next((item for item in iter_nodes(field) if item is not field and item.get("type") == "box" and _drawn(item) and (_texts(item) or not texts or len(texts) == 1)), field)
        # A first text outside the box is the label; the field is typed in the box.
        inside = _texts(box)
        value = inside[0] if inside and (box is not field or len(inside) == 1) else inside[1] if len(inside) > 1 else add_value(box, field["id"])
        if inside:
            _stretch(value, box)
    label = next((str(item.get("text") or "").strip() for item in _texts(field) if item is not value), "") or _label(node, parent)
    names = normalize(f"{node.get('name') or ''} {label}")
    height = _px((box.get("style") or {}).get("height")) or 0
    field["role"] = "input"
    field["typed"] = True
    field["input"] = {"box": box["id"], "valueText": value["id"], "placeholder": value.get("text") or "", "label": label,
                      "multiline": height >= 72 or bool(MULTILINE.search(names) and not (0 < height < 64))}
    return field


def _deep(node: dict[str, Any]) -> dict[str, Any]:
    out = {**node, "style": dict(node.get("style") or {})}
    if "children" in node:
        out["children"] = [_deep(child) for child in node["children"] or []]
    return out


def apply(root: dict[str, Any], marks: dict[str, bool] | None) -> dict[str, Any]:
    """The screen with its fields as chosen in ProtoLab."""
    if not marks:
        return root

    def visit(node: dict[str, Any], parent: dict[str, Any] | None) -> dict[str, Any]:
        wanted = marks.get(node["id"]) if parent is not None else None
        if wanted and node.get("type") in ("box", "text"):
            return _make(_deep(node), parent)
        node = dict(node)
        if wanted is False and node.get("role") == "input":
            node.pop("role")
            node.pop("input", None)
        if node.get("children"):
            children = list(node["children"])
            for box in [item for item in children if marks.get(item["id"]) and item.get("type") == "box"]:
                text = _over(box, children)
                if text:
                    # Drawn as a rectangle under a text: the text goes in it.
                    (x, y, width, height), (left, top, *_rest) = _rect(box), _rect(text)  # type: ignore[misc]
                    inner = {**text, "style": {**text["style"], "left": f"{left - x:g}px", "top": f"{top - y:g}px"}}
                    children = [{**box, "children": [inner]} if item is box else item for item in children if item is not text]
            shown = {**node, "children": children}
            node["children"] = [visit(child, shown) for child in children]
        return node

    return visit(root, None)


def change(marks: dict[str, bool] | None, root: dict[str, Any], node_id: str, on: bool) -> tuple[dict[str, bool], str]:
    """The marks with this layer a field or not, and the layer that is one (root: the screen without any mark)."""
    marks = dict(marks or {})
    original = node_id.removesuffix(VALUE) if node_id.endswith(VALUE) else node_id
    target = field_of(root, original)
    node = next(item for item in iter_nodes(root) if item["id"] == target)
    marks.pop(target, None)
    known = node.get("role") == "input"
    if on and (not known or node.get("nav") or node.get("reactions")):
        marks[target] = True
    elif not on and known:
        marks[target] = False
    return marks, target
