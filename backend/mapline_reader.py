"""Reads a Mapline project (.mapline): its sitemap gives the screens of the prototype, and its user
flows, when chosen, give the path between them. No model involved.

A .mapline file is a JSON object {"version": 2, "title", "docs": [...]}; ProtoLab keeps only the
documents of kind "sitemap" and "flow" (mission maps and personas, photos included, are dropped).

Sitemap → structure, in the same shape as the one built from the Mermaid flow
(structure_builder.build_structure):
    - every box of the tree is a screen; a parent leads to its children, labelled with their name
      (a button "Mes demandes" on the parent then leads there without anything to wire);
    - "also" (a second path, drawn dashed in Mapline) adds a link from that other screen;
    - global screens (account, sign in…) can be reached from every screen;
    - modals and messages of a screen are expected frames: they become screens when the mockup
      has them, and are listed as missing otherwise.
Flows → links between the screens their cards are linked to, through choices (a condition) and
activities without a screen (an action of the system), like the Mermaid flow.
"""
from __future__ import annotations

import re
from typing import Any

from mermaid_reader import MermaidGraph, MermaidNode
from structure_builder import _links_from, _outgoing

GLOBAL_MODULE = {"id": "ml_globaux", "title": "Écrans globaux"}
STATUS_LABELS = {"existing": "existant", "new": "à faire", "redo": "à refaire"}
EXTRA_LABELS = {"modal": "fenêtre", "error": "message d’erreur", "success": "message de succès", "info": "message d’information"}
MAX_TEXT = 2000


class MaplineError(ValueError):
    """The file is not a Mapline project ProtoLab can read."""


def screen_id(raw_id: str) -> str:
    return "ml_" + re.sub(r"[^A-Za-z0-9_]", "_", str(raw_id))[:60]


def extra_id(raw_id: str) -> str:
    return "mlx_" + re.sub(r"[^A-Za-z0-9_]", "_", str(raw_id))[:60]


def _text(value: Any, limit: int = 200) -> str:
    return str(value or "").strip()[:limit]


def _clean_screen(raw: Any, depth: int = 0) -> dict[str, Any] | None:
    if not isinstance(raw, dict) or not raw.get("id") or depth > 30:
        return None
    screen: dict[str, Any] = {
        "id": str(raw["id"]),
        "name": _text(raw.get("name")) or "Écran sans nom",
        "status": raw.get("status") if raw.get("status") in STATUS_LABELS else "new",
        "children": [child for child in (_clean_screen(item, depth + 1) for item in raw.get("children") or []) if child],
    }
    if raw.get("kind") == "modal":
        screen["kind"] = "modal"
    if _text(raw.get("note"), MAX_TEXT):
        screen["note"] = _text(raw.get("note"), MAX_TEXT)
    also = [str(item) for item in raw.get("also") or [] if isinstance(item, str)]
    if also:
        screen["also"] = also
    links = [
        {"kind": link.get("kind"), "docId": str(link.get("docId")), "id": str(link.get("id"))}
        for link in raw.get("links") or [] if isinstance(link, dict) and link.get("kind") in ("node", "step")
    ]
    if links:
        screen["links"] = links
    extras = [
        {"id": str(extra["id"]), "kind": extra.get("kind") if extra.get("kind") in EXTRA_LABELS else "info", "name": _text(extra.get("name")) or "Sans nom"}
        for extra in raw.get("extras") or [] if isinstance(extra, dict) and extra.get("id")
    ]
    if extras:
        screen["extras"] = extras
    return screen


def _clean_sitemap(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict) or not isinstance(raw.get("roots"), list):
        return None
    return {
        "roots": [screen for screen in (_clean_screen(item) for item in raw["roots"]) if screen],
        "globals": [screen for screen in (_clean_screen(item) for item in raw.get("globals") or []) if screen],
    }


def _clean_flow(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict) or not isinstance(raw.get("nodes"), list):
        return None
    nodes = [
        {"id": str(node["id"]), "kind": node.get("kind") if node.get("kind") in ("start", "end", "activity", "choice") else "activity", "text": _text(node.get("text"), 300)}
        for node in raw["nodes"] if isinstance(node, dict) and node.get("id")
    ]
    ids = {node["id"] for node in nodes}
    links = [
        {"from": str(link["from"]), "to": str(link["to"]), "label": _text(link.get("label"))}
        for link in raw.get("links") or [] if isinstance(link, dict) and str(link.get("from")) in ids and str(link.get("to")) in ids
    ]
    return {"nodes": nodes, "links": links}


