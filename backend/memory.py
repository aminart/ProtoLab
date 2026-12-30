"""La mémoire du prototype : ce qu'on saisit, choisit ou ajoute se retrouve sur les écrans suivants.

Lu dans les maquettes, sans modèle IA ni convention de nommage :
- « Bonjour Camille » suit le prénom saisi, une ligne « E-mail / camille@exemple.fr » l'e-mail saisi ;
- « Ajouter au panier » ajoute l'article à la liste de l'écran « Panier » : ses lignes, son total,
  son nombre d'articles et ses boutons « Supprimer », « + » et « – » suivent. De même pour les favoris ;
- « Panier vide » est l'état vide de « Panier », « Connexion erreur » l'état d'erreur de « Connexion ».

Ce qui est réglé à la main dans ProtoLab n'est jamais remplacé.
"""
from __future__ import annotations

import re
from typing import Any, Iterator

from context_reader import normalize
from data_import import _number

FORM = "saisie"
CART = re.compile(r"\b(panier|cart|basket|shopping bag|mon sac)\b")
FAVOURITES = re.compile(r"\b(favoris?|favou?rites?|wishlist|liste d envies|coups? de coeur)\b")
ADD = re.compile(r"^(ajouter|ajoute|add)\b")
REMOVE = re.compile(r"\b(supprimer|retirer|enlever|remove|delete|trash|corbeille|poubelle)\b")
MORE = re.compile(r"\b(plus|add|increase|increment|augmenter)\b")
LESS = re.compile(r"\b(moins|minus|remove|decrease|decrement|diminuer|subtract)\b")
QUANTITY = re.compile(r"\b(quantite|qte|qty|quantity|nombre|nb)\b")
PRICE = re.compile(r"\d[\d\s\u00a0\u202f]*(?:[.,]\d{1,2})?\s*[€$£]")
DONE = re.compile(r"\b(confirm\w*|merci|succes|success|validee|terminee|thank you|thanks)\b")
COUNTED = re.compile(r"\b(articles?|produits?|elements?|items?|favoris?)\b")
GREETING = re.compile(r"^(?:bonjour|bonsoir|salut|bienvenue|hello|hi|welcome)[\s,]+([^\W\d_][\w’'-]+)(?=\s*[!,.👋]|\s*$)", re.IGNORECASE)
FIRST_NAME = re.compile(r"\b(prenom|first name|firstname)\b")
FULL_NAME = re.compile(r"\b(nom complet|nom et prenom|prenom et nom|full name|votre nom|nom)\b")
# What a field shows to say what to type is not a value: « Votre e-mail », « Rechercher ».
PROMPT = re.compile(r"^(votre|vos|ex|exemple|saisir|saisissez|entrer|entrez|rechercher|recherche|choisir|choisissez|selectionner|selectionnez|indiquez|"
                    r"ecrire|ecrivez|your|enter|search|select|choose|type|nom|prenom|e ?mail|adresse|telephone|mot de passe|password|date|montant|message|optionnel|facultatif)\b")

STATE_WORDS = {
    "empty": re.compile(r"\b(vide|empty|aucune?|sans)\b"),
    "error": re.compile(r"\b(erreurs?|error|echec|incorrecte?|invalide|refusee?)\b"),
    "loading": re.compile(r"\b(chargement|loading|skeleton|squelette)\b"),
}
FILLER = re.compile(r"\b(etat|state|ecran|screen|page|avec|resultats?|articles?|elements?|mot de passe|identifiants?|saisie|en|de|du|des|d|l|la|le|les)\b")


def _walk(node: dict[str, Any] | None) -> Iterator[dict[str, Any]]:
    if not node:
        return
    yield node
    for child in node.get("children") or []:
        yield from _walk(child)


def _texts(node: dict[str, Any]) -> list[dict[str, Any]]:
    return [item for item in _walk(node) if item.get("type") == "text"]


def _plain(value: Any) -> str:
    return " ".join(str(value or "").split())


def _said(node: dict[str, Any]) -> str:
    return _plain(" ".join(str(text.get("text") or "") for text in _texts(node)))


def _behaviors(screen: dict[str, Any], kind: str) -> dict[str, Any]:
    return (screen.setdefault("behaviors", {})).setdefault(kind, {})


def _clean(screen: dict[str, Any]) -> None:
    screen["behaviors"] = {kind: value for kind, value in (screen.get("behaviors") or {}).items() if value}


