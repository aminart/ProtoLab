"""Données et saisie tirées des maquettes Figma, sans modèle IA.

Conventions de nommage des calques dans Figma :
    {{client.nom}}       texte affiché depuis la donnée « client », champ « nom »
    {{nom}}              texte qui reprend ce que l'utilisateur a saisi dans le champ « nom »
    {{commandes[]}}      conteneur dont les enfants forment une liste : le premier est le modèle,
                         répété pour chaque élément ; ses textes {{montant}} (ou nommés) sont les champs
    champ {{email}}      un champ de saisie : sa valeur est retenue sous ce nom pour la suite du parcours

Sans convention, un champ prend le nom de son libellé, et sa règle (obligatoire, e-mail, nombre,
date, téléphone) se déduit du libellé : « E-mail * » est un e-mail obligatoire.

Les éléments des listes et les textes {{…}} de Figma deviennent le jeu de données de départ : le
prototype montre au départ exactement les mêmes valeurs que la maquette.
"""
from __future__ import annotations

import re
from typing import Any, Iterator

from ai_enrichment import slug
from context_reader import normalize
from data_import import DATE, EMAIL, DataError, _number, build_entity
from figma_reader import repeat_groups
import drawn_tables
from memory import own_list_name

BINDING = re.compile(r"\{\{\s*([^{}]+?)\s*\}\}")
LIST_SUFFIX = re.compile(r"\[\s*\]$")
# A binding on these objects shows what the user typed, not a record.
FORM = "saisie"
FORM_NAMES = {"saisie", "form", "formulaire", "champ", "champs", "input"}
GENERIC_LAYER = re.compile(r"^(text|texte|label|title|titre|frame|group|groupe|rectangle|value|valeur|content|contenu)\s*\d*$")

REQUIRED = re.compile(r"\*|\b(obligatoire|requis|required)\b")
FORMATS: list[tuple[str, re.Pattern[str]]] = [
    ("email", re.compile(r"\b(e ?mail|courriel|adresse mail|mail)\b")),
    ("phone", re.compile(r"\b(telephone|tel|portable|mobile|phone)\b")),
    ("date", re.compile(r"\b(date|naissance|jj/mm|dd/mm)\b")),
    ("number", re.compile(r"\b(montant|prix|nombre|quantite|qte|age|budget|salaire|surface|total|somme)\b")),
]
SEND_WORDS = (
    "valider", "envoyer", "enregistrer", "confirmer", "continuer", "suivant", "terminer", "se connecter", "connexion",
    "creer", "s inscrire", "inscription", "payer", "commander", "ajouter", "soumettre", "submit", "send", "save", "next",
    "continue", "sign in", "log in", "login",
)
EMAIL_SAMPLE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
SELECT = re.compile(r"\b(select|dropdown|liste deroulante|menu deroulant|choisir|choisissez|selectionner|selectionnez|combobox|picker)\b")


def binding_of(name: str) -> str | None:
    match = BINDING.search(str(name or ""))
    return match.group(1).strip() if match else None


def _walk(node: dict[str, Any] | None) -> Iterator[dict[str, Any]]:
    if not node:
        return
    yield node
    for child in node.get("children") or []:
        yield from _walk(child)


def _texts(node: dict[str, Any]) -> list[dict[str, Any]]:
    return [item for item in _walk(node) if item.get("type") == "text"]


def _path(binding: str) -> tuple[str, str]:
    """« client.nom » → (client, nom) ; « nom » → (saisie, nom)."""
    parts = [part for part in re.split(r"[.\s]+", binding) if part]
    if len(parts) >= 2:
        entity = slug(parts[0])
        return (FORM if entity in FORM_NAMES else entity), slug("_".join(parts[1:]))
    return FORM, slug(parts[0]) if parts else ""


def _field_key(node: dict[str, Any]) -> str:
    """The name under which a field keeps what is typed in it."""
    binding = binding_of(node.get("name", ""))
    if binding:
        return _path(binding)[1]
    info = node.get("input") or {}
    for candidate in (info.get("label"), node.get("name"), info.get("placeholder")):
        key = slug(str(candidate or "").replace("*", ""))
        if key and not GENERIC_LAYER.match(key.replace("_", " ")):
            return key
    return slug(node.get("id", "champ"))


