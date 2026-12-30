"""The bins of the editor: what they remove comes back with « Annuler », files included."""
from __future__ import annotations

import io
import json

import pytest

import project_store as store
from conftest import fixture_text, load_fixture

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 40


@pytest.fixture
def base(client):
    pid = client.post("/api/projects", json={"name": "Essai"}).json()["id"]
    base = f"/api/projects/{pid}"
    _figma(client, base, "m.json")
    client.post(f"{base}/mapline", files={"file": ("p.mapline", io.BytesIO(fixture_text("projet.mapline").encode()), "application/json")})
    client.post(f"{base}/library", files={"files": ("lib.json", io.BytesIO(json.dumps(load_fixture("project_library.json")).encode()), "application/json")})
    client.post(f"{base}/context", files={"file": ("contexte.md", io.BytesIO(b"# Contexte\n\nUne app."), "text/markdown")})
    client.post(f"{base}/specs", files={"file": ("spec.md", io.BytesIO(b"# Connexion\n\nTexte."), "text/markdown")})
    client.post(f"{base}/images", files=[("files", ("abc.png", io.BytesIO(PNG), "image/png"))])
    client.post(f"{base}/react/files", json={"files": [{"path": "Tag.tsx", "source": "export function Tag({ label }: { label: string }) { return null }", "code": "exports.Tag = () => null"}]})
    return base


def _figma(client, base, name):
    answer = client.post(f"{base}/figma", files={"files": (name, io.BytesIO(json.dumps(load_fixture("figma_mockup.json")).encode()), "application/json")})
    assert answer.status_code == 200, answer.text


def _trash(base):
    folder = store.project_dir(base.rsplit("/", 1)[1]) / "trash"
    return [item.name for item in folder.iterdir()] if folder.is_dir() else []


def _model(client, base):
    model = client.get(f"{base}/prototype").json()
    model.pop("generated_at")
    return model


def test_every_bin_can_be_undone_and_redone(client, base):
    overview = client.get(base).json()
    bins = {
        f"/figma/{overview['figma']['files'][0]['id']}": lambda view: view["figma"],
        "/mapline": lambda view: view["mapline"],
        "/context": lambda view: view["context"],
        f"/specs/{overview['specs'][0]['id']}": lambda view: view["specs"],
        f"/library/files/{overview['library']['files'][0]['id']}": lambda view: view["library"],
        "/library": lambda view: view["library"],
        "/images": lambda view: view["images"]["fills"],
    }
    before = _model(client, base)
    for path, read in bins.items():
        kept = read(client.get(base).json())
        assert kept, path
        assert client.delete(base + path).status_code == 200
        assert not read(client.get(base).json()), path
        assert client.post(f"{base}/undo").status_code == 200
        assert read(client.get(base).json()) == kept, path
        assert _model(client, base) == before, path
        assert client.post(f"{base}/redo").status_code == 200
        assert not read(client.get(base).json()), path
        client.post(f"{base}/undo")
        assert _model(client, base) == before, path


def test_a_react_file_comes_back(client, base):
    view = client.get(f"{base}/react").json()
    client.put(f"{base}/react/components/{view['components'][0]['id']}/props", json={"props": [{"name": "tone", "type": "string"}]})
    kept = client.get(f"{base}/react").json()["components"]
    assert client.delete(f"{base}/react/files?path=Tag.tsx").json()["components"] == []
    client.post(f"{base}/undo")
    assert client.get(f"{base}/react").json()["components"] == kept
    assert "export function Tag" in client.get(f"{base}/react/source?path=Tag.tsx").json()["source"]


def test_what_was_imported_since_stays(client, base):
    first = client.get(base).json()["figma"]["files"][0]["id"]
    client.delete(f"{base}/figma/{first}")
    _figma(client, base, "autre.json")
    client.post(f"{base}/undo")
    assert [item["name"] for item in client.get(base).json()["figma"]["files"]] == ["m.json", "autre.json"]
    # A single place, taken since: the new one stays.
    client.delete(f"{base}/context")
    client.post(f"{base}/context", files={"file": ("nouveau.md", io.BytesIO(b"# Nouveau\n\nTexte."), "text/markdown")})
    assert "gardé tel quel" in client.post(f"{base}/undo").json()["label"]
    assert client.get(base).json()["context"]["name"] == "nouveau.md"


