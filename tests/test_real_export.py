"""What a first real export of the plugin showed: empty texts in the interactions, borders that take room, the first screen."""
from test_direct import _frame, _text
from test_folder_and_links import _at, _button, _export, _project

import figma_reader
import lost_values


def _set(variable, value=None):
    return {"type": "SET_VARIABLE", "variableId": variable, "variableValue": {"type": "STRING", "resolvedType": "STRING", "value": value}}


def _on(node, *actions):
    return {**node, "interactions": [{"trigger": {"type": "ON_CLICK"}, "actions": list(actions)}]}


VARIABLES = {"meta": {"variableCollections": {"c": {"id": "c", "name": "rdv", "defaultModeId": "m", "modes": [{"modeId": "m", "name": "M"}]}}, "variables": {
    key: {"id": key, "name": key, "resolvedType": "STRING", "variableCollectionId": "c", "valuesByMode": {"m": value}}
    for key, value in {"motif": "Consultation de cardiologie", "qui": "Dr Alice Morel", "jour": "Mardi 5 janvier 2027", "heure": "14:30", "libre": "Abc"}.items()}}}


def _row(node_id, *texts):
    return {"id": node_id, "name": "Ligne", "type": "FRAME", "children": [_text(f"{node_id}{i}", "Texte", text) for i, text in enumerate(texts)]}


def _booking():
    slots = {"id": "3:5", "name": "Colonnes", "type": "FRAME", "children": [
        {"id": f"3:{day}", "name": "Colonne", "type": "FRAME", "children": [_row(f"3:{day}d", name, f"0{day}"), _on(_row(f"3:{day}h", hour), _set("jour"), _set("heure"))]}
        for day, name, hour in ((4, "Lun.", "11:00"), (7, "Jeu.", "9:30"))]}
    return {**_export("RDV", [
        _at(_frame("2:1", "Motif", [_on(_row("2:2", "Suivi de cardiologie", "15 min"), _set("motif")), _on(_row("2:3", "Consultation de médecine générale", "30 min"), _set("motif"))]), 0),
        _at(_frame("2:20", "Praticien", [_on(_row("2:21", "Dr Paul Girard", "Médecine générale · Bâtiment A"), _set("qui"), _set("motif")), _on(_row("2:22", "Autre"), _set("libre"))]), 500),
        _at(_frame("3:1", "Créneau", [{"id": "3:2", "name": "Zone", "type": "FRAME", "children": [slots]}]), 1000),
        _at(_frame("1:1", "Connexion", [_on(_button("1:9", "Entrer dans l’essai"), _set("motif"), _set("jour"))]), 1500),
    ]), "variables": VARIABLES}


def _values(payload):
    out = {}
    for entry in payload["nodes"].values():
        for node in figma_reader.iter_nodes(entry["document"]):
            for interaction in node.get("interactions") or []:
                out[node["id"]] = [action["variableValue"]["value"] for action in interaction["actions"] if action["type"] == "SET_VARIABLE"]
    return out


def test_the_lost_texts_are_found_in_what_is_clicked():
    payload = _booking()
    assert lost_values.restore(payload) == 10
    assert _values(payload) == {
        "2:2": ["Suivi de cardiologie"], "2:3": ["Consultation de médecine générale"], "2:21": ["Dr Paul Girard", "Consultation de médecine générale"],
        "2:22": [None], "3:4h": ["Lundi 4 janvier 2027", "11:00"], "3:7h": ["Jeudi 7 janvier 2027", "9:30"],
        "1:9": ["Consultation de cardiologie", "Mardi 5 janvier 2027"]}
    # What the export says is never replaced.
    payload["nodes"]["2:1"]["document"]["children"][0]["interactions"][0]["actions"][0]["variableValue"]["value"] = "Écrit"
    lost_values.restore(payload)
    assert _values(payload)["2:2"] == ["Écrit"]


def test_a_text_not_found_leaves_the_variable(client):
    model = client.get(f"/api/projects/{_project(client, _booking())}/prototype").json()
    screen = next(item for item in model["screens"] if item["name"] == "Praticien")
    assert all(action["kind"] != "setvar" for node in figma_reader.iter_nodes(screen["root"]) if node["id"] == "2:22"
               for reaction in node.get("reactions") or [] for action in reaction["actions"])


def test_a_border_counted_by_figma_takes_its_room():
    node = {"layoutMode": "HORIZONTAL", "paddingTop": 10, "paddingBottom": 10, "strokeWeight": 1, "strokesIncludedInLayout": True, "strokes": [{"type": "SOLID", "color": {"r": 0, "g": 0, "b": 0, "a": 1}}]}
    assert figma_reader._container_style(node)["padding"] == "11px 1px 11px 1px"
    assert figma_reader._container_style({**node, "strokes": []})["padding"] == "10px 0px 10px 0px"
    assert figma_reader._container_style({**node, "strokesIncludedInLayout": False})["padding"] == "10px 0px 10px 0px"
    assert figma_reader._container_style({**node, "individualStrokeWeights": {"bottom": 2}})["padding"] == "10px 0px 12px 0px"


def test_the_prototype_starts_at_the_sign_in_or_where_figma_says(client):
    start = lambda payload: client.get(f"/api/projects/{_project(client, payload)}/prototype").json()["start"]
    assert start(_booking()) == "figma_1_1"
    assert start({**_booking(), "flows": [{"name": "Flow 1", "screenId": "3:1"}]}) == "figma_3_1"


def test_no_link_is_offered_for_a_step_to_come_nor_for_a_return_trip(client):
    def step(node_id, number, label):
        return {"id": node_id, "name": label, "type": "FRAME", "layoutMode": "HORIZONTAL", "children": [_text(f"{node_id}n", "Numéro", number), _text(f"{node_id}t", "Nom", label)]}

    pid = _project(client, _export("Étapes", [
        _at(_frame("1:1", "Motif", [step("1:2", "1", "Motif"), step("1:3", "2", "Confirmation")]), 0),
        _at(_frame("2:1", "Confirmation", [step("2:2", "✓", "Motif"), step("2:3", "2", "Confirmation"), _text("2:4", "Sens", "Aller"), _text("2:5", "Sens", "Retour")]), 500)]))
    offered = {(item["screen"], item["target"]) for item in client.get(f"/api/projects/{pid}/link-ideas").json()["ideas"]}
    assert offered == {("figma_2_1", "figma_1_1")}
