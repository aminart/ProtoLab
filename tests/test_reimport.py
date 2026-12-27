"""A new Figma export, compared before it is applied."""
import copy
import json


def find(node, node_id):
    if node.get("id") == node_id:
        return node
    for child in node.get("children") or []:
        found = find(child, node_id)
        if found:
            return found


def upload(client, pid, mockup, route="figma"):
    return client.post(f"/api/projects/{pid}/{route}", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])


def test_preview_lists_changes_without_applying(client, mockup):
    pid = client.post("/api/projects", json={"name": "R"}).json()["id"]
    first = client.post(f"/api/projects/{pid}/figma/preview", files=[("files", ("maquette.json", json.dumps(mockup).encode()))]).json()
    assert first["first_import"] is True
    upload(client, pid, mockup)
    login = find(mockup["document"], "1:20")
    text_id = next(child["id"] for child in login["children"] if child.get("characters"))
    client.post(f"/api/projects/{pid}/screens/figma_1_1/behaviors", json={"kind": "actions", "key": "1:20", "value": {"type": "back", "target": None, "entity": None}})
    client.patch(f"/api/projects/{pid}/components/set-button", json={"states": {"rest": {"style": {"": {"borderRadius": "22px"}}}}})

    changed = copy.deepcopy(mockup)
    button = find(changed["document"], "1:20")
    next(child for child in button["children"] if child["id"] == text_id)["characters"] = "Entrer"
    button["cornerRadius"] = 12
    page = next(p for p in changed["document"]["children"] if any(f["id"] == "1:1" for f in p["children"]))
    page["children"] = [frame for frame in page["children"] if frame["id"] != "1:4"]
    extra = copy.deepcopy(next(f for f in page["children"] if f["id"] == "1:3"))
    extra["id"], extra["name"] = "1:9", "Historique"
    for node in [extra]:
        def reid(n, p):
            for i, c in enumerate(n.get("children", [])):
                c["id"] = f"{p}/{i}"
                reid(c, c["id"])
        reid(node, node["id"])
    page["children"].append(extra)

    diff = upload(client, pid, changed, "figma/preview").json()
    assert [item["name"] for item in diff["added"]] == ["Historique"]
    assert [item["name"] for item in diff["removed"]] == ["Bandeau d'aide"]
    login_change = next(item for item in diff["modified"] if item["frame"] == "1:1")
    assert any("Entrer" in line for line in login_change["lines"])
    assert any("s’appelle désormais « Entrer »" in line for line in login_change["lines"])
    assert diff["kept"] >= 1
    assert diff["conflicts"] and diff["conflicts"][0]["prop"] == "borderRadius" and diff["conflicts"][0]["mine"] == "22px"
    assert diff["conflicts"][0]["after"] == "12px"
    # Nothing applied yet.
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert "Historique" not in {s["name"] for s in model["screens"]}


def _login(mockup):
    return next(frame for page in mockup["document"]["children"] for frame in page["children"] if frame["id"] == "1:1")


def _refused(diff, *wanted):
    """The refusals for the changes picked: (kind, layer)."""
    out = {}
    for item in diff["modified"]:
        picked = {change["id"]: change["print"] for change in item["changes"] if (change["kind"], change["node"]) in wanted}
        if picked:
            out[item["frame"]] = picked
    return out


def _import(client, pid, mockup, refused):
    response = client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))], data={"refused": json.dumps(refused)})
    assert response.status_code == 200, response.text
    return response.json()


def _root(client, pid, screen="figma_1_1"):
    return next(item for item in client.get(f"/api/projects/{pid}/prototype").json()["screens"] if item["id"] == screen)["root"]


def _changed(mockup):
    """The button of the login screen: another text, another radius; its last field gone; a new line of text."""
    changed = copy.deepcopy(mockup)
    frame = _login(changed)
    button = find(frame, "1:20")
    text = next(child for child in button["children"] if child.get("characters"))
    text["characters"] = "Entrer"
    button["cornerRadius"] = 20
    gone = next(child for child in frame["children"] if child["id"] != "1:20" and child.get("type") != "TEXT")
    frame["children"].remove(gone)
    title = next(child for child in frame["children"] if child.get("type") == "TEXT")
    frame["children"].insert(1, {**copy.deepcopy(title), "id": "1:900", "characters": "Nouveau sous-titre"})
    return changed, text["id"], gone["id"]


def test_each_change_can_be_left_out(client, mockup):
    pid = client.post("/api/projects", json={"name": "Choix"}).json()["id"]
    upload(client, pid, mockup)
    changed, text, gone = _changed(mockup)
    diff = upload(client, pid, changed, "figma/preview").json()
    listed = {(change["kind"], change["node"]) for change in diff["modified"][0]["changes"]}
    assert listed >= {("text", text), ("look", "1:20"), ("removed", gone), ("added", "1:900")}
    assert all(change["accept"] for change in diff["modified"][0]["changes"])

    before = _root(client, pid)
    _import(client, pid, changed, _refused(diff, ("look", "1:20"), ("removed", gone)))
    root = _root(client, pid)
    assert find(root, text)["text"] == "Entrer" and find(root, "1:900")
    assert find(root, "1:20")["style"]["borderRadius"] == find(before, "1:20")["style"]["borderRadius"]
    # The layer that was kept is back at its place.
    assert find(root, gone) == find(before, gone)
    ids = [child["id"] for child in root["children"]]
    assert ids.index(gone) < ids.index("1:20") or [child["id"] for child in before["children"]].index(gone) > ids.index("1:20")

    # Offered again, unticked: the same export still brings them.
    again = upload(client, pid, changed, "figma/preview").json()["modified"][0]["changes"]
    states = {(change["kind"], change["node"]): (change["accept"], change["reason"]) for change in again}
    assert states[("look", "1:20")] == (False, "déjà refusé la dernière fois")
    assert ("text", text) not in states
    _import(client, pid, changed, {})
    assert find(_root(client, pid), "1:20")["style"]["borderRadius"] == "20px"


