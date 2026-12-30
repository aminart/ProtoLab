"""What a new Figma export changes, shown before it is applied: screens modified (texts, blocks
added or removed), new screens (to place in the tree), screens gone, the behaviours kept or to
check again, and the conflicts between Figma and the looks changed in ProtoLab."""
from __future__ import annotations

from typing import Any

import reimport_choice
from components import catalog
from figma_reader import iter_nodes
from wording import plural


def _texts(root: dict[str, Any] | None) -> dict[str, str]:
    return {node["id"]: node.get("text", "") for node in iter_nodes(root or {}) if node.get("type") == "text"}


def _blocks(root: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    """Elements a user can act on: buttons, fields, components."""
    return {node["id"]: node for node in iter_nodes(root or {})
            if node.get("role") or node.get("component")}


def _label(node: dict[str, Any]) -> str:
    text = " ".join(child.get("text", "") for child in iter_nodes(node) if child.get("type") == "text").strip()
    return text[:40] or node.get("name") or "élément"


def _behaviour_nodes(behaviors: dict[str, Any]) -> dict[str, str]:
    """Node id → kind of behaviour set on it."""
    nodes = {}
    for kind in ("fields", "actions", "lists", "bindings", "visibility"):
        for node_id in (behaviors.get(kind) or {}):
            nodes[node_id] = kind
    return nodes


def choices(old: dict[str, Any] | None, new: dict[str, Any] | None, own: set[str], refused: dict[str, str]) -> list[dict[str, Any]]:
    """The changes of a screen to choose from. Ticked in advance, except a layer Figma removes while an
    interaction set in ProtoLab is on it, and what was already refused."""
    if not old or not new:
        return []
    listed = []
    for change in reimport_choice.changes(old, new):
        touched = own & set(change["nodes"]) if change["kind"] in ("removed", "variant") else set()
        again = refused.get(change["id"]) == change["print"]
        reason = "déjà refusé la dernière fois" if again else "porte une interaction réglée dans ProtoLab" if touched else None
        listed.append({key: change[key] for key in ("id", "kind", "node", "label", "detail", "print")} | {"accept": reason is None, "reason": reason})
    return listed


def compare(project: dict[str, Any], before: Any, after: Any, model_before: dict[str, Any], model_after: dict[str, Any],
            old_frames: dict[str, dict[str, Any]] | None = None, new_frames: dict[str, dict[str, Any]] | None = None,
            same: set[str] | None = None) -> dict[str, Any]:
    behaviors = project.get("behaviors") or {}
    frame_screen = {screen["frame"]: screen for screen in before.screens if screen.get("frame")}
    modified, added, removed = [], [], []
    kept = 0
    lost: list[dict[str, str]] = []
    for frame_id, frame in after.frames.items():
        if frame.get("free"):
            continue
        if frame_id not in before.frames:
            added.append({"frame": frame_id, "name": frame["name"]})
            continue
        old_root, new_root = before.roots.get(frame_id), after.roots.get(frame_id)
        if old_root == new_root:
            continue
        screen = frame_screen.get(frame_id)
        lines: list[str] = []
        old_texts, new_texts = _texts(old_root), _texts(new_root)
        changed = [(old_texts[i], new_texts[i]) for i in old_texts if i in new_texts and old_texts[i] != new_texts[i]]
        if changed:
            example = changed[0]
            lines.append(f"{plural(len(changed), 'texte changé', 'textes changés')} (« {example[0][:30]} » → « {example[1][:30]} »)")
        old_blocks, new_blocks = _blocks(old_root), _blocks(new_root)
        own = _behaviour_nodes(behaviors.get(screen["id"]) or {}) if screen else {}
        for node_id, node in new_blocks.items():
            if node_id not in old_blocks:
                lines.append(f"Ajouté : « {_label(node)} »" + (" — sans action, à régler" if node.get("role") == "button" and not node.get("nav") else ""))
        for node_id, node in old_blocks.items():
            if node_id not in new_blocks:
                lines.append(f"Retiré : « {_label(node)} »" + (" — son interaction est perdue" if node_id in own else ""))
            elif _label(node) != _label(new_blocks[node_id]) and (node_id in own or node.get("nav")):
                lines.append(f"« {_label(node)} » s’appelle désormais « {_label(new_blocks[node_id])} » : son lien est gardé")
        new_ids = {node["id"] for node in iter_nodes(new_root or {})}
        old_nodes = {node["id"]: node for node in iter_nodes(old_root or {})}
        screen_kept = sum(1 for node_id in own if node_id in new_ids)
        kept += screen_kept
        lost += [{"screen": frame["name"], "label": _label(old_nodes[node_id])} for node_id in own if node_id not in new_ids and node_id in old_nodes]
        if screen_kept:
            lines.append(plural(screen_kept, "interaction gardée", "interactions gardées"))
        if (old_root or {}).get("style", {}).get("height") != (new_root or {}).get("style", {}).get("height"):
            lines.append("Taille de l’écran changée")
        modified.append({"frame": frame_id, "name": frame["name"], "screen": screen["id"] if screen else None,
                         "recreated": sum(1 for node_id in own if node_id in new_ids and node_id in (same or ())),
                         "changes": choices(((old_frames or {}).get(frame_id) or {}).get("frame"), ((new_frames or {}).get(frame_id) or {}).get("frame"), set(own),
                                            (project.get("figma_refused") or {}).get(frame_id) or {}),
                         "lines": lines or ["Mise en forme changée (couleurs, positions)"]})
    for frame_id, frame in before.frames.items():
        if frame_id not in after.frames:
            screen = frame_screen.get(frame_id)
            removed.append({"frame": frame_id, "name": frame["name"], "screen": screen["id"] if screen else None,
                            "interactions": len(_behaviour_nodes(behaviors.get(screen["id"]) or {})) if screen else 0})
    conflicts = []
    saved = project.get("components") or {}
    if saved:
        old_items = {item["key"]: item for item in catalog(model_before, saved)}
        for item in catalog(model_after, saved):
            old = old_items.get(item["key"])
            if not old:
                continue
            old_layers = {layer["path"]: layer["style"] for layer in old["layers"]}
            new_layers = {layer["path"]: layer for layer in item["layers"]}
            for row in item["states"]:
                if row["id"] != "rest":
                    continue
                for path, values in row["style"].items():
                    for prop, mine in values.items():
                        was, now = old_layers.get(path, {}).get(prop), (new_layers.get(path) or {}).get("style", {}).get(prop)
                        if was != now:
                            conflicts.append({"key": item["key"], "component": item["name"], "path": path, "layer": (new_layers.get(path) or {}).get("name") or item["name"],
                                              "prop": prop, "mine": mine, "before": was, "after": now})
    return {
        "modified": modified, "added": added, "removed": removed, "conflicts": conflicts,
        "kept": kept, "to_check": len(lost), "lost": lost[:12],
        "unchanged": sum(1 for frame_id, frame in after.frames.items() if frame_id in before.frames and not frame.get("free")) - len(modified),
    }
