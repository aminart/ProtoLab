"""The code of a React component, written or changed by the model from a description
(« un curseur qui recalcule la mensualité »).

Nothing is saved here: the editor shows a preview, and the user saves. The model answers with a block
of code, not JSON (long code inside JSON is where small local models fail). What it says is never
trusted: the code must export a component, use only what is there, and differ from the one before.
"""
from __future__ import annotations

import re
from typing import Any

import openai_client
import react_components as react
from openai_client import ModelAnswerError, complete

MAX_DESCRIPTION = 4000
MAX_SOURCE = 40_000
MAX_NEIGHBOURS = 20_000
PACKAGES = {"react", "react-dom", "react-dom/client", "react/jsx-runtime", "clsx", "classnames"}
FENCE = re.compile(r"```[ \t]*([\w+-]*)[^\n]*\n(.*?)\n?[ \t]*```", re.S)
IMPORT = re.compile(r"""(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*)(['"])([^'"\n]+)\1""")

SYSTEM = (
    "Tu écris des composants React pour un outil de prototypage. À partir d’une description, tu écris ou modifies un "
    "composant qui marche vraiment : états, saisie, calculs, clavier. Tu réponds par une phrase courte en français, puis "
    "par le fichier complet dans un seul bloc ```tsx."
)

RULES = """Règles :
- Le fichier complet, jamais un extrait ni « reste du code inchangé ».
- Un composant exporté par son nom (« export function Curseur(…) »), avec ses propriétés décrites par un type TypeScript et une valeur par défaut pour chacune : il doit s’afficher sans aucune propriété.
- Les fonctions reçues (onChange, onSelect…) sont facultatives : appelle-les avec « ?. ».
- React 18, clsx et classnames seulement ; aucun autre paquet, aucune image distante, aucun appel réseau, ni localStorage.
- Le style est dans l’attribut style, ou dans une balise <style> du composant ; pas de classes Tailwind.
- Le composant est affiché dans un cadre à sa taille : pas de position fixed, et ce qui se déplie pousse le contenu au lieu de flotter.
- Utilisable au clavier, textes en français."""


class Unusable(ValueError):
    """The answer cannot be used; the message says why, to the model and to the user."""


def read_answer(text: str) -> tuple[str, str]:
    """The sentence and the code of an answer."""
    blocks = [match for match in FENCE.finditer(text) if match.group(1).lower() not in ("css", "json", "bash", "sh")]
    if not blocks:
        raise Unusable("la réponse est coupée avant la fin du code" if "```" in text else "la réponse ne contient pas de code")
    block = max(blocks, key=lambda match: len(match.group(2)))
    said = re.sub(r"\s+", " ", FENCE.sub(" ", text)).strip()
    return said[:400], block.group(2).strip() + "\n"


def check(path: str, source: str, before: str | None, stored: dict[str, dict[str, str]]) -> list[dict[str, Any]]:
    """The components of the code; refused when it cannot work here, or changes nothing."""
    if len(source) > react.MAX_FILE:
        raise Unusable("le code est trop long")
    components = react.read_file(path, source, [item["source"] for other, item in stored.items() if other != path and other.endswith(react.CODE)])
    if not components:
        raise Unusable("aucun composant n’est exporté (« export function MonComposant(…) »)")
    if before is not None:
        if re.sub(r"\s+", "", source) == re.sub(r"\s+", "", before):
            raise Unusable("le code est identique à celui d’avant")
        lost = {item["export"] for item in react.read_file(path, before, [])} - {item["export"] for item in components}
        if lost:
            raise Unusable(f"le composant exporté « {sorted(lost)[0]} » a disparu ou a changé de nom")
    allowed = {match.group(2) for match in IMPORT.finditer(before or "")}
    for match in IMPORT.finditer(source):
        if match.group(2) not in PACKAGES and match.group(2) not in allowed:
            raise Unusable(f"le code utilise « {match.group(2)} », qui n’est pas disponible")
    return components


def prompt(description: str, path: str, before: str | None, error: str, theme: dict[str, str], stored: dict[str, dict[str, str]]) -> str:
    parts = []
    if before is not None:
        parts.append(f"Fichier à modifier, « {path} » :\n```tsx\n{before}\n```\nGarde le nom des composants exportés, leurs propriétés et tout ce que la demande ne change pas.")
        # The files it imports: the model must know what they offer.
        names = {re.sub(r"\.\w+$", "", match.group(2).rsplit("/", 1)[-1]) for match in IMPORT.finditer(before)} - PACKAGES
        room = MAX_NEIGHBOURS
        for other, item in stored.items():
            if other != path and re.sub(r"\.\w+$", "", other.rsplit("/", 1)[-1]) in names and len(item["source"]) <= room:
                room -= len(item["source"])
                parts.append(f"Fichier importé, « {other} », pour information :\n```\n{item['source']}\n```")
    else:
        parts.append("Il n’y a pas encore de code : écris un nouveau composant.")
        parts.append("Style du projet, à suivre : " + ", ".join(f"{name} {theme[key]}" for key, name in (("primary", "couleur principale"), ("danger", "erreur"), ("success", "succès"), ("text", "texte"), ("background", "fond"), ("font", "police"))))
    if error:
        parts.append(f"À l’affichage, ce code donne cette erreur, à corriger : {error[:500]}")
    parts.append(f"Demande :\n<<<\n{description[:MAX_DESCRIPTION]}\n>>>")
    parts.append(RULES)
    return "\n\n".join(parts)


def write(description: str, path: str | None, before: str | None, error: str, theme: dict[str, str], stored: dict[str, dict[str, str]]) -> dict[str, Any]:
    if before is not None and len(before) > MAX_SOURCE:
        raise ModelAnswerError("ce fichier est trop long pour être modifié ainsi (40 000 caractères au plus).")
    client = openai_client.get_openai_client()
    messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt(description, path or "", before, error, theme, stored)}]
    why = ""
    for _ in range(2):
        text = complete(client, messages, temperature=0)
        try:
            said, source = read_answer(text)
            components = check(path or "Composant.tsx", source, before, stored)
            return {"source": source, "reply": said, "name": components[0]["name"]}
        except Unusable as exc:
            why = str(exc)
            messages = [*messages[:2], {"role": "assistant", "content": text or "…"},
                        {"role": "user", "content": f"Inutilisable : {why}. Réponds de nouveau, avec le fichier complet et corrigé dans un seul bloc ```tsx."}]
    raise ModelAnswerError(f"{why}. Rien n’a été modifié.")
