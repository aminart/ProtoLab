"""Screens composed in ProtoLab: created at a chosen size, checked, drawn like the mockups."""
from __future__ import annotations

import io
import json

import pytest

from figma_reader import iter_nodes


def _project(client, mockup=None) -> str:
    project = client.post("/api/projects", json={"name": "Libre"}).json()
    if mockup:
        client.post(f"/api/projects/{project['id']}/figma", files=[("files", ("m.json", io.BytesIO(json.dumps(mockup).encode()), "application/json"))])
    return f"/api/projects/{project['id']}"


def _screen(client, base, blocks, **more):
    created = client.post(f"{base}/free-screens", json={"name": "Accueil", "width": 412, "height": 915}).json()
    screen = next(item for item in created["screens"] if item["id"] == created["created"])
    answer = client.put(f"{base}/free-screens/{screen['id']}", json={**screen, **more, "blocks": blocks})
    return screen["id"], answer


def _model_screen(client, base, free):
    return next(item for item in client.get(f"{base}/prototype").json()["screens"] if item.get("free") == free)


def test_an_empty_project_gets_a_screen_of_the_chosen_size(client):
    base = _project(client)
    free, answer = _screen(client, base, [
        {"id": "a", "kind": "text", "text": "Bonjour", "size": "title"},
        {"id": "b", "kind": "input", "label": "Nom", "placeholder": "Votre nom"},
        {"id": "c", "kind": "box", "direction": "row", "children": [{"id": "d", "kind": "button", "text": "Valider"}, {"id": "e", "kind": "checkbox", "label": "J’accepte"}]},
        {"id": "f", "kind": "button", "text": "Aide", "look": "link", "x": 300, "y": 20, "width": "auto"},
    ])
    assert answer.status_code == 200
    screen = _model_screen(client, base, free)
    assert (screen["width"], screen["height"]) == (412, 915)
    nodes = {node["id"]: node for node in iter_nodes(screen["root"])}
    assert nodes["a"]["text"] == "Bonjour" and nodes["b"]["role"] == "input" and nodes["d"]["role"] == "button" and nodes["e"]["role"] == "checkbox"
    assert nodes["b"]["input"]["valueText"] in nodes and nodes["b"]["input"]["box"] in nodes
    assert nodes["f"]["style"]["position"] == "absolute" and nodes["f"]["style"]["left"] == "300px"
    assert nodes["d"]["style"]["flex"].startswith("1 1")
    # Interactions are set on it as on a mockup.
    link = client.post(f"{base}/screens/{screen['id']}/links", json={"node": "d", "target": screen["id"]})
    assert link.status_code == 200


def test_components_of_the_mockup_are_placed_with_their_texts(client, mockup):
    base = _project(client, mockup)
    palette = client.get(f"{base}/free-screens").json()["palette"]
    component = next(item for item in palette if item["texts"])
    layer = component["texts"][0]["layer"]
    blocks = [{"id": f"k{i}", "kind": "component", "key": component["key"], "props": component["props"], "texts": {layer: f"Texte {i}"}} for i in (1, 2)]
    free, answer = _screen(client, base, blocks)
    assert answer.status_code == 200
    nodes = list(iter_nodes(_model_screen(client, base, free)["root"]))
    ids = [node["id"] for node in nodes]
    assert len(ids) == len(set(ids)) and {"k1", "k2"} <= set(ids)
    assert {"Texte 1", "Texte 2"} <= {node.get("text") for node in nodes}
    assert all("nav" not in node for node in nodes if node["id"].startswith("k"))
    # Placed in the tree like the mockups, and left alone by a new import.
    tree = client.post(f"{base}/tree", json={"origin": "frames"}).json()
    assert "Accueil" in json.dumps(tree, ensure_ascii=False)
    diff = client.post(f"{base}/figma/preview", files=[("files", ("m.json", io.BytesIO(json.dumps(mockup).encode()), "application/json"))]).json()
    assert not diff["modified"] and not diff["removed"] and diff["unchanged"] == client.get(base).json()["figma"]["frames"]


def test_undo_brings_the_screen_back(client):
    base = _project(client)
    free, _ = _screen(client, base, [{"id": "a", "kind": "text", "text": "Avant"}])
    screen = client.get(f"{base}/free-screens").json()["screens"][0]
    client.put(f"{base}/free-screens/{free}", json={**screen, "blocks": []})
    assert client.post(f"{base}/undo").json()["label"] == "Écran libre modifié"
    assert client.get(f"{base}/free-screens").json()["screens"][0]["blocks"][0]["text"] == "Avant"
    client.delete(f"{base}/free-screens/{free}")
    assert client.get(f"{base}/free-screens").json()["screens"] == []
    client.post(f"{base}/undo")
    assert len(client.get(f"{base}/free-screens").json()["screens"]) == 1


@pytest.mark.parametrize("block", [
    {"id": "a", "kind": "script"}, {"id": "../a", "kind": "text"}, {"id": "a/b", "kind": "text"}, {"kind": "text"},
    {"id": "a", "kind": "text", "color": "red;background:url(https://piege.example)"},
    {"id": "a", "kind": "box", "background": "url(https://piege.example)"},
])
def test_what_is_not_a_block_is_refused(client, block):
    base = _project(client)
    assert _screen(client, base, [block])[1].status_code == 422


def test_limits(client):
    base = _project(client)
    assert _screen(client, base, [{"id": "a", "kind": "text"}, {"id": "a", "kind": "text"}])[1].status_code == 422
    assert _screen(client, base, [{"id": f"a{i}", "kind": "text"} for i in range(401)])[1].status_code == 422
    deep = {"id": "x", "kind": "text"}
    for level in range(9):
        deep = {"id": f"l{level}", "kind": "box", "children": [deep]}
    assert _screen(client, base, [deep])[1].status_code == 422
    assert client.put(f"{base}/free-screens/inconnu", json={"blocks": []}).status_code == 404
