"""What ProtoLab does by itself, said for the designer, and turned off when they do not want it.

Each behaviour read in the mockups (figma_data.py, memory.py, living_data.py, drawn_fields.py, the plan)
is told in the model of the editor with the reason it is there:

    screen["automatic"] = [{"id": "submit:4:8", "node", "family", "label", "why", "on", "held": why it cannot be turned on here}]
    model["automatic"] = [{"id": family, "group", "label", "on", "count"}]

A « no » is kept in the project, element by element or for a whole family. It is a choice, not a removal:
the behaviour is still recognised, so that it can be turned on again, and importing the mockup again keeps it.

    project["behaviors"][screen]["off"] = {node id: {kind: True}}
    project["automatic_off"] = [family]

The fields, the links made by the plan and the gestures already had their own switch: it is still the one used.
What is set by hand is not automatic, and never turned off here.
"""
from __future__ import annotations

from typing import Any, Callable

import editable
from context_reader import normalize
from data_import import _number
from figma_reader import HOME_INDICATOR, MENU_BAR, ROLE_PATTERNS, iter_nodes
from living_data import LAST, NEXT
from memory import GREETING, STATE_WORDS

GROUPS = ("Saisie", "Listes et données", "Navigation", "Téléphone")
FAMILIES: list[tuple[str, int, str]] = [
    ("fields", 0, "Champs à remplir"),
    ("typed", 0, "Saisie reprise plus loin"),
    ("checks", 0, "Champs vérifiés avant l’envoi"),
    ("lists", 1, "Listes et tableaux"),
    ("queries", 1, "Recherche, filtres et tri"),
    ("details", 1, "Fiche qui suit l’élément cliqué"),
    ("counts", 1, "Nombres et « Prochain… »"),
    ("basket", 1, "Panier et favoris"),
    ("children", 2, "Bouton au nom d’un écran du plan"),
    ("back", 2, "Retour, Annuler, Fermer"),
    ("next", 2, "Valider, Envoyer, Enregistrer"),
    ("states", 2, "Écrans vides, d’erreur ou de chargement"),
    ("dock", 3, "Menu du bas toujours visible"),
    ("gestures", 3, "Tirer pour actualiser, glisser pour revenir"),
]
LABELS = {family: label for family, _, label in FAMILIES}
WIRING = ("children", "back", "next")
EVERYWHERE = "Désactivé pour tout le prototype, dans « Automatismes »."
# The behaviour of the screen each one comes from, as the panels name it.
SOURCES = {"submit": "actions", "collect": "actions", "step": "actions", "delete": "actions", "typed": "bindings", "detail": "bindings", "data": "bindings",
           "count": "bindings", "total": "bindings", "digest": "bindings", "list": "lists", "rule": "fields"}


class Unknown(ValueError):
    pass


def off_families(project: dict[str, Any]) -> set[str]:
    wiring = {key for key in WIRING if (project.get("autowire") or {}).get(key) is False}
    gestures = {"gestures"} if (project.get("prototype") or {}).get("gestures") is False else set()
    return {family for family in project.get("automatic_off") or [] if family in LABELS} | wiring | gestures


def set_family(project: dict[str, Any], family: str, on: bool) -> None:
    if family not in LABELS:
        raise Unknown("Automatisme inconnu.")
    if family in WIRING:
        project["autowire"] = {**(project.get("autowire") or {}), family: on}
    elif family == "gestures":
        project["prototype"] = {**(project.get("prototype") or {}), "gestures": on}
    else:
        project["automatic_off"] = sorted({*(project.get("automatic_off") or [])} - {family} | (set() if on else {family}))


def set_one(behaviors: dict[str, Any], item_id: str, on: bool) -> tuple[str, dict[str, bool] | None, dict[str, bool] | None]:
    """Keeps the choice for one element, in the behaviours of its screen: its node, before, after."""
    kind, _, node = item_id.partition(":")
    marks = behaviors.setdefault("off", {})
    before = marks.get(node)
    after = {key: True for key in {**(before or {}), kind: True} if key != kind or not on} or None
    if after:
        marks[node] = after
    else:
        marks.pop(node, None)
    if not marks:
        behaviors.pop("off")
    return node, before, after


