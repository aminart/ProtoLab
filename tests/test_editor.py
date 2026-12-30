"""The editor: several Figma exports, component variants, the chat (with undo) and data files."""
import json

from conftest import FIXTURES
from data_import import DataError, read_data_file
from figma_reader import iter_nodes


def make_project(client, mockup):
    pid = client.post("/api/projects", json={"name": "Portail"}).json()["id"]
    response = client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])
    assert response.status_code == 200
    return pid


def screen_root(client, pid, screen_id):
    return next(s for s in client.get(f"/api/projects/{pid}/prototype").json()["screens"] if s["id"] == screen_id)["root"]


def test_one_export_per_screen_and_replacement(client, mockup):
    pid = client.post("/api/projects", json={"name": "Écrans"}).json()["id"]
    frames = mockup["document"]["children"][1]["children"]
    one = {"name": "x", "nodes": {"1:1": {"document": frames[0], "components": mockup["components"], "componentSets": mockup["componentSets"]}}}
    two = {"name": "x", "nodes": {"1:2": {"document": frames[1], "components": mockup["components"], "componentSets": mockup["componentSets"]}}}
    body = client.post(f"/api/projects/{pid}/figma", files=[("files", ("connexion.json", json.dumps(one).encode())),
                                                            ("files", ("liste.json", json.dumps(two).encode())),
                                                            ("files", ("notes.json", b'{"a": 1}'))]).json()
    assert body["imported"] == 2 and body["import_errors"][0]["file"] == "notes.json"
    assert [f["name"] for f in body["figma"]["files"]] == ["connexion.json", "liste.json"]
    screens = client.get(f"/api/projects/{pid}/structure").json()["screens"]
    assert [s["name"] for s in screens] == ["01 - Connexion", "Liste des demandes"]

    # The same file again replaces it; a file can be removed.
    frames[0]["name"] = "Connexion v2"
    one = {"name": "x", "nodes": {"1:1": {"document": frames[0]}}}
    body = client.post(f"/api/projects/{pid}/figma", files=[("files", ("connexion.json", json.dumps(one).encode()))]).json()
    assert len(body["figma"]["files"]) == 2
    assert client.get(f"/api/projects/{pid}/structure").json()["screens"][0]["name"] == "Connexion v2"
    body = client.delete(f"/api/projects/{pid}/figma/{body['figma']['files'][0]['id']}").json()
    assert [s["name"] for s in client.get(f"/api/projects/{pid}/structure").json()["screens"]] == ["Liste des demandes"]


def test_projects_of_0_1_0_keep_their_mockup(client, mockup):
    import project_store as store

    pid = client.post("/api/projects", json={"name": "Ancien"}).json()["id"]
    project = store.load_project(pid)
    project.pop("figma_files")
    project["figma"] = {"name": "maquette.json", "imported_at": "", "page_id": "0:2"}
    store.save_project(project)
    (store.project_dir(pid) / "figma.json").write_text(json.dumps(mockup), encoding="utf-8")
    assert client.get(f"/api/projects/{pid}").json()["figma"]["frames"] == 4
    assert store.load_project(pid)["figma_files"][0]["id"] == "principal"


def test_variants_of_used_components_reach_the_model(client, mockup):
    pid = make_project(client, mockup)
    client.post("/api/libraries/global", files=[("files", ("ds.json", (FIXTURES / "global_components.json").read_bytes()))])
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert set(model["variants"]) == {"set-input"}
    variants = {v["props"]["State"]: v for v in model["variants"]["set-input"]}
    assert set(variants) == {"Default", "Error"}
    assert [n["name"] for n in iter_nodes(variants["Error"]["tree"]) if n["type"] == "text"] == ["Label", "Placeholder", "Helper text"]
    instance = next(n for n in iter_nodes(model["screens"][0]["root"]) if n.get("role") == "input")
    assert instance["component"]["setKey"] == "set-input" and instance["component"]["props"] == {"State": "Default"}
    client.delete("/api/libraries/global")


