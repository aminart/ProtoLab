"""The tree: cards from Mapline or made by hand, mockups dropped on them as their screen or as one
of their states; the prototype is then built from it."""
import json

from conftest import FIXTURES
from figma_reader import iter_nodes
from tree import from_frames, scenario_of, split_state


def project(client, mockup, mapline=True):
    pid = client.post("/api/projects", json={"name": "Portail"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])
    if mapline:
        client.post(f"/api/projects/{pid}/mapline", files={"file": ("portail.mapline", (FIXTURES / "projet.mapline").read_bytes())})
    return pid


def cards(view):
    return {card["id"]: card for card in view["cards"]}


def model(client, pid):
    return client.get(f"/api/projects/{pid}/prototype").json()


def test_names_and_scenarios():
    assert split_state("01 - Connexion") == ("Connexion", "")
    assert split_state("Panier – vide") == ("Panier", "vide")
    assert split_state("Panier (erreur réseau)") == ("Panier", "erreur réseau")
    assert split_state("Mot-de-passe oublié") == ("Mot-de-passe oublié", "")
    assert scenario_of("vide") == "empty" and scenario_of("Erreur réseau") == "error" and scenario_of("filtre ouvert") is None
    tree = from_frames({"a": {"name": "Panier"}, "b": {"name": "Panier – vide"}, "c": {"name": "02 - Paiement"}})
    assert [(card["name"], card["screen"], [s["name"] for s in card["states"]]) for card in tree["cards"]] == [
        ("Panier", "a", ["vide"]), ("Paiement", "c", [])]


def test_tree_from_mapline_places_exact_names_and_suggests_the_rest(client, mockup):
    pid = project(client, mockup)
    assert client.get(f"/api/projects/{pid}/tree").json()["exists"] is False
    view = client.post(f"/api/projects/{pid}/tree", json={"origin": "mapline"}).json()
    assert view["auto_placed"] == 2
    by_id = cards(view)
    assert by_id["ml_cnx"]["screen"] == "1:1" and by_id["ml_new"]["screen"] == "1:3"
    assert by_id["ml_liste"]["parent"] == "ml_cnx" and by_id["ml_compte"]["global"]
    assert by_id["mlx_x2"]["kind"] == "modal" and by_id["mlx_x2"]["parent"] == "ml_detail"
    assert {item["name"] for item in view["tray"]} == {"Liste des demandes", "Bandeau d'aide"}
    assert client.post(f"/api/projects/{pid}/tree", json={"origin": "mapline"}).status_code == 409

    structure = client.get(f"/api/projects/{pid}/structure").json()
    assert structure["source"] == "tree"
    screens = {s["id"]: s for s in structure["screens"]}
    assert screens["ml_cnx"]["frame"] == "1:1" and screens["ml_liste"]["kind"] == "deduced"
    assert {s["name"] for s in screens.values() if s["kind"] == "figma_only"} == {"Liste des demandes", "Bandeau d'aide"}


def test_dropping_mockups_on_cards(client, mockup):
    pid = project(client, mockup)
    client.post(f"/api/projects/{pid}/tree", json={"origin": "mapline"})
    # A mockup dropped on an empty card is its screen; on a card with a screen, one of its states.
    view = client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:2", "card": "ml_liste"}).json()
    assert cards(view)["ml_liste"]["screen"] == "1:2"
    view = client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:4", "card": "ml_liste", "state": "vide"}).json()
    assert cards(view)["ml_liste"]["states"] == [{"frame": "1:4", "name": "vide", "frame_name": "Bandeau d'aide", "scenario": "empty"}]
    assert view["tray"] == []

    built = model(client, pid)
    screens = {s["id"]: s for s in built["screens"]}
    state_id = "ml_liste__1_4"
    assert screens["ml_liste"]["states"] == [{"id": state_id, "name": "vide", "scenario": "empty"}]
    assert screens[state_id]["state_of"] == "ml_liste" and screens[state_id]["name"] == "Mes demandes · vide"
    assert {link["target"] for link in screens[state_id]["links"]} == {link["target"] for link in screens["ml_liste"]["links"]}
    navs = [node["nav"] for node in iter_nodes(screens["ml_liste"]["root"]) if node.get("nav")]
    assert any(nav.get("screen") == "ml_new" for nav in navs)

    # Moved to another card, it leaves the first; back to the tray, it is a state no more.
    view = client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:4", "card": "ml_detail"}).json()
    assert cards(view)["ml_liste"]["states"] == [] and cards(view)["ml_detail"]["screen"] == "1:4"
    view = client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:4", "card": None}).json()
    assert cards(view)["ml_detail"]["screen"] is None and "1:4" in {item["frame"] for item in view["tray"]}
    # Removing the screen of a card promotes its first state.
    client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:4", "card": "ml_liste", "role": "state", "state": "erreur"})
    view = client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:2", "card": None}).json()
    assert cards(view)["ml_liste"]["screen"] == "1:4" and cards(view)["ml_liste"]["states"] == []
    assert client.put(f"/api/projects/{pid}/tree/place", json={"frame": "nope", "card": "ml_liste"}).status_code == 404


