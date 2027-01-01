"""Puts the sources of a project together: the structure from the Mermaid flow, the screens from
the Figma mockup, the specs, the libraries, and what the model added (data, behaviours).

The result is the prototype model, a JSON read by the player: the same model is shown in the
app, frozen as a version for the tests, and embedded in the HTML export.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from ai_enrichment import KINDS
from automatic import Automatic
from context_reader import ContextDocument, normalize, read_context
from figma_reader import repeat_groups
from figma_reader import Converter, FigmaError, Report, convert_screen, default_page_id, iter_nodes, list_pages, load_figma
from library_reader import merged_components
from library_reader import inventory, theme_from
from mapline_reader import sitemap_structure
from mermaid_reader import MermaidError, read_mermaid
from tree import scenario_of, state_screen_id
from components import catalog as component_catalog
from components import model_components
import editable
import figma_data
import fonts
import free_screens
import kept_values
import living_data
import react_components
import layout as layout_ops
import memory
from tree import structure as tree_structure
from structure_builder import OTHER_MODULE, build_structure
from wording import plural

MODEL_VERSION = 1
FIGMA_ONLY_MODULE = {"id": "_figma", "title": "Écrans Figma hors du flow"}
# Where a prototype starts, when neither Figma nor the user says it.
ENTRANCES = {"connexion", "se connecter", "authentification", "identification", "login", "log in", "sign in", "splash", "splash screen", "bienvenue", "welcome"}
NAME_NOISE = re.compile(r"^(ecran|screen|page|vue|view|frame)\s+|\s+(v\d+|version \d+|copy|copie|final|ok)$")


def _key(text: str) -> str:
    key = normalize(text)
    key = re.sub(r"^\d+(\s+\d+)*\s+", "", key)  # "01 - Connexion", "2.1 Liste"
    previous = None
    while previous != key:
        previous, key = key, NAME_NOISE.sub("", key).strip()
    return key


def _similarity(a: str, b: str) -> int:
    if not a or not b:
        return 0
    if a == b:
        return 3
    if (len(a) >= 4 and a in b) or (len(b) >= 4 and b in a):
        return 2
    words_a, words_b = set(a.split()), set(b.split())
    if words_a and words_b and len(words_a & words_b) / len(words_a | words_b) >= 0.6:
        return 1
    return 0


def _match(left: list[tuple[str, list[str]]], right: list[tuple[str, list[str]]]) -> dict[str, str]:
    """Best one-to-one matches between two lists of (id, names)."""
    return {key: value for key, (value, _) in _match_scored(left, right).items()}


def _match_scored(left: list[tuple[str, list[str]]], right: list[tuple[str, list[str]]]) -> dict[str, tuple[str, int]]:
    """Best one-to-one matches, with their score: 3 same name, 2 one name inside the other, 1 most words in common."""
    candidates = []
    for left_id, left_names in left:
        for right_id, right_names in right:
            score = max((_similarity(_key(a), _key(b)) for a in left_names for b in right_names), default=0)
            if score:
                candidates.append((score, left_id, right_id))
    matches: dict[str, tuple[str, int]] = {}
    used: set[str] = set()
    for score, left_id, right_id in sorted(candidates, key=lambda item: -item[0]):
        if left_id not in matches and right_id not in used:
            matches[left_id] = (right_id, score)
            used.add(right_id)
    return matches


def spec_title(markdown: str, fallback: str) -> str:
    match = re.search(r"^#\s+(.+)$", markdown, re.M)
    return match.group(1).strip() if match else fallback


@dataclass
class Assembly:
    context: ContextDocument | None = None
    structure: dict[str, Any] = field(default_factory=lambda: {"screens": [], "modules": [], "start": None, "decisions": [], "actions": []})
    mermaid_error: str | None = None
    files: list[dict[str, Any]] = field(default_factory=list)
    frames: dict[str, dict[str, Any]] = field(default_factory=dict)
    roots: dict[str, dict[str, Any]] = field(default_factory=dict)
    report: Report = field(default_factory=Report)
    local_component_keys: set[str] = field(default_factory=set)
    figma_error: str | None = None
    screens: list[dict[str, Any]] = field(default_factory=list)
    modules: list[dict[str, Any]] = field(default_factory=list)
    start: str | None = None
    warnings: list[dict[str, str]] = field(default_factory=list)
    inventory: dict[str, Any] = field(default_factory=dict)
    # Where the structure comes from: "tree" (cards placed by the user), "mapline" (sitemap),
    # "mermaid" (context document) or None.
    source: str | None = None
    # The React components of the project (react.json), for the layers they draw.
    # The React components at hand (shared_react.everything): "saved", "stored", "links".
    react: dict[str, Any] = field(default_factory=dict)
    # Modals and messages of the sitemap that no frame of the mockup matches.
    missing_extras: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class ConvertedFile:
    """One Figma export, read and converted. It depends on nothing but the file and the page chosen in it,
    so assembly_cache keeps it from one change to the next."""

    summary: dict[str, Any]
    frames: dict[str, dict[str, Any]] = field(default_factory=dict)
    roots: dict[str, dict[str, Any]] = field(default_factory=dict)
    report: Report = field(default_factory=Report)
    component_keys: set[str] = field(default_factory=set)


def convert_file(meta: dict[str, Any], payload: Any) -> ConvertedFile:
    read = ConvertedFile({"id": meta["id"], "name": meta.get("name", ""), "imported_at": meta.get("imported_at", ""),
                          "pages": [], "page_id": None, "frames": [], "error": None})
    summary = read.summary
    try:
        figma = load_figma(payload)
        pages = list_pages(figma)
        wanted = meta.get("page_id")
        summary["page_id"] = wanted if any(page["id"] == wanted for page in pages) else default_page_id(pages)
        summary["pages"] = [{"id": page["id"], "name": page["name"], "frames": len(page["frames"])} for page in pages]
        page = next((page for page in pages if page["id"] == summary["page_id"]), None)
        converter = Converter(figma, read.report)
        for frame in (page or {}).get("_frames", []):
            frame_id = str(frame.get("id"))
            info = next(item for item in page["frames"] if item["id"] == frame_id)
            read.frames.pop(frame_id, None)
            read.frames[frame_id] = {**info, "file": meta["id"]}
            read.roots[frame_id] = convert_screen(converter, frame)
            summary["frames"].append(info["name"])
        read.component_keys = {m.get("key") for m in figma.components.values() if m.get("key") and not m.get("remote")}
    except FigmaError as exc:
        summary["error"] = str(exc)
    return read


def assemble(project: dict[str, Any], context_markdown: str | None, specs: dict[str, str],
             figma_files: list[tuple[dict[str, Any], Any]], global_library: dict[str, Any] | None,
             mapline: dict[str, Any] | None = None, react: dict[str, Any] | None = None) -> Assembly:
    result = Assembly(react=react or {"saved": project.get("react"), "stored": {}, "links": project.get("react_links")})
    overrides = (project.get("overrides") or {}).get("screens") or {}

    # Structure: the Mapline sitemap when there is one, else the Mermaid flow of the context document.
    sitemap, flows = _chosen_mapline(project, mapline)
    if sitemap:
        result.structure = sitemap_structure(sitemap, flows)
        result.source = "mapline"
    if context_markdown:
        result.context = read_context(context_markdown)
        diagram = result.context.main_diagram()
        if sitemap:
            pass  # the sitemap gives the structure; the document still feeds the data and the chat
        elif diagram is None:
            result.mermaid_error = "Le document de contexte ne contient pas de diagramme Mermaid « flowchart »."
        else:
            try:
                graph = read_mermaid(diagram.code)
                result.structure = build_structure(graph)
                result.source = "mermaid"
                for warning in graph.warnings:
                    result.warnings.append({"level": "info", "message": f"Diagramme : {warning}"})
            except MermaidError as exc:
                result.mermaid_error = str(exc)

    # Screens of the mockup: the frames of each Figma export (one screen, several, or a page).
    # A frame exported again in a later file replaces the earlier one.
    for meta, payload in figma_files:
        read = payload if isinstance(payload, ConvertedFile) else convert_file(meta, payload)
        for frame_id, info in read.frames.items():
            result.frames.pop(frame_id, None)
            result.frames[frame_id] = info
        result.roots.update(read.roots)
        result.report.add(read.report)
        result.local_component_keys |= read.component_keys
        result.figma_error = read.summary["error"] or result.figma_error
        result.files.append(read.summary)

    # Screens composed in ProtoLab: frames like the others.
    if project.get("free_screens"):
        libraries = [project.get("library"), global_library]
        theme, sources = theme_from(libraries), free_screens.sources(libraries, dict(result.roots))
        react_names = {item["id"]: item["name"] for item in (result.react.get("saved") or {}).get("components") or []}
        for screen in project["free_screens"]:
            frame_id = free_screens.frame_id(screen["id"])
            result.frames[frame_id] = {"id": frame_id, "name": screen["name"], "width": screen["width"], "height": screen["height"], "file": None, "free": screen["id"]}
            result.roots[frame_id] = free_screens.build(screen, theme, sources, react_names)

    # The tree, when the user built one, is the structure: its cards say which mockup is which screen.
    tree_data = project.get("tree") or {}
    if tree_data.get("cards"):
        result.structure = tree_structure(tree_data, result.frames, sitemap, flows)
        result.source = "tree"
        result.mermaid_error = None

    # Frames ↔ screens of the flow: by name, unless the user chose.
    flow_screens = result.structure["screens"]
    automatic_scored = _match_scored(
        [(screen["id"], [screen["name"]] + ([] if result.source == "mapline" else [screen["id"].replace("_", " ")])) for screen in flow_screens],
        [(frame_id, [frame["name"]]) for frame_id, frame in result.frames.items()],
    )
    automatic = {key: value for key, (value, _) in automatic_scored.items()}
    spec_names = [(spec_id, [spec_title(markdown, spec_id)]) for spec_id, markdown in specs.items()]
    spec_meta = {spec["id"]: spec for spec in project.get("specs") or []}
    spec_names = [(spec_id, names + [spec_meta.get(spec_id, {}).get("name", "").rsplit(".", 1)[0]]) for spec_id, names in spec_names]
    automatic_specs = _match([(screen["id"], [screen["name"]]) for screen in flow_screens], spec_names)

    used_frames: set[str] = set()
    names = {screen["id"]: screen["name"] for screen in flow_screens}
    for screen in flow_screens:
        override = overrides.get(screen["id"]) or {}
        manual = override.get("frame") is not None or result.source == "tree"
        frame_id = screen.get("frame") if result.source == "tree" else override.get("frame") if manual else automatic.get(screen["id"])
        frame_id = frame_id if frame_id in result.frames else None
        if screen.get("optional") and not frame_id:
            result.missing_extras.append({"id": screen["id"], "name": screen["name"], **(screen.get("mapline") or {})})
            continue
        if frame_id:
            used_frames.add(frame_id)
        if screen.get("alt") in result.frames:
            used_frames.add(screen["alt"])
        spec_id = override.get("spec") if override.get("spec") is not None else automatic_specs.get(screen["id"])
        spec_id = spec_id if spec_id in specs else None
        result.screens.append({
            "id": screen["id"],
            "name": override.get("name") or screen["name"],
            "module": screen["module"],
            "frame": frame_id,
            "alt": screen.get("alt") if screen.get("alt") in result.frames else None,
            "spec": spec_id,
            "kind": "figma" if frame_id else "deduced",
            "excluded": bool(override.get("excluded")),
            "links": [{**link, "target_name": names.get(link["target"], link["target"])} for link in screen["links"]],
            "match": ("manual" if manual else "auto") if frame_id else None,
            "match_score": None if manual or not frame_id else automatic_scored[screen["id"]][1],
            "mapline": screen.get("mapline"),
            "states": [],
        })
        # The states of a card: the same screen in another situation (empty, error, filter open…),
        # each a screen of its own that keeps the links of the card.
        for state in screen.get("states") or []:
            if state["frame"] in used_frames:
                continue
            used_frames.add(state["frame"])
            state_id = state_screen_id(screen["id"], state["frame"])
            state_override = overrides.get(state_id) or {}
            result.screens[-1]["states"].append({"id": state_id, "name": state["name"], "scenario": scenario_of(state["name"])})
            result.screens.append({
                "id": state_id, "name": f"{screen['name']} · {state['name']}", "module": screen["module"], "frame": state["frame"],
                "spec": spec_id, "kind": "figma", "excluded": bool(state_override.get("excluded")),
                "links": [{**link, "target_name": names.get(link["target"], link["target"])} for link in screen["links"]],
                "match": "manual", "match_score": None, "mapline": {**(screen.get("mapline") or {}), "extras": []},
                "states": [], "state_of": screen["id"],
            })
            names[state_id] = result.screens[-1]["name"]
    kept = {screen["id"] for screen in result.screens}
    for screen in result.screens:
        screen["links"] = [link for link in screen["links"] if link["target"] in kept]
    result.modules = [{**module, "screens": [sid for sid in module["screens"] if sid in kept]} for module in result.structure["modules"]]

    # Frames that are not in the flow still become screens: the Figma links may lead to them.
    leftovers = [frame_id for frame_id in result.frames if frame_id not in used_frames]
    if leftovers:
        if flow_screens:
            result.modules.append({**FIGMA_ONLY_MODULE, "screens": []})
        else:
            result.modules.append({"id": OTHER_MODULE["id"], "title": "Écrans", "screens": []})
        module = result.modules[-1]
        frame_specs = _match([(frame_id, [result.frames[frame_id]["name"]]) for frame_id in leftovers], spec_names)
        for frame_id in leftovers:
            screen_id = f"figma_{frame_id.replace(':', '_').replace(';', '_')}"
            override = overrides.get(screen_id) or {}
            spec_id = override.get("spec") if override.get("spec") is not None else frame_specs.get(frame_id)
            module["screens"].append(screen_id)
            result.screens.append({
                "id": screen_id,
                "name": override.get("name") or result.frames[frame_id]["name"],
                "module": module["id"],
                "frame": frame_id,
                "spec": spec_id if spec_id in specs else None,
                "kind": "figma_only" if flow_screens else "figma",
                "excluded": bool(override.get("excluded")),
                "links": [],
                "match": None,
                "match_score": None,
                "mapline": None,
                "states": [],
            })

    start_override = (project.get("overrides") or {}).get("start")
    active = [screen for screen in result.screens if not screen["excluded"]]
    active_ids = {screen["id"] for screen in active}
    result.start = (
        start_override if start_override in active_ids else result.structure.get("start") if result.structure.get("start") in active_ids
        else next((screen["id"] for screen in active if screen.get("frame") in (project.get("figma_flows") or [])), None)
        or next((screen["id"] for screen in active if screen["kind"] == "figma" and normalize(screen["name"]) in ENTRANCES), None)
        or (active[0]["id"] if active else None)
    )
    _complete_mockups(project, result, global_library)
    _coherence(result)
    result.inventory = inventory(result.report.as_dict()["instances"], project.get("library"), global_library, result.local_component_keys)
    if result.inventory["counts"]["missing"]:
        result.warnings.append({
            "level": "warning",
            "message": plural(result.inventory["counts"]["missing"], "composant de la maquette introuvable dans les bibliothèques importées : il est affiché tel que dans la maquette, sans ses autres états.",
                              "composants de la maquette introuvables dans les bibliothèques importées : ils sont affichés tels que dans la maquette, sans leurs autres états."),
        })
    return result


def _complete_mockups(project: dict[str, Any], result: Assembly, global_library: dict[str, Any] | None) -> None:
    """The texts changed and the blocks added to the mockups in ProtoLab: from here on, layers like the others."""
    changed = {screen_id: layout for screen_id, layout in (project.get("layout") or {}).items() if layout.get("added") or layout.get("texts") or layout.get("editable")}
    frames = {screen["id"]: screen["frame"] for screen in result.screens if screen["id"] in changed and screen["frame"] in result.roots}
    if not frames:
        return
    libraries = [project.get("library"), global_library]
    theme, sources = theme_from(libraries), free_screens.sources(libraries, dict(result.roots))
    react_names = {item["id"]: item["name"] for item in (result.react.get("saved") or {}).get("components") or []}
    for screen_id, frame_id in frames.items():
        result.roots[frame_id] = free_screens.complete(result.roots[frame_id], changed[screen_id], theme, sources, react_names)


def _chosen_mapline(project: dict[str, Any], mapline: dict[str, Any] | None) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    """The sitemap and the flows the user chose in the imported Mapline project."""
    choice = project.get("mapline") or {}
    if not mapline or not choice:
        return None, []
    sitemaps = mapline.get("sitemaps") or []
    doc = next((item for item in sitemaps if item["id"] == choice.get("sitemap_id")), sitemaps[0] if sitemaps else None)
    flows = [item for item in mapline.get("flows") or [] if item["id"] in (choice.get("flows") or [])]
    return (doc["sitemap"] if doc else None), flows


def _frame_to_screen(result: Assembly) -> dict[str, str]:
    return {screen["frame"]: screen["id"] for screen in result.screens if screen["frame"] and not screen["excluded"]}


def _coherence(result: Assembly) -> None:
    """Gaps between the flow and the mockup, shown before generating."""
    deduced = [screen["name"] for screen in result.screens if screen["kind"] == "deduced" and not screen["excluded"]]
    if deduced:
        result.warnings.append({"level": "info", "message": f"Sans maquette, générés en version simple : {', '.join(deduced)}."})
    outside = [screen["name"] for screen in result.screens if screen["kind"] == "figma_only" and not screen["excluded"]]
    where = "de l’arborescence" if result.source == "mapline" else "du diagramme"
    if outside and result.source == "tree":
        result.warnings.append({"level": "info", "message": f"Maquettes pas encore rangées dans le plan : {', '.join(outside)}."})
    elif outside:
        result.warnings.append({"level": "warning", "message": f"Maquettes absentes {where} : {', '.join(outside)}. Rattachez-les à un écran ou excluez-les."})
    if result.missing_extras:
        result.warnings.append({"level": "info", "message": f"Modales et messages prévus sans maquette : {', '.join(item['name'] for item in result.missing_extras)}."})
    frame_to_screen = _frame_to_screen(result)
    flow_links = {(screen["id"], link["target"]) for screen in result.screens for link in screen["links"]}
    names = {screen["id"]: screen["name"] for screen in result.screens}
    reported: set[tuple[str, str]] = set()
    for screen in result.screens:
        root = result.roots.get(screen["frame"] or "")
        if not root or screen["kind"] == "figma_only":
            continue
        for node in iter_nodes(root):
            nav = node.get("nav") or {}
            if nav.get("kind") != "navigate":
                continue
            target = frame_to_screen.get(nav.get("frame"))
            if target is None:
                if (screen["id"], nav.get("frame")) not in reported:
                    reported.add((screen["id"], nav.get("frame")))
                    result.warnings.append({"level": "warning", "message": f"« {screen['name']} » : un lien Figma mène à un écran qui n’a pas été importé (ignoré)."})
            elif result.source == "mermaid" and flow_links and (screen["id"], target) not in flow_links and target != screen["id"] and (screen["id"], target) not in reported:
                reported.add((screen["id"], target))
                result.warnings.append({"level": "info", "message": f"Lien Figma « {screen['name']} » → « {names.get(target)} » absent du diagramme."})
    by_screen: dict[str, int] = {}
    for zone in result.report.absolute_zones:
        by_screen[zone["screen"]] = by_screen.get(zone["screen"], 0) + 1
    for screen_name, count in by_screen.items():
        result.warnings.append({"level": "warning", "message": f"« {screen_name} » : {plural(count, 'zone sans auto-layout, affichée', 'zones sans auto-layout, affichées')} à taille fixe."})


def _texts(node: dict[str, Any]) -> str:
    return " ".join(child.get("text", "") for child in iter_nodes(node) if child.get("type") == "text").strip()


AUTOWIRE_DEFAULT = {"children": True, "back": True, "next": True}
BACK_WORDS = ("retour", "annuler", "fermer", "precedent", "abandonner", "back", "cancel", "close", "previous")
NEXT_WORDS = ("valider", "envoyer", "enregistrer", "confirmer", "continuer", "suivant", "terminer", "submit", "send", "save", "next", "continue")


def autowire_rules(project: dict[str, Any]) -> dict[str, bool]:
    return {**AUTOWIRE_DEFAULT, **{key: bool(value) for key, value in (project.get("autowire") or {}).items() if key in AUTOWIRE_DEFAULT}}


def _starts_with(text: str, words: tuple[str, ...]) -> bool:
    key = normalize(text)
    return any(key == word or key.startswith(word + " ") for word in words)


def _tree_places(screens: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """For each screen: where « Retour » and « Valider » lead, from the tree (or the sitemap)."""
    by_id = {screen["id"]: screen for screen in screens}
    parent_of = {screen["id"]: (screen.get("mapline") or {}).get("parent") for screen in screens}
    children: dict[str | None, list[str]] = {}
    for screen in screens:
        if screen.get("state_of") or (screen.get("mapline") or {}).get("extra_kind"):
            continue
        children.setdefault(parent_of[screen["id"]], []).append(screen["id"])
    places = {}
    for screen in screens:
        own = screen.get("state_of") or screen["id"]
        parent = parent_of.get(own)
        siblings = children.get(parent, [])
        following = siblings[siblings.index(own) + 1:] if own in siblings else []
        kids = children.get(own, [])
        places[screen["id"]] = {
            "parent": parent if parent in by_id else None,
            "next": kids[0] if kids else (following[0] if following else None),
            "overlay": bool((screen.get("mapline") or {}).get("extra_kind")),
        }
    return places


def _resolve_navigation(root: dict[str, Any], screen: dict[str, Any], frame_to_screen: dict[str, str],
                        place: dict[str, Any] | None = None, rules: dict[str, bool] | None = None) -> dict[str, Any]:
    """Figma links point to frames: point them to screens. A button without a Figma link whose
    text is the label of a link of the flow ("Envoyer") leads where the flow says. With the tree,
    « Retour », « Annuler » lead back to the parent card (or close the modal), and « Valider »,
    « Envoyer » to the next card."""
    rules = rules or AUTOWIRE_DEFAULT
    place = place or {}
    by_label: dict[str, dict[str, Any]] = {}
    for link in screen["links"]:
        if link["label"] and not link.get("conditions") and (rules["children"] or link.get("source") not in ("sitemap", "tree")):
            by_label.setdefault(normalize(link["label"]), link)

    def visit(node: dict[str, Any]) -> dict[str, Any]:
        node = dict(node)
        if node.get("reactions"):
            node["reactions"] = _resolve_reactions(node["reactions"], frame_to_screen)
            if not node["reactions"]:
                node.pop("reactions")
        nav = node.get("nav")
        if nav and nav.get("kind") == "navigate":
            target = frame_to_screen.get(nav.get("frame"))
            node["nav"] = {**nav, "screen": target} if target else None
            if not target:
                node.pop("nav")
        elif not nav and (node.get("role") == "button" or (node.get("component") and node.get("role") not in ("input", "checkbox"))):
            text = _texts(node)
            link = by_label.get(normalize(text))
            if link:
                # The outermost element whose text is the name of a planned link leads there.
                node["nav"] = {"kind": "navigate", "screen": link["target"], "from_flow": True, "source": link.get("source") or "flow"}
                return node
            if rules["back"] and text and _starts_with(text, BACK_WORDS):
                parent = place.get("parent")
                node["nav"] = ({"kind": "back", "from_flow": True, "source": "auto", "rule": "back"} if place.get("overlay") or not parent
                               else {"kind": "navigate", "screen": parent, "from_flow": True, "source": "auto", "rule": "back"})
                return node
            if rules["next"] and text and place.get("next") and _starts_with(text, NEXT_WORDS):
                node["nav"] = {"kind": "navigate", "screen": place["next"], "from_flow": True, "source": "auto", "rule": "next"}
                return node
        if node.get("children"):
            node["children"] = [visit(child) for child in node["children"]]
        return node

    return visit(root)


def _resolve_reactions(reactions: list[dict[str, Any]], frame_to_screen: dict[str, str]) -> list[dict[str, Any]]:
    """The Figma interactions point to frames: to screens in the model. An action towards a frame that
    is not a screen of the prototype is left out."""
    def actions_of(actions: list[dict[str, Any]]) -> list[dict[str, Any]]:
        out = []
        for action in actions or []:
            if action.get("kind") in ("navigate", "overlay", "swap"):
                target = frame_to_screen.get(str(action.get("frame")))
                if not target:
                    continue
                action = {**{key: value for key, value in action.items() if key != "frame"}, "screen": target}
            elif action.get("kind") == "if":
                action = {**action, "blocks": [{**block, "actions": actions_of(block.get("actions") or [])} for block in action.get("blocks") or []]}
            out.append(action)
        return out

    resolved = []
    for reaction in reactions:
        actions = actions_of(reaction.get("actions") or [])
        if actions:
            resolved.append({**reaction, "actions": actions})
    return resolved


def build_model(project: dict[str, Any], result: Assembly, global_library: dict[str, Any] | None) -> dict[str, Any]:
    frame_to_screen = _frame_to_screen(result)
    analysis = project.get("analysis") or {}
    behaviors = project.get("behaviors") or {}
    active_ids = {screen["id"] for screen in result.screens if not screen["excluded"]}
    rules = autowire_rules(project)
    # Wiring by the tree: only when the structure has a tree of screens (tree or sitemap).
    places = _tree_places([screen for screen in result.screens if not screen["excluded"]]) if result.source in ("tree", "mapline") else {}
    # What each link would be with all the rules at work: a rule turned off still says what it would do.
    every = {**AUTOWIRE_DEFAULT, "back": bool(places), "next": bool(places)}
    if not places:
        rules = {**rules, "back": False, "next": False}
    automatic = Automatic(project)
    names = {screen["id"]: screen["name"] for screen in result.screens}
    screens = []
    for screen in result.screens:
        if screen["excluded"]:
            continue
        root = result.roots.get(screen["frame"] or "")
        frame = result.frames.get(screen["frame"] or "") or {}
        active_links = [link for link in screen["links"] if link["target"] in {s["id"] for s in result.screens if not s["excluded"]}]
        layout = (project.get("layout") or {}).get(screen["id"])
        drawn = None
        if root:
            known = automatic.fields(screen["id"], root, bool(frame.get("free")))
            wired = [layout_ops.apply(_resolve_navigation(known, {**screen, "links": active_links}, frame_to_screen, places.get(screen["id"]), at_work), layout)
                     for at_work in ([rules] if rules == every else [rules, every])]
            drawn = kept_values.apply(automatic.dock(screen["id"], automatic.links(screen["id"], wired[0], wired[-1], names)), (layout or {}).get("kept"))
        screens.append({
            "id": screen["id"],
            "name": screen["name"],
            "module": screen["module"],
            "kind": "figma" if root else "deduced",
            "width": frame.get("width") or 390,
            "height": frame.get("height") or 844,
            "root": drawn,
            "layout_changes": layout_ops.differences(root, layout),
            "links": [{"target": link["target"], "label": link["label"], "conditions": link["conditions"], "source": link.get("source") or "flow"} for link in active_links],
            "note": (screen.get("mapline") or {}).get("note") or "",
            "groups": [{"container": group["container"], "template": group["template"], "texts": [text["id"] for text in group["texts"]]}
                       for group in repeat_groups(root) if not _is_control_row(root, group)] if root else [],
            "overlay": _overlay(root, screen.get("mapline") or {}),
            "status": (screen.get("mapline") or {}).get("status"),
            "states": [state for state in screen.get("states") or [] if state["id"] in active_ids],
            **({"state_of": screen["state_of"]} if screen.get("state_of") else {}),
            **({"free": frame["free"]} if frame.get("free") else {}),
            "behaviors": {key: value for key, value in (behaviors.get(screen["id"]) or {}).items() if key in KINDS},
        })
    # Data and fields read in the Figma layers ({{…}}, lists, labels): the base the behaviours set in ProtoLab refine.
    figma_variables, figma_collections = figma_data.variables_model(project)
    lasting: list[str] = []
    figma_entities, figma_seed = figma_data.apply(screens, analysis, bool(project.get("direct")), figma_variables, lasting)
    starts_empty: list[str] = []
    if project.get("direct"):
        # What one types, chooses or adds is found again further on; « Panier vide » is a state of « Panier ».
        if result.source not in ("tree", "mapline"):
            planned = {screen["id"] for screen in screens if screen.get("state_of")}
            memory.pair_states(screens)
            automatic.states(screens, planned)
        known = {entity["name"] for entity in analysis.get("entities") or []}
        starts_empty = [name for name in memory.apply(screens, behaviors) if name not in known]
        living_data.apply(screens, (analysis.get("entities") or []) + figma_entities, {**figma_seed, **(analysis.get("seed") or {})}, lasting, figma_variables, behaviors)
    all_entities = figma_data.apply_labels(figma_data.drawn_tables.in_order((analysis.get("entities") or []) + figma_entities, screens), project.get("data_labels") or {})
    all_seed = {**figma_seed, **(analysis.get("seed") or {})}
    starts_empty = automatic.read(screens, all_entities, all_seed, starts_empty)
    modules = [
        {"id": module["id"], "title": module["title"], "screens": [sid for sid in module["screens"] if any(s["id"] == sid for s in screens)]}
        for module in result.modules
    ]
    if not result.frames:
        reference = (390, 844)
    else:
        first = next(iter(result.frames.values()))
        reference = (first["width"], first["height"])
    for screen in screens:
        if screen["kind"] == "deduced":
            screen["width"], screen["height"] = reference
    images = project.get("images") or {}
    base = f"/api/projects/{project.get('id', '')}/images/"
    renders = images.get("renders") or {}
    for screen, source in zip(screens, [item for item in result.screens if not item["excluded"]]):
        render = renders.get(source["frame"] or "")
        screen["reference"] = base + render if render else None
    model = {
        "images": {ref: base + name for ref, name in (images.get("fills") or {}).items()},
        "variants": _variants(screens, [project.get("library"), global_library]),
        "profiles": [{"id": item["id"], "name": item["name"], "start": item.get("start") if item.get("start") in {s["id"] for s in screens} else None}
                     for item in project.get("profiles") or []],
        "model_version": MODEL_VERSION,
        "project": project.get("name", ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "start": result.start,
        "modules": [module for module in modules if module["screens"]],
        "screens": screens,
        "entities": all_entities,
        "seed": all_seed,
        "theme": theme_from([project.get("library"), global_library]),
    }
    if starts_empty:
        # The basket: empty when the test starts elsewhere, then filled by what is added.
        model["starts_empty"] = starts_empty
    # The components as set in ProtoLab: the variant of each state, the animation, the changes of look.
    model["components"] = model_components(component_catalog(model, project.get("components")))
    model["settings"] = {"transition": "slide", "loading": True, "loading_ms": 800, "gestures": True, **(project.get("prototype") or {})}
    model["variables"] = project.get("variables") or []
    # Figma variables (set variable, conditions, texts and colours bound to them, modes).
    model["figma_variables"], model["figma_collections"] = figma_variables, figma_collections
    if lasting:
        # What became of a row (cancelled, booked): kept with the data, until « Réinitialiser ».
        model["lasting"] = lasting
    # Fields whose typed value a text can show (« shows what was typed in … »).
    model["typed_fields"] = figma_data.typed_fields(model["screens"])
    # The other format of a screen (desktop beside mobile): same links and behaviours, by layer names.
    by_id = {screen["id"]: screen for screen in model["screens"]}
    for source in result.screens:
        screen = by_id.get(source["id"])
        alt_root = result.roots.get(source.get("alt") or "")
        if not screen or not alt_root or not screen.get("root"):
            continue
        frame = result.frames[source["alt"]]
        resolved = _resolve_navigation(alt_root, {**source, "links": screen["links"]}, frame_to_screen, places.get(screen["id"]), rules)
        mapping = _same_layers(screen["root"], resolved)
        changed = (project.get("layout") or {}).get(source["id"]) or {}
        marks = changed.get("editable") or {}
        resolved = editable.apply(resolved, {mapping[node_id]: on for node_id, on in marks.items() if node_id in mapping})
        resolved = kept_values.apply(resolved, {mapping[node_id]: values for node_id, values in (changed.get("kept") or {}).items() if node_id in mapping})
        resolved = automatic.alike(screen["id"], resolved, mapping)
        screen["alt"] = {
            "width": frame.get("width") or 1440, "height": frame.get("height") or 900, "root": resolved,
            "behaviors": _remap(screen["behaviors"], mapping),
            "groups": [{"container": group["container"], "template": group["template"], "texts": [text["id"] for text in group["texts"]]}
                       for group in repeat_groups(resolved) if not _is_control_row(resolved, group)],
        }
    react = react_components.apply(model["screens"], result.react.get("saved"), result.react.get("stored") or {}, result.react.get("links"))
    if react:
        model["react"] = react
    model["font_families"] = fonts.families([model["screens"], model["variants"]])
    model["fonts"] = fonts.for_model(project, model["font_families"])
    automatic.tell(model)
    return model


def _layer_paths(root: dict[str, Any]) -> dict[str, str]:
    """Node id → path of layer names ("/Header/Button", "/List/Item#2")."""
    paths: dict[str, str] = {}

    def visit(node: dict[str, Any], path: str) -> None:
        paths[node["id"]] = path
        seen: dict[str, int] = {}
        for child in node.get("children") or []:
            name = child.get("name") or ""
            seen[name] = seen.get(name, 0) + 1
            visit(child, f"{path}/{name}{'#' + str(seen[name]) if seen[name] > 1 else ''}")

    visit(root, "")
    return paths


def _same_layers(main: dict[str, Any], other: dict[str, Any]) -> dict[str, str]:
    """Node of the main format → node of the other format with the same layer path (or, failing
    that, the same unique layer name)."""
    main_paths, other_paths = _layer_paths(main), _layer_paths(other)
    by_path = {path: node_id for node_id, path in other_paths.items()}
    names_other: dict[str, list[str]] = {}
    for node in iter_nodes(other):
        names_other.setdefault(node.get("name") or "", []).append(node["id"])
    names_main: dict[str, int] = {}
    for node in iter_nodes(main):
        names_main[node.get("name") or ""] = names_main.get(node.get("name") or "", 0) + 1
    mapping = {}
    nodes_main = {node["id"]: node for node in iter_nodes(main)}
    for node_id, path in main_paths.items():
        if path in by_path:
            mapping[node_id] = by_path[path]
        else:
            name = nodes_main[node_id].get("name") or ""
            if names_main.get(name) == 1 and len(names_other.get(name, [])) == 1:
                mapping[node_id] = names_other[name][0]
    return mapping


def _remap(value: Any, mapping: dict[str, str]) -> Any:
    """The behaviours of a screen, moved onto the layers of its other format."""
    if isinstance(value, dict):
        return {mapping.get(key, key): _remap(item, mapping) for key, item in value.items()}
    if isinstance(value, list):
        return [_remap(item, mapping) for item in value]
    if isinstance(value, str):
        return mapping.get(value, value)
    return value


def _is_control_row(root: dict[str, Any], group: dict[str, Any]) -> bool:
    """Fields, buttons or checkboxes one after the other are a form, not a list of data."""
    items = [node for node in iter_nodes(root) if node["id"] in group["items"]]
    template = next((node for node in items if node["id"] == group["template"]), {})
    return template.get("role") in ("input", "checkbox", "button") or any(node.get("typed") for item in items for node in iter_nodes(item))


def _overlay(root: dict[str, Any] | None, place: dict[str, Any]) -> dict[str, Any] | None:
    """How a screen opens over the current one: the overlay settings of its Figma frame, else a
    modal or a message of the Mapline sitemap."""
    if root and root.get("overlay"):
        return root["overlay"]
    kind = place.get("extra_kind")
    if kind in ("error", "success", "info"):
        return {"position": "TOP_CENTER", "background": None, "close_outside": True, **({"auto_close": 4000} if kind != "error" else {})}
    if kind == "modal" or place.get("modal"):
        return {"position": "CENTER", "background": "rgba(16, 24, 40, 0.45)", "close_outside": True}
    return None


def _variants(screens: list[dict[str, Any]], libraries: list[dict[str, Any] | None]) -> dict[str, list[dict[str, Any]]]:
    """Every variant of the component sets the screens use, taken from the libraries (project first):
    the player swaps an instance for its Hover, Error, Disabled or Checked variant."""
    used: set[str] = set()
    for screen in screens:
        for node in iter_nodes(screen["root"] or {}):
            set_key = (node.get("component") or {}).get("setKey")
            if set_key:
                used.add(set_key)
    variants: dict[str, list[dict[str, Any]]] = {}
    seen: set[str] = set()
    for library in libraries:
        for component in merged_components(library):
            set_key, key = component.get("setKey"), component.get("key") or component.get("id")
            if set_key in used and component.get("tree") and key not in seen:
                seen.add(key)
                variants.setdefault(set_key, []).append({"name": component.get("name", ""), "props": component.get("props") or {}, "tree": component["tree"]})
    return variants


def figma_summary(result: Assembly) -> dict[str, Any]:
    report = result.report.as_dict()
    return {
        "files": result.files,
        "frames": sum(1 for frame in result.frames.values() if not frame.get("free")),
        "interactions": report["interactions"],
        "instances": sum(item["count"] for item in report["instances"]),
        "images": report["images"],
        "icons_without_geometry": report["icons_without_geometry"],
        "absolute_zones": len(report["absolute_zones"]),
        "error": result.figma_error,
    }
