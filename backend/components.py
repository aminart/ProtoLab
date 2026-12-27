"""The components of the prototype, set once for all their instances: what kind of control each
is, which variant of its set shows each state (rest, hover, pressed, focus, disabled, error,
checked…), how it moves from one state to the next, and changes to its look made in ProtoLab
rather than in Figma.

Saved in the project as project["components"][key], key = the key of the component set (or of
the component when it has no set):
    {"kind": str, "animation": "none" | "soft" | "dynamic",
     "states": {state_id: {"props": {...} | None, "style": {layer_path: {css: value}}}},
     "custom_states": [{"id", "name", "trigger": "click" | "hover"}]}
A state without "props" takes the variant found by its name; "props": None means "no variant".
Layer paths are built from layer names, as in the player ("" is the component itself,
"/Label", "/Icon/Vector", "/Item#2" for a second layer of the same name).
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any

KINDS = {
    "button": "Bouton", "input": "Champ", "select": "Liste déroulante", "checkbox": "Case à cocher", "toggle": "Interrupteur",
    "tab": "Onglet", "chip": "Filtre / puce", "card": "Carte", "custom": "Personnalisé", "none": "Statique",
}
STATE_LABELS = {
    "rest": "Repos", "hover": "Survol", "pressed": "Appui", "focus": "Focus", "disabled": "Désactivé", "loading": "Chargement",
    "error": "Erreur", "checked": "Coché", "selected": "Sélectionné", "open": "Ouvert",
}
STATES_BY_KIND = {
    "button": ["rest", "hover", "pressed", "focus", "disabled", "loading"],
    "input": ["rest", "hover", "focus", "error", "disabled"],
    "select": ["rest", "hover", "focus", "open", "error", "disabled"],
    "checkbox": ["rest", "checked", "hover", "disabled"],
    "toggle": ["rest", "checked", "hover", "disabled"],
    "chip": ["rest", "selected", "hover", "disabled"],
    "tab": ["rest", "selected", "hover"],
    "card": ["rest", "hover", "pressed", "selected"],
    "custom": ["rest", "hover", "pressed"],
    "none": ["rest"],
}
WORDS = {
    "rest": ["default", "defaut", "repos", "rest", "enabled", "normal", "idle", "base", "off", "unchecked", "false", "inactive", "unselected", "closed", "ferme"],
    "hover": ["hover", "hovered", "survol", "survole", "over"],
    "pressed": ["pressed", "press", "appui", "appuye", "clicked", "down", "active"],
    "focus": ["focus", "focused", "focusvisible"],
    "disabled": ["disabled", "desactive", "inactif", "disable"],
    "loading": ["loading", "chargement", "busy", "spinner", "pending"],
    "error": ["error", "erreur", "invalid", "invalide", "danger"],
    "checked": ["checked", "coche", "on", "true", "oui", "yes", "selected", "active", "actif"],
    "selected": ["selected", "selectionne", "active", "actif", "current", "on", "true"],
    "open": ["open", "opened", "ouvert", "expanded", "deploye"],
}
STATE_PROPS = ["state", "etat", "status", "statut", "interaction", "mode", "checked", "selected", "value", "open", "active", "type"]
# Style properties that can be changed in ProtoLab (CSS names, as in the model).
EDITABLE = ("backgroundColor", "color", "borderColor", "borderWidth", "borderRadius", "padding", "fontSize", "fontWeight", "opacity", "boxShadow", "gap")
ANIMATIONS = ("none", "soft", "dynamic")


def norm(value: str) -> str:
    text = unicodedata.normalize("NFKD", str(value)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", text)


def component_key(node: dict[str, Any]) -> str | None:
    component = node.get("component") or {}
    return component.get("setKey") or component.get("key") or None


def _walk(node: dict[str, Any] | None, parents: tuple[str, ...] = ()):
    """Each node with the keys of the components it is inside."""
    if not node:
        return
    yield node, parents
    key = component_key(node)
    inner = parents + ((key,) if key else ())
    for child in node.get("children") or []:
        yield from _walk(child, inner)


def _nested(tree: dict[str, Any] | None, own: str) -> set[str]:
    """Keys of the components drawn inside a component (in its instance or its variants)."""
    found = set()
    for node, _ in _walk(tree):
        key = component_key(node)
        if key and key != own and node is not tree:
            found.add(key)
    return found


def detect_kind(name: str, roles: set[str]) -> str:
    key = norm(name)
    if "input" in roles:
        return "select" if any(word in key for word in ("select", "dropdown", "deroulant", "combobox")) else "input"
    if "checkbox" in roles:
        return "toggle" if any(word in key for word in ("toggle", "switch", "interrupteur")) else "checkbox"
    for kind, words in (("toggle", ("toggle", "switch", "interrupteur")), ("tab", ("tab", "onglet", "segment")),
                        ("select", ("select", "dropdown", "deroulant")), ("chip", ("chip", "tag", "filtre", "filter", "pill", "badge")),
                        ("checkbox", ("checkbox", "radio", "case")), ("input", ("input", "field", "champ", "textfield", "textarea")),
                        ("button", ("button", "bouton", "btn", "cta", "link")), ("card", ("card", "carte", "tile", "item", "row", "cell"))):
        if any(word in key for word in words):
            return kind
    if "button" in roles:
        return "button"
    return "custom"


def _differs_by(variant: dict[str, str], rest: dict[str, str]) -> list[str]:
    return [key for key in set(variant) | set(rest) if norm(variant.get(key, "")) != norm(rest.get(key, ""))]


def auto_states(variants: list[dict[str, Any]], rest: dict[str, str], states: list[str]) -> dict[str, dict[str, str] | None]:
    """The variant that shows each state: the one that differs from the rest variant by a value
    named like the state (« State=Hover »), the other properties (size, type) kept."""
    found: dict[str, dict[str, str] | None] = {"rest": rest if variants else None}
    for state in states:
        if state == "rest":
            continue
        best, best_score = None, 0
        for variant in variants:
            props = variant.get("props") or {}
            changed = _differs_by(props, rest)
            if not changed:
                continue
            score = 0
            for key in changed:
                if norm(props.get(key, "")) in WORDS[state] or (norm(key) in WORDS[state] and norm(props.get(key, "")) in WORDS["checked"]):
                    score = max(score, 3 if norm(key) in STATE_PROPS else 2)
            score -= len(changed) - 1  # fewer other differences: closer to the instance
            if score > best_score:
                best, best_score = props, score
        found[state] = best
    return found


def layers_of(tree: dict[str, Any] | None) -> list[dict[str, Any]]:
    """The layers of a component that can be restyled: path, name, kind, current style."""
    layers: list[dict[str, Any]] = []

    def visit(node: dict[str, Any], path: str, depth: int) -> None:
        if depth > 6 or len(layers) > 60:
            return
        style = node.get("style") or {}
        layers.append({"path": path, "name": node.get("name") or "Calque", "type": node.get("type"), "depth": depth,
                       "style": {key: style[key] for key in EDITABLE if key in style}, **({"text": node["text"][:40]} if node.get("text") else {})})
        seen: dict[str, int] = {}
        for child in node.get("children") or []:
            name = child.get("name") or ""
            seen[name] = seen.get(name, 0) + 1
            visit(child, f"{path}/{name}{'#' + str(seen[name]) if seen[name] > 1 else ''}", depth + 1)

    if tree:
        visit(tree, "", 0)
    return layers


def rest_variant(variants: list[dict[str, Any]]) -> dict[str, Any]:
    """The variant shown at rest: « State=Default », else the first one."""
    for variant in variants:
        props = variant.get("props") or {}
        if any(norm(value) in WORDS["rest"] for value in props.values()):
            return variant
    return variants[0]


def library_sets(components: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    """The components of the libraries, by set (or alone), as variants: the first library wins."""
    sets: dict[str, list[dict[str, Any]]] = {}
    seen: set[str] = set()
    for component in components:
        key = component.get("setKey") or component.get("key")
        own = component.get("key") or component.get("id")
        if not key or not component.get("tree") or own in seen:
            continue
        seen.add(own)
        sets.setdefault(key, []).append({"name": component.get("name", ""), "props": component.get("props") or {}, "tree": component["tree"],
                                         "set": component.get("set") or component.get("name") or "Composant"})
    return sets


def catalog(model: dict[str, Any], saved: dict[str, Any] | None, library: dict[str, list[dict[str, Any]]] | None = None) -> list[dict[str, Any]]:
    """Every component used in the screens, with its level (atom, molecule, organism), what it is
    made of, its variants, the variant of each state and the changes made in ProtoLab. With the
    libraries, their components not used yet come too: set in advance, they are recognised by
    their key as soon as a screen that uses them is imported."""
    saved = saved or {}
    variants = dict(model.get("variants") or {})
    found: dict[str, dict[str, Any]] = {}
    for screen in model.get("screens") or []:
        for node, parents in _walk(screen.get("root")):
            key = component_key(node)
            if not key:
                continue
            component = node["component"]
            entry = found.setdefault(key, {
                "key": key, "name": component.get("set") or component.get("name") or "Composant", "count": 0, "screens": [],
                "roles": set(), "instance": node, "screen": screen["id"], "props": component.get("props") or {}, "inside": set(), "parts": set(),
            })
            entry["count"] += 1
            if screen["id"] not in entry["screens"]:
                entry["screens"].append(screen["id"])
            if node.get("role"):
                entry["roles"].add(node["role"])
            if parents:
                entry["inside"].add(parents[-1])
            entry["parts"] |= _nested(node, key)
    unused: set[str] = set()
    for key, set_variants in (library or {}).items():
        if key in found:
            continue
        rest = rest_variant(set_variants)
        tree = rest["tree"]
        unused.add(key)
        variants.setdefault(key, [{k: v for k, v in item.items() if k != "set"} for item in set_variants])
        found[key] = {"key": key, "name": rest["set"], "count": 0, "screens": [], "roles": {tree["role"]} if tree.get("role") else set(),
                      "instance": {**tree, "component": {"key": key, "name": rest["name"], "set": rest["set"], "setKey": key, "props": rest["props"]}},
                      "screen": None, "props": rest["props"], "inside": set(), "parts": set()}
    for key, entry in found.items():
        entry["parts"] |= _nested(entry["instance"], key) if key in unused else set()
        for variant in variants.get(key) or []:
            entry["parts"] |= _nested(variant.get("tree"), key)
        entry["parts"] &= set(found)

    def level(key: str, seen: frozenset = frozenset()) -> int:
        parts = found[key]["parts"] - seen - {key}
        return 0 if not parts else 1 + max(level(part, seen | {key}) for part in parts)

    items = []
    for key, entry in found.items():
        fiche = saved.get(key) or {}
        kind = fiche.get("kind") or detect_kind(entry["name"], entry["roles"])
        set_variants = variants.get(key) or []
        rest_props = entry["props"]
        if set_variants and not any(variant["props"] == rest_props for variant in set_variants):
            rest_props = set_variants[0]["props"]
        states = STATES_BY_KIND.get(kind, ["rest"]) + [state["id"] for state in fiche.get("custom_states") or []]
        auto = auto_states(set_variants, rest_props, [state for state in states if state in WORDS])
        saved_states = fiche.get("states") or {}
        state_rows = []
        for state in states:
            own = saved_states.get(state) or {}
            custom = next((item for item in fiche.get("custom_states") or [] if item["id"] == state), None)
            props = own["props"] if "props" in own else auto.get(state)
            state_rows.append({
                "id": state, "name": custom["name"] if custom else STATE_LABELS.get(state, state),
                "props": props, "auto": "props" not in own, "custom": bool(custom), "trigger": (custom or {}).get("trigger"),
                "style": own.get("style") or {},
            })
        depth = level(key)
        overrides = sum(len(values) for row in state_rows for values in row["style"].values())
        items.append({
            "key": key, "name": entry["name"], "count": entry["count"], "screens": entry["screens"], "screen": entry["screen"],
            "kind": kind, "kind_auto": "kind" not in fiche, "kind_label": KINDS.get(kind, kind),
            "level": ["atom", "molecule", "organism"][min(depth, 2)],
            "parts": sorted(found[part]["name"] for part in entry["parts"]),
            "part_keys": sorted(entry["parts"]),
            "inside": sorted(found[parent]["name"] for parent in entry["inside"] if parent in found),
            "variants": [variant["props"] for variant in set_variants],
            "has_library": bool(set_variants),
            "instance": entry["instance"],
            "layers": layers_of(entry["instance"]),
            "animation": fiche.get("animation") or ("soft" if kind not in ("none",) and set_variants else "none"),
            "states": state_rows,
            # The look of each layer in the variant of each state, as drawn in Figma.
            "state_layers": {row["id"]: {layer["path"]: layer["style"] for layer in layers_of(variant["tree"])}
                             for row in state_rows if row["props"]
                             for variant in set_variants if variant["props"] == row["props"]},
            "custom_states": fiche.get("custom_states") or [],
            "overrides": overrides,
            "reviewed": bool(fiche.get("reviewed")),
            "missing_states": [row["name"] for row in state_rows if row["id"] != "rest" and not row["props"] and not row["style"] and not row["custom"]],
            "used": key not in unused,
            # Not in the screens yet: the variants travel with it, for the previews.
            **({"library_variants": variants.get(key) or []} if key in unused else {}),
        })
    order = {"organism": 0, "molecule": 1, "atom": 2}
    items.sort(key=lambda item: (not item["used"], order[item["level"]], -item["count"], item["name"].lower()))
    return items


def model_components(items: list[dict[str, Any]]) -> dict[str, Any]:
    """What the player needs, per component key."""
    out = {}
    for item in items:
        if not item.get("used", True):
            continue
        states = {row["id"]: {"props": row["props"], "style": row["style"]} for row in item["states"] if row["props"] or row["style"]}
        click = next((row["id"] for row in item["states"] if row["custom"] and row["trigger"] == "click" and row["props"]), None)
        hover = next((row["id"] for row in item["states"] if row["custom"] and row["trigger"] == "hover" and row["props"]), None)
        if not states and item["animation"] == "none":
            continue
        out[item["key"]] = {"kind": item["kind"], "animation": item["animation"], "states": states,
                            **({"click": click} if click else {}), **({"hover": hover} if hover else {})}
    return out


# --- Changes -----------------------------------------------------------------------------------------


class ComponentError(ValueError):
    pass


def _clean_style(style: Any) -> dict[str, dict[str, str]]:
    if not isinstance(style, dict):
        raise ComponentError("Apparence invalide.")
    clean: dict[str, dict[str, str]] = {}
    for path, values in style.items():
        if not isinstance(path, str) or len(path) > 300 or not isinstance(values, dict):
            raise ComponentError("Apparence invalide.")
        kept = {}
        for prop, value in values.items():
            if prop not in EDITABLE:
                raise ComponentError(f"Propriété non modifiable : {prop}.")
            value = str(value).strip()
            if len(value) > 120 or re.search(r"[;{}<>]|url\s*\(|expression", value, re.I):
                raise ComponentError(f"Valeur refusée pour {prop}.")
            if value:
                kept[prop] = value
        if kept:
            clean[path] = kept
    return clean


def update(saved: dict[str, Any], key: str, change: dict[str, Any]) -> dict[str, Any]:
    """Applies a change to a component; returns the new fiche."""
    fiche = dict(saved.get(key) or {})
    if "kind" in change:
        if change["kind"] is None:
            fiche.pop("kind", None)
        elif change["kind"] in KINDS:
            fiche["kind"] = change["kind"]
        else:
            raise ComponentError("Type de composant inconnu.")
    if "animation" in change:
        if change["animation"] not in ANIMATIONS:
            raise ComponentError("Animation inconnue.")
        fiche["animation"] = change["animation"]
    if "reviewed" in change:
        fiche["reviewed"] = bool(change["reviewed"])
    if "custom_states" in change:
        states = []
        for item in change["custom_states"] or []:
            name = str(item.get("name") or "").strip()[:40]
            if not name:
                continue
            state_id = item.get("id") or "c_" + (norm(name) or "etat")[:20]
            if state_id in STATE_LABELS:
                state_id = "c_" + state_id
            states.append({"id": state_id, "name": name, "trigger": item.get("trigger") if item.get("trigger") in ("click", "hover") else "click"})
        fiche["custom_states"] = states
        kept = {state["id"] for state in states} | set(STATE_LABELS)
        fiche["states"] = {state: value for state, value in (fiche.get("states") or {}).items() if state in kept}
    for state, value in (change.get("states") or {}).items():
        if not isinstance(state, str) or len(state) > 40:
            raise ComponentError("État invalide.")
        states = dict(fiche.get("states") or {})
        current = dict(states.get(state) or {})
        if value is None:
            states.pop(state, None)
        else:
            if "props" in value:
                if value["props"] == "auto":
                    current.pop("props", None)
                elif value["props"] is None or (isinstance(value["props"], dict) and all(isinstance(v, str) for v in value["props"].values())):
                    current["props"] = value["props"]
                else:
                    raise ComponentError("Variante invalide.")
            if "style" in value:
                current["style"] = _clean_style(value["style"])
                if not current["style"]:
                    current.pop("style")
            if current:
                states[state] = current
            else:
                states.pop(state, None)
        fiche["states"] = states
    return fiche


def figma_report(item: dict[str, Any]) -> str:
    """The changes made in ProtoLab, written to be reported in the Figma library."""
    lines = [f"{item['name']} — modifications faites dans ProtoLab"]
    names = {"backgroundColor": "Fond", "color": "Couleur du texte", "borderColor": "Couleur de bordure", "borderWidth": "Épaisseur de bordure",
             "borderRadius": "Arrondi", "padding": "Marge interne", "fontSize": "Taille du texte", "fontWeight": "Graisse", "opacity": "Opacité",
             "boxShadow": "Ombre", "gap": "Espacement"}
    layers = {layer["path"]: layer for layer in item["layers"]}
    for row in item["states"]:
        for path, values in row["style"].items():
            layer = layers.get(path, {})
            where = layer.get("name") or (path.rsplit("/", 1)[-1] if path else item["name"])
            for prop, value in values.items():
                drawn = layer.get("style") or {} if row["id"] == "rest" else (item.get("state_layers") or {}).get(row["id"], {}).get(path) or layer.get("style") or {}
                before = drawn.get(prop)
                lines.append(f"- {row['name']} · {where} · {names.get(prop, prop)} : {before or '—'} → {value}")
    return "\n".join(lines) if len(lines) > 1 else ""
