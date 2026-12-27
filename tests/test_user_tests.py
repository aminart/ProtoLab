"""User tests: tasks read in a Mapline flow, recording of a session, results and synthesis."""
from __future__ import annotations

import io
import json

import pytest

from conftest import fixture_text, load_fixture


@pytest.fixture
def ready(client):
    """A project with its mockup, its Mapline and a frozen version."""
    pid = client.post("/api/projects", json={"name": "Essai"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files={"files": ("m.json", io.BytesIO(json.dumps(load_fixture("figma_mockup.json")).encode()), "application/json")})
    client.post(f"/api/projects/{pid}/mapline", files={"file": ("p.mapline", io.BytesIO(fixture_text("projet.mapline").encode()), "application/json")})
    version = client.post(f"/api/projects/{pid}/versions", json={"label": "V1"}).json()
    return f"/api/projects/{pid}", version["id"]


def _event(seq, kind, t, **extra):
    return {"seq": seq, "type": kind, "t": t, **extra}


def test_tasks_come_from_the_flow(client, ready):
    base, version = ready
    listed = client.get(f"{base}/tests").json()
    assert [(flow["name"], flow["linked"]) for flow in listed["flows"]] == [("Faire une demande", 2)]
    test = client.post(f"{base}/tests", json={"version_id": version, "flow_id": "flow1"}).json()
    # The two branches of the choice go through the same screens: a single task.
    assert [(task["title"], task["start"], task["goals"], task["path"]) for task in test["tasks"]] == [
        ("Faire une demande", "ml_new", ["ml_detail"], ["ml_new", "ml_detail"])]
    assert test["name"] == "Faire une demande" and test["version_label"] == "V1"


def test_without_a_flow(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version}).json()
    assert len(test["tasks"]) == 1 and test["flow"] is None
    changed = client.patch(f"{base}/tests/{test['id']}", json={"tasks": [{"title": "A"}, {"title": ""}], "device": "mobile", "scenario": "n'importe"}).json()
    assert [task["title"] for task in changed["tasks"]] == ["A", "Tâche 2"]
    assert (changed["device"], changed["scenario"]) == ("mobile", "normal")
    assert client.post(f"{base}/tests", json={}).status_code == 422
    assert client.post(f"{base}/tests", json={"version_id": "absente"}).status_code == 422


def _record(client, base, test, events, participant=""):
    session = client.post(f"{base}/tests/{test['id']}/sessions", json={"participant": participant}).json()
    answer = client.post(f"{base}/sessions/{session['id']}/events", json={"events": events})
    assert answer.status_code == 200, answer.text
    return f"{base}/sessions/{session['id']}"


def test_a_session_is_recorded_and_summed_up(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version, "flow_id": "flow1"}).json()
    task = test["tasks"][0]["id"]
    events = [
        _event(1, "screen", 0, screen="ml_new"), _event(2, "task_start", 1000, task=task),
        _event(3, "miss", 3000, screen="ml_new", x=0.5, y=0.2, label="Titre"), _event(4, "click", 5000, screen="ml_new", x=0.5, y=2, label="Envoyer"),
        _event(5, "screen", 5000, screen="ml_compte"), _event(6, "screen", 8000, screen="ml_detail"), _event(7, "goal", 8000, task=task),
        _event(8, "task_end", 11000, task=task, ease=6),
    ]
    url = _record(client, base, test, events)
    # The same batch sent again (the answer was lost) is not counted twice.
    client.post(f"{url}/events", json={"events": events})
    view = client.get(url).json()
    assert view["participant"] == "P1" and len(view["events"]) == 8
    assert view["events"][3]["y"] == 1  # kept inside the screen
    run = view["runs"][0]
    assert (run["result"], run["duration"], run["clicks"], run["misses"], run["detours"], run["ease"]) == ("success", 10000, 2, 1, ["ml_compte"], 6)

    # The observer decides last.
    view = client.patch(url, json={"task": task, "result": "help"}).json()
    assert view["runs"][0]["result"] == "help" and view["runs"][0]["result_by"] == "observer"
    assert client.patch(url, json={"task": task, "result": ""}).json()["runs"][0]["result"] == "success"
    assert client.patch(url, json={"task": task, "result": "peut-être"}).status_code == 422

    view = client.post(f"{url}/notes", json={"kind": "quote", "text": "Je cherchais le bouton"}).json()
    assert view["notes"][0]["screen"] == "ml_detail"
    client.patch(url, json={"ended": True})
    client.post(f"{url}/events", json={"events": [_event(9, "click", 12000, screen="ml_new")]})
    assert len(client.get(url).json()["events"]) == 8  # a closed session records nothing more

    second = _record(client, base, test, [
        _event(1, "screen", 0, screen="ml_new"), _event(2, "task_start", 0, task=task), _event(3, "task_end", 20000, task=task, gave_up=True, ease=2)], "Paul")
    assert client.get(second).json()["runs"][0]["result"] == "fail"

    out = client.get(f"{base}/tests/{test['id']}/synthesis").json()
    assert out["sessions"] == 2
    assert {key: out["tasks"][0][key] for key in ("success", "help", "fail", "time", "ease", "detoured")} == {
        "success": 1, "help": 0, "fail": 1, "time": 15000, "ease": 4.0, "detoured": 1}
    levels = {screen["id"]: screen["level"] for screen in out["screens"]}
    assert levels == {"ml_new": "block", "ml_detail": "fluid", "ml_compte": "fluid"}
    assert out["screens"][0]["id"] == "ml_new" and "1 échec sur cet écran" in out["screens"][0]["reasons"]
    assert out["quotes"][0]["screen_name"] == "Détail d'une demande"


