"""Blocks added and texts changed in a mockup of Figma, and blocks written from a description."""
import io
import json

import layout as layout_ops


def make(client, mockup):
    pid = client.post("/api/projects", json={"name": "Ajouts"}).json()["id"]
    send(client, pid, mockup)
    return pid


def send(client, pid, mockup):
    files = {"files": ("ecrans.json", io.BytesIO(json.dumps(mockup).encode()), "application/json")}
    assert client.post(f"/api/projects/{pid}/figma", files=files).status_code == 200


def screens(client, pid):
    return {item["id"]: item for item in client.get(f"/api/projects/{pid}/prototype").json()["screens"]}


def walk(node):
    yield node
    for child in node.get("children") or []:
        yield from walk(child)


def button(block_id, parent, after=None, text="Aide"):
    return {"id": block_id, "kind": "button", "text": text, "look": "secondary", "width": "auto", "height": "auto", "in": parent, "after": after}


def first(client, pid):
    screen = next(item for item in screens(client, pid).values() if item["root"] and len(item["root"].get("children") or []) > 1)
    return screen["id"], screen["root"]


def test_a_block_added_to_a_mockup_is_a_layer_like_the_others(client, mockup):
    pid = make(client, mockup)
    sid, root = first(client, pid)
    before = [child["id"] for child in root["children"]]
    response = client.put(f"/api/projects/{pid}/added/{sid}", json={"blocks": [button("b1", root["id"], before[0])]})
    assert response.status_code == 200, response.text
    screen = screens(client, pid)[sid]
    assert [child["id"] for child in screen["root"]["children"]] == [before[0], "b1", *before[1:]]
    assert any("ajouté" in line for line in screen["layout_changes"])
    # It takes an interaction, moves, and « Annuler » takes it away.
    target = next(item for item in screens(client, pid) if item != sid)
    assert client.post(f"/api/projects/{pid}/screens/{sid}/links", json={"node": "b1", "target": target}).status_code == 200
    assert client.put(f"/api/projects/{pid}/layout/{sid}", json={"node": "b1", "op": "up"}).status_code == 200
    assert screens(client, pid)[sid]["root"]["children"][0]["id"] == "b1"
    for _ in range(3):
        assert client.post(f"/api/projects/{pid}/undo").status_code == 200
    assert [child["id"] for child in screens(client, pid)[sid]["root"]["children"]] == before


def test_added_blocks_and_texts_stay_after_an_import_again(client, mockup):
    pid = make(client, mockup)
    sid, root = first(client, pid)
    text = next(node for node in walk(root) if node["type"] == "text")
    children = [child["id"] for child in root["children"]]
    client.put(f"/api/projects/{pid}/added/{sid}", json={"blocks": [button("b1", root["id"], children[0]), button("b2", "9:999", None, "Sans place")]})
    assert client.put(f"/api/projects/{pid}/texts/{sid}", json={"node": text["id"], "text": "Bienvenue"}).status_code == 200
    changed = json.loads(json.dumps(mockup).replace(text["text"], "Texte venu de Figma"))
    send(client, pid, changed)
    now = screens(client, pid)[sid]["root"]
    assert next(node for node in walk(now) if node["id"] == text["id"])["text"] == "Bienvenue"
    order = [child["id"] for child in now["children"]]
    assert order.index("b1") == order.index(children[0]) + 1
    assert order[-1] == "b2"  # its layer is not in the mockup: at the end of the screen, not lost


def test_moving_a_block_forgets_its_rank(client, mockup):
    pid = make(client, mockup)
    sid, root = first(client, pid)
    ids = [child["id"] for child in root["children"]]
    url = f"/api/projects/{pid}/added/{sid}"
    client.put(url, json={"blocks": [button("b1", root["id"], ids[-1])]})
    client.put(f"/api/projects/{pid}/layout/{sid}", json={"node": "b1", "op": "up"})
    client.put(url, json={"blocks": [button("b1", root["id"], None)]})
    assert screens(client, pid)[sid]["root"]["children"][0]["id"] == "b1"


def test_a_layer_of_figma_put_after_another(client, mockup):
    pid = make(client, mockup)
    sid, root = first(client, pid)
    ids = [child["id"] for child in root["children"]]
    url = f"/api/projects/{pid}/layout/{sid}"
    assert client.put(url, json={"node": ids[-1], "op": "after"}).status_code == 200
    assert [child["id"] for child in screens(client, pid)[sid]["root"]["children"]] == [ids[-1], *ids[:-1]]
    assert client.put(url, json={"node": ids[0], "op": "after", "after": "ailleurs"}).status_code == 422


