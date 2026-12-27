"""Mapline: the sitemap gives the screens to make (and the missing ones), its flows the path; links
can be set from a menu, without the model."""
import json

import pytest

from conftest import FIXTURES, load_fixture
from mapline_reader import MaplineError, read_mapline, sitemap_structure


def make_project(client, mockup, flows=None):
    pid = client.post("/api/projects", json={"name": "Portail"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])
    body = client.post(f"/api/projects/{pid}/mapline", files={"file": ("portail.mapline", (FIXTURES / "projet.mapline").read_bytes())})
    assert body.status_code == 200, body.text
    if flows is not None:
        client.put(f"/api/projects/{pid}/mapline", json={"flows": flows})
    return pid


def screens_by_id(client, pid):
    return {screen["id"]: screen for screen in client.get(f"/api/projects/{pid}/structure").json()["screens"]}


def model_screen(client, pid, screen_id):
    return next(s for s in client.get(f"/api/projects/{pid}/prototype").json()["screens"] if s["id"] == screen_id)


def test_reading_keeps_sitemaps_and_flows_only():
    data = read_mapline(load_fixture("projet.mapline"))
    assert [doc["name"] for doc in data["sitemaps"]] == ["Arborescence"]
    assert [doc["name"] for doc in data["flows"]] == ["Faire une demande"]
    assert "photo" not in json.dumps(data)
    bare = read_mapline({"roots": [{"id": "a", "name": "Accueil", "status": "new", "children": []}], "globals": []})
    assert bare["sitemaps"][0]["sitemap"]["roots"][0]["name"] == "Accueil"
    with pytest.raises(MaplineError):
        read_mapline({"name": "pas Mapline"})
    with pytest.raises(MaplineError, match="arborescence"):
        read_mapline({"version": 2, "docs": [{"id": "f", "kind": "flow", "flow": {"nodes": [], "links": []}}]})


def test_sitemap_links_parents_second_paths_and_global_screens():
    sitemap = read_mapline(load_fixture("projet.mapline"))["sitemaps"][0]["sitemap"]
    structure = sitemap_structure(sitemap)
    by_id = {screen["id"]: screen for screen in structure["screens"]}
    assert structure["start"] == "ml_cnx"
    targets = lambda sid: {(link["target"], link["source"]) for link in by_id[sid]["links"]}
    assert ("ml_liste", "sitemap") in targets("ml_cnx") and ("ml_compte", "global") in targets("ml_cnx")
    assert {("ml_new", "sitemap"), ("ml_detail", "sitemap")} <= targets("ml_liste")
    assert ("ml_detail", "sitemap") in targets("ml_new")  # "also": a second path
    assert ("mlx_x1", "sitemap") in targets("ml_new")  # a message of the screen
    assert not by_id["ml_compte"]["links"]
    assert by_id["mlx_x2"]["optional"] and by_id["mlx_x2"]["mapline"]["parent"] == "ml_detail"


def test_missing_screens_and_frames_outside_the_sitemap(client, mockup):
    pid = make_project(client, mockup)
    structure = client.get(f"/api/projects/{pid}/structure").json()
    assert structure["source"] == "mapline"
    screens = {screen["id"]: screen for screen in structure["screens"]}
    assert screens["ml_cnx"]["frame"] == "1:1" and screens["ml_cnx"]["match_score"] == 3
    assert screens["ml_new"]["frame"] == "1:3"  # "Nouvelle demande v2"
    assert {sid for sid, s in screens.items() if s["kind"] == "deduced"} == {"ml_liste", "ml_detail", "ml_compte"}
    assert {s["name"] for s in screens.values() if s["kind"] == "figma_only"} == {"Liste des demandes", "Bandeau d'aide"}
    assert {item["name"] for item in structure["missing_extras"]} == {"Montant invalide", "Annuler la demande ?"}
    assert screens["ml_liste"]["mapline"]["status"] == "redo"
    summary = client.get(f"/api/projects/{pid}").json()["mapline"]
    assert summary["screens"] == 5 and summary["with_mockup"] == 2 and summary["missing_extras"] == 2 and summary["outside"] == 2
    assert summary["flows"] == [{"id": "flow1", "name": "Faire une demande", "linked": 2, "used": False}]

    # A frame with another name is associated by hand; the planned links then lead somewhere.
    client.put(f"/api/projects/{pid}/screens/ml_liste", json={"frame": "1:2"})
    screens = screens_by_id(client, pid)
    assert screens["ml_liste"]["kind"] == "figma" and screens["ml_liste"]["match"] == "manual"
    assert "Liste des demandes" not in {s["name"] for s in screens.values() if s["kind"] == "figma_only"}
    from figma_reader import iter_nodes

    root = model_screen(client, pid, "ml_liste")["root"]
    navs = [node["nav"] for node in iter_nodes(root) if node.get("nav")]
    assert {"kind": "navigate", "screen": "ml_new", "from_flow": True, "source": "sitemap"} in navs

    # Screens without mockup carry what they should show.
    detail = model_screen(client, pid, "ml_compte")
    assert detail["kind"] == "deduced" and detail["status"] == "existing"
    assert model_screen(client, pid, "ml_new")["note"].startswith("Objet et montant")