def field_rule(node: dict[str, Any], entity: str | None = None) -> dict[str, Any]:
    info = node.get("input") or {}
    raw = " ".join(str(part or "") for part in (info.get("label"), node.get("name")))
    words = normalize(raw.replace("*", " "))
    component = node.get("component") or {}
    kind_words = normalize(" ".join(str(part or "") for part in (node.get("name"), component.get("set"), component.get("name"), info.get("placeholder"))))
    rule: dict[str, Any] = {"entity": entity, "field": _field_key(node), "required": bool(REQUIRED.search(raw.lower()) or REQUIRED.search(words)),
                            "format": "long_text" if info.get("multiline") else "text", "message": ""}
    for kind, pattern in FORMATS:
        if pattern.search(words):
            rule["format"] = kind
            break
    else:
        if EMAIL_SAMPLE.match(str(info.get("placeholder") or "").strip()):
            rule["format"] = "email"
    if re.search(r"\b(mot de passe|password|mdp)\b", words):
        rule["format"] = "text"
    if SELECT.search(kind_words):
        rule["format"] = "select"
        rule["options"] = []
    return rule


def _navigation_target(node: dict[str, Any]) -> str | None:
    nav = node.get("nav") or {}
    if nav.get("kind") == "navigate" and nav.get("screen") and not nav.get("overlay"):
        return nav["screen"]
    for reaction in node.get("reactions") or []:
        if reaction.get("trigger") == "click":
            for action in reaction.get("actions") or []:
                if action.get("kind") == "navigate" and action.get("screen"):
                    return action["screen"]
    return None


def _starts(text: str, words: tuple[str, ...]) -> bool:
    text = normalize(text)
    return any(text == word or text.startswith(word + " ") for word in words)


class Harvest:
    """What the screens say about the data: fields of each object, with their sample values."""

    def __init__(self) -> None:
        self.rows: dict[str, list[dict[str, Any]]] = {}
        self.single: dict[str, dict[str, Any]] = {}
        self.order: list[str] = []

    def _entity(self, name: str) -> None:
        if name not in self.order:
            self.order.append(name)

    def add_rows(self, entity: str, rows: list[dict[str, Any]]) -> None:
        self._entity(entity)
        existing = self.rows.setdefault(entity, [])
        seen = {tuple(sorted(row.items())) for row in existing}
        for row in rows:
            signature = tuple(sorted(row.items()))
            if row and signature not in seen:
                existing.append(row)
                seen.add(signature)

    def add_value(self, entity: str, field: str, value: str) -> None:
        self._entity(entity)
        self.single.setdefault(entity, {}).setdefault(field, value)

    def entities(self) -> list[dict[str, Any]]:
        """{"entity": …, "records": […]} per object found, as for an imported file."""
        result = []
        for name in self.order:
            rows = [dict(row) for row in self.rows.get(name, [])]
            single = self.single.get(name, {})
            if rows:
                for key, value in single.items():
                    for row in rows:
                        row.setdefault(key, value)
            elif single:
                rows = [dict(single)]
            try:
                built = build_entity(name, rows)
            except DataError:
                continue
            for field in built["entity"]["fields"]:
                field["label"] = field["name"].replace("_", " ").capitalize()
            result.append(built)
        return result


EVERY = re.compile(r"^(tous|toutes|tout|all)\b")
SUMMARY = re.compile(r"^(sous )?total( (ttc|ht|general|a payer))?$|^subtotal$")
HANDLE = re.compile(r"\b(drag|handle|grip|grabber|poignee|reorder|reordonner|deplacer|glisser|drag indicator|dots six)\b")
GENERIC_CONTAINER = re.compile(r"^(frame|group|groupe|container|conteneur|liste|list|items?|content|contenu|auto layout|stack|wrapper|section|body|rows?)\s*\d*$")


VISUAL_KEYS = ("color", "backgroundColor", "background", "backgroundImage", "border", "borderColor", "borderTop", "borderBottom",
               "borderLeft", "borderRight", "boxShadow", "opacity", "fontWeight", "textDecoration")


def _skeleton(node: dict[str, Any]) -> tuple[Any, ...]:
    """The structure of an element: its layers and their nesting, whatever they show."""
    return (node.get("type") == "text", tuple(_skeleton(child) for child in node.get("children") or []))


def _own_look(node: dict[str, Any]) -> tuple[Any, ...]:
    image = node.get("image")
    style = node.get("style") or {}
    return (node.get("type"), image.get("ref") if isinstance(image, dict) else bool(image),
            tuple(path.get("d", "") for path in node.get("paths") or []),
            tuple(sorted(((node.get("component") or {}).get("props") or {}).items())),
            tuple(str(style.get(key, "")) for key in VISUAL_KEYS))


def _flat(node: dict[str, Any]) -> list[dict[str, Any]]:
    return list(_walk(node))


