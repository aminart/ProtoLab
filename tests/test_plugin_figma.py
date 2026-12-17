"""Import from the Figma plugin « Proto Export »: pairing key, origin « null », one export per screen."""
from __future__ import annotations

from typing import Any

import pytest

from conftest import load_fixture

PATH = "/api/import/figma"
PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=="


def _payload(*frame_ids: str, file_key: str = "FK1", file_name: str = "Démo plugin") -> dict[str, Any]:
    mockup = load_fixture("figma_mockup.json")
    frames = {}
    for page in mockup["document"]["children"]:
        for frame in page.get("children") or []:
            frames[frame["id"]] = frame
    return {
        "format": "protolab-figma-plugin",
        "version": 1,
        "name": file_name,
        "source": {"fileKey": file_key, "fileName": file_name, "page": "Prototype"},
        "nodes": {
            frame_id: {"document": frames[frame_id], "components": mockup.get("components") or {}, "componentSets": mockup.get("componentSets") or {}, "styles": {}}
            for frame_id in frame_ids
        },
        "images": {"abc123": PNG},
        "renders": {frame_ids[0]: PNG},
    }


@pytest.fixture
def key(client) -> str:
    return client.get("/api/settings/figma-link").json()["key"]


def _send(client, key: str | None, payload: Any, origin: str | None = "null"):
    headers = {}
    if origin is not None:
        headers["origin"] = origin
    if key is not None:
        headers["x-protolab-cle"] = key
    return client.post(PATH, json=payload, headers=headers)


def test_key_is_stable_and_can_be_renewed(client):
    first = client.get("/api/settings/figma-link").json()
    assert len(first["key"]) >= 24 and first["path"] == PATH
    assert client.get("/api/settings/figma-link").json()["key"] == first["key"]
    renewed = client.post("/api/settings/figma-link", headers={"origin": "http://127.0.0.1"}).json()["key"]
    assert renewed != first["key"]
    assert _send(client, first["key"], _payload("1:1")).status_code == 401


def test_renewing_the_key_from_another_site_is_refused(client):
    assert client.post("/api/settings/figma-link", headers={"origin": "https://piege.example.com"}).status_code == 403
    assert client.post("/api/settings/figma-link", headers={"origin": "null"}).status_code == 403


def test_without_the_key_nothing_is_imported(client):
    before = len(client.get("/api/projects").json())
    for key in (None, "", "mauvaise-cle"):
        response = _send(client, key, _payload("1:1"))
        assert response.status_code == 401
        assert response.headers["access-control-allow-origin"] == "null"  # the plugin can read why
    assert len(client.get("/api/projects").json()) == before


def test_origin_null_accepted_only_on_the_import_route(client, key):
    assert client.post("/api/projects", json={"name": "X"}, headers={"origin": "null"}).status_code == 403
    assert client.put("/api/settings", json={"api_base": "https://piege.example.com", "model": "x", "timeout": 30}, headers={"origin": "null"}).status_code == 403
    # The key does not open the route to an ordinary web site either.
    assert _send(client, key, _payload("1:1"), origin="https://piege.example.com").status_code == 403
    assert _send(client, key, _payload("1:1"), origin="http://127.0.0.1:8010").status_code == 403


def test_preflight_answers_the_plugin_only(client):
    plugin = client.options(PATH, headers={"origin": "null", "access-control-request-method": "POST", "access-control-request-private-network": "true"})
    assert plugin.status_code == 204
    assert plugin.headers["access-control-allow-origin"] == "null"
    assert "x-protolab-cle" in plugin.headers["access-control-allow-headers"]
    assert plugin.headers["access-control-allow-private-network"] == "true"
    other = client.options(PATH, headers={"origin": "https://piege.example.com", "access-control-request-method": "POST"})
    assert "access-control-allow-origin" not in other.headers


def test_import_creates_a_project_then_feeds_the_same_one(client, key):
    response = _send(client, key, _payload("1:1", "1:2"))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["imported"] == 2 and body["images"] == 2
    assert body["url"].endswith(f"/?projet={body['project_id']}")
    assert body["project_name"] == "Démo plugin"
    project = client.get(f"/api/projects/{body['project_id']}").json()
    names = [item["name"] for item in project["figma"]["files"]]
    assert len(names) == 2 and all(name.startswith("Figma › ") for name in names)
    assert project["figma"]["frames"] == 2

    again = _send(client, key, _payload("1:2", "1:3")).json()
    assert again["project_id"] == body["project_id"]
    project = client.get(f"/api/projects/{body['project_id']}").json()
    assert len(project["figma"]["files"]) == 3  # 1:2 replaced, 1:3 added

    other = _send(client, key, _payload("1:1", file_key="FK2", file_name="Autre fichier")).json()
    assert other["project_id"] != body["project_id"]


