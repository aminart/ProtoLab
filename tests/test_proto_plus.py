"""Rich lists, drag and carousels, Figma variables and conditions, real controls."""
from __future__ import annotations

from typing import Any

import pytest

from test_direct import _field, _frame, _node, _screen, _text
from test_plugin_figma import _send

RED = {"r": 0.9, "g": 0.1, "b": 0.1, "a": 1}
GREEN = {"r": 0.1, "g": 0.7, "b": 0.3, "a": 1}


def _icon(node_id: str, path: str) -> dict[str, Any]:
    return {"id": node_id, "name": "Icon", "type": "VECTOR", "fills": [{"type": "SOLID", "color": {"r": 0, "g": 0, "b": 0, "a": 1}}],
            "fillGeometry": [{"path": path, "windingRule": "NONZERO"}], "size": {"x": 16, "y": 16}}


def _badge(node_id: str, label: str, color: dict[str, float]) -> dict[str, Any]:
    return {"id": node_id, "name": "Badge", "type": "FRAME", "fills": [{"type": "SOLID", "color": color}], "children": [_text(f"{node_id}t", "Text", label)]}


def _row(node_id: str, name: str, status: str, color: dict[str, float], path: str) -> dict[str, Any]:
    return {"id": node_id, "name": "Ligne", "type": "FRAME", "layoutMode": "HORIZONTAL",
            "children": [_icon(f"{node_id}i", path), _text(f"{node_id}n", "Text", name), _badge(f"{node_id}b", status, color)]}


VAR_COUNT = "VariableID:1:1"
VAR_DARK_BG = "VariableID:1:2"
VAR_PROMO = "VariableID:1:3"

SCREEN = _frame("60:1", "Tableau de bord", [
    {"id": "60:2", "name": "Frame 3", "type": "FRAME", "layoutMode": "VERTICAL", "children": [
        _row("60:3", "Ordinateur", "Validé", GREEN, "M0 0 L1 1"),
        _row("60:4", "Écran", "En attente", RED, "M2 2 L3 3"),
        _row("60:5", "Clavier", "Validé", GREEN, "M4 4 L5 5"),
    ]},
    {"id": "60:10", "name": "Cartes", "type": "FRAME", "layoutMode": "HORIZONTAL", "overflowDirection": "HORIZONTAL_SCROLLING",
     "children": [{"id": "60:11", "name": "Carte", "type": "FRAME", "children": [_text("60:12", "Text", "A")]},
                  {"id": "60:13", "name": "Carte", "type": "FRAME", "children": [_text("60:14", "Text", "B")]}]},
    {**_text("60:20", "Compteur", "0"), "boundVariables": {"characters": {"type": "VARIABLE_ALIAS", "id": VAR_COUNT}}},
    {**_text("60:21", "Promo", "Offre spéciale"), "visible": False, "boundVariables": {"visible": {"type": "VARIABLE_ALIAS", "id": VAR_PROMO}}},
    {"id": "60:22", "name": "Fond", "type": "FRAME", "fills": [{"type": "SOLID", "color": GREEN, "boundVariables": {"color": {"type": "VARIABLE_ALIAS", "id": VAR_DARK_BG}}}], "children": []},
    {"id": "60:30", "name": "Ajouter", "type": "FRAME", "children": [_text("60:31", "Label", "+1")], "interactions": [
        {"trigger": {"type": "ON_CLICK"}, "actions": [
            {"type": "SET_VARIABLE", "variableId": VAR_COUNT, "variableValue": {"type": "EXPRESSION", "resolvedType": "FLOAT", "value": {
                "expressionFunction": "ADDITION", "expressionArguments": [{"type": "VARIABLE_ALIAS", "id": VAR_COUNT}, {"type": "FLOAT", "resolvedType": "FLOAT", "value": 1}]}}},
            {"type": "CONDITIONAL", "conditionalBlocks": [
                {"condition": {"type": "EXPRESSION", "resolvedType": "BOOLEAN", "value": {"expressionFunction": "GREATER_THAN", "expressionArguments": [
                    {"type": "VARIABLE_ALIAS", "id": VAR_COUNT}, {"type": "FLOAT", "resolvedType": "FLOAT", "value": 2}]}},
                 "actions": [{"type": "NODE", "destinationId": "70:1", "navigation": "NAVIGATE"}]},
                {"actions": [{"type": "SET_VARIABLE_MODE", "variableCollectionId": "VariableCollectionId:1:0", "variableModeId": "2:1"}]},
            ]},
        ]},
        {"trigger": {"type": "ON_DRAG"}, "actions": [{"type": "BACK"}]},
    ]},
    _field("60:40", "Catégorie", "Choisir une catégorie"),
    _field("60:44", "Mot de passe *", "••••••••"),
    {"id": "60:50", "name": "Zone upload", "type": "FRAME", "children": [_text("60:51", "Text", "Joindre un fichier")]},
    {"id": "60:55", "name": "Slider", "type": "FRAME", "children": []},
])
# The category field is a drop-down: its choices come from the « categorie » column of a list.
SCREEN["children"][6]["name"] = "Champ Catégorie (dropdown)"
DONE = _frame("70:1", "Bravo", [_text("70:2", "Texte", "Trois !")])
CATEGORIES = _frame("80:1", "Catégories", [
    {"id": "80:2", "name": "Frame 9", "type": "FRAME", "layoutMode": "VERTICAL", "children": [
        {"id": f"80:{n}", "name": "Ligne", "type": "FRAME", "children": [_text(f"80:{n}a", "categorie", label)]}
        for n, label in ((3, "Bureau"), (4, "Informatique"), (5, "Mobilier"))]},
])

