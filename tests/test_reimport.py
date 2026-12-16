"""A new Figma export, compared before it is applied."""
import copy
import json


def find(node, node_id):
    if node.get("id") == node_id:
        return node
    for child in node.get("children") or []:
        found = find(child, node_id)
        if found:
            return found


def upload(client, pid, mockup, route="figma"):
    return client.post(f"/api/projects/{pid}/{route}", files=[("files", ("maquette.json", json.dumps(mockup).encode()))])


def test_preview_lists_changes_without_applying(client, mockup):
    pid = client.post("/api/projects", json={"name": "R"}).json()["id"]
    first = client.post(f"/api/projects/{pid}/figma/preview", files=[("files", ("maquette.json", json.dumps(mockup).encode()))]).json()
    assert first["first_import"] is True
    upload(client, pid, mockup)
    login = find(mockup["document"], "1:20")
    text_id = next(child["id"] for child in login["children"] if child.get("characters"))
    client.post(f"/api/projects/{pid}/screens/figma_1_1/behaviors", json={"kind": "actions", "key": "1:20", "value": {"type": "back", "target": None, "entity": None}})
    client.patch(f"/api/projects/{pid}/components/set-button", json={"states": {"rest": {"style": {"": {"borderRadius": "22px"}}}}})

    changed = copy.deepcopy(mockup)
    button = find(changed["document"], "1:20")
    next(child for child in button["children"] if child["id"] == text_id)["characters"] = "Entrer"
    button["cornerRadius"] = 12
    page = next(p for p in changed["document"]["children"] if any(f["id"] == "1:1" for f in p["children"]))
    page["children"] = [frame for frame in page["children"] if frame["id"] != "1:4"]
    extra = copy.deepcopy(next(f for f in page["children"] if f["id"] == "1:3"))
    extra["id"], extra["name"] = "1:9", "Historique"
    for node in [extra]:
        def reid(n, p):
            for i, c in enumerate(n.get("children", [])):
                c["id"] = f"{p}/{i}"
                reid(c, c["id"])
        reid(node, node["id"])
    page["children"].append(extra)

    diff = upload(client, pid, changed, "figma/preview").json()
    assert [item["name"] for item in diff["added"]] == ["Historique"]
    assert [item["name"] for item in diff["removed"]] == ["Bandeau d'aide"]
    login_change = next(item for item in diff["modified"] if item["frame"] == "1:1")
    assert any("Entrer" in line for line in login_change["lines"])
    assert any("s’appelle désormais « Entrer »" in line for line in login_change["lines"])
    assert diff["kept"] >= 1
    assert diff["conflicts"] and diff["conflicts"][0]["prop"] == "borderRadius" and diff["conflicts"][0]["mine"] == "22px"
    assert diff["conflicts"][0]["after"] == "12px"
    # Nothing applied yet.
    model = client.get(f"/api/projects/{pid}/prototype").json()
    assert "Historique" not in {s["name"] for s in model["screens"]}