def test_chat_changes_are_checked_recorded_and_undone(client, fake_llm, mockup):
    pid = make_project(client, mockup)
    root = screen_root(client, pid, "figma_1_3")
    inputs = [n["id"] for n in iter_nodes(root) if n.get("role") == "input"]
    button = next(n["id"] for n in iter_nodes(root) if n.get("role") == "button")
    fake_llm.queue({
        "reply": "Le bouton Envoyer vérifie le formulaire puis mène à la liste.",
        "entities": [{"name": "demande", "label": "Demande", "fields": [{"name": "objet", "type": "text"}, {"name": "montant", "type": "number"}]}],
        "seed": {"demande": [{"id": "d1", "objet": "Licences", "montant": 300}]},
        "fields": [{"node": inputs[1], "entity": "demande", "field": "montant", "required": True, "format": "number", "max": 500, "message": "Trop élevé"}],
        "actions": [{"node": button, "type": "submit", "entity": "demande", "target": "figma_1_2", "disabled_until_valid": True},
                    {"node": "9:99", "type": "navigate", "target": "figma_1_2"}],
    })
    entry = client.post(f"/api/projects/{pid}/screens/figma_1_3/chat", json={"message": "Envoyer enregistre la demande", "selection": button}).json()
    prompt = fake_llm.user_prompt(0)
    assert "« Envoyer enregistre la demande »" in prompt and f"Élément sélectionné : [{button}] « Envoyer »" in prompt
    assert entry["reply"].startswith("Le bouton Envoyer")
    assert [c["kind"] for c in entry["changes"]] == ["data", "fields", "actions"]
    assert entry["changes"][2]["label"].startswith("« Envoyer » vérifie le formulaire et enregistre demande, puis Liste des demandes")
    assert "désactivé tant que" in entry["changes"][2]["label"]
    assert len(entry["dropped"]) == 1
    behaviors = next(s for s in client.get(f"/api/projects/{pid}/prototype").json()["screens"] if s["id"] == "figma_1_3")["behaviors"]
    assert behaviors["actions"][button]["disabled_until_valid"] is True

    # The summary of current behaviours goes to the next request.
    fake_llm.queue({"reply": "Retiré.", "remove": [button]})
    second = client.post(f"/api/projects/{pid}/screens/figma_1_3/chat", json={"message": "Enlève l’action du bouton"}).json()
    assert "« Envoyer » vérifie le formulaire" in fake_llm.user_prompt(1)
    assert second["changes"][0]["label"] == "Retiré : Envoyer"

    # Undo: the older request cannot be undone before the newer one touching the same button.
    assert client.post(f"/api/projects/{pid}/screens/figma_1_3/chat/{entry['id']}/undo").status_code == 409
    assert client.post(f"/api/projects/{pid}/screens/figma_1_3/chat/{second['id']}/undo").json()["undone"] is True
    assert client.post(f"/api/projects/{pid}/screens/figma_1_3/chat/{entry['id']}/undo").json()["undone"] is True
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert not any(next(s for s in model["screens"] if s["id"] == "figma_1_3")["behaviors"].values())
    assert model["entities"] == [] and model["seed"] == {}
    history = client.get(f"/api/projects/{pid}/screens/figma_1_3/chat").json()
    assert [h["undone"] for h in history] == [True, True]


def test_ambiguous_request_changes_nothing(client, fake_llm, mockup):
    pid = make_project(client, mockup)
    fake_llm.queue({"reply": "Quel bouton : Envoyer ou Annuler ?"})
    entry = client.post(f"/api/projects/{pid}/screens/figma_1_3/chat", json={"message": "ce bouton mène à la liste"}).json()
    assert entry["changes"] == [] and entry["reply"] == "Rien n’a changé pour l’instant. Quel bouton : Envoyer ou Annuler ?"
    assert client.post(f"/api/projects/{pid}/screens/figma_1_3/chat", json={"message": "  "}).status_code == 422


