"""Liaison avec le plugin Figma « Proto Export ».

Le plugin tourne dans Figma : son interface est une page sans origine (en-tête `Origin: null`). Seules les
routes `/api/import/figma…` l'acceptent, et seulement avec la clé de liaison affichée dans Paramètres :
une page web piégée peut aussi envoyer `Origin: null` (iframe « sandbox »), mais elle ne connaît pas la clé.
"""
from __future__ import annotations

import json
import secrets

from app_paths import config_dir

IMPORT_PATH = "/api/import/figma"
LIBRARY_PATH = "/api/import/figma/library"
PROJECTS_PATH = "/api/import/figma/projects"
PLUGIN_PATHS = frozenset({IMPORT_PATH, LIBRARY_PATH, PROJECTS_PATH})
HEADER = "x-protolab-cle"


def _file():
    return config_dir() / "figma_link.json"


def _write(key: str) -> str:
    path = _file()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"key": key}), encoding="utf-8")
    return key


def link_key() -> str:
    """La clé de liaison du poste, créée au premier usage."""
    try:
        key = json.loads(_file().read_text(encoding="utf-8")).get("key")
        if isinstance(key, str) and len(key) >= 24:
            return key
    except (OSError, ValueError, AttributeError):
        pass
    return _write(secrets.token_urlsafe(24))


def new_key() -> str:
    """Une nouvelle clé : celle donnée au plugin auparavant ne marche plus."""
    return _write(secrets.token_urlsafe(24))


def key_matches(candidate: str | None) -> bool:
    return bool(candidate) and secrets.compare_digest(candidate.strip().encode(), link_key().encode())
