"""A component of Figma written as a React component one can change: its layers as elements, its
styles beside them, its texts and its variants as properties. No model is needed.

    convert(name, instance, variants, look) → {"name", "source", "props", "notes"}

All the variants share one tree: a layer that only some of them have is hidden in the others, and
`variantes` holds what each one changes. Linked to the Figma component by `props` (the rules of
react_components.clean_link), every instance keeps its own variant and its own texts.

Names, texts and styles come from mockups: they only get into the code as JSON strings, or as
identifiers made of safe letters.
"""
from __future__ import annotations

import re
from typing import Any

from components import auto_states
from export_react import _identifier, _js, _named, _text, _unique

MAX_VARIANTS = 24
MAX_TEXTS = 12
PLACE = ("position", "left", "top", "right", "bottom", "margin", "alignSelf", "flex", "flexGrow", "flexShrink", "flexBasis", "order", "zIndex", "width", "minWidth", "maxWidth")
RESET = {"appearance": "none", "margin": "0", "padding": "0", "border": "0", "backgroundColor": "transparent", "color": "inherit", "font": "inherit", "textAlign": "inherit", "cursor": "pointer"}
FIELD = {"appearance": "none", "width": "100%", "minWidth": "0", "margin": "0", "padding": "0", "border": "0", "outline": "0", "backgroundColor": "transparent", "resize": "none"}


class Layer:
    """A layer of the shared tree: its style in each variant, None where it is not there."""

    def __init__(self, node: dict[str, Any], path: str, count: int) -> None:
        self.node, self.path = node, path
        self.styles: list[dict[str, str] | None] = [None] * count
        self.children: list[Layer] = []
        self.name = ""


def _kind(node: dict[str, Any]) -> tuple:
    """Two layers of the same name are the same one when they are drawn the same way."""
    return (node["type"], tuple(path["d"] for path in node.get("paths") or []))


def _style(node: dict[str, Any], root: bool, look: dict[str, str]) -> dict[str, str]:
    style = {key: str(value) for key, value in (node.get("style") or {}).items() if value is not None and re.fullmatch(r"[A-Za-z]+", key)}
    if root:
        # Its place belongs to the screen; it fills the one it is given.
        style = {key: value for key, value in style.items() if key not in PLACE} | {"position": "relative"}
    if node["type"] == "svg":
        fills = {path["fill"] for path in node.get("paths") or [] if path.get("fill")}
        if len(fills) == 1:
            style["color"] = fills.pop()
    return style | {key: str(value) for key, value in look.items() if re.fullmatch(r"[A-Za-z]+", key)}


def _merge(layer: Layer, node: dict[str, Any], index: int, count: int, looks: dict[str, dict[str, str]]) -> None:
    layer.styles[index] = _style(node, layer.path == "", looks.get(layer.path) or {})
    at = 0
    for child, path in _named(node, layer.path):
        found = next((place for place, other in enumerate(layer.children) if other.path == path and _kind(other.node) == _kind(child) and other.styles[index] is None), None)
        if found is None:
            found = at
            layer.children.insert(at, Layer(child, path, count))
        _merge(layer.children[found], child, index, count, looks)
        at = found + 1


def _walk(layer: Layer):
    yield layer
    for child in layer.children:
        yield from _walk(child)


def _object(style: dict[str, str | None]) -> str:
    return "{ " + ", ".join(f"{key}: {'undefined' if value is None else _js(value)}" for key, value in style.items()) + " }" if style else "{}"


