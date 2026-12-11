"""The Figma export script: through a proxy, the screens, their images and their renders in one
file that ProtoLab reads. A local server plays the proxy and the Figma API."""
import base64
import importlib.util
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "export_figma.py"
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")


def load_script():
    spec = importlib.util.spec_from_file_location("export_figma", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def frame(node_id, name, image=False):
    fills = [{"type": "IMAGE", "imageRef": "abc", "scaleMode": "FILL"}] if image else [{"type": "SOLID", "color": {"r": 1, "g": 1, "b": 1}}]
    return {"id": node_id, "name": name, "type": "FRAME", "absoluteBoundingBox": {"x": 0, "y": 0, "width": 390, "height": 844},
            "children": [{"id": node_id + "1", "name": "Photo", "type": "RECTANGLE", "fills": fills,
                          "absoluteBoundingBox": {"x": 0, "y": 0, "width": 100, "height": 100}}]}


class FakeFigma(BaseHTTPRequestHandler):
    seen: list = []

    def log_message(self, *args):
        pass

    def do_GET(self):
        url = urlparse(self.path)  # absolute form: the client talks to us as a proxy
        query = parse_qs(url.query)
        FakeFigma.seen.append((url.netloc, url.path, self.headers.get("X-Figma-Token")))
        if url.path.startswith("/s3/"):
            return self.reply(PNG, "image/png")
        routes = {
            "/v1/me": {"handle": "albane"},
            "/v1/files/AbCdEf123456": {"name": "Portail", "document": {"children": [{"id": "0:1", "name": "Brouillons"}, {"id": "0:2", "name": "🟢 Prototype"}]}},
            "/v1/files/AbCdEf123456/nodes": {"name": "Portail", "nodes": {"0:2": {"document": {"id": "0:2", "type": "CANVAS", "name": "Prototype",
                                             "children": [frame("1:1", "Accueil", image=True), frame("1:2", "Profil")]}, "components": {}, "componentSets": {}}}},
            "/v1/files/AbCdEf123456/images": {"meta": {"images": {"abc": "http://figma-s3.local/s3/abc.png"}}},
            "/v1/images/AbCdEf123456": {"images": {node_id: f"http://figma-s3.local/s3/{node_id}.png" for node_id in (query.get("ids") or [""])[0].split(",")}},
        }
        if url.path == "/v1/files/AbCdEf123456/nodes":
            assert query["geometry"] == ["paths"] and query["ids"] == ["0:2"]
        body = routes.get(url.path)
        if body is None:
            self.send_response(404)
            self.end_headers()
            return
        self.reply(json.dumps(body).encode(), "application/json")

    def reply(self, body, kind):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


import shutil

import pytest


@pytest.mark.parametrize("transport", ["--python", "--curl"])
def test_export_through_the_proxy_then_import(tmp_path, monkeypatch, client, transport):
    if transport == "--curl" and not shutil.which("curl"):
        pytest.skip("curl absent")
    server = HTTPServer(("127.0.0.1", 0), FakeFigma)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    proxy = f"http://127.0.0.1:{server.server_port}"
    script = load_script()
    monkeypatch.setattr(script, "API", "http://api.figma.local/v1")
    monkeypatch.setenv("FIGMA_TOKEN", "figd_test")
    FakeFigma.seen = []
    try:
        assert script.main(["--test", "--proxy", proxy, transport]) == 0
        output = tmp_path / "portail.json"
        code = script.main(["https://www.figma.com/design/AbCdEf123456/Portail?t=x", "--page", "prototype", "--proxy", proxy, "-o", str(output), transport])
        assert code == 0
    finally:
        server.shutdown()
    payload = json.loads(output.read_text(encoding="utf-8"))
    assert payload["images"]["abc"].startswith("data:image/png;base64,")
    assert set(payload["renders"]) == {"1:1", "1:2"}
    # Every request went through the proxy; the token goes to the API only, never to the image storage.
    assert all(host.endswith(".local") for host, _, _ in FakeFigma.seen)
    assert all(token == "figd_test" for host, _, token in FakeFigma.seen if host == "api.figma.local")
    assert all(token is None for host, _, token in FakeFigma.seen if host == "figma-s3.local")

    pid = client.post("/api/projects", json={"name": "Export"}).json()["id"]
    body = client.post(f"/api/projects/{pid}/figma", files=[("files", ("portail.json", output.read_bytes()))]).json()
    assert body["figma"]["frames"] == 2
    assert body["images"] == {"fills": 1, "renders": 2, "used": 1, "missing": [], "missing_count": 0}


def test_links_and_messages():
    script = load_script()
    assert script.parse_link("https://www.figma.com/design/AbCdEf123456/Portail?node-id=12-345&t=1") == ("AbCdEf123456", ["12:345"])
    assert script.parse_link("https://www.figma.com/file/AbCdEf123456/x") == ("AbCdEf123456", [])
    try:
        script.parse_link("pas un lien")
    except script.ExportError as error:
        assert "Lien Figma" in str(error)
    assert "certificat" in str(script.explain(OSError("[SSL: CERTIFICATE_VERIFY_FAILED]"), "u")).lower()
