"""React components written by the model: what is accepted, asked again, refused."""
from __future__ import annotations

import pytest

import react_writer

SLIDER = 'import { useState } from "react";\nexport function Curseur({ max = 10 }: { max?: number }) {\n  const [value, setValue] = useState(1);\n  return <input type="range" max={max} value={value} onChange={(event) => setValue(+event.target.value)} />;\n}\n'


def answer(code, said="Le curseur recalcule."):
    return f"{said}\n```tsx\n{code}```\n"


@pytest.fixture
def base(client):
    return f"/api/projects/{client.post('/api/projects', json={'name': 'R'}).json()['id']}"


def test_new_component_is_proposed_not_saved(client, fake_llm, base):
    fake_llm.queue(answer(SLIDER))
    made = client.post(f"{base}/react/write", json={"text": "Un curseur"}).json()
    assert made == {"source": SLIDER, "reply": "Le curseur recalcule.", "name": "Curseur"}
    assert client.get(f"{base}/react").json()["components"] == []
    assert "#2F54EB" in fake_llm.calls[0]["messages"][1]["content"]
    read = client.post(f"{base}/react/read", json={"path": "Curseur.tsx", "source": SLIDER}).json()["components"]
    assert read[0]["name"] == "Curseur" and read[0]["props"][0]["default"] == 10


@pytest.mark.parametrize("bad,why", [
    (answer(SLIDER), "identique"),
    ("C’est fait !", "ne contient pas de code"),
    ("Voici\n```tsx\nexport function Cur", "coupée"),
    (answer(SLIDER.replace("Curseur", "Autre")), "a disparu"),
    (answer('import x from "framer-motion";\n' + SLIDER), "framer-motion"),
])
def test_unusable_answer_is_asked_again_then_refused(client, fake_llm, base, bad, why):
    better = SLIDER.replace("max = 10", "max = 20")
    wish = {"text": "Jusqu’à 20", "path": "Curseur.tsx", "source": SLIDER}
    fake_llm.queue(bad, answer(better))
    assert client.post(f"{base}/react/write", json=wish).json()["source"] == better
    assert why in fake_llm.calls[1]["messages"][-1]["content"]
    fake_llm.queue(bad, bad)
    refused = client.post(f"{base}/react/write", json=wish)
    assert refused.status_code == 502 and why in refused.json()["detail"] and "Rien n’a été modifié" in refused.json()["detail"]


def test_error_and_imported_files_reach_the_model(client, fake_llm, base):
    source = 'import { taux } from "./taux";\n' + SLIDER
    client.post(f"{base}/react/files", json={"files": [{"path": "taux.ts", "source": "export const taux = 3;", "code": "exports.taux = 3;"}]})
    fake_llm.queue(answer(source.replace("max = 10", "max = 5")))
    made = client.post(f"{base}/react/write", json={"text": "Corrige", "path": "Curseur.tsx", "source": source, "error": "taux is not defined"})
    asked = fake_llm.calls[0]["messages"][1]["content"]
    assert made.status_code == 200 and "taux is not defined" in asked and "export const taux = 3;" in asked


def test_answer_without_language_and_with_a_style_block():
    said, code = react_writer.read_answer("Fait.\n```css\n.a{}\n```\n```\nexport const A = () => null;\n```")
    assert said == "Fait." and code == "export const A = () => null;\n"


def _node(node_id, name, kind="box", style=None, children=(), **more):
    return {"id": node_id, "name": name, "type": kind, "style": style or {}, "children": list(children), **more}


def test_figma_component_becomes_code_with_its_variants_and_texts():
    from figma_to_react import convert

    def tree(color, *extra, text="OK\"}<b>"):
        return _node("b", "Button", style={"position": "absolute", "left": "3px", "backgroundColor": color, "padding": "12px"}, role="button",
                     children=[_node("t", "Label", "text", {"color": "#fff"}, text=text), *extra])

    icon = _node("i", "Icon", "svg", {"width": "16px"}, viewBox="0 0 16 16", paths=[{"d": "M0 0L1 1", "fill": "#f00", "rule": "nonzero"}])
    rest = {**tree("#0D5E52"), "component": {"key": "k", "name": "Button", "set": "Button", "props": {"Type": "Primary", "State": "Default"}}}
    made = convert("Mon / bouton", rest, [
        {"props": {"Type": "Primary", "State": "Default"}, "tree": rest}, {"props": {"Type": "Primary", "State": "Hover"}, "tree": tree("#000000")},
        {"props": {"Type": "Danger", "State": "Default"}, "tree": tree("#D92D20", icon)}], {"": {"borderRadius": "6px"}})
    source = made["source"]
    assert made["name"] == "MonBouton" and "left" not in source and 'borderRadius: "6px"' in source
    assert made["props"]["type"] == {"from": "prop", "prop": "Type", "values": {"Primary": "Primary", "Danger": "Danger"}}
    assert made["props"]["label"] == {"from": "text", "layer": "/Label"} and '"OK\\"}<b>"' in source
    assert '"Danger / Default": { racine: { backgroundColor: "#D92D20" }, icon: { display: undefined } }' in source and "setSurvol" in source
    import react_components
    props = {prop["name"]: prop for prop in react_components.read_file("MonBouton.tsx", source, [])[0]["props"]}
    assert props["type"]["values"] == ["Primary", "Danger"] and props["label"]["type"] == "string"


def test_convert_route_and_link(client, mockup):
    import io, json
    base = f"/api/projects/{client.post('/api/projects', json={'name': 'R'}).json()['id']}"
    client.post(f"{base}/figma", files=[("files", ("m.json", io.BytesIO(json.dumps(mockup).encode()), "application/json"))])
    for item in client.get(f"{base}/react").json()["figma"]:
        made = client.post(f"{base}/react/convert/{item['key']}", json={}).json()
        view = client.post(f"{base}/react/files", json={"files": [{"path": made["path"], "source": made["source"], "code": "x"}]}).json()
        own = next(entry for entry in view["components"] if entry["file"] == made["path"])
        linked = client.put(f"{base}/react/links/{item['key']}", json={"component": own["id"], "props": made["props"]}).json()
        assert linked["links"][item["key"]]["props"] == made["props"]
        assert client.post(f"{base}/react/convert/{item['key']}", json={}).json()["path"] != made["path"]
    assert client.post(f"{base}/react/convert/rien", json={}).status_code == 404
