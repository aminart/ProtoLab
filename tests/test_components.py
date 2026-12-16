"""Components: the variant of each state found by its name, set once for every instance; the
look changed in ProtoLab and listed to be reported in Figma; molecules made of atoms."""
from conftest import FIXTURES
from components import ComponentError, auto_states, catalog, detect_kind, figma_report, model_components, update

import pytest


def node(nid, name, key=None, props=None, children=None, role=None, style=None):
    out = {"id": nid, "name": name, "type": "box", "style": style or {}, "children": children or []}
    if key:
        out["component"] = {"key": key + "-k", "name": name, "set": name, "setKey": key, "props": props or {}}
    if role:
        out["role"] = role
    return out


def text(nid, name, value):
    return {"id": nid, "name": name, "type": "text", "style": {"color": "#101828"}, "text": value}


BUTTON = [{"name": f"State={state}", "props": {"State": state, "Size": size}, "tree": node("b", "Button", style={"backgroundColor": colour})}
          for state, colour in (("Default", "#1D4ED8"), ("Hover", "#1E40AF"), ("Pressed", "#1E3A8A"), ("Disabled", "#E5E7EB")) for size in ("M", "S")]


def demo_model():
    button = node("1", "Button", "set-button", {"State": "Default", "Size": "M"}, [text("1t", "Label", "Envoyer")], role="button",
                  style={"backgroundColor": "#1D4ED8", "borderRadius": "8px"})
    card = node("2", "Carte demande", "set-card", {"Type": "Simple"}, [text("2t", "Titre", "Achat"), dict(button, id="3")])
    return {"screens": [{"id": "s1", "root": node("r", "Écran", children=[button, card])}],
            "variants": {"set-button": BUTTON, "set-card": [{"name": "Type=Simple", "props": {"Type": "Simple"}, "tree": card}]}}


def test_kinds_and_states_found_by_name():
    assert detect_kind("Button / Primary", set()) == "button"
    assert detect_kind("Toggle", {"checkbox"}) == "toggle"
    assert detect_kind("Search field", {"input"}) == "input"
    assert detect_kind("Hero illustration", set()) == "custom"
    states = auto_states(BUTTON, {"State": "Default", "Size": "M"}, ["rest", "hover", "pressed", "disabled", "loading"])
    assert states["hover"] == {"State": "Hover", "Size": "M"} and states["pressed"] == {"State": "Pressed", "Size": "M"}
    assert states["disabled"] == {"State": "Disabled", "Size": "M"} and states["loading"] is None


def test_molecules_and_atoms():
    items = {item["key"]: item for item in catalog(demo_model(), {})}
    assert items["set-button"]["level"] == "atom" and items["set-button"]["count"] == 2
    assert items["set-button"]["inside"] == ["Carte demande"]
    assert items["set-card"]["level"] == "molecule" and items["set-card"]["parts"] == ["Button"]
    assert items["set-card"]["kind"] == "card"
    assert [row["id"] for row in items["set-button"]["states"]] == ["rest", "hover", "pressed", "focus", "disabled", "loading"]
    assert items["set-button"]["missing_states"] == ["Focus", "Chargement"]
    assert {layer["path"] for layer in items["set-button"]["layers"]} == {"", "/Label"}


def test_changes_states_look_and_report():
    saved = {}
    saved["set-button"] = update(saved, "set-button", {"states": {"focus": {"props": {"State": "Hover", "Size": "M"}}}, "animation": "dynamic"})
    saved["set-button"] = update(saved, "set-button", {"states": {"rest": {"style": {"": {"borderRadius": "12px"}, "/Label": {"fontWeight": "700"}}}}})
    with pytest.raises(ComponentError):
        update(saved, "set-button", {"states": {"rest": {"style": {"": {"position": "absolute"}}}}})
    with pytest.raises(ComponentError):
        update(saved, "set-button", {"states": {"rest": {"style": {"": {"backgroundColor": "url(javascript:x)"}}}}})
    items = {item["key"]: item for item in catalog(demo_model(), saved)}
    button = items["set-button"]
    focus = next(row for row in button["states"] if row["id"] == "focus")
    assert focus["props"] == {"State": "Hover", "Size": "M"} and not focus["auto"]
    assert button["overrides"] == 2
    report = figma_report(button)
    assert "Repos · Button · Arrondi : 8px → 12px" in report and "Repos · Label · Graisse : — → 700" in report
    components = model_components(list(items.values()))
    assert components["set-button"]["animation"] == "dynamic"
    assert components["set-button"]["states"]["rest"]["style"][""] == {"borderRadius": "12px"}
    # A custom state with its trigger.
    saved["set-card"] = update(saved, "set-card", {"kind": "custom", "custom_states": [{"name": "Dépliée", "trigger": "click"}],
                                                   "states": {"c_depliee": {"props": {"Type": "Simple"}}}})
    items = {item["key"]: item for item in catalog(demo_model(), saved)}
    assert model_components(list(items.values()))["set-card"]["click"] == "c_depliee"