def test_cards_made_by_hand_without_mapline(client, mockup):
    pid = project(client, mockup, mapline=False)
    assert client.post(f"/api/projects/{pid}/tree", json={"origin": "mapline"}).status_code == 400
    view = client.post(f"/api/projects/{pid}/tree", json={"origin": "empty"}).json()
    assert view["cards"] == [] and len(view["tray"]) == 4
    home = client.post(f"/api/projects/{pid}/tree/cards", json={"name": "Connexion"}).json()["cards"][0]["id"]
    view = client.post(f"/api/projects/{pid}/tree/cards", json={"name": "Liste", "parent": home}).json()
    child = next(card["id"] for card in view["cards"] if card["name"] == "Liste")
    view = client.post(f"/api/projects/{pid}/tree/cards", json={"name": "Aide", "is_global": True}).json()
    # The tray proposes Connexion for « 01 - Connexion », Liste for « Liste des demandes ».
    suggestions = {item["frame"]: item["suggestion"] for item in view["tray"]}
    assert suggestions["1:1"]["card"] == home and suggestions["1:1"]["role"] == "screen"
    assert suggestions["1:2"]["card"] == child
    view = client.post(f"/api/projects/{pid}/tree/suggestions").json()
    assert cards(view)[home]["screen"] == "1:1" and cards(view)[child]["screen"] == "1:2"

    # Rename, move, refuse a loop, delete (children go up).
    assert client.patch(f"/api/projects/{pid}/tree/cards/{home}", json={"parent": child}).status_code == 422
    view = client.patch(f"/api/projects/{pid}/tree/cards/{child}", json={"name": "Mes demandes"}).json()
    assert cards(view)[child]["name"] == "Mes demandes"
    screens = {s["id"]: s for s in model(client, pid)["screens"]}
    assert model(client, pid)["start"] == home
    assert {link["target"] for link in screens[home]["links"]} >= {child}
    aide = next(card["id"] for card in view["cards"] if card["name"] == "Aide")
    assert any(link["target"] == aide and link["source"] == "global" for link in screens[child]["links"])
    view = client.delete(f"/api/projects/{pid}/tree/cards/{home}").json()
    assert cards(view)[child]["parent"] is None and "1:1" in {item["frame"] for item in view["tray"]}


def test_reimporting_mapline_keeps_placed_mockups(client, mockup):
    pid = project(client, mockup)
    client.post(f"/api/projects/{pid}/tree", json={"origin": "mapline"})
    client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:2", "card": "ml_liste"})
    client.post(f"/api/projects/{pid}/tree/cards", json={"name": "Faite à la main", "parent": "ml_liste"})
    client.post(f"/api/projects/{pid}/mapline", files={"file": ("portail.mapline", (FIXTURES / "projet.mapline").read_bytes())})
    view = client.get(f"/api/projects/{pid}/tree").json()
    assert cards(view)["ml_liste"]["screen"] == "1:2"
    assert any(card["name"] == "Faite à la main" and card["parent"] == "ml_liste" for card in view["cards"])
    # Without the tree, the prototype is built as before.
    client.delete(f"/api/projects/{pid}/tree")
    assert client.get(f"/api/projects/{pid}/structure").json()["source"] == "mapline"


def test_choosing_a_mockup_from_the_screens_places_it_in_the_tree(client, mockup):
    pid = project(client, mockup)
    client.post(f"/api/projects/{pid}/tree", json={"origin": "mapline"})
    client.put(f"/api/projects/{pid}/screens/ml_liste", json={"frame": "1:2"})
    assert cards(client.get(f"/api/projects/{pid}/tree").json())["ml_liste"]["screen"] == "1:2"
    client.put(f"/api/projects/{pid}/screens/ml_liste", json={"frame": "none"})
    assert cards(client.get(f"/api/projects/{pid}/tree").json())["ml_liste"]["screen"] is None
    assert client.put(f"/api/projects/{pid}/screens/figma_1_2", json={"frame": "1:2"}).status_code == 422
    # Other settings of a screen (its name, excluded) still work.
    assert client.put(f"/api/projects/{pid}/screens/ml_cnx", json={"excluded": True}).status_code == 200