def _clicks(node: dict[str, Any], screen: dict[str, Any]) -> bool:
    return bool(node.get("nav") or node.get("reactions") or (node.get("change") or {}).get("click")
                or node["id"] in ((screen.get("behaviors") or {}).get("actions") or {}))


def _free_texts(screen: dict[str, Any], clickable: bool = False) -> list[tuple[dict[str, Any], list[dict[str, Any]]]]:
    """The texts of a screen nobody drives yet, with the layers around them (the nearest first): neither in a
    list, nor in a field; nor, unless asked, in something one clicks."""
    behaviors = screen.get("behaviors") or {}
    found = []

    def visit(node: dict[str, Any], around: list[dict[str, Any]]) -> None:
        if node["id"] in (behaviors.get("lists") or {}) or node.get("role") in ("input", "checkbox", "slider", "upload"):
            return
        if not clickable and around and (node.get("role") == "button" or _clicks(node, screen)):
            return
        if node.get("type") == "text" and node["id"] not in (behaviors.get("bindings") or {}) and not (node.get("vars") or {}).get("text"):
            found.append((node, around))
        for child in node.get("children") or []:
            visit(child, [node, *around])

    if screen.get("root"):
        visit(screen["root"], [])
    return found


# --- States of a screen, by their names -------------------------------------------------------------


def pair_states(screens: list[dict[str, Any]]) -> None:
    """« Panier vide » and « Panier » side by side in Figma, without a plan: one is a state of the other."""
    if any(screen.get("state_of") or screen.get("states") for screen in screens):
        return
    names: dict[str, list[dict[str, Any]]] = {}
    for screen in screens:
        names.setdefault(_bare(normalize(screen["name"])), []).append(screen)
    for screen in screens:
        name = normalize(screen["name"])
        kind = next((kind for kind, words in STATE_WORDS.items() if words.search(name)), None)
        if not kind or not screen.get("root"):
            continue
        base = _bare(STATE_WORDS[kind].sub(" ", name))
        owners = [item for item in names.get(base, []) if item["id"] != screen["id"] and item.get("root") and not item.get("state_of")]
        if base and len(owners) == 1:
            screen["state_of"] = owners[0]["id"]
            owners[0].setdefault("states", []).append({"id": screen["id"], "name": screen["name"], "scenario": kind})


def _bare(name: str) -> str:
    return " ".join(FILLER.sub(" ", name).split())


# --- What was typed ----------------------------------------------------------------------------------


def bind_typed(screens: list[dict[str, Any]]) -> None:
    """The texts drawn with the value of a field follow what is typed in it."""
    fields: dict[str, dict[str, Any]] = {}
    holders: dict[str, set[str]] = {}
    for screen in screens:
        nodes = {node["id"]: node for node in _walk(screen.get("root"))}
        for node_id, rule in ((screen.get("behaviors") or {}).get("fields") or {}).items():
            node = nodes.get(node_id)
            name = rule.get("field") if isinstance(rule, dict) else None
            if not node or not name:
                continue
            info = node.get("input") or {}
            label = normalize(str(info.get("label") or "").replace("*", " "))
            words = " ".join(part for part in (label, normalize(node.get("name") or ""), name.replace("_", " ")) if part)
            if re.search(r"\b(mot de passe|password|mdp)\b", words):
                continue
            sample = _plain(info.get("placeholder"))
            known = fields.setdefault(name, {"label": "", "words": "", "sample": ""})
            known["label"] = known["label"] or label
            known["words"] = f"{known['words']} {words}".strip()
            if len(sample) >= 3 and sample != _plain(info.get("label")) and not PROMPT.match(normalize(sample)) and normalize(sample) not in words:
                known["sample"] = known["sample"] or sample
            holders.setdefault(name, set()).add(screen["id"])
    if not fields:
        return
    first = next((name for name, item in fields.items() if FIRST_NAME.search(item["words"])), None)
    full = next((name for name, item in fields.items() if name != first and FULL_NAME.search(item["words"])), None)

    for screen in screens:
        if not screen.get("root"):
            continue
        found: dict[str, dict[str, Any]] = {}
        for node, around in _free_texts(screen):
            text = _plain(node.get("text"))
            greeting = GREETING.match(text)
            if greeting and (first or full):
                found[node["id"]] = {"entity": FORM, "field": first or full, "part": greeting[1], **({} if first else {"first": True})}
                continue
            pair = [child for child in (around[0].get("children") or []) if child.get("type") == "text"] if around else []
            title = normalize(str(pair[0].get("text") or "")) if len(pair) == 2 and pair[1] is node and len(around[0]["children"]) <= 3 else ""
            for name, item in fields.items():
                if screen["id"] in holders[name]:
                    continue
                if title and len(title) >= 3 and title == item["label"]:
                    found[node["id"]] = {"entity": FORM, "field": name}
                    break
                sample = item["sample"]
                if sample and _number(sample) is None and re.search(rf"(?<!\w){re.escape(sample)}(?!\w)", text):
                    found[node["id"]] = {"entity": FORM, "field": name, **({} if text == sample else {"part": sample})}
                    break
        if found:
            _behaviors(screen, "bindings").update(found)


