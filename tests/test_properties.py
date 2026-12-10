"""The properties panel: behaviours set without the model, checked, kept in the history."""
import json

from figma_reader import iter_nodes


def make_project(client, mockup):
    pid = client.post("/api/projects", json={"name": "Portail"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])
    client.post(f"/api/projects/{pid}/data", files=[("files", ("demandes.csv", "objet;montant;statut\nA;10;Validée\nB;20;En attente\n".encode()))])
    return pid


def model_screen(client, pid, screen_id):
    return next(s for s in client.get(f"/api/projects/{pid}/prototype").json()["screens"] if s["id"] == screen_id)


def test_properties_set_check_and_undo(client, mockup):
    pid = make_project(client, mockup)
    screen = model_screen(client, pid, "figma_1_3")
    field = next(n for n in iter_nodes(screen["root"]) if n.get("role") == "input" and n["input"]["label"] == "Montant (€)")["id"]
    url = f"/api/projects/{pid}/screens/figma_1_3/behaviors"
    entry = client.post(url, json={"kind": "fields", "key": field, "value": {"required": True, "format": "number", "max": 500, "message": "Entre 1 et 500 €", "entity": "demandes", "field": "montant"}}).json()
    assert entry["changes"][0]["label"].startswith("Champ « Montant (€) » : obligatoire, nombre, max 500")
    rule = model_screen(client, pid, "figma_1_3")["behaviors"]["fields"][field]
    assert rule["required"] is True and rule["field"] == "montant"
    assert client.post(url, json={"kind": "fields", "key": field, "value": {"required": True, "format": "number", "max": 500, "message": "Entre 1 et 500 €", "entity": "demandes", "field": "montant"}}).status_code == 422
    assert client.post(url, json={"kind": "lists", "key": field, "value": {"entity": "demandes"}}).status_code == 422
    assert client.post(url, json={"kind": "inconnu", "key": field, "value": {}}).status_code == 422
    client.post(f"/api/projects/{pid}/screens/figma_1_3/chat/{entry['id']}/undo")
    assert not model_screen(client, pid, "figma_1_3")["behaviors"].get("fields")

    liste = model_screen(client, pid, "figma_1_2")
    group = liste["groups"][0]
    body = client.post(f"/api/projects/{pid}/screens/figma_1_2/behaviors", json={"kind": "lists", "key": group["container"], "value": {
        "entity": "demandes", "fields": {group["texts"][0]: "objet"}, "sort": {"field": "montant", "order": "desc"}}}).json()
    assert "triée par montant décroissant" in body["changes"][0]["label"]
    assert client.post(f"/api/projects/{pid}/screens/figma_1_2/behaviors", json={"kind": "lists", "key": group["container"], "value": None}).json()["reply"] == "Retiré."
