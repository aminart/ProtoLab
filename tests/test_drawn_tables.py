"""Rows drawn one by one in Figma, made a table of data (fabricated screens)."""
from test_direct import _frame, _text
from test_folder_and_links import _at, _button, _export, _project

import drawn_tables


def _var(name, kind, value):
    return {"id": name, "name": f"rdv/{name}", "resolvedType": kind, "variableCollectionId": "c", "valuesByMode": {"m": value}}


VARIABLES = {"meta": {"variableCollections": {"c": {"id": "c", "name": "rdv", "defaultModeId": "m", "modes": [{"modeId": "m", "name": "M"}]}}, "variables": {
    "actif": _var("actif", "BOOLEAN", True), "reserve": _var("reserve", "BOOLEAN", False), "tous": _var("tous", "BOOLEAN", True),
    "motif": _var("motif", "STRING", "Suivi"), "jour": _var("jour", "STRING", "Mardi 5 janvier 2027"), "qui": _var("qui", "STRING", "Dr A")}}}


def _click(node, *actions):
    return {**node, "interactions": [{"trigger": {"type": "ON_CLICK"}, "actions": list(actions)}]}


def _to(screen):
    return {"type": "NODE", "destinationId": screen, "navigation": "NAVIGATE"}


def _set(variable, value, kind="BOOLEAN"):
    return {"type": "SET_VARIABLE", "variableId": variable, "variableValue": {"type": kind, "resolvedType": kind, "value": value}}


def _bound(node, **variables):
    return {**node, "boundVariables": {key: {"type": "VARIABLE_ALIAS", "id": name} for key, name in variables.items()}}


def _line(node_id, *texts, **extra):
    # Named after what it says, as many tools export it.
    return {"id": node_id, "name": texts[0], "type": "FRAME", "layoutMode": "VERTICAL", "children": [_text(f"{node_id}-{i}", text, text) for i, text in enumerate(texts)], **extra}


def _box(node_id, name, *children):
    return {"id": node_id, "name": name, "type": "FRAME", "layoutMode": "VERTICAL", "children": list(children)}


def _clinic():
    doctors = _box("1:5", "Praticiens", _click(_line("1:6", "Dr Alice Morel", "Cardiologie · Bâtiment A"), _to("2:1")), _click(_line("1:7", "Dr Karim Haddad", "Cardiologie · Bâtiment B"), _to("2:1")),
                   _bound(_click(_line("1:8", "Dr Paul Girard", "Médecine générale · Bâtiment A"), _to("2:1")), visible="tous"))
    made = _line("2:7", "Suivi", "Mardi 5 janvier 2027", "Dr A")
    made["children"] = [_bound(text, characters=name) for text, name in zip(made["children"], ("motif", "jour", "qui"))]
    visits = _box("2:5", "Rendez-vous à venir", _bound(_click(_line("2:6", "Consultation", "Lundi 4 janvier 2027 · Dr Alice Morel"), _to("3:1")), visible="actif"), _bound(made, visible="reserve"))
    menu = _box("4:5", "Dossier", _click(_line("4:6", "Ordonnances", "Vos prescriptions"), _to("1:1")), _click(_line("4:7", "Résultats", "Vos analyses"), _to("2:1")))
    steps = _box("4:8", "Étapes", _line("4:9", "1", "Motif"), _line("4:10", "2", "Praticien"))
    account = _box("4:11", "Coordonnées", _line("4:12", "Adresse e-mail", "paul@example.net"), _line("4:13", "Téléphone", "06 00 00 00 00"))
    return {**_export("Clinique", [
        _at(_frame("1:1", "Choisir", [doctors, _click(_button("1:9", "Tous"), _set("tous", True))]), 0),
        _at(_frame("2:1", "Mes visites", [visits]), 500),
        _at(_frame("3:1", "Détail", [_text("3:2", "Titre", "Consultation"), _text("3:3", "Quand", "Lundi 4 janvier 2027 avec Dr Alice Morel"), _click(_button("3:4", "Annuler"), _set("actif", False), _to("2:1"))]), 1000),
        _at(_frame("4:1", "Dossier", [menu, steps, account]), 1500),
    ]), "variables": VARIABLES}


def _model(client, pid):
    return client.get(f"/api/projects/{pid}/prototype").json()


def _tables(model):
    return {screen["name"]: list(((screen["behaviors"].get("tables")) or {}).values()) for screen in model["screens"]}


def test_rows_become_tables_and_menus_do_not(client):
    model = _model(client, _project(client, _clinic()))
    tables = _tables(model)
    assert tables["Dossier"] == [] and not any(screen["behaviors"].get("lists") for screen in model["screens"])
    entities = {entity["name"]: [field["name"] for field in entity["fields"]] for entity in model["entities"]}
    assert entities["praticiens"] == ["praticien", "specialite", "lieu"]
    assert [list(record.values())[1:] for record in model["seed"]["praticiens"]][2] == ["Dr Paul Girard", "Médecine générale", "Bâtiment A"]
    # The columns take the names of the variables; what is made during the visit is not a record at the start.
    assert entities["rendez_vous_a_venir"] == ["motif", "jour", "qui"]
    assert len(model["seed"]["rendez_vous_a_venir"]) == 1
    made = tables["Mes visites"][0]["rows"][1]
    assert made["created"] == {"motif": "motif", "jour": "jour", "qui": "qui"} and made["visible"] == "reserve"
    # A filter of the screen starts again at each visit; what became of a visit is kept.
    assert "actif" in model["lasting"] and "tous" not in model["lasting"]


def test_the_detail_follows_the_row(client):
    detail = next(screen for screen in _model(client, _project(client, _clinic()))["screens"] if screen["name"] == "Détail")
    shown = detail["behaviors"]["bindings"]["3:3"]
    assert shown["chosen"] and {shown["field"], *(part["field"] for part in shown["parts"])} == {"jour", "qui"}


def test_a_table_is_edited_and_comes_back(client):
    pid = _project(client, _clinic())
    before = _model(client, pid)
    rows = before["seed"]["praticiens"]
    path = f"/api/projects/{pid}/data/praticiens"
    saved = client.put(path, json={"records": [{**rows[0], "lieu": "Bâtiment C", "autre": "x"}, *rows[1:], {"praticien": "Dr Inès Morel", "specialite": "Dermatologie"}]}).json()["records"]
    assert saved[0] == {"id": rows[0]["id"], "praticien": "Dr Alice Morel", "specialite": "Cardiologie", "lieu": "Bâtiment C"}
    assert saved[3]["id"] and saved[3]["lieu"] == ""
    model = _model(client, pid)
    assert model["seed"]["praticiens"] == saved
    assert [entity["name"] for entity in model["entities"]] == [entity["name"] for entity in before["entities"]]
    # Written on the screen itself: the table says the same.
    screen = next(item for item in model["screens"] if item["name"] == "Choisir")
    client.put(f"/api/projects/{pid}/texts/{screen['id']}", json={"node": "1:7-1", "text": "Neurologie · Bâtiment D"})
    assert _model(client, pid)["seed"]["praticiens"][1]["specialite"] == "Neurologie"
    assert client.put(f"/api/projects/{pid}/data/inconnu", json={"records": []}).status_code == 404
    client.delete(path)
    assert len(_model(client, pid)["seed"]["praticiens"]) == 3


def test_names_of_columns():
    assert drawn_tables._names([["09:00", "10:30"], ["PDF", "PDF"], ["Terminé", "Attendu"], ["12 €", "3 €"], ["Paul", "Zoé Lopez"]], [None] * 5) == ["heure", "format", "statut", "montant", "nom"]
