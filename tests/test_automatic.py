"""What ProtoLab does by itself is told with its reason, and can be turned off for good (invented screens)."""
import copy
import io
import json
import zipfile

import pytest

import automatic
from test_direct import _frame, _text
from test_folder_and_links import _at, _export, _project
from test_living_data import _of, screens as cabinet
from test_memory import _shop


def _model(client, pid):
    return client.get(f"/api/projects/{pid}/prototype").json()


def _items(model):
    return {(screen["id"], item["id"]): item for screen in model["screens"] for item in screen["automatic"]}


def _turn(client, pid, on, **what):
    answer = client.put(f"/api/projects/{pid}/automatic", json={"on": on, **what})
    assert answer.status_code == 200, answer.text


def _reacts(model):
    """The model as the player gets it, whatever the time it was made."""
    return {key: value for key, value in automatic.without(model).items() if key != "generated_at"}


MOCKUPS = {"boutique": _shop, "cabinet": lambda: _export("Cabinet", cabinet())}


@pytest.mark.parametrize("name", MOCKUPS)
def test_each_one_says_why_and_can_be_turned_off_then_on(client, name):
    pid = _project(client, MOCKUPS[name]())
    before = _model(client, pid)
    items = _items(before)
    assert items and all(item["on"] and item["why"].endswith((".", "…")) and "None" not in item["label"] + item["why"] for item in items.values())
    for (screen, item_id), item in items.items():
        _turn(client, pid, False, screen=screen, ids=[item_id])
        model = _model(client, pid)
        assert _items(model)[screen, item_id]["on"] is False, item  # still told, to be turned on again
        assert _reacts(model) != _reacts(before), item
        _turn(client, pid, True, screen=screen, ids=[item_id])
        assert _reacts(_model(client, pid)) == _reacts(before), item


@pytest.mark.parametrize("name", MOCKUPS)
def test_a_family_for_the_whole_prototype(client, name):
    pid = _project(client, MOCKUPS[name]())
    before = _model(client, pid)
    for family in before["automatic"]:
        _turn(client, pid, False, family=family["id"])
        model = _model(client, pid)
        assert next(item for item in model["automatic"] if item["id"] == family["id"]) == {**family, "on": False}
        held = [item for item in _items(model).values() if item["family"] == family["id"]]
        assert len(held) == family["count"] and all(not item["on"] and item["held"] == automatic.EVERYWHERE for item in held)
        assert _reacts(model) != _reacts(before), family
        _turn(client, pid, True, family=family["id"])
        assert _reacts(_model(client, pid)) == _reacts(before), family


def test_what_the_panels_take_away_no_longer_comes_back(client):
    pid = _project(client, _shop())
    set_ = lambda screen, kind, key, value: client.post(f"/api/projects/{pid}/screens/{screen}/behaviors", json={"kind": kind, "key": key, "value": value})
    # « Le texte de la maquette », « Aucune action », « Les éléments de la maquette », « Retirer les règles ».
    for screen, kind, key in (("figma_2_1", "bindings", "2:2"), ("figma_1_1", "actions", "1:9"), ("figma_4_1", "lists", "4:5"), ("figma_1_1", "fields", "1:3")):
        assert set_(screen, kind, key, None).status_code == 200
    # The cross of « Interactions de l’écran ».
    assert client.delete(f"/api/projects/{pid}/screens/figma_3_1/behaviors/bindings/3:3").status_code == 200
    assert client.delete(f"/api/projects/{pid}/screens/figma_3_1/behaviors/bindings/3:3").status_code == 404
    screens = {screen["id"]: screen["behaviors"] for screen in _model(client, pid)["screens"]}
    assert "2:2" not in screens["figma_2_1"].get("bindings", {}) and "1:9" not in screens["figma_1_1"].get("actions", {})
    assert not screens["figma_4_1"].get("lists") and "3:3" not in screens["figma_3_1"]["bindings"]
    assert (screens["figma_1_1"]["fields"]["1:3"]["required"], screens["figma_1_1"]["fields"]["1:3"]["format"]) == (False, "text")
    # Undone one after the other, everything is back.
    for _ in range(5):
        assert client.post(f"/api/projects/{pid}/undo").status_code == 200
    assert all(item["on"] for item in _items(_model(client, pid)).values())


def test_undone_from_the_history_of_the_screen(client):
    pid = _project(client, _shop())
    entry = client.post(f"/api/projects/{pid}/screens/figma_2_1/behaviors", json={"kind": "bindings", "key": "2:2", "value": None}).json()
    assert client.post(f"/api/projects/{pid}/screens/figma_2_1/chat/{entry['id']}/undo").status_code == 200
    assert "2:2" in _of(_model(client, pid), "Accueil")["behaviors"]["bindings"]