def _swaps(items: list[dict[str, Any]]) -> dict[str, list[str]]:
    """Layers of the template whose look changes between the items (the outermost of them), with the
    matching layer of each item."""
    flats = [_flat(item) for item in items]
    template = flats[0]
    parents: dict[int, int | None] = {}

    def index_parents(node: dict[str, Any], parent: int | None, counter: list[int]) -> None:
        position = counter[0]
        parents[position] = parent
        counter[0] += 1
        for child in node.get("children") or []:
            index_parents(child, position, counter)

    index_parents(items[0], None, [0])
    differs = {position for position in range(len(template)) if len({_own_look(flat[position]) for flat in flats}) > 1}
    swaps: dict[str, list[str]] = {}
    for position in sorted(differs):
        ancestor = parents.get(position)
        covered = False
        while ancestor is not None:
            if ancestor in differs:
                covered = True
                break
            ancestor = parents.get(ancestor)
        if not covered and position != 0:
            swaps[template[position]["id"]] = [flat[position]["id"] for flat in flats]
    return swaps


def _guess_field(values: list[str], index: int) -> str:
    """A name for a column of a list whose layers are named « Text »: from what it holds."""
    texts = [value for value in values if value]
    if texts and all(EMAIL.match(value) for value in texts):
        return "email"
    if texts and all(DATE.match(value) or re.match(r"^\d{1,2} \w+\.? \d{4}$", value) for value in texts):
        return "date"
    if texts and all(_number(value) is not None for value in texts):
        return "montant" if any("€" in value or "$" in value for value in texts) else "nombre"
    return f"texte_{index + 1}"


def _is_filter(root: dict[str, Any], container: dict[str, Any], columns: list[list[str]]) -> bool:
    """Short labels side by side, « Tous » or the values shown elsewhere on the screen."""
    if any(len(row) != 1 or not row[0] or len(row[0]) > 32 for row in columns):
        return False
    labels = [normalize(row[0]) for row in columns]
    if any(EVERY.match(label) for label in labels):
        return True
    inside = {id(node) for node in _walk(container)}
    elsewhere = [normalize(text.get("text") or "") for text in _texts(root) if id(text) not in inside]
    return sum(any(re.search(rf"(?<!\w){re.escape(label)}(?!\w)", text) for text in elsewhere) for label in labels if len(label) > 2) >= 2


def _auto_lists(root: dict[str, Any], screen: dict[str, Any], harvest: "Harvest", behaviors: dict[str, dict[str, Any]], taken: set[int]) -> None:
    """Lists found without any naming in Figma: elements repeated in a container, that differ by their
    texts only. Their texts become the fields of an object named after the container (or the screen)."""
    nodes = {node["id"]: node for node in _walk(root)}
    allowed = {group["container"] for group in screen.get("groups") or []}
    for group in repeat_groups(root):
        container = nodes.get(group["container"])
        if group["container"] not in allowed or not container or id(container) in taken or group["container"] in behaviors["lists"]:
            continue
        items = [nodes[item] for item in group["items"] if item in nodes]
        template = items[0] if items else None
        template_texts = _texts(template) if template else []
        if len(items) < 2 or not template_texts or len({_skeleton(item) for item in items}) > 1:
            continue
        # Often only the first card is linked in Figma: the others lead to the same screen.
        targets = {_navigation_target(item) for item in items} - {None}
        if len(targets) > 1 or drawn_tables.is_menu(items):
            continue  # a menu: each item leads somewhere else
        columns = [[str(text.get("text") or "").strip() for text in _texts(item)] for item in items]
        if all(len(set(column)) <= 1 for column in zip(*columns)):
            continue  # the same texts everywhere: decoration, not data
        if any(SUMMARY.match(normalize(value)) for row in columns for value in row):
            continue  # « Livraison 5 € », « Total 126 € »: the sum of a list, not a list
        if not targets and _is_filter(root, container, columns):
            continue  # « Tous · Cardiologie · Pédiatrie »: acts on the list beside it (living_data.py)
        fields: dict[str, str] = {}
        names: list[str] = []
        for index, text in enumerate(template_texts):
            name = slug(text.get("name", ""))
            if not name or GENERIC_LAYER.match(name.replace("_", " ")) or len(name) > 30:
                name = _guess_field([row[index] for row in columns if index < len(row)], index)
            base, counter = name, 2
            while name in fields.values():
                name, counter = f"{base}_{counter}", counter + 1
            fields[text["id"]] = name
            names.append(name)
        own = slug(container.get("name", ""))
        entity = own_list_name(screen.get("name", "")) or own if own and not GENERIC_CONTAINER.match(own.replace("_", " ")) else slug(screen.get("name", "")) or "elements"
        rows = [dict(zip(names, row)) for row in columns if len(row) == len(names)]
        harvest.add_rows(entity, rows)
        listing = {"entity": entity, "template": template["id"], "items": [item["id"] for item in items],
                   "fields": fields, "target": next(iter(targets), None), "auto": True}
        swaps = _swaps(items)
        if swaps:
            # Photos, icons, colours, variants that change from one item to the next: each record shows
            # those of the item of the mockup that resembles it most.
            listing["swaps"] = swaps
            listing["originals"] = rows
        behaviors["lists"][container["id"]] = listing
        for item in _walk(container):
            taken.add(id(item))


