"""A request to the AI is followed while the model works: what it does, whether the service is there, and how to stop it."""
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

import ai_activity
import settings_store
from conftest import import_export

NAME = "demande-0001"


@pytest.fixture
def model(monkeypatch):
    """A streaming service: `script` lists what it sends, a number being a pause; `cut` is set when it is hung up on."""
    state = {"script": [], "asked": 0, "cut": threading.Event(), "models": 200}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(state["models"])
            self.end_headers()

        def do_POST(self):
            state["asked"] += 1
            self.rfile.read(int(self.headers["Content-Length"]))
            started = False
            for item in [*state["script"], {"finish_reason": "stop"}]:
                if isinstance(item, (int, float)):
                    self.connection.settimeout(item)
                    try:
                        if self.connection.recv(1) == b"":
                            state["cut"].set()
                            return
                    except TimeoutError:
                        pass
                    continue
                if not started:
                    self.send_response(200)
                    self.send_header("Content-Type", "text/event-stream")
                    self.end_headers()
                    started = True
                reason = item.pop("finish_reason", None) if "finish_reason" in item else None
                chunk = {"id": "x", "object": "chat.completion.chunk", "created": 0, "model": "m", "choices": [{"index": 0, "delta": item, "finish_reason": reason}]}
                self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
            self.wfile.write(b"data: [DONE]\n\n")

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    settings_store.clear_settings()
    settings_store.save_settings(f"http://127.0.0.1:{server.server_port}/v1", None, "gemma4:26b", 30, kind="local")
    state["server"] = server
    yield state
    server.shutdown()
    server.server_close()
    settings_store.clear_settings()


@pytest.fixture
def ask(client, mockup):
    """Sends a request to the chat of the first screen, in the background; `wait` gives its answer."""
    project = import_export(client, mockup)
    screen = client.get(f"/api/projects/{project}/prototype").json()["screens"][0]["id"]

    def start(message="Rends cet écran interactif"):
        answer = {}
        thread = threading.Thread(target=lambda: answer.update(response=client.post(
            f"/api/projects/{project}/screens/{screen}/chat", json={"message": message}, headers={"X-AI-Request": NAME})))
        thread.start()

        def wait():
            thread.join(10)
            return answer["response"]
        return wait
    start.project = project
    return start


def until(client, test, seconds=5.0):
    limit = time.monotonic() + seconds
    while time.monotonic() < limit:
        response = client.get(f"/api/ai/activity/{NAME}")
        if response.json() and test(response.json()):
            return response.json()
        time.sleep(0.02)
    raise AssertionError("never seen")


def test_the_phases_are_told(client, model, ask):
    model["script"] = [0.3, {"reasoning": "Je regarde l’écran"}, 0.3, {"content": '{"reply": "Voilà", '}, 0.3, {"content": '"changes": []}'}]
    wait = ask()
    assert until(client, lambda seen: seen["phase"] == "wait")["model"] == "gemma4:26b"
    assert until(client, lambda seen: seen["phase"] == "think")["received"] == 18
    assert until(client, lambda seen: seen["phase"] == "write")["attempt"] == 1
    assert wait().status_code == 200
    assert client.get(f"/api/ai/activity/{NAME}").json() is None


@pytest.mark.parametrize("script", [[20], [{"reasoning": "Hmm"}, 20]], ids=["silent", "thinking"])
def test_stopping_hangs_up_on_the_model(client, model, ask, script):
    model["script"] = script
    wait = ask()
    until(client, lambda seen: seen["phase"] == ("wait" if script == [20] else "think") and model["asked"])
    started = time.monotonic()
    assert client.post(f"/api/ai/activity/{NAME}/stop").json() == {"ok": True}
    response = wait()
    assert response.status_code == 499 and "arrêtée" in response.json()["detail"]
    assert model["cut"].wait(2) and time.monotonic() - started < 3
    assert model["asked"] == 1


def test_a_slow_model_is_told_from_a_dead_service(client, model, ask, monkeypatch):
    monkeypatch.setattr(ai_activity, "SILENCE_SECONDS", 0.1)
    monkeypatch.setattr(ai_activity, "PROBE_EVERY_SECONDS", 0.1)
    model["script"] = [20]
    wait = ask()
    until(client, lambda seen: seen["alive"] is True)
    # Even a refusal proves that the service is there.
    model["models"] = 404
    time.sleep(0.2)
    assert until(client, lambda seen: seen["alive"] is not None)["alive"] is True
    monkeypatch.setattr("openai_client.service_answers", lambda timeout: False)
    until(client, lambda seen: seen["alive"] is False)
    client.post(f"/api/ai/activity/{NAME}/stop")
    wait()


def test_a_long_answer_is_not_a_timeout_but_silence_is(client, model, ask, monkeypatch):
    monkeypatch.setenv("CUSTOM_TIMEOUT_SECONDS", "0.6")
    model["script"] = [step for _ in range(5) for step in ({"reasoning": "encore "}, 0.3)] + [{"content": '{"reply": "Voilà", "changes": []}'}]
    assert ask()().status_code == 200
    model.update(script=[20], asked=0)
    response = ask()()
    assert response.status_code == 504 and "aucun signe" in response.json()["detail"]
    # Not asked again: the wait would start over.
    assert model["asked"] == 1


def test_a_service_that_is_off_is_named(client, model, ask):
    model["server"].shutdown()
    model["server"].server_close()
    response = ask()()
    assert response.status_code == 502 and "Ollama" in response.json()["detail"]


def test_the_project_stays_editable_while_a_component_is_written(client, model, ask):
    model["script"] = [20]
    writing = threading.Thread(target=lambda: client.post(f"/api/projects/{ask.project}/react/write", json={"text": "Un curseur"}, headers={"X-AI-Request": NAME}))
    writing.start()
    until(client, lambda seen: seen["phase"] == "wait")
    started = time.monotonic()
    assert client.patch(f"/api/projects/{ask.project}", json={"name": "Autre"}).status_code == 200
    assert time.monotonic() - started < 3
    client.post(f"/api/ai/activity/{NAME}/stop")
    writing.join(5)
