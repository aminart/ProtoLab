"""A mockup touched up in Figma: what was drawn again there keeps what was set in ProtoLab."""
import copy
import json

import pytest

from test_direct import _frame, _text
from test_folder_and_links import _at, _button, _export


def _boxed(node, x, y, width=300, height=50):
    return {**node, "absoluteBoundingBox": {"x": x, "y": y, "width": width, "height": height}}


def _screens():
    return [
        _at(_frame("1:1", "Accueil", [_text("1:2", "Titre", "Bienvenue"), _boxed(_button("1:3", "Commencer"), 20, 400), _boxed(_button("1:4", "Aide"), 20, 500)]), 0),
        _at(_frame("2:1", "Suite", [_text("2:2", "Titre", "Suite"), _boxed(_button("2:3", "Finir"), 520, 400)]), 500),
        _at(_frame("3:1", "Fin", [_text("3:2", "Titre", "Terminé")]), 1000),
    ]


def _files(screens):
    return [("files", ("maquette.json", json.dumps(_export("M", screens)).encode()))]


def _reid(node, base):
    """As Figma does when a layer is drawn again or pasted: another id, inside too."""
    count = iter(range(1, 999))

    def visit(item):
        item["id"] = f"{base}:{next(count)}"
        for child in item.get("children") or []:
            visit(child)

    visit(node)
    return node


@pytest.fixture
def project(client):
    pid = client.post("/api/projects", json={"name": "M"}).json()["id"]
    assert client.post(f"/api/projects/{pid}/figma", files=_files(_screens())).status_code == 200
    for screen, node, target in (("figma_1_1", "1:3", "figma_2_1"), ("figma_1_1", "1:4", "figma_3_1"), ("figma_2_1", "2:3", "figma_3_1")):
        assert client.post(f"/api/projects/{pid}/screens/{screen}/links", json={"node": node, "target": target}).status_code == 200
    return pid


def _again(client, pid, screens):
    diff = client.post(f"/api/projects/{pid}/figma/preview", files=_files(screens)).json()
    assert client.post(f"/api/projects/{pid}/figma", files=_files(screens)).status_code == 200
    model = client.get(f"/api/projects/{pid}/prototype").json()
    links = {}
    for screen in model["screens"]:
        for node, action in (screen["behaviors"].get("actions") or {}).items():
            if action.get("target"):
                links[(screen["name"], node)] = action["target"]
    return diff, model, links


def test_a_button_drawn_again_keeps_its_link(client, project):
    screens = _screens()
    _reid(screens[0]["children"][1], "77")
    diff, _, links = _again(client, project, screens)
    assert links[("Accueil", "1:3")] == "figma_2_1" and links[("Accueil", "1:4")] == "figma_3_1"
    assert diff["to_check"] == 0


def test_a_button_drawn_again_with_other_words_at_the_same_place(client, project):
    screens = _screens()
    screens[0]["children"][1] = _reid(_boxed(_button("x", "Démarrer"), 22, 404), "77")
    diff, _, links = _again(client, project, screens)
    assert links[("Accueil", "1:3")] == "figma_2_1"
    assert diff["modified"][0]["recreated"] == 1


def test_another_button_elsewhere_does_not_take_the_link(client, project):
    screens = _screens()
    screens[0]["children"][1] = _reid(_boxed(_button("x", "Partager"), 20, 700), "77")
    diff, _, links = _again(client, project, screens)
    assert not any(node.startswith("77") for _, node in links)
    assert diff["to_check"] == 1 and diff["lost"] == [{"screen": "Accueil", "label": "Commencer"}]
    assert links[("Accueil", "1:4")] == "figma_3_1"


def test_a_button_moved_into_a_group(client, project):
    screens = _screens()
    button = _reid(screens[0]["children"].pop(1), "77")
    screens[0]["children"].append({"id": "78:1", "name": "Bas", "type": "FRAME", "children": [button]})
    assert _again(client, project, screens)[2][("Accueil", "1:3")] == "figma_2_1"


def test_screens_drawn_again_stay_the_same_screens(client, project):
    screens = [_reid(screen, f"{90 + index}") for index, screen in enumerate(_screens())]
    screens[1]["children"][0]["characters"] = "Étape 2"
    diff, model, links = _again(client, project, screens)
    assert diff["added"] == diff["removed"] == [] and [item["name"] for item in diff["modified"]] == ["Suite"]
    assert [screen["id"] for screen in model["screens"]] == ["figma_1_1", "figma_2_1", "figma_3_1"]
    assert links == {("Accueil", "1:3"): "figma_2_1", ("Accueil", "1:4"): "figma_3_1", ("Suite", "2:3"): "figma_3_1"}
    # The next export, renamed this time: still recognised, by what was learned.
    screens[0]["name"] = "Départ"
    _, model, links = _again(client, project, screens)
    assert [screen["name"] for screen in model["screens"]] == ["Départ", "Suite", "Fin"] and links[("Départ", "1:3")] == "figma_2_1"


def test_links_drawn_in_figma_follow_the_recognised_screens(client, project):
    screens = [_reid(screen, f"{90 + index}") for index, screen in enumerate(_screens())]
    screens[2]["children"].append({**_button("99:1", "Recommencer"), "transitionNodeID": screens[0]["id"]})
    _, model, _ = _again(client, project, screens)
    button = next(node for node in model["screens"][2]["root"]["children"] if node["id"] == "99:1")
    assert button["nav"]["screen"] == "figma_1_1"


def test_same_name_but_another_screen(client, project):
    other = _at(_frame("50:1", "Accueil", [_text("50:2", "Total", "12 €"), _text("50:3", "Note", "Rien"), _text("50:4", "Autre", "Texte")]), 0)
    wide = _at(copy.deepcopy(_reid(_screens()[1], "60")), 500)
    wide["absoluteBoundingBox"]["width"] = 1440
    diff, _, _ = _again(client, project, [other, wide, _screens()[2]])
    assert {item["name"] for item in diff["added"]} == {"Accueil", "Suite"}
