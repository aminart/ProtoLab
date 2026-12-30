"""Routes of the fictitious data: read in the context, imported, edited or written by the model."""
from __future__ import annotations

import re
from typing import Any

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel

import project_store as store
from ai_enrichment import analyze_context
from api_common import assembly_of, model_error, open_project, read_upload_bytes, require_llm
from data_import import DataError, edited_records, read_data_file
from overview import analysis_summary
from prototype_builder import build_model

router = APIRouter(prefix="/api/projects/{project_id}")

@router.post("/analyze")
def analyze(project_id: str) -> dict[str, Any]:
    project = open_project(project_id)
    require_llm()
    result = assembly_of(project)
    if result.context is None:
        raise HTTPException(status_code=400, detail="Importez d’abord le document de contexte.")
    try:
        analysis, warnings = analyze_context(result.context, [s for s in result.screens if not s["excluded"]])
    except Exception as exc:  # noqa: BLE001 - every failure of the model is reported the same way
        raise model_error(exc) from exc
    project["analysis"] = {**analysis, "warnings": warnings, "at": store.now()}
    store.save_project(project)
    return {"analysis": analysis_summary(project)}


@router.post("/data")
def upload_data(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """Fictitious data from a spreadsheet (CSV) or a JSON file: one object per file, named after it."""
    project = open_project(project_id)
    imported, errors = [], []
    for upload in files:
        try:
            imported.extend(read_data_file(upload.filename or "donnees.csv", read_upload_bytes(upload)))
        except DataError as exc:
            errors.append({"file": upload.filename or "", "message": str(exc)})
    if not imported:
        raise HTTPException(status_code=422, detail="; ".join(f"{error['file']} : {error['message']}" for error in errors) or "Aucune donnée.")
    analysis = project.get("analysis") or {"entities": [], "seed": {}, "profiles": []}
    names = {item["entity"]["name"] for item in imported}
    analysis["entities"] = [e for e in analysis.get("entities") or [] if e["name"] not in names] + [item["entity"] for item in imported]
    analysis["seed"] = {**(analysis.get("seed") or {}), **{item["entity"]["name"]: item["records"] for item in imported}}
    analysis["at"] = store.now()
    project["analysis"] = analysis
    store.save_project(project)
    return {"analysis": analysis_summary(project), "import_errors": errors}


class LabelsPayload(BaseModel):
    label: str | None = None
    fields: dict[str, str] = {}


@router.put("/data/{entity}/labels")
def rename_data(project_id: str, entity: str, payload: LabelsPayload) -> dict[str, Any]:
    """Names shown for an object and its fields (« Texte 1 » → « Objet »). The data keeps its internal names."""
    if not re.fullmatch(r"[a-z0-9_]{1,40}", entity):
        raise HTTPException(status_code=404, detail="Objet introuvable.")
    project = open_project(project_id)
    labels = project.setdefault("data_labels", {})
    own = labels.setdefault(entity, {"label": None, "fields": {}})
    if payload.label is not None:
        own["label"] = payload.label.strip()[:60] or None
    for name, label in payload.fields.items():
        if re.fullmatch(r"[a-z0-9_]{1,40}", name):
            own["fields"][name] = label.strip()[:60] or None
    store.save_project(project)
    return {"ok": True}


class RecordsPayload(BaseModel):
    records: list[dict[str, Any]]


@router.put("/data/{entity}")
def write_data(project_id: str, entity: str, payload: RecordsPayload) -> dict[str, Any]:
    """The records of an object, edited in its table. Each keeps its id, so the row drawn for it in the mockup."""
    project = open_project(project_id)
    model = build_model(project, assembly_of(project), store.load_global_library())
    known = next((item for item in model["entities"] if item["name"] == entity), None)
    if known is None:
        raise HTTPException(status_code=404, detail="Objet introuvable.")
    records = edited_records(known, payload.records)
    analysis = project.get("analysis") or {"entities": [], "seed": {}, "profiles": []}
    if not any(item["name"] == entity for item in analysis.get("entities") or []):
        analysis["entities"] = [*(analysis.get("entities") or []), {key: value for key, value in known.items() if key != "from_figma"}]
    analysis["seed"] = {**(analysis.get("seed") or {}), entity: records}
    analysis["at"] = store.now()
    project["analysis"] = analysis
    store.save_project(project)
    return {"analysis": analysis_summary(project), "records": records}


class GeneratePayload(BaseModel):
    count: int = 12


@router.post("/data/generate")
def generate_data(project_id: str, payload: GeneratePayload) -> dict[str, Any]:
    """Fictitious data written by the model for the objects of the mockups ({{…}}, lists), from the
    values of the mockup and the context document. It replaces the starting data of these objects;
    removing it brings back the values of the mockup."""
    import figma_data
    from openai_client import complete_json

    project = open_project(project_id)
    require_llm()
    model = build_model(project, assembly_of(project), store.load_global_library())
    if not model["entities"]:
        raise HTTPException(status_code=400, detail="Aucun objet à remplir : nommez des calques {{objet.champ}} ou une liste {{objets[]}} dans Figma, ou importez un tableau.")
    count = max(3, min(int(payload.count or 12), 40))
    context = store.read_text(project["id"], "context.md") if project.get("context") else None
    try:
        raw = complete_json(figma_data.DATA_SYSTEM, figma_data.data_prompt(model, context, count))
    except Exception as exc:  # noqa: BLE001 - every failure of the model is reported the same way
        raise model_error(exc) from exc
    entities, seed, warnings = figma_data.clean_generated([{key: value for key, value in entity.items() if key != "from_figma"} for entity in model["entities"]], raw)
    if not seed:
        raise HTTPException(status_code=502, detail="Le modèle n’a renvoyé aucune donnée exploitable. Réessayez.")
    analysis = project.get("analysis") or {"entities": [], "seed": {}, "profiles": []}
    names = {entity["name"] for entity in entities}
    analysis["entities"] = [e for e in analysis.get("entities") or [] if e["name"] not in names] + entities
    analysis["seed"] = {**(analysis.get("seed") or {}), **seed}
    analysis["at"] = store.now()
    project["analysis"] = analysis
    store.save_project(project)
    return {"analysis": analysis_summary(project), "generated": {name: len(records) for name, records in seed.items()}, "warnings": warnings}


@router.delete("/data/{entity}")
def delete_data(project_id: str, entity: str) -> dict[str, Any]:
    project = open_project(project_id)
    analysis = project.get("analysis") or {}
    analysis["entities"] = [e for e in analysis.get("entities") or [] if e["name"] != entity]
    (analysis.get("seed") or {}).pop(entity, None)
    project["analysis"] = analysis
    store.save_project(project)
    return {"analysis": analysis_summary(project)}
