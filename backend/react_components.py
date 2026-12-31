"""React components brought by the user: what each file exports, the properties of each component
(read in its TypeScript types, else in its parameters), and how they are linked to the components
of the Figma design system.

    project["react"] = {"files": [{"path", "size", "at"}], "components": [{"id", "name", "file", "export", "props", "extra"}]}
    <project>/react.json = {path: {"source", "code"}}   code: compiled in the browser (JSX, TypeScript → CommonJS)
    project["react_links"] = {figma_key: {"component": id | None, "props": {prop: rule}}}   None: keep the Figma layers
    rule = {"from": "prop", "prop": "Type", "values": {"Primary": "primary"}} | {"from": "text", "layer": "/Label"} | {"from": "fixed", "value": …}

This code is never run by the server, nor in the page of ProtoLab: the player runs it in an
isolated frame (see frontend/src/player/ReactFrame.tsx).
"""
from __future__ import annotations

import hashlib
import re
from typing import Any

from components import WORDS, component_key, norm
from figma_reader import iter_nodes

# Where the files of the design system sit among those of a project (see shared_react.py).
PREFIX = "@design-system/"
MAX_FILES = 400
MAX_FILE = 3 * 1024 * 1024
MAX_TOTAL = 12 * 1024 * 1024
CODE = (".tsx", ".jsx", ".ts", ".js", ".mjs")
SAFE_PATH = re.compile(r"^(?!/)(?!.*(?:^|/)\.\.?(?:/|$))[\w@$()\[\]+ .~-]+(?:/[\w@$()\[\]+ .~-]+)*$", re.U)
PROP_TYPES = ("enum", "boolean", "string", "number", "node", "function", "other")


class ReactError(ValueError):
    pass


# --- Reading the source --------------------------------------------------------------------------------


def _strip_comments(source: str) -> str:
    """Without comments; strings are left as they are (« https:// » is not a comment)."""
    return re.sub(r"""("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|//[^\n]*|/\*.*?\*/""", lambda match: match.group(1) or " ", source, flags=re.S)


PAIRS = {"{": "}", "(": ")", "[": "]", "<": ">"}


def _closing(text: str, start: int) -> int:
    """Where the bracket opened at `start` closes (strings and arrows passed over); the end of the text without one."""
    stack = [PAIRS[text[start]]]
    angle = text[start] == "<"
    index = start + 1
    while index < len(text):
        char = text[index]
        if char in "\"'`":
            index += 1
            while index < len(text) and text[index] != char:
                index += 2 if text[index] == "\\" else 1
        elif char in "{([" or (char == "<" and angle):
            stack.append(PAIRS[char])
        elif char in "})]" or (char == ">" and angle and text[index - 1] != "="):
            if stack and char == stack[-1]:
                stack.pop()
                if not stack:
                    return index
        index += 1
    return len(text)


def _split(text: str, separators: str) -> list[str]:
    """Splits outside of brackets and strings."""
    parts, start, index = [], 0, 0
    while index < len(text):
        char = text[index]
        if char in "\"'`":
            index += 1
            while index < len(text) and text[index] != char:
                index += 2 if text[index] == "\\" else 1
        elif char in "{([":
            index = _closing(text, index)
        elif char == "<" and re.match(r"[\w$]", text[index - 1:index] or " "):
            index = _closing(text, index)
        elif char in separators:
            parts.append(text[start:index])
            start = index + 1
        index += 1
    parts.append(text[start:])
    return [part.strip() for part in parts if part.strip()]


