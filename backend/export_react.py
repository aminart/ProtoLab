"""The prototype as a React project (Vite) that runs on its own: one file per screen, readable, with
its styles beside it; the React components of the user as they brought them; the fictional data.

    build_files(model, name, react, images) → {path in the project: content}

Unlike the HTML export (the player and the model), the screens are written as code: a layer is an
element, its style a CSS class, its action a call to `react_template/proto`. What is not carried
over is said in the README of the project (LIMITS).

Names, texts and styles come from mockups: a text or a name only ever gets into the code through
`_js`, `_text`, `_attr` or an identifier made of safe letters, a style through `_css`.
"""
from __future__ import annotations

import io
import json
import posixpath
import re
import unicodedata
import zipfile
from typing import Any, Iterable

from app_info import APP_NAME, VERSION
from app_paths import react_template
from components import component_key, norm
from figma_reader import iter_nodes
from react_components import CODE, PREFIX

LIMITS = [
    "les animations entre écrans et entre variantes",
    "les états survol, focus, erreur et chargement dessinés dans Figma (une règle simple les remplace)",
    "les interactions Figma au survol, au glissement et au clavier, les variables et les modes Figma",
    "le glisser-déposer des éléments d’une liste",
    "le second format d’un écran (mobile ou bureau) et les scénarios de test (vide, chargement, panne)",
]
PLACEHOLDER = "linear-gradient(#D0D5DD, #D0D5DD)"
PLACE = ("position", "left", "top", "right", "bottom", "margin", "marginLeft", "marginRight", "marginTop", "marginBottom", "width", "minWidth", "maxWidth",
         "flex", "flexGrow", "flexShrink", "flexBasis", "alignSelf", "order", "zIndex", "opacity")
