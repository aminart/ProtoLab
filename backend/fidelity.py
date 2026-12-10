"""Describes how the prototype differs from the Figma render of a screen (model that reads images)."""
from __future__ import annotations

from typing import Any

from openai_client import complete_json

SYSTEM = (
    "Tu compares la maquette Figma d’un écran (image 1) à sa reproduction dans un prototype (image 2), pour une "
    "designer UX qui veut un prototype fidèle. Tu ne signales que les écarts visibles qui comptent : élément manquant "
    "ou en trop, texte différent, couleur, police, taille, alignement, espacement, image absente. Tu réponds uniquement "
    "avec un objet JSON valide."
)

PROMPT = """Écran : « {name} ».
Image 1 : la maquette Figma. Image 2 : le prototype.

Réponds avec ce JSON, les écarts les plus visibles d’abord (au plus 10, tableau vide si les deux images sont identiques) :
{{"differences": [{{"zone": "<où, en quelques mots>", "description": "<l’écart, une phrase courte en français>", "importance": "forte|moyenne|faible"}}]}}"""


def describe(name: str, reference: str, render: str) -> list[dict[str, str]]:
    raw = complete_json(SYSTEM, PROMPT.format(name=name), images=[reference, render])
    result = []
    for item in raw.get("differences") or []:
        if isinstance(item, dict) and item.get("description"):
            importance = item.get("importance") if item.get("importance") in ("forte", "moyenne", "faible") else "moyenne"
            result.append({"zone": str(item.get("zone") or "")[:80], "description": str(item["description"])[:240], "importance": importance})
    return result[:10]