def test_help_given_counts_as_help(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version, "flow_id": "flow1"}).json()
    task = test["tasks"][0]["id"]
    url = _record(client, base, test, [_event(1, "screen", 0, screen="ml_new"), _event(2, "task_start", 0, task=task)])
    client.post(f"{url}/notes", json={"kind": "help"})
    client.post(f"{url}/events", json={"events": [_event(3, "goal", 10, task=task), _event(4, "task_end", 20, task=task)]})
    assert client.get(url).json()["runs"][0]["result"] == "help"


def test_orders_of_the_observer_reach_the_participant(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version}).json()
    url = _record(client, base, test, [])
    client.patch(url, json={"command": "next"})
    answer = client.post(f"{url}/events", json={"events": []}).json()
    assert answer["command"] == {"seq": 1, "type": "next"} and answer["started_at"] is None


def test_results_survive_undo_and_the_loss_of_the_version(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version, "flow_id": "flow1"}).json()
    url = _record(client, base, test, [_event(1, "screen", 0, screen="ml_new")])
    assert "Test" not in " ".join(client.get(f"{base}/history").json()["undo"])
    client.post(f"{base}/tree", json={"origin": "mapline"})
    client.post(f"{base}/undo", json={})
    client.delete(f"{base}/versions/{version}")
    assert client.get(url).status_code == 200
    assert client.get(f"{base}/tests/{test['id']}/synthesis").json()["sessions"] == 1
    assert client.post(f"{base}/tests/{test['id']}/sessions", json={}).status_code == 422


def test_refusals_and_deletion(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version}).json()
    url = _record(client, base, test, [])
    assert client.post(f"{url}/events", json={"events": [{"type": "inconnu", "seq": 1}]}).status_code == 422
    assert client.post(f"{url}/events", json={"events": [_event(i + 1, "click", 0) for i in range(501)]}).status_code == 422
    assert client.post(f"{url}/events", json={"events": []}, headers={"origin": "https://piege.example.com"}).status_code == 403
    assert client.get(f"{base}/sessions/..%2fproject").status_code == 404
    assert client.post(f"{url}/notes", json={"kind": "autre"}).status_code == 422
    client.delete(f"{base}/tests/{test['id']}")
    assert client.get(url).status_code == 404


def test_a_session_ended_in_the_middle_of_a_task_counts(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version, "flow_id": "flow1"}).json()
    task = test["tasks"][0]["id"]
    events = [_event(1, "screen", 0, screen="ml_new"), _event(2, "task_start", 0, task=task), _event(3, "click", 900, screen="ml_new", x=0.5, y=0.5)]
    url = _record(client, base, test, events)
    client.patch(url, json={"task": task, "result": "help"})
    ended = client.patch(url, json={"ended": True}).json()
    assert ended["now"]["task"] is None and ended["runs"][0]["finished"] and ended["runs"][0]["result"] == "help"
    # Without a word of the observer, a task cut short is neither a success nor a failure.
    other = client.patch(_record(client, base, test, events), json={"ended": True}).json()
    assert other["runs"][0]["finished"] and other["runs"][0]["result"] is None
    line = client.get(f"{base}/tests/{test['id']}/synthesis").json()["tasks"][0]
    assert (line["count"], line["success"], line["help"], line["fail"]) == (2, 0, 1, 0)


def test_a_version_left_behind_is_told(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version}).json()
    url = f"{base}/tests/{test['id']}/freshness"
    assert client.get(url).json() == {"changed": False}
    client.patch(base, json={"name": "Autre nom"})
    assert client.get(url).json() == {"changed": False}
    client.put(f"{base}/screens/ml_new", json={"name": "Nouvelle demande de congé"})
    assert client.get(url).json() == {"changed": True}
    fresh = client.post(f"{base}/versions", json={"label": "V2"}).json()["id"]
    client.patch(f"{base}/tests/{test['id']}", json={"version_id": fresh})
    assert client.get(url).json() == {"changed": False}


def test_counts_agree_with_their_nouns():
    from wording import plural

    assert [plural(n, "clic", "clics") for n in (0, 1, 2)] == ["0 clic", "1 clic", "2 clics"]
