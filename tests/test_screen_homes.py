"""What was set on a mockup stays with it when its screen changes identity (Mapline, tree, undo)."""
import json

from conftest import FIXTURES
from tree import from_mapline

MAPLINE = (FIXTURES / "projet.mapline").read_bytes()


def start(client, mockup):
    pid = client.post("/api/projects", json={"name": "Portail"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])
    return pid


def model(client, pid):
    return client.get(f"/api/projects/{pid}/prototype").json()


def screen_of(client, pid, frame):
    return next(s["id"] for s in client.get(f"/api/projects/{pid}/structure").json()["screens"] if s["frame"] == frame)


def node_named(node, name):
    if node.get("name") == name:
        return node["id"]
    return next((found for child in node.get("children") or [] if (found := node_named(child, name))), None)


def link(client, pid, frame, target_frame):
    """Links the first button of a mockup to another one; returns the id of the button."""
    source = screen_of(client, pid, frame)
    root = next(s["root"] for s in model(client, pid)["screens"] if s["id"] == source)
    button = node_named(root, "Button")
    answer = client.post(f"/api/projects/{pid}/screens/{source}/links", json={"node": button, "target": screen_of(client, pid, target_frame)})
    assert answer.status_code == 200, answer.text
    return button


def target_of(client, pid, frame, button):
    source = screen_of(client, pid, frame)
    behaviors = next(s["behaviors"] for s in model(client, pid)["screens"] if s["id"] == source)
    return ((behaviors.get("actions") or {}).get(button) or {}).get("target")


def import_mapline(client, pid):
    assert client.post(f"/api/projects/{pid}/mapline", files={"file": ("portail.mapline", MAPLINE)}).status_code == 200


def test_links_survive_a_mapline_import_made_after(client, mockup):
    pid = start(client, mockup)
    button = link(client, pid, "1:3", "1:1")
    client.put(f"/api/projects/{pid}/start", json={"screen": screen_of(client, pid, "1:3")})
    client.put(f"/api/projects/{pid}/profiles", json={"profiles": [{"name": "Manager", "start": screen_of(client, pid, "1:1")}]})
    import_mapline(client, pid)
    assert screen_of(client, pid, "1:3") == "ml_new"
    assert target_of(client, pid, "1:3", button) == "ml_cnx"
    shown = model(client, pid)
    assert shown["start"] == "ml_new" and shown["profiles"][0]["start"] == "ml_cnx"
    chat = client.get(f"/api/projects/{pid}/screens/ml_new/chat").json()
    assert "figma_1_1" not in json.dumps(chat) and "ml_cnx" in json.dumps(chat)


def test_links_survive_mapline_removed_then_brought_back(client, mockup):
    pid = start(client, mockup)
    import_mapline(client, pid)
    button = link(client, pid, "1:3", "1:1")
    client.delete(f"/api/projects/{pid}/mapline")
    assert target_of(client, pid, "1:3", button) == "figma_1_1"
    client.post(f"/api/projects/{pid}/undo")
    assert target_of(client, pid, "1:3", button) == "ml_cnx"


def test_undo_after_the_import_keeps_the_earlier_links(client, mockup):
    pid = start(client, mockup)
    first = link(client, pid, "1:3", "1:1")
    second = link(client, pid, "1:1", "1:3")
    import_mapline(client, pid)
    client.post(f"/api/projects/{pid}/undo")  # the second link; the import itself is not undone
    assert target_of(client, pid, "1:1", second) is None
    assert target_of(client, pid, "1:3", first) == "ml_cnx"
    client.post(f"/api/projects/{pid}/redo")
    assert target_of(client, pid, "1:1", second) == "ml_new"


def test_settings_follow_mockups_swapped_in_the_tree(client, mockup):
    pid = start(client, mockup)
    import_mapline(client, pid)
    client.post(f"/api/projects/{pid}/tree", json={"origin": "mapline"})
    one, two = link(client, pid, "1:1", "1:3"), link(client, pid, "1:3", "1:1")
    client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:1", "card": None})
    client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:3", "card": "ml_cnx"})
    client.put(f"/api/projects/{pid}/tree/place", json={"frame": "1:1", "card": "ml_new"})
    # Each button keeps its link, and the link stays on the planned screen that was chosen.
    assert target_of(client, pid, "1:1", one) == "ml_new"
    assert target_of(client, pid, "1:3", two) == "ml_cnx"


def test_blocks_added_to_a_mockup_follow_it(client, mockup):
    pid = start(client, mockup)
    source = screen_of(client, pid, "1:3")
    title = next(n for n in _nodes(model(client, pid), source) if n.get("text") == "Nouvelle demande")
    assert client.put(f"/api/projects/{pid}/texts/{source}", json={"node": title["id"], "text": "Ma demande"}).status_code == 200
    import_mapline(client, pid)
    assert "Ma demande" in [n.get("text") for n in _nodes(model(client, pid), "ml_new")]


def _nodes(shown, screen_id):
    todo = [next(s["root"] for s in shown["screens"] if s["id"] == screen_id)]
    while todo:
        node = todo.pop()
        yield node
        todo += node.get("children") or []


def test_links_lost_by_an_older_version_come_back_when_the_project_opens(client, mockup):
    import project_store as store

    pid = start(client, mockup)
    button = link(client, pid, "1:3", "1:1")
    lost = store.load_project(pid)
    import_mapline(client, pid)
    # As 0.4.0 left it: the link still under the id of the bare mockup, and no homes.
    broken = {**store.load_project(pid), "behaviors": lost["behaviors"], "chat": lost["chat"]}
    broken.pop("homes")
    store.save_project(broken)
    assert client.get(f"/api/projects/{pid}").status_code == 200
    assert target_of(client, pid, "1:3", button) == "ml_cnx"


def test_mapline_imported_again_keeps_the_other_format_and_the_nesting():
    sitemap = {"roots": [{"id": "a", "name": "A", "children": []}], "globals": []}
    before = from_mapline(sitemap)
    before["cards"][0].update(screen="1:1", alt="1:2")
    before["cards"] += [
        {"id": "k_child", "name": "Enfant", "parent": "k_parent", "screen": None, "states": []},
        {"id": "k_parent", "name": "Parent", "parent": None, "screen": None, "states": []},
    ]
    after = {card["id"]: card for card in from_mapline(sitemap, before)["cards"]}
    assert after["ml_a"]["alt"] == "1:2"
    assert after["k_child"]["parent"] == "k_parent"


def test_the_screen_a_task_starts_on_is_not_a_detour():
    from user_tests import task_runs

    def run(*screens):
        events = [{"type": "screen", "screen": "liste", "t": 0}, {"type": "task_start", "task": "t", "t": 0}]
        events += [{"type": "screen", "screen": name, "t": index + 1} for index, name in enumerate(screens)]
        task = {"id": "t", "title": "T", "goals": ["fin"], "path": ["new", "fin"]}
        return task_runs({"tasks": [task], "events": events, "notes": []})[0]["detours"]

    assert run("new", "fin") == []
    assert run("aide", "new", "fin") == ["aide"]
    assert run("new", "liste", "new", "fin") == ["liste"]  # back to it later is one
