"""Layers made fields in ProtoLab, whatever their name in Figma."""
import copy

import make_fixtures as fig
from test_added import make, screens, send, walk

BORDER = {"cornerRadius": 6, "fills": [{"type": "SOLID", "color": fig.WHITE}], "strokes": [{"type": "SOLID", "color": fig.LINE}], "strokeWeight": 1}


def anonymous(label, placeholder, y):
    children = [{**fig.text("Text", placeholder, 36, y + 36, 80, 20, resize="WIDTH_AND_HEIGHT"), "id": f"{label}:text"}] if placeholder else []
    field = fig.frame("Frame 12", 24, y + 24, 342, 44, children, mode="HORIZONTAL", id=f"{label}:box", **BORDER)
    return fig.frame("Frame 9", 24, y, 342, 72, [fig.text("Text", label, 24, y, 342, 20), field], id=f"{label}:group")


def project(client, mockup, children, mode="VERTICAL", name="Écran"):
    mockup = copy.deepcopy(mockup)
    page = next(page for page in mockup["document"]["children"] if len(page["children"]) > 1)
    page["children"] = [fig.frame(name, 0, 0, 390, 844, children, mode=mode, id="9:1")]
    return make(client, mockup), mockup


def only(client, pid):
    screen = next(iter(screens(client, pid).values()))
    return screen, {node["id"]: node for node in walk(screen["root"])}


def mark(client, pid, screen, node, on=True):
    return client.put(f"/api/projects/{pid}/editable/{screen['id']}", json={"node": node, "on": on})


def test_unnamed_box_becomes_a_field_and_stays_after_an_import(client, mockup):
    pid, sent = project(client, mockup, [anonymous("Repas", "Couscous", 80), anonymous("Boisson", "Limonade", 170), anonymous("Menu", "", 260)])
    screen, nodes = only(client, pid)
    assert not any(node.get("role") for node in nodes.values())
    # The text was selected: the box around it is the field.
    assert mark(client, pid, screen, "Repas:text").json() == {"node": "Repas:box"}
    assert mark(client, pid, screen, "Menu:box").status_code == 200
    send(client, pid, sent)
    screen, nodes = only(client, pid)
    assert nodes["Repas:box"]["role"] == "input"
    assert nodes["Repas:box"]["input"] == {"box": "Repas:box", "valueText": "Repas:text", "placeholder": "Couscous", "label": "Repas", "multiline": False}
    assert nodes[nodes["Menu:box"]["input"]["valueText"]]["type"] == "text"
    assert "« Repas » devient un champ" in screen["layout_changes"]
    # A group of fields is a form, not a list of data.
    assert not screen["groups"]
    client.put(f"/api/projects/{pid}/texts/{screen['id']}", json={"node": "Repas:text", "text": "Marie"})
    assert only(client, pid)[1]["Repas:box"]["input"]["placeholder"] == "Marie"
    exported = client.get(f"/api/projects/{pid}/export-react")
    assert exported.status_code == 200
    mark(client, pid, screen, "Repas:box", False)
    assert not only(client, pid)[1]["Repas:box"].get("role")


def test_text_alone_and_its_example(client, mockup):
    alone = {**fig.text("Libre", "Tapez ici", 24, 80, 60, 20, resize="WIDTH_AND_HEIGHT"), "id": "5:1"}
    pid, _ = project(client, mockup, [alone, fig.text("Titre", "Bonjour", 24, 120, 200, 20)])
    screen, _ = only(client, pid)
    assert mark(client, pid, screen, "5:1").json() == {"node": "5:1"}
    value = only(client, pid)[1]["5:1"]["input"]["valueText"]
    assert client.put(f"/api/projects/{pid}/texts/{screen['id']}", json={"node": value, "text": "Votre avis"}).status_code == 200
    assert only(client, pid)[1]["5:1"]["input"]["placeholder"] == "Votre avis"
    client.put(f"/api/projects/{pid}/layout/{screen['id']}", json={"node": "5:1", "op": "duplicate"})
    nodes = only(client, pid)[1]
    assert nodes["5:1~c1"]["input"]["valueText"] in nodes
    assert mark(client, pid, screen, value, False).status_code == 200
    assert only(client, pid)[1]["5:1"]["type"] == "text"


def test_text_over_a_rectangle(client, mockup):
    rectangle = {"id": "5:2", "name": "Rectangle 3", "type": "RECTANGLE", "absoluteBoundingBox": fig.box(24, 100, 342, 44), **BORDER}
    words = {**fig.text("Text", "06…", 36, 112, 80, 20, resize="WIDTH_AND_HEIGHT"), "id": "5:3"}
    pid, _ = project(client, mockup, [rectangle, words, fig.text("Text", "Téléphone", 24, 72, 100, 20)], mode=None)
    screen, _ = only(client, pid)
    assert mark(client, pid, screen, "5:3").json() == {"node": "5:2"}
    field = only(client, pid)[1]["5:2"]
    assert field["input"]["label"] == "Téléphone" and [child["id"] for child in field["children"]] == ["5:3"]
    assert field["children"][0]["style"]["left"] == "12px"


def test_a_screen_named_like_a_field_keeps_its_fields(client, mockup):
    pid, _ = project(client, mockup, [fig.input_field("Nom", "Votre nom", 24, 80), fig.button("Valider", 24, 200, 120)], name="Saisie de la demande")
    screen, nodes = only(client, pid)
    assert not screen["root"].get("role")
    assert {"input", "button"} <= {node.get("role") for node in nodes.values()}


def test_refused_and_recognised_by_mistake(client, mockup):
    pid, _ = project(client, mockup, [{**fig.input_field("Nom", "Votre nom", 24, 80), "id": "5:4"}, anonymous("Ville", "Votre ville", 170)])
    screen, nodes = only(client, pid)
    assert mark(client, pid, screen, screen["root"]["id"]).status_code == 422
    assert mark(client, pid, screen, "5:4", False).status_code == 200
    assert not only(client, pid)[1]["5:4"].get("role")
    mark(client, pid, screen, "5:4")
    screen, nodes = only(client, pid)
    assert nodes["5:4"]["role"] == "input" and not screen["layout_changes"]