def test_the_choice_outlives_a_new_import_and_the_cleaning_of_the_screen(client):
    mockup = _shop()
    pid = _project(client, mockup)
    _turn(client, pid, False, screen="figma_2_1", ids=["list:2:5"])
    _turn(client, pid, False, screen="figma_1_1", ids=["field:1:2"])
    changed = copy.deepcopy(mockup)
    home = next(item["document"] for item in changed["nodes"].values() if item["document"]["id"] == "2:1")
    home["children"].append(_text("2:99", "Note", "Livraison offerte"))
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("boutique.json", json.dumps(changed).encode()))])
    client.delete(f"/api/projects/{pid}/screens/figma_2_1/behaviors")
    model = _model(client, pid)
    assert any(node["id"] == "2:99" for node in _of(model, "Accueil")["root"]["children"])
    items = _items(model)
    assert not items["figma_2_1", "list:2:5"]["on"] and not items["figma_1_1", "field:1:2"]["on"]


def test_what_depends_on_a_list_follows_it(client):
    pid = _project(client, _export("Cabinet", cabinet()))
    _turn(client, pid, False, screen="figma_1_1", ids=["list:1:40"])
    model = _model(client, pid)
    items = _items(model)
    for item_id in ("search:1:10", "chips:1:20", "sorter:1:30", "count:1:35"):
        item = items["figma_1_1", item_id]
        assert not item["on"] and item["held"] == "Suit « Annuaire », désactivé."
        answer = client.put(f"/api/projects/{pid}/automatic", json={"on": True, "screen": "figma_1_1", "ids": [item_id]})
        assert answer.status_code == 422 and "Annuaire" in answer.json()["detail"]
    behaviors = _of(model, "Annuaire")["behaviors"]
    assert not any(behaviors.get(kind) for kind in ("lists", "tables", "queries", "bindings"))


def test_a_basket_nothing_adds_to_stays_as_drawn(client):
    pid = _project(client, _shop())
    _turn(client, pid, False, screen="figma_3_1", ids=["collect:3:9"])
    model = _model(client, pid)
    assert "starts_empty" not in model and "clears" not in _of(model, "Commande confirmée")
    # The button keeps the link of the mockup.
    assert "3:9" not in _of(model, "Produit")["behaviors"].get("actions", {})


def test_a_sheet_that_no_longer_follows_adds_the_item_drawn(client):
    pid = _project(client, _shop())
    _turn(client, pid, False, family="details")
    action = _of(_model(client, pid), "Produit")["behaviors"]["actions"]["3:9"]
    assert action["entity"] is None and action["from"]["nom"] == {"node": "3:3"} and action["photos"]["refs"] == ["aaa"]


def test_what_is_set_by_hand_is_not_automatic(client):
    pid = _project(client, _shop())
    url = f"/api/projects/{pid}/screens/figma_2_1/behaviors"
    assert client.post(url, json={"kind": "bindings", "key": "2:2", "value": {"entity": "saisie", "field": "e_mail", "part": "Camille"}}).status_code == 200
    assert ("figma_2_1", "typed:2:2") not in _items(_model(client, pid))
    _turn(client, pid, False, family="typed")
    assert _of(_model(client, pid), "Accueil")["behaviors"]["bindings"]["2:2"]["field"] == "e_mail"


def test_the_menu_at_the_bottom_scrolls_with_the_screen(client):
    bar = {**_frame("1:5", "Tab bar", [_text("1:6", "Entrée", "Accueil")]), "absoluteBoundingBox": {"x": 0, "y": 764, "width": 390, "height": 80}}
    pid = _project(client, _export("Menu", [_at(_frame("1:1", "Accueil", [_text("1:2", "Titre", "Accueil"), bar]), 0)]))
    docked = lambda: [node["id"] for node in _of(_model(client, pid), "Accueil")["root"]["children"] if node.get("dock")]
    assert docked() == ["1:5"]
    _turn(client, pid, False, screen="figma_1_1", ids=["dock:1:5"])
    assert docked() == []


def test_kept_in_tests_and_exports_without_the_explanations(client):
    pid = _project(client, _shop())
    _turn(client, pid, False, screen="figma_2_1", ids=["typed:2:2"])
    version = client.post(f"/api/projects/{pid}/versions", json={"label": "Essai"}).json()
    frozen = client.get(f"/api/projects/{pid}/versions/{version['id']}").json()
    assert "automatic" not in frozen and not any("automatic" in screen for screen in frozen["screens"])
    assert "2:2" not in _of(frozen, "Accueil")["behaviors"].get("bindings", {})
    for path in ("export", "export-review"):
        page = client.get(f"/api/projects/{pid}/{path}")
        if page.status_code == 200:  # the player is built apart
            assert "Reprend ce qui est saisi" not in page.text


def test_the_react_project_follows_the_choice(client):
    pid = _project(client, _shop())

    def screens():
        archive = zipfile.ZipFile(io.BytesIO(client.get(f"/api/projects/{pid}/export-react").content))
        return {name: archive.read(name) for name in archive.namelist() if "Accueil" in name}

    before = screens()
    _turn(client, pid, False, screen="figma_2_1", ids=["list:2:5"])
    assert before and screens() != before


def test_unknown_ones_are_refused(client):
    pid = _project(client, _shop())
    assert client.put(f"/api/projects/{pid}/automatic", json={"on": False, "family": "rien"}).status_code == 422
    assert client.put(f"/api/projects/{pid}/automatic", json={"on": False, "screen": "figma_2_1", "ids": ["list:9:9"]}).status_code == 404
    assert client.put(f"/api/projects/{pid}/automatic", json={"on": False}).status_code == 404