# --- The basket, the favourites ----------------------------------------------------------------------


def own_list_name(screen_name: str) -> str | None:
    """The list of a screen « Panier » holds what was put in it, even when its layer is named as the catalogue."""
    name = normalize(screen_name)
    return "panier" if CART.search(name) else "favoris" if FAVOURITES.search(name) else None


def _rows(screen: dict[str, Any], listing: dict[str, Any]) -> tuple[list[dict[str, str]], list[dict[str, Any]]]:
    nodes = {node["id"]: node for node in _walk(screen["root"])}
    template = nodes.get(listing.get("template") or "")
    if not template:
        return [], []
    names = [(listing.get("fields") or {}).get(text["id"]) for text in _texts(template)]
    items = [nodes[item] for item in listing.get("items") or [] if item in nodes and len(_texts(nodes[item])) == len(names)]
    return [{name: _plain(text.get("text")) for name, text in zip(names, _texts(item)) if name} for item in items], items


def _photo(node: dict[str, Any]) -> dict[str, Any] | None:
    return next((item for item in _walk(node) if isinstance(item.get("image"), dict) and item["image"].get("ref")), None)


def _is_price(value: str) -> bool:
    return bool(PRICE.fullmatch(value))


def _columns(rows: list[dict[str, str]]) -> dict[str, list[str]]:
    return {name: [row.get(name, "") for row in rows] for name in (rows[0] if rows else {})}


def _quantity(columns: dict[str, list[str]]) -> str | None:
    small = [name for name, values in columns.items() if values and all(re.fullmatch(r"\d{1,2}", value) for value in values)]
    return next((name for name in small if QUANTITY.search(name.replace("_", " "))), small[0] if len(small) == 1 else None)


def _mapping(target: dict[str, list[str]], source: dict[str, list[str]], quantity: str | None) -> dict[str, str]:
    """Which column of the catalogue fills each column of the basket: the same values, else the same name, else
    a price for a price, and the first text for the first text."""
    found: dict[str, str] = {}
    left = [name for name in source]

    def take(name: str, choice: str | None) -> None:
        if choice:
            found[name] = choice
            left.remove(choice)

    wanted = [name for name in target if name != quantity]
    for name in wanted:
        values = {normalize(value) for value in target[name] if len(value) >= 2}
        shared = {other: len(values & {normalize(value) for value in source[other]}) for other in left}
        best = max(shared, key=lambda other: shared[other], default=None)
        take(name, best if best and shared[best] else None)
    for name in wanted:
        if name not in found:
            take(name, next((other for other in left if other == name), None))
    for name in wanted:
        if name in found:
            continue
        price = all(_is_price(value) for value in target[name])
        first_text = not price and not any(not _is_price(value) for key in found for value in target[key][:1])
        if price or first_text:
            take(name, next((other for other in left if all(_is_price(value) == price for value in source[other]) and not all(_number(value) is not None and not price for value in source[other])), None))
    return found


def _page_source(screen: dict[str, Any]) -> dict[str, list[str]]:
    """A product drawn alone, without a list before it: its texts, the largest first."""
    texts = []
    for node, _ in _free_texts(screen):
        size = float(re.sub(r"[^\d.]", "", str((node.get("style") or {}).get("fontSize") or "")) or 0)
        text = _plain(node.get("text"))
        if text and normalize(text) != normalize(screen["name"]):
            texts.append((-size, node["id"], text))
    return {node_id: [text] for _, node_id, text in sorted(texts, key=lambda item: item[0])}