def test_flows_are_optional_and_add_the_path_with_its_conditions(client, mockup):
    pid = make_project(client, mockup)
    assert all(link["source"] != "flow" for link in screens_by_id(client, pid)["ml_new"]["links"])
    body = client.put(f"/api/projects/{pid}/mapline", json={"flows": ["flow1", "inconnu"]}).json()
    assert body["mapline"]["flows"][0]["used"] is True
    flow_links = [link for link in screens_by_id(client, pid)["ml_new"]["links"] if link["source"] == "flow"]
    assert sorted(link["conditions"][0]["answer"] for link in flow_links) == ["Non", "Oui"]
    assert all(link["target"] == "ml_detail" for link in flow_links)
    # Importing again keeps the choices; removing the file brings the screens back to the mockup alone.
    client.post(f"/api/projects/{pid}/mapline", files={"file": ("portail.mapline", (FIXTURES / "projet.mapline").read_bytes())})
    assert client.get(f"/api/projects/{pid}").json()["mapline"]["flows"][0]["used"] is True
    assert client.delete(f"/api/projects/{pid}/mapline").json()["mapline"] is None
    assert client.get(f"/api/projects/{pid}/structure").json()["source"] is None
    bad = client.post(f"/api/projects/{pid}/mapline", files={"file": ("x.mapline", b'{"a": 1}')})
    assert bad.status_code == 422


def test_leads_to_menu_is_undoable(client, mockup):
    pid = make_project(client, mockup)
    root = model_screen(client, pid, "ml_new")["root"]
    from figma_reader import iter_nodes

    send = next(node for node in iter_nodes(root) if node.get("role") == "button")
    url = f"/api/projects/{pid}/screens/ml_new/links"
    entry = client.post(url, json={"node": send["id"], "target": "ml_detail"}).json()
    assert entry["changes"][0]["label"].endswith("relié à Détail d'une demande")
    assert model_screen(client, pid, "ml_new")["behaviors"]["actions"][send["id"]] == {"type": "navigate", "target": "ml_detail", "entity": None}
    assert client.post(url, json={"node": send["id"], "target": "ml_detail"}).status_code == 422  # already
    back = client.post(url, json={"node": send["id"], "target": "back"}).json()
    assert model_screen(client, pid, "ml_new")["behaviors"]["actions"][send["id"]]["type"] == "back"
    client.post(f"/api/projects/{pid}/screens/ml_new/chat/{back['id']}/undo")
    assert model_screen(client, pid, "ml_new")["behaviors"]["actions"][send["id"]]["target"] == "ml_detail"
    assert client.post(url, json={"node": send["id"], "target": None}).json()["reply"] == "Lien retiré."
    assert client.post(url, json={"node": send["id"], "target": None}).status_code == 422
    assert client.post(url, json={"node": send["id"], "target": "nulle_part"}).status_code == 422
    assert client.post(url, json={"node": "inconnu", "target": "ml_detail"}).status_code == 422


def test_expected_content_reaches_the_chat(client, mockup, fake_llm, monkeypatch):
    monkeypatch.setenv("CUSTOM_API_BASE", "http://llm.local/v1")
    monkeypatch.setenv("CUSTOM_API_KEY", "x")
    monkeypatch.setenv("CUSTOM_MODEL", "qwen")
    pid = make_project(client, mockup)
    fake_llm.queue({"reply": "Rien à changer."})
    assert client.post(f"/api/projects/{pid}/screens/ml_new/chat", json={"message": "Rends l’écran interactif"}).status_code == 200
    prompt = fake_llm.calls[-1]["messages"][-1]["content"]
    assert "Contenu attendu (arborescence Mapline) : Objet et montant" in prompt