def test_components_route(client, mockup):
    import json

    client.post("/api/libraries/global", files=[("files", ("ds.json", (FIXTURES / "global_components.json").read_bytes()))])
    try:
        pid = client.post("/api/projects", json={"name": "C"}).json()["id"]
        client.post(f"/api/projects/{pid}/figma", files=[("files", ("m.json", json.dumps(mockup).encode()))])
        items = {item["key"]: item for item in client.get(f"/api/projects/{pid}/components").json()["items"]}
        field = items["set-input"]
        assert field["kind"] == "input" and field["has_library"]
        error = next(row for row in field["states"] if row["id"] == "error")
        assert error["props"] == {"State": "Error"} and error["auto"]
        body = client.patch(f"/api/projects/{pid}/components/set-input", json={"states": {"rest": {"style": {"": {"borderRadius": "4px"}}}}})
        assert body.status_code == 200
        field = next(item for item in body.json()["items"] if item["key"] == "set-input")
        assert field["overrides"] == 1 and "Arrondi" in field["report"]
        model = client.get(f"/api/projects/{pid}/prototype").json()
        assert model["components"]["set-input"]["states"]["rest"]["style"] == {"": {"borderRadius": "4px"}}
        # Back to Figma.
        body = client.patch(f"/api/projects/{pid}/components/set-input", json={"reset": True}).json()
        assert next(item for item in body["items"] if item["key"] == "set-input")["overrides"] == 0
        assert client.patch(f"/api/projects/{pid}/components/set-input", json={"kind": "rocket"}).status_code == 422
    finally:
        client.delete("/api/libraries/global")


def test_library_components_set_before_a_screen_uses_them(client, mockup):
    """A component of the library not used yet is listed; set in advance, its setting applies as
    soon as a screen that uses it is imported."""
    import json

    from library_reader import read_library  # noqa: F401 - the route reads the file

    client.post("/api/libraries/global", files=[("files", ("ds.json", (FIXTURES / "global_components.json").read_bytes()))])
    try:
        pid = client.post("/api/projects", json={"name": "Avant"}).json()["id"]
        items = {item["key"]: item for item in client.get(f"/api/projects/{pid}/components").json()["items"]}
        field = items["set-input"]
        assert field["used"] is False and field["count"] == 0 and field["kind"] == "input"
        assert {tuple(v["props"].items()) for v in field["library_variants"]} == {(("State", "Default"),), (("State", "Error"),)}
        assert next(row for row in field["states"] if row["id"] == "error")["props"] == {"State": "Error"}
        client.patch(f"/api/projects/{pid}/components/set-input", json={"animation": "dynamic", "states": {"rest": {"style": {"": {"borderRadius": "10px"}}}}})

        client.post(f"/api/projects/{pid}/figma", files=[("files", ("m.json", json.dumps(mockup).encode()))])
        field = next(item for item in client.get(f"/api/projects/{pid}/components").json()["items"] if item["key"] == "set-input")
        assert field["used"] is True and field["count"] > 0 and "library_variants" not in field
        assert field["animation"] == "dynamic" and field["overrides"] == 1
        model = client.get(f"/api/projects/{pid}/prototype").json()
        assert model["components"]["set-input"]["states"]["rest"]["style"] == {"": {"borderRadius": "10px"}}
    finally:
        client.delete("/api/libraries/global")
