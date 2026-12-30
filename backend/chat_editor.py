"""The editor's chat: one request in French → a few changes to the prototype, shown and undoable.

The model receives the outline of the screen (and a capture of it when it reads images), the selected layer, the behaviours
the screen already has and the data; it answers with a small JSON object. Every proposal is checked
against the screen exactly like the automatic pass (ai_enrichment.clean_behaviors): unknown layers,
screens or fields are dropped. Each request is kept in the history with what it changed, so it can
be undone.
"""
from __future__ import annotations

import copy
import uuid
from datetime import datetime, timezone
from typing import Any, Callable

import automatic
from ai_enrichment import KINDS, MAX_SPEC_CHARS, clean_analysis, clean_behaviors, slug
from figma_reader import iter_nodes, outline, repeat_groups
from openai_client import complete_json
from wording import plural

HISTORY_LIMIT = 200
MAX_RECORDS = 40

SYSTEM = (
    "Tu es l’assistant d’un outil de prototypage pour designers UX. À la demande de l’utilisatrice, tu modifies le "
    "comportement d’un écran : où mènent les boutons et les éléments cliquables, les règles des champs, les listes "
    "remplies par les données, les textes qui affichent l’élément choisi, et les données fictives. Tu ne modifies "
    "jamais l’apparence : elle vient de la maquette. Tu réponds uniquement avec un objet JSON valide, sans texte autour, "
    "en n’utilisant que les identifiants fournis."
)


def node_label(node: dict[str, Any]) -> str:
    """How a layer is named to the user: its visible text, else its component, else its layer name."""
    parts = [child.get("text", "").strip() for child in iter_nodes(node) if child.get("type") == "text" and child.get("text", "").strip()]
    texts = " ".join(parts)
    if node.get("role") == "input" and (node.get("input") or {}).get("label"):
        texts = node["input"]["label"]
    elif len(parts) > 2 and not node.get("role"):
        texts = ""  # a container (list, card group): its layer name says more than all its texts
    label = texts or (node.get("component") or {}).get("set") or (node.get("component") or {}).get("name") or node.get("name", "")
    return label[:48] + ("…" if len(label) > 48 else "")