def _type_text(name: str, sources: list[str]) -> str | None:
    """The definition of a type, looked for in the file first, then in the others."""
    if not re.fullmatch(r"[A-Za-z_$][\w$]*", name):
        return None
    for source in sources:
        match = re.search(rf"\binterface\s+{re.escape(name)}\b(?:<[^{{]*?>)?\s*(extends\s+([^{{]+))?\{{", source)
        if match:
            body = source[match.end() - 1:_closing(source, match.end() - 1) + 1]
            return f"{' & '.join(_split(match.group(2), ','))} & {body}" if match.group(2) else body
        match = re.search(rf"\btype\s+{re.escape(name)}\b(?:<[^=]*?>)?\s*=\s*", source)
        if match:
            rest = source[match.end():]
            end = 0
            while end < len(rest):
                char = rest[end]
                if char in "{([<":
                    end = _closing(rest, end)
                elif char in "\"'":
                    end = rest.find(char, end + 1) if rest.find(char, end + 1) > 0 else end
                elif char == ";" or (char == "\n" and not re.match(r"\s*[|&]", rest[end:]) and not re.search(r"[|&=]\s*$", rest[:end])):
                    break
                end += 1
            return rest[:end].strip()
    return None


def _object_keys(name: str, sources: list[str]) -> list[str]:
    for source in sources:
        match = re.search(rf"\bconst\s+{re.escape(name)}\b[^=]*=\s*\{{", source)
        if match:
            body = source[match.end():_closing(source, match.end() - 1)]
            keys = [re.match(r"""['"]?([\w$-]+)['"]?\s*:""", part) for part in _split(body, ",")]
            return [key.group(1) for key in keys if key]
    return []


def _literal(text: str) -> Any:
    text = text.strip()
    if re.fullmatch(r"""(['"`])[^'"`]*\1""", text):
        return text[1:-1]
    if re.fullmatch(r"-?\d+(\.\d+)?", text):
        return float(text) if "." in text else int(text)
    return {"true": True, "false": False}.get(text)


def _classify(text: str, sources: list[str], depth: int = 0) -> dict[str, Any]:
    text = text.strip().strip("|").strip()
    if depth > 5:
        return {"type": "other"}
    if re.fullmatch(r"\(.*\)", text, re.S) and _closing(text, 0) == len(text) - 1:
        return _classify(text[1:-1], sources, depth + 1)
    if "=>" in text or re.match(r"(?:React\.)?\w*(?:Handler|Dispatch)\b", text):
        return {"type": "function"}
    parts = [part for part in _split(text, "|") if part not in ("undefined", "null")]
    if len(parts) > 1:
        kinds = [_classify(part, sources, depth + 1) for part in parts]
        if all(kind["type"] == "boolean" for kind in kinds):
            return {"type": "boolean"}
        if any(kind["type"] == "node" for kind in kinds):
            return {"type": "node"}
        values = [value for kind in kinds for value in kind.get("values") or []]
        if values and all(kind["type"] in ("enum", "string", "number") for kind in kinds):
            return {"type": "enum", "values": list(dict.fromkeys(values))}
        return kinds[0] if len({kind["type"] for kind in kinds}) == 1 else {"type": "other"}
    text = parts[0] if parts else text
    literal = _literal(text)
    if isinstance(literal, bool):
        return {"type": "boolean"}
    if literal is not None:
        return {"type": "enum", "values": [literal]}
    if text in ("boolean", "string", "number"):
        return {"type": text}
    if re.match(r"(?:React\.)?(?:ReactNode|ReactElement|ReactChild|ReactText|JSX\.Element)\b", text):
        return {"type": "node"}
    keys = re.fullmatch(r"keyof\s+typeof\s+([\w$]+)", text)
    if keys:
        found = _object_keys(keys.group(1), sources)
        return {"type": "enum", "values": found} if found else {"type": "string"}
    alias = _type_text(text, sources)
    return _classify(alias, sources, depth + 1) if alias and not alias.lstrip().startswith("{") and "&" not in alias else {"type": "other"}


