"""What the mockup says of its data beside the lists: next item, search, chips, order, counts, and the
rules, gestures and calculations set by hand (fabricated screens)."""
from test_direct import _field, _frame, _text
from test_folder_and_links import _at, _button, _export, _project

import living_data


def _paint(r, g, b):
    return [{"type": "SOLID", "color": {"r": r, "g": g, "b": b, "a": 1}}]


def _click(node, target):
    return {**node, "interactions": [{"trigger": {"type": "ON_CLICK"}, "actions": [{"type": "NODE", "destinationId": target, "navigation": "NAVIGATE"}]}]}


def _box(node_id, name, *children, **extra):
    return {"id": node_id, "name": name, "type": "FRAME", "layoutMode": "VERTICAL", "itemSpacing": 8, "children": list(children), **extra}


def _chip(node_id, label, on=False):
    return _box(node_id, "Puce", _text(f"{node_id}t", "Libellé", label), cornerRadius=16, paddingLeft=12, paddingRight=12, paddingTop=6, paddingBottom=6,
                fills=_paint(0.1, 0.3, 0.8) if on else _paint(0.9, 0.9, 0.95))


def _doctor(node_id, name, job, city):
    row = _box(node_id, name, _text(f"{node_id}a", "Nom", name), _text(f"{node_id}b", "Infos", f"{job} · {city}"), paddingTop=12, paddingBottom=12, fills=_paint(1, 1, 1))
    row["children"][0]["style"] = {"fontSize": 18}
    return row


def _visit(node_id, what, when, who):
    row = _box(node_id, what, _text(f"{node_id}a", "Quoi", what), _text(f"{node_id}b", "Quand", f"{when} · {who}"), paddingTop=12, paddingBottom=12, fills=_paint(1, 1, 1))
    row["children"][0]["style"] = {"fontSize": 18}
    return row


def screens():
    chips = _box("1:20", "Filtres", _chip("1:21", "Tous", True), _chip("1:22", "Cardiologie"), _chip("1:23", "Dermatologie"), layoutMode="HORIZONTAL")
    doctors = _box("1:40", "Annuaire", _click(_doctor("1:41", "Dr Alice Morel", "Cardiologie", "Lyon"), "3:1"), _doctor("1:42", "Dr Karim Haddad", "Dermatologie", "Paris"),
                   _doctor("1:43", "Dr Paul Girard", "Cardiologie", "Nantes"))
    search = _box("1:10", "Zone", _text("1:11", "Texte", "Rechercher un praticien"), strokes=_paint(0.8, 0.8, 0.8), strokeWeight=1, paddingTop=12, paddingBottom=12, paddingLeft=12,
                  absoluteBoundingBox={"x": 0, "y": 60, "width": 350, "height": 44}, layoutSizingHorizontal="FILL")
    order = _box("1:30", "Tri", _text("1:31", "Texte", "Trier par : Nom"))
    visits = _box("2:10", "Mes visites", _visit("2:11", "Bilan annuel", "Mardi 12 janvier 2027", "Dr Paul Girard"), _visit("2:12", "Contrôle", "Lundi 4 janvier 2027", "Dr Karim Haddad"))
    head = _box("4:20", "Carte", _text("4:21", "Titre", "PROCHAINE VISITE"), _text("4:22", "Quoi", "Contrôle"), _text("4:23", "Quand", "Lundi 4 janvier 2027 avec Dr Karim Haddad"),
                _click(_button("4:24", "Voir"), "2:1"), fills=_paint(1, 1, 1), cornerRadius=12, paddingTop=16, paddingLeft=16, paddingBottom=16)
    return [
        _at(_frame("1:1", "Annuaire", [_text("1:2", "Titre", "Annuaire"), search, chips, order, _text("1:35", "Nombre", "3 praticiens trouvés"), doctors]), 0),
        _at(_frame("2:1", "Visites", [_text("2:2", "Titre", "Visites"), visits, _click(_button("2:30", "Accueil"), "4:1")]), 500),
        _at(_frame("3:1", "Commander", [_field("3:10", "Quantité", "Ex. : 2"), _field("3:20", "Motif", "Ex. : contrôle"), _text("3:30", "Total", "Total : 12 €"), _click(_button("3:40", "Valider"), "2:1")]), 1000),
        _at(_frame("4:1", "Accueil", [_text("4:2", "Titre", "Accueil"), head, _text("4:30", "Nombre", "2 visites prévues"), _click(_button("4:40", "Annuaire"), "1:1")]), 1500),
    ]


