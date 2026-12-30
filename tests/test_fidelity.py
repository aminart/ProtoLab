"""Fidelity: images, styled runs of text, scroll and fixed layers, overlays, transitions, interactive
components (change to another variant), and renders of the frames for the comparison."""
import base64
import io
import json
import zipfile

from figma_reader import Converter, convert_screen, iter_nodes, list_pages, load_figma

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")


def box(x, y, w, h):
    return {"x": x, "y": y, "width": w, "height": h}


def text(node_id, characters, **extra):
    return {"id": node_id, "name": node_id, "type": "TEXT", "characters": characters, "absoluteBoundingBox": box(0, 0, 200, 20),
            "style": {"fontFamily": "Inter", "fontSize": 15, "fontWeight": 400}, "fills": [{"type": "SOLID", "color": {"r": 0, "g": 0, "b": 0}}], **extra}


def screen_file():
    header = {"id": "2:1", "name": "Header", "type": "FRAME", "absoluteBoundingBox": box(0, 0, 390, 60), "isFixed": True, "children": []}
    carousel = {"id": "2:2", "name": "Carrousel", "type": "FRAME", "layoutMode": "HORIZONTAL", "overflowDirection": "HORIZONTAL_SCROLLING",
                "absoluteBoundingBox": box(0, 60, 390, 120), "children": [
                    {"id": "2:3", "name": "Carte", "type": "FRAME", "absoluteBoundingBox": box(0, 60, 300, 120), "children": []}]}
    photo = {"id": "2:4", "name": "Photo", "type": "RECTANGLE", "absoluteBoundingBox": box(0, 180, 390, 200),
             "fills": [{"type": "IMAGE", "imageRef": "f00d", "scaleMode": "FIT"}]}
    rich = text("2:5", "Lire les conditions", characterStyleOverrides=[0, 0, 0, 0, 0, 1, 1, 1], styleOverrideTable={
        "1": {"fontWeight": 700, "textDecoration": "UNDERLINE", "fills": [{"type": "SOLID", "color": {"r": 0, "g": 0, "b": 1}}]}})
    toggle = {"id": "2:6", "name": "Accordéon", "type": "INSTANCE", "componentId": "c:closed", "absoluteBoundingBox": box(0, 400, 390, 48), "children": [],
              "interactions": [{"trigger": {"type": "ON_CLICK"}, "actions": [{"type": "NODE", "destinationId": "c:open", "navigation": "CHANGE_TO"}]},
                               {"trigger": {"type": "ON_HOVER"}, "actions": [{"type": "NODE", "destinationId": "c:hover", "navigation": "CHANGE_TO"}]}]}
    go = {"id": "2:7", "name": "Bouton", "type": "FRAME", "absoluteBoundingBox": box(0, 460, 120, 44), "children": [text("2:8", "Ouvrir")],
          "interactions": [{"trigger": {"type": "ON_CLICK"}, "actions": [{"type": "NODE", "destinationId": "3:1", "navigation": "OVERLAY",
                                                                          "transition": {"type": "MOVE_IN", "direction": "TOP", "duration": 0.25}}]}]}
    main = {"id": "1:1", "name": "Accueil", "type": "FRAME", "layoutMode": "VERTICAL", "overflowDirection": "VERTICAL_SCROLLING",
            "absoluteBoundingBox": box(0, 0, 390, 844), "children": [header, carousel, photo, rich, toggle, go]}
    modal = {"id": "3:1", "name": "Confirmer", "type": "FRAME", "absoluteBoundingBox": box(500, 0, 320, 200), "children": [],
             "overlayPositionType": "BOTTOM_CENTER", "overlayBackground": {"type": "SOLID_COLOR", "color": {"r": 0, "g": 0, "b": 0, "a": 0.4}},
             "overlayBackgroundInteraction": "CLOSE_ON_CLICK_OUTSIDE"}
    return {
        "name": "Fidélité",
        "document": {"id": "0:0", "type": "DOCUMENT", "children": [{"id": "0:1", "name": "Prototype", "type": "CANVAS", "children": [main, modal]}]},
        "components": {"c:closed": {"key": "k1", "name": "Open=False", "componentSetId": "cs"}, "c:open": {"key": "k2", "name": "Open=True", "componentSetId": "cs"},
                       "c:hover": {"key": "k3", "name": "Open=False, State=Hover", "componentSetId": "cs"}},
        "componentSets": {"cs": {"key": "set-acc", "name": "Accordéon"}},
    }


def convert(payload):
    figma = load_figma(payload)
    converter = Converter(figma)
    frames = {str(frame["id"]): frame for frame in list_pages(figma)[0]["_frames"]}
    return {frame_id: convert_screen(converter, frame) for frame_id, frame in frames.items()}


def find(root, node_id):
    return next(node for node in iter_nodes(root) if node["id"] == node_id)


