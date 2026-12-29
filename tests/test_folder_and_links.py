"""A folder dropped as it is, and the links offered after the import."""
import io
import json
import zipfile

from test_direct import _field, _frame, _payload, _text


def _button(node_id, label, **extra):
    return {"id": node_id, "name": "Button", "type": "FRAME", "layoutMode": "HORIZONTAL", "children": [_text(f"{node_id}t", "Label", label)], **extra}


def _card(node_id, title, price):
    return {"id": node_id, "name": "Card", "type": "FRAME", "layoutMode": "VERTICAL", "children": [_text(f"{node_id}a", "Ville", title), _text(f"{node_id}b", "Prix", price)]}


def _at(frame, x):
    return {**frame, "absoluteBoundingBox": {"x": x, "y": 0, "width": 390, "height": 844}}


SCREENS = [
    # Given out of order: the place on the Figma page counts.
    _at(_frame("3:1", "Détail du trajet", [
        {"id": "3:5", "name": "arrow-left", "type": "FRAME", "children": []}, _text("3:2", "Titre", "Lyon"), _button("3:9", "Réserver")]), 1000),
    _at(_frame("1:1", "Connexion", [_text("1:2", "Titre", "Bienvenue"), _field("1:3", "E-mail *", "nom@exemple.fr"), _button("1:9", "Se connecter")]), 0),
    _at(_frame("2:1", "Accueil", [
        _text("2:2", "Titre", "Mes trajets"),
        {"id": "2:5", "name": "Liste", "type": "FRAME", "layoutMode": "VERTICAL", "children": [_card("2:10", "Lyon", "45 €"), _card("2:20", "Paris", "72 €"), _card("2:30", "Nantes", "38 €")]}]), 500),
    _at(_frame("4:1", "Réservation confirmée", [_button("4:9", "Retour"), _button("4:8", "Accueil"), _button("4:7", "Partager")]), 1500),
]


def _export(name="Voyage", screens=SCREENS):
    return {"format": "figma-rest-export", "version": 1, "name": name, "source": {"fileKey": name, "fileName": name},
            "nodes": {frame["id"]: {"document": frame, "components": {}, "componentSets": {}, "styles": {}} for frame in screens}}


def _project(client, payload):
    pid = client.post("/api/projects", json={"name": "P"}).json()["id"]
    response = client.post(f"/api/projects/{pid}/figma", files=[("files", ("m.json", json.dumps(payload).encode()))])
    assert response.status_code == 200, response.text
    return pid


def _ideas(client, pid):
    return client.get(f"/api/projects/{pid}/link-ideas").json()["ideas"]


def _zip(entries):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, content in entries.items():
            archive.writestr(name, content)
    return buffer.getvalue()


def _sort(client, files):
    response = client.post("/api/folder/sort", files=[("files", item) for item in files])
    assert response.status_code == 200, response.text
    return [item["kinds"] for item in response.json()["files"]], [item["message"] for item in response.json()["files"]]


def test_links_offered_from_names_order_and_lists(client):
    pid = _project(client, _export())
    found = {(idea["node"], idea["target"]) for idea in _ideas(client, pid)}
    assert ("1:9", "figma_2_1") in found  # next screen, by its place in Figma
    assert ("2:10", "figma_3_1") in found  # the cards open the detail
    assert ("3:5", "back") in found and ("4:9", "back") in found
    assert ("3:9", "figma_4_1") in found  # « Réserver » → « Réservation confirmée »
    assert ("4:8", "figma_2_1") in found
    assert not any(node.startswith("4:7") for node, _ in found)  # « Partager » leads nowhere known


def test_links_accepted_check_the_fields_first_and_are_undone_together(client):
    pid = _project(client, _export())
    ideas = _ideas(client, pid)
    links = [{key: idea[key] for key in ("screen", "node", "target")} for idea in ideas]
    assert client.post(f"/api/projects/{pid}/link-ideas", json={"links": [*links, {"screen": "figma_1_1", "node": "9:9", "target": "back"}]}).json()["linked"] == len(links)
    model = client.get(f"/api/projects/{pid}/prototype").json()
    login = next(screen for screen in model["screens"] if screen["id"] == "figma_1_1")
    assert login["behaviors"]["actions"]["1:9"]["type"] == "submit"
    assert login["behaviors"]["actions"]["1:9"]["target"] == "figma_2_1"
    assert _ideas(client, pid) == []
    client.post(f"/api/projects/{pid}/undo", json={})
    assert len(_ideas(client, pid)) == len(ideas)


