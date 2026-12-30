"""Guided building: buttons wired by the tree (child, back, next), project-wide undo and redo."""
import json

from conftest import FIXTURES
from figma_reader import iter_nodes


def project(client, mockup):
    pid = client.post("/api/projects", json={"name": "Portail"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])
    client.post(f"/api/projects/{pid}/mapline", files={"file": ("portail.mapline", (FIXTURES / "projet.mapline").read_bytes())})
    client.post(f"/api/projects/{pid}/tree", json={"origin": "mapline"})
    client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:2", "card": "ml_liste"})
    return pid


def navs(client, pid, screen_id):
    model = client.get(f"/api/projects/{pid}/prototype").json()
    screen = next(s for s in model["screens"] if s["id"] == screen_id)
    return {"".join(n.get("text", "") for n in iter_nodes(node) if n["type"] == "text"): node["nav"]
            for node in iter_nodes(screen["root"]) if node.get("nav")}


def test_buttons_wired_by_the_tree(client, mockup):
    pid = project(client, mockup)
    wired = navs(client, pid, "ml_new")
    # « Envoyer » goes to the next card, « Annuler » back to the parent card.
    send = next(nav for text, nav in wired.items() if text.startswith("Envoyer"))
    cancel = next(nav for text, nav in wired.items() if text.startswith("Annuler"))
    assert send["source"] == "auto" and send["rule"] == "next" and send["screen"] == "ml_detail"
    assert cancel == {"kind": "back"}  # a Figma link always wins
    families = {item["id"]: item for item in client.get(f"/api/projects/{pid}/prototype").json()["automatic"]}
    assert families["next"]["on"] and families["next"]["count"] >= 1
    for family in ("back", "next"):
        assert client.put(f"/api/projects/{pid}/automatic", json={"family": family, "on": False}).status_code == 200
    after = {item["id"]: item for item in client.get(f"/api/projects/{pid}/prototype").json()["automatic"]}
    assert not after["next"]["on"] and after["next"]["count"] == families["next"]["count"]  # still told, to be turned on again
    assert not any(nav.get("source") == "auto" for nav in navs(client, pid, "ml_new").values())


def test_undo_and_redo_the_whole_project(client, mockup):
    pid = project(client, mockup)
    assert client.get(f"/api/projects/{pid}/history").json()["undo"][0] == "Maquette rangée"
    client.post(f"/api/projects/{pid}/tree/cards", json={"name": "Aide"})
    assert any(c["name"] == "Aide" for c in client.get(f"/api/projects/{pid}/tree").json()["cards"])
    body = client.post(f"/api/projects/{pid}/undo").json()
    assert body["label"] == "Carte ajoutée" and body["redo"] == ["Carte ajoutée"]
    assert not any(c["name"] == "Aide" for c in client.get(f"/api/projects/{pid}/tree").json()["cards"])
    client.post(f"/api/projects/{pid}/undo")
    tree = {c["id"]: c for c in client.get(f"/api/projects/{pid}/tree").json()["cards"]}
    assert tree["ml_liste"]["screen"] is None
    client.post(f"/api/projects/{pid}/redo")
    client.post(f"/api/projects/{pid}/redo")
    assert any(c["name"] == "Aide" for c in client.get(f"/api/projects/{pid}/tree").json()["cards"])
    assert client.post(f"/api/projects/{pid}/redo").status_code == 409
    # The imported files are not taken back: the mockup is still there.
    assert client.get(f"/api/projects/{pid}/structure").json()["has_figma"]


def test_back_rule_parent_or_close():
    from prototype_builder import _resolve_navigation

    button = lambda text: {"id": "b", "name": "Button", "type": "box", "role": "button", "style": {}, "children": [{"id": "t", "name": "Label", "type": "text", "style": {}, "text": text}]}
    root = {"id": "r", "name": "r", "type": "box", "style": {}, "children": [button("Retour à la liste")]}
    out = _resolve_navigation(root, {"links": []}, {}, {"parent": "liste", "next": None, "overlay": False})
    assert out["children"][0]["nav"] == {"kind": "navigate", "screen": "liste", "from_flow": True, "source": "auto", "rule": "back"}
    out = _resolve_navigation(root, {"links": []}, {}, {"parent": "liste", "next": None, "overlay": True})
    assert out["children"][0]["nav"]["kind"] == "back"
    out = _resolve_navigation(root, {"links": []}, {}, {"parent": "liste"}, {"children": True, "back": False, "next": True})
    assert "nav" not in out["children"][0]