def test_remove_one_behavior_from_the_list(client, fake_llm, mockup):
    pid = make_project(client, mockup)
    root = screen_root(client, pid, "figma_1_3")
    button = next(n["id"] for n in iter_nodes(root) if n.get("role") == "button")
    fake_llm.queue({"actions": [{"node": button, "type": "navigate", "target": "figma_1_1"}]})
    client.post(f"/api/projects/{pid}/screens/figma_1_3/chat", json={"message": "Envoyer mène à la connexion"})
    entry = client.delete(f"/api/projects/{pid}/screens/figma_1_3/behaviors/actions/{button}").json()
    assert entry["changes"][0]["before"]["target"] == "figma_1_1"
    assert client.delete(f"/api/projects/{pid}/screens/figma_1_3/behaviors/actions/{button}").status_code == 404


def test_data_files():
    csv = "Objet;Montant (€);Statut;Date;Urgent\nLicences;320;Validée;12/11/2026;oui\nFormation;450,5;En attente;2026-11-20;non\n".encode("cp1252")
    [result] = read_data_file("demandes.csv", csv)
    assert result["entity"]["name"] == "demandes"
    assert {f["name"]: f["type"] for f in result["entity"]["fields"]} == {"objet": "text", "montant": "number", "statut": "text", "date": "date", "urgent": "boolean"}
    assert result["records"][1] == {"id": "demandes_2", "objet": "Formation", "montant": 450.5, "statut": "En attente", "date": "2026-11-20", "urgent": False}
    several = read_data_file("donnees.json", json.dumps({"clients": [{"id": "c1", "nom": "Ada"}], "produits": [{"nom": "Stylo", "prix": 2}]}).encode())
    assert [item["entity"]["name"] for item in several] == ["clients", "produits"] and several[0]["records"][0]["id"] == "c1"
    try:
        read_data_file("x.json", b'"texte"')
    except DataError:
        pass
    else:
        raise AssertionError("un JSON sans liste doit être refusé")


def test_data_routes(client):
    pid = client.post("/api/projects", json={"name": "Données"}).json()["id"]
    body = client.post(f"/api/projects/{pid}/data", files=[("files", ("demandes.csv", "objet,montant\nA,1\nB,2\n".encode()))]).json()
    assert body["analysis"]["entities"] == [{"name": "demandes", "label": "Demandes", "fields": 2, "records": 2}]
    assert client.get(f"/api/projects/{pid}/prototype").json()["seed"]["demandes"][1]["montant"] == 2
    assert client.delete(f"/api/projects/{pid}/data/demandes").json()["analysis"]["entities"] == []


def _ask(client, pid):
    return client.post(f"/api/projects/{pid}/screens/figma_1_1/chat", json={"message": "Mets ce bouton en vert"}).json()


def test_chat_never_says_done_when_nothing_changed(client, fake_llm, mockup):
    pid = make_project(client, mockup)
    done = {"reply": "C’est fait, le bouton est vert.", "actions": [{"node": "bouton", "type": "navigate", "target": "figma_1_2"}]}
    fake_llm.queue(done, done)
    entry = _ask(client, pid)
    assert entry["changes"] == [] and entry["reply"].startswith("Rien n’a changé")
    assert len(fake_llm.calls) == 2 and "ne changeait rien" in fake_llm.calls[1]["messages"][-1]["content"]


def test_chat_second_answer_is_applied_and_a_question_is_kept(client, fake_llm, mockup):
    pid = make_project(client, mockup)
    button = next(n["id"] for n in iter_nodes(screen_root(client, pid, "figma_1_1")) if n.get("role") == "button")
    fake_llm.queue({"reply": "C’est fait."}, {"reply": "Le bouton revient en arrière.", "actions": [{"node": button, "type": "back"}]})
    entry = _ask(client, pid)
    assert len(entry["changes"]) == 1 and entry["reply"] == "Le bouton revient en arrière."
    fake_llm.queue({"reply": "Quel écran faut-il ouvrir ?"})
    assert _ask(client, pid)["reply"] == "Rien n’a changé pour l’instant. Quel écran faut-il ouvrir ?" and len(fake_llm.calls) == 3