def _next(node: dict[str, Any]) -> str | None:
    nav = node.get("nav") or {}
    if nav.get("kind") == "navigate" and nav.get("screen"):
        return nav["screen"]
    return next((action["screen"] for reaction in node.get("reactions") or [] if reaction.get("trigger") == "click"
                 for action in reaction.get("actions") or [] if action.get("kind") in ("navigate", "overlay") and action.get("screen")), None)


def _targets(screen: dict[str, Any]) -> set[str]:
    actions = (screen.get("behaviors") or {}).get("actions") or {}
    found = {action.get("target") for action in actions.values()} | {_next(node) for node in _walk(screen.get("root"))}
    return {item for item in found if item}


def bind_baskets(screens: list[dict[str, Any]], set_by_hand: dict[str, dict[str, Any]]) -> list[str]:
    """Ties the buttons that add something to the list it goes to. Returns the lists that start empty."""
    shown = [screen for screen in screens if screen.get("root")]
    filled = []
    for pattern in (CART, FAVOURITES):
        for screen in shown:
            if not pattern.search(normalize(screen["name"])) or screen.get("state_of"):
                continue
            lists = list(((screen.get("behaviors") or {}).get("lists") or {}).values())
            read = [(listing, *_rows(screen, listing)) for listing in lists]
            read = [item for item in read if item[1]]
            priced = [item for item in read if any(all(_is_price(value) for value in values) for values in _columns(item[1]).values())]
            if not read:
                continue
            listing, rows, items = (priced or read)[0]
            if _fill(shown, screen, listing, rows, items, pattern, set_by_hand):
                filled.append(listing["entity"])
                break
    return filled


def _fill(screens: list[dict[str, Any]], basket: dict[str, Any], listing: dict[str, Any], rows: list[dict[str, str]],
          items: list[dict[str, Any]], pattern: re.Pattern[str], set_by_hand: dict[str, dict[str, Any]]) -> bool:
    entity = listing["entity"]
    columns = _columns(rows)
    quantity = _quantity(columns)
    price = next((name for name, values in columns.items() if all(_is_price(value) for value in values)), None)
    adders = 0
    for screen in screens:
        if screen["id"] == basket["id"]:
            continue
        behaviors = screen.get("behaviors") or {}
        nodes = {node["id"]: node for node in _walk(screen["root"])}
        inside: dict[str, dict[str, Any]] = {}
        for other in (behaviors.get("lists") or {}).values():
            for node in _walk(nodes.get(other.get("template") or "")):
                inside[node["id"]] = other
            for item in other.get("items") or []:
                if item != other.get("template"):
                    for node in _walk(nodes.get(item)):
                        inside.setdefault(node["id"], {})
        chosen = next((item["entity"] for item in (behaviors.get("bindings") or {}).values() if item.get("chosen")), None)

        def visit(node: dict[str, Any]) -> int:
            own = set_by_hand.get(screen["id"], {}).get(node["id"])
            # A link drawn in ProtoLab says where it goes: the button adds, then goes there.
            if node.get("role") in ("input", "checkbox") or (own and own.get("type") != "navigate"):
                return 0
            words = normalize(_said(node) or (node.get("name") or ""))
            holder = node.get("role") == "button" or node.get("component") or _clicks(node, screen) or not _texts(node)
            wanted = ADD.search(words) and pattern.search(words)
            # « Ajouter », alone: on a product, not on a form.
            if not wanted and pattern is CART and re.fullmatch(r"ajouter|add|acheter", words):
                wanted = not behaviors.get("fields") and (chosen or inside.get(node["id"]) or _next(node) == basket["id"])
            if holder and wanted and len(words) <= 50 and node["id"] != screen["root"]["id"]:
                source_list = inside.get(node["id"])
                if source_list == {}:
                    return 0  # drawn again from the first item
                action = _add(screens, screen, source_list, chosen, columns, rows, quantity, entity, node)
                if action:
                    if own:
                        action.update({key: own[key] for key in ("target", "transition", "branches") if own.get(key)})
                    if listing.get("photo") is None:
                        photos = [photo["id"] for photo in (_photo(item) for item in items) if photo]
                        listing["photo"] = photos
                    _behaviors(screen, "actions")[node["id"]] = action
                    return 1
                return 0
            return sum(visit(child) for child in node.get("children") or [])

        adders += visit(screen["root"])
    if not adders:
        return False
    _basket_controls(basket, listing, quantity, set_by_hand)
    _follow_totals(screens, basket, entity, rows, price, quantity)
    _follow_counts(screens, basket, entity, rows, quantity, pattern)
    for screen in screens:
        _clean(screen)
    return True