def _model(client, pid):
    return client.get(f"/api/projects/{pid}/prototype").json()


def _of(model, name):
    return next(screen for screen in model["screens"] if screen["name"] == name)


def test_the_list_is_searched_filtered_and_ordered(client):
    model = _model(client, _project(client, _export("Cabinet", screens())))
    behaviors = _of(model, "Annuaire")["behaviors"]
    query = behaviors["queries"]["1:40"]
    assert query["search"] == "1:10" and query["sorter"] == "1:30"
    assert query["chips"] == {"field": "specialite", "active": "1:21", "options": [
        {"node": "1:21", "value": None}, {"node": "1:22", "value": "Cardiologie"}, {"node": "1:23", "value": "Dermatologie"}]}
    assert behaviors["bindings"]["1:35"] | {"entity": ""} == {"entity": "", "field": "", "aggregate": "count", "part": "3", "live": True, "shown": "1:40"}


def test_the_card_shows_the_next_item(client):
    home = _of(_model(client, _project(client, _export("Cabinet", screens()))), "Accueil")["behaviors"]
    assert home["digests"] == {"4:20": {"entity": "mes_visites", "which": "next"}}
    assert home["bindings"]["4:22"] == {"entity": "mes_visites", "digest": "4:20", "field": "nom"}
    when = home["bindings"]["4:23"]
    assert when["part"] == "Lundi 4 janvier 2027" and [item["part"] for item in when["parts"]] == ["Dr Karim Haddad"]
    # « 2 visites prévues », on another screen than the list.
    assert home["bindings"]["4:30"]["aggregate"] == "count" and "shown" not in home["bindings"]["4:30"]


def test_what_is_set_by_hand_wins(client):
    pid = _project(client, _export("Cabinet", screens()))
    screen = _of(_model(client, pid), "Annuaire")["id"]
    path = f"/api/projects/{pid}/screens/{screen}/behaviors"
    assert client.post(path, json={"kind": "queries", "key": "1:40", "value": {"search": "", "sort": {"field": "praticien", "order": "desc"}}}).status_code == 200
    query = _of(_model(client, pid), "Annuaire")["behaviors"]["queries"]["1:40"]
    assert query["search"] == "" and query["sort"] == {"field": "praticien", "order": "desc"} and query["chips"]


def test_rules_gestures_and_calculations_are_kept(client):
    pid = _project(client, _export("Cabinet", screens()))
    model = _model(client, pid)
    form, list_ = _of(model, "Commander")["id"], _of(model, "Visites")["id"]
    path = f"/api/projects/{pid}/screens/{form}/behaviors"
    line = "Si Quantité > 5 et Motif est contrôle, alors aller à Annuaire"
    assert client.post(path, json={"kind": "rules", "key": "3:40", "value": {"lines": [line, "  "]}}).status_code == 200
    assert client.post(path, json={"kind": "bindings", "key": "3:30", "value": {"entity": "calcul", "formula": "Quantité × 12", "part": "12"}}).status_code == 200
    assert client.post(path, json={"kind": "rules", "key": "3:40", "value": {"lines": []}}).status_code == 422
    swipe = client.post(f"/api/projects/{pid}/screens/{list_}/behaviors", json={"kind": "gestures", "key": "2:11", "value": {"left": {"type": "delete"}, "hold": {"type": "navigate", "target": "ailleurs"}}})
    assert swipe.status_code == 200 and swipe.json()["changes"][0]["after"] == {"left": {"type": "delete", "target": None}}
    model = _model(client, pid)
    assert _of(model, "Commander")["behaviors"]["rules"] == {"3:40": {"lines": [line]}}
    assert _of(model, "Commander")["behaviors"]["bindings"]["3:30"]["formula"] == "Quantité × 12"
    # The React project keeps the text of the mockup.
    assert client.get(f"/api/projects/{pid}/export-react").status_code == 200
    assert client.put(f"/api/projects/{pid}/settings", json={"gestures": False}).json()["settings"]["gestures"] is False


def test_words_that_look_alike():
    assert living_data._same("Terminées", "terminé") and living_data._same("Cardiologies", "Cardiologie") and not living_data._same("Cardiologie", "Neurologie")