def _guess(name: str, default: Any) -> dict[str, Any]:
    """A property without a type: from its default value, else from its name."""
    if isinstance(default, bool) or re.match(r"(?:is|has|with|show)[A-Z]", name) or name in ("disabled", "checked", "selected", "active", "open", "loading", "required"):
        return {"type": "boolean"}
    if re.match(r"on[A-Z]", name):
        return {"type": "function"}
    if name in ("children", "icon", "leftIcon", "rightIcon"):
        return {"type": "node"}
    return {"type": "number"} if isinstance(default, (int, float)) else {"type": "string"}


def _members(text: str, sources: list[str], props: dict[str, dict[str, Any]], depth: int = 0) -> None:
    """The properties of a type: its own, those it extends or is joined with, those of an HTML element that matter here."""
    if depth > 6:
        return
    for part in _split(text, "&"):
        if part.startswith("{"):
            for member in _split(part[1:_closing(part, 0)], ";,\n"):
                match = re.match(r"""(?:readonly\s+)?['"]?([\w$-]+)['"]?\s*(\?)?\s*(:|\()\s*(.*)$""", member, re.S)
                if match:
                    name, optional, mark, kind = match.groups()
                    props[name] = {**({"type": "function"} if mark == "(" else _classify(kind, sources)), "required": not optional}
            continue
        generic = re.match(r"([\w$.]+)\s*<(.*)>$", part, re.S)
        if generic:
            name, inner = generic.group(1).removeprefix("React."), _split(generic.group(2), ",")
            if name in ("PropsWithChildren", "Partial", "Readonly", "Required", "Omit", "Pick"):
                if inner:
                    found: dict[str, dict[str, Any]] = {}
                    _members(inner[0], sources, found, depth + 1)
                    names = set(re.findall(r"""['"]([\w$-]+)['"]""", " ".join(inner[1:])))
                    props.update({key: value for key, value in found.items() if name not in ("Omit", "Pick") or (key in names) == (name == "Pick")})
                if name == "PropsWithChildren":
                    props.setdefault("children", {"type": "node", "required": False})
                continue
            if name in ("ComponentProps", "ComponentPropsWithoutRef", "ComponentPropsWithRef") or name.endswith("Attributes") or name == "HTMLProps":
                element = f"{name} {generic.group(2)}".lower()
                if "input" not in element:
                    props.setdefault("children", {"type": "node", "required": False})
                if any(word in element for word in ("button", "input", "select", "textarea")):
                    props.setdefault("disabled", {"type": "boolean", "required": False})
                if any(word in element for word in ("input", "textarea")):
                    props.setdefault("placeholder", {"type": "string", "required": False})
                continue
        found_type = _type_text(re.sub(r"<.*$", "", part, flags=re.S).strip(), sources)
        if found_type:
            _members(found_type, sources, props, depth + 1)


def _props_of(name: str, source: str, sources: list[str]) -> list[dict[str, Any]]:
    escaped = re.escape(name)
    parameters = annotation = ""
    function = re.search(rf"\bfunction\s+{escaped}\s*(?:<[^(]*>)?\(", source)
    constant = re.search(rf"\b(?:const|let|var)\s+{escaped}\b", source)
    start = -1
    if function:
        start = function.end() - 1
    elif constant:
        head = source[constant.end():constant.end() + 600]
        typed = re.match(r"\s*:\s*(?:React\.)?(?:FC|FunctionComponent|VFC)\s*<", head)
        if typed:
            open_at = constant.end() + typed.end() - 1
            annotation = source[open_at + 1:_closing(source, open_at)]
        wrapped = re.search(r"=\s*(?:React\.)?(?:forwardRef|memo)\s*<", head)
        if wrapped:
            open_at = constant.end() + wrapped.end() - 1
            inner = _split(source[open_at + 1:_closing(source, open_at)], ",")
            annotation = inner[-1] if inner else ""
        begin = re.search(r"=\s*(?:(?:React\.)?(?:forwardRef|memo)\s*(?:<.*?>)?\s*\(\s*)*(?:async\s+)?(?:function\s*[\w$]*\s*)?\(", head, re.S)
        if begin:
            start = constant.end() + begin.end() - 1
    if start >= 0:
        parameters = source[start + 1:_closing(source, start)].strip()
    first = _split(parameters, ",")[0] if parameters else ""
    destructured = ""
    if first.startswith("{"):
        end = _closing(first, 0)
        destructured = first[1:end]
        annotation = annotation or first[end + 1:].strip().lstrip(":").strip()
    elif ":" in first:
        annotation = annotation or first.split(":", 1)[1].strip()
    props: dict[str, dict[str, Any]] = {}
    if not annotation:
        annotation = f"{name}Props" if _type_text(f"{name}Props", sources[:1]) else ""
    if annotation:
        _members(annotation, sources, props)
    for part in _split(destructured, ","):
        match = re.match(r"""['"]?([\w$-]+)['"]?\s*(?::\s*[\w$]+\s*)?(?:=\s*(.+))?$""", part, re.S)
        if not match or part.startswith("..."):
            continue
        key, default = match.group(1), _literal(match.group(2)) if match.group(2) else None
        if key not in props:
            if annotation and props:
                continue
            props[key] = {**_guess(key, default), "required": False}
        if default is not None:
            props[key]["default"] = default
    return [{"name": key, **value} for key, value in props.items() if key not in ("ref", "key", "className", "style")]


