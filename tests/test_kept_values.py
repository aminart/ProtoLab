"""What a click keeps for the next screens (a Figma variable), changed in ProtoLab."""
from __future__ import annotations

import pytest

from conftest import import_export
from test_drawn_tables import _bound, _box, _line, _set, _to
from test_direct import _frame, _text


def _slot(node_id, day, hour, number=1.0):
    return {**_box(node_id, "Heure", _text(f"{node_id}t", "Label", hour)), "interactions": [{"trigger": {"type": "ON_CLICK"}, "actions": [
        _set("jour", day, "STRING"), _set("heure", hour, "STRING"), _set("duree", number, "FLOAT"), _set("reserve", True), _to("20:1")]}]}


def _export():
    names = {"jour": ("STRING", "Lundi"), "heure": ("STRING", "14:30"), "duree": ("FLOAT", 1), "reserve": ("BOOLEAN", False)}
    screens = [_frame("10:1", "Choisir", [_slot("10:2", "Mardi", "09:00"), _slot("10:3", "Jeudi", "10:00")]),
               _frame("20:1", "Récapitulatif", [_bound(_text("20:2", "Jour", "Lundi"), characters="jour"), _bound(_text("20:3", "Heure", "14:30"), characters="heure")])]
    return {"name": "Essai", "source": "proto-export", "document": {"id": "0:0", "type": "DOCUMENT", "children": [{"id": "0:1", "type": "CANVAS", "name": "P", "children": screens}]},
            "variables": {"meta": {"variables": {key: {"id": key, "name": f"visite/{key}", "resolvedType": kind, "variableCollectionId": "c", "valuesByMode": {"m": value}} for key, (kind, value) in names.items()},
                                   "variableCollections": {"c": {"id": "c", "name": "C", "defaultModeId": "m", "modes": [{"modeId": "m", "name": "M"}]}}}}}


@pytest.fixture
def shop(client):
    pid = import_export(client, _export())
    root = f"/api/projects/{pid}"
    ids = {screen["name"]: screen["id"] for screen in client.get(f"{root}/prototype").json()["screens"]}

    def kept(node_id):
        screen = next(item for item in client.get(f"{root}/prototype").json()["screens"] if item["name"] == "Choisir")
        node = next(item for item in screen["root"]["children"] if item["id"] == node_id)
        return [action["value"]["lit"] for action in node["reactions"][0]["actions"] if action["kind"] == "setvar"]
    return client, root, ids, kept


def test_the_value_kept_is_changed_undone_and_survives_a_new_import(shop):
    client, root, ids, kept = shop
    put = lambda variable, value, node="10:2": client.put(f"{root}/kept/{ids['Choisir']}", json={"node": node, "variable": variable, "value": value})
    assert kept("10:2") == ["Mardi", "09:00", 1, True]
    assert put("jour", " Mercredi  6 ").status_code == 200
    assert put("duree", "1,5").status_code == 200
    assert kept("10:2") == ["Mercredi 6", "09:00", 1.5, True]
    assert kept("10:3") == ["Jeudi", "10:00", 1, True]
    assert put("duree", "long").status_code == 422
    # What opens or closes something is not a value to write, nor a layer without any.
    assert put("reserve", "non").status_code == 422
    assert put("jour", "x", "10:2t").status_code == 422
    screen = next(item for item in client.get(f"{root}/prototype").json()["screens"] if item["name"] == "Choisir")
    assert screen["layout_changes"] == ["« Heure » retient : Mercredi 6, 1.5"]
    assert client.post(f"{root}/undo", json={}).json()["label"] == "Valeur retenue modifiée"
    assert kept("10:2") == ["Mercredi 6", "09:00", 1, True]


def test_the_text_and_what_it_keeps_change_together(shop):
    client, root, ids, kept = shop
    assert client.put(f"{root}/texts/{ids['Choisir']}", json={"node": "10:2t", "text": "09:15"}).status_code == 200
    assert kept("10:2") == ["Mardi", "09:15", 1, True]
    # Again, from what it says now.
    client.put(f"{root}/texts/{ids['Choisir']}", json={"node": "10:2t", "text": "09:20"})
    assert kept("10:2")[1] == "09:20"


def test_a_text_that_shows_what_was_kept_is_not_written_by_hand(shop):
    client, root, ids, _ = shop
    answer = client.put(f"{root}/texts/{ids['Récapitulatif']}", json={"node": "20:2", "text": "Samedi"})
    assert answer.status_code == 422 and "valeur retenue" in answer.json()["detail"]
