"""Edge cases: the prototype keeps building when its sources change under it."""
import copy
import json

from conftest import FIXTURES


def project(client, mockup, tree=True):
    pid = client.post("/api/projects", json={"name": "S"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])
    if tree:
        client.post(f"/api/projects/{pid}/mapline", files={"file": ("portail.mapline", (FIXTURES / "projet.mapline").read_bytes())})
        client.post(f"/api/projects/{pid}/tree", json={"origin": "mapline"})
    return pid


def without(mockup, frame_id):
    changed = copy.deepcopy(mockup)
    for page in changed["document"]["children"]:
        page["children"] = [frame for frame in page["children"] if frame["id"] != frame_id]
    return changed


def builds(client, pid):
    for path in ("structure", "prototype", "tree", "components", "autowire", "history"):
        response = client.get(f"/api/projects/{pid}/{path}")
        assert response.status_code == 200, (path, response.text[:300])
    return client.get(f"/api/projects/{pid}/prototype").json()


def test_mockup_removed_then_back(client, mockup):
    pid = project(client, mockup)
    client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:2", "card": "ml_liste"})
    client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:4", "card": "ml_liste", "state": "vide"})
    client.put(f"/api/projects/{pid}/layout/ml_liste", json={"node": "1:21", "op": "hide"})
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(without(without(mockup, "1:2"), "1:4")).encode()))])
    model = builds(client, pid)
    liste = next(s for s in model["screens"] if s["id"] == "ml_liste")
    assert liste["root"] is None and liste["states"] == [] and liste["layout_changes"] == []
    card = next(c for c in client.get(f"/api/projects/{pid}/tree").json()["cards"] if c["id"] == "ml_liste")
    assert card["screen"] == "1:2" and card["screen_name"] is None  # kept, shown as « absente »
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])
    liste = next(s for s in builds(client, pid)["screens"] if s["id"] == "ml_liste")
    assert liste["root"] and liste["states"] and liste["layout_changes"] == ["« Titre » masqué"]


def test_variable_removed_and_component_gone(client, mockup):
    pid = project(client, mockup)
    client.put(f"/api/projects/{pid}/variables", json={"variables": [{"name": "connecte", "type": "bool"}]})
    client.post(f"/api/projects/{pid}/screens/ml_cnx/behaviors", json={"kind": "visibility", "key": "1:20", "value": {"variable": "connecte", "op": "==", "value": True}})
    client.post(f"/api/projects/{pid}/screens/ml_cnx/behaviors", json={"kind": "actions", "key": "1:20", "value": {"type": "variable", "variable": "connecte", "op": "toggle", "target": None, "entity": None}})
    client.put(f"/api/projects/{pid}/variables", json={"variables": []})
    client.patch(f"/api/projects/{pid}/components/set-gone", json={"animation": "soft"})
    model = builds(client, pid)
    assert model["variables"] == [] and "set-gone" not in model["components"]


def test_undo_after_import_and_tree_without_cards(client, mockup):
    pid = project(client, mockup)
    client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:2", "card": "ml_liste"})
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("autre.json", json.dumps(without(mockup, "1:1")).encode()))])
    assert client.post(f"/api/projects/{pid}/undo").json()["label"] == "Maquette rangée"
    model = builds(client, pid)
    assert len(client.get(f"/api/projects/{pid}").json()["figma"]["files"]) == 2  # the import stays
    for card in client.get(f"/api/projects/{pid}/tree").json()["cards"]:
        client.delete(f"/api/projects/{pid}/tree/cards/{card['id']}")
    model = builds(client, pid)
    assert model["screens"]  # the mockups still make screens


def test_corrupted_tree_still_builds(client, mockup):
    from project_store import load_project, save_project

    pid = project(client, mockup)
    data = load_project(pid)
    cards = data["tree"]["cards"]
    cards[0]["parent"], cards[1]["parent"] = cards[1]["id"], cards[0]["id"]  # a loop
    cards[2]["parent"] = "disparue"
    cards.append({"id": "k_x", "name": "<script>alert(1)</script>", "parent": None})  # fields missing
    save_project(data)
    builds(client, pid)


def test_layout_on_a_copy_and_unknown_operations(client, mockup):
    pid = project(client, mockup, tree=False)
    model = builds(client, pid)
    screen = next(s for s in model["screens"] if s["root"] and len(s["root"].get("children") or []) > 1)
    node = screen["root"]["children"][1]["id"]
    client.put(f"/api/projects/{pid}/layout/{screen['id']}", json={"node": node, "op": "duplicate"})
    copy_id = f"{node}~c1"
    assert client.put(f"/api/projects/{pid}/layout/{screen['id']}", json={"node": copy_id, "op": "hide"}).status_code == 200
    assert client.put(f"/api/projects/{pid}/layout/{screen['id']}", json={"node": node, "op": "explode"}).status_code == 422
    assert client.put(f"/api/projects/{pid}/layout/nope", json={"node": node, "op": "hide"}).status_code == 404
    builds(client, pid)


def test_quick_changes_in_a_row_are_all_kept(mockup):
    """Two changes sent at the same time: both are saved (one after the other)."""
    import asyncio

    import httpx
    import main

    async def run():
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1") as client:
            pid = (await client.post("/api/projects", json={"name": "C"})).json()["id"]
            await client.post(f"/api/projects/{pid}/tree", json={"origin": "empty"})
            await asyncio.gather(*[client.post(f"/api/projects/{pid}/tree/cards", json={"name": f"Carte {i}"}) for i in range(12)])
            cards = (await client.get(f"/api/projects/{pid}/tree")).json()["cards"]
            assert len(cards) == 12
            history = (await client.get(f"/api/projects/{pid}/history")).json()
            assert history["undo"][:3] == ["Carte ajoutée"] * 3

    asyncio.run(run())
