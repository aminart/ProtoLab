"""What the rest of the mockup says of its data: read in the drawing, without a model nor names to follow.

- « Prochain rendez-vous », « Dernière commande »: a card drawn for one record shows the next one, or the
  last one, whatever is booked or cancelled meanwhile;
- « 3 résultats », « 2 rendez-vous à venir » count what is really there;
- a field « Rechercher », the chips « Tous · Pneumologie · Pédiatrie », a « Trier par » and the headings of
  a table act on the list beside them.

    behaviors["digests"][card id] = {"entity", "which": "next" | "last", "instead": id of the card shown when there is none}
    behaviors["queries"][list id] = {"search", "chips": {"field", "options": [{"node", "value"}], "active"}, "sorter", "headers": {text id: column}}

What is set by hand in ProtoLab is never replaced.
"""
from __future__ import annotations

import re
from typing import Any, Iterator

from context_reader import normalize
from data_import import _number
from drawn_tables import DAY

NEXT = re.compile(r"\b(prochaine?s?|a venir|suivante?s?|next|upcoming)\b")
LAST = re.compile(r"\b(derniere?s?|recente?s?|last|latest)\b")
SEARCH = re.compile(r"\b(recherche[rz]?|cherche[rz]?|search|trouve[rz]?|filtre[rz]?)\b")
SORT = re.compile(r"^(trier|tri|trie|classer|sort)\b")
ALL = re.compile(r"^(tou(s|tes|t|te)|all)\b")
COUNT = re.compile(r"^(\D{0,30}?)(\d{1,3})\s+([^\W\d_].{2,40})$")
RESULTS = re.compile(r"^(resultats?|elements?|lignes?|results?)\b")
TIME = re.compile(r"^\d{1,2} ?[:h] ?(\d{2})?$")
LITTLE = {"de", "des", "du", "la", "le", "les", "a", "au", "aux", "en", "et", "mes", "vos", "votre", "mon", "ma", "d", "l"}


def _walk(node: dict[str, Any] | None) -> Iterator[dict[str, Any]]:
    if not node:
        return
    yield node
    for child in node.get("children") or []:
        yield from _walk(child)


def _plain(value: Any) -> str:
    return " ".join(str(value or "").split())


def _texts(node: dict[str, Any]) -> list[dict[str, Any]]:
    return [item for item in _walk(node) if item.get("type") == "text" and _plain(item.get("text"))]


def _acts(node: dict[str, Any], behaviors: dict[str, Any]) -> bool:
    return bool(node.get("nav") or node.get("reactions") or (node.get("change") or {}).get("click") or node["id"] in (behaviors.get("actions") or {}))


def _root_of(word: str) -> str:
    """« Pneumologies » and « pneumologie », « terminées » and « terminé »."""
    return re.sub(r"e*s?$", "", word) if len(word) > 3 else word


def _same(one: str, other: str) -> bool:
    return [_root_of(word) for word in normalize(one).split()] == [_root_of(word) for word in normalize(other).split()]


def _words(text: str) -> set[str]:
    return {_root_of(word) for word in normalize(text).split() if word not in LITTLE and len(word) > 1}


class Source:
    """A list or a table of the prototype, where it is drawn, and its records."""

    def __init__(self, screen: dict[str, Any], container: dict[str, Any], entity: dict[str, Any], records: list[dict[str, Any]],
                 columns: list[list[str]], visible: dict[str, str | None], inside: set[str]) -> None:
        self.screen, self.container, self.entity, self.records = screen, container, entity, records
        self.columns, self.visible, self.inside = columns, visible, inside

    @property
    def name(self) -> str:
        return self.entity["name"]


def _sources(screens: list[dict[str, Any]], entities: list[dict[str, Any]], seed: dict[str, list[dict[str, Any]]]) -> list[Source]:
    known = {entity["name"]: entity for entity in entities}
    found = []
    for screen in screens:
        nodes = {node["id"]: node for node in _walk(screen.get("root"))}
        behaviors = screen.get("behaviors") or {}
        for kind in ("tables", "lists"):
            for container_id, item in (behaviors.get(kind) or {}).items():
                container, entity = nodes.get(container_id), known.get(item.get("entity"))
                if not container or not entity:
                    continue
                if kind == "tables":
                    drawn = [row for row in item["rows"] if row.get("record")]
                    columns = list((drawn[0]["cells"] if drawn else {}).values())
                    visible = {row["record"]: row.get("visible") for row in drawn}
                    inside = {node["id"] for row in item["rows"] for node in _walk(nodes.get(row["node"]))}
                else:
                    template = nodes.get(item.get("template") or "")
                    columns = [[item["fields"][text["id"]]] for text in _texts(template or {"id": "", "children": []}) if (item.get("fields") or {}).get(text["id"])]
                    visible = {}
                    inside = {node["id"] for row in item.get("items") or [] for node in _walk(nodes.get(row))}
                found.append(Source(screen, container, entity, seed.get(entity["name"]) or [], columns, visible, inside))
    return found


