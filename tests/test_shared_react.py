"""React components of the design system: imported once, usable and linked in every project."""
from __future__ import annotations

import io
import zipfile
from pathlib import Path

BUTTON = "import { tone } from './tone'\nexport function Button({ variant = 'primary', children }: { variant?: 'primary' | 'secondary'; children: string }) { return null }"
FILES = [{"path": "ui/Button.tsx", "source": BUTTON, "code": "shared button"}, {"path": "ui/tone.ts", "source": "export const tone = 1", "code": "shared tone"}]
FIXTURES = Path(__file__).parent / "fixtures"


def _import(client, files=FILES):
    return client.post("/api/libraries/react/files", json={"files": files})


def _project(client, name="P", mockup=True):
    base = f"/api/projects/{client.post('/api/projects', json={'name': name}).json()['id']}"
    if mockup:
        client.post(f"{base}/figma", files={"files": ("maquette.json", (FIXTURES / "figma_mockup.json").read_bytes(), "application/json")})
    return base


def _button(view):
    return next(item for item in view["figma"] if item["count"] and item["kind"] == "button")


def test_an_import_serves_every_project_and_a_link_holds_everywhere(client):
    first, second = _project(client, "A"), _project(client, "B")
    shared = _import(client).json()
    assert [item["path"] for item in shared["files"]] == ["ui/Button.tsx", "ui/tone.ts"] and [item["name"] for item in shared["components"]] == ["Button"]
    view = client.get(f"{first}/react").json()
    component = view["components"][0]
    assert component["shared"] and view["files"] == []
    figma = _button(view)
    assert figma["suggestion"]["component"] == component["id"]
    assert client.put(f"{first}/react/links/{figma['key']}", json=figma["suggestion"]).status_code == 200
    for base in (first, second):
        view = client.get(f"{base}/react").json()
        assert view["links"][figma["key"]]["component"] == component["id"] and view["common_links"] == [figma["key"]]
        assert "shared button" in client.get(f"{base}/prototype").json()["react"]["files"].values()

    # One project may keep its Figma layers; the other is not concerned.
    client.put(f"{second}/react/links/{figma['key']}", json={"component": None})
    assert "react" not in client.get(f"{second}/prototype").json() and "react" in client.get(f"{first}/prototype").json()
    view = client.get(f"{second}/react").json()
    assert view["common_links"] == [] and _button(view)["suggestion"]["component"] == component["id"]
    client.put(f"{second}/react/links/{figma['key']}", json=_button(view)["suggestion"])
    assert "react" in client.get(f"{second}/prototype").json()

    # Removed, the layers come back; imported again, the links too.
    client.request("DELETE", "/api/libraries/react/files", params={"path": "ui/Button.tsx"})
    assert "react" not in client.get(f"{first}/prototype").json()
    _import(client)
    assert "react" in client.get(f"{first}/prototype").json()
    client.delete(f"{first}/react/links/{figma['key']}")
    assert "react" not in client.get(f"{second}/prototype").json()


def test_a_block_and_the_react_export(client):
    _import(client)
    base = _project(client, mockup=False)
    # A file of the same name in the project does not get mixed up with that of the design system.
    client.post(f"{base}/react/files", json={"files": [{"path": "ui/tone.ts", "source": "export const tone = 2", "code": "own tone"}]})
    created = client.post(f"{base}/free-screens", json={"name": "A"}).json()
    screen, component = created["screens"][0], created["react"][0]["id"]
    assert "react" not in client.get(f"{base}/prototype").json()
    client.put(f"{base}/free-screens/{screen['id']}", json={**screen, "blocks": [{"id": "r", "kind": "react", "component": component, "props": {"children": "OK"}}]})
    files = client.get(f"{base}/prototype").json()["react"]["files"]
    assert files["@design-system/ui/tone.ts"] == "shared tone" and files["ui/tone.ts"] == "own tone"
    with zipfile.ZipFile(io.BytesIO(client.get(f"{base}/export-react").content)) as archive:
        names = [name.split("/", 1)[1] for name in archive.namelist()]
        assert "src/components/@design-system/ui/Button.tsx" in names
        assert any("../components/@design-system/ui/Button" in archive.read(name).decode() for name in archive.namelist() if "/screens/" in name and name.endswith(".tsx"))


def test_an_unused_design_system_stays_out_of_the_prototype(client):
    base = _project(client, mockup=False)
    own = client.post(f"{base}/react/files", json={"files": [{"path": "Tag.tsx", "source": "export const Tag = () => null", "code": "own"}]}).json()["components"][0]["id"]
    _import(client)
    screen = client.post(f"{base}/free-screens", json={"name": "A"}).json()["screens"][0]
    client.put(f"{base}/free-screens/{screen['id']}", json={**screen, "blocks": [{"id": "r", "kind": "react", "component": own, "props": {}}]})
    react = client.get(f"{base}/prototype").json()["react"]
    assert list(react["files"]) == ["Tag.tsx"] and list(react["components"]) == [own]


def test_changed_from_a_project(client):
    first, second = _project(client, "A", mockup=False), _project(client, "B", mockup=False)
    _import(client)
    path = "@design-system/ui/Button.tsx"
    assert client.get(f"{first}/react/source", params={"path": path}).json()["source"] == BUTTON
    client.post(f"{first}/react/files", json={"files": [{"path": path, "source": BUTTON.replace("secondary", "ghost"), "code": "new"}]})
    component = client.get(f"{second}/react").json()["components"][0]
    assert component["props"][0]["values"] == ["primary", "ghost"]
    client.put(f"{first}/react/components/{component['id']}/props", json={"props": [{"name": "tone", "type": "string"}]})
    assert client.get(f"{second}/react").json()["components"][0]["extra"][0]["name"] == "tone"
    assert not client.get(f"{first}/history").json()["undo"]
    assert client.post(f"{first}/react/files", json={"files": [{"path": path, "source": "", "code": ""}, {"path": "a.ts", "source": "", "code": ""}]}).status_code == 422


def test_refused_or_unknown(client):
    assert _import(client, [{"path": "../a.tsx", "source": "", "code": ""}]).status_code == 422
    assert _import(client, [{"source": "", "code": ""}]).status_code == 422
    assert client.request("DELETE", "/api/libraries/react/files", params={"path": "x.tsx"}).status_code == 404
    _import(client)
    assert client.request("DELETE", "/api/libraries/react/files").json() == {"files": [], "components": [], "missing": []}