def _describe(kind: str, value: dict[str, Any] | None, label: str, screens: dict[str, str]) -> str:
    if value is None:
        return f"Retiré : {label}"
    if kind == "actions":
        target = screens.get(value.get("target") or "", value.get("target") or "")
        what = {
            "navigate": f"relié à {target}",
            "back": "revient à l’écran précédent",
            "submit": f"vérifie le formulaire et enregistre{(' ' + value['entity']) if value.get('entity') else ''}" + (f", puis {target}" if target else ""),
            "delete": "supprime l’élément choisi" + (f", puis {target}" if target else ""),
            "set": "modifie l’élément choisi" + (f", puis {target}" if target else ""),
            "toggle": "bascule vers " + ", ".join(f"{k}={v}" for k, v in (value.get("props") or {}).items()) + " et revient au clic suivant",
            "select": "passe à " + ", ".join(f"{k}={v}" for k, v in (value.get("props") or {}).items()) + " (les voisins reviennent)",
            "variable": ({"toggle": f"bascule « {value.get('variable')} »", "add": f"ajoute {value.get('value')} à « {value.get('variable')} »"}
                         .get(value.get("op", "set"), f"met « {value.get('variable')} » à {value.get('value')}")) + (f", puis {target}" if target else ""),
        }.get(value.get("type", ""), value.get("type", ""))
        if value.get("branches"):
            what += " (" + ", ".join(f"si {b['field']} {b['op']} {b.get('value', '')} → {b.get('message') or screens.get(b['target'], b['target'])}".strip() for b in value["branches"]) + ")"
        if value.get("disabled_until_valid"):
            what += " · désactivé tant que le formulaire est incomplet"
        return f"« {label} » {what}"
    if kind == "fields":
        formats = {"text": "texte", "long_text": "texte long", "number": "nombre", "date": "date", "email": "e-mail", "phone": "téléphone"}
        parts = ["obligatoire" if value.get("required") else "facultatif", formats.get(value.get("format", "text"), "texte")]
        for key, word in (("min", "min"), ("max", "max"), ("min_length", "au moins"), ("max_length", "au plus")):
            if value.get(key) is not None:
                parts.append(f"{word} {value[key]:g}" + (" caractères" if key.endswith("length") else "") if isinstance(value[key], (int, float)) else f"{word} {value[key]}")
        if value.get("field"):
            parts.append(f"→ {value.get('entity')}.{value['field']}")
        return f"Champ « {label} » : " + ", ".join(parts)
    if kind == "lists":
        extra = []
        if value.get("search"):
            extra.append("avec recherche")
        if value.get("filters"):
            extra.append(plural(len(value["filters"]), "filtre", "filtres"))
        if value.get("sort"):
            extra.append(f"triée par {value['sort']['field']}" + (" décroissant" if value["sort"]["order"] == "desc" else ""))
        return (f"Liste « {label} » remplie par {value.get('entity')}" + (f", clic → {screens.get(value['target'], value['target'])}" if value.get("target") else "")
                + (f" ({', '.join(extra)})" if extra else ""))
    if kind == "bindings" and value.get("entity") == "calcul":
        return f"Texte « {label} » affiche {value['formula']}"
    if kind == "bindings":
        if value.get("aggregate") == "count":
            return f"Texte « {label} » affiche le nombre de {value.get('entity')}" + (" (filtré)" if value.get("where") else "")
        if value.get("aggregate") == "sum":
            return f"Texte « {label} » affiche le total de {value.get('entity')}.{value.get('field')}"
        return f"Texte « {label} » affiche {value.get('entity')}.{value.get('field')}"
    if kind == "rules":
        return f"Règle de « {label} » : " + " ; ".join(value["lines"])
    if kind == "gestures":
        words = {"left": "balayé vers la gauche", "right": "balayé vers la droite", "hold": "appuyé longtemps"}
        does = {"back": "revient", "delete": "supprime la ligne"}
        return f"« {label} » " + ", ".join(f"{words[name]} : {does.get(item['type']) or 'mène à ' + screens.get(item['target'], '')}" for name, item in value.items())
    if kind == "queries":
        return f"Liste « {label} » : " + ", ".join(filter(None, [
            ("avec recherche" if value["search"] else "sans recherche") if "search" in value else "",
            f"triée par {value['sort']['field']}" + (" décroissant" if value["sort"]["order"] == "desc" else "") if value.get("sort") else ""]))
    if kind == "visibility":
        parts = []
        if value.get("field"):
            parts.append(f"si {value['entity']}.{value['field']} {value['op']} {value.get('value', '')}".strip())
        if value.get("profiles"):
            parts.append("pour " + ", ".join(value["profiles"]))
        return f"« {label} » visible seulement " + " et ".join(parts)
    return label


def behaviors_summary(root: dict[str, Any], behaviors: dict[str, Any], screens: dict[str, str]) -> str:
    nodes = {node["id"]: node for node in iter_nodes(root)}
    lines = []
    for kind in KINDS:
        for key, value in (behaviors.get(kind) or {}).items():
            label = node_label(nodes[key]) if key in nodes else key
            lines.append(f"- [{key}] {_describe(kind, value, label, screens)}")
    for node in iter_nodes(root):
        nav = node.get("nav") or {}
        if nav.get("screen") and node["id"] not in (behaviors.get("actions") or {}):
            lines.append(f"- [{node['id']}] « {node_label(node)} » mène à {screens.get(nav['screen'], nav['screen'])} (lien Figma)")
    return "\n".join(lines) or "- aucun"