def test_refusing_everything_leaves_the_screen_as_it_was(client, mockup):
    pid = client.post("/api/projects", json={"name": "Rien"}).json()["id"]
    upload(client, pid, mockup)
    before = _root(client, pid)
    changed, _, _ = _changed(mockup)
    diff = upload(client, pid, changed, "figma/preview").json()
    everything = {item["frame"]: {change["id"]: change["print"] for change in item["changes"]} for item in diff["modified"]}
    _import(client, pid, changed, everything)
    assert _root(client, pid) == before
    _import(client, pid, changed, {"1:1": "all"})
    assert _root(client, pid) == before


def test_a_layer_with_an_interaction_is_kept_unless_asked(client, mockup):
    pid = client.post("/api/projects", json={"name": "Garde"}).json()["id"]
    upload(client, pid, mockup)
    client.post(f"/api/projects/{pid}/screens/figma_1_1/behaviors", json={"kind": "actions", "key": "1:20", "value": {"type": "back", "target": None, "entity": None}})
    changed = copy.deepcopy(mockup)
    frame = _login(changed)
    frame["children"] = [child for child in frame["children"] if child["id"] != "1:20"]
    change = next(item for item in upload(client, pid, changed, "figma/preview").json()["modified"][0]["changes"] if item["kind"] == "removed")
    assert change["accept"] is False and "interaction" in change["reason"]


def test_screens_can_be_left_out_or_kept_and_the_import_taken_back(client, mockup):
    pid = client.post("/api/projects", json={"name": "Écrans"}).json()["id"]
    upload(client, pid, mockup)
    names = lambda: {screen["name"] for screen in client.get(f"/api/projects/{pid}/prototype").json()["screens"]}  # noqa: E731
    first = names()
    changed = copy.deepcopy(mockup)
    page = next(page for page in changed["document"]["children"] if any(frame["id"] == "1:4" for frame in page["children"]))
    kept_name = find(page, "1:4")["name"]
    page["children"] = [frame for frame in page["children"] if frame["id"] != "1:4"]
    page["children"].append({**copy.deepcopy(_login(changed)), "id": "7:1", "name": "Brouillon", "children": []})
    _import(client, pid, changed, {"1:4": "all", "7:1": "all"})
    assert names() == first
    # Kept once: the next import says nothing about it; back in Figma, the new one takes over.
    diff = upload(client, pid, changed, "figma/preview").json()
    assert not diff["removed"] and [item["name"] for item in diff["added"]] == ["Brouillon"]
    upload(client, pid, mockup)
    files = [item["name"] for item in client.get(f"/api/projects/{pid}").json()["figma"]["files"]]
    assert files == ["maquette.json"] and kept_name in names()

    upload(client, pid, changed)
    assert "Brouillon" in names() and kept_name not in names()
    assert client.post(f"/api/projects/{pid}/figma/revert", json={}).status_code == 200
    assert names() == first
    empty = client.post("/api/projects", json={"name": "Vide"}).json()["id"]
    assert client.post(f"/api/projects/{empty}/figma/revert", json={}).status_code == 409


def test_moved_reordered_and_changed_variants():
    import reimport_choice as choice

    def layer(node_id, *children, **more):
        return {"id": node_id, "name": node_id, "type": "FRAME", **more, **({"children": list(children)} if children else {})}

    old = layer("f", layer("a", layer("x")), layer("b", layer("y")), layer("i", layer("i;1"), type="INSTANCE", componentId="c1"))
    new = layer("f", layer("b", layer("y"), layer("x")), layer("a"), layer("i", layer("i;2"), type="INSTANCE", componentId="c2"))
    kinds = {(change["kind"], change["node"]) for change in choice.changes(old, new)}
    assert kinds == {("moved", "x"), ("order", "f"), ("variant", "i")}
    ids = {change["id"] for change in choice.changes(old, new)}
    for left in ids:
        merged = choice.merge(old, new, {left})
        assert left not in {change["id"] for change in choice.changes(old, merged)}, left
        assert {change["id"] for change in choice.changes(old, merged)} == ids - {left}
    assert choice.merge(old, new, ids) == old and choice.merge(old, new, set()) == new


def test_unreadable_choices_are_refused(client, mockup):
    pid = client.post("/api/projects", json={"name": "Choix"}).json()["id"]
    for raw in ("{", "[]", '{"1:1": 3}'):
        response = client.post(f"/api/projects/{pid}/figma", files=[("files", ("m.json", json.dumps(mockup).encode()))], data={"refused": raw})
        assert response.status_code == 422