def convert(name: str, instance: dict[str, Any], variants: list[dict[str, Any]], look: dict[str, dict[str, str]] | None = None, ink: str = "#1D2939") -> dict[str, Any]:
    """`look`: the changes made in ProtoLab to the component at rest, by path of layer; `ink`: the colour of what is typed."""
    look, notes = look or {}, []
    origin = {str(key): str(value) for key, value in ((instance.get("component") or {}).get("props") or {}).items()}
    # The instance shown first, then each other variant.
    looks: list[tuple[dict[str, str], dict[str, Any]]] = [(origin, instance)]
    for variant in variants:
        props = {str(key): str(value) for key, value in variant["props"].items()}
        if set(props) == set(origin) and all(props != known for known, _ in looks):
            looks.append((props, variant["tree"]))
    if len(looks) > MAX_VARIANTS:
        notes.append(f"{len(looks) - MAX_VARIANTS} variantes n’ont pas été reprises ({MAX_VARIANTS} au plus)")
        looks = looks[:MAX_VARIANTS]
    root = Layer(instance, "", len(looks))
    for index, (_, tree) in enumerate(looks):
        _merge(root, tree, index, len(looks), look)
    layers = list(_walk(root))
    if any(layer.node.get("image") for layer in layers):
        notes.append("les images sont remplacées par un fond gris")

    component = _unique(_identifier(name, "composant", pascal=True), set())
    used = {component.lower(), "styles", "variantes", "style", "survol", "variante", "usestate", "cssproperties", "props", "undefined"}
    rules: dict[str, dict[str, Any]] = {}
    types: list[str] = []
    defaults: list[str] = []

    # The properties of Figma that change something.
    choices: dict[str, str] = {}
    for key in origin:
        values = list(dict.fromkeys(props[key] for props, _ in looks))
        if len(values) > 1:
            prop = choices[key] = _unique(_identifier(key, "option"), used)
            types.append(f"  {prop}?: {' | '.join(map(_js, values))};")
            defaults.append(f"{prop} = {_js(origin[key])}")
            rules[prop] = {"from": "prop", "prop": key, "values": {value: value for value in values}}

    # The texts: a property each.
    is_field = instance.get("role") == "input"
    field_id = (instance.get("input") or {}).get("valueText") if is_field else None
    texts: dict[int, str] = {}
    field: Layer | None = None
    shown = [layer for layer in layers if layer.node["type"] == "text"]
    if len(shown) > MAX_TEXTS:
        notes.append(f"seuls les {MAX_TEXTS} premiers textes sont des propriétés")
    for layer in shown[:MAX_TEXTS]:
        text = layer.node.get("text") or ""
        if field_id and layer.node.get("id") == field_id:
            field = layer
        generic = re.fullmatch(r"(?i)(text|texte)?\s*\d*", layer.node.get("name") or "")
        prop = _unique("placeholder" if layer is field else _identifier(" ".join(text.split()[:3]) if generic else layer.node["name"], "texte"), used)
        texts[id(layer)] = prop
        types.append(f"  {prop}?: string;")
        defaults.append(f"{prop} = {_js(text)}")
        rules[prop] = {"from": "text", "layer": layer.path}

    # Styles: those of the mockup, then what each other variant changes.
    hover = (auto_states([{"props": props} for props, _ in looks], origin, ["hover"]) or {}).get("hover") if len(looks) > 1 else None
    names: set[str] = set()
    button = instance.get("role") == "button"
    base: list[str] = []
    hint = ""
    changes: list[list[str]] = [[] for _ in looks]
    for layer in layers:
        layer.name = _unique("racine" if layer is root else _identifier(layer.node.get("name") or "", "bloc"), names)
        first = layer.styles[0]
        start = dict(first if first is not None else next(style for style in layer.styles if style is not None))
        if first is None:
            start["display"] = "none"
        if button and layer is not root and "display" not in start and layer.node["type"] != "svg":
            start["display"] = "block"
        if layer is root and button:
            start = {**RESET, **start}
        if layer is field:
            # The colour of the mockup is that of the example, not of what is typed.
            hint = start.get("color", "")
            start = {**start, **FIELD, "color": ink}
        base.append(f"  {layer.name}: {_object(start)},")
        for index, style in enumerate(layer.styles[1:], 1):
            wanted = {**start, "display": "none"} if style is None else dict(style)
            if style is not None:
                if "display" not in wanted and start.get("display") == "block":
                    wanted["display"] = "block"
                if layer is root and button:
                    wanted = {**RESET, **wanted}
                if layer is field:
                    wanted = {**wanted, **FIELD, "color": ink}
            different: dict[str, str | None] = {key: value for key, value in wanted.items() if start.get(key) != value}
            different.update({key: None for key in start if key not in wanted})
            if different:
                changes[index].append(f"{layer.name}: {_object(different)}")

    many = bool(choices)

    def style_of(layer: Layer) -> str:
        return f'style("{layer.name}")' if many else f"styles.{layer.name}"

    def draw(layer: Layer, depth: int) -> list[str]:
        pad, node = "  " * depth, layer.node
        style = f"style={{{style_of(layer)}}}"
        if node["type"] == "svg":
            # One colour: that of the style, so that a variant can change it.
            one = len({path["fill"] for path in node.get("paths") or [] if path.get("fill")}) == 1
            paths = [f"{pad}  <path d={{{_js(path['d'])}}} fill={{{_js('currentColor' if one else path.get('fill') or 'none')}}}{' fillRule={' + _js('evenodd') + '}' if path.get('rule') == 'evenodd' else ''} />" for path in node.get("paths") or []]
            return [f"{pad}<svg aria-hidden viewBox={{{_js(node.get('viewBox') or '0 0 24 24')}}} {style}>", *paths, f"{pad}</svg>"]
        if layer is field:
            tag = "textarea rows={3}" if (instance.get("input") or {}).get("multiline") else "input"
            label = (instance.get("input") or {}).get("label") or name
            return [f"{pad}<{tag} aria-label={{{_js(label)}}} placeholder={{{texts[id(layer)]}}} {style} />"]
        tag = "span" if button else "div"
        opening = f"{pad}<{tag} {style}>"
        if node["type"] == "text":
            prop = texts.get(id(layer))
            return [f"{opening}{'{' + prop + '}' if prop else _text(node.get('text') or '')}</{tag}>"]
        inner = [line for child in layer.children for line in draw(child, depth + 1)]
        return [opening, *inner, f"{pad}</{tag}>"] if inner else [f"{pad}<{tag} {style} />"]

    if not re.fullmatch(r"[#\w(), .%]+", hint):
        hint = "#98A2B3"
    imports = [*(["useState"] if hover else []), "type CSSProperties"]
    css = f".{component}, .{component} * {{ box-sizing: border-box; }}"
    if field:
        css += f" .{component} ::placeholder {{ color: {hint}; opacity: 1; }}"
    lines = [f'import {{ {", ".join(imports)} }} from "react";', "", "const styles: Record<string, CSSProperties> = {", *base, "};", ""]
    if many:
        rows = []
        for (props, _), changed in zip(looks, changes):
            rows.append(f"  {_js(' / '.join(props[key] for key in choices))}: {{{' ' + ', '.join(changed) + ' ' if changed else ''}}},")
        lines += ["/** Ce que chaque variante change. */", "const variantes: Record<string, Record<string, CSSProperties>> = {", *dict.fromkeys(rows), "};", ""]
    has_props = bool(types)
    if has_props:
        lines += [f"type {component}Props = {{", *types, "};", ""]
    lines.append(f"export function {component}({'{ ' + ', '.join(defaults) + ' }: ' + component + 'Props' if has_props else ''}) {{")
    events = ""
    if many:
        key = " + \" / \" + ".join(choices[item] for item in choices)
        if hover:
            lines.append("  const [survol, setSurvol] = useState(false);")
            pointed = " + \" / \" + ".join(prop if str(hover.get(item, origin[item])) == origin[item] else f"({prop} === {_js(origin[item])} ? {_js(str(hover[item]))} : {prop})"
                                            for item, prop in choices.items())
            lines.append(f"  const variante = variantes[survol ? {pointed} : {key}] ?? variantes[{key}] ?? {{}};")
            events = " onMouseEnter={() => setSurvol(true)} onMouseLeave={() => setSurvol(false)}"
        else:
            lines.append(f"  const variante = variantes[{key}] ?? {{}};")
        lines.append("  const style = (calque: string): CSSProperties => ({ ...styles[calque], ...variante[calque] });")
    tag = 'button type="button"' if button else "div"
    lines += ["  return (", f'    <{tag} className="{component}" style={{{style_of(root)}}}{events}>', f"      <style>{{{_js(css)}}}</style>"]
    lines += [line for child in root.children for line in draw(child, 3)]
    lines += [f"    </{tag.split(' ')[0]}>", "  );", "}", ""]
    return {"name": component, "source": "\n".join(lines), "props": rules, "notes": notes}