def refuse(behaviors: dict[str, Any], items: list[dict[str, Any]], kind: str, node: str) -> list[dict[str, Any]]:
    """« Le texte de la maquette », « Aucune action »: turns off what ProtoLab does there by itself. The changes made, for the history."""
    changes = []
    for item in items:
        behaviour = item["id"].partition(":")[0]
        if item["on"] and SOURCES.get(behaviour) == kind and (item["node"] == node or node in (item.get("nodes") or [])):
            place, before, after = set_one(behaviors, item["id"], False)
            changes.append({"kind": "off", "key": place, "before": before, "after": after, "label": f"{item['label']} : désactivé"})
    return changes


def without(model: dict[str, Any]) -> dict[str, Any]:
    """The model for a test or an export: what reacts by itself still does, without its explanations."""
    return {**{key: value for key, value in model.items() if key != "automatic"},
            "screens": [{key: value for key, value in screen.items() if key != "automatic"} for screen in model.get("screens") or []]}


# --- Words ------------------------------------------------------------------------------------------


def _plain(value: Any) -> str:
    return " ".join(str(value or "").split())


def _short(value: Any, size: int = 40) -> str:
    text = _plain(value)
    return text if len(text) <= size else f"{text[:size - 1].rstrip()}…"


def _texts(node: dict[str, Any] | None) -> list[str]:
    return [text for item in iter_nodes(node or {}) if item.get("type") == "text" and (text := _plain(item.get("text")))]


def _said(node: dict[str, Any] | None) -> str:
    return _short(" ".join(_texts(node))) or _short((node or {}).get("name"))


def _quoted(values: list[str]) -> str:
    kept = [f"« {_short(value, 24)} »" for value in values]
    return ", ".join(kept[:3]) + ("…" if len(kept) > 3 else "")


def _drop(root: dict[str, Any] | None, keys: dict[str, tuple[str, ...]]) -> dict[str, Any] | None:
    """The tree without some properties of some layers; the layers it shares with other trees are left alone."""
    if not root or not keys:
        return root
    out = {key: value for key, value in root.items() if key not in keys.get(root["id"], ())}
    if root.get("children"):
        out["children"] = [_drop(child, keys) for child in root["children"]]
    return out


# --- The passes of the builder ------------------------------------------------------------------------