def _add(screens: list[dict[str, Any]], screen: dict[str, Any], source_list: dict[str, Any] | None, chosen: str | None, columns: dict[str, list[str]],
         rows: list[dict[str, str]], quantity: str | None, entity: str, node: dict[str, Any]) -> dict[str, Any] | None:
    page = _page_source(screen)
    # The same on every line (« Retirer », « + »): part of the drawing.
    fixed = {name: values[0] for name, values in columns.items() if name != quantity and len(values) > 1 and len(set(values)) == 1 and not _is_price(values[0])}
    columns = {name: values for name, values in columns.items() if name not in fixed}
    source, catalogue, found = None, None, {}
    if source_list:
        source, catalogue = source_list["entity"], (screen, source_list)
    elif chosen:
        source = chosen
        catalogue = next(((other, item) for other in screens for item in ((other.get("behaviors") or {}).get("lists") or {}).values() if item.get("entity") == chosen), None)
    if source == entity:
        return None
    photos: dict[str, Any] = {}
    if catalogue:
        source_rows, source_items = _rows(*catalogue)
        for name, field in _mapping(columns, _columns(source_rows), quantity).items():
            bound = next((node_id for node_id, item in ((screen.get("behaviors") or {}).get("bindings") or {}).items()
                          if item.get("chosen") and item.get("field") == field and not item.get("part")), None) if not source_list else None
            found[name] = {"field": field, **({"node": bound} if bound else {})}
        refs = [(_photo(item) or {}).get("image", {}).get("ref") for item in source_items]
        if any(refs):
            photos = {"photos": {"refs": refs, "originals": source_rows}}
    if not source_list:
        rest = {name: values for name, values in columns.items() if name not in found}
        for name, node_id in _mapping(rest, page, quantity).items():
            found[name] = {"node": node_id}
        if not photos and not catalogue:
            photo = _photo(screen["root"])
            if photo:
                photos = {"photos": {"refs": [photo["image"]["ref"]], "originals": [{}]}}
    if not found:
        return None
    # What the page does not say (a size, a colour) stays as drawn in the basket.
    for name, values in columns.items():
        if name not in found and name != quantity:
            found[name] = {"value": values[0]}
    found.update({name: {"value": value} for name, value in fixed.items()})
    return {"type": "collect", "target": _next(node), "entity": source, "into": entity, "from": found, "quantity": quantity, **photos}


def _basket_controls(basket: dict[str, Any], listing: dict[str, Any], quantity: str | None, set_by_hand: dict[str, dict[str, Any]]) -> None:
    template = next((node for node in _walk(basket["root"]) if node["id"] == listing["template"]), None)

    def visit(node: dict[str, Any]) -> None:
        if node is not template and node["id"] not in set_by_hand.get(basket["id"], {}) and not node.get("nav") and not node.get("reactions"):
            text, name = _said(node), normalize(node.get("name") or "")
            words = normalize(text)
            action = None
            if quantity and (text in ("+", "＋") or (not text and MORE.search(name))):
                action = {"type": "step", "value": 1}
            elif quantity and (text in ("-", "–", "−", "—") or (not text and LESS.search(name) and not re.search(r"\b(trash|item|article)\b", name))):
                action = {"type": "step", "value": -1}
            elif len(words) <= 24 and REMOVE.search(words or name):
                action = {"type": "delete"}
            if action:
                step = {"field": quantity} if action["type"] == "step" else {}
                _behaviors(basket, "actions")[node["id"]] = {**action, "target": None, "entity": listing["entity"], **step}
                return
        for child in node.get("children") or []:
            visit(child)

    if template:
        visit(template)


