"""Screens composed in ProtoLab, at the size of one's choice, from blocks: the components of the
design system, the imported React components, and simple blocks (text, button, field…).

    project["free_screens"] = [{"id", "name", "width", "height", "background", "direction", "gap", "padding",
                                "align", "justify", "blocks": [block, …]}]
    block = {"id", "kind", "width": "auto" | "fill" | px, "height": "auto" | px, "x", "y" (placed freely), …}

Each becomes a frame like the ones read in Figma: it is placed in the tree, linked, made
interactive, tested and exported the same way. The same blocks can be added to a mockup of Figma.
"""
from __future__ import annotations

import re
from typing import Any

import editable
from components import component_key, library_sets, rest_variant
from figma_reader import iter_nodes
from library_reader import merged_components

KINDS = {"text", "button", "input", "checkbox", "image", "divider", "spacer", "box", "component", "react"}
TEXT_SIZES = {"title": ("26px", "34px", "700"), "subtitle": ("19px", "26px", "600"), "body": ("16px", "24px", "400"), "caption": ("13px", "18px", "400")}
ALIGN = {"start": "flex-start", "center": "center", "end": "flex-end", "stretch": "stretch"}
JUSTIFY = {"start": "flex-start", "center": "center", "end": "flex-end", "between": "space-between"}
LOOKS = ("primary", "secondary", "link")
SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
COLOR = re.compile(r"^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3}(?:[0-9a-fA-F]{2})?)?$")
MAX_BLOCKS = 400
MAX_DEPTH = 8
MAX_SCREENS = 200


class FreeScreenError(ValueError):
    pass


# --- Checking what the editor sends ---------------------------------------------------------------------


def _number(value: Any, low: float, high: float, default: float) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
        return int(default)
    return int(min(max(value, low), high))


def _color(value: Any) -> str | None:
    if value in (None, ""):
        return None
    if not isinstance(value, str) or not COLOR.match(value):
        raise FreeScreenError("Couleur refusée : écrivez-la comme #1D2939.")
    return value


def _strings(value: Any, limit: int = 60) -> dict[str, str]:
    if not isinstance(value, dict):
        return {}
    return {str(key)[:300]: str(item)[:2000] for key, item in list(value.items())[:limit] if isinstance(item, str)}


def _layout(raw: dict[str, Any], direction: str, gap: int, padding: int) -> dict[str, Any]:
    return {
        "direction": raw.get("direction") if raw.get("direction") in ("row", "column") else direction,
        "gap": _number(raw.get("gap"), 0, 400, gap), "padding": _number(raw.get("padding"), 0, 400, padding),
        "align": raw.get("align") if raw.get("align") in ALIGN else "stretch" if direction == "column" else "center",
        "justify": raw.get("justify") if raw.get("justify") in JUSTIFY else "start",
    }