def read_file(path: str, source: str, others: list[str]) -> list[dict[str, Any]]:
    """The components a file exports."""
    text = _strip_comments(source)
    exported: dict[str, str] = {}  # name in the file → name of the export
    for match in re.finditer(r"\bexport\s+(default\s+)?(?:async\s+)?(?:function|class|const|let|var)\s+([A-Z][\w$]*)", text):
        exported[match.group(2)] = "default" if match.group(1) else match.group(2)
    for match in re.finditer(r"\bexport\s*\{([^}]*)\}(\s*from\b)?", text):
        for item in [] if match.group(2) else _split(match.group(1), ","):
            pair = re.match(r"(?:type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?$", item)
            if pair and not item.startswith("type ") and re.match(r"[A-Z]", pair.group(2) or pair.group(1)):
                exported[pair.group(1)] = pair.group(2) or pair.group(1)
            elif pair and pair.group(2) == "default" and re.match(r"[A-Z]", pair.group(1)):
                exported[pair.group(1)] = "default"
    default = re.search(r"\bexport\s+default\s+(?:(?:React\.)?(?:memo|forwardRef|observer|styled)\s*(?:<.*?>)?\s*\(\s*)*([A-Z][\w$]*)\s*[;)\n]", text + "\n")
    if default:
        exported.setdefault(default.group(1), "default")
    elif re.search(r"\bexport\s+default\s+(?:function\s*\(|\(|(?:React\.)?(?:memo|forwardRef)\s*[(<])", text):
        exported["_default"] = "default"
    components = []
    stem = re.sub(r"\.(tsx|jsx|ts|js|mjs)$", "", path.rsplit("/", 1)[-1])
    if stem.lower() == "index" and "/" in path:
        stem = path.rsplit("/", 2)[-2]
    for local, export in exported.items():
        # Constants in capitals (« SIZES ») and contexts are not components.
        if re.fullmatch(r"[A-Z0-9_$]{2,}", local) or re.search(rf"\bconst\s+{re.escape(local)}\b[^=]*=\s*(?:React\.)?(?:createContext|\{{|\[|['\"0-9])", text):
            continue
        name = export if export != "default" else local if local != "_default" else stem[:1].upper() + stem[1:]
        components.append({"id": "r" + hashlib.sha1(f"{path}#{export}".encode()).hexdigest()[:12], "name": name, "file": path, "export": export,
                           "props": _props_of(local, text, [text, *others])})
    return components


