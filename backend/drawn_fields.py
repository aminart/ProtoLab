"""Fields recognised by how they are drawn, when their layer is not named as one.

In Figma a field is only a box with a text in it, often called « Frame 12 ». What gives it away is
the label above it (« Adresse e-mail »), or what is written in it (« Rechercher un praticien… »,
« nom@exemple.fr », « •••• »). A box one clicks is a button or a link, never a field.

A field recognised by mistake is cleared in Properties (« Champ à remplir »), like any other.
"""
from __future__ import annotations

import re
from typing import Any, Iterator

import editable
from figma_reader import CLICK_TRIGGERS, CONTAINERS, MULTILINE, _visible, iter_nodes, normalize

LABEL = re.compile(
    r"\b(e ?mail|mail|courriel|adresse|identifiant|login|username|user name|mot de passe|password|mdp|prenom|nom|name|telephone|portable|mobile|phone|"
    r"date|naissance|ville|city|code postal|zip|pays|country|rue|street|address|message|commentaires?|comments?|description|objet|sujet|subject|"
    r"montant|amount|quantite|iban|numero|number|code|age|poids|taille|societe|entreprise|company|recherche|search)\b")
SAMPLE = re.compile(
    r"^(rechercher? \S|search \S|saisi(r|ssez)\b|entrez\b|entrer\b|tapez\b|ecri(re|vez)\b|enter (your|a|an|the)\b|type (your|a|here)\b|"
    r"selectionne[rz]\b|choisi(r|ssez)\b|select (a|an|your)\b|ex(emple)? |e g |(votre|your) )")
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[a-z]{2,}$", re.I)
DATE = re.compile(r"^(jj|dd|mm)\s?[/.-]\s?(mm|dd|aa|yy)", re.I)
HIDDEN = re.compile(r"^[•●∙·*]{4,}$")
DRAWN_ROLES = ("input", "checkbox", "button", "upload", "slider")


def _shown(node: dict[str, Any]) -> bool:
    return node.get("visible", True) is not False


def _place(node: dict[str, Any]) -> tuple[float, float, float, float]:
    box = node.get("absoluteBoundingBox") or {}
    return tuple(float(box.get(key) or 0) for key in ("x", "y", "width", "height"))  # type: ignore[return-value]


def _clicked(node: dict[str, Any]) -> bool:
    if node.get("transitionNodeID"):
        return True
    return any((item.get("trigger") or {}).get("type") in CLICK_TRIGGERS for item in node.get("interactions") or [] if isinstance(item, dict))


def _light(paints: list[dict[str, Any]] | None) -> float | None:
    """How light the visible colour is, from 0 (black) to 1 (white)."""
    for paint in reversed(_visible(paints)):
        color = paint.get("color")
        if paint.get("type") == "SOLID" and color:
            return 0.2126 * color.get("r", 0) + 0.7152 * color.get("g", 0) + 0.0722 * color.get("b", 0)
    return None


def _above(box: dict[str, Any], siblings: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The short text just above the box, on its left edge."""
    left, top, _width, _height = _place(box)
    found = []
    for item in siblings:
        if item.get("type") != "TEXT" or not _shown(item):
            continue
        x, y, _w, height = _place(item)
        gap = top - (y + height)
        text = str(item.get("characters") or "").strip()
        if -2 <= gap <= 16 and abs(x - left) <= 24 and height <= 28 and 0 < len(text) <= 40 and not text.endswith((".", "?", "!")):
            found.append((gap, item))
    return min(found, key=lambda entry: entry[0])[1] if found else None


def _inside(box: dict[str, Any], siblings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The texts in the box: its own, or those laid over a rectangle."""
    if box.get("type") != "RECTANGLE":
        return [item for item in iter_nodes(box) if item.get("type") == "TEXT" and _shown(item)]
    left, top, width, height = _place(box)
    return [item for item in siblings if item.get("type") == "TEXT" and _shown(item)
            and left <= _place(item)[0] < left + width and top <= _place(item)[1] < top + height]


def _centred(box: dict[str, Any], text: dict[str, Any]) -> bool:
    """A text in the middle of its box: a button."""
    left, _top, width, _height = _place(box)
    x, _y, wide, _h = _place(text)
    if (text.get("style") or {}).get("textAlignHorizontal") == "CENTER":
        return True
    return box.get("primaryAxisAlignItems") == "CENTER" and box.get("layoutMode") == "HORIZONTAL" or (
        x - left > 24 and abs((x - left) - (left + width - x - wide)) <= 4)


def _is_field(box: dict[str, Any], siblings: list[dict[str, Any]]) -> bool:
    if box.get("type") not in CONTAINERS | {"RECTANGLE"} or _clicked(box) or any(_clicked(item) for item in iter_nodes(box)):
        return False
    _left, _top, width, height = _place(box)
    if width < 100 or not 28 <= height <= 220:
        return False
    border, fill = bool(_visible(box.get("strokes"))) and bool(box.get("strokeWeight", 1)), _light(box.get("fills"))
    if not border and fill is None:
        return False
    texts = _inside(box, siblings)
    if len(texts) > 1 or any(_clicked(text) for text in texts):
        return False
    label = _above(box, siblings)
    words = normalize(str((label or {}).get("characters") or ""))
    named = bool(label and LABEL.search(words))
    if not texts:
        # An empty box says nothing by itself: its label must.
        return named and border and (height <= 72 or bool(MULTILINE.search(words)))
    text = texts[0]
    raw = str(text.get("characters") or "").strip()
    if not raw or len(raw) > 60 or _centred(box, text):
        return False
    sample = bool(EMAIL.match(raw) or DATE.match(raw) or HIDDEN.match(raw))
    invites = bool(SAMPLE.match(normalize(raw))) and not raw.endswith(("!", "?")) and (not raw.endswith(".") or raw.endswith("..."))
    if invites and normalize(raw).startswith(("votre ", "your ")):
        invites = bool(LABEL.search(normalize(raw)))
    if height > 72 and not (invites or (label and MULTILINE.search(words))):
        return False
    if named or (label and (sample or invites)):
        return True
    ink, title = _light(text.get("fills")), _light(label.get("fills")) if label else None
    if label and border and ink is not None and title is not None and ink - title >= 0.15:
        # Written paler than its label: an example, to replace.
        return True
    # Without any label: only on a light box, a dark one is a button or a message.
    return (sample or invites) and (fill is None or fill >= 0.85) and width >= 160


def find(frame: dict[str, Any]) -> list[str]:
    """The layers of a Figma screen that are drawn as fields."""
    def visit(node: dict[str, Any]) -> Iterator[str]:
        children = [child for child in node.get("children") or [] if isinstance(child, dict) and _shown(child)]
        for child in children:
            if _is_field(child, children):
                yield str(child.get("id"))
            elif not _clicked(child):
                yield from visit(child)

    return list(visit(frame))


def apply(root: dict[str, Any], frame: dict[str, Any]) -> dict[str, Any]:
    """The converted screen with these fields, besides those known by their name."""
    known: set[str] = set()
    for node in iter_nodes(root):
        if node.get("role") in DRAWN_ROLES:
            known.update(item["id"] for item in iter_nodes(node))
    marks = {node_id: True for node_id in find(frame) if node_id not in known}
    if not marks:
        return root
    root = editable.apply(root, marks)
    for node in iter_nodes(root):
        info = node.get("input") or {}
        if node["id"] in marks and HIDDEN.match(info.get("placeholder") or "") and not info.get("label"):
            info["label"] = "Mot de passe"
    return root