def _sortable_lists(root: dict[str, Any], lists: dict[str, dict[str, Any]]) -> None:
    """Lists whose items can be dragged: an item with a handle (« drag », « grip », ⋮⋮), or columns of the
    same cards side by side (a kanban: a card moves from one column to the next)."""
    nodes = {node["id"]: node for node in _walk(root)}
    by_shape: dict[tuple[Any, ...], list[str]] = {}
    for container, listing in lists.items():
        template = nodes.get(listing["template"])
        if not template:
            continue
        if any(HANDLE.search(normalize(str(node.get("name") or ""))) for node in _walk(template)):
            listing["sortable"] = True
        by_shape.setdefault(_skeleton(template), []).append(container)
    for containers in by_shape.values():
        if len(containers) >= 2:
            for container in containers:
                lists[container]["sortable"] = True


def derive_screen(root: dict[str, Any], harvest: Harvest, direct: bool = True, screen: dict[str, Any] | None = None) -> dict[str, Any]:
    """The behaviours a screen gets from its Figma layers: data shown, lists, fields and their rules,
    buttons that check the fields before going on. Outside the direct mode, only the layers named
    with {{…}} count: the fields and buttons are left to the chat and Properties."""
    behaviors: dict[str, dict[str, Any]] = {"fields": {}, "lists": {}, "bindings": {}, "actions": {}}
    in_list: set[int] = set()

    for node in _walk(root):
        binding = binding_of(node.get("name", ""))
        if not binding or node.get("type") == "text" or not LIST_SUFFIX.search(binding):
            continue
        children = node.get("children") or []
        if not children:
            continue
        entity = slug(LIST_SUFFIX.sub("", binding)) or "elements"
        template = children[0]
        template_texts = _texts(template)
        fields: dict[str, str] = {}
        names: list[str | None] = []
        for text in template_texts:
            own = binding_of(text.get("name", ""))
            field = _path(own)[1] if own else slug(text.get("name", ""))
            if own and "." in own:
                field = slug(own.split(".", 1)[1])
            if not field or GENERIC_LAYER.match(field.replace("_", " ")) or field in fields.values():
                names.append(None)
                continue
            fields[text["id"]] = field
            names.append(field)
        rows = []
        for child in children:
            texts = _texts(child)
            if len(texts) != len(template_texts):
                continue
            row = {field: str(text.get("text") or "").strip() for field, text in zip(names, texts) if field}
            rows.append(row)
        if fields:
            harvest.add_rows(entity, rows)
            behaviors["lists"][node["id"]] = {"entity": entity, "template": template["id"], "items": [child["id"] for child in children],
                                              "fields": fields, "target": _navigation_target(template)}
        for item in _walk(node):
            in_list.add(id(item))
    if direct and screen is not None:
        _auto_lists(root, screen, harvest, behaviors, in_list)
    _sortable_lists(root, behaviors["lists"])

    for node in _walk(root):
        if id(node) in in_list:
            continue
        if node.get("type") == "text":
            binding = binding_of(node.get("name", ""))
            if binding and not LIST_SUFFIX.search(binding):
                entity, field = _path(binding)
                if field:
                    behaviors["bindings"][node["id"]] = {"entity": entity, "field": field}
                    if entity != FORM:
                        harvest.add_value(entity, field, str(node.get("text") or "").strip())
        elif node.get("role") == "input" and (direct or binding_of(node.get("name", ""))):
            behaviors["fields"][node["id"]] = field_rule(node)

    # Buttons that send or go on (« Valider », « Se connecter ») check the fields of the screen first.
    if behaviors["fields"]:
        for node in _walk(root):
            if id(node) in in_list or node.get("role") in ("input", "checkbox"):
                continue
            label = " ".join(str(text.get("text") or "") for text in _texts(node)).strip()
            if not label or len(label) > 40 or not _starts(label, SEND_WORDS):
                continue
            if node.get("type") == "text" and not (node.get("nav") or node.get("reactions")):
                continue
            if node.get("role") != "button" and not node.get("component") and not node.get("nav") and not node.get("reactions"):
                continue
            behaviors["actions"][node["id"]] = {"type": "submit", "target": _navigation_target(node), "entity": None}
            if node.get("children"):
                # The outermost element only: its texts are not buttons of their own.
                for inner in _walk(node):
                    in_list.add(id(inner))
    return {kind: value for kind, value in behaviors.items() if value}