def _clean_block(raw: Any, seen: set[str], depth: int) -> dict[str, Any]:
    if not isinstance(raw, dict) or raw.get("kind") not in KINDS:
        raise FreeScreenError("Bloc inconnu.")
    if depth > MAX_DEPTH:
        raise FreeScreenError(f"{MAX_DEPTH} niveaux de blocs au plus.")
    block_id = raw.get("id")
    if not isinstance(block_id, str) or not SAFE_ID.match(block_id) or block_id in seen:
        raise FreeScreenError("Identifiant de bloc invalide.")
    seen.add(block_id)
    if len(seen) > MAX_BLOCKS:
        raise FreeScreenError(f"{MAX_BLOCKS} blocs au plus par écran.")
    kind = raw["kind"]
    block: dict[str, Any] = {"id": block_id, "kind": kind}
    width, height = raw.get("width"), raw.get("height")
    block["width"] = width if width in ("auto", "fill") else _number(width, 1, 6000, 200) if width is not None else "fill"
    block["height"] = "auto" if height in (None, "auto") else _number(height, 1, 12000, 48)
    if raw.get("x") is not None or raw.get("y") is not None:
        block["x"], block["y"] = _number(raw.get("x"), -2000, 8000, 0), _number(raw.get("y"), -2000, 14000, 0)
    if kind == "text":
        block |= {"text": str(raw.get("text") or "")[:4000], "size": raw.get("size") if raw.get("size") in TEXT_SIZES else "body",
                  "color": _color(raw.get("color")), "align": raw.get("align") if raw.get("align") in ("start", "center", "end") else "start"}
    elif kind == "button":
        block |= {"text": str(raw.get("text") or "")[:200], "look": raw.get("look") if raw.get("look") in LOOKS else "primary"}
    elif kind == "input":
        block |= {"label": str(raw.get("label") or "")[:200], "placeholder": str(raw.get("placeholder") or "")[:200], "multiline": bool(raw.get("multiline"))}
    elif kind == "checkbox":
        block["label"] = str(raw.get("label") or "")[:300]
    elif kind == "image":
        block["radius"] = _number(raw.get("radius"), 0, 999, 0)
    elif kind == "box":
        block |= _layout(raw, "column", 12, 0) | {"background": _color(raw.get("background")), "border": _color(raw.get("border")), "radius": _number(raw.get("radius"), 0, 999, 0)}
        block["children"] = [_clean_block(child, seen, depth + 1) for child in raw.get("children") or []]
        for child in block["children"]:
            child.pop("x", None)
            child.pop("y", None)
    elif kind == "component":
        block |= {"key": str(raw.get("key") or "")[:200], "props": _strings(raw.get("props")), "texts": _strings(raw.get("texts"))}
    elif kind == "react":
        props = raw.get("props") if isinstance(raw.get("props"), dict) else {}
        block |= {"component": str(raw.get("component") or "")[:64],
                  "props": {str(key)[:80]: value[:2000] if isinstance(value, str) else value for key, value in list(props.items())[:80] if isinstance(value, (str, bool, int, float))}}
    return block


def clean_block(raw: dict[str, Any]) -> dict[str, Any]:
    return _clean_block(raw, set(), 1)


def clean(raw: dict[str, Any], screen_id: str) -> dict[str, Any]:
    seen: set[str] = set()
    return {
        "id": screen_id, "name": str(raw.get("name") or "").strip()[:120] or "Écran sans nom",
        "width": _number(raw.get("width"), 200, 4000, 390), "height": _number(raw.get("height"), 200, 10000, 844),
        "background": _color(raw.get("background")) or "#FFFFFF", **_layout(raw, "column", 16, 24),
        "blocks": [_clean_block(block, seen, 1) for block in raw.get("blocks") or []],
    }


# --- Blocks added to a mockup of Figma --------------------------------------------------------------------
#
#    project["layout"][screen_id]["added"] = [{…block, "in": id of the layer it is in, "after": id of the layer before it, or None}]
#    project["layout"][screen_id]["texts"] = {layer id: text}
#
# They hold on to the layers around them: an import of the mockup again leaves them where they are.


def clean_added(raw: Any) -> list[dict[str, Any]]:
    seen: set[str] = set()
    blocks = []
    for item in raw if isinstance(raw, list) else []:
        block = _clean_block(item, seen, 1)
        parent, after = item.get("in"), item.get("after")
        if not isinstance(parent, str) or len(parent) > 300 or (after is not None and (not isinstance(after, str) or len(after) > 300)):
            raise FreeScreenError("Place du bloc invalide.")
        blocks.append({**block, "in": parent, "after": after})
    return blocks


def complete(root: dict[str, Any], layout: dict[str, Any], theme: dict[str, str], components: dict[str, list[dict[str, Any]]], react: dict[str, str]) -> dict[str, Any]:
    """The mockup with the texts changed and the blocks added in ProtoLab. A block whose place is gone
    from the mockup goes at the end of the screen, never lost."""
    texts = layout.get("texts") or {}

    def visit(node: dict[str, Any]) -> dict[str, Any]:
        node = dict(node)
        if node.get("type") == "text" and node["id"] in texts:
            node["text"] = texts[node["id"]]
            node.pop("spans", None)
        if node.get("input") and node["input"].get("valueText") in texts:
            node["input"] = {**node["input"], "placeholder": texts[node["input"]["valueText"]]}
        if node.get("children") is not None:
            node["children"] = [visit(child) for child in node["children"]]
        return node

    root = visit(root)
    places = {node["id"]: node for node in iter_nodes(root) if node.get("type") == "box"}
    for block in layout.get("added") or []:
        parent = places.get(block["in"]) or root
        style = parent.get("style") or {}
        built = _block(block, theme, components, react, "row" if style.get("display") == "flex" and style.get("flexDirection", "row") == "row" else "column")
        built["added"] = True
        if "x" in block and not style.get("position"):
            parent["style"] = {**style, "position": "relative"}
        children = parent.setdefault("children", [])
        at = next((index + 1 for index, child in enumerate(children) if child["id"] == block["after"]), 0 if block["after"] is None and parent["id"] == block["in"] else len(children))
        children.insert(at, built)
        places[built["id"]] = built
    return editable.apply(root, layout.get("editable"))


