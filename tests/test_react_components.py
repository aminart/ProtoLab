"""React components: properties read in the source, link with Figma, what the player receives."""
from __future__ import annotations

import io
import json

import pytest

import react_components as react

BUTTON = '''
import React from "react";
import { cx } from "./utils";

/** Bouton. type Faux = "a" */
const sizes = { sm: "12px", md: "14px" };
type Look = "primary" | "secondary" | "ghost";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Look;
  size?: keyof typeof sizes;
  loading?: boolean;
  label: string;
  icon?: React.ReactNode;
  count?: number;
  onPress?: (event: { x: number; y: number }) => void;
}

export function Button({ variant = "primary", size = "md", loading = false, label, icon, onPress, ...rest }: ButtonProps) {
  return <button className={cx("btn", variant)} {...rest}>{icon}{label}</button>;
}
'''


def _props(source, path="ui/Button.tsx", others=()):
    return {item["name"]: item for item in react.read_file(path, source, list(others))}


def test_props_from_types():
    button = _props(BUTTON)["Button"]
    props = {prop["name"]: prop for prop in button["props"]}
    assert button["export"] == "Button"
    assert props["variant"] == {"name": "variant", "type": "enum", "values": ["primary", "secondary", "ghost"], "required": False, "default": "primary"}
    assert props["size"]["values"] == ["sm", "md"]
    assert props["loading"]["type"] == "boolean" and props["loading"]["default"] is False
    assert props["label"] == {"name": "label", "type": "string", "required": True}
    assert props["icon"]["type"] == "node" and props["count"]["type"] == "number" and props["onPress"]["type"] == "function"
    assert props["disabled"]["type"] == "boolean" and props["children"]["type"] == "node"


@pytest.mark.parametrize("source,name,export,expected", [
    ('export default function Card({ title, open = true }) { return null }', "Card", "default", {"title": "string", "open": "boolean"}),
    ('const Tag: React.FC<{ tone: "info" | "error"; children?: React.ReactNode }> = ({ tone, children }) => null;\nexport default Tag;', "Tag", "default", {"tone": "enum", "children": "node"}),
    ('export const Field = React.forwardRef<HTMLInputElement, FieldProps>(({ label }, ref) => null);\ntype FieldProps = { label: string; error?: string | null };', "Field", "Field", {"label": "string", "error": "string"}),
    ('type P = Omit<Base, "id"> & { on: boolean };\ninterface Base { id: string; text: string }\nfunction Row(props: P) { return null }\nexport { Row as Line };', "Line", "Line", {"text": "string", "on": "boolean"}),
    ('export default ({ label }) => null', "Badge", "default", {}),
])
def test_ways_to_write_a_component(source, name, export, expected):
    found = _props(source, "ui/Badge.tsx")
    assert found[name]["export"] == export
    assert {prop["name"]: prop["type"] for prop in found[name]["props"]} == expected


def test_what_is_not_a_component_is_left_out():
    assert _props('export const SIZES = { a: 1 };\nexport const Ctx = React.createContext(null);\nexport type Kind = "a";\nexport const useThing = () => 1;', "a.tsx") == {}


def _add(client, base, files):
    return client.post(f"{base}/react/files", json={"files": files})


def _figma_project(client, mockup):
    project = client.post("/api/projects", json={"name": "React"}).json()
    base = f"/api/projects/{project['id']}"
    client.post(f"{base}/figma", files=[("files", ("m.json", io.BytesIO(json.dumps(mockup).encode()), "application/json"))])
    return base