def _link_forms_to_lists(screens: list[dict[str, Any]], derived: dict[str, dict[str, Any]]) -> None:
    """A form whose fields are those of a list shown after it adds an element to that list:
    « Nouvelle demande » → « Mes demandes »."""
    lists_by_screen = {screen_id: list((behaviors.get("lists") or {}).values()) for screen_id, behaviors in derived.items()}
    for screen in screens:
        behaviors = derived.get(screen["id"]) or {}
        fields = behaviors.get("fields") or {}
        for action in (behaviors.get("actions") or {}).values():
            if action.get("type") != "submit" or not action.get("target"):
                continue
            keys = {rule["field"] for rule in fields.values()}
            for listing in lists_by_screen.get(action["target"], []):
                shared = keys & set(listing["fields"].values())
                if shared:
                    action["entity"] = listing["entity"]
                    for rule in fields.values():
                        if rule["field"] in listing["fields"].values():
                            rule["entity"] = listing["entity"]
                    break


def _plain(value: Any) -> str:
    return " ".join(str(value or "").split())


def _next_screens(screen: dict[str, Any]) -> list[str]:
    """The screens the elements of a screen lead to, lists aside."""
    actions = (screen.get("behaviors") or {}).get("actions") or {}
    found = [action.get("target") for action in actions.values() if isinstance(action, dict)]
    found += [_navigation_target(node) for node in _walk(screen.get("root")) if node["id"] not in actions]
    return [target for target in dict.fromkeys(found) if target]


def _shows(text: str, value: str) -> bool:
    """« Trajet vers Lyon » says « Lyon »."""
    return len(value) >= 3 and _number(value) is None and bool(re.search(rf"(?<!\w){re.escape(value)}(?!\w)", text))


def _bind_details(screens: list[dict[str, Any]]) -> None:
    """The screen a list opens shows the item that was clicked: its texts and photos found in the item of
    the mockup it was drawn for change with the choice. So do the screens that follow (« Votre trajet
    à Lyon est réservé »). Before any choice, the mockup is shown as drawn."""
    by_id = {screen["id"]: screen for screen in screens if screen.get("root")}
    for screen in list(by_id.values()):
        behaviors = screen.get("behaviors") or {}
        nodes = {node["id"]: node for node in _walk(screen["root"])}
        for listing in (behaviors.get("lists") or {}).values():
            template = nodes.get(listing.get("template") or "")
            fields = listing.get("fields") or {}
            action = (behaviors.get("actions") or {}).get(listing.get("template") or "") or {}
            target = listing.get("target") or action.get("target") or (_navigation_target(template) if template else None)
            if not template or not fields or target not in by_id or target == screen["id"]:
                continue
            names = [fields.get(text["id"]) for text in _texts(template)]
            items = [nodes[item] for item in listing.get("items") or [] if item in nodes and len(_texts(nodes[item])) == len(names)]
            rows = [{name: _plain(text.get("text")) for name, text in zip(names, _texts(item)) if name} for item in items]
            if len(rows) < 2:
                continue
            drawn = _bind_screen(by_id[target], listing["entity"], rows, items, None)
            if drawn is None:
                continue
            # The screens reached from there keep speaking of the same item.
            seen, waiting = {screen["id"], target}, _next_screens(by_id[target])
            while waiting:
                following = waiting.pop(0)
                if following in seen or following not in by_id:
                    continue
                seen.add(following)
                lists = ((by_id[following].get("behaviors") or {}).get("lists") or {}).values()
                if any(other.get("entity") == listing["entity"] for other in lists):
                    continue
                _bind_screen(by_id[following], listing["entity"], rows, items, drawn)
                waiting += _next_screens(by_id[following])


