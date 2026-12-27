"""The tree of the prototype: cards (from Mapline, or made by hand), each holding the mockup that is
its screen and the mockups that are its states (empty, error, filtered, modal open…).

The user drops mockups on cards; ProtoLab only proposes: exact names are placed on their own, the
rest is suggested. The tree then gives the screens of the prototype, the links between them
(parent → children, second paths, global screens), and the states of each screen.

Stored in the project as:
    project["tree"] = {"source": "mapline" | "manual", "cards": [card, …]}
    card = {"id", "name", "parent", "global", "kind", "status", "note", "mapline", "screen", "states"}
        kind:   "screen" | "modal" | "error" | "success" | "info" (modals and messages open over their parent)
        screen: id of the Figma frame shown by the card, or None
        states: [{"frame", "name"}], other frames of the same screen
The order of the list is the order of the cards among their siblings.
"""
from __future__ import annotations

import re
import uuid
from typing import Any

from context_reader import normalize
from mapline_reader import EXTRA_LABELS, _flow_links, _walk, extra_id, screen_id

KINDS = ("screen", "modal", "error", "success", "info")
SCENARIO_WORDS = {
    "empty": ("vide", "empty", "aucun", "aucune", "zero", "sans resultat", "no result"),
    "error": ("erreur", "error", "echec", "panne", "indisponible", "offline", "hors ligne"),
    "loading": ("chargement", "loading", "skeleton", "squelette", "attente"),
}
# « Panier – vide », « Panier / erreur », « Panier : filtre ouvert », « Panier (vide) »; not « Mot-de-passe ».
STATE_SEPARATORS = re.compile(r"\s+[-–—/|·•>]\s+|\s*[–—|·•]\s*|\s*:\s+")
NUMBERING = re.compile(r"^\s*\d+(?:[.,]\d+)*\s*[-–—._)]?\s*")


class TreeError(ValueError):
    """An operation on the tree that cannot be done (unknown card, loop…)."""


# --- Building ------------------------------------------------------------------------------------


def new_card(name: str, parent: str | None = None, *, kind: str = "screen", is_global: bool = False) -> dict[str, Any]:
    return {"id": "k_" + uuid.uuid4().hex[:10], "name": name.strip()[:120] or "Sans nom", "parent": parent, "global": is_global,
            "kind": kind if kind in KINDS else "screen", "status": None, "note": "", "mapline": False, "screen": None, "states": []}


def from_mapline(sitemap: dict[str, Any], previous: dict[str, Any] | None = None) -> dict[str, Any]:
    """Cards of a Mapline sitemap. Imported again, the cards keep their mockups; cards made by hand
    stay; cards gone from Mapline stay too (marked), so nothing placed is lost."""
    kept = {card["id"]: card for card in (previous or {}).get("cards") or []}
    cards: list[dict[str, Any]] = []

    def add(raw: dict[str, Any], parent: str | None, is_global: bool) -> None:
        cid = screen_id(raw["id"])
        old = kept.pop(cid, None) or {}
        cards.append({
            "id": cid, "name": raw["name"], "parent": parent, "global": is_global, "kind": "modal" if raw.get("kind") == "modal" else "screen",
            "status": raw.get("status"), "note": raw.get("note", ""), "mapline": True,
            "screen": old.get("screen"), "alt": old.get("alt"), "states": old.get("states") or [],
        })
        for extra in raw.get("extras") or []:
            eid = extra_id(extra["id"])
            old_extra = kept.pop(eid, None) or {}
            cards.append({
                "id": eid, "name": extra["name"], "parent": cid, "global": False, "kind": extra["kind"] if extra["kind"] in KINDS else "info",
                "status": None, "note": "", "mapline": True, "screen": old_extra.get("screen"), "alt": old_extra.get("alt"),
                "states": old_extra.get("states") or [],
            })

    for screen, parent, _ in _walk(sitemap["roots"]):
        add(screen, screen_id(parent) if parent else None, False)
    for screen in sitemap["globals"]:
        add(screen, None, True)
    ids = {card["id"] for card in cards} | set(kept)
    for card in kept.values():  # made by hand, or no longer in Mapline
        card = {**card, "parent": card["parent"] if card["parent"] in ids else None}
        if card.get("mapline"):
            card["mapline"] = False
            card["removed_from_mapline"] = True
        cards.append(card)
    return {"source": "mapline", "cards": cards}


