"""Proposes which Figma frame is which planned screen, when their names do not say it ("Frame 427").

The model receives the frames left outside the structure (their texts, and their image when it reads
images) and the planned screens without mockup (name, place in the tree, expected content). It
answers with pairs; they are checked (known ids, one frame per screen) and only proposed: the user
confirms each one.
"""
from __future__ import annotations

from typing import Any

from figma_reader import iter_nodes
from openai_client import complete_json

MAX_CANDIDATES_WITH_IMAGES = 12
MAX_CANDIDATES = 40
MAX_TEXTS = 400
KIND_LABELS = {"modal": "fenêtre", "error": "message d’erreur", "success": "message de succès", "info": "message d’information"}

SYSTEM = (
    "Tu aides une designer UX à relier les maquettes Figma d’un projet aux écrans prévus par son arborescence. "
    "Tu compares le contenu de chaque maquette (ses textes, et son image quand elle est jointe) au rôle de chaque "
    "écran prévu. Tu ne proposes une correspondance que si elle est vraisemblable. Tu réponds uniquement avec un "
    "objet JSON valide, sans texte autour."
)


def screen_texts(root: dict[str, Any] | None) -> str:
    texts = [node.get("text", "").strip() for node in iter_nodes(root or {}) if node.get("type") == "text" and node.get("text", "").strip()]
    joined = " · ".join(texts)
    return joined[:MAX_TEXTS] + ("…" if len(joined) > MAX_TEXTS else "")


def match_prompt(candidates: list[dict[str, Any]], targets: list[dict[str, Any]], with_images: bool) -> str:
    candidate_lines = "\n".join(
        f"- [{item['id']}] maquette « {item['name']} »" + (f" (image n° {index + 1})" if with_images else "") + f" ; textes : {item['texts'] or 'aucun'}"
        for index, item in enumerate(candidates)
    )
    target_lines = "\n".join(
        f"- [{item['id']}] {item['kind']} « {item['name']} »"
        + (f", sous « {item['parent']} »" if item.get("parent") else "")
        + (f" ; contenu attendu : {item['note']}" if item.get("note") else "")
        for item in targets
    )
    images_line = "\nLes images jointes sont les maquettes, dans l’ordre de la liste.\n" if with_images else ""
    return f"""Maquettes sans écran prévu :
{candidate_lines}
{images_line}
Écrans prévus sans maquette :
{target_lines}

Pour chaque maquette qui correspond clairement à un écran prévu, propose la correspondance. Une maquette va avec un
seul écran, un écran avec une seule maquette. Laisse de côté ce qui est incertain.

Réponds avec ce JSON :
{{"matches": [{{"frame": "<identifiant d’une maquette>", "screen": "<identifiant d’un écran prévu>", "reason": "<une phrase courte en français>"}}]}}"""


def propose(candidates: list[dict[str, Any]], targets: list[dict[str, Any]], images: list[str] | None) -> list[dict[str, Any]]:
    """Checked proposals: [{frame, screen, reason}], known ids only, one to one."""
    raw = complete_json(SYSTEM, match_prompt(candidates, targets, bool(images)), images=images)
    frames = {item["id"]: item for item in candidates}
    screens = {item["id"]: item for item in targets}
    proposals, used_frames, used_screens = [], set(), set()
    for item in raw.get("matches") or []:
        if not isinstance(item, dict):
            continue
        frame, screen = str(item.get("frame") or ""), str(item.get("screen") or "")
        if frame not in frames or screen not in screens or frame in used_frames or screen in used_screens:
            continue
        used_frames.add(frame)
        used_screens.add(screen)
        proposals.append({
            "frame": frame, "frame_name": frames[frame]["name"], "frame_id": frames[frame]["frame"],
            "screen": screen, "screen_name": screens[screen]["name"],
            "reason": str(item.get("reason") or "").strip()[:200],
        })
    return proposals
