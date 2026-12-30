"""On a phone, the prototype behaves like an app: which layers stay in place at the bottom of the screen."""
from figma_reader import Converter, convert_screen, iter_nodes, list_pages, load_figma


def _box(node_id, name, x, y, width, height, children=(), **more):
    return {"id": node_id, "name": name, "type": "FRAME", "absoluteBoundingBox": {"x": x, "y": y, "width": width, "height": height}, "children": list(children), **more}


def _entry(index, text, x, y, width=90):
    label = {"id": f"9:{index}", "name": "Label", "type": "TEXT", "characters": text, "absoluteBoundingBox": {"x": x, "y": y + 30, "width": 60, "height": 16}}
    return _box(f"8:{index}", "Item", x, y, width, 60, [label])


def _docks(*layers, width=390, height=844):
    screen = _box("1:1", "Accueil", 0, 0, width, height, layers)
    figma = load_figma({"name": "T", "document": {"id": "0:0", "type": "DOCUMENT", "children": [{"id": "0:1", "name": "P", "type": "CANVAS", "children": [screen]}]}, "components": {}, "componentSets": {}})
    root = convert_screen(Converter(figma), list_pages(figma)[0]["_frames"][0])
    return {node["id"]: node["dock"] for node in iter_nodes(root) if node.get("dock")}


def test_menu_at_the_bottom_stays_in_place():
    place = {"left": "0px", "top": "764px", "width": "390px", "height": "80px"}
    assert _docks(_box("2:1", "Tab bar", 0, 764, 390, 80)) == {"2:1": place}
    # Without a telling name, a row of short entries; the layers inside it are not bars of their own.
    entries = [_entry(index, text, index * 95, 770) for index, text in enumerate(["Accueil", "Billets", "Compte", "Aide"])]
    assert _docks(_box("2:1", "Frame 12", 0, 764, 390, 80, entries)) == {"2:1": place}
    # Above the home indicator of the phone, which stays with it.
    assert set(_docks(_box("2:1", "Navigation", 0, 730, 390, 80), _box("2:2", "Home Indicator", 0, 810, 390, 34))) == {"2:1", "2:2"}


def test_other_layers_scroll_with_the_screen():
    cards = [_entry(index, "Un trajet de Paris à Lyon", index * 125, 770, 120) for index in range(3)]
    assert _docks(_box("2:1", "Frame 3", 0, 764, 390, 80, cards)) == {}
    assert _docks(_box("2:1", "Menu", 0, 0, 390, 80)) == {}  # at the top
    assert _docks(_box("2:1", "Menu", 0, 300, 390, 80)) == {}  # in the middle
    assert _docks(_box("2:1", "Contenu", 0, 80, 390, 764)) == {}
    assert _docks(_box("2:1", "Navigation", 0, 820, 1440, 80), width=1440, height=900) == {}  # a computer
    assert _docks(_box("2:1", "Tab bar", 0, 764, 390, 80, scrollBehavior="FIXED")) == {}  # already fixed in Figma