def chat_prompt(message: str, screen: dict[str, Any], root: dict[str, Any], behaviors: dict[str, Any], selection: str | None,
                entities: list[dict[str, Any]], seed: dict[str, list[dict[str, Any]]], screens: list[dict[str, Any]],
                spec: str | None, has_image: bool = False, profiles: list[dict[str, Any]] | None = None) -> str:
    names = {item["id"]: item["name"] for item in screens}
    nodes = {node["id"]: node for node in iter_nodes(root)}
    selected = nodes.get(selection or "")
    if selected:
        component = selected.get("component") or {}
        selected_line = (
            f"[{selected['id']}] « {node_label(selected)} »"
            + (f", rôle {selected['role']}" if selected.get("role") else "")
            + (f", composant « {component.get('set') or component.get('name')} »" if component else "")
            + (" ; variantes : " + ", ".join(f"{k}={v}" for k, v in (component.get("props") or {}).items()) if component.get("props") else "")
        )
    else:
        selected_line = "aucun (la demande porte sur l’écran entier)"
    groups = "\n".join(
        f"- conteneur [{group['container']}] : {len(group['items'])} éléments répétés ; textes du premier : "
        + ", ".join(f"[{text['id']}] « {text['text'][:40]} »" for text in group["texts"])
        for group in repeat_groups(root)
    ) or "- aucun"
    entity_lines = "\n".join(
        f"- {entity['name']} ({entity['label']}, {len(seed.get(entity['name']) or [])} éléments) : "
        + ", ".join(f"{field['name']} ({field['type']})" for field in entity["fields"])
        for entity in entities
    ) or "- aucun"
    screen_lines = "\n".join(f"- {item['id']} : {item['name']}" for item in screens)
    profile_lines = ", ".join(f"{item['id']} ({item['name']})" for item in profiles or []) or "aucun"
    spec_block = f"\nSpécification de l’écran :\n<<<\n{spec[:MAX_SPEC_CHARS]}\n>>>\n" if spec else ""
    if has_image:
        spec_block += (
            "\nUne capture de l’écran tel qu’il s’affiche est jointe"
            + (" ; l’élément sélectionné y est entouré en bleu" if selected else "")
            + ". Sers-t’en pour comprendre les désignations visuelles (« le bouton bleu en bas », « la deuxième carte »), "
            "mais réponds toujours avec les identifiants des calques.\n"
        )
    return f"""Écran courant : {screen['name']} (id {screen['id']})

Écrans du prototype :
{screen_lines}

Calques de l’écran (identifiant entre crochets) :
{outline(root)}

Éléments répétés (listes, cartes) :
{groups}

Élément sélectionné : {selected_line}

Comportements actuels de l’écran :
{behaviors_summary(root, behaviors, names)}

Objets métier et données fictives :
{entity_lines}

Profils de test : {profile_lines}
{spec_block}
Demande de l’utilisatrice : « {message} »

Réponds avec ce JSON, en n’y mettant que ce que la demande change (tableaux vides sinon) :
{{
  "reply": "une phrase courte en français : ce que tu as fait, ou ta question si la demande est ambiguë",
  "actions": [{{"node": "<id>", "type": "navigate|submit|back|set|delete|toggle|select", "target": "<id d’écran ou null>", "entity": "<objet ou null>", "set": {{}}, "props": {{}}, "branches": [{{"field": "montant", "op": ">", "value": 500, "target": "<id d’écran>"}}], "disabled_until_valid": false}}],
  "fields": [{{"node": "<id d’un INPUT>", "entity": "<objet>", "field": "<champ>", "required": true, "format": "text|long_text|number|date|email|phone", "min": null, "max": null, "min_length": null, "max_length": null, "message": "<texte d’erreur>"}}],
  "lists": [{{"container": "<id d’un conteneur répété>", "entity": "<objet>", "fields": {{"<id d’un texte du premier élément>": "<champ>"}}, "target": "<id de l’écran ouvert au clic, ou null>", "search": "<id d’un INPUT de recherche ou null>", "filters": [{{"node": "<id d’un élément cliquable>", "field": "<champ>", "op": "==", "value": "…"}}], "sort": {{"field": "<champ>", "order": "asc|desc"}}}}],
  "bindings": [{{"node": "<id d’un TEXTE>", "entity": "<objet>", "field": "<champ>", "aggregate": null, "where": null}}],
  "visibility": [{{"node": "<id>", "entity": "<objet ou null>", "field": "<champ ou null>", "op": "==", "value": "…", "profiles": []}}],
  "rules": [{{"node": "<id d’un élément cliquable>", "lines": ["Si le motif est Suivi et le montant > 500, alors aller à Confirmation"]}}],
  "remove": ["<id d’un calque dont il faut retirer le comportement>"],
  "entities": [{{"name": "demande", "label": "Demande", "fields": [{{"name": "objet", "label": "Objet", "type": "text"}}]}}],
  "seed": {{"demande": [{{"id": "demande_1", "objet": "…"}}]}}
}}

Règles :
- « ce bouton », « ce champ », « ça » désignent l’élément sélectionné.
- Pour un composant qui change d’état sans changer d’écran (accordéon, interrupteur, onglet, filtre), utilise "toggle" (bascule entre sa variante et "props") ou "select" (prend "props", les composants voisins du même jeu reviennent à leur état) ; "props" reprend les propriétés de variante listées pour l’élément.
- Une liste peut avoir un champ de recherche ("search"), des filtres qu’un clic active ou désactive ("filters") et un ordre ("sort").
- Un texte peut afficher un nombre d’éléments ("aggregate": "count", "where" facultatif) ou un total ("aggregate": "sum" sur un champ numérique).
- "visibility" n’affiche un calque que si une condition est vraie : sur un champ de l’élément choisi (ou de l’élément de la liste), et/ou pour certains profils de test (identifiants listés ci-dessus).
- "rules" : des phrases lues au clic, dans l’ordre, sur ce qui est saisi (libellé du champ), les variables et les données : « Si <nom> est|n’est pas|contient|>|<|est vide <valeur> et|ou …, alors aller à <écran>|afficher « message »|<variable> = <calcul>, sinon … ». À préférer pour plusieurs conditions ou un calcul.
- N’importe quel calque peut recevoir une action (bouton, carte, icône, lien texte) ; un clic sur un élément d’une liste ouvre "target" de la liste avec cet élément.
- "entities" et "seed" seulement pour créer ou modifier des données : au plus {MAX_RECORDS} éléments, réalistes et en français, chacun avec un "id".
- N’écris dans "reply" que ce que contiennent les tableaux de ta réponse : sans changement dedans, ne dis jamais que c’est fait.
- Si la demande est ambiguë ou impossible, ne change rien et pose une question dans "reply".
- N’utilise que les identifiants listés ci-dessus."""