def test_figma_links_are_left_alone(client):
    pid = _project(client, _payload())
    assert not any(idea["node"] == "10:8" for idea in _ideas(client, pid))


def test_a_folder_is_sorted(client, mockup):
    library = {"format": "figma-library-export", "nodes": {}}
    kinds, messages = _sort(client, [
        ("Projet/ecrans.json", json.dumps(_export()).encode()), ("Projet/api.json", json.dumps(mockup).encode()),
        ("Projet/lib.json", json.dumps(library).encode()), ("Projet/demandes.json", b'[{"objet": "Clavier"}]'),
        ("Projet/plan.json", b'{"docs": []}'), ("Projet/casse.json", b"{"), ("Projet/x.json", b'"rien"'),
        ("Projet/tout.zip", _zip({"ecrans.json": json.dumps(_export()), "1-1.png": b"\x89PNG", "__MACOSX/._a.json": "x"})),
    ])
    assert kinds == [["figma"], ["figma"], ["library"], ["data"], ["mapline"], [], [], ["figma", "images"]]
    assert "invalide" in messages[5] and messages[6]


def test_the_library_script_and_real_libraries_are_recognised(client):
    from conftest import load_fixture

    names = ("global_components.json", "global_variables.json", "project_library.json")
    kinds, _ = _sort(client, [(name, json.dumps(load_fixture(name)).encode()) for name in names])
    assert kinds == [["library"]] * 3


def test_screens_and_images_of_a_zip(client):
    pid = client.post("/api/projects", json={"name": "Z"}).json()["id"]
    raw = _zip({"Voyage/ecrans.json": json.dumps(_export()), "Voyage/1-1.png": b"\x89PNG"})
    result = client.post(f"/api/projects/{pid}/figma", files=[("files", ("v.zip", raw))]).json()
    assert result["figma"]["frames"] == 4
    result = client.post(f"/api/projects/{pid}/images", files=[("files", ("v.zip", raw))]).json()
    assert result["import_errors"] == [] and result["images"]["renders"] == 1


def test_cards_laid_right_on_the_screen(client):
    home = _at(_frame("2:1", "Accueil", [_text("2:2", "Titre", "Mes trajets"), _card("2:10", "Lyon", "45 €"), _card("2:20", "Paris", "72 €")]), 500)
    pid = _project(client, _export(screens=[SCREENS[0], home]))
    assert ("2:10", "figma_3_1") in {(idea["node"], idea["target"]) for idea in _ideas(client, pid)}
    client.post(f"/api/projects/{pid}/link-ideas", json={"links": [{"screen": "figma_2_1", "node": "2:10", "target": "figma_3_1"}]})
    assert not any(idea["screen"] == "figma_2_1" for idea in _ideas(client, pid))


def test_the_label_above_a_field_gives_its_rule(client):
    pid = _project(client, _export(screens=[_frame("1:1", "Connexion", [{"id": "1:3", "name": "Bloc", "type": "FRAME", "layoutMode": "VERTICAL", "children": [
        _text("1:4", "Label", "E-mail *"),
        {"id": "1:5", "name": "Input", "type": "FRAME", "children": [_text("1:6", "Placeholder", "nom@exemple.fr")]}]}])]))
    screen = client.get(f"/api/projects/{pid}/prototype").json()["screens"][0]
    assert screen["behaviors"]["fields"]["1:5"]["required"] is True


def test_a_link_drawn_by_hand_keeps_what_the_button_does(client):
    pid = _project(client, _export())
    action = lambda: client.get(f"/api/projects/{pid}/prototype").json()
    link = lambda target: client.post(f"/api/projects/{pid}/link-ideas", json={"links": [{"screen": "figma_1_1", "node": "1:9", "target": target}]})
    read = lambda: next(screen for screen in action()["screens"] if screen["id"] == "figma_1_1")["behaviors"]["actions"]["1:9"]
    link("figma_2_1")
    link("figma_4_1")
    assert (read()["type"], read()["target"]) == ("submit", "figma_4_1")
    link("back")
    assert (read()["type"], read()["target"]) == ("back", None)


def test_the_menu_entry_of_the_screen_itself_leads_nowhere(client):
    pid = _project(client, _export(screens=[_at(_frame("1:1", "Demandes", [_button("1:9", "Demandes")]), 0), _at(_frame("2:1", "Nouvelle demande", [_text("2:2", "Titre", "Demande")]), 500)]))
    assert _ideas(client, pid) == []
