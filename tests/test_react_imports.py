"""Components spread over several files: which file an import leads to, what is missing, what a later import adds."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

import export_react
from react_imports import missing, resolve

CASES = json.loads((Path(__file__).parent / "fixtures" / "imports.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["why"])
def test_resolve(case):
    assert resolve(case["from"], case["wanted"], dict.fromkeys(case["files"])) == case["to"]


def _file(path, code="", source=None):
    return {"path": path, "source": source if source is not None else code, "code": code}


def test_a_later_import_completes_the_first(client):
    code = "var a=require('../tokens/colors'),b=require('./data.json'),c=require('dayjs'),d=require('./card.scss'),r=require('react')"
    first = client.post("/api/libraries/react/files", json={"files": [_file("Card.tsx", code, "export function Card() { return null }")]}).json()
    assert [(item["name"], item["kind"], item["from"]) for item in first["missing"]] == [
        ("../tokens/colors", "file", ["Card.tsx"]), ("./data.json", "file", ["Card.tsx"]), ("dayjs", "package", ["Card.tsx"]), ("./card.scss", "style", ["Card.tsx"])]
    second = client.post("/api/libraries/react/files", json={"files": [_file("colors.ts", "1"), _file("data.json", "module.exports={}", "{}")]}).json()
    assert [item["name"] for item in second["missing"]] == ["dayjs", "./card.scss"]
    assert [item["path"] for item in second["files"]] == ["Card.tsx", "colors.ts", "data.json"] and [item["name"] for item in second["components"]] == ["Card"]


def test_a_project_only_hears_of_its_own_files():
    stored = {"@design-system/A.tsx": {"code": "require('./x')"}, "B.tsx": {"code": "require('./y')"}}
    assert [item["name"] for item in missing(stored, False)] == ["./y"] and [item["name"] for item in missing(stored, True)] == ["./x"]


def test_the_react_export_follows_a_file_that_lost_its_folder():
    files, _ = export_react._component_files({"Card.tsx": {"source": "import { c } from '../tokens/colors'\nimport t from './near'", "code": ""}, "colors.ts": {"source": "", "code": ""}, "near.ts": {"source": "", "code": ""}})
    assert files["src/components/Card.tsx"] == "import { c } from './colors'\nimport t from './near'"
