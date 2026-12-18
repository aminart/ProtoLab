"""Mode direct: a Figma export becomes a prototype ready to test — every Figma interaction, the fields
and their rules, the data shown, lists and their records, read in the layers."""
from __future__ import annotations

from typing import Any

import pytest

from conftest import import_export


def _text(node_id: str, name: str, characters: str) -> dict[str, Any]:
    return {"id": node_id, "name": name, "type": "TEXT", "characters": characters, "style": {"fontSize": 14},
            "fills": [{"type": "SOLID", "color": {"r": 0, "g": 0, "b": 0, "a": 1}}]}


def _field(node_id: str, label: str, placeholder: str) -> dict[str, Any]:
    return {
        "id": node_id, "name": f"Champ {label}", "type": "FRAME", "layoutMode": "VERTICAL",
        "children": [
            _text(f"{node_id}a", "Libellé", label),
            {"id": f"{node_id}b", "name": "Input", "type": "FRAME", "strokes": [{"type": "SOLID", "color": {"r": 0.8, "g": 0.8, "b": 0.8, "a": 1}}],
             "strokeWeight": 1, "children": [_text(f"{node_id}c", "Placeholder", placeholder)]},
        ],
    }


def _frame(node_id: str, name: str, children: list[dict[str, Any]], **extra: Any) -> dict[str, Any]:
    return {"id": node_id, "name": name, "type": "FRAME", "absoluteBoundingBox": {"x": 0, "y": 0, "width": 390, "height": 844},
            "layoutMode": "VERTICAL", "children": children, **extra}


def _row(node_id: str, objet: str, montant: str) -> dict[str, Any]:
    return {"id": node_id, "name": "Ligne", "type": "FRAME", "layoutMode": "HORIZONTAL",
            "children": [_text(f"{node_id}a", "{{objet}}", objet), _text(f"{node_id}b", "{{montant}}", montant)]}


FORM = _frame("10:1", "Nouvelle demande", [
    _field("10:2", "Objet *", "Ex. : ordinateur"),
    _field("10:6", "E-mail", "prenom.nom@exemple.fr"),
    {"id": "10:8", "name": "Bouton principal", "type": "FRAME", "children": [_text("10:9", "Label", "Envoyer")],
     "interactions": [{"trigger": {"type": "ON_CLICK"}, "actions": [{"type": "NODE", "destinationId": "20:1", "navigation": "NAVIGATE",
                       "transition": {"type": "SMART_ANIMATE", "duration": 0.4, "easing": {"type": "EASE_OUT"}}}]}]},
    _text("10:10", "{{nom}}", "Marie"),
    {"id": "10:11", "name": "Aide", "type": "FRAME", "children": [_text("10:12", "Label", "?")],
     "interactions": [
         {"trigger": {"type": "AFTER_TIMEOUT", "timeout": 2}, "actions": [{"type": "NODE", "destinationId": "30:1", "navigation": "OVERLAY"}]},
         {"trigger": {"type": "ON_KEY_DOWN", "keyCodes": [27]}, "actions": [{"type": "BACK"}]},
         {"trigger": {"type": "ON_HOVER"}, "actions": [{"type": "NODE", "destinationId": "30:1", "navigation": "OVERLAY"},
                                                       {"type": "NODE", "destinationId": "99:9", "navigation": "NAVIGATE"}]},
         {"trigger": {"type": "ON_CLICK"}, "actions": [{"type": "NODE", "destinationId": "10:10", "navigation": "SCROLL_TO"},
                                                       {"type": "URL", "url": "javascript:alert(1)"}, {"type": "CLOSE"}]},
     ]},
])
LIST = _frame("20:1", "Mes demandes", [
    _text("20:9", "{{client.nom}}", "Dupont"),
    {"id": "20:2", "name": "{{demandes[]}}", "type": "FRAME", "layoutMode": "VERTICAL",
     "children": [_row("20:3", "Ordinateur", "1200"), _row("20:6", "Écran", "300")]},
])
HELP = _frame("30:1", "Aide (popup)", [_text("30:2", "Texte", "Besoin d’aide ?")], overlayPositionType="CENTER")