# --- « Prochain rendez-vous » -----------------------------------------------------------------------


def _shows(text: str, value: str) -> bool:
    return len(value) >= 3 and _number(value) is None and bool(re.search(rf"(?<!\w){re.escape(value)}(?!\w)", text))


def _read(texts: list[dict[str, Any]], record: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """The texts that say something of a record: which columns, and which part of the text."""
    found: dict[str, dict[str, Any]] = {}
    row = {name: _plain(value) for name, value in record.items() if name != "id" and isinstance(value, str) and _plain(value)}
    for node in texts:
        text = _plain(node.get("text"))
        whole = next((field for field, value in row.items() if value == text), None)
        if whole:
            found[node["id"]] = {"field": whole}
            continue
        parts = [{"field": field, "part": value} for field, value in sorted(row.items(), key=lambda item: -len(item[1]))
                 if _shows(text, value) or TIME.match(value) and re.search(rf"(?<!\d){re.escape(value)}(?!\d)", text)]
        # « Dr Morel » is not said twice by « Dr Morel ».
        kept: list[dict[str, str]] = []
        for part in parts:
            if not any(part["part"] in other["part"] for other in kept):
                kept.append(part)
        if kept:
            found[node["id"]] = {**kept[0], **({"parts": kept[1:]} if len(kept) > 1 else {})}
    return found


def _is_card(node: dict[str, Any]) -> bool:
    style = node.get("style") or {}
    return any(style.get(key) not in (None, "", "none", "transparent") for key in ("background", "backgroundColor", "border", "boxShadow", "borderRadius"))


def _digests(screens: list[dict[str, Any]], sources: list[Source], lasting: list[str], own: dict[str, dict[str, Any]]) -> None:
    for screen in screens:
        if not screen.get("root"):
            continue
        behaviors = screen["behaviors"] = screen.get("behaviors") or {}
        parents = {child["id"]: node for node in _walk(screen["root"]) for child in node.get("children") or []}
        taken = set().union(*(source.inside for source in sources if source.screen is screen)) if sources else set()
        others = [source for source in sources if source.screen is not screen and source.records]
        for title in _texts(screen["root"]):
            said = normalize(title.get("text") or "")
            which = "next" if NEXT.search(said) else "last" if LAST.search(said) else None
            if not which or len(said) > 48 or title["id"] in taken:
                continue
            around, best = parents.get(title["id"]), None
            while around and around is not screen["root"] and len(_texts(around)) <= 14:
                texts = [text for text in _texts(around) if text is not title and text["id"] not in taken and not (text.get("vars") or {}).get("text")
                         and text["id"] not in own.get(screen["id"], {}) and not (behaviors.get("bindings") or {}).get(text["id"])]
                choices = []
                for source in others:
                    for record in source.records:
                        found = _read(texts, record)
                        fields = {part["field"] for item in found.values() for part in [item, *item.get("parts", [])]}
                        dated = any(DAY.match(normalize(str(record[field]))) or re.match(r"\d{4}-\d{2}-\d{2}", str(record[field])) for field in fields)
                        if len(fields) >= 2 and (dated or len(fields) >= 3):
                            alike = len(_words(said) & _words(source.entity["label"]))
                            # A list « Terminés ou annulés » does not hold the next one.
                            later = bool(NEXT.search(normalize(source.entity["label"]))) and which == "next"
                            choices.append(((len(fields), later, alike), source, found))
                if choices:
                    best = max(choices, key=lambda choice: choice[0])
                    break
                around = parents.get(around["id"])
            if not best:
                continue
            _, source, found = best
            card, node = around, around
            while node and node is not screen["root"]:
                if (node.get("vars") or {}).get("visible") in {variable for variable in source.visible.values() if variable} or _is_card(node) and card is around:
                    card = node
                    if (node.get("vars") or {}).get("visible"):
                        break
                node = parents.get(node["id"])
            if any(card["id"] == other for other in behaviors.get("digests") or {}):
                continue
            digest: dict[str, Any] = {"entity": source.name, "which": which}
            shown_by = (card.get("vars") or {}).get("visible")
            if shown_by:
                # « Suivre vos rendez-vous », drawn for when there is none left.
                instead = next((child["id"] for child in (parents.get(card["id"]) or {}).get("children") or []
                                if (variable := (child.get("vars") or {}).get("visible")) and variable != shown_by and variable in lasting), None)
                if instead:
                    digest["instead"] = instead
            behaviors.setdefault("digests", {})[card["id"]] = digest
            behaviors.setdefault("bindings", {}).update({node_id: {"entity": source.name, "digest": card["id"], **item} for node_id, item in found.items()})


# --- « 3 résultats » ---------------------------------------------------------------------------------


def _counts(screens: list[dict[str, Any]], sources: list[Source], hidden: set[str]) -> None:
    for screen in screens:
        behaviors = screen.get("behaviors") or {}
        taken = set().union(*(source.inside for source in sources if source.screen is screen)) if sources else set()
        for node in _texts(screen.get("root") or {"id": "", "children": []}):
            match = COUNT.match(_plain(node.get("text")))
            if not match or node["id"] in taken or node["id"] in (behaviors.get("bindings") or {}) or (node.get("vars") or {}).get("text"):
                continue
            noun = _words(match[3])
            for source in sorted(sources, key=lambda item: item.screen is not screen):
                here = source.screen is screen
                drawn = sum(source.visible.get(record["id"]) not in hidden for record in source.records)
                label = _words(source.entity["label"])
                named = label.union(*(_words(field["label"]) for field in source.entity["fields"]))
                fits = RESULTS.match(normalize(match[3])) or bool(noun & named) if here else bool(label) and label <= noun
                if drawn != int(match[2]) or drawn < 1 or not fits:
                    continue
                behaviors.setdefault("bindings", {})[node["id"]] = {"entity": source.name, "field": "", "aggregate": "count", "part": match[2], "live": True,
                                                                    **({"shown": source.container["id"]} if here else {})}
                screen["behaviors"] = behaviors
                break


# --- Search, chips, order ----------------------------------------------------------------------------


def _look(node: dict[str, Any]) -> tuple[Any, ...]:
    text = next(iter(_texts(node)), {})
    return tuple((item.get("style") or {}).get(key) for item in (node, text) for key in ("background", "backgroundColor", "border", "boxShadow", "color", "fontWeight"))


def _chips(source: Source, behaviors: dict[str, Any], used: set[str]) -> dict[str, Any] | None:
    """« Tous · Pneumologie · Pédiatrie »: side by side, the values of one column of the list."""
    values = {field["name"]: [_plain(record.get(field["name"])) for record in source.records if _plain(record.get(field["name"]))] for field in source.entity["fields"]}
    for row in _walk(source.screen["root"]):
        options = [child for child in row.get("children") or [] if len(_texts(child)) == 1 and child["id"] not in used]
        if row["id"] in source.inside or len(options) < 2 or len(options) != sum(bool(_texts(child)) for child in row.get("children") or []):
            continue
        if any(item["id"] in source.inside or _acts(item, behaviors) or item.get("role") in ("input", "checkbox", "slider", "upload") for child in options for item in _walk(child)):
            continue
        labels = [re.sub(r"\s*\(?\d+\)?$", "", _plain(_texts(child)[0]["text"])) for child in options]
        if any(not label or len(label) > 32 for label in labels):
            continue
        whole = [bool(ALL.match(normalize(label))) for label in labels]
        for field, found in values.items():
            matched = [next((value for value in found if _same(value, label)), None) for label in labels]
            count = sum(value is not None for value in matched)
            if not (count >= 2 or count and any(whole)) or count + sum(whole) < len(labels) / 2:
                continue
            looks = [_look(child) for child in options]
            odd = next((child["id"] for child, look in zip(options, looks) if looks.count(look) == 1 and len(looks) > 2), None)
            active = odd or next((child["id"] for child, every in zip(options, whole) if every), None)
            return {"field": field, "active": active,
                    "options": [{"node": child["id"], "value": None if every else value or label} for child, every, value, label in zip(options, whole, matched, labels)]}
    return None


def _sorter(source: Source, behaviors: dict[str, Any], parents: dict[str, dict[str, Any]]) -> str | None:
    for text in _texts(source.screen["root"]):
        if not SORT.match(normalize(text["text"])) or len(_plain(text["text"])) > 40 or text["id"] in source.inside:
            continue
        around = parents.get(text["id"])
        holder = around if around and around is not source.screen["root"] and len(_texts(around)) <= 3 and not any(node["id"] == source.container["id"] for node in _walk(around)) else None
        if holder and not any(_acts(node, behaviors) for node in _walk(holder)):
            return holder["id"]
    return None


def _headers(source: Source, behaviors: dict[str, Any], parents: dict[str, dict[str, Any]]) -> dict[str, str]:
    """The headings above the columns, in the list or just before it."""
    if len(source.columns) < 3:
        return {}
    beside = (parents.get(source.container["id"]) or {}).get("children") or []
    before = beside[:next((index for index, item in enumerate(beside) if item["id"] == source.container["id"]), 0)][-1:]
    own = source.container.get("children") or []
    above = own[:next((index for index, item in enumerate(own) if item["id"] in source.inside), 0)]
    for row in [*reversed(above), *before]:
        texts = _texts(row)
        if row["id"] in source.inside or len(texts) != len(source.columns) or any(re.search(r"\d", text["text"]) or len(_plain(text["text"])) > 28 for text in texts):
            continue
        if not any(_acts(node, behaviors) for node in _walk(row)):
            return {text["id"]: columns[0] for text, columns in zip(texts, source.columns)}
    return {}


def _queries(sources: list[Source], own: dict[str, dict[str, Any]]) -> None:
    used: dict[str, set[str]] = {}
    for source in sources:
        screen = source.screen
        behaviors = screen["behaviors"]
        nodes = {node["id"]: node for node in _walk(screen["root"])}
        parents = {child["id"]: node for node in nodes.values() for child in node.get("children") or []}
        found: dict[str, Any] = {}
        listing = (behaviors.get("lists") or {}).get(source.container["id"]) or {}
        search = next((node for node in nodes.values() if node.get("role") == "input" and node["id"] not in source.inside
                       and SEARCH.search(normalize(f"{(node.get('input') or {}).get('label') or ''} {(node.get('input') or {}).get('placeholder') or ''} {node.get('name') or ''}"))), None)
        if search and not listing.get("search") and len(source.records) > 1:
            found["search"] = search["id"]
            rule = (behaviors.get("fields") or {}).get(search["id"])
            if isinstance(rule, dict) and search["id"] not in own.get(screen["id"], {}):
                rule["required"] = False
        taken = used.setdefault(screen["id"], set())
        if not listing.get("filters") and (chips := _chips(source, behaviors, taken)):
            found["chips"] = chips
            taken.update(option["node"] for option in chips["options"])
        if len(source.records) > 1:
            sorter = _sorter(source, behaviors, parents)
            if sorter and sorter not in taken:
                found["sorter"] = sorter
                taken.add(sorter)
            headers = _headers(source, behaviors, parents)
            if headers:
                found["headers"] = headers
                # What the designer calls the column says more than « Nom 2 ».
                said = {column: _plain(nodes[text]["text"]) for text, column in headers.items()}
                if source.entity.get("from_figma"):
                    for field in source.entity["fields"]:
                        field["label"] = said.get(field["name"], field["label"])
        if found:
            queries = behaviors.setdefault("queries", {})
            queries[source.container["id"]] = {**found, **(queries.get(source.container["id"]) or {})}


def apply(screens: list[dict[str, Any]], entities: list[dict[str, Any]], seed: dict[str, list[dict[str, Any]]], lasting: list[str],
          variables: dict[str, Any], behaviors: dict[str, Any]) -> None:
    """`behaviors`: those set by hand, by screen."""
    own = {screen_id: {node_id for kind in ("bindings", "fields", "actions") for node_id in (item.get(kind) or {})} for screen_id, item in behaviors.items() if isinstance(item, dict)}
    sources = _sources([screen for screen in screens if screen.get("root")], entities, seed)
    hidden = {name for name in lasting if not next(iter((variables.get(name) or {}).get("values", {"": True}).values()), True)}
    _digests(screens, sources, lasting, own)
    _queries(sources, own)
    _counts(screens, sources, hidden)
