"""After a change, the editor only receives the screens that changed, and the mockups are not read again."""
import json

import assembly_cache
import prototype_builder
from conftest import load_fixture


def make(client):
    pid = client.post("/api/projects", json={"name": "Vitesse"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files={"files": ("maquette.json", json.dumps(load_fixture("figma_mockup.json")))})
    return pid


def first_text(node):
    if node.get("type") == "text":
        return node
    return next((found for child in node.get("children") or [] if (found := first_text(child))), None)


def test_only_the_changed_screens_are_sent(client):
    pid = make(client)
    path = f"/api/projects/{pid}/prototype"
    full = client.get(path, params={"since": ""}).json()
    plain = client.get(path).json()
    assert "copy" not in plain and [screen["id"] for screen in full["screens"]] == [screen["id"] for screen in plain["screens"]]
    assert full["screens"] == plain["screens"]

    screen = full["screens"][0]
    text = first_text(screen["root"])
    assert client.put(f"/api/projects/{pid}/texts/{screen['id']}", json={"node": text["id"], "text": "Autre titre"}).status_code == 200
    after = client.get(path, params={"since": full["copy"]}).json()
    assert first_text(after["screens"][0]["root"])["text"] == "Autre titre"
    assert all(item == {"id": item["id"], "same": True} for item in after["screens"][1:])
    # A copy the server no longer knows (it was restarted): everything is sent.
    assert not any(item.get("same") for item in client.get(path, params={"since": "inconnue"}).json()["screens"])


def test_a_mockup_is_converted_once_until_it_changes(client, monkeypatch):
    read = []
    convert = prototype_builder.convert_file
    monkeypatch.setattr(assembly_cache, "convert_file", lambda meta, payload: read.append(meta["id"]) or convert(meta, payload))
    pid = make(client)
    read.clear()
    names = [screen["name"] for screen in client.get(f"/api/projects/{pid}/prototype").json()["screens"]]
    screen = client.get(f"/api/projects/{pid}/structure").json()["screens"][0]
    client.put(f"/api/projects/{pid}/screens/{screen['id']}", json={"name": "Renommé"})
    assert client.get(f"/api/projects/{pid}/prototype").json()["screens"][0]["name"] == "Renommé" != names[0]
    assert read == []

    changed = json.loads(json.dumps(load_fixture("figma_mockup.json")).replace("Connexion", "Entrée"))
    client.post(f"/api/projects/{pid}/figma", files={"files": ("maquette.json", json.dumps(changed))})
    assert read
    assert "Entrée" in json.dumps(client.get(f"/api/projects/{pid}/prototype").json(), ensure_ascii=False)


def test_what_is_kept_cannot_be_changed_by_who_asked():
    kept = assembly_cache.Kept(1000)
    kept.get("a", lambda: {"list": [1]})["list"].append(2)
    assert kept.get("a", lambda: None) == {"list": [1]}
    # Beyond the limit, the oldest goes.
    kept.get("b", lambda: "x" * 990)
    assert kept.get("a", lambda: "again") == "again"
