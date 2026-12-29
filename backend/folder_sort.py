"""A folder dropped as it is: what each file brings to the project.

The kinds are those of the imports of the app: "figma" (screens), "images", "library", "mapline",
"data", "fonts". A zip can bring several. Nothing is imported here."""
from __future__ import annotations

import io
import json
import re
import zipfile
from typing import Any

from context_reader import normalize
from figma_reader import FigmaError, default_page_id, list_pages, load_figma
from library_reader import LibraryError, read_library

IMAGES = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg")
FONTS = (".woff2", ".woff", ".ttf", ".otf")
LIBRARY_WORDS = re.compile(r"\b(bibliotheque|library|design system|composants|components|ui kit|tokens?|variables)\b")
# The order they are imported in: the images find their screens, the data their lists.
ORDER = ("library", "figma", "images", "mapline", "data", "fonts")


def _is_visible(name: str) -> bool:
    return "__MACOSX" not in name and not name.rsplit("/", 1)[-1].startswith(".")


def _json_kind(name: str, payload: Any) -> str | None:
    if isinstance(payload, dict):
        if payload.get("format") == "figma-library-export":
            return "library"
        if isinstance(payload.get("docs"), list) or isinstance(payload.get("roots"), list) or payload.get("kind") in ("sitemap", "flow"):
            return "mapline"
        try:
            pages = list_pages(load_figma(payload))
        except FigmaError:
            pages = None
        if pages is not None:
            page = next((page for page in pages if page["id"] == default_page_id(pages)), None)
            frames = (page or {}).get("_frames") or []
            components = bool(frames) and all(frame.get("type") in ("COMPONENT", "COMPONENT_SET") for frame in frames)
            named = LIBRARY_WORDS.search(normalize(name.rsplit(".", 1)[0]))
            has_components = any((entry or {}).get("componentSets") or (entry or {}).get("components")
                                 for entry in [payload, *(payload.get("nodes") or {}).values()] if isinstance(entry, dict))
            return "library" if not frames or components or (named and has_components) else "figma"
        try:
            read_library(payload, name)
            return "library"
        except LibraryError:
            pass
        if any(isinstance(value, list) and value and all(isinstance(item, dict) for item in value) for value in payload.values()):
            return "data"
    if isinstance(payload, list) and payload and all(isinstance(item, dict) for item in payload):
        return "data"
    return None


def kinds_of(name: str, raw: bytes, entries=None) -> tuple[list[str], str]:
    """The kinds of a file, or why it is left out. `entries` lists what a zip can safely give."""
    lower = name.lower()
    if lower.endswith(".fig"):
        return [], "ProtoLab ne lit pas les fichiers .fig : exportez les écrans avec le plugin Figma"
    if lower.endswith(IMAGES):
        return ["images"], ""
    if lower.endswith(FONTS):
        return ["fonts"], ""
    if lower.endswith(".mapline"):
        return ["mapline"], ""
    if lower.endswith(".csv"):
        return ["data"], ""
    if lower.endswith(".json"):
        try:
            kind = _json_kind(name, json.loads(raw.decode("utf-8-sig")))
        except (UnicodeDecodeError, ValueError):
            return [], "JSON invalide"
        return ([kind], "") if kind else ([], "contenu non reconnu")
    if lower.endswith(".zip"):
        try:
            with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                found = set()
                for info in entries(archive):
                    if info.is_dir() or not _is_visible(info.filename) or info.filename.lower().endswith(".zip"):
                        continue
                    is_json = info.filename.lower().endswith(".json")
                    # The name of the zip can say it is a library.
                    label = f"{name.rsplit('.', 1)[0]} {info.filename}"
                    found.update(kinds_of(label, archive.read(info) if is_json else b"")[0])
        except zipfile.BadZipFile:
            return [], "archive illisible"
        # The data and the Mapline project of a zip are not looked for.
        kept = [kind for kind in ORDER if kind in found and kind in ("library", "figma", "images", "fonts")]
        return (kept, "") if kept else ([], "rien à importer dans cette archive")
    return [], "type de fichier non pris en charge"