def set_text(block: dict[str, Any], built: dict[str, Any], node_id: str, text: str) -> bool:
    """Changes, in a block, the text shown by one of its layers (built: the block as drawn)."""
    kind, layer = block["kind"], node_id.partition("~")[2]
    if kind in ("text", "button"):
        block["text"] = text
    elif kind == "input" and layer == "value":
        block["placeholder"] = text
    elif kind in ("input", "checkbox"):
        block["label"] = text
    elif kind == "component":
        path = _paths(built).get(node_id)
        if not path:
            return False
        block["texts"] = {**(block.get("texts") or {}), path: text}
    else:
        return False
    return True


def _paths(root: dict[str, Any]) -> dict[str, str]:
    """Layer id → its path of names under a component, as in components.py (« /Label », « /Item#2 »)."""
    paths: dict[str, str] = {}

    def visit(node: dict[str, Any], path: str) -> None:
        paths[node["id"]] = path
        seen: dict[str, int] = {}
        for child in node.get("children") or []:
            name = child.get("name") or ""
            seen[name] = seen.get(name, 0) + 1
            visit(child, f"{path}/{name}{'#' + str(seen[name]) if seen[name] > 1 else ''}")

    visit(root, "")
    return paths


def find_block(blocks: list[dict[str, Any]], block_id: str) -> dict[str, Any] | None:
    for block in blocks:
        found = block if block["id"] == block_id else find_block(block.get("children") or [], block_id)
        if found:
            return found
    return None


# --- The frame of a screen --------------------------------------------------------------------------------


def frame_id(screen_id: str) -> str:
    return f"free_{screen_id}"