class Automatic:
    """Follows the building of a model: collects what is automatic, takes away what is turned off."""

    def __init__(self, project: dict[str, Any]) -> None:
        self.project = project
        self.own: dict[str, dict[str, Any]] = project.get("behaviors") or {}
        self.families = off_families(project)
        self.items: dict[str, list[dict[str, Any]]] = {}

    def _say(self, screen_id: str, kind: str, node: str, family: str, label: str, why: str, held: str | None = None, nodes: list[str] | None = None) -> bool:
        """Tells one behaviour; False when it must not act."""
        refused = bool(((self.own.get(screen_id) or {}).get("off") or {}).get(node, {}).get(kind))
        held = EVERYWHERE if family in self.families else held
        on = not refused and not held
        self.items.setdefault(screen_id, []).append({"id": f"{kind}:{node}", "node": node, "family": family, "label": label, "why": why, "on": on,
                                                     **({"held": held} if held else {}), **({"nodes": nodes} if nodes else {})})
        return on

    def fields(self, screen_id: str, root: dict[str, Any], free: bool) -> dict[str, Any]:
        """The fields recognised in a mockup, by the name of their layer or by their look."""
        if free:
            return root
        layout = (self.project.get("layout") or {}).get(screen_id) or {}
        marks = layout.get("editable") or {}
        placed = {node["id"] for node in iter_nodes(root) for block in [node] if block.get("added")}
        inside = {item["id"] for node in iter_nodes(root) if node["id"] in placed for item in iter_nodes(node)}
        parents = {child["id"]: node for node in iter_nodes(root) for child in node.get("children") or []}
        gone = {}
        for node in iter_nodes(root):
            refused = marks.get(node["id"]) is False
            if node["id"] in inside or marks.get(node["id"]) or not (node.get("role") == "input" or refused):
                continue
            held = "fields" in self.families
            self.items.setdefault(screen_id, []).append({
                "id": f"field:{node['id']}", "node": node["id"], "family": "fields", "label": "Champ à remplir", "why": _why_field(node, parents.get(node["id"])),
                "on": not refused and not held, **({"held": EVERYWHERE} if held else {})})
            if held:
                gone[node["id"]] = False
        return editable.apply(root, gone)

    def links(self, screen_id: str, root: dict[str, Any], every: dict[str, Any], names: dict[str, str]) -> dict[str, Any]:
        """The links made from the plan. `every`: the same screen, with all the rules at work."""
        actions = (self.own.get(screen_id) or {}).get("actions") or {}
        made = {node["id"]: node["nav"] for node in iter_nodes(root) if (node.get("nav") or {}).get("from_flow")}
        gone = {}
        for node in iter_nodes(every):
            nav = made.get(node["id"]) or node.get("nav") or {}
            if not nav.get("from_flow") or node["id"] in actions:
                continue
            family = nav.get("rule") or "children"
            text, target = _said(node), names.get(nav.get("screen") or "")
            where = "Ferme la fenêtre, ou revient en arrière" if nav.get("kind") == "back" else f"Mène à « {target} »"
            why = f"« {text} » est le nom d’un lien du plan." if family == "children" else f"« {text} » : le plan dit " + ("d’où l’on vient." if family == "back" else "quel écran suit.")
            if not self._say(screen_id, "nav", node["id"], family, where, why):
                gone[node["id"]] = ("nav",)
        return _drop(root, gone)  # type: ignore[return-value]

    def dock(self, screen_id: str, root: dict[str, Any]) -> dict[str, Any]:
        """The menu at the bottom, which stays in view on a phone."""
        gone, indicators, kept = {}, {}, False
        for node in iter_nodes(root):
            if not node.get("dock"):
                continue
            name = normalize(str(node.get("name") or ""))
            if HOME_INDICATOR.search(name):
                indicators[node["id"]] = ("dock",)
                continue
            why = f"Le calque s’appelle « {_short(node.get('name'))} »." if MENU_BAR.search(name) else f"Une rangée en bas de l’écran : {_quoted(_texts(node))}."
            if self._say(screen_id, "dock", node["id"], "dock", "Menu toujours visible sur téléphone", why):
                kept = True
            else:
                gone[node["id"]] = ("dock",)
        return _drop(root, {**gone, **({} if kept or not gone else indicators)})  # type: ignore[return-value]

    def alike(self, screen_id: str, root: dict[str, Any], mapping: dict[str, str]) -> dict[str, Any]:
        """The other format of a screen: what is turned off on one is on both."""
        gone: dict[str, tuple[str, ...]] = {}
        for item in self.items.get(screen_id, []):
            key = {"nav": "nav", "dock": "dock"}.get(item["id"].partition(":")[0])
            if key and not item["on"] and item["node"] in mapping:
                gone[mapping[item["node"]]] = (key,)
        if "fields" in self.families:
            marks = ((self.project.get("layout") or {}).get(screen_id) or {}).get("editable") or {}
            wanted = {mapping.get(node) for node, on in marks.items() if on}
            root = editable.apply(root, {node["id"]: False for node in iter_nodes(root) if node.get("role") == "input" and node["id"] not in wanted})
        return _drop(root, gone)  # type: ignore[return-value]

    def states(self, screens: list[dict[str, Any]], known: set[str]) -> None:
        """« Panier vide », a state of « Panier » by its name (`known`: those the plan already said)."""
        by_id = {screen["id"]: screen for screen in screens}
        for screen in screens:
            owner = by_id.get(screen.get("state_of") or "")
            if not owner or screen["id"] in known or not screen.get("root"):
                continue
            kind = next((state["scenario"] for state in owner.get("states") or [] if state["id"] == screen["id"]), None)
            what = {"empty": "Écran vide", "error": "Écran d’erreur", "loading": "Écran de chargement"}.get(kind or "", "Autre état")
            word = STATE_WORDS[kind].search(normalize(screen["name"])) if kind in STATE_WORDS else None
            why = f"Son nom : « {_short(screen['name'])} »" + (f", avec le mot « {word[0]} »." if word else ".")
            if not self._say(screen["id"], "state", screen["root"]["id"], "states", f"{what} de « {owner['name']} »", why):
                screen.pop("state_of")
                owner["states"] = [state for state in owner["states"] if state["id"] != screen["id"]]

    # --- Lists, data, buttons ---

    def read(self, screens: list[dict[str, Any]], entities: list[dict[str, Any]], seed: dict[str, list[dict[str, Any]]], starts_empty: list[str]) -> list[str]:
        """What the behaviours of the screens hold that nobody set by hand. Returns the lists that still start empty."""
        names = {entity["name"]: entity.get("label") or entity["name"] for entity in entities}
        shown = [screen for screen in screens if screen.get("root")]
        nodes = {screen["id"]: {node["id"]: node for node in iter_nodes(screen["root"])} for screen in shown}
        stopped = self._lists(shown, nodes, names, starts_empty)
        baskets = set(starts_empty)
        # What the fields are called, and what is written in them.
        typed: dict[str, tuple[str, str]] = {}
        for screen in shown:
            for node_id, rule in ((screen.get("behaviors") or {}).get("fields") or {}).items():
                if isinstance(rule, dict) and rule.get("field"):
                    info = (nodes[screen["id"]].get(node_id) or {}).get("input") or {}
                    typed.setdefault(rule["field"], (_plain(info.get("label")).replace("*", "").strip() or str(rule["field"]).replace("_", " ").capitalize(), _plain(info.get("placeholder"))))

        def follows(entity: str | None, container: str | None = None) -> str | None:
            """The list an element depends on, when that one is turned off."""
            gone = stopped.get(container or "") or (stopped.get(f"entity {entity}") if entity else None)
            return f"Suit « {gone} », désactivé." if gone else None

        for screen in shown:
            own, here, behaviors = self.own.get(screen["id"]) or {}, nodes[screen["id"]], screen.get("behaviors") or {}
            self._queries(screen, own, here, names, follows)
            self._digests(screen, here, names, follows)
            self._bindings(screen, own, here, names, typed, baskets, follows)
            self._actions(screen, own, here, names, seed, follows)
            self._rules(screen, own, here, stopped)
            screen["behaviors"] = {kind: value for kind, value in behaviors.items() if value}
        adding = {action.get("into") for screen in shown for action in ((screen.get("behaviors") or {}).get("actions") or {}).values() if action.get("type") == "collect"}
        for screen in shown:
            if screen.get("clears") and screen["clears"] not in adding:
                screen.pop("clears")
        return [name for name in starts_empty if name in adding]

    def _lists(self, screens: list[dict[str, Any]], nodes: dict[str, dict[str, Any]], names: dict[str, str], baskets: list[str]) -> dict[str, str]:
        """The lists and tables. Returns those turned off, by container, and by entity when none is left of it."""
        stopped: dict[str, str] = {}
        left: dict[str, bool] = {}
        for screen in screens:
            own, here, behaviors = self.own.get(screen["id"]) or {}, nodes[screen["id"]], screen.get("behaviors") or {}
            for kind in ("lists", "tables"):
                for container, item in list((behaviors.get(kind) or {}).items()):
                    entity = item.get("entity") or ""
                    if container in (own.get(kind) or {}):
                        left[entity] = True
                        continue
                    label = names.get(entity, entity)
                    if kind == "tables":
                        rows = [row for row in item["rows"] if row.get("record")]
                        why = f"{len(rows)} lignes dessinées avec les mêmes colonnes." if len(rows) > 1 else "Une ligne dessinée avec les colonnes d’un tableau."
                    elif item.get("auto"):
                        why = f"{len(item.get('items') or [])} éléments dessinés pareil, avec des textes différents."
                    else:
                        why = f"Le calque s’appelle « {_short(here.get(container, {}).get('name'))} »."
                    if self._say(screen["id"], "list", container, "lists", f"Liste de données « {label} »", why):
                        left[entity] = True
                        if item.get("sortable") and not self._say(screen["id"], "sort", container, "lists", "Se range en glissant les éléments", _why_sortable(here.get(item.get("template") or ""))):
                            item.pop("sortable")
                    else:
                        behaviors[kind].pop(container)
                        stopped[container] = label
                        left.setdefault(entity, False)
        return stopped | {f"entity {entity}": names.get(entity, entity) for entity, on in left.items() if not on}

    def _queries(self, screen: dict[str, Any], own: dict[str, Any], here: dict[str, Any], names: dict[str, str], follows: Callable[..., str | None]) -> None:
        behaviors = screen.get("behaviors") or {}
        parents = {child["id"]: node["id"] for node in here.values() for child in node.get("children") or []}
        for container, query in list((behaviors.get("queries") or {}).items()):
            by_hand = (own.get("queries") or {}).get(container) or {}
            source = (own.get("lists") or {}).get(container) or (behaviors.get("lists") or {}).get(container) or (behaviors.get("tables") or {}).get(container) or {}
            held = follows(None, container)
            title = f"« {names.get(source.get('entity'), source.get('entity'))} »" if source.get("entity") else "la liste"
            query = dict(query)
            found: list[tuple[str, str, str, str, list[str] | None]] = []
            if query.get("search") and "search" not in by_hand:
                field = here.get(query["search"]) or {}
                info = field.get("input") or {}
                found.append(("search", query["search"], f"Cherche dans {title}", f"Le champ dit « {_short(info.get('label') or info.get('placeholder') or field.get('name'))} ».", None))
            if query.get("chips") and "chips" not in by_hand:
                options = query["chips"]["options"]
                values = [option["value"] for option in options if option.get("value")]
                row = parents.get(options[0]["node"], options[0]["node"])
                found.append(("chips", row, f"Filtre {title}", f"{_quoted(values)} : ce sont des valeurs écrites dans la liste." if len(values) > 1 else f"{_quoted(values)} est écrit dans la liste.", [option["node"] for option in options]))
            if query.get("sorter") and "sorter" not in by_hand:
                found.append(("sorter", query["sorter"], f"Trie {title}", f"« {_said(here.get(query['sorter']))} » est écrit à côté de la liste.", None))
            if query.get("headers") and "headers" not in by_hand:
                heads = list(query["headers"])
                found.append(("headers", _around(heads, parents), f"Trie {title} par colonne", f"{_quoted([_said(here.get(head)) for head in heads])} : ce sont les titres des colonnes.", heads))
            for kind, node, label, why, others in found:
                if not self._say(screen["id"], kind, node, "queries", label, why, held, others):
                    query.pop(kind)
            if query:
                behaviors["queries"][container] = query
            else:
                behaviors["queries"].pop(container)

    def _digests(self, screen: dict[str, Any], here: dict[str, Any], names: dict[str, str], follows: Callable[..., str | None]) -> None:
        behaviors = screen.get("behaviors") or {}
        bindings = behaviors.get("bindings") or {}
        parents = {child["id"]: node for node in here.values() for child in node.get("children") or []}
        for card, digest in list((behaviors.get("digests") or {}).items()):
            texts = [node for node, binding in bindings.items() if binding.get("digest") == card]
            pattern, around, title = NEXT if digest["which"] == "next" else LAST, here.get(card), None
            while around and not title:
                title = next((text for text in _texts(around) if len(text) <= 48 and pattern.search(normalize(text))), None)
                around = parents.get(around["id"])
            entity = names.get(digest["entity"], digest["entity"])
            why = f"« {_short(title)} » est écrit ici, et le reste vient d’une ligne de « {entity} »." if title else f"Ses textes viennent d’une ligne de « {entity} »."
            label = f"Montre {'le prochain élément' if digest['which'] == 'next' else 'le dernier élément'} de « {entity} »"
            if not self._say(screen["id"], "digest", card, "counts", label, why, follows(digest["entity"]), texts):
                behaviors["digests"].pop(card)
                for node in texts:
                    bindings.pop(node)

    def _bindings(self, screen: dict[str, Any], own: dict[str, Any], here: dict[str, Any], names: dict[str, str], typed: dict[str, tuple[str, str]],
                  baskets: set[str], follows: Callable[..., str | None]) -> None:
        behaviors = screen.get("behaviors") or {}
        bindings = behaviors.get("bindings") or {}
        for node_id, binding in list(bindings.items()):
            if node_id in (own.get("bindings") or {}) or binding.get("digest"):
                continue
            text, entity = _short(_plain((here.get(node_id) or {}).get("text"))), binding.get("entity") or ""
            name, part = names.get(entity, entity), _short(binding.get("part") or "") or None
            field = str(binding.get("field") or "").replace("_", " ")
            family, held = "typed", None
            if binding.get("aggregate"):
                family = "basket" if entity in baskets else "counts"
                held = follows(entity, binding.get("shown"))
                if binding["aggregate"] == "count":
                    kind, label = "count", f"Compte « {name} »"
                    why = f"« {text} » : le nombre d’éléments dessinés dans « {name} »." if family == "counts" else f"« {text} » suit ce qui est ajouté à « {name} »."
                else:
                    kind, label, why = "total", f"Total de « {name} »", f"« {part or text} » est le total des prix de « {name} »."
            elif entity == "saisie":
                called, example = typed.get(binding.get("field") or "", (field, ""))
                kind, label = "typed", f"Reprend ce qui est saisi dans « {called} »"
                why = (f"Le calque s’appelle « {_short((here.get(node_id) or {}).get('name'))} »." if "{{" in str((here.get(node_id) or {}).get("name"))
                       else f"« {text} » : un message d’accueil avec un prénom." if part and GREETING.match(_plain((here.get(node_id) or {}).get("text")))
                       else f"« {part or text} » est l’exemple écrit dans ce champ." if part or _plain((here.get(node_id) or {}).get("text")) == example
                       else f"« {text} » est à côté de « {called} », comme ce champ.")
            elif binding.get("chosen"):
                family, kind, label, held = "details", "detail", f"Suit l’élément choisi dans « {name} »", follows(entity)
                why = f"« {part or text} » est aussi écrit dans une ligne de « {name} »."
            else:
                family, kind, label = "details", "data", f"Affiche « {field} » de « {name} »"
                why = f"Le calque s’appelle « {_short((here.get(node_id) or {}).get('name'))} »."
            if self._say(screen["id"], kind, node_id, family, label, why, held):
                continue
            bindings.pop(node_id)
            if family == "basket" and kind == "count":
                # The disc of the badge, hidden at zero, goes with its number.
                for holder, condition in list((behaviors.get("visibility") or {}).items()):
                    if holder not in (own.get("visibility") or {}) and condition.get("count") == entity and any(item["id"] == node_id for item in iter_nodes(here.get(holder) or {})):
                        behaviors["visibility"].pop(holder)
        for node_id, picture in list((behaviors.get("pictures") or {}).items()):
            name = names.get(picture["entity"], picture["entity"])
            if not self._say(screen["id"], "picture", node_id, "details", f"Suit l’élément choisi dans « {name} »", f"La même image est dans une ligne de « {name} ».", follows(picture["entity"])):
                behaviors["pictures"].pop(node_id)

    def _actions(self, screen: dict[str, Any], own: dict[str, Any], here: dict[str, Any], names: dict[str, str], seed: dict[str, list[dict[str, Any]]],
                 follows: Callable[..., str | None]) -> None:
        behaviors = screen.get("behaviors") or {}
        actions = behaviors.get("actions") or {}
        for node_id, action in list(actions.items()):
            by_hand, kind = (own.get("actions") or {}).get(node_id), action.get("type")
            # A link drawn by hand on « Ajouter au panier » still adds: that part is automatic.
            if (by_hand and not (kind == "collect" and by_hand.get("type") != "collect")) or kind not in ("submit", "collect", "step", "delete"):
                continue
            text = _said(here.get(node_id))
            into = names.get(action.get("into") or action.get("entity") or "", "")
            if kind == "submit":
                adds = action.get("entity") if not follows(action.get("entity")) else None
                if action.get("entity") and not adds:
                    action = actions[node_id] = {**action, "entity": None}
                on = self._say(screen["id"], kind, node_id, "checks", "Vérifie les champs, puis ajoute à « " + names.get(adds, adds) + " »" if adds else "Vérifie les champs avant de continuer",
                               f"« {text} » est écrit sur un bouton, dans un écran avec des champs.")
            elif kind == "collect":
                on = self._say(screen["id"], kind, node_id, "basket", f"Ajoute à « {into} »", f"« {text} » est écrit dessus, et un écran s’appelle « {into} ».",
                               follows(action["into"]) or follows(action.get("entity")))
            else:
                label = "Retire la ligne" if kind == "delete" else "Change la quantité"
                on = self._say(screen["id"], kind, node_id, "basket", label, f"« {text} » est dans une ligne de « {into} ».", follows(action.get("entity")))
            if not on:
                if by_hand:
                    actions[node_id] = by_hand
                else:
                    actions.pop(node_id)
            elif kind == "collect" and action.get("entity"):
                actions[node_id] = _as_drawn(action, screen, here, seed)

    def _rules(self, screen: dict[str, Any], own: dict[str, Any], here: dict[str, Any], stopped: dict[str, str]) -> None:
        """What a field asks for, read in its label."""
        fields = (screen.get("behaviors") or {}).get("fields") or {}
        for node_id, rule in list(fields.items()):
            if not isinstance(rule, dict):
                continue
            if rule.get("entity") and f"entity {rule['entity']}" in stopped:
                rule = fields[node_id] = {**rule, "entity": None}
            asked = {"email": "un e-mail", "phone": "un téléphone", "date": "une date", "number": "un nombre", "select": "un choix dans une liste"}.get(rule.get("format") or "")
            if node_id in (own.get("fields") or {}) or not (rule.get("required") or asked):
                continue
            label = "Attend " + asked if asked else "Obligatoire"
            info = (here.get(node_id) or {}).get("input") or {}
            words = _short(info.get("label") or info.get("placeholder") or (here.get(node_id) or {}).get("name"))
            if not self._say(screen["id"], "rule", node_id, "checks", label + (", obligatoire" if asked and rule.get("required") else ""), f"D’après « {words} »."):
                fields[node_id] = {**{key: value for key, value in rule.items() if key != "options"}, "required": False, "format": "long_text" if info.get("multiline") else "text"}

    def tell(self, model: dict[str, Any]) -> None:
        """Adds to the model what the editor shows."""
        counts: dict[str, int] = {}
        for screen in model["screens"]:
            screen["automatic"] = self.items.get(screen["id"], [])
            for item in screen["automatic"]:
                counts[item["family"]] = counts.get(item["family"], 0) + 1
        phone = any(screen.get("root") and screen["width"] <= 500 for screen in model["screens"])
        model["automatic"] = [{"id": family, "group": GROUPS[group], "label": label, "on": family not in self.families, "count": counts.get(family, 0)}
                              for family, group, label in FAMILIES if counts.get(family) or family in self.families or (family == "gestures" and phone)]


