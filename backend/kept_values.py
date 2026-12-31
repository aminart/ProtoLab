"""What a click keeps for later: a Figma prototype puts « 09:00 » in a variable, and a text of another
screen shows it. The value can be changed in ProtoLab, without going back to Figma:

    project["layout"][screen_id]["kept"] = {layer id: {variable id: value}}

Only a plain value (a text, a number) set by a click: yes/no variables open and close things, and a
value worked out (« quantité + 1 ») has nothing to write.
"""
from __future__ import annotations

from typing import Any

from figma_reader import iter_nodes

MAX_LENGTH = 300


class NotKept(ValueError):
    pass


def _plain(action: dict[str, Any]) -> bool:
    value = (action.get("value") or {}).get("lit")
    return action.get("kind") == "setvar" and isinstance(value, (str, int, float)) and not isinstance(value, bool)


def values_of(node: dict[str, Any]) -> dict[str, Any]:
    """Variable id → the value a click on this layer gives it (the last one wins, as in the player)."""
    return {action["variable"]: action["value"]["lit"] for reaction in node.get("reactions") or [] if reaction.get("trigger") == "click"
            for action in reaction.get("actions") or [] if _plain(action)}


def apply(root: dict[str, Any] | None, kept: dict[str, dict[str, Any]] | None) -> dict[str, Any] | None:
    """The screen with the values changed in ProtoLab. The layers of the import are left as they are."""
    if not root or not kept:
        return root

    def visit(node: dict[str, Any]) -> dict[str, Any]:
        node = dict(node)
        values = kept.get(node["id"])
        if values and node.get("reactions"):
            node["reactions"] = [
                {**reaction, "actions": [{**action, "value": {"lit": values[action["variable"]]}} if _plain(action) and action["variable"] in values else action
                                         for action in reaction.get("actions") or []]}
                if reaction.get("trigger") == "click" else reaction for reaction in node["reactions"]]
        if node.get("children"):
            node["children"] = [visit(child) for child in node["children"]]
        return node

    return visit(root)


def change(kept: dict[str, dict[str, Any]] | None, root: dict[str, Any], node_id: str, variable: str, value: str) -> dict[str, dict[str, Any]]:
    """The values with this one changed (root: the screen as it is now)."""
    node = next((item for item in iter_nodes(root) if item["id"] == node_id), None)
    now = values_of(node or {})
    if variable not in now:
        raise NotKept("Cet élément ne retient plus cette valeur.")
    new: Any = " ".join(value.split())[:MAX_LENGTH]
    if not isinstance(now[variable], str):
        try:
            new = float(new.replace(" ", "").replace(",", "."))
        except ValueError as exc:
            raise NotKept("Écrivez un nombre.") from exc
        if new != new or new in (float("inf"), float("-inf")):
            raise NotKept("Écrivez un nombre.")
        new = int(new) if new.is_integer() else new
    return {**(kept or {}), node_id: {**((kept or {}).get(node_id) or {}), variable: new}}


def follow_text(kept: dict[str, dict[str, Any]] | None, root: dict[str, Any], node_id: str, text: str) -> dict[str, dict[str, Any]]:
    """« 09:00 » becomes « 09:15 » on the screen: what a click on it keeps says the same."""
    kept = kept or {}
    path: list[dict[str, Any]] = []

    def find(node: dict[str, Any]) -> bool:
        path.append(node)
        if node["id"] == node_id or any(find(child) for child in node.get("children") or []):
            return True
        path.pop()
        return False

    if not find(root):
        return kept
    drawn = " ".join(str(path[-1].get("text") or "").split())
    new = " ".join(text.split())
    if not drawn or not new:
        return kept
    # The closest layer one clicks: a card around may keep something else.
    owner = next((node for node in reversed(path) if values_of(node)), None)
    for variable, value in values_of(owner or {}).items():
        if value == drawn:
            kept = change(kept, root, owner["id"], variable, new)  # type: ignore[index]
    return kept