def _merge_data(analysis: dict[str, Any] | None, raw: dict[str, Any]) -> tuple[dict[str, Any], list[str], list[str]]:
    """New or changed business objects from the answer, merged into the project's data.
    Returns the new analysis, the names of the objects that changed, and warnings."""
    analysis = copy.deepcopy(analysis or {"entities": [], "seed": {}, "profiles": []})
    if not raw.get("entities") and not raw.get("seed"):
        return analysis, [], []
    by_name = {entity["name"]: entity for entity in analysis.get("entities") or []}
    proposed = {slug(e.get("name", "")): e for e in raw.get("entities") or [] if isinstance(e, dict) and e.get("name")}
    raw_seed = {slug(k): v for k, v in (raw.get("seed") or {}).items()} if isinstance(raw.get("seed"), dict) else {}
    names = [name for name in {**proposed, **{k: None for k in raw_seed}} if name in proposed or name in by_name]
    candidate = {
        "entities": [proposed.get(name) or by_name[name] for name in names],
        "seed": {name: (raw_seed.get(name) if name in raw_seed else (analysis.get("seed") or {}).get(name, []))[:MAX_RECORDS] for name in names},
    }
    cleaned, warnings = clean_analysis(candidate)
    for entity in cleaned["entities"]:
        by_name[entity["name"]] = entity
        analysis.setdefault("seed", {})[entity["name"]] = cleaned["seed"].get(entity["name"], [])
    analysis["entities"] = list(by_name.values())
    return analysis, [entity["name"] for entity in cleaned["entities"]], warnings


