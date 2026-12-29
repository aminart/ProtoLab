"""What makes the prototype feel like an app: the detail of the item clicked, the fonts of the mockup."""
import struct

import fonts
from test_direct import _frame, _text
from test_folder_and_links import _at, _button, _card, _export, _project


def _photo(node_id, ref):
    return {"id": node_id, "name": "Photo", "type": "RECTANGLE", "fills": [{"type": "IMAGE", "imageRef": ref, "scaleMode": "FILL"}],
            "absoluteBoundingBox": {"x": 0, "y": 0, "width": 80, "height": 80}}


def _with_photo(card, node_id, ref):
    return {**card, "children": [_photo(node_id, ref), *card["children"]]}


def _to(node, target):
    return {**node, "transitionNodeID": target}


def _screens(title="Paris", price="72 €", **links):
    cards = [_with_photo(_card("2:10", "Lyon", "45 €"), "2:13", "aaa"), _with_photo(_card("2:20", "Paris", "72 €"), "2:23", "bbb"), _with_photo(_card("2:30", "Nantes", "38 €"), "2:33", "ccc")]
    if links.get("only"):
        cards[links["only"]] = _to(cards[links["only"]], "3:1")
    else:
        cards = [_to(card, "3:1") for card in cards]
    return [
        _at(_frame("2:1", "Accueil", [_text("2:2", "Titre", "Mes trajets"), {"id": "2:5", "name": "Trajets", "type": "FRAME", "layoutMode": "VERTICAL", "children": cards}]), 0),
        _at(_frame("3:1", "Détail", [_photo("3:3", "bbb"), _text("3:2", "Titre", title), _text("3:4", "Prix", price), _text("3:5", "Info", "Départ à 8 h 12"), _to(_button("3:9", "Réserver"), "4:1")]), 500),
        _at(_frame("4:1", "Confirmation", [_text("4:2", "Titre", "Votre trajet vers Paris est réservé"), _text("4:3", "Autre", "Parisien ?")]), 1000),
    ]


def _model(client, screens):
    pid = _project(client, _export(screens=screens))
    client.patch(f"/api/projects/{pid}", json={"direct": True})
    return pid, {screen["id"]: screen for screen in client.get(f"/api/projects/{pid}/prototype").json()["screens"]}


def test_the_detail_follows_the_item_clicked(client):
    _, screens = _model(client, _screens())
    detail = screens["figma_3_1"]["behaviors"]
    listing = screens["figma_2_1"]["behaviors"]["lists"]["2:5"]
    title = detail["bindings"]["3:2"]
    assert title["chosen"] and title["entity"] == listing["entity"] and title["field"] == listing["fields"]["2:10a"]
    assert detail["bindings"]["3:4"]["field"] == listing["fields"]["2:10b"]
    assert "3:5" not in detail["bindings"]
    assert detail["pictures"]["3:3"]["refs"] == ["aaa", "bbb", "ccc"]


def test_the_screens_after_the_detail_speak_of_the_same_item(client):
    _, screens = _model(client, _screens())
    bindings = screens["figma_4_1"]["behaviors"]["bindings"]
    assert bindings["4:2"]["part"] == "Paris" and "4:3" not in bindings


def test_one_linked_card_is_enough_for_the_whole_list(client):
    _, screens = _model(client, _screens(only=1))
    assert screens["figma_2_1"]["behaviors"]["lists"]["2:5"]["target"] == "figma_3_1"


def test_a_detail_that_says_nothing_of_the_list_stays_as_drawn(client):
    screens = _screens("Marseille", "99 €")
    screens[1]["children"] = [child for child in screens[1]["children"] if child["id"] != "3:3"]
    _, screens = _model(client, screens)
    assert not screens["figma_3_1"]["behaviors"].get("bindings")


def test_the_react_project_shows_the_item_clicked(client):
    import io
    import zipfile

    pid, _ = _model(client, _screens())
    answer = client.get(f"/api/projects/{pid}/export-react")
    assert answer.status_code == 200
    with zipfile.ZipFile(io.BytesIO(answer.content)) as archive:
        code = "".join(archive.read(name).decode() for name in archive.namelist() if "/screens/" in name and name.endswith(".tsx"))
    assert "app.chosen(" in code


def _font(family, weight):
    """A font file with its names only."""
    text = family.encode("utf-16-be")
    names = struct.pack(">HHH", 0, 1, 18) + struct.pack(">HHHHHH", 3, 1, 0x409, 1, len(text), 0) + text
    os2 = struct.pack(">HhH", 4, 500, weight) + b"\0" * 90
    start = 12 + 32
    return (b"\x00\x01\x00\x00" + struct.pack(">HHHH", 2, 0, 0, 0) + struct.pack(">4sLLL", b"OS/2", 0, start, len(os2))
            + struct.pack(">4sLLL", b"name", 0, start + len(os2), len(names)) + os2 + names)


def test_a_font_file_says_its_family_and_weight():
    assert fonts.describe("x.ttf", _font("Gotham", 700)) == {"family": "Gotham", "weight": "700", "style": "normal"}
    assert fonts.describe("GothamRounded-MediumItalic.woff2", b"wOF2") == {"family": "Gotham Rounded", "weight": "500", "style": "italic"}
    assert fonts.describe("x.ttf", b"hello") is None
    assert fonts.describe("x.ttf", b"\x00\x01\x00\x00\x00") is None


def test_the_fonts_of_the_app_and_of_the_project_reach_the_prototype_and_its_export(client):
    screen = _frame("1:1", "Accueil", [
        {**_text("1:2", "a", "Un"), "style": {"fontFamily": "Inter", "fontSize": 16}}, {**_text("1:3", "b", "Deux"), "style": {"fontFamily": "Gotham", "fontSize": 16}}])
    pid = _project(client, _export(screens=[screen]))
    model = lambda: client.get(f"/api/projects/{pid}/prototype").json()
    assert model()["font_families"] == ["Inter", "Gotham"]
    assert [font["family"] for font in model()["fonts"]] == ["Inter"]
    assert client.get(model()["fonts"][0]["url"]).content[:4] == b"wOF2"
    assert client.get("/api/fonts/..%2Fmain.py").status_code == 404

    added = client.post(f"/api/projects/{pid}/fonts", files=[("files", ("Gotham-Bold.ttf", _font("Gotham", 700)))]).json()
    assert added["fonts"][0]["family"] == "Gotham"
    own = next(font for font in model()["fonts"] if font["family"] == "Gotham")
    assert client.get(own["url"]).status_code == 200 and own["weight"] == "700"
    exported = client.get(f"/api/projects/{pid}/export")
    if exported.status_code == 200:  # the player is built
        assert "data:font/ttf;base64," in exported.text
    client.delete(f"/api/projects/{pid}/fonts/{added['fonts'][0]['id']}")
    assert [font["family"] for font in model()["fonts"]] == ["Inter"]
    assert client.post(f"/api/projects/{pid}/fonts", files=[("files", ("a.ttf", b"no"))]).status_code == 422
