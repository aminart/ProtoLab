"""The prototype remembers: what is typed, the basket that fills, the states of a screen, the special cases."""
from test_direct import _field, _frame, _text
from test_folder_and_links import _at, _button, _export, _project
from test_realism import _photo, _to


def _product(node_id, name, price, ref):
    return _to({"id": node_id, "name": "Card", "type": "FRAME", "layoutMode": "VERTICAL",
                "children": [_photo(f"{node_id}p", ref), _text(f"{node_id}a", "Nom", name), _text(f"{node_id}b", "Prix", price)]}, "3:1")


def _line(node_id, name, price, ref):
    return {"id": node_id, "name": "Ligne", "type": "FRAME", "layoutMode": "HORIZONTAL", "children": [
        _photo(f"{node_id}p", ref), _text(f"{node_id}a", "Nom", name), _text(f"{node_id}b", "Prix", price), _text(f"{node_id}m", "Signe", "–"),
        _text(f"{node_id}q", "Quantité", "1"), _text(f"{node_id}x", "Signe", "+"), _text(f"{node_id}r", "Lien", "Retirer")]}


def _pair(node_id, label, value):
    return {"id": node_id, "name": "Ligne", "type": "FRAME", "children": [_text(f"{node_id}l", "Clé", label), _text(f"{node_id}v", "Valeur", value)]}


def _list(node_id, name, children):
    return {"id": node_id, "name": name, "type": "FRAME", "layoutMode": "VERTICAL", "children": children}


BADGE = {"id": "2:90", "name": "Panier", "type": "FRAME", "children": [{"id": "2:91", "name": "Badge", "type": "FRAME", "children": [_text("2:92", "Nombre", "2")]}]}


def _shop(add="Ajouter au panier", total="126,50 €", basket="Panier"):
    screens = [
        _frame("1:1", "Connexion", [_field("1:2", "Prénom", "Camille"), _field("1:3", "E-mail *", "camille@exemple.fr"), _field("1:4", "Mot de passe *", "••••"), _to(_button("1:9", "Se connecter"), "2:1")]),
        _frame("1:50", "Connexion erreur", [_text("1:51", "Alerte", "Identifiants incorrects")]),
        _frame("2:1", "Accueil", [_text("2:2", "Titre", "Bonjour Camille"), _list("2:5", "Articles", [_product("2:10", "Lampe", "89,00 €", "aaa"), _product("2:20", "Fauteuil", "249,00 €", "bbb"), _product("2:30", "Vase", "32,50 €", "ccc")]), BADGE]),
        _frame("3:1", "Produit", [_photo("3:2", "aaa"), _text("3:3", "Nom", "Lampe"), _text("3:4", "Prix", "89,00 €"), _to(_button("3:9", add), "4:1")]),
        _frame("4:1", basket, [_text("4:2", "Nombre", "2 articles"), _list("4:5", "Articles", [_line("4:10", "Lampe", "89,00 €", "aaa"), _line("4:20", "Vase", "32,50 €", "ccc")]),
                               _pair("4:30", "Livraison", "5,00 €"), _pair("4:31", "Total", total), _to(_button("4:9", f"Payer {total}"), "5:1")]),
        _frame("4:50", f"{basket} vide", [_text("4:51", "Texte", "Rien ici")]),
        _frame("5:1", "Commande confirmée", [_text("5:2", "Texte", f"Merci Camille, {total} payés"), _pair("5:3", "E-mail", "camille@exemple.fr")]),
    ]
    return _export("Boutique", [_at(screen, index * 500) for index, screen in enumerate(screens)])


def _screens(client, pid):
    model = client.get(f"/api/projects/{pid}/prototype").json()
    return model, {screen["id"]: screen for screen in model["screens"]}


def test_texts_follow_what_was_typed(client):
    _, screens = _screens(client, _project(client, _shop()))
    assert screens["figma_2_1"]["behaviors"]["bindings"]["2:2"] == {"entity": "saisie", "field": "prenom", "part": "Camille"}
    assert screens["figma_5_1"]["behaviors"]["bindings"]["5:3v"] == {"entity": "saisie", "field": "e_mail"}
    # The password never shows, and the texts of the form itself stay.
    assert all(item.get("field") != "mot_de_passe" for screen in screens.values() for item in (screen["behaviors"].get("bindings") or {}).values())
    assert not screens["figma_1_1"]["behaviors"].get("bindings")


