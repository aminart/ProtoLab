"""Local or company AI: only the address is required, and a local model gets no key, certificate nor proxy."""
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

import settings_store
from openai_client import get_openai_client


@pytest.fixture(autouse=True)
def clean_settings():
    settings_store.clear_settings()
    yield
    settings_store.clear_settings()


@pytest.fixture
def service():
    """A small OpenAI-compatible server; `status` is the code it answers with."""
    state = {"status": 200, "keys": []}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"]))
            state["keys"].append(self.headers.get("Authorization"))
            message = {"role": "assistant", "content": '{"ok": true}'}
            body = {"id": "x", "object": "chat.completion", "created": 0, "model": "m", "choices": [{"index": 0, "finish_reason": "stop", "message": message}]}
            data = json.dumps(body if state["status"] == 200 else {"error": {"message": "refus"}}).encode()
            self.send_response(state["status"])
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    state["url"] = f"http://127.0.0.1:{server.server_port}/v1"
    yield state
    server.shutdown()
    server.server_close()


def body(service, kind, **extra):
    return {"kind": kind, "api_base": service["url"], "model": "m", "timeout": 30, **extra}


def test_only_the_address_is_required(client):
    assert client.get("/api/settings").json()["missing"] == ["URL du service"]
    for kind in ("local", "enterprise"):
        saved = client.put("/api/settings", json={"kind": kind, "api_base": "http://localhost:11434/v1", "model": "m", "timeout": 30}).json()
        assert saved["configured"] and saved["kind"] == kind
    assert client.put("/api/settings", json={"kind": "autre", "api_base": "x"}).status_code == 422


@pytest.mark.parametrize("kind", ["local", "enterprise"])
def test_connection_without_key(client, service, kind):
    result = client.post("/api/settings/test", json=body(service, kind)).json()
    assert result["ok"], result
    assert all(check["ok"] for check in result["checks"])


def test_local_skips_the_proxy_and_the_stored_key(client, service, monkeypatch):
    client.put("/api/settings", json=body(service, "enterprise", api_key="sk-entreprise"))
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:9")
    monkeypatch.setenv("NO_PROXY", "")
    monkeypatch.setenv("no_proxy", "")
    monkeypatch.setenv("http_proxy", "http://127.0.0.1:9")
    saved = client.put("/api/settings", json=body(service, "local")).json()
    assert saved["has_api_key"]  # kept for a return to the company service
    get_openai_client().chat.completions.create(model="m", messages=[{"role": "user", "content": "x"}])
    assert service["keys"] and "sk-entreprise" not in "".join(service["keys"])


def test_the_failure_says_what_is_needed(client, service):
    service["status"] = 401
    refused = client.post("/api/settings/test", json=body(service, "enterprise")).json()
    assert refused["field"] == "api_key" and "demandée" in refused["title"]
    assert "IA d’entreprise" in client.post("/api/settings/test", json=body(service, "local")).json()["message"]
    down = client.post("/api/settings/test", json={"kind": "local", "api_base": "http://127.0.0.1:9/v1", "model": "m", "timeout": 30}).json()
    assert "Ollama" in down["message"]


def test_a_test_of_the_other_kind_is_forgotten(client, service):
    client.post("/api/settings/test", json=body(service, "local"))
    assert client.put("/api/settings", json=body(service, "local")).json()["last_test"]["ok"]
    assert client.put("/api/settings", json=body(service, "enterprise")).json()["last_test"] is None


def test_env_file_decides_the_kind(monkeypatch):
    settings_store.save_settings("http://localhost/v1", None, "m", 30, kind="local")
    assert settings_store.get_effective_settings().is_local
    monkeypatch.setenv("CUSTOM_API_KEY", "x")
    effective = settings_store.get_effective_settings()
    assert effective.kind == "enterprise" and "kind" in effective.env_fields
    monkeypatch.setenv("CUSTOM_AI_KIND", "local")
    assert settings_store.get_effective_settings().is_local


def test_certificate_can_be_removed(client):
    settings_store.certificate_path().parent.mkdir(parents=True, exist_ok=True)
    settings_store.certificate_path().write_text("x")
    settings_store._write_saved({"api_base": "https://llm/v1", "certificate": {"name": "ca.crt"}})
    assert client.get("/api/settings").json()["certificate"]
    saved = client.delete("/api/settings/certificate").json()
    assert saved["certificate"] is None and saved["api_base"] == "https://llm/v1"
    assert not settings_store.certificate_path().exists()


def thinking_model(reasoning, prompt_tokens=None):
    """Stands for the client of a model that spends `reasoning` tokens before it answers."""
    from types import SimpleNamespace as NS

    def create(**request):
        prompt = request["messages"][0]["content"]
        cut = request["max_tokens"] <= reasoning
        text = "" if cut else "Rouge" if isinstance(prompt, list) else '{"ok": true}'
        usage = NS(prompt_tokens=prompt_tokens or max(1, len(prompt) // 4))
        return NS(choices=[NS(message=NS(content=text), finish_reason="length" if cut else "stop")], usage=usage)

    return NS(chat=NS(completions=NS(create=create)))


def test_a_model_that_reasons_passes_the_checks():
    import settings_api

    for probe in (settings_api._probe_json_mode, settings_api._probe_vision, settings_api._probe_prompt_size):
        assert probe(thinking_model(300), "gemma4:26b")["ok"], probe
    for probe in (settings_api._probe_json_mode, settings_api._probe_vision):
        check = probe(thinking_model(10**6), "gemma4:26b")
        assert not check["ok"] and "Non vérifié" in check["message"]


def test_a_prompt_cut_silently_is_reported():
    import settings_api

    check = settings_api._probe_prompt_size(thinking_model(0, prompt_tokens=4095), "gemma4:26b")
    assert not check["ok"] and "longueur de contexte" in check["message"]