VARIABLES = {"meta": {
    "variableCollections": {"VariableCollectionId:1:0": {"id": "VariableCollectionId:1:0", "name": "Thème", "defaultModeId": "1:0",
                                                         "modes": [{"modeId": "1:0", "name": "Clair"}, {"modeId": "2:1", "name": "Sombre"}]}},
    "variables": {
        VAR_COUNT: {"id": VAR_COUNT, "name": "compteur", "resolvedType": "FLOAT", "variableCollectionId": "VariableCollectionId:1:0", "valuesByMode": {"1:0": 0, "2:1": 0}},
        VAR_DARK_BG: {"id": VAR_DARK_BG, "name": "fond", "resolvedType": "COLOR", "variableCollectionId": "VariableCollectionId:1:0",
                      "valuesByMode": {"1:0": {"r": 1, "g": 1, "b": 1, "a": 1}, "2:1": {"r": 0, "g": 0, "b": 0, "a": 1}}},
        VAR_PROMO: {"id": VAR_PROMO, "name": "promo", "resolvedType": "BOOLEAN", "variableCollectionId": "VariableCollectionId:1:0",
                    "valuesByMode": {"1:0": False, "2:1": True}},
    },
}}


def payload() -> dict[str, Any]:
    def entry(frame: dict[str, Any]) -> dict[str, Any]:
        return {"document": frame, "components": {}, "componentSets": {}, "styles": {}}

    return {"format": "protolab-figma-plugin", "version": 1, "name": "Proto plus", "source": {"fileKey": "PLUS", "fileName": "Proto plus"},
            "nodes": {"60:1": entry(SCREEN), "70:1": entry(DONE), "80:1": entry(CATEGORIES)}, "variables": VARIABLES}


@pytest.fixture
def model(client) -> dict[str, Any]:
    key = client.get("/api/settings/figma-link").json()["key"]
    response = _send(client, key, payload())
    assert response.status_code == 200, response.text
    return client.get(f"/api/projects/{response.json()['project_id']}/prototype").json()


def test_rich_list_keeps_icons_and_badges_of_each_item(model):
    screen = _screen(model, "Tableau de bord")
    listing = screen["behaviors"]["lists"]["60:2"]
    assert listing["swaps"]["60:3i"] == ["60:3i", "60:4i", "60:5i"]  # the icon changes
    assert listing["swaps"]["60:3b"] == ["60:3b", "60:4b", "60:5b"]  # the badge colour changes
    assert listing["originals"][1] == {"texte_1": "Écran", "texte_2": "En attente"}
    assert [r["texte_2"] for r in model["seed"]["tableau_de_bord"]] == ["Validé", "En attente", "Validé"]


def test_carousels_snap_and_drag_is_a_gesture(model):
    root = _screen(model, "Tableau de bord")["root"]
    cards = _node(root, "60:10")
    assert cards["hscroll"] is True and cards["style"]["scrollSnapType"] == "x proximity"
    assert _node(root, "60:11")["style"]["scrollSnapAlign"] == "start"
    triggers = [reaction["trigger"] for reaction in _node(root, "60:30")["reactions"]]
    assert triggers == ["click", "drag"]


def test_variables_and_conditions_are_read(model):
    root = _screen(model, "Tableau de bord")["root"]
    done = _screen(model, "Bravo")["id"]
    assert _node(root, "60:20")["vars"] == {"text": VAR_COUNT}
    assert _node(root, "60:21")["vars"] == {"visible": VAR_PROMO}  # hidden in Figma, kept: a variable shows it
    assert _node(root, "60:22")["vars"] == {"fill": VAR_DARK_BG}
    actions = _node(root, "60:30")["reactions"][0]["actions"]
    assert actions[0] == {"kind": "setvar", "variable": VAR_COUNT,
                          "value": {"fn": "ADDITION", "args": [{"var": VAR_COUNT}, {"lit": 1}]}}
    condition, otherwise = actions[1]["blocks"]
    assert condition["condition"] == {"fn": "GREATER_THAN", "args": [{"var": VAR_COUNT}, {"lit": 2}]}
    assert condition["actions"] == [{"kind": "navigate", "screen": done}]
    assert otherwise == {"condition": None, "actions": [{"kind": "setmode", "collection": "VariableCollectionId:1:0", "mode": "2:1"}]}
    assert model["figma_variables"][VAR_DARK_BG]["values"] == {"1:0": "#FFFFFF", "2:1": "#000000"}
    assert model["figma_collections"]["VariableCollectionId:1:0"]["default"] == "1:0"


def test_real_controls(model):
    screen = _screen(model, "Tableau de bord")
    fields = screen["behaviors"]["fields"]
    # A drop-down: its choices are the values of the « categorie » column of a list of the mockups.
    assert fields["60:40"]["format"] == "select" and fields["60:40"]["options"] == ["Bureau", "Informatique", "Mobilier"]
    assert fields["60:44"]["required"] is True
    assert _node(screen["root"], "60:50")["role"] == "upload"
    assert _node(screen["root"], "60:55")["role"] == "slider"