def _payload(direct_name: str = "Fichier direct") -> dict[str, Any]:
    def entry(frame: dict[str, Any]) -> dict[str, Any]:
        return {"document": frame, "components": {}, "componentSets": {}, "styles": {}}

    return {"format": "figma-rest-export", "version": 1, "name": direct_name,
            "source": {"fileKey": direct_name, "fileName": direct_name},
            "nodes": {"10:1": entry(FORM), "20:1": entry(LIST), "30:1": entry(HELP)}}


@pytest.fixture
def model(client) -> dict[str, Any]:
    pid = import_export(client, _payload())
    assert client.get(f"/api/projects/{pid}").json()["direct"] is True  # an export of the plugin: direct mode
    return client.get(f"/api/projects/{pid}/prototype").json()


def _screen(model: dict[str, Any], name: str) -> dict[str, Any]:
    return next(screen for screen in model["screens"] if screen["name"] == name)


def _node(root: dict[str, Any], node_id: str) -> dict[str, Any]:
    stack = [root]
    while stack:
        node = stack.pop()
        if node["id"] == node_id:
            return node
        stack.extend(node.get("children") or [])
    raise KeyError(node_id)


def test_every_figma_interaction_is_kept(model):
    form = _screen(model, "Nouvelle demande")
    target = _screen(model, "Mes demandes")["id"]
    popup = _screen(model, "Aide (popup)")["id"]
    button = _node(form["root"], "10:8")
    assert button["reactions"][0]["trigger"] == "click"
    action = button["reactions"][0]["actions"][0]
    assert action["kind"] == "navigate" and action["screen"] == target
    assert action["transition"] == {"type": "SMART_ANIMATE", "direction": "", "duration": 400, "easing": "cubic-bezier(0, 0, 0.58, 1)"}

    help_node = _node(form["root"], "10:11")
    by_trigger = {reaction["trigger"]: reaction for reaction in help_node["reactions"]}
    assert by_trigger["timeout"]["delay"] == 2000 and by_trigger["timeout"]["actions"] == [{"kind": "overlay", "screen": popup}]
    assert by_trigger["key"]["keys"] == [27] and by_trigger["key"]["actions"] == [{"kind": "back"}]
    # A frame that is not a screen of the prototype is left out, the rest of the interaction stays.
    assert by_trigger["hover"]["actions"] == [{"kind": "overlay", "screen": popup}]
    # Several actions in order; a « javascript: » link is never kept.
    assert by_trigger["click"]["actions"] == [{"kind": "scroll", "node": "10:10"}, {"kind": "close"}]


def test_fields_get_their_rules_from_the_labels(model):
    fields = _screen(model, "Nouvelle demande")["behaviors"]["fields"]
    assert fields["10:2"]["field"] == "objet" and fields["10:2"]["required"] is True and fields["10:2"]["format"] == "text"
    assert fields["10:6"]["format"] == "email" and fields["10:6"]["required"] is False


def test_the_send_button_checks_the_fields_then_adds_to_the_list(model):
    form = _screen(model, "Nouvelle demande")
    action = form["behaviors"]["actions"]["10:8"]
    assert action["type"] == "submit" and action["target"] == _screen(model, "Mes demandes")["id"]
    # The form has the fields of the list shown after it: sending it adds a « demande ».
    assert action["entity"] == "demandes" and form["behaviors"]["fields"]["10:2"]["entity"] == "demandes"


def test_typed_values_and_data_are_shown(model):
    form = _screen(model, "Nouvelle demande")
    assert form["behaviors"]["bindings"]["10:10"] == {"entity": "saisie", "field": "nom"}
    listing = _screen(model, "Mes demandes")
    lists = listing["behaviors"]["lists"]["20:2"]
    assert lists["entity"] == "demandes" and lists["template"] == "20:3" and set(lists["fields"].values()) == {"objet", "montant"}
    assert listing["behaviors"]["bindings"]["20:9"] == {"entity": "client", "field": "nom"}


def test_the_mockup_values_are_the_starting_data(model):
    entities = {entity["name"]: entity for entity in model["entities"]}
    assert {field["name"]: field["type"] for field in entities["demandes"]["fields"]} == {"objet": "text", "montant": "number"}
    assert [(record["objet"], record["montant"]) for record in model["seed"]["demandes"]] == [("Ordinateur", 1200), ("Écran", 300)]
    assert model["seed"]["client"][0]["nom"] == "Dupont"
    assert "saisie" not in entities


