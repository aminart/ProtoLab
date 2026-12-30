"""The summary of a project, sent back after every change of its sources."""
from __future__ import annotations

from typing import Any

import project_store as store
from api_common import assembly_of
from figma_reader import iter_nodes
from library_reader import library_summary
from mapline_reader import count_screens, linked_cards
from prototype_builder import Assembly, figma_summary

def overview(project: dict[str, Any]) -> dict[str, Any]:
    result = assembly_of(project)
    context = None
    if project.get("context"):
        document = result.context
        context = {
            **project["context"],
            "title": document.title if document else "",
            "sections": [section.title for section in document.sections if section.title and section.level <= 2] if document else [],
            "diagrams": len(document.mermaid) if document else 0,
            "screens": len(result.structure["screens"]),
            "modules": len([m for m in result.structure["modules"] if m["id"] != "_autres"]),
            "error": result.mermaid_error,
        }
    assigned = {screen["spec"]: screen["name"] for screen in result.screens if screen["spec"]}
    global_library = store.load_global_library()
    return {
        "id": project["id"],
        "name": project["name"],
        "updated_at": project.get("updated_at"),
        "context": context,
        "specs": [{**spec, "screen": assigned.get(spec["id"])} for spec in project.get("specs") or []],
        "figma": figma_summary(result) if result.files else None,
        "library": {**library_summary(project.get("library"), [global_library]), "inventory": result.inventory.get("counts")} if project.get("library") else None,
        "global_library": library_summary(global_library) if global_library else None,
        "analysis": analysis_summary(project),
        "direct": bool(project.get("direct")),
        "versions": project.get("versions") or [],
        "figma_previous": (project.get("figma_previous") or {}).get("at"),
        "mapline": _mapline_summary(project, result),
        "images": _images_summary(project, result),
        "fonts": [{key: item[key] for key in ("id", "family", "weight", "style")} for item in project.get("fonts") or []],
        "profiles": project.get("profiles") or [],
        "suggested_profiles": [item.get("name", "") for item in (project.get("analysis") or {}).get("profiles") or []
                               if item.get("name") and item.get("name") not in {p["name"] for p in project.get("profiles") or []}],
    }


def _images_summary(project: dict[str, Any], result: Assembly) -> dict[str, Any]:
    images = project.get("images") or {}
    fills = images.get("fills") or {}
    used = {(node.get("image") or {}).get("ref") for root in result.roots.values() for node in iter_nodes(root) if isinstance(node.get("image"), dict)}
    used.discard("")
    used.discard(None)
    renders = images.get("renders") or {}
    return {
        "fills": len(fills),
        "renders": sum(1 for frame_id in renders if frame_id in result.frames),
        "used": len(used),
        "missing": sorted(ref for ref in used if ref not in fills)[:50],
        "missing_count": sum(1 for ref in used if ref not in fills),
    }


def _mapline_summary(project: dict[str, Any], result: Assembly) -> dict[str, Any] | None:
    choice = project.get("mapline")
    data = store.read_mapline(project) if choice else None
    if not choice or not data:
        return None
    sitemaps = data.get("sitemaps") or []
    current = next((item for item in sitemaps if item["id"] == choice.get("sitemap_id")), sitemaps[0] if sitemaps else None)
    planned = [screen for screen in result.screens if screen.get("mapline")]
    return {
        "name": choice.get("name", ""),
        "imported_at": choice.get("imported_at", ""),
        "title": data.get("title", ""),
        "sitemap_id": current["id"] if current else None,
        "sitemaps": [{"id": item["id"], "name": item["name"], "screens": count_screens(item["sitemap"])} for item in sitemaps],
        "flows": [{"id": item["id"], "name": item["name"], "linked": linked_cards(current["sitemap"], item["id"]) if current else 0,
                   "used": item["id"] in (choice.get("flows") or [])} for item in data.get("flows") or []],
        "screens": len(planned),
        "with_mockup": sum(1 for screen in planned if screen["frame"]),
        "missing_extras": len(result.missing_extras),
        "outside": sum(1 for screen in result.screens if screen["kind"] == "figma_only" and not screen["excluded"]),
    }


def analysis_summary(project: dict[str, Any]) -> dict[str, Any] | None:
    analysis = project.get("analysis")
    if not analysis:
        return None
    return {
        "at": analysis.get("at"),
        "entities": [{"name": e["name"], "label": e["label"], "fields": len(e["fields"]), "records": len((analysis.get("seed") or {}).get(e["name"]) or [])} for e in analysis.get("entities") or []],
        "profiles": analysis.get("profiles") or [],
        "warnings": analysis.get("warnings") or [],
    }