def read_mapline(payload: Any) -> dict[str, Any]:
    """The sitemaps and flows of a Mapline file. Also accepts a single sitemap document, or a bare
    sitemap ({"roots": [...], "globals": [...]})."""
    if not isinstance(payload, dict):
        raise MaplineError("Ce fichier n’est pas un projet Mapline.")
    if isinstance(payload.get("docs"), list):
        docs = payload["docs"]
    elif payload.get("kind") in ("sitemap", "flow"):
        docs = [payload]
    elif isinstance(payload.get("roots"), list):
        docs = [{"id": "sitemap", "kind": "sitemap", "name": "", "sitemap": payload}]
    else:
        raise MaplineError("Ce fichier n’est pas un projet Mapline : ouvrez le fichier .mapline enregistré par Mapline.")
    result: dict[str, Any] = {"title": _text(payload.get("title")), "sitemaps": [], "flows": []}
    for doc in docs:
        if not isinstance(doc, dict):
            continue
        name = _text(doc.get("name"))
        doc_id = str(doc.get("id") or f"doc{len(result['sitemaps']) + len(result['flows'])}")
        if doc.get("kind") == "sitemap":
            sitemap = _clean_sitemap(doc.get("sitemap"))
            if sitemap:
                result["sitemaps"].append({"id": doc_id, "name": name or f"Arborescence {len(result['sitemaps']) + 1}", "sitemap": sitemap})
        elif doc.get("kind") == "flow":
            flow = _clean_flow(doc.get("flow"))
            if flow:
                result["flows"].append({"id": doc_id, "name": name or f"Flow {len(result['flows']) + 1}", "flow": flow})
    if not result["sitemaps"]:
        raise MaplineError("Ce projet Mapline ne contient pas d’arborescence (sitemap). Créez-en une dans Mapline, enregistrez, puis importez à nouveau.")
    return result


def _walk(screens: list[dict[str, Any]], parent: str | None = None, depth: int = 0):
    for screen in screens:
        yield screen, parent, depth
        yield from _walk(screen["children"], screen["id"], depth + 1)


def count_screens(sitemap: dict[str, Any]) -> int:
    return sum(1 for _ in _walk(sitemap["roots"])) + len(sitemap["globals"])


def linked_cards(sitemap: dict[str, Any], flow_id: str) -> int:
    """How many cards of a flow are linked to a screen of the sitemap."""
    return sum(1 for screen, _, _ in _walk(sitemap["roots"] + sitemap["globals"])
               for link in screen.get("links") or [] if link["kind"] == "node" and link["docId"] == flow_id)


def _flow_links(sitemap: dict[str, Any], flows: list[dict[str, Any]]) -> tuple[dict[str, list[dict[str, Any]]], str | None]:
    """Links between screens drawn by the flows, and the first screen of the first flow."""
    by_card: dict[tuple[str, str], str] = {}
    for screen, _, _ in _walk(sitemap["roots"] + sitemap["globals"]):
        for link in screen.get("links") or []:
            if link["kind"] == "node":
                by_card.setdefault((link["docId"], link["id"]), screen_id(screen["id"]))
    links: dict[str, list[dict[str, Any]]] = {}
    start = None
    for doc in flows:
        graph = MermaidGraph()
        remap: dict[str, str] = {}
        for node in doc["flow"]["nodes"]:
            target = by_card.get((doc["id"], node["id"]))
            if target:
                remap[node["id"]] = target
                graph.nodes.setdefault(target, MermaidNode(target, node["text"], "screen"))
            else:
                kind = {"choice": "decision", "start": "terminal", "end": "terminal"}.get(node["kind"], "action")
                remap[node["id"]] = f"card_{node['id']}"
                graph.nodes[remap[node["id"]]] = MermaidNode(remap[node["id"]], node["text"], kind)
        for link in doc["flow"]["links"]:
            source, target = remap[link["from"]], remap[link["to"]]
            if source != target:
                graph.edges.append({"source": source, "target": target, "label": link["label"]})
        outgoing = _outgoing(graph)
        for node in graph.nodes.values():
            if node.kind == "screen":
                for link in _links_from(graph, outgoing, node.id):
                    links.setdefault(node.id, []).append({**link, "source": "flow"})
        if start is None:
            for node in graph.nodes.values():
                if node.kind == "terminal" and not any(edge["target"] == node.id for edge in graph.edges):
                    reachable = _links_from(graph, outgoing, node.id)
                    if reachable:
                        start = reachable[0]["target"]
                        break
    return links, start