def test_a_layer_come_since_follows_the_one_before_it():
    root = {"id": "r", "type": "box", "children": [{"id": item, "type": "box"} for item in ("a", "new", "b")]}
    shown = layout_ops.apply(root, {"order": {"r": ["b", "a"]}})
    assert [child["id"] for child in shown["children"]] == ["b", "a", "new"]


def test_refused_blocks(client, mockup):
    pid = make(client, mockup)
    sid, root = first(client, pid)
    for block in ({"id": "b1", "kind": "script", "in": root["id"]}, {"id": "b1", "kind": "text"}, {"id": "../x", "kind": "text", "in": root["id"]}):
        assert client.put(f"/api/projects/{pid}/added/{sid}", json={"blocks": [block]}).status_code == 422
    assert client.put(f"/api/projects/{pid}/texts/{sid}", json={"node": "rien", "text": "x"}).status_code == 404


def test_texts_of_a_free_screen_change_in_their_block(client, mockup):
    pid = make(client, mockup)
    created = client.post(f"/api/projects/{pid}/free-screens", json={"name": "Libre"}).json()
    screen = next(item for item in created["screens"] if item["id"] == created["created"])
    component = next(item for item in created["palette"] if item["texts"])
    blocks = [{"id": "t", "kind": "text", "text": "Avant"}, {"id": "g", "kind": "box", "children": [{"id": "b", "kind": "button", "text": "Avant"}]},
              {"id": "i", "kind": "input", "label": "Nom", "placeholder": "…"}, {"id": "c", "kind": "component", "key": component["key"], "props": component["props"]}]
    assert client.put(f"/api/projects/{pid}/free-screens/{screen['id']}", json={**screen, "blocks": blocks}).status_code == 200
    url = f"/api/projects/{pid}/texts/{screen['screen']}"
    root = screens(client, pid)[screen["screen"]]["root"]
    inner = next(node["id"] for node in walk(root) if node["id"].startswith("c~") and node["type"] == "text")
    for node, text in (("t", "Titre"), ("b~label", "Valider"), ("i~value", "Saisissez"), ("i~label", "Votre nom"), (inner, "Dans le composant")):
        assert client.put(url, json={"node": node, "text": text}).status_code == 200, node
    texts = [node["text"] for node in walk(screens(client, pid)[screen["screen"]]["root"]) if node["type"] == "text"]
    assert {"Titre", "Valider", "Saisissez", "Votre nom", "Dans le composant"} <= set(texts)


def test_blocks_written_from_a_description(client, fake_llm, mockup):
    pid = make(client, mockup)
    sid, _ = first(client, pid)
    palette = client.get(f"/api/projects/{pid}/free-screens").json()["palette"]
    fake_llm.queue({"blocks": [
        {"kind": "text", "text": "Mes demandes", "size": "title", "color": "rouge", "x": 12},
        {"kind": "box", "direction": "column", "children": [{"kind": "component", "name": palette[0]["name"].upper(), "texts": {"inconnu": "x"}}, {"kind": "component", "name": "Fusée"}]},
        {"kind": "script", "text": "non"}, "n’importe quoi"]})
    before = client.get(f"/api/projects/{pid}/prototype").json()["screens"]
    answer = client.post(f"/api/projects/{pid}/screens/{sid}/describe", json={"text": "Une liste de demandes"}).json()
    title, group = answer["blocks"]
    assert title["text"] == "Mes demandes" and title["color"] is None and "x" not in title
    assert [child["key"] for child in group["children"]] == [palette[0]["key"]]
    assert answer["left_out"] == ["Fusée", "script"]
    assert "Une liste de demandes" in fake_llm.user_prompt() and palette[0]["name"] in fake_llm.user_prompt()
    assert client.get(f"/api/projects/{pid}/prototype").json()["screens"] == before  # nothing saved
    fake_llm.queue({"blocks": []})
    assert client.post(f"/api/projects/{pid}/screens/{sid}/describe", json={"text": "Rien"}).status_code == 502
    assert client.post(f"/api/projects/{pid}/screens/{sid}/describe", json={"text": " "}).status_code == 422