SIZE_KEYS = ("position", "left", "top", "width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "flex", "flexShrink", "alignSelf")
OVERLAY = {"position": "CENTER", "background": "rgba(16, 24, 40, 0.45)", "close_outside": True}
CHECK_PROPS = ["checked", "coche", "selected", "selectionne", "value", "valeur", "on", "toggle", "active", "state", "etat"]
TRUTHY = {"true", "on", "oui", "yes", "checked", "coche", "selected", "selectionne", "1"}
SECRET = re.compile(r"mot de passe|password|mdp", re.I)
WEB_LINK = re.compile(r"^(https?://|mailto:|tel:)", re.I)
RESERVED = {"break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do", "else", "enum", "export", "extends", "false", "finally", "for", "function", "if", "import",
            "in", "instanceof", "new", "null", "return", "super", "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while", "with", "yield", "let", "static", "await"}
# Names the code of a screen already uses.
TAKEN = {"App", "Prototype", "Checkmark", "React", "Object", "Array", "String", "Number", "Date", "Math", "JSON", "Promise", "Error", "Map", "Set", "Boolean", "Symbol", "Fragment", "Function"}
MAX_STATES = 6
EXTENSIONS = ("", ".tsx", ".ts", ".jsx", ".js", ".mjs", "/index.tsx", "/index.ts", "/index.jsx", "/index.js")


# --- Writing safely ------------------------------------------------------------------------------------


def _js(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def _object(value: dict[str, Any]) -> str:
    """An object literal: { statut: "Validé", montant: 12 }."""
    if not value:
        return "{}"
    return "{ " + ", ".join(f"{key if re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', key) and key != '__proto__' else '[' + _js(key) + ']'}: {_literal(item)}" for key, item in value.items()) + " }"


def _literal(value: Any) -> str:
    if isinstance(value, dict):
        return _object(value)
    if isinstance(value, list):
        return "[" + ", ".join(_literal(item) for item in value) + "]"
    return _js(value)


def _text(value: str) -> str:
    """A text between two tags."""
    return value if value.strip() == value and value and not re.search(r"[{}<>&\n\r\t\\]|  |//|/\*", value) else "{" + _js(value) + "}"


def _attr(value: Any) -> str:
    return f'"{value}"' if isinstance(value, str) and not re.search(r'["&\\\n\r\t]', value) else "{" + _js(value) + "}"


def _words(name: str) -> list[str]:
    ascii_name = unicodedata.normalize("NFKD", name.replace("œ", "oe")).encode("ascii", "ignore").decode("ascii")
    return re.findall(r"[A-Za-z0-9]+", ascii_name)[:6]


def _identifier(name: str, fallback: str, pascal: bool = False) -> str:
    words = _words(name)
    joined = "".join(word[:1].upper() + (word[1:].lower() if word.isupper() else word[1:]) for word in words)[:40]
    if not joined or joined[0].isdigit():
        joined = fallback[:1].upper() + fallback[1:] + joined
    return joined if pascal else joined[:1].lower() + joined[1:]


def _unique(name: str, used: set[str]) -> str:
    """Compared without the case: two files must not differ by it only."""
    candidate, number = name, 2
    while candidate.lower() in used or candidate in RESERVED or candidate in TAKEN:
        candidate, number = f"{name}{number}", number + 1
    used.add(candidate.lower())
    return candidate


def _css(style: dict[str, Any]) -> list[str]:
    lines = []
    for key, value in style.items():
        value = str(value).strip()
        # A value can neither end its rule nor open another one.
        if not re.fullmatch(r"--[\w-]+|[A-Za-z]+", key) or not value or re.search(r"[{};<\\\n\r]|/\*", value) or value.count("(") != value.count(")") or value.count('"') % 2 or value.count("'") % 2:
            continue
        name = key if key.startswith("--") else re.sub(r"[A-Z]", lambda match: "-" + match.group(0).lower(), key)
        lines.append(f"{'-' if re.match(r'(webkit|moz|ms)-', name) else ''}{name}: {value};")
    return lines


# --- Components --------------------------------------------------------------------------------------------


def _same(first: dict[str, str], second: dict[str, str]) -> bool:
    return {norm(key): norm(value) for key, value in first.items()} == {norm(key): norm(value) for key, value in second.items()}


def _paths(root: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Path of each layer by layer names, as in frontend/src/player/variants.ts."""
    found: dict[str, dict[str, Any]] = {}

    def visit(node: dict[str, Any], path: str) -> None:
        for child, own in _named(node, path):
            found[own] = child
            visit(child, own)

    visit(root, "")
    return found


def _named(node: dict[str, Any], path: str) -> Iterable[tuple[dict[str, Any], str]]:
    seen: dict[str, int] = {}
    for child in node.get("children") or []:
        name = child.get("name") or ""
        seen[name] = seen.get(name, 0) + 1
        yield child, f"{path}/{name}{f'#{seen[name]}' if seen[name] > 1 else ''}"


def adapt(variant: dict[str, Any], instance: dict[str, Any]) -> dict[str, Any]:
    """Another variant of an instance, with its texts and its actions (« adaptVariant » of the player)."""
    known = _paths(instance)

    def visit(node: dict[str, Any], path: str) -> dict[str, Any]:
        match = known.get(path) if path else instance
        copy = {**node, "id": match["id"] if match else f"{instance['id']}~{node['id']}"}
        if match and path:
            if node["type"] == "text" and match["type"] == "text":
                copy["text"] = match.get("text")
                copy.pop("spans", None)
            copy.update({key: match[key] for key in ("nav", "reactions") if match.get(key)})
        copy["children"] = [visit(child, own) for child, own in _named(node, path)]
        return copy

    node = visit(variant["tree"], "")
    own = node.get("style") or {}
    style = {key: value for key, value in own.items() if key not in SIZE_KEYS}
    for key in SIZE_KEYS:
        if key in ("height", "minHeight", "maxHeight"):
            if key in own:
                style[key] = "auto" if key == "height" else own[key]
        elif key in (instance.get("style") or {}):
            style[key] = instance["style"][key]
    kept = {key: instance[key] for key in ("name", "role", "input", "nav", "react") if instance.get(key)}
    reactions = instance.get("reactions") or node.get("reactions")
    return {**node, **kept, "style": style, "reactions": reactions, "component": {**instance["component"], "props": variant["props"]}}


def _checked_props(variants: list[dict[str, Any]], props: dict[str, str]) -> dict[str, str] | None:
    for key in sorted((key for key in props if norm(key) in CHECK_PROPS), key=lambda key: CHECK_PROPS.index(norm(key))):
        for variant in variants:
            value = variant["props"].get(key)
            if value is not None and norm(value) in TRUTHY:
                return {**props, key: value} if norm(value) != norm(props[key]) else None
    return None


# --- One screen -------------------------------------------------------------------------------------------


def _steps(items: list[dict[str, Any]]) -> tuple[float, float, int] | None:
    """Items placed by hand, one after the other: how far the next column and the next line are, and
    how many a line holds (0: a single line). None with auto layout, which places them."""
    def number(value: Any) -> float | None:
        text = str(value or "").removesuffix("px")
        return float(text) if re.fullmatch(r"-?\d+(\.\d+)?", text) else None

    places = [(number(item["style"].get("left")), number(item["style"].get("top"))) for item in items]
    if len(places) < 2 or any(item["style"].get("position") != "absolute" for item in items) or any(None in place for place in places):
        return None
    row = sum(1 for place in places if abs(place[1] - places[0][1]) < 2)
    across = round(places[1][0] - places[0][0], 2) if row > 1 else 0
    if row == len(places):
        return across, 0, 0
    return across, round(places[row][1] - places[0][1], 2), row


class Context:
    """Where a layer is drawn: in an item of a list, in a control, in a field."""

    def __init__(self, item: dict[str, Any] | None = None, inside: bool = False, control: bool = False, field: dict[str, Any] | None = None, fixed: bool = False) -> None:
        self.item, self.inside, self.control, self.field, self.fixed = item, inside, control, field, fixed

    def with_(self, **changes: Any) -> "Context":
        return Context(**{**self.__dict__, **changes})


class ScreenWriter:
    def __init__(self, project: "Project", screen: dict[str, Any], name: str) -> None:
        self.project, self.model, self.screen, self.name = project, project.model, screen, name
        self.behaviors = screen.get("behaviors") or {}
        self.root = screen.get("root")
        self.nodes: dict[str, dict[str, Any]] = {}
        self.parents: dict[str, dict[str, Any] | None] = {}
        self._index(self.root, None)
        self.classes: dict[str, list[str]] = {}
        self.class_of: dict[tuple[str, str], str] = {}
        self.used_classes: set[str] = set()
        self.keys: dict[str, str] = {}
        self.used_keys: set[str] = set()
        self.imports: set[str] = set()
        self.components: dict[str, str] = {}
        self.constants: list[str] = []
        self.pinned: list[list[str]] = []
        self.uses_form = self.uses_app = False
        self.lists = self.behaviors.get("lists") or {}
        self.filters = {item["node"] for item in self.lists.values() for item in item.get("filters") or []}

    def _index(self, node: dict[str, Any] | None, parent: dict[str, Any] | None) -> None:
        if node:
            self.nodes[node["id"]], self.parents[node["id"]] = node, parent
            for child in node.get("children") or []:
                self._index(child, node)

    # Names

    def key(self, node_id: str) -> str:
        """The name of a field, a box or a tab in the code."""
        if node_id not in self.keys:
            node = self.nodes.get(node_id) or {}
            rule = (self.behaviors.get("fields") or {}).get(node_id) or {}
            label = rule.get("field") or (node.get("input") or {}).get("label") or node.get("name") or ""
            self.keys[node_id] = _unique(_identifier(str(label), "champ"), self.used_keys)
        return self.keys[node_id]

    def named(self, node_id: str) -> str:
        return _js(self.key(node_id))

    def css(self, node: dict[str, Any], style: dict[str, Any], suffix: str = "") -> str:
        """The class of a layer; two layers of the same name and the same style share it."""
        lines = _css(style)
        if not lines:
            return ""
        same = (node.get("name", "") + suffix, "\n".join(lines))
        if same not in self.class_of:
            label = node.get("text") if node.get("type") == "text" and re.fullmatch(r"(?i)(text|texte|label)?\s*\d*", node.get("name") or "") else node.get("name")
            name = _unique(_identifier(" ".join(_words(str(label or ""))[:4]) + suffix, "bloc"), self.used_classes)
            self.class_of[same] = name
            self.classes[name] = lines
        return self.class_of[same]

    # Actions

    def app(self, call: str) -> str:
        self.uses_app = True
        return f"app.{call}"

    def form(self, call: str) -> str:
        self.uses_form = True
        return f"form.{call}"

    def screen_name(self, screen_id: str | None) -> str | None:
        return self.project.names.get(screen_id or "")

    def go(self, screen_id: str | None, overlay: bool = False) -> str | None:
        name = self.screen_name(screen_id)
        if not name:
            return None
        if overlay:
            self.project.overlays.setdefault(name, OVERLAY)
        return self.app(f"go({_js(name)})")

    def variants_of(self, node: dict[str, Any]) -> list[dict[str, Any]]:
        return (self.model.get("variants") or {}).get((node.get("component") or {}).get("setKey") or "") or []

    def state_name(self, node: dict[str, Any], props: dict[str, str]) -> str:
        """The name of a variant in the code: what differs from the mockup, "" for the mockup itself."""
        first = (self.nodes[node["id"]].get("component") or {}).get("props") or {}
        return ", ".join(value for key, value in props.items() if norm(value) != norm(str(first.get(key, "")))) if not _same(first, props) else ""

    def branches(self, action: dict[str, Any]) -> list[dict[str, Any]]:
        return [{**{key: branch.get(key) for key in ("field", "op", "value")}, "target": self.screen_name(branch.get("target"))} for branch in action.get("branches") or [] if not branch.get("from") and self.screen_name(branch.get("target"))]

    def action(self, action: dict[str, Any], node: dict[str, Any], ctx: Context) -> list[str]:
        kind, entity, target = action["type"], action.get("entity"), self.screen_name(action.get("target"))
        if kind in ("toggle", "select"):
            props = action.get("props")
            if not props or not node.get("component"):
                return []
            own = node["component"].get("props") or {}
            first = (self.nodes[node["id"]].get("component") or {}).get("props") or {}
            wanted = {**own, **props}
            if kind == "toggle":
                return [self.form(f"setVariants({_object({self.key(node['id']): self.state_name(node, first if _same(own, wanted) else wanted)})})")]
            changes = {self.key(node["id"]): self.state_name(node, wanted)}
            group = [item for item in (self.parents.get(node["id"]) or {}).get("children") or [] if item.get("component") and item["component"].get("setKey") == node["component"].get("setKey")]
            for other in group:
                if other["id"] != node["id"]:
                    # Not chosen: the value the others of the group have in the mockup.
                    off = {key: next((item["component"]["props"][key] for item in group if norm(str(item["component"]["props"].get(key, value))) != norm(str(value))), value) for key, value in props.items()}
                    changes[self.key(other["id"])] = self.state_name(other, {**other["component"]["props"], **off})
            return [self.form(f"setVariants({_object(changes)})")]
        if kind == "variable":
            value = "(before) => !before" if action.get("op") == "toggle" else f"(before) => Number(before ?? 0) + {_js(action.get('value') if isinstance(action.get('value'), (int, float)) else 1)}" if action.get("op") == "add" else f"() => {_literal(action.get('value'))}"
            calls = [self.app(f"setVariable({_js(action.get('variable'))}, {value})")]
            return calls + ([self.go(action["target"])] if target else [])
        if kind == "back":
            return [self.app("back()")]
        if kind == "submit":
            target = target or self.screen_name((node.get("nav") or {}).get("screen"))
            options = {"create": entity, "set": action.get("set"), "branches": self.branches(action), "then": target}
            return [self.form(f"submit({_object({key: value for key, value in options.items() if value})})")]
        if kind in ("set", "delete") and entity:
            item = "item.id" if ctx.item and ctx.item["entity"] == entity else None
            if kind == "delete":
                return [self.app(f"remove({', '.join([_js(entity), _js(target), *([item] if item else [])])})")]
            branches = self.branches(action)
            extra = [part for part in (f"id: {item}" if item else "", f"branches: {_literal(branches)}" if branches else "") if part]
            return [self.app(f"update({', '.join([_js(entity), _literal(action.get('set') or {}), _js(target), *(['{ ' + ', '.join(extra) + ' }'] if extra else [])])})")]
        return [self.go(action.get("target"))] if target else []

    def figma(self, actions: list[dict[str, Any]], node: dict[str, Any]) -> list[str]:
        calls: list[str | None] = []
        for action in actions:
            kind, target = action.get("kind"), self.screen_name(action.get("screen"))
            if kind in ("navigate", "overlay"):
                calls.append(self.go(action.get("screen"), kind == "overlay"))
            elif kind == "swap" and target:
                calls.append(self.app(f"swap({_js(target)})"))
            elif kind == "back":
                calls.append(self.app("back()"))
            elif kind == "close":
                calls.append(self.app("close()"))
            elif kind == "scroll" and action.get("node") in self.nodes:
                calls.append(f"document.getElementById({_js(self.key(action['node']))})?.scrollIntoView({{ behavior: \"smooth\" }})")
            elif kind == "url":
                calls.append(self.link(action.get("url")))
            elif kind == "change" and node.get("component") and action.get("props"):
                calls.append(self.form(f"setVariants({_object({self.key(node['id']): self.state_name(node, {**(node['component'].get('props') or {}), **action['props']})})})"))
        return [call for call in calls if call]

    @staticmethod
    def link(url: Any) -> str | None:
        return f'window.open({_js(url)}, "_blank", "noopener,noreferrer")' if isinstance(url, str) and WEB_LINK.match(url) else None

    def setting(self, node: dict[str, Any]) -> dict[str, Any]:
        return (self.model.get("components") or {}).get(component_key(node) or "") or {}

    def click(self, node: dict[str, Any], ctx: Context) -> list[str]:
        """What a click on a layer does, in the order of the player (« act »)."""
        item_target = ctx.item["target"] if ctx.item and ctx.item["root"] else None
        first = [self.app(f"choose({_js(ctx.item['entity'])}, item.id)")] if ctx.item else []
        action = (self.behaviors.get("actions") or {}).get(node["id"])
        nav = node.get("nav") or {}
        reactions = [reaction for reaction in node.get("reactions") or [] if reaction.get("trigger") == "click"]
        calls: list[str | None] = []
        if action:
            calls = [*self.action(action, node, ctx)]
        elif node.get("role") == "upload" and not reactions:
            calls = [self.form(f"pickFile({self.named(node['id'])})")]
        elif node["id"] in self.filters:
            calls = [self.form(f"toggle({self.named(node['id'])})")]
        elif reactions and not nav.get("source") and not item_target:
            calls = [*self.figma([action for reaction in reactions for action in reaction.get("actions") or []], node)]
        elif (node.get("change") or {}).get("click") and node.get("component") and not nav:
            calls = [*self.figma([{"kind": "change", "props": node["change"]["click"]}], node)]
        elif self.custom(node) and not nav:
            calls = [*self.action({"type": "toggle", "props": self.custom(node)}, node, ctx)]
        elif node.get("role") == "checkbox":
            calls = [self.form(f"toggle({self.named(node['id'])})")]
        elif item_target:
            calls = [self.go(item_target)]
        elif nav.get("kind") == "back":
            calls = [self.app("back()")]
        elif nav.get("kind") == "url":
            calls = [self.link(nav.get("url"))]
        elif nav:
            calls = [self.go(nav.get("screen"), bool(nav.get("overlay")))]
        found = [call for call in calls if call]
        return first + found if found else []

    def custom(self, node: dict[str, Any]) -> dict[str, str] | None:
        """The state set in ProtoLab that a click shows."""
        setting = self.setting(node)
        return ((setting.get("states") or {}).get(setting.get("click") or "") or {}).get("props") if node.get("component") else None

    def states(self, node: dict[str, Any], ctx: Context) -> list[tuple[str, dict[str, Any]]]:
        """The other variants a click can show: their name in the code, and their layers."""
        variants = self.variants_of(node)
        if not variants or ctx.item or not node.get("component"):
            return []
        origin = node["component"].get("props") or {}
        found: list[dict[str, str]] = [origin]
        shown: list[tuple[str, dict[str, Any]]] = []
        action = (self.behaviors.get("actions") or {}).get(node["id"]) or {}
        pending = [node]
        while pending and len(found) < MAX_STATES:
            current = pending.pop(0)
            props = current["component"].get("props") or {}
            changes = [{**props, **action["props"]}] if action.get("type") in ("toggle", "select") and action.get("props") else []
            if action.get("type") == "select":
                changes += [{**props, key: value} for key in action["props"] for value in {item["component"]["props"].get(key) for item in (self.parents.get(node["id"]) or {}).get("children") or []
                                                                                           if item.get("component") and item["component"].get("setKey") == node["component"].get("setKey")} if value]
            for reaction in current.get("reactions") or []:
                if reaction.get("trigger") == "click":
                    changes += [{**props, **step["props"]} for step in reaction.get("actions") or [] if step.get("kind") == "change" and step.get("props")]
            changes += [{**props, **change} for change in ((current.get("change") or {}).get("click"), self.custom(current)) if change]
            for change in changes:
                variant = next((item for item in variants if _same(item["props"], change)), None)
                if variant and not any(_same(change, known) for known in found):
                    found.append(change)
                    other = adapt(variant, node)
                    shown.append((self.state_name(node, change), other))
                    pending.append(other)
        return shown

    # Texts

    def words(self, node: dict[str, Any], ctx: Context) -> str | None:
        """The expression of a text that changes; None: the text of the mockup."""
        text = node.get("text") or ""
        if ctx.item and node["id"] in ctx.item["fields"]:
            return self.app(f"show({_js(ctx.item['entity'])}, {_js(ctx.item['fields'][node['id']])}, \"\", item)")
        binding = (self.behaviors.get("bindings") or {}).get(node["id"])
        if not binding:
            return None
        # The basket that fills up stays as drawn in the React project (see the README).
        if binding.get("live") or binding.get("first") or binding.get("digest") or binding["entity"] == "calcul":
            return None
        entity, field = binding["entity"], binding.get("field")
        if entity == "saisie":
            return self.app(f"typed({', '.join([_js(field), _js(text), *([_js(binding['part'])] if binding.get('part') else [])])})")
        if binding.get("chosen"):
            return self.app(f"chosen({', '.join([_js(entity), _js(field), _js(text), *([_js(binding['part'])] if binding.get('part') else [])])})")
        where = f", {_object(binding['where'])}" if binding.get("where") else ""
        if binding.get("aggregate") == "count":
            return self.app(f"count({_js(entity)}{where})")
        if binding.get("aggregate"):
            return self.app(f"total({_js(entity)}, {_js(field)}{where})")
        return self.app(f"show({_js(entity)}, {_js(field)}, {_js(text)})")

    def condition(self, node: dict[str, Any], ctx: Context) -> str | None:
        rule = (self.behaviors.get("visibility") or {}).get(node["id"])
        if not rule:
            return None
        tests = []
        known = {item["name"] for item in self.model.get("variables") or []}
        if rule.get("variable") in known and rule.get("op"):
            value = self.app(f"variable({_js(rule['variable'])})")
            tests.append(self.app(f"test({value}, {_js(rule['op'])}, {_literal(rule.get('value'))})"))
        if rule.get("entity") and rule.get("field") and rule.get("op"):  # a « count » rule: the basket, as drawn
            record = "item" if ctx.item and ctx.item["entity"] == rule["entity"] else self.app(f"record({_js(rule['entity'])})") + "?."
            tests.append(self.app(f"test({record}[{_js(rule['field'])}], {_js(rule['op'])}, {_literal(rule.get('value'))})"))
        return " && ".join(tests) or None

    # Layers

    def style(self, node: dict[str, Any]) -> dict[str, Any]:
        style = dict(node.get("style") or {})
        image = node.get("image")
        file = self.project.images.get(image.get("ref")) if isinstance(image, dict) else None
        if file:
            layer = f'url("../images/{file}")'
            before = style.get("backgroundImage")
            style["backgroundImage"] = before.replace(PLACEHOLDER, layer) if isinstance(before, str) and PLACEHOLDER in before else layer
            if style.get("backgroundColor") == "#D0D5DD":
                del style["backgroundColor"]
            tile = image.get("scale") == "tile"
            style |= {"backgroundSize": "auto" if tile else str(image.get("scale") or "cover"), "backgroundPosition": "center", "backgroundRepeat": "repeat" if tile else "no-repeat"}
        for key, name in (("fill", "backgroundColor"), ("color", "color")):
            value = self.project.figma_variable((node.get("vars") or {}).get(key))
            if isinstance(value, str):
                style[name] = value
                if key == "fill":
                    style.pop("background", None)
        return style

    def dressed(self, node: dict[str, Any]) -> dict[str, Any]:
        """The look given to its component in ProtoLab, on the layers of an instance."""
        looks = ((self.setting(node).get("states") or {}).get("rest") or {}).get("style") or {}
        if not looks:
            return node

        def visit(layer: dict[str, Any], path: str) -> dict[str, Any]:
            return {**layer, "style": {**(layer.get("style") or {}), **(looks.get(path) or {})}, "children": [visit(child, own) for child, own in _named(layer, path)]}

        return visit(node, "")

    def draw(self, node: dict[str, Any], ctx: Context, key: str = "") -> list[str]:
        """The lines of a layer, [] when it is not shown."""
        if node.get("layout_hidden"):
            return []
        shown = (node.get("vars") or {}).get("visible")
        if shown and self.project.figma_variable(shown) in (False, 0, ""):
            return []
        if node.get("fixed") and (self.root or {}).get("scroll") and not ctx.fixed and not ctx.item:
            placed = {**node, "style": {**{name: value for name, value in (node.get("style") or {}).items() if name not in ("left", "top", "right", "bottom", "margin")}, "position": "absolute", "zIndex": "5", **node["fixed"]}}
            self.pinned.append(self.draw(placed, ctx.with_(fixed=True)))
            # Its place is kept in what scrolls under it.
            return [f"<div {self.class_name([self.css(node, {**(node.get('style') or {}), 'visibility': 'hidden'}, ' place')])} aria-hidden />"]
        swaps = (ctx.item or {}).get("swaps") or {}
        choices = [self.nodes[choice] for choice in swaps.get(node["id"]) or [] if choice in self.nodes]
        if choices and ctx.item:
            inner = ctx.with_(item={**ctx.item, "swaps": {}})
            drawn = [self.draw(choice, inner, "same") for choice in choices]
            if len({"\n".join(lines) for lines in drawn}) == 1:
                return self.when(node, ctx, self.draw(node, inner, key))
            self.imports.add("lookOf")
            lines = ["{[", *self.indent([line for lines in drawn for line in ([*lines[:-1], lines[-1] + ","] if lines else ["null,"])]), f"][lookOf(item, {ctx.item['examples']}, {len(drawn)})]}}"]
            return self.when(node, ctx, lines)
        node = self.dressed(node)
        others = self.states(node, ctx)
        base = self.element(node, ctx, key)
        checkable = node.get("role") == "checkbox" or node["id"] in self.filters
        variants = self.variants_of(node)
        props = _checked_props(variants, node["component"].get("props") or {}) if checkable and variants and node.get("component") else None
        ticked = next((item for item in variants if props and _same(item["props"], props)), None)
        if ticked and not node.get("react"):
            base = self.either(self.form(f"checked({self.named(node['id'])})"), self.element(self.dressed(adapt(ticked, node)), ctx, key, True), base)
        for name, other in reversed(others):
            shown_now = self.form(f"variant({self.named(node['id'])})")
            base = self.either(f"{shown_now} === {_js(name)}", self.element(self.dressed(other), ctx, key), base)
        return self.when(node, ctx, base)

    @staticmethod
    def indent(lines: list[str]) -> list[str]:
        return [f"  {line}" for line in lines]

    @staticmethod
    def bare(lines: list[str]) -> list[str]:
        """An expression in braces, without them: « {a ? b : c} » inside another expression."""
        return [lines[0][1:], *lines[1:-1], lines[-1][:-1]] if len(lines) > 1 and lines[0].startswith("{") and lines[-1].endswith("}") and not lines[0].endswith("}") else lines

    def either(self, test: str, first: list[str], second: list[str]) -> list[str]:
        return [f"{{{test} ? (", *self.indent(self.bare(first)), ") : (", *self.indent(self.bare(second)), ")}"]

    def when(self, node: dict[str, Any], ctx: Context, lines: list[str]) -> list[str]:
        test = self.condition(node, ctx)
        return [f"{{{test} && (", *self.indent(self.bare(lines)), ")}"] if test and lines else lines

    @staticmethod
    def class_name(names: list[str], raw: list[str] | None = None, conditions: list[str] | None = None) -> str:
        """className={s.a}, className="proto-x", or both joined."""
        own = [f"s.{name}" for name in names if name]
        plain = raw or []
        if not own and not plain and not conditions:
            return ""
        if not conditions and not plain and len(own) == 1:
            return f"className={{{own[0]}}}"
        if not conditions and not own:
            return f'className="{" ".join(plain)}"'
        return "className={`" + " ".join([*plain, *(f"${{{name}}}" for name in [*own, *(conditions or [])])]) + "`}"

    def handler(self, calls: list[str], ctx: Context, guard: str = "") -> str:
        body = [*(["event.stopPropagation()"] if ctx.inside else []), *([f"if ({guard}) return"] if guard else []), *calls]
        event = "event" if ctx.inside else ""
        return f"onClick={{({event}) => {body[0]}}}" if len(body) == 1 else f"onClick={{({event}) => {{ {'; '.join(body)}; }}}}"

    def tag(self, name: str, attributes: list[str], children: list[str]) -> list[str]:
        head = " ".join([name, *(item for item in attributes if item)])
        if not children:
            return [f"<{head} />"]
        if len(children) == 1 and len(head) + len(children[0]) < 150 and not children[0].startswith("<"):
            return [f"<{head}>{children[0]}</{name}>"]
        return [f"<{head}>", *self.indent(children), f"</{name}>"]

    def anchor(self, node: dict[str, Any]) -> str:
        return f"id={_attr(self.key(node['id']))}" if node["id"] in self.project.scrolled else ""

    def element(self, node: dict[str, Any], ctx: Context, key: str = "", checked: bool = False) -> list[str]:
        keyed = f"key={{{'item.id' if key == 'item' else key}}}" if key and key != "same" else ""
        if node["type"] == "text":
            return self.text(node, ctx, keyed)
        style = self.style(node)
        if node["type"] == "svg":
            paths = [" ".join(["<path", f"d={_attr(str(path['d']))}", f"fill={_attr(str(path.get('fill') or 'none'))}", *(['fillRule="evenodd"'] if path.get("rule") == "evenodd" else []), "/>"]) for path in node.get("paths") or []]
            return self.tag("svg", [keyed, self.class_name([self.css(node, style)]), f"viewBox={_attr(str(node.get('viewBox') or ''))}", 'preserveAspectRatio="none"', "aria-hidden"], paths)
        role, own = node.get("role"), self.named(node["id"])
        if role == "slider":
            spread = self.form(f"field({own})")
            return self.tag("input", [keyed, 'type="range"', self.class_name([self.css(node, {**style, "accentColor": "var(--primary)"})]), f"aria-label={_attr(node.get('name') or '')}",
                                      f"{{...{spread}}}"], [])
        inner = ctx.with_(item={**ctx.item, "root": False}) if ctx.item and ctx.item["root"] else ctx
        calls = self.click(node, ctx) if not ctx.control or role == "checkbox" else []
        action = (self.behaviors.get("actions") or {}).get(node["id"]) or {}
        invalid = self.form("invalid") if action.get("disabled_until_valid") and calls else ""
        error = ""
        if role == "input" and not ctx.control and not ctx.item:
            inner = inner.with_(field=node, control=True)
            error = self.form(f"error({self.named(node['id'])})")
            if (node.get("input") or {}).get("box") == node["id"]:
                # Only a box: the message goes under it.
                style.setdefault("position", "relative")
                style.pop("overflow", None)
            elif style.get("height"):
                # The message makes the field taller.
                style["minHeight"] = style.pop("height")
        if calls:
            inner = inner.with_(inside=True)
        if node.get("react"):
            drawn = self.react(node, ctx, style, calls, keyed, error, invalid)
            if drawn:
                return drawn
        raw, conditions = [], []
        alone = bool(error) and (node.get("input") or {}).get("box") == node["id"]
        if alone:
            raw.append("proto-field")
            conditions.append(f'{error} ? "proto-wrong" : ""')
        if ctx.field and (ctx.field.get("input") or {}).get("box") == node["id"]:
            raw.append("proto-field")
            wrong = self.form(f"error({self.named(ctx.field['id'])})")
            conditions.append(f'{wrong} ? "proto-wrong" : ""')
        children = self.list(node, inner) if node["id"] in self.lists and not ctx.item else [line for child in node.get("children") or [] for line in self.draw(child, inner)]
        attributes: list[str] = []
        name, inside = "div", "\n".join(children)
        if role == "checkbox" and calls:
            ticked = self.form(f"checked({own})")
            attributes += ["{...pressable}", 'role="checkbox"', f"aria-label={_attr(node.get('name') or '')}", f"aria-checked={{{ticked}}}"]
            self.imports.add("pressable")
            if not checked:
                style.setdefault("position", "relative")
                self.imports.add("Checkmark")
                children.append(f"{{{ticked} && <Checkmark />}}")
        elif calls:
            parent = (self.parents.get(node["id"]) or {}).get("style") or {}
            sized = "width" in style or ("flex" in str(parent.get("display") or "") and not ("left" in style and "right" in style))
            if sized and not re.search(r"<(button|input|select|textarea)\b|\{\.\.\.pressable\}|onClick=", inside) and not self.holds_react(node):
                name = "button"
                attributes += ['type="button"', *([f"disabled={{{invalid}}}"] if invalid else [])]
                invalid = ""
            else:
                self.imports.add("pressable")
                attributes += ["{...pressable}", *([f"aria-disabled={{{invalid}}}"] if invalid else [])]
            if node["id"] in self.filters:
                pressed = self.form(f"checked({self.named(node['id'])})")
                attributes.append(f"aria-pressed={{{pressed}}}")
                if not checked:
                    conditions.append(f'{pressed} ? "proto-on" : ""')
            if not re.sub(r"<[^>]*>|\s", "", inside) and node.get("name"):
                attributes.append(f"aria-label={_attr(node['name'])}")
        if role == "upload":
            file = self.form(f"text({self.named(node['id'])})")
            children.append(f'{{{file} && <div className="proto-note">{{{file}}}</div>}}')
        if error:
            children.append(f'{{{error} && <div role="alert" className="proto-error{" proto-under" if alone else ""}">{{{error}}}</div>}}')
        if calls:
            attributes.append(self.handler(calls, ctx, invalid))
        return self.tag(name, [keyed, self.anchor(node), self.class_name([self.css(node, style)], raw, conditions), *attributes], children)

    def holds_react(self, node: dict[str, Any]) -> bool:
        return any(item.get("react") for item in iter_nodes(node))

    def text(self, node: dict[str, Any], ctx: Context, keyed: str) -> list[str]:
        style = self.style(node)
        field = ctx.field
        if field and (field.get("input") or {}).get("valueText") == node["id"]:
            settings, rule = field.get("input") or {}, (self.behaviors.get("fields") or {}).get(field["id"]) or {}
            kind = rule.get("format")
            color = style.pop("color", None)
            style = {**({} if style.get("width") or style.get("flex") else {"width": "100%"}), **style, **({"--placeholder": color} if color else {}), "minWidth": "0"}
            attributes = [self.class_name([self.css({**node, "name": field.get("name") or ""}, style, " saisie")], ["proto-input"]), f"aria-label={_attr(settings.get('label') or field.get('name') or '')}"]
            spread = f"{{...{self.form('field(' + self.named(field['id']) + ')')}}}"
            hint = str(settings.get("placeholder") or "")
            if kind == "select" and rule.get("options"):
                return self.tag("select", [*attributes, spread], ['<option value="">' + _text(hint or "Choisir…") + "</option>", *(f"<option>{_text(str(option))}</option>" for option in rule["options"])])
            attributes += [f"placeholder={_attr(hint)}" if hint else "", spread]
            if settings.get("multiline") or kind == "long_text":
                return self.tag("textarea", ["rows={3}", *attributes], [])
            secret = SECRET.search(f"{settings.get('label') or ''} {field.get('name') or ''}")
            sort = "password" if secret else {"email": "email", "date": "date", "phone": "tel"}.get(kind or "", "text")
            return self.tag("input", [f'type="{sort}"', 'inputMode="decimal"' if kind == "number" else "", *attributes], [])
        words = self.words(node, ctx)
        text = node.get("text") or ""
        bound = self.project.figma_variable((node.get("vars") or {}).get("text"))
        if words is None and bound is not None:
            text = str(bound)
        if words is not None:
            children = [f"{{{words}}}"]
        elif node.get("spans") and "".join(span.get("text") or "" for span in node["spans"]) == text:
            children = ["".join(f"<span {self.class_name([self.css(node, span['style'], ' partie')])}>{_text(span.get('text') or '')}</span>" if _css(span.get("style") or {}) else "{" + _js(span.get("text") or "") + "}" for span in node["spans"])]
        else:
            children = [_text(text)] if text else []
        calls = self.click(node, ctx) if not ctx.control else []
        name, attributes = "div", []
        if calls:
            name = "button"
            attributes = ['type="button"', self.handler(calls, ctx)]
            if node["id"] in self.filters:
                pressed = self.form(f"checked({self.named(node['id'])})")
                attributes.insert(1, f"aria-pressed={{{pressed}}}")
        return self.tag(name, [keyed, self.anchor(node), self.class_name([self.css(node, style)]), *attributes], children)

    def list(self, node: dict[str, Any], ctx: Context) -> list[str]:
        """The first item is the model, repeated for each record."""
        rule = self.lists[node["id"]]
        options: dict[str, Any] = {}
        if rule.get("search") in self.nodes:
            options["search"] = self.key(rule["search"])
        filters = [{"by": self.key(item["node"]), **{key: item.get(key) for key in ("field", "op", "value")}} for item in rule.get("filters") or [] if item["node"] in self.nodes]
        if filters:
            options["filters"] = filters
        if rule.get("sort"):
            options["sort"] = {key: rule["sort"].get(key) for key in ("field", "order")}
        call = self.form(f"list({_js(rule['entity'])}{', ' + _object(options) if options else ''})")
        swaps = rule.get("swaps") or {}
        examples = "[]"
        if swaps and rule.get("originals"):
            examples = _unique(f"exemples{len(self.constants) + 1}", set())
            self.constants.append(f"/** Les éléments de la maquette : chacun donne sa photo, son icône ou son badge aux lignes qui lui ressemblent. */\nconst {examples} = [\n" + "".join(f"  {_object(item)},\n" for item in rule["originals"]) + "];")
        item = {"entity": rule["entity"], "fields": rule.get("fields") or {}, "target": rule.get("target"), "root": True, "swaps": swaps, "examples": examples}
        lines: list[str] = []
        for child in node.get("children") or []:
            if child["id"] == rule["template"]:
                drawn = self.draw(child, ctx.with_(item=item), "item")
                if drawn:
                    body = self.bare(drawn)
                    step = _steps([self.nodes[key] for key in rule.get("items") or [] if key in self.nodes])
                    if step:
                        # Drawn without auto layout: each line takes the place of its rank.
                        across, down, row = step
                        left = "0" if row == 1 else f"index * {across:g}" if row == 0 else f"(index % {row}) * {across:g}"
                        top = "0" if row == 0 else f"index * {down:g}" if row == 1 else f"Math.floor(index / {row}) * {down:g}"
                        spot = f'position: "absolute", left: {left}, top: {top}, width: "100%", height: 0'
                        body = [f"<div key={{item.id}} style={{{{ {spot} }}}}>", *self.indent(drawn), "</div>"]
                    lines += [f"{{{call}.map((item{', index' if step else ''}) => (", *self.indent(body), "))}", f'{{!{call}.length && <div className="proto-note">Aucun élément</div>}}']
            elif child["id"] not in (rule.get("items") or []):
                lines += self.draw(child, ctx)
        return lines

    def react(self, node: dict[str, Any], ctx: Context, style: dict[str, Any], calls: list[str], keyed: str, error: str, invalid: str) -> list[str] | None:
        """A layer drawn by a component of the user."""
        drawn, bundle = node["react"], self.model.get("react") or {}
        component = (bundle.get("components") or {}).get(drawn.get("component"))
        name = self.project.component(drawn.get("component"))
        if not component or not name:
            return None
        self.components[drawn["component"]] = name
        props: dict[str, str] = {}
        if not drawn.get("link"):
            props = {key: _js(value) for key, value in (drawn.get("props") or {}).items()}
        else:
            own = {norm(key): norm(str(value)) for key, value in ((node.get("component") or {}).get("props") or {}).items()}
            layers = _paths(node)
            for prop, rule in (((bundle.get("links") or {}).get(drawn["link"]) or {}).get("props") or {}).items():
                if rule.get("from") == "fixed":
                    props[prop] = _js(rule.get("value"))
                elif rule.get("from") == "text":
                    layer = layers.get(rule.get("layer") or "")
                    if layer:
                        props[prop] = self.words(layer, ctx) or _js(layer.get("text") or "")
                else:
                    value = next((mine for theirs, mine in (rule.get("values") or {}).items() if norm(theirs) == own.get(norm(rule.get("prop") or ""))), None)
                    if value is not None:
                        props[prop] = _js(value)
        flags = component.get("flags") or []

        def flag(names: tuple[str, ...], value: str) -> None:
            found = next((item for item in names if item in flags), None)
            if found and value:
                props[found] = value

        flag(("disabled", "isDisabled"), invalid)
        flag(("error", "invalid", "hasError", "isInvalid"), f"Boolean({error})" if error else "")
        if node.get("role") == "checkbox" or node["id"] in self.filters:
            flag(("checked", "isChecked", "selected", "isSelected", "active"), self.form(f"checked({self.named(node['id'])})"))
        content = props.pop("children", None)
        attributes = []
        for prop, value in props.items():
            if re.fullmatch(r"[A-Za-z_][\w-]*", prop, re.A):
                attributes.append(prop if value == "true" else f"{prop}={value}" if value.startswith('"') and "\\" not in value and "&" not in value else f"{prop}={{{value}}}")
            else:
                attributes.append(f"{{...{{ [{_js(prop)}]: {value} }}}}")
        place = {key: value for key, value in style.items() if key in PLACE}
        if not drawn.get("link") and "height" in style:
            place["height"] = style["height"]
        inside = self.tag(name, attributes, [] if content is None else [_text(json.loads(content)) if re.fullmatch(r'"(?:[^"\\]|\\.)*"', content) else f"{{{content}}}"])
        listen = self.form(f"listen({self.named(node['id'])})") if error else ""
        around = [f"{{...{listen}}}"] if error else []
        if error:
            inside.append(f'{{{error} && <div role="alert" className="proto-error">{{{error}}}</div>}}')
        # The buttons drawn inside keep their own action.
        inner = {}
        for child in node.get("children") or []:
            for layer in iter_nodes(child):
                found = self.click(layer, ctx.with_(item={**ctx.item, "root": False}) if ctx.item else ctx)
                label = " ".join(item.get("text") or "" for item in iter_nodes(layer) if item["type"] == "text").strip()
                if found and label:
                    inner[label] = found
        if inner:
            self.imports.add("clickOn")
            actions = "{ " + ", ".join(f"[{_js(label)}]: () => {{ {'; '.join(found)}; }}" for label, found in inner.items()) + " }"
            other = f", () => {{ {'; '.join(calls)}; }}" if calls else ""
            stop = "event.stopPropagation(); " if ctx.inside else ""
            around.append(f"onClick={{(event) => {{ {stop}clickOn(event, {actions}{other}); }}}}")
        elif calls:
            around.append(self.handler(calls, ctx, invalid))
        return self.tag("div", [keyed, self.anchor(node), self.class_name([self.css(node, place)]), *around], inside)

    # The file

    def planned(self) -> list[str]:
        """A screen of the flow without a mockup: its name, what is expected, its links."""
        links = []
        for link in self.screen.get("links") or []:
            call = self.go(link.get("target"))
            if call:
                links.append(f'<button type="button" onClick={{() => {call}}}>{_text(str(link.get("label") or self.project.titles.get(link["target"]) or link["target"]))}</button>')
        links.append(f'{{{self.app("state.history.length > 0")} && <button type="button" className="proto-back" onClick={{() => app.back()}}>← Retour</button>}}')
        style = {"width": f"{self.screen.get('width') or 390}px", "minHeight": f"{self.screen.get('height') or 844}px"}
        note = str(self.screen.get("note") or "Cet écran est prévu par le parcours ; sa maquette reste à faire.")
        return self.tag("div", [self.class_name([self.css({"name": "écran"}, style)], ["proto-planned"])], [f"<h1>{_text(self.screen['name'])}</h1>", f"<p>{_text(note)}</p>", *links])

    def files(self) -> dict[str, str]:
        body = self.draw(self.root, Context()) if self.root else self.planned()
        if self.root and self.root.get("scroll"):
            scroll = self.root["scroll"]
            box = {"position": "relative", "width": f"{self.screen['width']}px", "height": f"{self.screen['height']}px", "overflow": "hidden"}
            view = {"width": "100%", "height": "100%", "overflowX": "hidden" if scroll == "vertical" else "auto", "overflowY": "hidden" if scroll == "horizontal" else "auto"}
            body = self.tag("div", [self.class_name([self.css({"name": "cadre"}, box)])],
                            [*self.tag("div", [self.class_name([self.css({"name": "défilement"}, view)])], body), *(line for lines in self.pinned for line in lines)])
        after = []
        for node in iter_nodes(self.root) if self.root else []:
            for reaction in node.get("reactions") or []:
                calls = self.figma(reaction.get("actions") or [], node) if reaction.get("trigger") == "timeout" else []
                if calls:
                    self.imports.add("useAfter")
                    after.append(f"  useAfter({int(reaction.get('delay') or 800)}, () => {{ {'; '.join(calls)}; }});")
        rules = {self.key(node_id): rule for node_id, rule in (self.behaviors.get("fields") or {}).items() if node_id in self.nodes}
        if rules:
            self.uses_form = True
        hooks = sorted(self.imports | ({"useApp"} if self.uses_app else set()) | ({"useForm"} if self.uses_form else set()) | ({"type FieldRule"} if rules else set()), key=lambda name: name.removeprefix("type ").lower())
        head = [f"import {{ {', '.join(hooks)} }} from \"../proto\";"] if hooks else []
        head += [self.project.import_line(component, name) for component, name in sorted(self.components.items(), key=lambda pair: pair[1])]
        head += [f'import s from "./{self.name}.module.css";'] if self.classes else []
        parts = ["\n".join(head)] if head else []
        parts += self.constants
        if rules:
            parts.append("/** Ce que chaque champ attend, vérifié à l'envoi. */\nconst champs: Record<string, FieldRule> = {\n" + "".join(f"  {key}: {_object(rule)},\n" for key, rule in rules.items()) + "};")
        lines = [*(["  const app = useApp();"] if self.uses_app else []), *([f"  const form = useForm({_js(self.name)}{', champs' if rules else ''});"] if self.uses_form else []), *after]
        content = self.bare(body) if body else ["null"]
        comment = re.sub(r"\s+", " ", self.screen["name"]).replace("*/", "")
        parts.append("\n".join([f"/** {comment} */", f"export default function {self.name}() {{", *lines, "  return (", *(f"    {line}" for line in content), "  );", "}"]))
        out = {f"src/screens/{self.name}.tsx": "\n\n".join(parts) + "\n"}
        if self.classes:
            out[f"src/screens/{self.name}.module.css"] = "\n".join(f".{name} {{\n" + "".join(f"  {line}\n" for line in lines) + "}\n" for name, lines in self.classes.items())
        return out


# --- The project -----------------------------------------------------------------------------------------


class Project:
    def __init__(self, model: dict[str, Any], react: dict[str, dict[str, str]], images: dict[str, str]) -> None:
        self.model, self.sources, self.images = model, react, images
        used: set[str] = set()
        self.names = {screen["id"]: _unique(_identifier(screen["name"], "ecran", pascal=True), used) for screen in model["screens"]}
        self.titles = {screen["id"]: screen["name"] for screen in model["screens"]}
        self.overlays = {self.names[screen["id"]]: screen["overlay"] for screen in model["screens"] if screen.get("overlay")}
        self.component_names: dict[str, str] = {}
        self.used_components = used
        self.scrolled = {action.get("node") for screen in model["screens"] if screen.get("root") for node in iter_nodes(screen["root"])
                         for reaction in node.get("reactions") or [] for action in reaction.get("actions") or [] if action.get("kind") == "scroll"}

    def figma_variable(self, variable_id: str | None, depth: int = 0) -> Any:
        """The value of a Figma variable in the mode shown first."""
        variable = (self.model.get("figma_variables") or {}).get(variable_id or "")
        if not variable or depth > 20:
            return None
        values = variable.get("values") or {}
        collection = (self.model.get("figma_collections") or {}).get(variable.get("collection")) or {}
        value = values.get(collection.get("default"), next(iter(values.values()), None))
        return self.figma_variable(value["var"], depth + 1) if isinstance(value, dict) and "var" in value else value

    def component(self, component_id: str | None) -> str | None:
        component = ((self.model.get("react") or {}).get("components") or {}).get(component_id or "")
        if not component or component["file"] not in self.sources:
            return None
        if component_id not in self.component_names:
            self.component_names[component_id] = _unique(_identifier(component["name"], "composant", pascal=True), self.used_components)
        return self.component_names[component_id]

    def import_line(self, component_id: str, name: str) -> str:
        component = self.model["react"]["components"][component_id]
        path = _js("../components/" + re.sub(r"\.(tsx|jsx|ts|js)$", "", component["file"]))
        export = component["export"]
        return f"import {name} from {path};" if export == "default" else f"import {{ {export}{'' if export == name else f' as {name}'} }} from {path};"


def _resolve(source: str, wanted: str, files: dict[str, Any]) -> str | None:
    """The file an import leads to, as in frontend/src/player/ReactFrame.tsx."""
    def known(path: str) -> str | None:
        return next((path + extension for extension in EXTENSIONS if path + extension in files), None)

    # The design system and the project have their own files: an alias leads to those of the same place.
    root = PREFIX if source.startswith(PREFIX) else ""
    files = {path: item for path, item in files.items() if path.startswith(PREFIX) == bool(root)}
    if wanted.startswith("."):
        return known(posixpath.normpath(posixpath.join(posixpath.dirname(source), wanted)))
    alias = re.match(r"^(?:@|~|src)/(.+)$", wanted)
    if not alias:
        return None
    tail = alias.group(1)
    return known(root + tail) or known(f"{root}src/{tail}") or next((path for path in sorted(files, key=len) if any(path.endswith(f"/{tail}{extension}") for extension in EXTENSIONS)), None)


IMPORT = re.compile(r"""(\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(["'])([^"'\n]+)\2""")


def _component_files(sources: dict[str, dict[str, str]]) -> tuple[dict[str, str], set[str]]:
    """The files of the user, their imports leading to one another; and the packages they need."""
    out: dict[str, str] = {}
    packages: set[str] = set()
    missing = False
    for path, item in sources.items():
        def rewrite(match: re.Match[str]) -> str:
            nonlocal missing
            before, quote, wanted = match.groups()
            target = _resolve(path, wanted, sources)
            if target:
                if wanted.startswith("."):
                    return match.group(0)
                there = posixpath.relpath(re.sub(r"\.(tsx|jsx|ts|js)$", "", target), posixpath.dirname(path) or ".")
            elif re.search(r"\.(css|scss|sass|less|svg|png|jpe?g|gif|webp|avif)$", wanted, re.I):
                # A style or an image that was not imported: empty, as in the prototype.
                missing = True
                there = posixpath.relpath("manquant", posixpath.dirname(path) or ".")
            else:
                name = re.match(r"^(@[a-z0-9~-][\w.~-]*/[a-z0-9~-][\w.~-]*|[a-z0-9~-][\w.~-]*)(?:/|$)", wanted)
                if name and not wanted.startswith(("node:", "src/", "~/")):
                    packages.add(name.group(1))
                return match.group(0)
            return f"{before}{quote}{there if there.startswith('.') else './' + there}{quote}"

        out[f"src/components/{path}"] = IMPORT.sub(rewrite, item["source"]) if path.lower().endswith(CODE) else item["source"]
    if missing:
        out["src/components/manquant.ts"] = "/** À la place des styles et des images que vos composants demandent et qui n'ont pas été importés. */\nconst vide: any = \"\";\nexport default vide;\n"
    return out, packages - {"react", "react-dom"}


ALIGN = {"TOP": "flex-start", "CENTER": "center", "BOTTOM": "flex-end", "LEFT": "flex-start", "RIGHT": "flex-end"}


def _overlay(settings: dict[str, Any]) -> dict[str, Any]:
    position = str(settings.get("position") or "CENTER")
    row, column = (position.split("_") + ["CENTER"])[:2] if "_" in position else ("CENTER", "CENTER")
    return {"align": ALIGN.get(row, "center"), "justify": ALIGN.get(column, "center"), "background": settings.get("background") or "transparent",
            "closeOutside": settings.get("close_outside") is not False, **({"autoClose": settings["auto_close"]} if settings.get("auto_close") else {})}


def build_files(model: dict[str, Any], name: str, react: dict[str, dict[str, str]], images: dict[str, str]) -> dict[str, str]:
    """`images`: file name in src/images of each image of the mockup."""
    template = react_template()
    # The files of the prototype only: without the design system when it does not use it.
    shipped = (model.get("react") or {}).get("files") or {}
    project = Project(model, {path: item for path, item in react.items() if path in shipped}, images)
    files: dict[str, str] = {}
    for screen in model["screens"]:
        files |= ScreenWriter(project, screen, project.names[screen["id"]]).files()
    components, packages = _component_files(project.sources)
    files |= components
    names = [project.names[screen["id"]] for screen in model["screens"]]
    overlays = "".join(f"  {screen}: {_object(_overlay(settings))},\n" for screen, settings in project.overlays.items())
    start = project.names.get(model.get("start") or "") or (names[0] if names else "")
    files["src/App.tsx"] = "\n".join([
        'import { Prototype, type Overlay } from "./proto";', 'import { data, entities, variables } from "./data";', *(f'import {item} from "./screens/{item}";' for item in names), "",
        "/** Tous les écrans : `app.go(\"Nom\")` ouvre l'écran de ce nom. */", "const screens = {", *(f"  {item}," for item in names), "};", "",
        "/** Ceux qui s'ouvrent par-dessus l'écran courant. */", f"const overlays: Record<string, Overlay> = {{{chr(10) + overlays if overlays else ''}}};", "",
        "export default function App() {", f"  return <Prototype screens={{screens}} overlays={{overlays}} start={_attr(start)} data={{data}} entities={{entities}} variables={{variables}} />;", "}", ""])
    entities = [{"name": item["name"], "label": item.get("label") or item["name"], "fields": item.get("fields") or []} for item in model.get("entities") or []]
    variables = {item["name"]: item.get("initial") for item in model.get("variables") or []}
    files["src/data.ts"] = "\n\n".join([
        'import type { DataRecord, Entity } from "./proto";',
        "/** Les données fictives du prototype. */\nexport const data: Record<string, DataRecord[]> = " + _js_pretty(model.get("seed") or {}) + ";",
        "export const entities: Entity[] = " + _js_pretty(entities) + ";",
        "/** Les variables du prototype et leur valeur de départ. */\nexport const variables: Record<string, unknown> = " + _js_pretty(variables) + ";"]) + "\n"
    theme = model.get("theme") or {}
    colors = {f"--{key}": theme.get(key) for key in ("primary", "danger", "success", "text", "background", "font") if theme.get(key)}
    files["src/theme.css"] = "/* Les couleurs et la police du design system. */\n:root {\n" + "".join(f"  {line}\n" for line in _css(colors)) + "}\n"
    own_fonts = model.get("fonts") or []
    if own_fonts:
        files["src/polices.css"] = "\n".join(
            f'@font-face {{ font-family: {json.dumps(font["family"], ensure_ascii=False)}; font-weight: {font["weight"]}; font-style: {font["style"]}; src: url("./polices/{font["file"]}"); font-display: swap; }}'
            for font in own_fonts if font.get("file")) + "\n"
    roboto = any("roboto" in content.lower() for path, content in files.items() if path.endswith(".css"))
    files["src/main.tsx"] = "\n".join(['import { StrictMode } from "react";', 'import { createRoot } from "react-dom/client";', *(f'import "@fontsource/roboto/{weight}.css";' for weight in (400, 500, 700) if roboto),
                                       *(['import "./polices.css";'] if own_fonts else []), 'import "./theme.css";', 'import "./base.css";', 'import App from "./App";', "", 'createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);', ""])
    files["src/base.css"] = (template / "base.css").read_text(encoding="utf-8")
    for part in ("index.tsx", "engine.ts", "press.ts", "types.ts"):
        files[f"src/proto/{part}"] = (template / "proto" / part).read_text(encoding="utf-8")
    files["src/vite-env.d.ts"] = '/// <reference types="vite/client" />\n'
    dependencies = {"react": "^18.3.1", "react-dom": "^18.3.1", **({"@fontsource/roboto": "^5.0.0"} if roboto else {}), **{item: "^2.0.0" if item in ("clsx", "classnames") else "*" for item in sorted(packages)}}
    package = {"name": "-".join(_words(name)).lower()[:60] or "prototype", "private": True, "version": "0.1.0", "type": "module", "scripts": {"dev": "vite", "build": "vite build", "preview": "vite preview"},
               "dependencies": dependencies, "devDependencies": {"@types/react": "^18.3.0", "@types/react-dom": "^18.3.0", "@vitejs/plugin-react": "^4.3.0", "typescript": "~5.6.3", "vite": "^5.4.0"}}
    files["package.json"] = json.dumps(package, ensure_ascii=False, indent=2) + "\n"
    files["vite.config.ts"] = 'import react from "@vitejs/plugin-react";\nimport { defineConfig } from "vite";\n\nexport default defineConfig({ plugins: [react()] });\n'
    files["tsconfig.json"] = json.dumps({"compilerOptions": {"target": "ES2022", "lib": ["ES2022", "DOM", "DOM.Iterable"], "module": "ESNext", "moduleResolution": "bundler", "jsx": "react-jsx", "strict": True,
                                                             "allowJs": True, "skipLibCheck": True, "noEmit": True, "isolatedModules": True, "types": ["vite/client"]}, "include": ["src"]}, indent=2) + "\n"
    files[".gitignore"] = "node_modules\ndist\n"
    title = re.sub(r"\s+", " ", name).strip() or "Prototype"
    escaped = title.replace("&", "&amp;").replace("<", "&lt;")
    files["index.html"] = f'<!doctype html>\n<html lang="fr">\n  <head>\n    <meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1" />\n    <title>{escaped}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>\n'
    files["README.md"] = _readme(escaped, project, packages)
    return files


def _js_pretty(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, indent=2).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029").replace('"__proto__":', '["__proto__"]:')


def _readme(title: str, project: Project, packages: set[str]) -> str:
    unknown = sorted(packages - {"clsx", "classnames"})
    lines = [f"# {title}", "", f"Projet React écrit par {APP_NAME} {VERSION} à partir du prototype.", "", "## Lancer", "", "Avec [Node.js](https://nodejs.org) 18 ou plus récent :", "", "```", "npm install", "npm run dev", "```", "",
             "## Où trouver quoi", "", "- `src/screens` : un fichier par écran, ses styles à côté.", *(["- `src/components` : vos composants React, tels que vous les avez importés."] if project.sources else []),
             "- `src/data.ts` : les données fictives.", "- `src/theme.css` : les couleurs et la police.", "- `src/proto` : la navigation, les formulaires et les listes. À remplacer par votre routeur et vos services pour en faire une vraie application.", "",
             "## Ce qui n’est pas repris", "", *(f"- {item} ;" for item in LIMITS[:-1]), f"- {LIMITS[-1]}.", ""]
    if unknown:
        lines += ["## Paquets à vérifier", "", "Vos composants demandent ces paquets ; leur version n’est pas connue, fixez-la dans `package.json` : " + ", ".join(f"`{item}`" for item in unknown) + ".", ""]
    return "\n".join(lines)


def build_zip(files: dict[str, str], images: dict[str, bytes], folder: str, fonts: dict[str, bytes] | None = None) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, content in sorted(files.items()):
            archive.writestr(f"{folder}/{path}", content)
        for name, content in sorted(images.items()):
            archive.writestr(f"{folder}/src/images/{name}", content)
        for name, content in sorted((fonts or {}).items()):
            archive.writestr(f"{folder}/src/polices/{name}", content)
    return buffer.getvalue()