def test_basket_fills_up_and_everything_follows(client):
    model, screens = _screens(client, _project(client, _shop()))
    add = screens["figma_3_1"]["behaviors"]["actions"]["3:9"]
    assert (add["type"], add["entity"], add["into"], add["target"], add["quantity"]) == ("collect", "articles", "panier", "figma_4_1", "quantite")
    assert add["from"]["nom"] == {"field": "nom", "node": "3:3"} and add["from"]["prix"] == {"field": "prix", "node": "3:4"}
    assert add["photos"]["refs"] == ["aaa", "bbb", "ccc"]
    assert model["starts_empty"] == ["panier"] and len(model["seed"]["panier"]) == 2  # drawn, until a test starts elsewhere
    basket = screens["figma_4_1"]["behaviors"]
    assert [basket["actions"][f"4:10{part}"]["type"] for part in "mxr"] == ["step", "step", "delete"]
    total = basket["bindings"]["4:31v"]
    assert (total["aggregate"], total["times"], total["extra"]) == ("sum", "quantite", 5)
    assert basket["bindings"]["4:9t"]["part"] == "126,50 €" and "4:30v" not in basket["bindings"]
    assert basket["bindings"]["4:2"]["part"] == "2"
    assert screens["figma_2_1"]["behaviors"]["visibility"]["2:91"] == {"count": "panier", "op": "!=", "value": 0}
    assert screens["figma_5_1"]["behaviors"]["bindings"]["5:2"]["field"] == "prenom"
    assert screens["figma_5_1"]["clears"] == "panier"
    prices = next(field for entity in model["entities"] if entity["name"] == "panier" for field in entity["fields"] if field["name"] == "prix")
    assert (prices["unit"], prices["decimals"]) == ("€", 2)


def test_a_link_drawn_by_hand_keeps_adding(client):
    pid = _project(client, _shop())
    url = f"/api/projects/{pid}/screens/figma_3_1/behaviors"
    assert client.post(url, json={"kind": "actions", "key": "3:9", "value": {"type": "navigate", "target": "figma_2_1"}}).status_code == 200
    action = _screens(client, pid)[1]["figma_3_1"]["behaviors"]["actions"]["3:9"]
    assert (action["type"], action["target"]) == ("collect", "figma_2_1")
    assert client.post(url, json={"kind": "actions", "key": "3:9", "value": {"type": "back", "target": None}}).status_code == 200
    assert _screens(client, pid)[1]["figma_3_1"]["behaviors"]["actions"]["3:9"]["type"] == "back"


def test_without_a_basket_nothing_is_invented(client):
    model, screens = _screens(client, _project(client, _shop(add="Partager")))
    assert "starts_empty" not in model
    assert not any(action["type"] == "collect" for screen in screens.values() for action in (screen["behaviors"].get("actions") or {}).values())
    assert "4:31v" not in (screens["figma_4_1"]["behaviors"].get("bindings") or {})


def test_favourites_are_a_list_of_their_own(client):
    model, screens = _screens(client, _project(client, _shop(add="Ajouter aux favoris", basket="Favoris")))
    assert screens["figma_3_1"]["behaviors"]["actions"]["3:9"]["into"] == "favoris" and model["starts_empty"] == ["favoris"]


def test_states_are_paired_by_name(client):
    _, screens = _screens(client, _project(client, _shop()))
    assert screens["figma_4_50"]["state_of"] == "figma_4_1" and screens["figma_1_50"]["state_of"] == "figma_1_1"
    assert [state["scenario"] for state in screens["figma_4_1"]["states"] + screens["figma_1_1"]["states"]] == ["empty", "error"]
    others = [_at(_frame("1:1", "Demandes", []), 0), _at(_frame("2:1", "Demandes en attente", []), 500), _at(_frame("3:1", "Aucune demande", []), 1000)]
    _, screens = _screens(client, _project(client, _export("X", others)))
    assert not any(screen.get("state_of") for screen in screens.values())


def test_special_cases_of_a_button(client):
    pid = _project(client, _shop())
    url = f"/api/projects/{pid}/screens/figma_1_1/behaviors"
    case = {"from": "typed", "field": "mot_de_passe", "op": "!=", "value": "soleil", "target": None, "message": "Mot de passe incorrect."}
    elsewhere = {"from": "count", "field": "panier", "op": "empty", "target": "figma_4_50"}
    value = {"type": "submit", "target": "figma_2_1", "branches": [case, elsewhere]}
    assert client.post(url, json={"kind": "actions", "key": "1:9", "value": value}).status_code == 200
    kept = _screens(client, pid)[1]["figma_1_1"]["behaviors"]["actions"]["1:9"]["branches"]
    assert kept == [case, {**elsewhere, "value": None}]
    # A new link keeps them; a case without outcome, or on something unknown, is left out.
    assert client.post(f"/api/projects/{pid}/screens/figma_1_1/links", json={"node": "1:9", "target": "figma_3_1"}).status_code == 200
    assert _screens(client, pid)[1]["figma_1_1"]["behaviors"]["actions"]["1:9"]["branches"] == kept
    value["branches"] = [{**case, "message": " "}, {**elsewhere, "field": "inconnu"}, {**elsewhere, "from": "variable"}]
    assert client.post(url, json={"kind": "actions", "key": "1:9", "value": value}).status_code == 200
    assert "branches" not in _screens(client, pid)[1]["figma_1_1"]["behaviors"]["actions"]["1:9"]


def test_react_project_still_builds_from_a_basket(client):
    pid = _project(client, _shop())
    assert client.get(f"/api/projects/{pid}/export-react").status_code == 200
