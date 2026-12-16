"""Layout changed in ProtoLab: a block moved, hidden, duplicated; listed; back to Figma."""
import json

from figma_reader import iter_nodes
from layout import apply, change, differences


def tree():
    block = lambda i, name: {"id": i, "name": name, "type": "box", "style": {}, "children": [{"id": i + "t", "name": "T", "type": "text", "style": {}, "text": name}]}
    return {"id": "r", "name": "Écran", "type": "box", "style": {}, "children": [block("a", "Recherche"), block("b", "Bandeau"), block("c", "Liste")]}


def test_move_hide_duplicate():
    layout = change({}, tree(), "b", "up")
    assert [c["id"] for c in apply(tree(), layout)["children"]] == ["b", "a", "c"]
    layout = change(layout, tree(), "c", "hide")
    shown = apply(tree(), layout)
    assert shown["children"][2]["layout_hidden"] is True
    assert [c["id"] for c in apply(tree(), layout, keep_hidden=False)["children"]] == ["b", "a"]
    layout = change(layout, tree(), "a", "duplicate")
    ids = [c["id"] for c in apply(tree(), layout)["children"]]
    assert ids[:3] == ["b", "a", "a~c1"] and apply(tree(), layout)["children"][2]["children"][0]["id"] == "at~c1"
    assert set(differences(tree(), layout)) == {"Ordre des blocs changé dans « Écran »", "« Liste » masqué", "« Recherche » dupliqué (1)"}
    layout = change(layout, tree(), "a~c1", "unduplicate")
    layout = change(layout, tree(), "c", "show")
    assert "copies" not in layout and "hidden" not in layout


def test_layout_route(client, mockup):
    pid = client.post("/api/projects", json={"name": "L"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("m.json", json.dumps(mockup).encode()))])
    model = client.get(f"/api/projects/{pid}/prototype").json()
    screen = next(s for s in model["screens"] if s["root"] and len(s["root"].get("children") or []) > 2)
    first, second = screen["root"]["children"][:2]
    body = client.put(f"/api/projects/{pid}/layout/{screen['id']}", json={"node": second["id"], "op": "up"}).json()
    assert body["changes"]
    model = client.get(f"/api/projects/{pid}/prototype").json()
    again = next(s for s in model["screens"] if s["id"] == screen["id"])
    assert [c["id"] for c in again["root"]["children"][:2]] == [second["id"], first["id"]] and again["layout_changes"]
    assert client.put(f"/api/projects/{pid}/layout/{screen['id']}", json={"node": "nope", "op": "hide"}).status_code == 422
    assert client.post(f"/api/projects/{pid}/undo").json()["label"] == "Mise en page modifiée"
    client.put(f"/api/projects/{pid}/layout/{screen['id']}", json={"node": first["id"], "op": "hide"})
    client.delete(f"/api/projects/{pid}/layout/{screen['id']}")
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert not next(s for s in model["screens"] if s["id"] == screen["id"])["layout_changes"]
    assert not any(n.get("layout_hidden") for s in model["screens"] for n in iter_nodes(s["root"] or {}))