def test_sent_without_browser_works_too(client, key):
    assert _send(client, key, _payload("1:1"), origin=None).status_code == 200


def test_wrong_content_refused(client, key):
    assert _send(client, key, {"format": "autre", "nodes": {}}).status_code == 422
    assert _send(client, key, {"format": "protolab-figma-plugin", "nodes": {}}).status_code == 422
    response = client.post(PATH, content=b"{pas du json", headers={"origin": "null", "x-protolab-cle": key, "content-type": "application/json"})
    assert response.status_code == 422 and response.headers["access-control-allow-origin"] == "null"


def _library(target: str = "design-system", project_id: str | None = None, variables: bool = True) -> dict[str, Any]:
    mockup = load_fixture("figma_mockup.json")
    payload: dict[str, Any] = {
        "format": "protolab-figma-library",
        "version": 1,
        "target": target,
        "source": {"fileName": "DS Groupe", "fileKey": "DS1"},
        "nodes": {"0:0": {"document": mockup["document"], "components": mockup.get("components") or {}, "componentSets": mockup.get("componentSets") or {}, "styles": {}}},
    }
    if project_id:
        payload["project_id"] = project_id
    if variables:
        payload["variables"] = {"meta": {
            "variableCollections": {"C1": {"id": "C1", "name": "Couleurs", "modes": [{"modeId": "m1", "name": "Clair"}], "defaultModeId": "m1"}},
            "variables": {
                "V1": {"id": "V1", "name": "color/primary", "variableCollectionId": "C1", "resolvedType": "COLOR", "valuesByMode": {"m1": {"r": 0.2, "g": 0.3, "b": 0.9, "a": 1}}},
                "V2": {"id": "V2", "name": "color/action", "variableCollectionId": "C1", "resolvedType": "COLOR", "valuesByMode": {"m1": {"type": "VARIABLE_ALIAS", "id": "V1"}}},
            },
        }}
    return payload


def _send_library(client, key, payload, origin="null"):
    return client.post("/api/import/figma/library", json=payload, headers={"origin": origin, "x-protolab-cle": key})


def test_project_list_needs_the_key(client, key):
    client.post("/api/projects", json={"name": "Liste"})
    assert client.get("/api/import/figma/projects", headers={"origin": "null"}).status_code == 401
    response = client.get("/api/import/figma/projects", headers={"origin": "null", "x-protolab-cle": key})
    assert response.status_code == 200 and response.headers["access-control-allow-origin"] == "null"
    assert any(item["name"] == "Liste" for item in response.json()["projects"])
    assert set(response.json()["projects"][0]) == {"id", "name"}


def test_library_to_the_design_system(client, key):
    response = _send_library(client, key, _library())
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["tokens"] >= 2 and "design system" in body["message"]
    files = [item["name"] for item in client.get("/api/libraries/global").json()["files"]]
    assert "Figma › DS Groupe.json" in files and "Figma › DS Groupe (variables).json" in files
    _send_library(client, key, _library())  # sent again: replaced, not doubled
    files = [item["name"] for item in client.get("/api/libraries/global").json()["files"]]
    assert files.count("Figma › DS Groupe.json") == 1


def test_library_to_a_project(client, key):
    pid = client.post("/api/projects", json={"name": "Avec bibliothèque"}).json()["id"]
    response = _send_library(client, key, _library("project", pid, variables=False))
    assert response.status_code == 200, response.text
    assert response.json()["url"].endswith(f"/?projet={pid}")
    assert _send_library(client, key, _library("project", "inexistant")).status_code == 404
    assert _send_library(client, key, _library("project", "../../etc")).status_code == 404


def test_library_refused_without_key_or_from_a_site(client, key):
    assert _send_library(client, "mauvaise", _library()).status_code == 401
    assert _send_library(client, key, _library(), origin="https://piege.example.com").status_code == 403
    assert _send_library(client, key, {"format": "autre"}).status_code == 422


def test_screens_go_to_the_chosen_project(client, key):
    pid = client.post("/api/projects", json={"name": "Choisi"}).json()["id"]
    payload = _payload("1:1", file_key="FK9", file_name="Encore un fichier")
    payload["project_id"] = pid
    assert _send(client, key, payload).json()["project_id"] == pid
