"""A livelier prototype: settings (transition, loading), variables, and a second format of a screen."""
import copy
import json

from conftest import FIXTURES


def project(client, mockup):
    pid = client.post("/api/projects", json={"name": "V"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])
    return pid


def test_settings_and_variables(client, mockup):
    pid = project(client, mockup)
    body = client.get(f"/api/projects/{pid}/settings").json()
    assert body["settings"] == {"transition": "slide", "loading": True, "loading_ms": 800, "gestures": True}
    body = client.put(f"/api/projects/{pid}/settings", json={"transition": "smart", "loading_ms": 99999}).json()
    assert body["settings"]["transition"] == "smart" and body["settings"]["loading_ms"] == 5000
    assert client.put(f"/api/projects/{pid}/settings", json={"transition": "warp"}).status_code == 422
    body = client.put(f"/api/projects/{pid}/variables", json={"variables": [
        {"name": "Connecté", "type": "bool"}, {"name": "rôle", "type": "choice", "options": ["Demandeur", "Manager"], "initial": "Manager"},
        {"name": "panier", "type": "number", "initial": "2"}, {"name": "", "type": "bool"}]}).json()
    assert [(v["name"], v["initial"]) for v in body["variables"]] == [("connecte", False), ("role", "Manager"), ("panier", 2)]
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert model["settings"]["transition"] == "smart" and len(model["variables"]) == 3

    # A button that changes a variable, an element shown on a variable.
    screen = next(s for s in model["screens"] if s["root"] and any(n.get("role") == "button" for n in [s["root"]] + (s["root"].get("children") or [])))
    button = next(n for n in screen["root"]["children"] if n.get("role") == "button")
    ok = client.post(f"/api/projects/{pid}/screens/{screen['id']}/behaviors", json={"kind": "actions", "key": button["id"], "value": {"type": "variable", "variable": "connecte", "op": "toggle", "target": None, "entity": None}})
    assert ok.status_code == 200, ok.text
    ok = client.post(f"/api/projects/{pid}/screens/{screen['id']}/behaviors", json={"kind": "visibility", "key": button["id"], "value": {"variable": "role", "op": "==", "value": "Manager"}})
    assert ok.status_code == 200, ok.text
    model = client.get(f"/api/projects/{pid}/prototype").json()
    behaviors = next(s for s in model["screens"] if s["id"] == screen["id"])["behaviors"]
    assert behaviors["actions"][button["id"]]["op"] == "toggle"
    assert behaviors["visibility"][button["id"]] == {"variable": "role", "op": "==", "value": "Manager"}
    bad = client.post(f"/api/projects/{pid}/screens/{screen['id']}/behaviors", json={"kind": "actions", "key": button["id"], "value": {"type": "variable", "variable": "inconnue", "target": None, "entity": None}})
    assert bad.status_code == 422


def test_second_format_shares_links_and_behaviours(client, mockup):
    wide = copy.deepcopy(mockup)
    page = next(p for p in wide["document"]["children"] if any(f["id"] == "1:1" for f in p["children"]))
    login = copy.deepcopy(next(f for f in page["children"] if f["id"] == "1:1"))

    def reid(node, prefix):
        node["id"] = prefix + node["id"]
        for child in node.get("children") or []:
            reid(child, prefix)

    reid(login, "d")
    login["name"] = "Connexion – desktop"
    login["absoluteBoundingBox"] = {**login["absoluteBoundingBox"], "width": 1440, "height": 900}
    page["children"].append(login)
    pid = project(client, wide)
    client.post(f"/api/projects/{pid}/mapline", files={"file": ("portail.mapline", (FIXTURES / "projet.mapline").read_bytes())})
    client.post(f"/api/projects/{pid}/tree", json={"origin": "mapline"})
    view = client.put(f"/api/projects/{pid}/tree/place", json={"frame": "d1:1", "card": "ml_cnx", "role": "alt"}).json()
    card = next(c for c in view["cards"] if c["id"] == "ml_cnx")
    assert card["alt"] == "d1:1" and card["alt_name"] == "Connexion – desktop"
    assert "d1:1" not in {item["frame"] for item in view["tray"]}
    client.post(f"/api/projects/{pid}/screens/ml_cnx/behaviors", json={"kind": "actions", "key": "1:20", "value": {"type": "back", "target": None, "entity": None}})
    screen = next(s for s in client.get(f"/api/projects/{pid}/prototype").json()["screens"] if s["id"] == "ml_cnx")
    assert screen["alt"]["width"] == 1440
    assert screen["alt"]["behaviors"]["actions"] == {"d1:20": {"type": "back", "target": None, "entity": None}}
