"""Links offered after an import, for the elements that look clickable and lead nowhere: read in
the texts, the names of the screens and their order in Figma. Without a model; nothing is linked
before the user accepts."""
from __future__ import annotations

import re
from typing import Any

from context_reader import normalize
from figma_data import SEND_WORDS
from figma_reader import iter_nodes
from prototype_builder import BACK_WORDS, NEXT_WORDS, _starts_with, _texts

# Words that say nothing about the screen a button leads to.
EMPTY = set("le la les l un une des du de d au aux a et en mon ma mes votre vos ton ta tes notre nos se s y voir consulter afficher ouvrir "
            "aller acceder decouvrir gerer nouveau nouvelle ajouter creer modifier plus tout toutes tous ici the my your view see open go to "
            "all new add ecran page screen vers sur pour par".split())
DETAIL = {"detail", "fiche", "details"}
FORWARD = ("commencer", "demarrer", "c est parti", "get started", "start", "log in", "login", "sign in", "sign up")
ENOUGH = 60


def _words(text: str) -> list[str]:
    return [word for word in normalize(text).split() if not word.isdigit() and word not in EMPTY]


def _same(one: str, other: str) -> bool:
    """« réserver » and « réservation », « trajets » and « trajet »."""
    one, other = one.rstrip("sx"), other.rstrip("sx")
    if one == other:
        return True
    shared = 0
    for a, b in zip(one, other):
        if a != b:
            break
        shared += 1
    return shared >= 5 and shared >= min(len(one), len(other)) - 4