def test_converter_keeps_what_makes_the_mockup_faithful():
    roots = convert(screen_file())
    root = roots["1:1"]
    assert root["scroll"] == "vertical"
    assert find(root, "2:1")["fixed"] == {"left": "0px", "top": "0px", "width": "390px", "height": "60px"}
    carousel = find(root, "2:2")
    assert carousel["style"]["overflowX"] == "auto" and find(root, "2:3")["style"]["flexShrink"] == "0"
    assert find(root, "2:4")["image"] == {"ref": "f00d", "scale": "contain"}
    spans = find(root, "2:5")["spans"]
    assert [span["text"] for span in spans] == ["Lire ", "les", " conditions"] and spans[0].get("style") is None
    assert spans[1]["style"] == {"color": "#0000FF", "fontWeight": "700", "textDecoration": "underline"}
    assert "".join(span["text"] for span in spans) == "Lire les conditions"
    assert find(root, "2:6")["change"] == {"click": {"Open": "True"}, "hover": {"Open": "False", "State": "Hover"}}
    nav = find(root, "2:7")["nav"]
    assert nav["overlay"] is True and nav["transition"] == {"type": "MOVE_IN", "direction": "TOP", "duration": 250}
    assert roots["3:1"]["overlay"] == {"position": "BOTTOM_CENTER", "background": "rgba(0, 0, 0, 0.4)", "close_outside": True}


def make_project(client, payload):
    pid = client.post("/api/projects", json={"name": "Fidélité"}).json()["id"]
    assert client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(payload).encode()))]).status_code == 200
    return pid


def test_images_and_renders_reach_the_model_and_the_export(client):
    pid = make_project(client, screen_file())
    overview = client.get(f"/api/projects/{pid}").json()
    assert overview["images"]["missing"] == ["f00d"]
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as zipped:
        zipped.writestr("images/f00d.png", PNG)
        zipped.writestr("rendus/1-1.png", PNG)
        zipped.writestr("Confirmer.png", PNG)
        zipped.writestr("notes.txt", b"x")
    body = client.post(f"/api/projects/{pid}/images", files=[("files", ("images.zip", archive.getvalue()))]).json()
    assert body["imported"] == 3 and body["import_errors"][0]["file"] == "notes.txt"
    assert body["images"] == {"fills": 1, "renders": 2, "used": 1, "missing": [], "missing_count": 0}
    model = client.get(f"/api/projects/{pid}/prototype").json()
    url = model["images"]["f00d"]
    assert client.get(url).content == PNG
    screens = {screen["id"]: screen for screen in model["screens"]}
    assert all(screen["reference"] for screen in screens.values())
    assert client.get(f"/api/projects/{pid}/images/..%2Fproject.json").status_code == 404
    import prototype_api  # the export puts the images inside the file (the player bundle is not needed here)

    embedded = prototype_api._embed_images(pid, model)
    assert embedded["images"]["f00d"].startswith("data:image/png;base64,")
    assert all(screen["reference"] is None for screen in embedded["screens"])
    assert client.delete(f"/api/projects/{pid}/images").json()["images"]["fills"] == 0


def test_images_joined_to_the_figma_export_by_the_script(client):
    payload = screen_file()
    payload["images"] = {"f00d": "data:image/png;base64," + base64.b64encode(PNG).decode()}
    payload["renders"] = {"1:1": "data:image/png;base64," + base64.b64encode(PNG).decode()}
    pid = make_project(client, payload)
    assert client.get(f"/api/projects/{pid}").json()["images"]["fills"] == 1
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert "f00d" in model["images"]
    assert [s["reference"] is not None for s in model["screens"]].count(True) == 1


def test_model_describes_the_differences_with_the_figma_render(client, fake_llm, monkeypatch):
    payload = screen_file()
    payload["renders"] = {"1:1": "data:image/png;base64," + base64.b64encode(PNG).decode()}
    pid = make_project(client, payload)
    capture = "data:image/jpeg;base64,AAAA"
    monkeypatch.setenv("CUSTOM_VISION", "0")
    assert client.post(f"/api/projects/{pid}/screens/figma_1_1/fidelity", json={"image": capture}).status_code == 400
    monkeypatch.setenv("CUSTOM_VISION", "1")
    fake_llm.queue({"differences": [{"zone": "En-tête", "description": "Le titre est plus petit.", "importance": "grave"}, {"zone": "x"}]})
    body = client.post(f"/api/projects/{pid}/screens/figma_1_1/fidelity", json={"image": capture}).json()
    assert body["differences"] == [{"zone": "En-tête", "description": "Le titre est plus petit.", "importance": "moyenne"}]
    content = fake_llm.calls[-1]["messages"][1]["content"]
    assert content[1]["image_url"]["url"].startswith("data:image/png") and content[2]["image_url"]["url"] == capture
    assert client.post(f"/api/projects/{pid}/screens/figma_3_1/fidelity", json={"image": capture}).status_code == 404


def test_chat_can_make_a_component_switch_variant():
    from ai_enrichment import clean_behaviors

    root = convert(screen_file())["1:1"]
    raw = {"actions": [{"node": "2:6", "type": "toggle", "props": {"Open": "True", "Inconnue": "x"}},
                       {"node": "2:7", "type": "select", "props": {"Open": "True"}}]}
    cleaned, dropped = clean_behaviors(raw, root, [], set())
    assert cleaned["actions"] == {"2:6": {"type": "toggle", "target": None, "entity": None, "props": {"Open": "True"}}}
    assert len(dropped) == 1