def _bind_rows(screens: list[dict[str, Any]]) -> None:
    """The same for the rows drawn one by one (drawn_tables.py): the screen they open follows the one clicked."""
    by_id = {screen["id"]: screen for screen in screens if screen.get("root")}
    for screen in list(by_id.values()):
        nodes = {node["id"]: node for node in _walk(screen["root"])}
        for table in ((screen.get("behaviors") or {}).get("tables") or {}).values():
            drawn = [row for row in table["rows"] if row.get("record")]
            rows, items = [row["values"] for row in drawn], [nodes[row["node"]] for row in drawn]
            for target in dict.fromkeys(target for item in items for node in _walk(item) if (target := _navigation_target(node))):
                there = ((by_id.get(target) or {}).get("behaviors") or {}).get("tables") or {}
                if target in by_id and target != screen["id"] and not any(other["entity"] == table["entity"] for other in there.values()):
                    _bind_screen(by_id[target], table["entity"], rows, items, None)


def _bind_screen(screen: dict[str, Any], entity: str, rows: list[dict[str, str]], items: list[dict[str, Any]], drawn: int | None) -> int | None:
    """Ties the texts and photos of a screen to the item it was drawn for; returns the place of that item
    in the list, None when the screen says nothing of any of them."""
    behaviors = screen.setdefault("behaviors", {})
    inside = {id(node) for container in _walk(screen["root"]) if container["id"] in {**(behaviors.get("lists") or {}), **(behaviors.get("tables") or {})} for node in _walk(container)}
    texts, pictures = [], []

    def collect(node: dict[str, Any]) -> None:
        # What a field holds is typed by the user.
        if id(node) in inside or node.get("role") in ("input", "checkbox"):
            return
        if node.get("type") == "text" and node["id"] not in (behaviors.get("bindings") or {}) and not (node.get("vars") or {}).get("text"):
            texts.append(node)
        if isinstance(node.get("image"), dict):
            pictures.append(node)
        for child in node.get("children") or []:
            collect(child)

    collect(screen["root"])

    def read(row: dict[str, str]) -> dict[str, dict[str, Any]]:
        found: dict[str, dict[str, Any]] = {}
        for node in texts:
            text = _plain(node.get("text"))
            whole = next((field for field, value in row.items() if value and value == text), None)
            part = None if whole else max((field for field, value in row.items() if _shows(text, value)), key=lambda field: len(row[field]), default=None)
            if whole or part:
                found[node["id"]] = {"entity": entity, "field": whole or part, "chosen": True, **({"part": row[part]} if part else {})}
                # « Lundi 4 janvier 2027 à 09:30 » says two of them.
                others = [field for field, value in row.items() if part and field != part and value != row[part] and (_shows(text, value) or re.fullmatch(r"\d{1,2}[:h]\d{2}", value) and value in text)]
                if others:
                    found[node["id"]]["parts"] = [{"field": field, "part": row[field]} for field in others]
        return found

    def telling(index: int, found: dict[str, dict[str, Any]]) -> int:
        """How many texts name this item and no other one: a status shared by all says nothing."""
        return sum(sum(row[item["field"]] == rows[index][item["field"]] for row in rows) == 1 for item in found.values())

    refs = [[node["image"].get("ref") for node in _walk(item) if isinstance(node.get("image"), dict)] for item in items]
    photos = [{ref for ref in own if ref and sum(ref in other for other in refs) == 1} for own in refs]
    best, score, chosen = None, 0, {}
    for index in range(len(rows)) if drawn is None else [drawn]:
        found = read(rows[index])
        points = telling(index, found) + sum(node["image"].get("ref") in photos[index] for node in pictures)
        if points > score:
            best, score, chosen = index, points, found
    if best is None:
        return None
    if chosen:
        behaviors["bindings"] = {**(behaviors.get("bindings") or {}), **chosen}
    for node in pictures:
        if node["image"].get("ref") in photos[best]:
            place = refs[best].index(node["image"]["ref"])
            behaviors.setdefault("pictures", {})[node["id"]] = {"entity": entity, "refs": [own[place] if place < len(own) else None for own in refs], "originals": rows}
    return best


def _merge(base: dict[str, Any], own: dict[str, Any]) -> dict[str, Any]:
    """The behaviours set in ProtoLab (chat, Properties) win over those read in Figma, element by element."""
    merged = {kind: dict(value) for kind, value in base.items()}
    for kind, value in (own or {}).items():
        if not isinstance(value, dict):
            continue
        merged[kind] = {**merged.get(kind, {}), **value}
        if kind == "lists":
            # A list set in Properties keeps the items of the mockup it shows (photos, icons, badges).
            for node_id, listing in value.items():
                read = (base.get("lists") or {}).get(node_id)
                if read and isinstance(listing, dict) and listing.get("template") == read.get("template"):
                    merged[kind][node_id] = {**listing, **{key: read[key] for key in ("swaps", "originals") if key in read}}
        if kind == "fields":
            # A rule set in Properties keeps the name read in Figma: what is typed stays reusable.
            for node_id, rule in value.items():
                read = (base.get("fields") or {}).get(node_id)
                if read and isinstance(rule, dict):
                    merged[kind][node_id] = {**rule, "field": rule.get("field") or read["field"], "entity": rule.get("entity") or read["entity"]}
    return {kind: value for kind, value in merged.items() if value}