def test_link_with_a_component_of_figma(client, mockup):
    base = _figma_project(client, mockup)
    view = _add(client, base, [{"path": "ui/Button.tsx", "source": BUTTON, "code": "exports.Button = function(){}"}, {"path": "ui/button.css", "source": ".btn{}", "code": ".btn{}"}]).json()
    assert [item["name"] for item in view["components"]] == ["Button"] and len(view["files"]) == 2
    button = next(item for item in view["figma"] if item["count"] and item["kind"] == "button")
    assert button["suggestion"]["component"] == view["components"][0]["id"]
    assert button["suggestion"]["props"]["label"]["from"] == "text"
    # Nothing is linked before a yes: the prototype does not change.
    assert "react" not in client.get(f"{base}/prototype").json()
    view = client.put(f"{base}/react/links/{button['key']}", json=button["suggestion"]).json()
    assert view["links"][button["key"]]["component"] == button["suggestion"]["component"]
    model = client.get(f"{base}/prototype").json()
    assert model["react"]["files"]["ui/Button.tsx"].startswith("exports.")
    assert '"react": {"component"' in json.dumps(model["screens"])
    # A frozen version keeps its code even when the file changes.
    client.post(f"{base}/versions", json={"label": "v1"})
    version = client.get(base).json()["versions"][0]["id"]
    _add(client, base, [{"path": "ui/Button.tsx", "source": BUTTON, "code": "exports.Button = 2"}])
    assert client.get(f"{base}/versions/{version}").json()["react"]["files"]["ui/Button.tsx"].endswith("(){}")
    # Undo takes back the new code, then the link; the files stay.
    assert client.post(f"{base}/undo").json()["label"] == "Code React enregistré"
    assert client.get(f"{base}/prototype").json()["react"]["files"]["ui/Button.tsx"].endswith("(){}")
    assert client.post(f"{base}/undo").json()["label"] == "Composant relié à React"
    assert "react" not in client.get(f"{base}/prototype").json()
    assert len(client.get(f"{base}/react").json()["files"]) == 2
    # « Garder les blocs » is an answer too.
    kept = client.put(f"{base}/react/links/{button['key']}", json={"component": None}).json()
    assert kept["links"][button["key"]] == {"component": None, "props": {}}


def test_react_block_and_removed_component(client):
    base = f"/api/projects/{client.post('/api/projects', json={'name': 'R'}).json()['id']}"
    component = _add(client, base, [{"path": "Button.tsx", "source": BUTTON, "code": "1"}]).json()["components"][0]["id"]
    created = client.post(f"{base}/free-screens", json={"name": "A"}).json()
    screen = created["screens"][0]
    client.put(f"{base}/free-screens/{screen['id']}", json={**screen, "blocks": [{"id": "r", "kind": "react", "component": component, "props": {"label": "OK", "loading": True, "bad": {"a": 1}}}]})
    model = client.get(f"{base}/prototype").json()
    assert model["screens"][0]["root"]["children"][0]["react"] == {"component": component, "props": {"label": "OK", "loading": True}}
    client.request("DELETE", f"{base}/react/files", params={"path": "Button.tsx"})
    model = client.get(f"{base}/prototype").json()
    assert "react" not in model and "introuvable" in json.dumps(model["screens"], ensure_ascii=False)


def test_props_added_by_hand_stay_after_a_new_import(client):
    base = f"/api/projects/{client.post('/api/projects', json={'name': 'R'}).json()['id']}"
    component = _add(client, base, [{"path": "a.js", "source": "export const Chip = (props) => null", "code": "1"}]).json()["components"][0]["id"]
    assert client.put(f"{base}/react/components/{component}/props", json={"props": [{"name": "tone", "type": "enum", "values": ["a", "b"]}]}).status_code == 200
    assert client.put(f"{base}/react/components/{component}/props", json={"props": [{"name": "a b", "type": "enum"}]}).status_code == 422
    view = _add(client, base, [{"path": "a.js", "source": "export const Chip = (props) => 1", "code": "2"}]).json()
    assert view["components"][0]["extra"][0]["values"] == ["a", "b"]


@pytest.mark.parametrize("path", ["../a.tsx", "/etc/a.tsx", "a/../../b.tsx", "a.exe", "a.html", "a\\b.tsx", ""])
def test_refused_files(client, path):
    base = f"/api/projects/{client.post('/api/projects', json={'name': 'R'}).json()['id']}"
    assert _add(client, base, [{"path": path, "source": "", "code": ""}]).status_code == 422
    assert client.get(f"{base}/react").json()["files"] == []


def test_the_export_holds_the_player_and_blocks_frames(tmp_path, monkeypatch):
    import export_html

    bundle = tmp_path / "player.js"
    bundle.write_text('var a="<!-- <script>",b="</script>";', encoding="utf-8")
    monkeypatch.setattr(export_html, "player_bundle", lambda: bundle)
    page = export_html.build_html({"react": {"files": {"a.js": "'</script><!--<script>'"}}}, "T")
    assert page.count("</script>") == 2 and "<!--" not in page
    assert "frame-src 'none'" in page
