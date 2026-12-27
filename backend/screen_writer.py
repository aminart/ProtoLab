"""Blocks written from a description: « une liste de demandes avec un filtre » → blocks made of the
components of the project (free_screens.py), to add to a screen.

The model names components and gives texts; everything is checked like the blocks the editor sends,
and what is unknown (a component that does not exist, a block of no known kind) is left out and said.
"""
from __future__ import annotations

import json
import re
import uuid
from typing import Any

import free_screens
from components import norm
from openai_client import complete_json

MAX_DESCRIPTION = 4000
MAX_COMPONENTS = 80

SYSTEM = (
    "Tu es l’assistant d’un outil de prototypage pour designers UX. À partir d’une description, tu composes le contenu "
    "d’un écran avec des blocs. Tu écris de vrais textes en français, courts et réalistes, jamais de faux latin. Tu "
    "préfères les composants fournis aux blocs simples quand ils conviennent. Tu réponds uniquement avec un objet JSON "
    "valide, sans texte autour."
)

FORMAT = """Réponds avec {"blocks": [bloc, …]}, dans l’ordre de haut en bas. Un bloc est l’un de :
{"kind": "text", "text": "…", "size": "title" | "subtitle" | "body" | "caption"}
{"kind": "button", "text": "…", "look": "primary" | "secondary" | "link"}
{"kind": "input", "label": "…", "placeholder": "…", "multiline": false}
{"kind": "checkbox", "label": "…"}
{"kind": "image", "height": 180}
{"kind": "divider"}
{"kind": "box", "direction": "row" | "column", "gap": 12, "padding": 16, "background": "#F9FAFB" ou null, "border": "#D0D5DD" ou null, "radius": 12, "children": [bloc, …]}
{"kind": "component", "name": "nom exact d’un composant", "props": {"Propriété": "Valeur"}, "texts": {"calque": "texte"}}
{"kind": "react", "name": "nom exact d’un composant React", "props": {"prop": "valeur"}}
Un bloc accepte aussi "width": "fill" | "auto" | nombre de pixels.
Une liste ou un tableau : un groupe en colonne, avec 3 à 5 éléments construits de la même façon.
Un seul bouton principal par écran. 40 blocs au plus."""


def _same_name(wanted: Any, items: list[dict[str, Any]]) -> dict[str, Any] | None:
    name = norm(str(wanted or ""))
    return next((item for item in items if norm(item["name"]) == name), None) if name else None


def prompt(description: str, screen: dict[str, Any], present: list[str], palette: list[dict[str, Any]], react: list[dict[str, Any]]) -> str:
    components = "\n".join(
        f"- {item['name']}" + (f" ; propriétés : {json.dumps(_choices(item), ensure_ascii=False)}" if _choices(item) else "")
        + (f" ; textes : {json.dumps({text['layer']: text['text'][:60] for text in item['texts'][:8]}, ensure_ascii=False)}" if item["texts"] else "")
        for item in palette[:MAX_COMPONENTS])
    codes = "\n".join(
        f"- {item['name']}" + "".join(f" ; {prop['name']} : {' | '.join(map(str, prop['values'])) if prop.get('values') else prop['type']}" for prop in item["props"][:12] if prop["type"] not in ("function", "other"))
        for item in react[:MAX_COMPONENTS])
    return f"""Écran « {screen['name']} », {screen['width']} × {screen['height']} pixels.
{"Textes déjà sur l’écran, à ne pas répéter : " + " / ".join(present[:40]) if present else "L’écran est vide."}

Composants du design system :
{components or "- aucun"}

Composants React :
{codes or "- aucun"}

Ce qu’il faut ajouter :
<<<
{description[:MAX_DESCRIPTION]}
>>>

{FORMAT}"""


def _choices(item: dict[str, Any]) -> dict[str, list[str]]:
    values: dict[str, list[str]] = {}
    for variant in item["variants"]:
        for name, value in variant.items():
            if value not in values.setdefault(name, []):
                values[name].append(value)
    return {name: found[:8] for name, found in values.items() if len(found) > 1}


def _component(raw: dict[str, Any], item: dict[str, Any]) -> dict[str, Any]:
    """The variant that has the most of the values asked for, and the texts of the layers that exist."""
    wanted = {str(name): str(value) for name, value in (raw.get("props") or {}).items()} if isinstance(raw.get("props"), dict) else {}
    best = max([item["props"], *item["variants"]], key=lambda variant: sum(2 if variant.get(name) == value else 0 for name, value in wanted.items())
               + sum(1 for name, value in item["props"].items() if variant.get(name) == value and name not in wanted))
    texts = {}
    for name, text in (raw.get("texts") or {}).items() if isinstance(raw.get("texts"), dict) else []:
        layer = next((entry["layer"] for entry in item["texts"] if entry["layer"] == name), None) or next((entry["layer"] for entry in item["texts"] if norm(entry["name"]) == norm(str(name))), None)
        if layer:
            texts[layer] = str(text)
    return {"kind": "component", "key": item["key"], "props": best, "texts": texts, "width": raw.get("width") or "auto"}


def clean(answer: dict[str, Any], palette: list[dict[str, Any]], react: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[str]]:
    """The blocks that can be drawn, and what was left out."""
    left: list[str] = []
    count = 0

    def visit(raw: Any, depth: int) -> dict[str, Any] | None:
        nonlocal count
        if not isinstance(raw, dict) or depth > free_screens.MAX_DEPTH - 1 or count >= 120:
            return None
        kind = raw.get("kind")
        block = dict(raw)
        if kind == "component":
            item = _same_name(raw.get("name"), palette)
            if not item:
                left.append(str(raw.get("name") or "composant")[:60])
                return None
            block = _component(raw, item)
        elif kind == "react":
            item = _same_name(raw.get("name"), react)
            if not item:
                left.append(str(raw.get("name") or "composant")[:60])
                return None
            known = {prop["name"]: prop for prop in item["props"]}
            props = {name: value for name, value in (raw.get("props") or {}).items() if name in known and (known[name]["type"] != "enum" or value in (known[name].get("values") or []))} if isinstance(raw.get("props"), dict) else {}
            block = {"kind": "react", "component": item["id"], "props": props, "width": raw.get("width")}
        elif kind not in free_screens.KINDS:
            left.append(str(kind or "bloc")[:60])
            return None
        for color in ("color", "background", "border"):
            if block.get(color) and not re.fullmatch(free_screens.COLOR, str(block[color])):
                block.pop(color)
        # In the flow of the screen: the model never gives positions.
        block.pop("x", None)
        block.pop("y", None)
        if kind == "box":
            children = raw.get("children")
            block["children"] = [child for child in (visit(item, depth + 1) for item in (children if isinstance(children, list) else [])) if child]
        count += 1
        block["id"] = f"b{uuid.uuid4().hex[:12]}"
        return free_screens.clean_block(block)

    raw_blocks = answer.get("blocks")
    blocks = [block for block in (visit(item, 1) for item in (raw_blocks if isinstance(raw_blocks, list) else [])) if block]
    return blocks, sorted(set(left))


def write(description: str, screen: dict[str, Any], present: list[str], palette: list[dict[str, Any]], react: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[str]]:
    return clean(complete_json(SYSTEM, prompt(description, screen, present, palette, react)), palette, react)
