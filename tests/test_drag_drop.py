"""Drag and drop in lists: reorder (an item with a handle) and kanban (cards moved between columns)."""
from __future__ import annotations

from typing import Any

import pytest

from test_direct import _frame, _screen, _text
from test_plugin_figma import _send


def _box(x: float, y: float, w: float, h: float) -> dict[str, float]:
    return {"x": x, "y": y, "width": w, "height": h}


def _card(node_id: str, title: str, x: float, y: float) -> dict[str, Any]:
    return {"id": node_id, "name": "Carte", "type": "FRAME", "layoutMode": "VERTICAL", "absoluteBoundingBox": _box(x, y, 160, 60),
            "fills": [{"type": "SOLID", "color": {"r": 1, "g": 1, "b": 1, "a": 1}}], "children": [_text(f"{node_id}t", "Text", title)]}


def _column(node_id: str, name: str, x: float, cards: list[tuple[str, str]]) -> dict[str, Any]:
    return {"id": node_id, "name": name, "type": "FRAME", "layoutMode": "VERTICAL", "itemSpacing": 8, "absoluteBoundingBox": _box(x, 0, 180, 400),
            "children": [_card(card_id, title, x + 10, 10 + 70 * index) for index, (card_id, title) in enumerate(cards)]}


BOARD = _frame("90:1", "Tableau", [
    {"id": "90:2", "name": "Colonnes", "type": "FRAME", "layoutMode": "HORIZONTAL", "itemSpacing": 16, "absoluteBoundingBox": _box(0, 0, 390, 400), "children": [
        _column("90:10", "À faire", 0, [("90:11", "Maquettes"), ("90:12", "Tests")]),
        _column("90:20", "En cours", 200, [("90:21", "Spec"), ("90:22", "Revue")]),
    ]},
])
TASKS = _frame("91:1", "Priorités", [
    {"id": "91:2", "name": "Frame 4", "type": "FRAME", "layoutMode": "VERTICAL", "absoluteBoundingBox": _box(0, 0, 390, 300), "children": [
        {"id": f"91:{n}", "name": "Ligne", "type": "FRAME", "layoutMode": "HORIZONTAL", "absoluteBoundingBox": _box(0, 50 * i, 390, 44), "children": [
            {"id": f"91:{n}h", "name": "Drag handle", "type": "VECTOR", "size": {"x": 16, "y": 16}, "fillGeometry": [{"path": "M0 0 L1 1", "windingRule": "NONZERO"}],
             "fills": [{"type": "SOLID", "color": {"r": 0, "g": 0, "b": 0, "a": 1}}]},
            _text(f"{n}t", "Text", label)]}
        for i, (n, label) in enumerate(((3, "Un"), (4, "Deux"), (5, "Trois")))]},
])


def payload(key: str = "DND") -> dict[str, Any]:
    def entry(frame: dict[str, Any]) -> dict[str, Any]:
        return {"document": frame, "components": {}, "componentSets": {}, "styles": {}}

    return {"format": "protolab-figma-plugin", "version": 1, "name": "Glisser", "source": {"fileKey": key, "fileName": key},
            "nodes": {"90:1": entry(BOARD), "91:1": entry(TASKS)}}


@pytest.fixture
def project(client) -> tuple[str, dict[str, Any]]:
    key = client.get("/api/settings/figma-link").json()["key"]
    pid = _send(client, key, payload()).json()["project_id"]
    return pid, client.get(f"/api/projects/{pid}/prototype").json()


def test_columns_of_the_same_cards_are_a_kanban(project):
    _, model = project
    lists = _screen(model, "Tableau")["behaviors"]["lists"]
    assert {lists["90:10"]["entity"], lists["90:20"]["entity"]} == {"a_faire", "en_cours"}
    assert lists["90:10"]["sortable"] is True and lists["90:20"]["sortable"] is True


def test_an_item_with_a_handle_can_be_reordered(project):
    _, model = project
    listing = _screen(model, "Priorités")["behaviors"]["lists"]["91:2"]
    assert listing["sortable"] is True


def test_drag_and_drop_is_set_in_properties(client, project):
    pid, model = project
    screen = _screen(model, "Priorités")
    listing = screen["behaviors"]["lists"]["91:2"]
    value = {"entity": listing["entity"], "fields": listing["fields"], "target": None, "sortable": False}
    response = client.post(f"/api/projects/{pid}/screens/{screen['id']}/behaviors", json={"kind": "lists", "key": "91:2", "value": value})
    assert response.status_code == 200, response.text
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert _screen(model, "Priorités")["behaviors"]["lists"]["91:2"]["sortable"] is False
