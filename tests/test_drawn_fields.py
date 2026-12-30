"""Fields recognised by how they are drawn, whatever the name of their layers."""
import pytest
from test_direct import _frame, _text
from test_folder_and_links import _at, _export, _project

import drawn_fields

WHITE, GREY, BLACK = ({"r": v, "g": v, "b": v, "a": 1} for v in (1, 0.6, 0))


def _put(node, x, y, width, height):
    return {**node, "absoluteBoundingBox": {"x": x, "y": y, "width": width, "height": height}}


def _words(node_id, text, x, y, color=BLACK, width=120, **extra):
    return _put({**_text(node_id, f"Texte {node_id}", text), "fills": [{"type": "SOLID", "color": color}], **extra}, x, y, width, 18)


def _box(node_id, y, text=None, height=44, fill=WHITE, border=True, color=BLACK, **extra):
    """A box of 300 px: « Frame 12 », as Figma names it."""
    children = [_words(f"{node_id}t", text, 36, y + 13, color)] if text else []
    return _put({"id": node_id, "name": "Frame 12", "type": "FRAME", "layoutMode": "HORIZONTAL", "fills": [{"type": "SOLID", "color": fill}],
                 "strokes": [{"type": "SOLID", "color": GREY}] if border else [], "strokeWeight": 1, "children": children, **extra}, 20, y, 300, height)


CLICK = {"interactions": [{"trigger": {"type": "ON_CLICK"}, "actions": [{"type": "NODE", "destinationId": "2:1", "navigation": "NAVIGATE"}]}]}


def _found(*children):
    return drawn_fields.find(_at(_frame("1:1", "Écran", list(children)), 0))


@pytest.mark.parametrize("label, text", [("Adresse e-mail", "paul@example.net"), ("Mot de passe", "••••••••"), ("Prénom *", "Camille"), ("Nom", None)])
def test_a_box_under_its_label(label, text):
    assert _found(_words("a", label, 20, 100), _box("b", 124, text)) == ["b"]


@pytest.mark.parametrize("text", ["Rechercher un praticien…", "nom@exemple.fr", "JJ/MM/AAAA", "Saisissez votre code", "Votre adresse e-mail"])
def test_what_is_written_in_it(text):
    assert _found(_box("b", 124, text)) == ["b"]


def test_paler_than_its_label_or_tall():
    assert _found(_words("a", "Motif", 20, 100), _box("b", 124, "Mal de dos", color=GREY)) == ["b"]
    assert _found(_words("a", "Votre message", 20, 100), _box("b", 124, "Bonjour", height=140)) == ["b"]


def test_what_is_not_a_field():
    label = _words("a", "Adresse e-mail", 20, 100)
    assert _found(label, _box("b", 124, "Modifier", **CLICK)) == []
    assert _found(label, _box("b", 124, "Envoyer", primaryAxisAlignItems="CENTER")) == []
    assert _found(label, _box("b", 124, "paul@example.net", fill=WHITE, border=False, visible=False)) == []
    # A step, a message, a value without any box, an empty rectangle, a box far below a text.
    assert _found(_box("b", 124, "Praticien")) == []
    assert _found(_box("b", 124, "Votre rendez-vous est pris")) == []
    assert _found(label, _words("c", "paul@example.net", 20, 124)) == []
    assert _found(_box("b", 124)) == []
    assert _found(label, _box("b", 200, "Praticien")) == []
    assert _found(_box("b", 124, "Rechercher un vol", fill=BLACK, border=False)) == []


def test_one_types_in_it_once_imported(client):
    placed = _put({"id": "r", "name": "Rectangle 1", "type": "RECTANGLE", "fills": [{"type": "SOLID", "color": WHITE}], "strokes": [{"type": "SOLID", "color": GREY}], "strokeWeight": 1}, 20, 224, 300, 44)
    free = _put({"id": "z", "name": "Groupe", "type": "FRAME", "children": [_words("l", "Mot de passe", 20, 200), placed, _words("v", "••••••", 36, 237)]}, 0, 190, 390, 90)
    pid = _project(client, _export("Clinique", [_at(_frame("1:1", "Connexion", [_words("a", "Adresse e-mail *", 20, 100), _box("b", 124, "paul@example.net"), free]), 0)]))
    screen = client.get(f"/api/projects/{pid}/prototype").json()["screens"][0]
    fields = {node["id"]: node["input"] for node in _walk(screen["root"]) if node.get("role") == "input"}
    assert {key: (item["label"], item["placeholder"]) for key, item in fields.items()} == {"b": ("Adresse e-mail *", "paul@example.net"), "r": ("Mot de passe", "••••••")}
    rules = screen["behaviors"]["fields"]
    assert (rules["b"]["format"], rules["b"]["required"]) == ("email", True)
    # Not a field after all: the choice made in ProtoLab wins.
    assert client.put(f"/api/projects/{pid}/editable/{screen['id']}", json={"node": "b", "on": False}).status_code == 200
    root = client.get(f"/api/projects/{pid}/prototype").json()["screens"][0]["root"]
    assert [node["id"] for node in _walk(root) if node.get("role") == "input"] == ["r"]


def _walk(node):
    yield node
    for child in node.get("children") or []:
        yield from _walk(child)
