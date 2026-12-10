"""Vision: an option of the settings. The chat then receives a capture of the screen, and the model
can propose which frame is which planned screen. Without it, nothing changes."""
import json

from conftest import FIXTURES

IMAGE = "data:image/png;base64,iVBORw0KGgo="


def make_project(client, mockup):
    pid = client.post("/api/projects", json={"name": "Portail"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])
    client.post(f"/api/projects/{pid}/mapline", files={"file": ("portail.mapline", (FIXTURES / "projet.mapline").read_bytes())})
    return pid


def set_vision(monkeypatch, on: bool):
    monkeypatch.setenv("CUSTOM_VISION", "1" if on else "0")


def test_vision_setting_is_saved_and_shown(client, monkeypatch):
    monkeypatch.delenv("CUSTOM_VISION", raising=False)
    assert client.get("/api/settings").json()["vision"] is False
    body = client.put("/api/settings", json={"api_base": "http://llm.local/v1", "model": "qwen", "timeout": 60, "vision": True}).json()
    assert body["vision"] is True
    # Saving without the field keeps the choice.
    assert client.put("/api/settings", json={"api_base": "http://llm.local/v1", "model": "qwen", "timeout": 60}).json()["vision"] is True
    assert client.get("/api/health").json()["vision"] is True
    monkeypatch.setenv("CUSTOM_VISION", "non")
    assert client.get("/api/settings").json()["vision"] is False
    client.delete("/api/settings")


def test_chat_joins_the_capture_only_when_the_model_reads_images(client, mockup, fake_llm, monkeypatch):
    pid = make_project(client, mockup)
    url = f"/api/projects/{pid}/screens/ml_new/chat"
    set_vision(monkeypatch, False)
    fake_llm.queue({"reply": "Ok."})
    client.post(url, json={"message": "Que vois-tu ?", "image": IMAGE})
    assert isinstance(fake_llm.calls[-1]["messages"][1]["content"], str)

    set_vision(monkeypatch, True)
    fake_llm.queue({"reply": "Ok."})
    assert client.post(url, json={"message": "Le bouton vert mène à la liste", "image": IMAGE}).status_code == 200
    content = fake_llm.calls[-1]["messages"][1]["content"]
    assert content[0]["type"] == "text" and "capture de l’écran" in content[0]["text"]
    assert content[1] == {"type": "image_url", "image_url": {"url": IMAGE}}
    assert client.post(url, json={"message": "x", "image": "data:text/html;base64,AAAA"}).status_code == 422


def test_model_proposes_frames_for_planned_screens(client, mockup, fake_llm, monkeypatch):
    pid = make_project(client, mockup)
    set_vision(monkeypatch, False)
    fake_llm.queue({"matches": [
        {"frame": "figma_1_2", "screen": "ml_liste", "reason": "Liste de demandes avec montants."},
        {"frame": "figma_1_2", "screen": "ml_detail"},  # same frame twice
        {"frame": "inconnu", "screen": "ml_compte"},
    ]})
    body = client.post(f"/api/projects/{pid}/match", json={}).json()
    assert body["with_images"] is False and body["candidates"] == 2
    assert body["proposals"] == [{"frame": "figma_1_2", "frame_name": "Liste des demandes", "frame_id": "1:2", "screen": "ml_liste",
                                  "screen_name": "Mes demandes", "reason": "Liste de demandes avec montants."}]
    prompt = fake_llm.calls[-1]["messages"][1]["content"]
    assert "Achat de licences" in prompt and "contenu attendu : Les demandes" in prompt and "« Annuler la demande ? »" in prompt

    # With images: one per frame, in the order of the list.
    set_vision(monkeypatch, True)
    fake_llm.queue({"matches": []})
    body = client.post(f"/api/projects/{pid}/match", json={"images": {"figma_1_2": IMAGE, "figma_1_4": IMAGE}}).json()
    assert body["with_images"] is True
    content = fake_llm.calls[-1]["messages"][1]["content"]
    assert "image n° 1" in content[0]["text"] and len(content) == 3

    # Accepting a proposal is choosing the frame of the screen.
    client.put(f"/api/projects/{pid}/screens/ml_liste", json={"frame": "1:2"})
    client.put(f"/api/projects/{pid}/screens/figma_1_4", json={"excluded": True})
    assert client.post(f"/api/projects/{pid}/match", json={}).status_code == 400


def test_vision_probe_reads_the_answer(fake_llm):
    import settings_api

    fake_llm.queue("Rouge.", "Bleu.")
    assert settings_api._probe_vision(fake_llm, "m")["ok"] is True
    assert fake_llm.calls[-1]["messages"][0]["content"][1]["image_url"]["url"].startswith("data:image/png;base64,")
    assert settings_api._probe_vision(fake_llm, "m")["ok"] is False