def add_files(saved: dict[str, Any] | None, stored: dict[str, dict[str, str]], files: list[dict[str, Any]], at: str) -> dict[str, Any]:
    """Adds files (a file of the same path is replaced) and reads all the components again. The links
    hold on: a component is known by its file and its name."""
    for item in files:
        path, source, code = item.get("path"), item.get("source"), item.get("code")
        if not isinstance(path, str) or not isinstance(source, str) or not isinstance(code, str) or len(path) > 300 or not SAFE_PATH.match(path):
            raise ReactError(f"Fichier refusé : {str(path)[:80]}")
        if not path.lower().endswith((*CODE, ".css", ".json")):
            raise ReactError(f"« {path} » : seuls les fichiers .tsx, .jsx, .ts, .js, .css et .json sont repris.")
        if max(len(source), len(code)) > MAX_FILE:
            raise ReactError(f"« {path} » est trop lourd (3 Mo au plus).")
        stored[path] = {"source": source, "code": code, "at": at}
    if len(stored) > MAX_FILES or sum(len(item["code"]) + len(item["source"]) for item in stored.values()) > MAX_TOTAL * 2:
        raise ReactError("Trop de fichiers : 400 au plus, 12 Mo en tout. Importez seulement les composants utiles, sans node_modules.")
    return describe(saved, stored)


def describe(saved: dict[str, Any] | None, stored: dict[str, dict[str, str]]) -> dict[str, Any]:
    extra = {item["id"]: item.get("extra") or [] for item in (saved or {}).get("components") or []}
    texts = {path: _strip_comments(item["source"]) for path, item in stored.items() if path.lower().endswith(CODE)}
    components = []
    for path in sorted(texts):
        if re.search(r"\.(test|spec|stories|d)\.[a-z]+$", path):
            continue
        components += read_file(path, stored[path]["source"], [text for other, text in texts.items() if other != path])
    for item in components:
        item["extra"] = [prop for prop in extra.get(item["id"], []) if prop["name"] not in {known["name"] for known in item["props"]}]
    return {"files": [{"path": path, "size": len(item["source"]), "at": item.get("at", "")} for path, item in sorted(stored.items())],
            "components": sorted(components, key=lambda item: item["name"].lower())}


def all_props(component: dict[str, Any]) -> list[dict[str, Any]]:
    return [*component["props"], *(component.get("extra") or [])]


def clean_extra(raw: Any) -> list[dict[str, Any]]:
    """Properties described by hand (a component without types)."""
    props = []
    for item in raw if isinstance(raw, list) else []:
        name = str((item or {}).get("name") or "").strip() if isinstance(item, dict) else ""
        if not re.fullmatch(r"[A-Za-z_$][\w$-]{0,60}", name) or item.get("type") not in PROP_TYPES:
            raise ReactError("Propriété invalide : un nom sans espace, comme « variant ».")
        values = [str(value)[:80] for value in item.get("values") or []][:60]
        props.append({"name": name, "type": item["type"], "required": False, **({"values": values} if item["type"] == "enum" else {})})
    return props[:60]


# --- Links with the components of Figma -------------------------------------------------------------------


SYNONYMS = [
    ("primary", "primaire", "principal", "main", "filled", "plein"), ("secondary", "secondaire", "outline", "outlined", "contour"), ("tertiary", "tertiaire", "ghost", "text", "texte", "link", "lien"),
    ("small", "petit", "sm", "s", "compact"), ("medium", "moyen", "md", "m", "default", "defaut", "normal"), ("large", "grand", "lg", "l", "big"),
    ("success", "succes", "positive", "valid"), ("error", "erreur", "danger", "destructive", "critical"), ("warning", "alerte", "attention", "avertissement"), ("info", "information", "neutral", "neutre"),
    ("true", "oui", "yes", "on"), ("false", "non", "no", "off"),
    ("button", "bouton", "btn"), ("input", "champ", "field", "textfield"), ("card", "carte"), ("checkbox", "case", "caseacocher"), ("tab", "onglet"), ("tag", "chip", "badge", "etiquette", "puce"),
    ("variant", "type", "style", "kind", "variante", "appearance", "hierarchy"), ("size", "taille"), ("state", "etat", "status", "statut"),
]