def test_the_button_of_the_message_only_undoes_its_own_change(client, base):
    client.delete(f"{base}/mapline")
    last = client.get(f"{base}/history").json()["last"]
    client.put(f"{base}/profiles", json={"profiles": [{"name": "Manager", "start": None}]})
    assert client.post(f"{base}/undo", json={"expected": last}).status_code == 409
    client.post(f"{base}/undo")
    assert client.post(f"{base}/undo", json={"expected": last}).status_code == 200
    assert client.get(base).json()["mapline"]


def test_the_files_go_with_the_history(client, base, monkeypatch):
    monkeypatch.setattr(store, "HISTORY_SIZE", 3)
    kept = len(_trash(base))  # the React file added above
    client.delete(f"{base}/images")
    assert len(_trash(base)) == kept + 1
    for name in ("A", "B", "C"):
        client.put(f"{base}/profiles", json={"profiles": [{"name": name, "start": None}]})
    assert _trash(base) == []


def _save(client, base, *files):
    answer = client.post(f"{base}/react/files", json={"files": [{"path": path, "source": source, "code": f"// {source}"} for path, source in files]})
    assert answer.status_code == 200, answer.text
    return answer.json()


def _code(client, base):
    pid = base.rsplit("/", 1)[1]
    return {path: (item["source"], item["code"]) for path, item in store.read_react(store.load_project(pid)).items()}


def test_react_code_replaced_comes_back(client, base):
    first = _code(client, base)
    view = client.get(f"{base}/react").json()
    client.put(f"{base}/react/components/{view['components'][0]['id']}/props", json={"props": [{"name": "tone", "type": "string"}]})
    before = client.get(f"{base}/react").json()["components"]
    # « tone » is now typed: what was described by hand is dropped, and must come back. Two files at once, one new.
    after = _save(client, base, ("Tag.tsx", "export function Tag({ tone }: { tone: string }) { return null }"), ("Puce.tsx", "export function Puce() { return null }"))["components"]
    second = _code(client, base)
    _save(client, base, ("Tag.tsx", "export function Tag() { return 3 }"))
    third = _code(client, base)

    assert client.get(f"{base}/history").json()["undo"][0] == "Code React enregistré"
    client.post(f"{base}/undo")
    assert _code(client, base) == second
    client.post(f"{base}/undo")
    assert _code(client, base) == first
    assert client.get(f"{base}/react").json()["components"] == before
    client.post(f"{base}/redo")
    assert _code(client, base) == second
    assert client.get(f"{base}/react").json()["components"] == after
    client.post(f"{base}/redo")
    assert _code(client, base) == third
    client.post(f"{base}/undo")
    assert _code(client, base) == second


def test_react_code_replaced_then_removed_comes_back_step_by_step(client, base):
    first = _code(client, base)
    _save(client, base, ("Tag.tsx", "export function Tag() { return 2 }"))
    second = _code(client, base)
    client.delete(f"{base}/react/files?path=Tag.tsx")
    client.post(f"{base}/undo")
    assert _code(client, base) == second
    client.post(f"{base}/undo")
    assert _code(client, base) == first


def test_react_code_refused_changes_nothing(client, base):
    first, undo = _code(client, base), client.get(f"{base}/history").json()["undo"]
    assert client.post(f"{base}/react/files", json={"files": [{"path": "../x.tsx", "source": "", "code": ""}]}).status_code == 422
    assert _code(client, base) == first and client.get(f"{base}/history").json()["undo"] == undo


def test_the_code_kept_aside_goes_with_the_history(client, base, monkeypatch):
    monkeypatch.setattr(store, "HISTORY_SIZE", 2)
    for number in range(4):
        _save(client, base, ("Tag.tsx", f"export function Tag() {{ return {number} }}"))
    assert len(_trash(base)) == 2