def _as_drawn(action: dict[str, Any], screen: dict[str, Any], here: dict[str, Any], seed: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    """« Ajouter au panier » on a sheet that no longer follows the item clicked: adds the item drawn there."""
    behaviors = screen.get("behaviors") or {}
    bound = {source["node"]: source["field"] for source in action["from"].values() if source.get("node") and source.get("field")}
    if not bound or any((behaviors.get("bindings") or {}).get(node, {}).get("chosen") for node in bound):
        return action
    records = seed.get(action["entity"]) or [{}]
    said = {field: _plain((here.get(node) or {}).get("text")) for node, field in bound.items()}
    at = max(range(len(records)), key=lambda index: sum(_alike(records[index].get(field), text) for field, text in said.items()))
    fixed = {name: {"node": source["node"]} if source.get("node") else {"value": records[at].get(source["field"], "")} if source.get("field") else source
             for name, source in action["from"].items()}
    refs = (action.get("photos") or {}).get("refs") or []
    return {**action, "entity": None, "from": fixed, **({"photos": {"refs": [refs[at]], "originals": [{}]}} if at < len(refs) else {})}


def _alike(value: Any, text: str) -> bool:
    return _plain(value) == text or (_number(text) is not None and _number(text) == _number(_plain(value)))


def _around(nodes: list[str], parents: dict[str, str]) -> str:
    """The smallest layer that holds them all: the row of the headings, each one often in a cell of its own."""
    def up(node: str) -> list[str]:
        return [node, *up(parents[node])] if node in parents else [node]

    others = [set(up(node)) for node in nodes[1:]]
    return next((node for node in up(nodes[0])[1:] if all(node in other for other in others)), nodes[0])


def _why_sortable(template: dict[str, Any] | None) -> str:
    from figma_data import HANDLE

    handle = next((str(node.get("name")) for node in iter_nodes(template or {}) if HANDLE.search(normalize(str(node.get("name") or "")))), None)
    return f"Une poignée est dessinée sur les éléments : « {_short(handle)} »." if handle else "Des colonnes de cartes pareilles sont côte à côte."


def _why_field(node: dict[str, Any], parent: dict[str, Any] | None) -> str:
    component = node.get("component") or {}
    pattern = dict(ROLE_PATTERNS).get("input")
    named = next((name for name in (component.get("set"), component.get("name"), node.get("name")) if name and pattern and pattern.search(normalize(str(name)))), None)
    if named:
        return f"Le calque s’appelle « {_short(named)} »."
    info, texts = node.get("input") or {}, _texts(node)
    label = _short(info.get("label") or editable._label(node, parent))
    example = _short(info.get("placeholder") or (texts[-1] if texts else ""))
    inside = f" avec « {example} » écrit dedans" if example and example != label else ""
    return f"Un cadre sous « {label} »{',' if inside else ''}{inside}." if label else f"Un cadre{inside}." if inside else "Un cadre dessiné comme un champ."