def _named(label: str, screens: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The screen a text names: the closest one, or none when two are as close."""
    exact = [screen for screen in screens if normalize(screen["name"]) == normalize(label)]
    if exact:
        return exact[0]
    words = _words(label)
    if not words:
        return None
    scored = []
    for screen in screens:
        name = _words(screen["name"])
        if not name:
            continue
        hits = sum(any(_same(word, other) for other in name) for word in words)
        if hits == len(words) or (hits and hits == len(name)):
            scored.append((hits / max(len(words), len(name)), screen))
    scored.sort(key=lambda item: -item[0])
    if not scored or (len(scored) > 1 and scored[0][0] == scored[1][0]):
        return None
    return scored[0][1]


def in_reading_order(screens: list[dict[str, Any]], boxes: dict[str, dict[str, float]]) -> list[dict[str, Any]]:
    """The screens as laid out in Figma: line by line, from left to right."""
    placed = [screen for screen in screens if screen["id"] in boxes]
    if len(placed) < len(screens):
        return screens
    rows: list[list[dict[str, Any]]] = []
    for screen in sorted(placed, key=lambda item: boxes[item["id"]]["y"]):
        box = boxes[screen["id"]]
        row = next((row for row in rows if box["y"] < boxes[row[0]["id"]]["y"] + boxes[row[0]["id"]]["height"] / 2), None)
        if row is None:
            rows.append([screen])
        else:
            row.append(screen)
    return [screen for row in rows for screen in sorted(row, key=lambda item: boxes[item["id"]]["x"])]


def _clicks(node: dict[str, Any], behaviors: dict[str, Any]) -> bool:
    """Something already happens on a click. A « submit » without a screen only checks the fields."""
    action = (behaviors.get("actions") or {}).get(node["id"])
    if action and (action.get("type") != "submit" or action.get("target")):
        return True
    return bool(node.get("nav") or (node.get("change") or {}).get("click")
                or any(reaction.get("trigger") in ("click", "press") for reaction in node.get("reactions") or []))


def _is_back_icon(node: dict[str, Any]) -> bool:
    if node.get("type") == "text" or _texts(node):
        return False
    words = set(normalize(node.get("name") or "").split())
    return bool(words & {"back", "retour", "close", "fermer", "croix"}) or bool(words & {"arrow", "chevron", "fleche", "caret"} and words & {"left", "gauche"})


def ideas(model: dict[str, Any], boxes: dict[str, dict[str, float]] | None = None) -> list[dict[str, Any]]:
    """[{"screen", "node", "label", "target", "reason"}], in the order of the screens."""
    shown = [screen for screen in model["screens"] if screen.get("root")]
    full = [screen for screen in shown if not screen.get("overlay") and not screen.get("state_of")]
    order = in_reading_order(full, boxes or {})
    position = {screen["id"]: index for index, screen in enumerate(order)}
    found: list[dict[str, Any]] = []

    for screen in shown:
        behaviors = screen.get("behaviors") or {}
        others = [item for item in shown if item["id"] != screen["id"] and not item.get("state_of")]
        at = position.get(screen["id"])
        following = order[at + 1] if at is not None and at + 1 < len(order) else None
        lists = behaviors.get("lists") or {}
        words_shown = {normalize(item.get("text") or "") for item in iter_nodes(screen["root"])}
        groups = {group["container"]: group["template"] for group in screen.get("groups") or []}

        def offer(node: dict[str, Any], label: str, target: str, reason: str) -> None:
            found.append({"screen": screen["id"], "node": node["id"], "label": label[:ENOUGH], "target": target, "reason": reason})

        def visit(node: dict[str, Any]) -> None:
            if _clicks(node, behaviors) or node.get("role") in ("input", "checkbox", "slider", "upload"):
                return
            if any(_clicks(child, behaviors) for child in iter_nodes(node)):
                return walk(node)
            text = _texts(node)
            if re.fullmatch(r"\d{1,2}\s+\S.*", text or "") and node.get("role") != "button" and node.get("children"):
                return  # « 4 Confirmation », a step still to come: a link would skip the others
            if _is_back_icon(node):
                if screen.get("overlay") or at:
                    offer(node, "Flèche retour" if not screen.get("overlay") else "Fermer", "back", "icône de retour")
                return
            holder = node.get("role") == "button" or node.get("component")
            if text and len(text) <= ENOUGH:
                if _starts_with(text, BACK_WORDS):
                    # « Aller », « Retour »: the two ways of a journey, not a way back.
                    if holder or (node.get("type") == "text" and "aller" not in words_shown):
                        if screen.get("overlay") or at:
                            offer(node, text, "back", "revient en arrière")
                        return
                # The entry of a menu for the screen one is on.
                if normalize(text) == normalize(screen["name"]):
                    return
                exact = next((item for item in others if normalize(item["name"]) == normalize(text)), None)
                if exact:
                    return offer(node, text, exact["id"], "même nom que l’écran")
                if node.get("role") == "button":
                    named = _named(text, others)
                    if named:
                        return offer(node, text, named["id"], "nom proche de l’écran")
                    if following and _starts_with(text, (*SEND_WORDS, *NEXT_WORDS, *FORWARD)):
                        return offer(node, text, following["id"], "écran suivant dans Figma")
                    return
            if node["id"] in groups:
                listing = lists.get(node["id"])
                if not (listing and listing.get("target")) and card(node, groups[node["id"]], bool(listing)):
                    return
            walk(node)

        def card(container: dict[str, Any], template_id: str, one_for_all: bool) -> bool:
            """The cards of a list open the screen of the detail."""
            subject = _words(f"{container.get('name') or ''} {screen['name']} " + " ".join(
                node.get("text", "") for node in iter_nodes(screen["root"]) if node.get("type") == "text")[:80])
            details = [item for item in others if DETAIL & set(normalize(item["name"]).split()) and not _is_done(item, position, at)]
            close = [item for item in details if any(_same(word, other) for word in _words(item["name"]) if word not in DETAIL for other in subject)]
            pick = close or (details if len(details) == 1 else [])
            if not pick:
                return False
            template = next(child for child in container.get("children") or [] if child["id"] == template_id)
            # A list bound to data repeats its first card; the others are drawn one by one.
            same = [child for child in container.get("children") or [] if child.get("name") == template.get("name") and _texts(child)]
            items = [item for item in ([template] if one_for_all else same or [template]) if not any(_clicks(node, behaviors) for node in iter_nodes(item))]
            for item in items:
                offer(item, "Chaque élément de la liste" if one_for_all else _texts(item), pick[0]["id"], "liste vers son détail")
            return bool(items)

        def walk(node: dict[str, Any]) -> None:
            for child in node.get("children") or []:
                visit(child)

        root = screen["root"]
        listing = lists.get(root["id"])
        # The cards can be laid right on the screen, among its other elements.
        cards: set[str] = set()
        if root["id"] in groups and not (listing and listing.get("target")):
            before = len(found)
            card(root, groups[root["id"]], bool(listing))
            cards = {idea["node"] for idea in found[before:]}
        for child in root.get("children") or []:
            if child["id"] not in cards and child["id"] not in ((listing or {}).get("items") or []):
                visit(child)
    return found


def _is_done(item: dict[str, Any], position: dict[str, int], at: int | None) -> bool:
    """A detail drawn before the list is the one of another list."""
    return at is not None and item["id"] in position and position[item["id"]] < at


def accept(project: dict[str, Any], model: dict[str, Any], chosen: list[dict[str, str]]) -> int:
    """Links the elements the user kept. A button that checks the fields still checks them first."""
    screens = {screen["id"]: screen for screen in model["screens"]}
    count = 0
    for item in chosen:
        screen = screens.get(item["screen"])
        if not screen or not screen.get("root") or (item["target"] != "back" and item["target"] not in screens):
            continue
        if not any(node["id"] == item["node"] for node in iter_nodes(screen["root"])):
            continue
        behaviors = project.setdefault("behaviors", {}).setdefault(item["screen"], {})
        read = ((screen.get("behaviors") or {}).get("actions") or {}).get(item["node"]) or {}
        back = item["target"] == "back"
        kind = "back" if back else "navigate"
        # An element that also deletes or changes the chosen item keeps doing it.
        keeps = read if not back and read.get("type") in ("submit", "delete", "set") else {"entity": None}
        behaviors.setdefault("actions", {})[item["node"]] = {**keeps, "type": keeps.get("type") or kind, "target": None if back else item["target"]}
        count += 1
    return count
