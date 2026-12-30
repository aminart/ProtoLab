"""Tables of data read in the rows a designer drew one by one.

In a real mockup, the rows of a list are rarely identical: each one has its own layers, its own links, a
variable that hides it. Here each row keeps its drawing and becomes one record of a table; its texts become
the columns (« Lundi 4 janvier · 09:30 · Dr Morel » makes three). The player then draws the records: the
row of the mockup for those it shows, the row that resembles it most for those that are added.

A row whose texts are all Figma variables (« Nouvelle réservation ») is not a record: it is how what the
visitor makes is shown. Each time its variable is turned on, a record is added.

    behaviors["tables"][container id] = {"entity": …, "rows": [
        {"node", "record", "cells": {text id: [column, …]}, "values": {column: text}, "visible": variable | None, "inner": [variables]},
        {"node", "cells", "visible", "created": {column: variable}}]}
"""
from __future__ import annotations

import re
from typing import Any, Iterator

from ai_enrichment import slug
from context_reader import normalize
from data_import import EMAIL, _number
from drawn_fields import LABEL

SEPARATOR = re.compile(r"\s+[·•|]\s+")
GENERIC = re.compile(r"^(frame|group|groupe|container|conteneur|listes?|list|items?|content|contenu|auto layout|stack|wrapper|section|body|rows?|lignes?|tableau|table)\b")
MONTH = r"(janv|fevr|mars|avr|mai|juin|juil|aout|sept|oct|nov|dec)\w*"
KINDS: list[tuple[str, re.Pattern[str]]] = [
    ("date", re.compile(rf"^((lun|mar|mer|jeu|ven|sam|dim)\w* )?\d{{1,2}}(er)? {MONTH}( \d{{4}})?$|^\d{{1,2}} \d{{1,2}} \d{{2,4}}$|^(aujourd hui|hier|demain)$")),
    ("heure", re.compile(r"^\d{1,2} ?h ?(\d{2})?$|^\d{1,2} \d{2}$")),
    ("duree", re.compile(r"^\d+ ?(min|minutes?|h|heures?|jours?|semaines?|mois)$")),
    ("telephone", re.compile(r"^(\+\d+ )?\d{1,2}( \d{2}){4}$")),
    ("praticien", re.compile(r"^(dr|dre|pr|docteur|professeur) ")),
    ("statut", re.compile(r"^(confirme|annule|termine|valide|refuse|paye|impaye|en (attente|cours|retard|salle|consultation)|a venir|a faire|nouveau|livre|expedie|"
                          r"disponible|indisponible|complet|ouvert|ferme|actif|inactif|brouillon|publie|urgent|arrive|absent|attendu|a (appeler|confirmer|valider|payer)|creneaux? disponibles?|installe)e?s?$")),
    ("specialite", re.compile(r"^(\w+(logie|iatrie)|(medecine|chirurgie|dermato|kine|soins)\b.*)$")),
    ("numero", re.compile(r"^(n )?\d{1,4}$")),
    ("format", re.compile(r"^(pdf|docx?|xlsx?|png|jpe?g|csv|zip)$")),
    ("lieu", re.compile(r"\b(batiment|salle|rue|avenue|boulevard|etage|niveau|cabinet|box)\b")),
]
PERSON = re.compile(r"^(M\. |Mme )?[A-ZÉÈ][\w’'-]+( [A-ZÉÈ][\w’'-]+)?$")
DAY = KINDS[0][1]
LABELS = {"detail": "Détail", "duree": "Durée", "telephone": "Téléphone", "praticien": "Praticien", "statut": "Statut", "specialite": "Spécialité", "numero": "Numéro", "email": "E-mail"}


def _walk(node: dict[str, Any] | None) -> Iterator[dict[str, Any]]:
    if not node:
        return
    yield node
    for child in node.get("children") or []:
        yield from _walk(child)


def _plain(value: Any) -> str:
    return " ".join(str(value or "").split())


def _clicks(node: dict[str, Any]) -> bool:
    return bool(node.get("nav") or any(item.get("trigger") == "click" for item in node.get("reactions") or []))


def _targets(node: dict[str, Any]) -> tuple[str, ...]:
    """Where a row and what it holds lead."""
    found = []
    for item in _walk(node):
        nav = item.get("nav") or {}
        screens = [nav.get("screen")] + [action.get("screen") for reaction in item.get("reactions") or [] for action in reaction.get("actions") or []]
        found += [screen for screen in screens if screen and screen not in found]
    return tuple(found)


def _visible(node: dict[str, Any]) -> str | None:
    return (node.get("vars") or {}).get("visible")


def is_menu(items: list[dict[str, Any]]) -> bool:
    """Each element leads somewhere else: a menu, not data."""
    targets = {found for item in items if (found := _targets(item))}
    return len(targets) > 1