def sources(libraries: list[dict[str, Any] | None], roots: dict[str, dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    """Component key → its variants (props, layers): from the libraries, else as seen in the mockups."""
    found = {key: [{"props": item["props"], "tree": item["tree"], "name": item["set"]} for item in variants] for key, variants in library_sets([item for library in libraries for item in merged_components(library)]).items()}
    for root in roots.values():
        for node in iter_nodes(root):
            key = component_key(node)
            if not key or node is root:
                continue
            component = node["component"]
            props = component.get("props") or {}
            known = found.setdefault(key, [])
            if not any(item["props"] == props for item in known):
                known.append({"props": props, "tree": node, "name": component.get("set") or component.get("name") or "Composant"})
    return found


def _instance(tree: dict[str, Any], block: dict[str, Any], variant: dict[str, Any], key: str) -> dict[str, Any]:
    """A copy of a component for a block: its own ids, its texts, no link of the mockup it was read in."""
    texts = block["texts"]

    def visit(node: dict[str, Any], path: str) -> dict[str, Any]:
        out = {name: value for name, value in node.items() if name not in ("nav", "reactions", "fixed", "dock", "overlay", "layout_copy", "layout_hidden")}
        out["id"] = block["id"] if node is tree else f"{block['id']}~{node['id']}"
        if out.get("input"):
            out["input"] = {**out["input"], **{name: (block["id"] if out["input"].get(name) == tree["id"] else f"{block['id']}~{out['input'][name]}")
                                               for name in ("box", "valueText") if out["input"].get(name)}}
        if out.get("type") == "text" and path in texts:
            out["text"] = texts[path]
            out.pop("spans", None)
        seen: dict[str, int] = {}
        children = []
        for child in node.get("children") or []:
            name = child.get("name") or ""
            seen[name] = seen.get(name, 0) + 1
            children.append(visit(child, f"{path}/{name}{'#' + str(seen[name]) if seen[name] > 1 else ''}"))
        if "children" in node:
            out["children"] = children
        return out

    root = visit(tree, "")
    root["component"] = {**(root.get("component") or {}), "setKey": key, "key": (root.get("component") or {}).get("key") or key,
                         "name": variant["name"], "set": variant["name"], "props": variant["props"]}
    placed = ("position", "left", "top", "right", "bottom", "margin", "marginLeft", "marginTop", "flex", "flexGrow", "flexShrink", "alignSelf", "transform")
    root["style"] = {name: value for name, value in (root.get("style") or {}).items() if name not in placed}
    return root


def _text(node_id: str, name: str, text: str, style: dict[str, str]) -> dict[str, Any]:
    return {"id": node_id, "name": name, "type": "text", "text": text, "style": {"whiteSpace": "pre-wrap", **style}}


def _block(block: dict[str, Any], theme: dict[str, str], components: dict[str, list[dict[str, Any]]], react: dict[str, str], parent: str) -> dict[str, Any]:
    kind, block_id, font = block["kind"], block["id"], theme["font"]
    base = {"boxSizing": "border-box"}
    if kind == "text":
        size, line, weight = TEXT_SIZES[block["size"]]
        node = _text(block_id, block["text"][:40] or "Texte", block["text"], {**base, "fontFamily": font, "fontSize": size, "lineHeight": line, "fontWeight": weight,
                                                                             "color": block["color"] or theme["text"], "textAlign": block["align"]})
    elif kind == "button":
        look = {"primary": {"backgroundColor": theme["primary"]}, "secondary": {"border": f"1.5px solid {theme['primary']}"}, "link": {}}[block["look"]]
        node = {"id": block_id, "name": block["text"] or "Bouton", "type": "box", "role": "button",
                "style": {**base, "display": "flex", "alignItems": "center", "justifyContent": "center", "minHeight": "48px", "padding": "0px 20px", "borderRadius": "10px", **look},
                "children": [_text(f"{block_id}~label", "Label", block["text"], {"fontFamily": font, "fontSize": "16px", "lineHeight": "22px", "fontWeight": "500",
                                                                                "color": "#FFFFFF" if block["look"] == "primary" else theme["primary"]})]}
    elif kind == "input":
        value = _text(f"{block_id}~value", "Value", block["placeholder"], {"fontFamily": font, "fontSize": "16px", "lineHeight": "24px", "color": "#667085", "flex": "1"})
        box = {"id": f"{block_id}~box", "name": "Box", "type": "box", "children": [value],
               "style": {**base, "display": "flex", "alignItems": "flex-start" if block["multiline"] else "center", "minHeight": "96px" if block["multiline"] else "48px",
                         "padding": "11px 14px", "border": "1px solid #98A2B3", "borderRadius": "10px", "backgroundColor": "#FFFFFF"}}
        label = [_text(f"{block_id}~label", "Label", block["label"], {"fontFamily": font, "fontSize": "14px", "lineHeight": "20px", "fontWeight": "500", "color": theme["text"]})] if block["label"] else []
        node = {"id": block_id, "name": block["label"] or "Champ", "type": "box", "role": "input", "children": [*label, box],
                "style": {**base, "display": "flex", "flexDirection": "column", "alignItems": "stretch", "gap": "6px"},
                "input": {"box": box["id"], "valueText": value["id"], "placeholder": block["placeholder"], "label": block["label"], "multiline": block["multiline"]}}
    elif kind == "checkbox":
        node = {"id": block_id, "name": block["label"] or "Case à cocher", "type": "box", "role": "checkbox",
                "style": {**base, "display": "flex", "alignItems": "center", "gap": "10px", "minHeight": "32px", "position": "relative"},
                "children": [{"id": f"{block_id}~box", "name": "Box", "type": "box", "children": [],
                              "style": {**base, "width": "20px", "height": "20px", "marginLeft": "1px", "border": "1.5px solid #98A2B3", "borderRadius": "5px", "backgroundColor": "#FFFFFF", "flexShrink": "0"}},
                             _text(f"{block_id}~label", "Label", block["label"], {"fontFamily": font, "fontSize": "16px", "lineHeight": "24px", "color": theme["text"]})]}
    elif kind == "image":
        node = {"id": block_id, "name": "Image", "type": "box", "image": True, "children": [],
                "style": {**base, "backgroundColor": "#D0D5DD", "borderRadius": f"{block['radius']}px", "minHeight": "40px", "position": "relative"}}
        if block["height"] == "auto":
            node["style"]["height"] = "180px"
    elif kind == "divider":
        node = {"id": block_id, "name": "Séparateur", "type": "box", "children": [], "style": {**base, "height": "1px", "backgroundColor": "#D0D5DD", "flexShrink": "0"}}
    elif kind == "spacer":
        node = {"id": block_id, "name": "Espace", "type": "box", "children": [], "style": {**base, "height": "24px", "minWidth": "8px", "flexShrink": "0"}}
    elif kind == "box":
        node = {"id": block_id, "name": "Groupe", "type": "box", "style": {
            **base, "display": "flex", "flexDirection": block["direction"], "gap": f"{block['gap']}px", "padding": f"{block['padding']}px", "alignItems": ALIGN[block["align"]],
            "justifyContent": JUSTIFY[block["justify"]], "borderRadius": f"{block['radius']}px", "minHeight": "24px",
            **({"backgroundColor": block["background"]} if block["background"] else {}), **({"border": f"1px solid {block['border']}"} if block["border"] else {})},
            "children": [_block(child, theme, components, react, block["direction"]) for child in block["children"]]}
    elif kind == "component" and components.get(block["key"]):
        variants = components[block["key"]]
        variant = next((item for item in variants if item["props"] == block["props"]), None) or rest_variant(variants)
        node = _instance(variant["tree"], block, variant, block["key"])
    else:
        # A component removed since (from the library, or from the React files): its place is kept, and said.
        known = kind == "react" and block["component"] in react
        name = react[block["component"]] if known else "Composant introuvable"
        node = {"id": block_id, "name": name, "type": "box", "style": {**base, "minHeight": "24px", **({} if known else {"border": "1.5px dashed #B42318", "padding": "10px"})},
                "children": [] if known else [_text(f"{block_id}~label", "Label", name, {"fontFamily": font, "fontSize": "14px", "lineHeight": "20px", "color": "#B42318"})]}
        if known:
            node["react"] = {"component": block["component"], "props": block["props"]}
    style = node["style"]
    if "x" in block:
        # Above the blocks that follow it in the flow.
        style |= {"position": "absolute", "left": f"{block['x']}px", "top": f"{block['y']}px", "zIndex": "1"}
        if block["width"] == "fill":
            style["right"] = "0px"
            style.pop("width", None)
    elif block["width"] == "fill":
        if parent == "row":
            style |= {"flex": "1 1 0", "minWidth": "0"}
            style.pop("width", None)
        else:
            style |= {"alignSelf": "stretch", "width": "auto"}
    elif block["width"] == "auto" and parent == "column":
        style["alignSelf"] = "flex-start"
    if isinstance(block["width"], int):
        style |= {"width": f"{block['width']}px", "flexShrink": "0"}
    if block["height"] != "auto":
        style["height"] = f"{block['height']}px"
        style.pop("minHeight", None)
    return node


def build(screen: dict[str, Any], theme: dict[str, str], components: dict[str, list[dict[str, Any]]], react: dict[str, str]) -> dict[str, Any]:
    return {
        "id": frame_id(screen["id"]), "name": screen["name"], "type": "box",
        "style": {"boxSizing": "border-box", "position": "relative", "width": f"{screen['width']}px", "minHeight": f"{screen['height']}px", "backgroundColor": screen["background"],
                  "display": "flex", "flexDirection": screen["direction"], "gap": f"{screen['gap']}px", "padding": f"{screen['padding']}px",
                  "alignItems": ALIGN[screen["align"]], "justifyContent": JUSTIFY[screen["justify"]]},
        "children": [_block(block, theme, components, react, screen["direction"]) for block in screen["blocks"]],
    }
