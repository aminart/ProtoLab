"""Figma leaves out of its export the texts an interaction puts in a variable (« set rdv/heure to 14:30 »
comes with an empty value). They are found again in what is clicked: the time written on the slot, the
name of the person in the row. A value that is not found is left alone: the variable keeps its text.
"""
from __future__ import annotations

import re
from typing import Any, Iterator

from context_reader import normalize
from figma_reader import iter_nodes

SMALL = {"le", "la", "les", "un", "une", "des", "du", "de", "au", "aux", "et", "ou", "en", "pour", "par", "sur", "avec", "votre", "vos", "mon", "mes", "the", "of", "and", "for", "with"}
TIME = re.compile(r"\d{1,2}\s?[:h]\s?\d{2}")
DAYS = ("lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche")
MONTHS = "janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre"


def _texts(node: dict[str, Any]) -> list[str]:
    return [" ".join(str(item["characters"]).split()) for item in iter_nodes(node) if item.get("characters") and item.get("visible") is not False]


def _words(text: str) -> set[str]:
    return {word for word in re.findall(r"\w+", normalize(text)) if len(word) > 1 and word not in SMALL}


def _is_date(text: str) -> bool:
    return bool(re.search(rf"\b\d{{1,2}} ({MONTHS})\b", normalize(text)))


def _day(example: str, near: list[str]) -> str | None:
    """« Lun. », « 04 » above the slot: written as the example, « Mardi 5 janvier 2027 »."""
    whole = next((text for text in near if _is_date(text)), None)
    if whole:
        return whole
    day = next((name for text in near for name in DAYS if (word := normalize(text).strip(". ")) and len(word) >= 3 and name.startswith(word)), None)
    number = next((int(text) for text in near if re.fullmatch(r"\d{1,2}", text) and 1 <= int(text) <= 31), None)
    if number is None:
        return None
    out = re.sub(r"\b\d{1,2}\b", str(number), example, count=1)
    if day:
        for name in DAYS:
            out = re.sub(rf"\b{name}\b", lambda match: day.capitalize() if match[0][0].isupper() else day, out, flags=re.I)
    return out


def _like(example: str, clicked: list[str], around: list[list[str]]) -> str | None:
    if TIME.fullmatch(example.strip()):
        return next((match[0] for text in clicked if (match := TIME.search(text))), None)
    if _is_date(example):
        for near in [clicked, *around]:
            found = _day(example, near)
            if found:
                return found
        return None
    words = _words(example)
    return next((text for text in clicked if len(text) <= 80 and words & _words(text)), None)


def _nulls(actions: Any) -> Iterator[dict[str, Any]]:
    """The « set variable » without their text. Those under a condition are left: what it compares is lost too."""
    for action in actions or []:
        if isinstance(action, dict) and action.get("type") == "SET_VARIABLE":
            value = action.get("variableValue")
            if isinstance(value, dict) and value.get("type") == "STRING" and value.get("value") is None:
                yield action


def restore(payload: Any) -> int:
    """Fills the empty values of an export of the plugin, in place. Returns how many were found."""
    if not isinstance(payload, dict) or not isinstance(payload.get("nodes"), dict) or not isinstance(payload.get("variables"), dict):
        return 0
    variables = (payload["variables"].get("meta") or {}).get("variables") or {}
    examples: dict[str, str] = {}
    for key, variable in variables.items():
        values = [value for value in ((variable or {}).get("valuesByMode") or {}).values() if isinstance(value, str) and value.strip()]
        if values:
            examples[str(key)] = values[0]
    count = 0
    seen: dict[str, list[str]] = {}
    left: list[tuple[dict[str, Any], list[str]]] = []

    def fill(action: dict[str, Any], text: str) -> None:
        nonlocal count
        action["variableValue"]["value"] = text
        values = seen.setdefault(str(action["variableId"]), [])
        if text not in values:
            values.append(text)
        count += 1

    def visit(node: dict[str, Any], parents: list[dict[str, Any]]) -> None:
        for interaction in node.get("interactions") or []:
            empty = list(_nulls((interaction or {}).get("actions")))
            missed = []
            for action in empty:
                example = examples.get(str(action.get("variableId")))
                if example is None:
                    continue
                clicked = _texts(node)
                # What is written above: a column of slots, a card. Not the whole screen.
                around = [_texts(parent) for parent in reversed(parents[2:])][:2]
                found = _like(example, clicked, around)
                if found:
                    fill(action, found)
                else:
                    missed.append((action, clicked))
            if len(missed) == len(empty) > 1:
                # Several texts at once and none of them here: a new start (« Se connecter »).
                for action, _ in missed:
                    fill(action, examples[str(action["variableId"])])
            else:
                left.extend(missed)
        for child in node.get("children") or []:
            if isinstance(child, dict):
                visit(child, [*parents, node])

    for entry in payload["nodes"].values():
        if isinstance(entry, dict) and isinstance(entry.get("document"), dict):
            visit(entry["document"], [])
    # « Dr Martin · Médecine générale » also sets the reason of the visit: the known value that speaks of it.
    for action, clicked in left:
        known = {value: _words(value) for value in [examples[str(action["variableId"])], *seen.get(str(action["variableId"]), [])]}
        common = set.intersection(*known.values()) if len(known) > 1 else set()
        said = set().union(*(_words(text) for text in clicked)) if clicked else set()
        shared = {value: len((words - common) & said) for value, words in known.items()}
        best = max(shared.values(), default=0)
        if best and list(shared.values()).count(best) == 1:
            fill(action, next(value for value, number in shared.items() if number == best))
    return count