def test_settings_in_protolab_win_over_figma(client):
    pid = import_export(client, _payload("Fichier réglé"))
    model = client.get(f"/api/projects/{pid}/prototype").json()
    screen = _screen(model, "Nouvelle demande")
    response = client.post(f"/api/projects/{pid}/screens/{screen['id']}/behaviors",
                           json={"kind": "fields", "key": "10:6", "value": {"entity": None, "field": "courriel", "required": True, "format": "email", "message": "Indiquez votre e-mail."}})
    assert response.status_code == 200, response.text
    fields = _screen(client.get(f"/api/projects/{pid}/prototype").json(), "Nouvelle demande")["behaviors"]["fields"]
    assert fields["10:6"]["required"] is True and fields["10:6"]["message"] == "Indiquez votre e-mail."
    assert fields["10:6"]["field"] == "e_mail"  # the name read in Figma stays, for the typed value
    assert fields["10:2"]["field"] == "objet"  # the others still come from Figma


def test_without_direct_mode_only_named_layers_count(client):
    from conftest import load_fixture

    pid = client.post("/api/projects", json={"name": "Classique"}).json()["id"]
    import io
    import json

    files = {"files": ("maquette.json", io.BytesIO(json.dumps({"name": "x", "nodes": _payload()["nodes"]}).encode()), "application/json")}
    assert client.post(f"/api/projects/{pid}/figma", files=files).status_code == 200
    model = client.get(f"/api/projects/{pid}/prototype").json()
    form = _screen(model, "Nouvelle demande")
    assert "fields" not in form["behaviors"] and "actions" not in form["behaviors"]
    assert form["behaviors"]["bindings"]["10:10"]["field"] == "nom"  # {{…}} counts everywhere
    assert load_fixture  # imported helper kept for symmetry with the other tests


def test_model_writes_data_for_the_mockup_objects(client, fake_llm):
    pid = import_export(client, _payload("Fichier données"))
    fake_llm.queue({"seed": {"demandes": [{"objet": "Clavier", "montant": "45"}, {"objet": "Casque", "montant": 89, "inconnu": "x"}],
                             "client": [{"nom": "Martin"}], "inventé": [{"a": 1}]}})
    response = client.post(f"/api/projects/{pid}/data/generate", json={"count": 2})
    assert response.status_code == 200, response.text
    assert response.json()["generated"] == {"demandes": 2, "client": 1}
    prompt = fake_llm.user_prompt()
    assert "demandes" in prompt and "Ordinateur" in prompt and "montant (number)" in prompt
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert [record["objet"] for record in model["seed"]["demandes"]] == ["Clavier", "Casque"]
    assert model["seed"]["demandes"][0]["montant"] == 45
    assert "inconnu" not in model["seed"]["demandes"][1]
    # Removing the generated data brings back the values of the mockup.
    assert client.delete(f"/api/projects/{pid}/data/demandes").status_code == 200
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert [record["objet"] for record in model["seed"]["demandes"]] == ["Ordinateur", "Écran"]


def test_generating_data_needs_objects(client, fake_llm):
    pid = client.post("/api/projects", json={"name": "Vide"}).json()["id"]
    assert client.post(f"/api/projects/{pid}/data/generate", json={}).status_code == 400


# --- Nothing to name in Figma: lists found by themselves, the rest set in ProtoLab ---------------

def _plain_row(node_id: str, objet: str, montant: str) -> dict[str, Any]:
    return {"id": node_id, "name": "Ligne", "type": "FRAME", "layoutMode": "HORIZONTAL",
            "children": [_text(f"{node_id}a", "Text", objet), _text(f"{node_id}b", "Text", montant)]}


