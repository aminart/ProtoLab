"""Realistic behaviour: search, filters and order of a list, counts and totals, conditional
display, test profiles."""
import json

from ai_enrichment import clean_behaviors
from figma_reader import iter_nodes


def make_project(client, mockup):
    pid = client.post("/api/projects", json={"name": "Portail"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])
    return pid


ENTITIES = [{"name": "demande", "label": "Demande", "fields": [{"name": "objet", "label": "Objet", "type": "text"},
                                                             {"name": "montant", "label": "Montant", "type": "number"},
                                                             {"name": "statut", "label": "Statut", "type": "enum"}]}]


def screen_root(client, pid, screen_id):
    return next(s for s in client.get(f"/api/projects/{pid}/prototype").json()["screens"] if s["id"] == screen_id)["root"]


def test_lists_counts_and_conditions_are_checked(client, mockup):
    pid = make_project(client, mockup)
    liste = screen_root(client, pid, "figma_1_2")
    nouvelle = screen_root(client, pid, "figma_1_3")
    container = next(n for n in iter_nodes(liste) if n["name"] == "Liste")["id"]
    title = next(n for n in iter_nodes(liste) if n["name"] == "Titre")["id"]
    button = next(n for n in iter_nodes(liste) if n.get("role") == "button")["id"]
    raw = {
        "lists": [{"container": container, "entity": "demande", "fields": {}, "search": button,
                   "filters": [{"node": button, "field": "statut", "op": "==", "value": "En attente"}, {"node": button, "field": "inconnu"}],
                   "sort": {"field": "montant", "order": "desc"}}],
        "bindings": [{"node": title, "entity": "demande", "aggregate": "count", "where": {"field": "statut", "op": "==", "value": "Validée"}}],
        "visibility": [{"node": button, "entity": "demande", "field": "statut", "op": "==", "value": "En attente", "profiles": ["manager", "fantome"]},
                       {"node": title, "profiles": ["fantome"]}],
    }
    cleaned, dropped = clean_behaviors(raw, liste, ENTITIES, set(), {"manager"})
    bound = cleaned["lists"][container]
    assert "search" not in bound  # a button is not a search field
    assert bound["filters"] == [{"node": button, "field": "statut", "op": "==", "value": "En attente"}]
    assert bound["sort"] == {"field": "montant", "order": "desc"}
    assert cleaned["bindings"][title] == {"entity": "demande", "field": "", "aggregate": "count", "where": {"field": "statut", "op": "==", "value": "Validée"}}
    assert cleaned["visibility"] == {button: {"entity": "demande", "field": "statut", "op": "==", "value": "En attente", "profiles": ["manager"]}}
    assert any("condition" in item for item in dropped)
    field = next(n for n in iter_nodes(nouvelle) if n.get("role") == "input")["id"]
    assert clean_behaviors({"lists": [{"container": container, "entity": "demande", "search": field}]}, liste, ENTITIES, set())[0]["lists"] == {
        container: {"entity": "demande", "template": bound["template"], "items": bound["items"], "fields": {}, "target": None}}


def test_profiles_reach_the_model_and_the_chat(client, mockup, fake_llm):
    pid = make_project(client, mockup)
    body = client.put(f"/api/projects/{pid}/profiles", json={"profiles": [
        {"name": "Manager", "start": "figma_1_2"}, {"name": "Demandeur"}, {"name": "Manager"}, {"name": "  "}]}).json()
    assert [(p["id"], p["name"], p["start"]) for p in body["profiles"]] == [("manager", "Manager", "figma_1_2"), ("demandeur", "Demandeur", None), ("manager_2", "Manager", None)]
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert model["profiles"][0] == {"id": "manager", "name": "Manager", "start": "figma_1_2"}
    liste = screen_root(client, pid, "figma_1_2")
    button = next(n for n in iter_nodes(liste) if n.get("role") == "button")["id"]
    fake_llm.queue({"reply": "Visible pour le manager.", "visibility": [{"node": button, "profiles": ["manager"]}]})
    entry = client.post(f"/api/projects/{pid}/screens/figma_1_2/chat", json={"message": "Ce bouton n’est visible que pour le manager", "selection": button}).json()
    assert entry["changes"][0]["label"] == "« Nouvelle demande » visible seulement pour manager"
    assert "Profils de test : manager (Manager)" in fake_llm.calls[-1]["messages"][1]["content"]
    screen = next(s for s in client.get(f"/api/projects/{pid}/prototype").json()["screens"] if s["id"] == "figma_1_2")
    assert screen["behaviors"]["visibility"] == {button: {"profiles": ["manager"]}}
    client.post(f"/api/projects/{pid}/screens/figma_1_2/chat/{entry['id']}/undo")
    screen = next(s for s in client.get(f"/api/projects/{pid}/prototype").json()["screens"] if s["id"] == "figma_1_2")
    assert not screen["behaviors"].get("visibility")
