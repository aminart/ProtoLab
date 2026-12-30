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


def _results(base, test, events, run="passage1", **more):
    return {"format": "protolab-resultats", "project": base.rsplit("/", 1)[-1], "test": test["id"], "run": run, "version": test["version_id"], "device": "auto",
            "started_at": "2026-12-01T10:00:00.000Z", "tasks": test["tasks"], "comment": "", "events": events, **more}


def _send(client, base, *results):
    files = [("files", (f"r{index}.json", io.BytesIO(item if isinstance(item, bytes) else json.dumps(item).encode()), "application/json")) for index, item in enumerate(results)]
    answer = client.post(f"{base}/results", files=files)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _record(client, base, test, events, run="passage1", **more):
    answer = _send(client, base, _results(base, test, events, run, **more))
    assert not answer["import_errors"], answer
    return f"{base}/sessions/{answer['imported'][0]['session']}"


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
    url = _record(client, base, test, events + events[-1:], comment="Je cherchais le bouton")
    view = client.get(url).json()
    assert view["participant"] == "P1" and len(view["events"]) == 8
    assert view["events"][3]["y"] == 1  # kept inside the screen
    assert view["started_at"].startswith("2026-12-01T10:00:00") and view["ended_at"].startswith("2026-12-01T10:00:11")
    run = view["runs"][0]
    assert (run["result"], run["duration"], run["clicks"], run["misses"], run["detours"], run["ease"]) == ("success", 10000, 2, 1, ["ml_compte"], 6)

    # The observer decides last.
    view = client.patch(url, json={"task": task, "result": "help"}).json()
    assert view["runs"][0]["result"] == "help" and view["runs"][0]["result_by"] == "observer"
    assert client.patch(url, json={"task": task, "result": ""}).json()["runs"][0]["result"] == "success"
    assert client.patch(url, json={"task": task, "result": "peut-être"}).status_code == 422

    view = client.post(f"{url}/notes", json={"kind": "note", "text": "Hésite", "screen": "ml_new"}).json()
    assert [(note["kind"], note["screen"]) for note in view["notes"]] == [("quote", None), ("note", "ml_new")]

    second = _record(client, base, test, [
        _event(1, "screen", 0, screen="ml_new"), _event(2, "task_start", 0, task=task), _event(3, "task_end", 20000, task=task, gave_up=True, ease=2)], "passage2", comment="Rien compris")
    told = client.get(second).json()
    assert told["participant"] == "P2" and told["runs"][0]["result"] == "fail" and told["notes"][0]["screen"] == "ml_new"

    out = client.get(f"{base}/tests/{test['id']}/synthesis").json()
    assert out["sessions"] == 2 and out["succeeded"] == 1
    assert {key: out["tasks"][0][key] for key in ("success", "help", "fail", "time", "ease", "detoured")} == {
        "success": 1, "help": 0, "fail": 1, "time": 15000, "ease": 4.0, "detoured": 1}
    levels = {screen["id"]: screen["level"] for screen in out["screens"]}
    assert levels == {"ml_new": "block", "ml_detail": "fluid", "ml_compte": "fluid"}
    assert out["screens"][0]["id"] == "ml_new" and "1 échec sur cet écran" in out["screens"][0]["reasons"]
    assert [quote["text"] for quote in out["quotes"]] == ["Rien compris", "Je cherchais le bouton"]


def test_the_file_of_a_participant(client, ready, tmp_path, monkeypatch):
    import export_html

    bundle = tmp_path / "protolab-player.js"
    bundle.write_text("window.lecteur = 1;", encoding="utf-8")
    monkeypatch.setattr(export_html, "player_bundle", lambda: bundle)
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version}).json()
    assert client.get(f"{base}/tests/{test['id']}/export").status_code == 422  # nothing to do yet
    client.patch(f"{base}/tests/{test['id']}", json={"tasks": [{**test["tasks"][0], "instruction": "Demandez un </script> remboursement"}]})
    answer = client.get(f"{base}/tests/{test['id']}/export")
    assert answer.status_code == 200 and 'filename="test-test-1.html"' in answer.headers["content-disposition"]
    assert "window.__PROTOLAB_TEST__ = {" in answer.text and "Demandez un \\u003c/script>" in answer.text
    assert client.get(f"{base}/tests/absent/export").status_code == 404
    # The plain export of the prototype has no test in it.
    assert "window.__PROTOLAB_TEST__ = {" not in client.get(f"{base}/export").text