def _columns(row: dict[str, Any]) -> list[dict[str, Any]]:
    """The texts a row shows at once, cut at « · »: neither its buttons nor what opens under it."""
    found: list[dict[str, Any]] = []

    def visit(node: dict[str, Any]) -> None:
        if node is not row and (_clicks(node) or _visible(node) or node.get("role") in ("input", "checkbox", "slider", "upload", "button")):
            return
        if node.get("type") == "text":
            text, style = _plain(node.get("text")), node.get("style") or {}
            look = (style.get("fontSize"), style.get("fontWeight"))
            variable = (node.get("vars") or {}).get("text")
            for piece in [text] if variable else SEPARATOR.split(text):
                if re.search(r"\w", piece):
                    found.append({"node": node["id"], "text": piece, "look": look, "variable": variable})
        for child in node.get("children") or []:
            visit(child)

    visit(row)
    return found


def _kind(values: list[str]) -> str | None:
    if all(EMAIL.match(value) for value in values):
        return "email"
    if all(re.search(r"[€$£]", value) and _number(value) is not None for value in values):
        return "montant"
    found = next((name for name, pattern in KINDS if all(pattern.search(normalize(value)) for value in values)), None)
    status = next(pattern for name, pattern in KINDS if name == "statut")
    if not found and len(values) > 2 and sum(bool(status.search(normalize(value))) for value in values) * 2 > len(values):
        return "statut"
    return found or ("nom" if all(PERSON.match(value) for value in values) else None)


def _names(columns: list[list[str]], known: list[str | None]) -> list[str]:
    names: list[str] = []
    for index, values in enumerate(columns):
        name = known[index] or _kind(values)
        if not name:
            name = "nom" if index == 0 else "description" if sum(map(len, values)) / len(values) > 32 else "detail"
        base, count = name, 2
        while name in names:
            name, count = f"{base}_{count}", count + 1
        names.append(name)
    return names


def _holds_rows(node: dict[str, Any]) -> bool:
    """A section around its own rows, not a row."""
    for item in _walk(node):
        looks = [tuple(column["look"] for column in _columns(child)) for child in item.get("children") or [] if child.get("type") == "box"]
        if any(len(look) >= 2 and looks.count(look) >= 2 for look in looks):
            return True
    return False


def _is_data(rows: list[dict[str, Any]], columns: list[list[str]]) -> bool:
    """Not the steps of a journey, nor figures and their captions, nor « E-mail : … », « Téléphone : … »."""
    if len(columns) < 2 or all(len(set(values)) <= 1 for values in columns) and len(rows) > 1:
        return False
    if is_menu(rows) or any(_holds_rows(row) for row in rows):
        return False
    if len(columns) == 2:
        if any(all(_number(value) is not None for value in values) for values in columns):
            return False
        if all(LABEL.search(normalize(value)) for value in columns[0]):
            return False
    return True


def find(screen: dict[str, Any], variables: dict[str, Any]) -> list[dict[str, Any]]:
    """The tables of a screen: their container, their columns, their rows."""
    taken = set((screen.get("behaviors") or {}).get("lists") or {})
    tables: list[dict[str, Any]] = []

    def visit(node: dict[str, Any]) -> None:
        if node["id"] in taken or node.get("role") in ("input", "checkbox"):
            return
        groups: dict[Any, list[tuple[dict[str, Any], list[dict[str, Any]]]]] = {}
        for child in node.get("children") or []:
            if child.get("type") == "box" and child.get("role") not in ("input", "checkbox", "slider", "upload") and not child.get("layout_hidden"):
                columns = _columns(child)
                groups.setdefault(tuple(column["look"] for column in columns), []).append((child, columns))
        for group in sorted(groups.values(), key=len, reverse=True):
            table = _table(node, group, variables)
            if table:
                tables.append(table)
                return
        for child in node.get("children") or []:
            visit(child)

    if screen.get("root"):
        visit(screen["root"])
    return tables


def _table(container: dict[str, Any], group: list[tuple[dict[str, Any], list[dict[str, Any]]]], variables: dict[str, Any]) -> dict[str, Any] | None:
    if len(group) < 2:
        return None
    drawn = [(row, columns) for row, columns in group if not any(column["variable"] for column in columns)]
    made = [(row, columns) for row, columns in group if _visible(row) and sum(bool(column["variable"]) for column in columns) >= 2]
    if not drawn or len(drawn) + len(made) != len(group) or len(made) > 1:
        return None
    values = [[column["text"] for column in row] for row in zip(*(columns for _, columns in drawn))]
    if not _is_data([row for row, _ in drawn], values):
        return None
    # A variable names its column better than any guess: « rdv/motif ».
    known = [slug(str((variables.get(column["variable"]) or {}).get("name") or "").split("/")[-1]) or None if column["variable"] else None for column in made[0][1]] if made else [None] * len(values)
    names = _names(values, known)

    def cells(columns: list[dict[str, Any]]) -> dict[str, list[str]]:
        found: dict[str, list[str]] = {}
        for name, column in zip(names, columns):
            found.setdefault(column["node"], []).append(name)
        return found

    rows: list[dict[str, Any]] = []
    for row, columns in group:
        entry: dict[str, Any] = {"node": row["id"], "cells": cells(columns), "visible": _visible(row)}
        if made and row is made[0][0]:
            entry["created"] = {name: column["variable"] for name, column in zip(names, columns) if column["variable"]}
        entry["values"] = {name: column["text"] for name, column in zip(names, columns)}
        entry["inner"] = sorted({found for item in _walk(row) if item is not row and (found := _visible(item))})
        rows.append(entry)
    return {"container": container, "names": names, "rows": rows}