def apply_answer(project: dict[str, Any], screen: dict[str, Any], root: dict[str, Any], raw: dict[str, Any],
                 screens: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[str]]:
    """Applies a checked answer to the project. Returns the changes (with the previous values, for
    undo) and what was dropped."""
    names = {item["id"]: item["name"] for item in screens}
    nodes = {node["id"]: node for node in iter_nodes(root)}
    changes: list[dict[str, Any]] = []

    previous_analysis = copy.deepcopy(project.get("analysis"))
    analysis, changed_entities, dropped = _merge_data(project.get("analysis"), raw)
    for name in changed_entities:
        before_entity = next((e for e in (previous_analysis or {}).get("entities") or [] if e["name"] == name), None)
        after_entity = next(e for e in analysis["entities"] if e["name"] == name)
        records = analysis["seed"].get(name, [])
        changes.append({
            "kind": "data", "key": name,
            "before": {"entity": before_entity, "seed": ((previous_analysis or {}).get("seed") or {}).get(name)} if before_entity else None,
            "after": {"entity": after_entity, "seed": records},
            "label": f"Données « {after_entity['label']} » : {len(records)} élément{'s' if len(records) > 1 else ''}",
        })
    if changed_entities:
        project["analysis"] = {**analysis, "at": analysis.get("at") or datetime.now(timezone.utc).isoformat()}

    entities = (project.get("analysis") or {}).get("entities") or []
    cleaned, more_dropped = clean_behaviors(raw, root, entities, set(names), {item["id"] for item in project.get("profiles") or []},
                                             {item["name"]: item for item in project.get("variables") or []})
    dropped += more_dropped
    behaviors = project.setdefault("behaviors", {}).setdefault(screen["id"], {})
    for key in raw.get("remove") or []:
        if key not in nodes:
            continue
        for kind in KINDS:
            if key in (behaviors.get(kind) or {}):
                changes.append({"kind": kind, "key": key, "before": behaviors[kind].pop(key), "after": None,
                                "label": _describe(kind, None, node_label(nodes[key]), names)})
    for kind in KINDS:
        for key, value in cleaned[kind].items():
            before = (behaviors.get(kind) or {}).get(key)
            if before == value:
                continue
            behaviors.setdefault(kind, {})[key] = value
            changes.append({"kind": kind, "key": key, "before": before, "after": value,
                            "label": _describe(kind, value, node_label(nodes[key]) if key in nodes else key, names)})
    if changes:
        behaviors["at"] = datetime.now(timezone.utc).isoformat()
    return changes, dropped


def record(project: dict[str, Any], screen_id: str, message: str, selection: str | None, reply: str,
           changes: list[dict[str, Any]], dropped: list[str]) -> dict[str, Any]:
    entry = {
        "id": uuid.uuid4().hex[:10], "at": datetime.now(timezone.utc).isoformat(), "message": message, "selection": selection,
        "reply": reply, "changes": changes, "dropped": dropped, "undone": False,
    }
    history = project.setdefault("chat", {}).setdefault(screen_id, [])
    history.append(entry)
    del history[:-HISTORY_LIMIT]
    return entry


NOTHING_DONE = (
    "Rien n’a changé : le modèle n’a proposé aucune modification utilisable. Ici, l’IA règle les clics, les champs, les listes "
    "et les données ; elle ne modifie pas l’apparence, et le code d’un composant React se change dans « Composants ». Sinon, sélectionnez l’élément et "
    "reformulez la demande."
)


def _is_question(reply: str) -> bool:
    return reply.rstrip(" »\"").endswith("?")


def _nothing_changed(dropped: list[str]) -> str:
    why = " Éléments refusés : " + " ; ".join(dropped[:8]) + "." if dropped else ""
    return ("\n\nTa réponse précédente ne changeait rien sur l’écran." + why + " Réponds de nouveau avec le même JSON : mets les changements "
            "dans les tableaux, avec les identifiants listés. Si la demande est impossible, laisse-les vides et pose une question dans \"reply\".")