def _select_options(screens: list[dict[str, Any]], harvest: Harvest, analysis: dict[str, Any]) -> None:
    """A drop-down list without choices takes the values of a data column of the same name."""
    values: dict[str, list[str]] = {}
    for rows in list(harvest.rows.values()) + list((analysis.get("seed") or {}).values()):
        for row in rows or []:
            for key, value in row.items():
                text = str(value or "").strip()
                if key != "id" and text and text not in values.setdefault(key, []):
                    values[key].append(text)
    for screen in screens:
        for rule in ((screen.get("behaviors") or {}).get("fields") or {}).values():
            if isinstance(rule, dict) and rule.get("format") == "select" and not rule.get("options"):
                rule["options"] = values.get(rule.get("field") or "", [])[:30]


def apply(screens: list[dict[str, Any]], analysis: dict[str, Any], direct: bool = False, variables: dict[str, Any] | None = None,
          lasting: list[str] | None = None) -> tuple[list[dict[str, Any]], dict[str, list[dict[str, Any]]]]:
    """Adds the Figma behaviours to the screens of the model. Returns the objects found in the mockups
    (those not already defined by an analysis or an import) and their starting records."""
    harvest = Harvest()
    derived = {screen["id"]: derive_screen(screen["root"], harvest, direct, screen) for screen in screens if screen.get("root")}
    _link_forms_to_lists(screens, derived)
    for screen in screens:
        if screen["id"] in derived:
            screen["behaviors"] = _merge(derived[screen["id"]], screen.get("behaviors") or {})
    tables: list[dict[str, Any]] = []
    rows: dict[str, list[dict[str, Any]]] = {}
    if direct:
        tables, rows, kept = drawn_tables.apply(screens, variables or {}, set(harvest.order) | {FORM})
        if lasting is not None:
            lasting += kept
        _bind_details(screens)
        _bind_rows(screens)
    known = {entity["name"] for entity in analysis.get("entities") or []}
    _select_options(screens, harvest, analysis)
    entities, seed = [], {}
    for item in harvest.entities():
        name = item["entity"]["name"]
        if name in known:
            continue
        entities.append({**item["entity"], "from_figma": True})
        seed[name] = item["records"]
    for entity in tables:
        if entity["name"] not in known:
            entities.append(entity)
            seed[entity["name"]] = rows[entity["name"]]
    return entities, seed



# --- Fictitious data written by the model, from the mockups and the context -----------------

DATA_SYSTEM = (
    "Tu es un designer UX qui prépare un prototype pour des tests utilisateurs. Tu écris des données fictives "
    "réalistes et variées, en français, cohérentes avec les exemples de la maquette et avec le contexte du projet. "
    "Tu n’inventes ni objet ni champ : tu gardes exactement les noms donnés. Tu réponds uniquement avec un objet "
    "JSON valide, sans texte autour."
)


def data_prompt(model: dict[str, Any], context: str | None, count: int) -> str:
    listed = {listing["entity"] for screen in model.get("screens") or [] for kind in ("lists", "tables") for listing in ((screen.get("behaviors") or {}).get(kind) or {}).values()}
    lines = []
    for entity in model.get("entities") or []:
        fields = ", ".join(f"{field['name']} ({field['type']}{': ' + ' / '.join(field['options']) if field.get('options') else ''})" for field in entity["fields"])
        examples = [{key: value for key, value in record.items() if key != "id"} for record in (model.get("seed") or {}).get(entity["name"], [])[:3]]
        wanted = count if entity["name"] in listed else 1
        lines.append(f"- {entity['name']} « {entity['label']} » : {fields}. {wanted} élément(s). Exemples de la maquette : {examples}")
    screens = ", ".join(screen["name"] for screen in model.get("screens") or [])
    parts = [
        f"Écrans du prototype : {screens}.",
        "Objets à remplir :",
        *lines,
        "Les nombres sont des nombres JSON ; les dates au format AAAA-MM-JJ ; les e-mails crédibles (domaine exemple.fr).",
        'Réponds : {"seed": {"<objet>": [{"<champ>": <valeur>, …}, …]}}',
    ]
    if context:
        parts.insert(0, f"Contexte du projet (extrait) :\n{context[:6000]}\n")
    return "\n".join(parts)