def _set_on(screen: dict[str, Any]) -> set[str]:
    """The variables the clicks of a screen change."""
    found: set[str] = set()

    def read(actions: list[dict[str, Any]]) -> None:
        for action in actions or []:
            if action.get("kind") == "setvar":
                found.add(action.get("variable"))
            for block in action.get("blocks") or []:
                read(block.get("actions") or [])

    for node in _walk(screen.get("root")):
        for reaction in node.get("reactions") or []:
            read(reaction.get("actions") or [])
    return found


def apply(screens: list[dict[str, Any]], variables: dict[str, Any], taken: set[str]) -> tuple[list[dict[str, Any]], dict[str, list[dict[str, Any]]], list[str]]:
    """Adds the tables to the behaviours of the screens. Returns their objects, their records, and the variables
    that say what became of a row (cancelled, booked), which last as long as the data."""
    entities: dict[str, dict[str, Any]] = {}
    records: dict[str, list[dict[str, Any]]] = {}
    lasting: list[str] = []
    for screen in screens:
        here = _set_on(screen) if screen.get("root") else set()
        for table in find(screen, variables):
            own = str(table["container"].get("name") or "")
            choices = [screen["name"], f"{screen['name']} {own}"] if GENERIC.match(normalize(own)) or DAY.match(normalize(own)) else [own, f"{screen['name']} {own}"]
            drawn = [row["values"] for row in table["rows"] if "created" not in row]
            name = label = ""
            for choice in choices:
                name, label = slug(choice)[:40].strip("_"), _plain(choice)[:60]
                same = name in entities and [field["name"] for field in entities[name]["fields"]] == table["names"]
                # The same rows on another screen: one table shown twice.
                if name and name not in taken and (name not in entities or same and any(_same(row, record) for row in drawn for record in records[name])):
                    break
            else:
                continue
            entities.setdefault(name, {"name": name, "label": label[:1].upper() + label[1:], "from_figma": True, "fields": [
                {"name": field, "label": _label(field), "type": "text"} for field in table["names"]]})
            kept = records.setdefault(name, [])
            for row in table["rows"]:
                if "created" in row:
                    lasting += [row["visible"], *row["created"].values()]
                    continue
                record = next((item for item in kept if _same(row["values"], item)), None)
                if record is None:
                    record = {"id": f"{name}_{len(kept) + 1}", **row["values"]}
                    kept.append(record)
                row["record"] = record["id"]
                # A filter is set on the screen of the table; what happened to a row, from another one.
                if row["visible"] and row["visible"] not in here:
                    lasting.append(row["visible"])
            screen.setdefault("behaviors", {}).setdefault("tables", {})[table["container"]["id"]] = {"entity": name, "rows": table["rows"]}
    return list(entities.values()), records, list(dict.fromkeys(lasting))


def _label(field: str) -> str:
    """« detail_2 » → « Détail 2 »."""
    base, _, count = field.rpartition("_")
    if base in LABELS and count.isdigit():
        return f"{LABELS[base]} {count}"
    return LABELS.get(field, field.replace("_", " ").capitalize())


def in_order(entities: list[dict[str, Any]], screens: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The tables in the order of the screens, whether edited or not: one does not move when it is changed."""
    seen = [table["entity"] for screen in screens for table in ((screen.get("behaviors") or {}).get("tables") or {}).values()]
    places = {name: index for index, name in reversed(list(enumerate(seen)))}
    return sorted(entities, key=lambda entity: places.get(entity["name"], -1))


def _same(values: dict[str, str], record: dict[str, Any]) -> bool:
    return all(record.get(name) == value for name, value in values.items())


def follow_text(project: dict[str, Any], model: dict[str, Any], screen_id: str, node_id: str, text: str) -> None:
    """A text of a row changed on the screen: the table, once edited in ProtoLab, says the same."""
    seed = (project.get("analysis") or {}).get("seed") or {}
    screen = next((item for item in model["screens"] if item["id"] == screen_id), None) or {}
    for table in ((screen.get("behaviors") or {}).get("tables") or {}).values():
        for row in table["rows"]:
            record = next((item for item in seed.get(table["entity"]) or [] if item["id"] == row.get("record")), None)
            columns = row["cells"].get(node_id)
            if record and columns:
                pieces = SEPARATOR.split(_plain(text)) if len(columns) > 1 else [_plain(text)]
                if len(pieces) == len(columns):
                    record.update(zip(columns, pieces))
