"""« Partager pour avis »: the file sent, and the comments that come back."""
from __future__ import annotations

import io
import json

import pytest

import export_html
from conftest import load_fixture


@pytest.fixture
def base(client):
    pid = client.post("/api/projects", json={"name": "Essai"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files={"files": ("m.json", io.BytesIO(json.dumps(load_fixture("figma_mockup.json")).encode()), "application/json")})
    return f"/api/projects/{pid}"


def _file(base, *comments, run="abc123", author="Lou", **more):
    return {"format": "protolab-commentaires", "project": base.rsplit("/", 1)[-1], "run": run, "author": author, "comments": list(comments), **more}


def _comment(comment_id, text, **more):
    return {"id": comment_id, "screen": "s1", "screen_name": "Accueil", "x": 0.5, "y": 0.25, "text": text, **more}


def _send(client, base, *contents):
    files = [("files", (f"c{index}.json", io.BytesIO(item if isinstance(item, bytes) else json.dumps(item).encode()), "application/json")) for index, item in enumerate(contents)]
    answer = client.post(f"{base}/comments", files=files)
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_the_file_to_share(client, base, tmp_path, monkeypatch):
    player = tmp_path / "player.js"
    player.write_text("/* lecteur */", encoding="utf-8")
    monkeypatch.setattr(export_html, "player_bundle", lambda: player)
    answer = client.get(f"{base}/export-review")
    assert answer.status_code == 200 and "a-commenter.html" in answer.headers["content-disposition"]
    assert "window.__PROTOLAB_REVIEW__ = " in answer.text and "__PROTOLAB_TEST__" not in answer.text
    assert "__PROTOLAB_REVIEW__" not in client.get(f"{base}/export").text


def test_comments_are_received_completed_and_handled(client, base):
    result = _send(client, base, _file(base, _comment("a", " Trop petit "), _comment("b", "Bien")))
    assert result["added"] == 2 and result["import_errors"] == []
    first = result["comments"][0]
    assert (first["text"], first["author"], first["screen"], first["x"], first["y"]) == ("Trop petit", "Lou", "s1", 0.5, 0.25)
    place = f"{base}/comments/{first['file']}"
    assert client.patch(f"{place}/a", json={"done": True}).json()["comments"][0]["done"] is True
    assert [item["id"] for item in client.patch(f"{place}/b", json={"removed": True}).json()["comments"]] == ["a"]
    # The same person sends the file again, with one more.
    again = _send(client, base, _file(base, _comment("a", "Trop petit ici"), _comment("b", "Bien"), _comment("c", "Et là ?")))
    assert again["added"] == 1
    assert [(item["id"], item["text"], item.get("done")) for item in again["comments"]] == [("a", "Trop petit ici", True), ("c", "Et là ?", None)]
    assert len(client.patch(f"{place}/b", json={"removed": False}).json()["comments"]) == 3
    assert client.patch(f"{place}/z", json={"done": True}).status_code == 404


def test_bad_files_are_refused_one_by_one(client, base):
    result = _send(client, base, b"{", {"format": "autre"}, _file(base, _comment("a", "Oui"), project="ailleurs"), _file(base), _file(base, _comment("a", "Oui"), run="../x"),
                   _file(base, _comment("a", "Oui", x="?", y=7), "rien", _comment("../b", "Non"), run="bon", author=None))
    assert len(result["import_errors"]) == 5 and result["added"] == 1
    assert [(item["author"], item["x"], item["y"]) for item in result["comments"]] == [("Sans nom", 0.0, 1.0)]