def ask(project: dict[str, Any], message: str, screen: dict[str, Any], root: dict[str, Any], selection: str | None,
        screens: list[dict[str, Any]], spec: str | None, image: str | None = None) -> dict[str, Any]:
    analysis = project.get("analysis") or {}
    behaviors = (project.get("behaviors") or {}).get(screen["id"]) or {}
    prompt = chat_prompt(message, screen, root, behaviors, selection, analysis.get("entities") or [],
                         analysis.get("seed") or {}, screens, spec, has_image=bool(image), profiles=project.get("profiles") or [])
    images = [image] if image else None
    raw = complete_json(SYSTEM, prompt, images=images)
    changes, dropped = apply_answer(project, screen, root, raw, screens)
    reply = str(raw.get("reply") or "").strip()[:600]
    if not changes and not _is_question(reply):
        # The answer changes nothing, whatever it says: asked once more, with the reason.
        raw = complete_json(SYSTEM, prompt + _nothing_changed(dropped), images=images)
        changes, dropped = apply_answer(project, screen, root, raw, screens)
        reply = str(raw.get("reply") or "").strip()[:600]
    if changes:
        reply = reply or "C’est fait."
    elif not _is_question(reply):
        # Never the word of the model here: small ones say « c’est fait » without any change.
        reply = NOTHING_DONE
    else:
        reply = "Rien n’a changé pour l’instant. " + reply
    return record(project, screen["id"], message, selection, reply, changes, dropped)


class UndoConflict(ValueError):
    pass


def undo(project: dict[str, Any], screen_id: str, entry_id: str) -> dict[str, Any]:
    """Puts back what a request changed, if nothing changed it again since."""
    history = (project.get("chat") or {}).get(screen_id) or []
    entry = next((item for item in history if item["id"] == entry_id), None)
    if entry is None:
        raise KeyError(entry_id)
    if entry["undone"]:
        return entry
    behaviors = project.setdefault("behaviors", {}).setdefault(screen_id, {})
    analysis = project.get("analysis") or {"entities": [], "seed": {}}
    for change in entry["changes"]:
        if change["kind"] == "data":
            current = next((e for e in analysis.get("entities") or [] if e["name"] == change["key"]), None)
            if current != (change["after"] or {}).get("entity"):
                raise UndoConflict("Ces données ont été modifiées depuis : annulez d’abord les demandes plus récentes.")
        elif (behaviors.get(change["kind"]) or {}).get(change["key"]) != change["after"]:
            raise UndoConflict("Cet élément a été modifié depuis : annulez d’abord les demandes plus récentes.")
    for change in reversed(entry["changes"]):
        if change["kind"] == "data":
            entities = [e for e in analysis.get("entities") or [] if e["name"] != change["key"]]
            seed = dict(analysis.get("seed") or {})
            seed.pop(change["key"], None)
            if change["before"]:
                entities.append(change["before"]["entity"])
                seed[change["key"]] = change["before"]["seed"] or []
            project["analysis"] = {**analysis, "entities": entities, "seed": seed}
            analysis = project["analysis"]
        elif change["before"] is None:
            (behaviors.get(change["kind"]) or {}).pop(change["key"], None)
        else:
            behaviors.setdefault(change["kind"], {})[change["key"]] = change["before"]
    entry["undone"] = True
    return entry


def remove_behavior(project: dict[str, Any], screen: dict[str, Any], root: dict[str, Any], kind: str, key: str,
                    screens: list[dict[str, Any]], read: Callable[[], list[dict[str, Any]]] = list) -> dict[str, Any] | None:
    """Removing one behaviour: the one set by hand, and the one ProtoLab reads by itself in the mockup, turned
    off. Kept in the history, so undoable. `read` gives what is automatic on the screen (automatic.py)."""
    if kind not in KINDS:
        return None
    behaviors = project.setdefault("behaviors", {}).setdefault(screen["id"], {})
    nodes = {node["id"]: node for node in iter_nodes(root)}
    names = {item["id"]: item["name"] for item in screens}
    label = node_label(nodes[key]) if key in nodes else key
    changes = []
    if key in (behaviors.get(kind) or {}):
        changes.append({"kind": kind, "key": key, "before": behaviors[kind].pop(key), "after": None, "label": _describe(kind, None, label, names)})
    # On an element with a link of its own, taking away the action chosen gives this link back.
    if not (changes and kind == "actions" and (nodes.get(key) or {}).get("nav")):
        changes += automatic.refuse(behaviors, read(), kind, key)
    if not changes:
        return None
    behaviors["at"] = datetime.now(timezone.utc).isoformat()
    return record(project, screen["id"], f"Retirer : {label}", key, "Retiré.", changes, [])