PLAIN_FORM = _frame("40:1", "Inscription", [
    _field("40:2", "Prénom *", "Ex. : Marie"),
    {"id": "40:8", "name": "Bouton", "type": "FRAME", "children": [_text("40:9", "Label", "Continuer")],
     "interactions": [{"trigger": {"type": "ON_CLICK"}, "actions": [{"type": "NODE", "destinationId": "50:1", "navigation": "NAVIGATE"}]}]},
])
PLAIN_LIST = _frame("50:1", "Mes commandes", [
    _text("50:9", "Titre", "Bonjour Marie"),
    {"id": "50:2", "name": "Frame 12", "type": "FRAME", "layoutMode": "VERTICAL",
     "children": [_plain_row("50:3", "Chaise", "45 €"), _plain_row("50:6", "Table", "120 €"), _plain_row("50:7", "Lampe", "30 €")]},
    {"id": "50:20", "name": "Menu", "type": "FRAME", "layoutMode": "HORIZONTAL", "children": [
        {"id": "50:21", "name": "Onglet", "type": "FRAME", "children": [_text("50:22", "Text", "Accueil")],
         "interactions": [{"trigger": {"type": "ON_CLICK"}, "actions": [{"type": "NODE", "destinationId": "40:1", "navigation": "NAVIGATE"}]}]},
        {"id": "50:23", "name": "Onglet", "type": "FRAME", "children": [_text("50:24", "Text", "Commandes")],
         "interactions": [{"trigger": {"type": "ON_CLICK"}, "actions": [{"type": "NODE", "destinationId": "50:1", "navigation": "NAVIGATE"}]}]},
    ]},
])


@pytest.fixture
def plain(client) -> tuple[str, dict[str, Any]]:
    def entry(frame: dict[str, Any]) -> dict[str, Any]:
        return {"document": frame, "components": {}, "componentSets": {}, "styles": {}}
    payload = {"format": "figma-rest-export", "version": 1, "name": "Sans nommage", "source": {"fileKey": "PLAIN", "fileName": "Sans nommage"},
               "nodes": {"40:1": entry(PLAIN_FORM), "50:1": entry(PLAIN_LIST)}}
    pid = import_export(client, payload)
    return pid, client.get(f"/api/projects/{pid}/prototype").json()


def test_lists_are_found_without_naming(plain):
    _, model = plain
    lists = _screen(model, "Mes commandes")["behaviors"]["lists"]
    assert set(lists) == {"50:2"}  # the menu (each tab leads elsewhere) stays as drawn
    listing = lists["50:2"]
    assert listing["entity"] == "mes_commandes" and sorted(listing["fields"].values()) == ["montant", "texte_1"]
    assert [(r["texte_1"], r["montant"]) for r in model["seed"]["mes_commandes"]] == [("Chaise", 45), ("Table", 120), ("Lampe", 30)]
    assert _screen(model, "Inscription")["behaviors"]["fields"]["40:2"]["required"] is True
    assert model["typed_fields"][0]["name"] == "prenom"


def test_a_text_shows_what_was_typed_set_in_protolab(client, plain):
    pid, model = plain
    screen = _screen(model, "Mes commandes")
    response = client.post(f"/api/projects/{pid}/screens/{screen['id']}/behaviors",
                           json={"kind": "bindings", "key": "50:9", "value": {"entity": "saisie", "field": "prenom", "part": "Marie"}})
    assert response.status_code == 200, response.text
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert _screen(model, "Mes commandes")["behaviors"]["bindings"]["50:9"] == {"entity": "saisie", "field": "prenom", "part": "Marie"}


def test_data_names_are_set_in_protolab(client, plain):
    pid, _ = plain
    response = client.put(f"/api/projects/{pid}/data/mes_commandes/labels", json={"label": "Commandes", "fields": {"texte_1": "Article"}})
    assert response.status_code == 200
    entity = next(e for e in client.get(f"/api/projects/{pid}/prototype").json()["entities"] if e["name"] == "mes_commandes")
    assert entity["label"] == "Commandes" and {f["name"]: f["label"] for f in entity["fields"]} == {"texte_1": "Article", "montant": "Montant"}
    assert client.put(f"/api/projects/{pid}/data/../labels", json={}).status_code in (404, 405)


def test_earlier_plugin_exports_still_open_in_direct_mode(client):
    payload = {**_payload("Ancien format"), "format": "protolab-figma-plugin"}
    pid = import_export(client, payload)
    assert client.get(f"/api/projects/{pid}").json()["direct"] is True


def test_the_plugin_has_no_link_to_protolab_any_more(client):
    # The plugin only writes files: no route accepts requests without origin, no pairing key.
    assert client.post("/api/import/figma", json={}, headers={"origin": "null"}).status_code in (403, 404, 405)
    assert client.get("/api/settings/figma-link").status_code in (404, 405)