def _same(first: Any, second: Any) -> bool:
    a, b = norm(str(first)), norm(str(second))
    return bool(a) and (a == b or any(a in group and b in group for group in SYNONYMS))


def figma_components(roots: list[dict[str, Any]], items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The components of the mockups and of the libraries, with their properties, their texts and an instance."""
    counts: dict[str, int] = {}
    for root in roots:
        for node in iter_nodes(root):
            key = component_key(node)
            if key:
                counts[key] = counts.get(key, 0) + 1
    out = []
    for item in items:
        props: dict[str, list[str]] = {}
        for variant in [item["instance"]["component"].get("props") or {}, *item["variants"]]:
            for name, value in variant.items():
                if value not in props.setdefault(name, []):
                    props[name].append(value)
        texts = [{"layer": layer["path"], "text": layer["text"]} for layer in item["layers"] if layer.get("text")]
        out.append({"key": item["key"], "name": item["name"], "count": counts.get(item["key"], 0), "props": props, "texts": texts, "kind": item["kind"], "instance": item["instance"]})
    return out


STATE_FLAGS = {"disabled": "disabled", "loading": "loading", "checked": "checked", "selected": "selected", "open": "open", "error": "error", "active": "selected", "invalid": "error"}


def suggest_props(figma: dict[str, Any], component: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """For each property of the React component: the Figma property with the same name or the same
    values, a state for a yes / no property (« State=Disabled » → disabled), a text for a label."""
    rules: dict[str, dict[str, Any]] = {}
    texts = list(figma["texts"])
    for prop in all_props(component):
        name, kind = prop["name"], prop["type"]
        if kind == "enum":
            best, score = None, 0
            for figma_prop, figma_values in figma["props"].items():
                pairs = {value: next((mine for mine in prop["values"] if _same(value, mine)), None) for value in figma_values}
                pairs = {value: mine for value, mine in pairs.items() if mine is not None}
                points = 2 * len(pairs) + _same(figma_prop, name)
                if pairs and points > score:
                    best, score = {"from": "prop", "prop": figma_prop, "values": pairs}, points
            if best:
                rules[name] = best
        elif kind == "boolean":
            words = WORDS.get(STATE_FLAGS.get(re.sub(r"^(is|has)", "", name).lower(), ""), [])
            for figma_prop, figma_values in figma["props"].items():
                if _same(figma_prop, name) and any(norm(value) in WORDS["checked"] for value in figma_values):
                    rules[name] = {"from": "prop", "prop": figma_prop, "values": {value: norm(value) in WORDS["checked"] for value in figma_values}}
                    break
                if norm(figma_prop) in ("state", "etat", "status", "statut") and any(norm(value) in words for value in figma_values):
                    rules[name] = {"from": "prop", "prop": figma_prop, "values": {value: norm(value) in words for value in figma_values}}
                    break
    # The texts: the property named like the layer first, then what is left, in order.
    wanted = [prop for prop in all_props(component) if prop["type"] in ("node", "string") and re.search(r"children|label|title|text|name|placeholder|description|subtitle|value|content", prop["name"], re.I)]
    for prop in wanted:
        match = next((text for text in texts if _same(text["layer"].rsplit("/", 1)[-1], prop["name"])), None)
        if match:
            rules[prop["name"]] = {"from": "text", "layer": match["layer"]}
            texts.remove(match)
    for prop in wanted:
        if prop["name"] not in rules and texts and (prop.get("required") or prop["name"] in ("children", "label", "title")):
            rules[prop["name"]] = {"from": "text", "layer": texts.pop(0)["layer"]}
    return rules


def suggest(figma: dict[str, Any], components: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The React component most like a component of Figma, by its name; never applied without a yes."""
    best, score = None, 0
    own = [norm(part) for part in re.split(r"[/\s_-]+", figma["name"]) if norm(part)]
    for component in components:
        words = [norm(word) for word in re.findall(r"[A-Z][a-z0-9]*|[a-z0-9]+", component["name"])]
        points = 3 if _same(figma["name"], component["name"]) else 2 if own and (_same(own[-1], component["name"]) or _same(own[0], component["name"])) else 1 if any(_same(a, b) for a in own for b in words) else 0
        if points > score:
            best, score = component, points
    return {"component": best["id"], "props": suggest_props(figma, best)} if best else None


def clean_link(raw: dict[str, Any], components: list[dict[str, Any]]) -> dict[str, Any]:
    if raw.get("component") is None:
        return {"component": None, "props": {}}
    component = next((item for item in components if item["id"] == raw["component"]), None)
    if component is None:
        raise ReactError("Ce composant React n’est plus dans le projet ni dans le design system.")
    known = {prop["name"] for prop in all_props(component)}
    props: dict[str, dict[str, Any]] = {}
    for name, rule in (raw.get("props") or {}).items():
        if name not in known or not isinstance(rule, dict):
            continue
        if rule.get("from") == "prop" and isinstance(rule.get("prop"), str) and isinstance(rule.get("values"), dict):
            props[name] = {"from": "prop", "prop": rule["prop"][:200], "values": {str(key)[:200]: value for key, value in rule["values"].items() if isinstance(value, (str, bool, int, float))}}
        elif rule.get("from") == "text" and isinstance(rule.get("layer"), str):
            props[name] = {"from": "text", "layer": rule["layer"][:300]}
        elif rule.get("from") == "fixed" and isinstance(rule.get("value"), (str, bool, int, float)):
            props[name] = {"from": "fixed", "value": rule["value"][:2000] if isinstance(rule["value"], str) else rule["value"]}
    return {"component": component["id"], "props": props}


def player_bundle(saved: dict[str, Any], stored: dict[str, dict[str, str]], links: dict[str, Any]) -> dict[str, Any]:
    """What the player needs to run the components: their compiled files, and the rules of the links."""
    return {
        "components": {item["id"]: {"name": item["name"], "file": item["file"], "export": item["export"], "flags": [prop["name"] for prop in all_props(item) if prop["type"] == "boolean"]}
                       for item in saved.get("components") or []},
        "files": {path: item["code"] for path, item in stored.items()},
        "links": links,
    }


def apply(screens: list[dict[str, Any]], saved: dict[str, Any] | None, stored: dict[str, dict[str, str]], links: dict[str, Any] | None) -> dict[str, Any] | None:
    """Marks the layers drawn by a React component; returns what the player needs, None when nothing uses any."""
    known = {item["id"] for item in (saved or {}).get("components") or []}
    active = {key: link for key, link in (links or {}).items() if link.get("component") in known}
    used: set[str] = set()

    def visit(node: dict[str, Any]) -> None:
        if node.get("react"):
            used.add(node["react"].get("component"))
            return
        key = component_key(node)
        if key in active:
            # Its Figma layers stay: they give the texts, and what is shown if the component fails.
            node["react"] = {"component": active[key]["component"], "link": key}
            used.add(active[key]["component"])
            return
        for child in node.get("children") or []:
            visit(child)

    for screen in screens:
        for root in (screen.get("root"), (screen.get("alt") or {}).get("root")):
            if root:
                visit(root)
    if not used:
        return None
    if not any(item.get("shared") and item["id"] in used for item in (saved or {}).get("components") or []):
        # A prototype without any component of the design system does not carry it.
        saved = {**(saved or {}), "components": [item for item in (saved or {}).get("components") or [] if not item.get("shared")]}
        stored = {path: item for path, item in stored.items() if not path.startswith(PREFIX)}
        own = {item["id"] for item in saved["components"]}
        active = {key: link for key, link in active.items() if link["component"] in own}
    return player_bundle(saved or {}, stored, active)