def from_frames(frames: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Without Mapline: one card per screen of the mockup, its variants of the same name grouped as
    states (« Panier », « Panier – vide », « Panier – erreur » → one card, two states)."""
    cards: list[dict[str, Any]] = []
    by_key: dict[str, dict[str, Any]] = {}
    ordered = sorted(frames.items(), key=lambda item: len(item[1]["name"]))
    for frame_id, frame in ordered:
        base, state = split_state(frame["name"])
        key = _key(base)
        card = by_key.get(key)
        if card is None:
            card = new_card(base)
            card["screen"] = frame_id
            by_key[key] = card
            cards.append(card)
        else:
            card["states"].append({"frame": frame_id, "name": state or frame["name"]})
    order = {frame_id: index for index, frame_id in enumerate(frames)}
    cards.sort(key=lambda card: order.get(card["screen"], 0))
    return {"source": "manual", "cards": cards}


def empty_tree() -> dict[str, Any]:
    return {"source": "manual", "cards": []}


# --- Names -----------------------------------------------------------------------------------------


NOISE = re.compile(r"^(\d+(\s+\d+)*\s+|ecran\s+|screen\s+|page\s+)|\s+(v\d+|copy|copie|final)$")


def _key(text: str) -> str:
    key = normalize(text)
    previous = None
    while previous != key:
        previous, key = key, NOISE.sub("", key).strip()
    return key


def split_state(name: str) -> tuple[str, str]:
    """« Liste – vide » → (« Liste », « vide »); a name without separator has no state."""
    name = NUMBERING.sub("", name.strip()) or name.strip()
    bracket = re.match(r"^(.+?)\s*\((.+)\)\s*$", name)
    if bracket:
        return bracket.group(1).strip(), bracket.group(2).strip()
    parts = [part for part in STATE_SEPARATORS.split(name) if part and part.strip()]
    if len(parts) < 2:
        return name, ""
    return parts[0].strip(), " ".join(parts[1:]).strip()


def scenario_of(name: str) -> str | None:
    """The test scenario a state shows by its name: empty list, error, loading."""
    key = normalize(name)
    for scenario, words in SCENARIO_WORDS.items():
        if any(re.search(rf"\b{re.escape(word)}\b", key) for word in words):
            return scenario
    return None


# --- Placing mockups ---------------------------------------------------------------------------------


def placed_frames(tree: dict[str, Any]) -> dict[str, tuple[str, str]]:
    """Each placed frame: (card id, "screen" | "state")."""
    placed: dict[str, tuple[str, str]] = {}
    for card in tree.get("cards") or []:
        if card.get("screen"):
            placed[card["screen"]] = (card["id"], "screen")
        for state in card.get("states") or []:
            placed[state["frame"]] = (card["id"], "state")
        if card.get("alt"):
            placed[card["alt"]] = (card["id"], "alt")
    return placed


def suggestions(tree: dict[str, Any], frames: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """For each frame not placed: the card it most likely belongs to, as its screen or as a state."""
    placed = placed_frames(tree)
    cards = tree.get("cards") or []
    by_screen_key = {_key(frames[card["screen"]]["name"]): card for card in cards if card.get("screen") in frames}
    proposals: dict[str, dict[str, Any]] = {}
    taken: set[str] = set()
    for frame_id, frame in frames.items():
        if frame_id in placed:
            continue
        base, state = split_state(frame["name"])
        key, base_key = _key(frame["name"]), _key(base)
        # A variant of a mockup already placed: one of its states.
        card = by_screen_key.get(base_key) if state else None
        if card:
            proposals[frame_id] = {"card": card["id"], "role": "state", "state": state}
            continue
        best, score = None, 0
        for candidate in cards:
            candidate_key = _key(candidate["name"])
            value = 3 if candidate_key in (key, base_key) else 2 if len(candidate_key) >= 4 and (candidate_key in key or key in candidate_key) else 0
            if value > score:
                best, score = candidate, value
        if best:
            empty = not best.get("screen") and best["id"] not in taken
            if empty:
                taken.add(best["id"])
            proposals[frame_id] = {"card": best["id"], "role": "screen" if empty else "state",
                                   "state": "" if empty else (state or frame["name"]), "exact": score == 3 and empty and not state}
    return proposals


def auto_place(tree: dict[str, Any], frames: dict[str, dict[str, Any]]) -> int:
    """Places the mockups whose name is exactly the name of an empty card (« Connexion »)."""
    count = 0
    for frame_id, proposal in suggestions(tree, frames).items():
        if proposal.get("exact"):
            card = find(tree, proposal["card"])
            if not card.get("screen"):
                card["screen"] = frame_id
                count += 1
    return count


def place(tree: dict[str, Any], frame_id: str, card_id: str, role: str | None = None, state: str = "") -> None:
    """Drops a mockup on a card: its screen when the card has none (or when asked), else a state.
    A mockup is on one card only: dropped elsewhere, it moves."""
    card = find(tree, card_id)
    unplace(tree, frame_id)
    role = role or ("state" if card.get("screen") else "screen")
    if role == "alt":
        # The same screen in another format (desktop beside mobile): one set of links and behaviours.
        if card.get("alt"):
            unplace(tree, card["alt"])
        card["alt"] = frame_id
        return
    if role == "screen":
        if card.get("screen"):
            # The previous screen becomes a state: nothing placed is lost.
            card["states"].insert(0, {"frame": card["screen"], "name": "précédent"})
        card["screen"] = frame_id
    else:
        card["states"].append({"frame": frame_id, "name": (state or "état").strip()[:60]})


def unplace(tree: dict[str, Any], frame_id: str) -> None:
    for card in tree.get("cards") or []:
        if card.get("alt") == frame_id:
            card["alt"] = None
        if card.get("screen") == frame_id:
            card["screen"] = None
            if card["states"]:
                promoted = card["states"].pop(0)
                card["screen"] = promoted["frame"]
        card["states"] = [state for state in card.get("states") or [] if state["frame"] != frame_id]


def rename_state(tree: dict[str, Any], frame_id: str, name: str) -> None:
    for card in tree.get("cards") or []:
        for state in card.get("states") or []:
            if state["frame"] == frame_id:
                state["name"] = name.strip()[:60] or state["name"]
                return
    raise TreeError("Cet état n’existe pas.")


# --- Cards -----------------------------------------------------------------------------------------


def find(tree: dict[str, Any], card_id: str) -> dict[str, Any]:
    for card in tree.get("cards") or []:
        if card["id"] == card_id:
            return card
    raise TreeError("Carte introuvable.")


def add_card(tree: dict[str, Any], name: str, parent: str | None, kind: str = "screen", is_global: bool = False) -> dict[str, Any]:
    if parent:
        find(tree, parent)
    card = new_card(name, parent, kind=kind, is_global=is_global and not parent)
    tree.setdefault("cards", []).append(card)
    return card


def update_card(tree: dict[str, Any], card_id: str, *, name: str | None = None, parent: str | None | bool = False,
                is_global: bool | None = None, kind: str | None = None, before: str | None = None) -> dict[str, Any]:
    card = find(tree, card_id)
    if name is not None:
        card["name"] = name.strip()[:120] or card["name"]
    if parent is not False:
        if parent is not None:
            ancestor: str | None = parent
            while ancestor:
                if ancestor == card_id:
                    raise TreeError("Une carte ne peut pas devenir l’enfant d’une de ses propres cartes.")
                ancestor = find(tree, ancestor).get("parent")
        card["parent"] = parent
        if parent:
            card["global"] = False
    if is_global is not None:
        card["global"] = bool(is_global)
        if is_global:
            card["parent"] = None
    if kind is not None and kind in KINDS:
        card["kind"] = kind
    if before is not None:
        cards = tree["cards"]
        cards.remove(card)
        index = next((i for i, other in enumerate(cards) if other["id"] == before), len(cards))
        cards.insert(index, card)
    return card


def delete_card(tree: dict[str, Any], card_id: str) -> None:
    """Removes a card: its children go up to its parent, its mockups back to the tray."""
    card = find(tree, card_id)
    for other in tree["cards"]:
        if other.get("parent") == card_id:
            other["parent"] = card.get("parent")
    tree["cards"] = [other for other in tree["cards"] if other["id"] != card_id]


# --- Structure of the prototype -------------------------------------------------------------------------


def state_screen_id(card_id: str, frame_id: str) -> str:
    return f"{card_id}__{re.sub(r'[^A-Za-z0-9]', '_', frame_id)}"


def structure(tree: dict[str, Any], frames: dict[str, dict[str, Any]], sitemap: dict[str, Any] | None = None,
              flows: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """The structure of the prototype, in the shape the assembler reads (see mapline_reader
    .sitemap_structure), with the states of each card."""
    cards = [card for card in tree.get("cards") or []]
    by_id = {card["id"]: card for card in cards}
    children: dict[str | None, list[dict[str, Any]]] = {}
    for card in cards:
        parent = card.get("parent") if card.get("parent") in by_id else None
        children.setdefault(parent, []).append(card)

    def depth(card: dict[str, Any]) -> int:
        level, parent = 0, card.get("parent")
        while parent in by_id and level < 30:
            level, parent = level + 1, by_id[parent].get("parent")
        return level

    roots = [card for card in children.get(None, []) if not card.get("global")]
    modules: list[dict[str, Any]] = []
    module_of: dict[str, str] = {}

    def assign(card: dict[str, Any], module: str) -> None:
        module_of[card["id"]] = module
        for child in children.get(card["id"], []):
            assign(child, module)

    for root in roots:
        module = {"id": f"tree_{root['id']}", "title": root["name"], "screens": []}
        modules.append(module)
        assign(root, module["id"])
    globals_ = [card for card in children.get(None, []) if card.get("global")]
    if globals_:
        modules.append({"id": "tree_globaux", "title": "Écrans globaux", "screens": []})
        for card in globals_:
            assign(card, "tree_globaux")
    for card in cards:  # loops or orphans: their own module
        if card["id"] not in module_of:
            module_of[card["id"]] = modules[0]["id"] if modules else "tree_autres"

    screens: list[dict[str, Any]] = []
    names = {card["id"]: card["name"] for card in cards}
    extras_of: dict[str, list[dict[str, Any]]] = {}
    for card in cards:
        if card.get("kind", "screen") != "screen" and card.get("parent") in by_id:
            extras_of.setdefault(card["parent"], []).append({"id": card["id"], "kind": card["kind"], "name": card["name"]})

    for card in cards:
        kind = card.get("kind", "screen")
        screens.append({
            "id": card["id"], "name": card["name"], "module": module_of[card["id"]], "links": [],
            "frame": card.get("screen") if card.get("screen") in frames else None,
            "alt": card.get("alt") if card.get("alt") in frames else None,
            "states": [state for state in card.get("states") or [] if state["frame"] in frames],
            "optional": kind != "screen",
            "mapline": {
                "parent": card.get("parent") if card.get("parent") in by_id else None, "depth": depth(card), "global": bool(card.get("global")),
                "status": card.get("status") or ("new" if not card.get("screen") else "existing"), "modal": kind != "screen",
                "note": card.get("note") or "", "extras": extras_of.get(card["id"], []),
                **({"extra_kind": kind} if kind != "screen" else {}),
            },
        })
    for module in modules:
        module["screens"] = [screen["id"] for screen in screens if screen["module"] == module["id"]]

    by_screen = {screen["id"]: screen for screen in screens}

    def link(source: str, target: str, label: str, origin: str, conditions: list | None = None) -> None:
        if source == target or source not in by_screen or target not in by_screen:
            return
        links = by_screen[source]["links"]
        entry = {"target": target, "label": label, "conditions": conditions or [], "via": [], "source": origin, "target_name": names.get(target, target)}
        if not any(l["target"] == target and l["label"] == label and l["conditions"] == entry["conditions"] for l in links):
            links.append(entry)

    for card in cards:
        if card.get("parent") in by_id:
            link(card["parent"], card["id"], card["name"], "sitemap")
    if sitemap:
        for raw, _, _ in _walk(sitemap["roots"] + sitemap["globals"]):
            for other in raw.get("also") or []:
                link(screen_id(other), screen_id(raw["id"]), raw["name"], "sitemap")
        flow_links, _ = _flow_links(sitemap, flows or [])
        for source, items in flow_links.items():
            for item in items:
                link(source, item["target"], item["label"], "flow", item["conditions"])
    for card in cards:
        if not card.get("global") and card.get("kind", "screen") == "screen":
            for other in globals_:
                link(card["id"], other["id"], other["name"], "global")

    first = roots[0]["id"] if roots else (cards[0]["id"] if cards else None)
    return {"screens": screens, "modules": modules, "start": first, "decisions": [], "actions": [], "source": "tree"}


def summary(tree: dict[str, Any], frames: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """What the Tree view shows: the cards with their mockups, the tray of mockups to place."""
    placed = placed_frames(tree)
    proposals = suggestions(tree, frames)
    names = {card["id"]: card["name"] for card in tree.get("cards") or []}
    return {
        "source": tree.get("source", "manual"),
        "cards": [
            {"parent": None, "global": False, "kind": "screen", "status": None, "note": "", "mapline": False, "screen": None, "alt": None,
             **card, "name": card.get("name") or "Sans nom", "screen_name": frames.get(card.get("screen") or "", {}).get("name"),
             "alt_name": frames.get(card.get("alt") or "", {}).get("name"),
             "states": [{**state, "frame_name": frames.get(state["frame"], {}).get("name", "?"), "scenario": scenario_of(state["name"])}
                        for state in card.get("states") or []],
             "kind_label": "écran" if card.get("kind", "screen") == "screen" else EXTRA_LABELS.get(card["kind"], card["kind"])}
            for card in tree.get("cards") or []
        ],
        "tray": [
            {"frame": frame_id, "name": frame["name"], "width": frame.get("width"), "height": frame.get("height"),
             "suggestion": ({**proposals[frame_id], "card_name": names.get(proposals[frame_id]["card"])} if frame_id in proposals else None)}
            for frame_id, frame in frames.items() if frame_id not in placed
        ],
        "placed": len(placed),
        "frames": len(frames),
        "cards_with_screen": sum(1 for card in tree.get("cards") or [] if card.get("screen") in frames),
    }