def clean_generated(entities: list[dict[str, Any]], raw: dict[str, Any]) -> tuple[list[dict[str, Any]], dict[str, list[dict[str, Any]]], list[str]]:
    from ai_enrichment import clean_analysis

    cleaned, warnings = clean_analysis({"entities": entities, "seed": raw.get("seed") if isinstance(raw, dict) else {}})
    filled = [entity for entity in cleaned["entities"] if cleaned["seed"].get(entity["name"])]
    return filled, {entity["name"]: cleaned["seed"][entity["name"]] for entity in filled}, warnings


def typed_fields(screens: list[dict[str, Any]]) -> list[dict[str, str]]:
    """The names under which the fields of the prototype keep what is typed (for « shows what was typed »)."""
    seen: dict[str, dict[str, str]] = {}
    for screen in screens:
        nodes = {node["id"]: node for node in _walk(screen.get("root"))}
        for node_id, rule in ((screen.get("behaviors") or {}).get("fields") or {}).items():
            name = rule.get("field") if isinstance(rule, dict) else None
            if name and name not in seen:
                label = str(((nodes.get(node_id) or {}).get("input") or {}).get("label") or "").replace("*", "").strip()
                seen[name] = {"name": name, "label": label or name.replace("_", " ").capitalize(), "type": "text", "screen": screen.get("name", "")}
    return list(seen.values())


def apply_labels(entities: list[dict[str, Any]], labels: dict[str, Any]) -> list[dict[str, Any]]:
    """The names given in ProtoLab to the objects and their fields (the internal names do not change)."""
    renamed = []
    for entity in entities:
        own = labels.get(entity["name"]) if isinstance(labels, dict) else None
        if not isinstance(own, dict):
            renamed.append(entity)
            continue
        fields = own.get("fields") if isinstance(own.get("fields"), dict) else {}
        renamed.append({**entity, "label": own.get("label") or entity["label"],
                        "fields": [{**field, "label": fields.get(field["name"]) or field["label"]} for field in entity["fields"]]})
    return renamed


# --- Figma variables (sent by the plugin) ----------------------------------------------------

def store_variables(project: dict[str, Any], payload: Any) -> int:
    """Keeps the variables joined to an export: {"variables": {"meta": {"variables", "variableCollections"}}}."""
    meta = ((payload or {}).get("variables") or {}).get("meta") if isinstance(payload, dict) and isinstance(payload.get("variables"), dict) else None
    if not isinstance(meta, dict):
        return 0
    stored = project.setdefault("figma_variables", {"variables": {}, "collections": {}})
    variables = meta.get("variables") if isinstance(meta.get("variables"), dict) else {}
    collections = meta.get("variableCollections") if isinstance(meta.get("variableCollections"), dict) else {}
    for key, value in variables.items():
        if isinstance(value, dict) and isinstance(value.get("valuesByMode"), dict):
            stored["variables"][str(key)] = {field: value.get(field) for field in ("id", "name", "resolvedType", "variableCollectionId", "valuesByMode")}
    for key, value in collections.items():
        if isinstance(value, dict):
            stored["collections"][str(key)] = {field: value.get(field) for field in ("id", "name", "modes", "defaultModeId")}
    return len(variables)


def _variable_value(value: Any) -> Any:
    from figma_reader import css_color

    if isinstance(value, dict):
        if value.get("type") == "VARIABLE_ALIAS" and value.get("id"):
            return {"var": str(value["id"])}
        if {"r", "g", "b"} <= set(value):
            return css_color(value)
        return None
    return value if isinstance(value, (bool, int, float, str)) else None


def variables_model(project: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """The variables for the player: value in each mode (colours as CSS, aliases kept), and collections."""
    stored = project.get("figma_variables") or {}
    variables = {
        key: {"name": str(value.get("name") or key), "type": value.get("resolvedType"), "collection": value.get("variableCollectionId"),
              "values": {str(mode): _variable_value(item) for mode, item in (value.get("valuesByMode") or {}).items()}}
        for key, value in (stored.get("variables") or {}).items()
    }
    collections = {
        key: {"name": str(value.get("name") or key), "default": value.get("defaultModeId"),
              "modes": [{"id": str(mode.get("modeId")), "name": str(mode.get("name") or "")} for mode in value.get("modes") or [] if isinstance(mode, dict)]}
        for key, value in (stored.get("collections") or {}).items()
    }
    return variables, collections