def set_link(project: dict[str, Any], screen: dict[str, Any], root: dict[str, Any], node_id: str, target: str | None,
             screens: list[dict[str, Any]]) -> dict[str, Any]:
    """A link, chosen in a menu instead of written in the chat. An element that already submits,
    deletes or changes the chosen item keeps doing it, then goes to the new screen."""
    nodes = {node["id"]: node for node in iter_nodes(root)}
    names = {item["id"]: item["name"] for item in screens}
    if node_id not in nodes:
        raise ValueError("Élément introuvable sur cet écran.")
    if target not in (None, "back") and target not in names:
        raise ValueError("Écran introuvable.")
    behaviors = project.setdefault("behaviors", {}).setdefault(screen["id"], {})
    before = (behaviors.get("actions") or {}).get(node_id)
    label = node_label(nodes[node_id])
    if target is None:
        if before is None:
            raise ValueError("Cet élément n’a pas de lien ajouté dans ProtoLab." + (" Son lien vient de Figma." if nodes[node_id].get("nav") else ""))
        after = None
        behaviors["actions"].pop(node_id)
        message, reply = f"Retirer le lien de « {label} »", "Lien retiré."
    else:
        if target == "back":
            after = {"type": "back", "target": None, "entity": None}
        elif before and (before.get("type") in ("submit", "delete", "set") or (before.get("type") == "navigate" and before.get("branches"))):
            after = {**before, "target": target}
        else:
            after = {"type": "navigate", "target": target, "entity": None}
        if after == before:
            raise ValueError("Cet élément est déjà relié à cet écran.")
        behaviors.setdefault("actions", {})[node_id] = after
        message = f"« {label} » relié à " + ("l’écran précédent" if target == "back" else names[target])
        reply = "Lien ajouté."
    behaviors["at"] = datetime.now(timezone.utc).isoformat()
    change = {"kind": "actions", "key": node_id, "before": before, "after": after, "label": _describe("actions", after, label, names)}
    return record(project, screen["id"], message, node_id, reply, [change], [])


def set_behavior(project: dict[str, Any], screen: dict[str, Any], root: dict[str, Any], kind: str, key: str, value: dict[str, Any] | None,
                 screens: list[dict[str, Any]], extra_entities: list[dict[str, Any]] | None = None,
                 read: Callable[[], list[dict[str, Any]]] = list) -> dict[str, Any]:
    """One behaviour set from the properties panel, checked like an answer of the model, kept in the
    history (undoable). `value` None removes it."""
    from ai_enrichment import clean_behaviors

    if kind not in KINDS:
        raise ValueError("Type de comportement inconnu.")
    nodes = {node["id"]: node for node in iter_nodes(root)}
    names = {item["id"]: item["name"] for item in screens}
    if key not in nodes:
        raise ValueError("Élément introuvable sur cet écran.")
    if value is None:
        entry = remove_behavior(project, screen, root, kind, key, screens, read)
        if entry is None:
            raise ValueError("Rien à retirer.")
        return entry
    behaviors = project.setdefault("behaviors", {}).setdefault(screen["id"], {})
    before = (behaviors.get(kind) or {}).get(key)
    label = node_label(nodes[key])
    known = (project.get("analysis") or {}).get("entities") or []
    # Objects read in the mockups, and « saisie » (what was typed), count too.
    entities = known + [entity for entity in extra_entities or [] if entity["name"] not in {item["name"] for item in known}]
    item = {**value, ("container" if kind in ("lists", "queries") else "node"): key}
    cleaned, dropped = clean_behaviors({kind: [item]}, root, entities, set(names), {p["id"] for p in project.get("profiles") or []},
                                       {v["name"]: v for v in project.get("variables") or []})
    after = cleaned[kind].get(key)
    if after is None:
        raise ValueError("Réglage incomplet ou incohérent : " + ("; ".join(dropped) if dropped else "vérifiez les valeurs choisies."))
    if after == before:
        raise ValueError("Rien n’a changé.")
    behaviors.setdefault(kind, {})[key] = after
    behaviors["at"] = datetime.now(timezone.utc).isoformat()
    change = {"kind": kind, "key": key, "before": before, "after": after, "label": _describe(kind, after, label, names)}
    return record(project, screen["id"], change["label"], key, "Modifié dans les propriétés.", [change], [])