def test_files_of_results_are_not_trusted(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version, "flow_id": "flow1"}).json()
    task = test["tasks"][0]["id"]
    events = [_event(1, "screen", 0, screen="ml_new"), _event(2, "task_start", 0, task=task), _event(3, "task_end", 10, task=task)]
    good = _results(base, test, events)
    answer = _send(client, base, good, b"pas du json", b"[" * 200000, b"[]", {**good, "project": "autre"}, {**good, "test": "../project"}, {**good, "test": "absent"},
                   {**good, "run": "p2", "events": []}, {**good, "run": "p3", "events": [{"type": "inconnu", "seq": 1}]}, {**good, "run": "p4", "tasks": "x"},
                   json.dumps({**good, "run": "p5"}).replace('"t": 10', '"t": NaN').encode(), {**good, "run": "p6", "events": [_event(1, "click", 0, screen="ml_new")]},
                   good, {**good, "run": "p7", "started_at": "9999", "version": "partie", "screens": {"ml_new": ["x"] * 3}, "device": {}})
    assert [item["participant"] for item in answer["imported"]] == ["P1", "P2"]
    messages = [item["message"] for item in answer["import_errors"]]
    assert len(messages) == 12 and messages[-1] == "Déjà importé : c’est P1."
    assert client.get(f"{base}/tests/{test['id']}/synthesis").json()["sessions"] == 2
    # A number set free is given again; one in use never is.
    client.delete(f"{base}/sessions/{answer['imported'][0]['session']}")
    assert _send(client, base, good)["imported"][0]["participant"] == "P1"
    assert client.post(f"{base}/results", files={"files": ("r.json", b"{}")}, headers={"origin": "https://piege.example.com"}).status_code == 403


def test_results_survive_undo_and_the_loss_of_the_version(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version, "flow_id": "flow1"}).json()
    task = test["tasks"][0]["id"]
    events = [_event(1, "screen", 0, screen="ml_new"), _event(2, "task_start", 0, task=task)]
    url = _record(client, base, test, events)
    assert "Test" not in " ".join(client.get(f"{base}/history").json()["undo"])
    client.post(f"{base}/tree", json={"origin": "mapline"})
    client.post(f"{base}/undo", json={})
    client.delete(f"{base}/versions/{version}")
    assert client.get(url).status_code == 200
    assert client.get(f"{base}/tests/{test['id']}/synthesis").json()["sessions"] == 1
    # What a participant sends back after that is still read.
    _record(client, base, test, events, "passage2", screens={"ml_new": "Nouvelle demande"})
    assert client.get(f"{base}/tests/{test['id']}/export").status_code in (404, 422)


def test_refusals_and_deletion(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version}).json()
    url = _record(client, base, test, [_event(1, "screen", 0, screen="ml_new"), _event(2, "task_start", 0, task=test["tasks"][0]["id"])])
    assert client.get(f"{base}/sessions/..%2fproject").status_code == 404
    assert client.post(f"{url}/notes", json={"kind": "autre", "text": "x"}).status_code == 422
    assert client.post(f"{url}/notes", json={"kind": "note", "text": " "}).status_code == 422
    client.delete(f"{base}/tests/{test['id']}")
    assert client.get(url).status_code == 404


def test_a_session_ended_in_the_middle_of_a_task_counts(client, ready):
    base, version = ready
    test = client.post(f"{base}/tests", json={"version_id": version, "flow_id": "flow1"}).json()
    task = test["tasks"][0]["id"]
    events = [_event(1, "screen", 0, screen="ml_new"), _event(2, "task_start", 0, task=task), _event(3, "click", 900, screen="ml_new", x=0.5, y=0.5)]
    # Without a word of the observer, a task cut short is neither a success nor a failure.
    url = _record(client, base, test, events)
    cut = client.get(url).json()
    assert cut["ended_at"] and cut["runs"][0]["finished"] and cut["runs"][0]["result"] is None
    assert client.patch(url, json={"task": task, "result": "help"}).json()["runs"][0]["result"] == "help"
    _record(client, base, test, events, "passage2")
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