def sitemap_structure(sitemap: dict[str, Any], flows: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """The structure of the prototype from a sitemap (and the chosen flows)."""
    screens: list[dict[str, Any]] = []
    modules: list[dict[str, Any]] = []
    names: dict[str, str] = {}

    def add(screen: dict[str, Any], parent: str | None, depth: int, module: str, is_global: bool) -> dict[str, Any]:
        sid = screen_id(screen["id"])
        names[sid] = screen["name"]
        item = {
            "id": sid, "name": screen["name"], "module": module, "links": [],
            "mapline": {
                "parent": screen_id(parent) if parent else None, "depth": depth, "global": is_global,
                "status": screen["status"], "modal": screen.get("kind") == "modal", "note": screen.get("note", ""),
                "extras": [{"id": extra_id(extra["id"]), "kind": extra["kind"], "name": extra["name"]} for extra in screen.get("extras") or []],
            },
        }
        screens.append(item)
        return item

    for root in sitemap["roots"]:
        module = {"id": f"ml_mod_{screen_id(root['id'])[3:]}", "title": root["name"], "screens": []}
        modules.append(module)
        for screen, parent, depth in _walk([root]):
            module["screens"].append(add(screen, parent, depth, module["id"], False)["id"])
    if sitemap["globals"]:
        module = {**GLOBAL_MODULE, "screens": []}
        modules.append(module)
        for screen in sitemap["globals"]:
            module["screens"].append(add(screen, None, 0, module["id"], True)["id"])

    by_id = {screen["id"]: screen for screen in screens}

    def link(source: str, target: str, label: str, origin: str, conditions: list | None = None) -> None:
        if source == target or source not in by_id or target not in by_id:
            return
        links = by_id[source]["links"]
        entry = {"target": target, "label": label, "conditions": conditions or [], "via": [], "source": origin}
        if not any(l["target"] == target and l["label"] == label and l["conditions"] == entry["conditions"] for l in links):
            links.append(entry)

    for screen, parent, _ in _walk(sitemap["roots"]):
        if parent:
            link(screen_id(parent), screen_id(screen["id"]), screen["name"], "sitemap")
    for screen, _, _ in _walk(sitemap["roots"] + sitemap["globals"]):
        for other in screen.get("also") or []:
            link(screen_id(other), screen_id(screen["id"]), screen["name"], "sitemap")
    # Modals and messages: expected frames, children of their screen (only kept when the mockup has them).
    for screen in list(screens):
        for extra in screen["mapline"]["extras"]:
            names[extra["id"]] = extra["name"]
            item = {
                "id": extra["id"], "name": extra["name"], "module": screen["module"], "links": [], "optional": True,
                "mapline": {"parent": screen["id"], "depth": screen["mapline"]["depth"] + 1, "global": False, "status": "new",
                            "modal": True, "note": "", "extras": [], "extra_kind": extra["kind"]},
            }
            screens.append(item)
            by_id[item["id"]] = item
            module = next(m for m in modules if m["id"] == screen["module"])
            module["screens"].append(item["id"])
            link(screen["id"], extra["id"], extra["name"], "sitemap")
    flow_links, flow_start = _flow_links(sitemap, flows or [])
    for source, links in flow_links.items():
        for item in links:
            link(source, item["target"], item["label"], "flow", item["conditions"])
    for screen in screens:
        if not screen["mapline"]["global"] and not screen.get("optional"):
            for other in sitemap["globals"]:
                link(screen["id"], screen_id(other["id"]), other["name"], "global")
    for screen in screens:
        for item in screen["links"]:
            item["target_name"] = names.get(item["target"], item["target"])

    first = screen_id(sitemap["roots"][0]["id"]) if sitemap["roots"] else (screens[0]["id"] if screens else None)
    return {
        "screens": screens,
        "modules": modules,
        # The root of the tree, where the product starts; a flow may start further in (its first
        # screen is only a suggestion: the user picks the start of the test).
        "start": first,
        "flow_start": flow_start,
        "decisions": [],
        "actions": [],
        "source": "mapline",
    }
