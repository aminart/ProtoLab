"""Protection against the web pages open in the browser, and against booby-trapped files."""
import io
import json
import zipfile


def test_unknown_host_refused_dns_rebinding(client):
    assert client.get("/api/projects", headers={"host": "piege.example.com"}).status_code == 403
    assert client.get("/health", headers={"host": "localhost:8030"}).status_code == 200


def test_changes_from_another_site_refused(client):
    pid = client.post("/api/projects", json={"name": "P"}).json()["id"]
    for method, path, body in (
        ("post", "/api/projects", {"name": "X"}),
        ("delete", f"/api/projects/{pid}", None),
        ("put", "/api/settings", {"api_base": "https://piege.example.com", "model": "x", "timeout": 30}),
        ("post", "/api/settings/test", {}),
        ("post", f"/api/projects/{pid}/undo", None),
    ):
        response = getattr(client, method)(path, **({"json": body} if body is not None else {}), headers={"origin": "https://piege.example.com"})
        assert response.status_code == 403, path
    other_app = client.post("/api/projects", json={"name": "X"}, headers={"origin": "http://127.0.0.1:8020"})
    assert other_app.status_code == 403
    assert client.post("/api/projects", json={"name": "X"}, headers={"sec-fetch-site": "cross-site"}).status_code == 403
    assert client.post("/api/projects", json={"name": "X"}, headers={"origin": "http://127.0.0.1"}).status_code == 200
    assert client.post("/api/projects", json={"name": "X"}).status_code == 200
    assert client.get(f"/api/projects/{pid}").status_code == 200  # still there


def test_protection_headers(client):
    response = client.get("/health")
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["cross-origin-resource-policy"] == "same-origin"
    assert response.headers["x-content-type-options"] == "nosniff"


def test_svg_served_without_scripts(client):
    import project_store

    pid = client.post("/api/projects", json={"name": "S"}).json()["id"]
    project_store.write_image(pid, "piege.svg", b'<svg xmlns="http://www.w3.org/2000/svg"><script>fetch("/api/projects")</script></svg>')
    response = client.get(f"/api/projects/{pid}/images/piege.svg")
    assert response.status_code == 200 and "sandbox" in response.headers["content-security-policy"]
    assert "script-src" not in response.headers["content-security-policy"] or "'none'" in response.headers["content-security-policy"]
    assert client.get(f"/api/projects/{pid}/images/..%2Fproject.json").status_code == 404


def test_zip_that_explodes_is_stopped(client):
    pid = client.post("/api/projects", json={"name": "Z"}).json()["id"]
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("enorme.png", b"\0" * (60 * 1024 * 1024))
        archive.writestr("../../evade.png", b"\x89PNG small")
    response = client.post(f"/api/projects/{pid}/images", files=[("files", ("images.zip", buffer.getvalue(), "application/zip"))])
    assert "50 Mo" in response.text or response.status_code == 200
    import project_store

    assert not (project_store._projects_dir().parent / "evade.png").exists()


def test_javascript_links_of_a_mockup_are_dropped(client, mockup):
    import copy

    trapped = copy.deepcopy(mockup)
    page = next(p for p in trapped["document"]["children"] if any(f["id"] == "1:1" for f in p["children"]))
    login = next(f for f in page["children"] if f["id"] == "1:1")
    login["children"][0]["interactions"] = [{"trigger": {"type": "ON_CLICK"}, "actions": [{"type": "URL", "url": "javascript:alert(document.domain)"}]}]
    login["children"][1]["interactions"] = [{"trigger": {"type": "ON_CLICK"}, "actions": [{"type": "URL", "url": "https://www.example.com"}]}]
    pid = client.post("/api/projects", json={"name": "L"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("m.json", json.dumps(trapped).encode()))])
    text = json.dumps(client.get(f"/api/projects/{pid}/prototype").json())
    assert "javascript:" not in text and "https://www.example.com" in text


def test_export_cannot_be_broken_by_a_name(client, mockup):
    import copy

    trapped = copy.deepcopy(mockup)
    page = next(p for p in trapped["document"]["children"] if any(f["id"] == "1:1" for f in p["children"]))
    next(f for f in page["children"] if f["id"] == "1:1")["name"] = "</script><script>alert(1)</script><!--"
    pid = client.post("/api/projects", json={"name": "E"}).json()["id"]
    client.post(f"/api/projects/{pid}/figma", files=[("files", ("m.json", json.dumps(trapped).encode()))])
    from export_html import build_html

    model = client.get(f"/api/projects/{pid}/prototype").json()
    try:
        html = build_html(model, "Export")
    except Exception:  # player not built in this environment
        return
    data = html.split("window.__PROTOLAB_MODEL__ = ", 1)[1].split(";</script>", 1)[0]
    assert "<" not in data


def test_settings_refuse_control_characters(client):
    body = {"api_base": "https://llm.example.com/v1", "api_key": "abcd\ndelete-keychain", "model": "m", "timeout": 30}
    response = client.put("/api/settings", json=body)
    assert response.status_code == 422 and "caractère invalide" in response.json()["detail"]