def _follow_totals(screens: list[dict[str, Any]], basket: dict[str, Any], entity: str, rows: list[dict[str, str]], price: str | None, quantity: str | None) -> None:
    """« Total 117 € », « Payer 117 € »: on the basket and the screens after it. What the mockup adds to the
    items (delivery) is kept."""
    if not price:
        return
    prices = [_number(row.get(price, "")) or 0 for row in rows]
    counts = [int(row.get(quantity, "1") or 1) if quantity else 1 for row in rows]
    alone, multiplied = sum(prices), sum(amount * count for amount, count in zip(prices, counts))
    texts = _free_texts(basket, clickable=True)
    amounts = {}
    for node, around in texts:
        for amount in PRICE.findall(_plain(node.get("text"))):
            title = " ".join(normalize(str(child.get("text") or "")) for child in (around[0].get("children") or []) if child.get("type") == "text") if around else ""
            amounts.setdefault(amount, []).append(title)
    known = {_number(amount) for amount in amounts}
    totals: dict[str, dict[str, Any]] = {}
    for amount, titles in amounts.items():
        value = _number(amount) or 0
        if any(re.search(r"\b(livraison|frais|remise|reduction|delivery|shipping)\b", title) for title in titles):
            continue
        for base, times in ((multiplied, True), (alone, False)):
            extra = round(value - base, 2)
            if extra == 0 or extra in known:
                totals[amount] = {"entity": entity, "field": price, "aggregate": "sum", "live": True, **({"times": quantity} if times and quantity else {}), **({"extra": extra} if extra else {})}
                break
        else:
            if any(re.search(r"\btotal\b", title) for title in titles):
                # The mockup does not add up: the real sum is shown.
                totals[amount] = {"entity": entity, "field": price, "aggregate": "sum", "live": True, **({"times": quantity} if quantity else {})}
    if not totals:
        return
    by_id = {screen["id"]: screen for screen in screens}
    seen, waiting = set(), [basket["id"]]
    while waiting:
        screen = by_id.get(waiting.pop(0))
        if screen is None or screen["id"] in seen:
            continue
        seen.add(screen["id"])
        if screen["id"] != basket["id"] and DONE.search(normalize(screen["name"])):
            # The order is placed: the basket is empty again once one goes on.
            screen["clears"] = entity
        found = 0
        for node, _ in _free_texts(screen, clickable=True):
            text = _plain(node.get("text"))
            for amount, binding in totals.items():
                if re.search(rf"(?<![\d.,]){re.escape(amount)}", text):
                    _behaviors(screen, "bindings")[node["id"]] = {**binding, **({} if text == amount else {"part": amount})}
                    found += 1
                    break
        if screen["id"] == basket["id"] or found:
            waiting += sorted(_targets(screen) - seen)


def _follow_counts(screens: list[dict[str, Any]], basket: dict[str, Any], entity: str, rows: list[dict[str, str]], quantity: str | None, pattern: re.Pattern[str]) -> None:
    """« 2 articles », and the little number on the basket of the menu."""
    pieces = sum(int(row.get(quantity, "1") or 1) for row in rows) if quantity else len(rows)
    binding = {"entity": entity, "field": quantity or "", "aggregate": "count", "live": True, **({"times": quantity} if quantity else {})}
    for screen in screens:
        for node, around in _free_texts(screen, clickable=True):
            text = _plain(node.get("text"))
            number = re.match(r"^\(?(\d{1,2})\)?\b", text)
            if number and screen["id"] == basket["id"] and COUNTED.search(normalize(text)) and int(number[1]) in (len(rows), pieces):
                own = binding if int(number[1]) == pieces else {key: value for key, value in binding.items() if key != "times"}
                _behaviors(screen, "bindings")[node["id"]] = {**own, "part": number[1]}
            elif re.fullmatch(r"\d{1,2}", text) and any(pattern.search(normalize(f"{layer.get('name') or ''} {' '.join(_plain(child.get('text')) for child in _texts(layer))}"))
                                                        for layer in around[:3] if len(_texts(layer)) <= 2 and layer is not screen["root"]):
                _behaviors(screen, "bindings")[node["id"]] = binding
                # At zero, the badge goes away with its disc.
                holder = around[0] if len(around[0].get("children") or []) == 1 else node
                if holder["id"] not in _behaviors(screen, "visibility"):
                    _behaviors(screen, "visibility")[holder["id"]] = {"count": entity, "op": "!=", "value": 0}


def apply(screens: list[dict[str, Any]], own: dict[str, dict[str, Any]]) -> list[str]:
    """Adds the memory to the behaviours of the screens. `own`: those set in ProtoLab, by screen."""
    set_by_hand = {screen_id: behaviors.get("actions") or {} for screen_id, behaviors in own.items() if isinstance(behaviors, dict)}
    bind_typed(screens)
    filled = bind_baskets(screens, set_by_hand)
    for screen in screens:
        _clean(screen)
    return filled
