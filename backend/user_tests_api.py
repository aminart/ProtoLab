"""Routes of the « Tests » tab: the tests, the results sent back by the participants, and the synthesis.

A test shows a frozen version, so that every participant sees the same prototype. The results are
kept in files of their own: « Annuler » in the prototype never touches them."""
from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel

import project_store as store
import user_tests as ops
from prototype_builder import _chosen_mapline, assemble, build_model

router = APIRouter(prefix="/api/projects/{project_id}")


def _project(project_id: str) -> dict[str, Any]:
    try:
        return store.load_project(project_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Projet introuvable.") from exc


def _record(project_id: str, folder: str, record_id: str) -> dict[str, Any]:
    _project(project_id)
    try:
        return store.load_record(project_id, folder, record_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=404, detail="Test introuvable." if folder == "tests" else "Séance introuvable.") from exc


def _version(project: dict[str, Any], version_id: str) -> tuple[dict[str, Any], dict[str, Any]]:
    info = next((item for item in project.get("versions") or [] if item["id"] == version_id), None)
    try:
        return info or {}, store.load_version(project["id"], version_id)
    except store.NotFound as exc:
        raise HTTPException(status_code=422, detail="La version figée de ce test n’existe plus : reprenez le prototype actuel.") from exc


def _flows(project: dict[str, Any]) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    mapline = store.read_mapline(project)
    sitemap, _ = _chosen_mapline(project, mapline)
    return sitemap, (mapline or {}).get("flows") or []


@router.get("/tests")
def list_tests(project_id: str) -> dict[str, Any]:
    project = _project(project_id)
    sitemap, flows = _flows(project)
    counts: dict[str, int] = {}
    for session in store.list_records(project_id, "sessions"):
        counts[session["test_id"]] = counts.get(session["test_id"], 0) + 1
    tests = sorted(store.list_records(project_id, "tests"), key=lambda test: test["created_at"], reverse=True)
    return {
        "tests": [{**test, "sessions": counts.get(test["id"], 0)} for test in tests],
        "flows": [{"id": doc["id"], "name": doc["name"], "linked": len(ops.flow_screens(sitemap, doc["id"])) if sitemap else 0} for doc in flows],
    }


class TestPayload(BaseModel):
    __test__ = False
    name: str | None = None
    version_id: str | None = None
    flow_id: str | None = None
    profile: str | None = None
    scenario: str | None = None
    device: str | None = None
    tasks: list[dict[str, Any]] | None = None


@router.post("/tests")
def create_test(project_id: str, payload: TestPayload) -> dict[str, Any]:
    """A test on a frozen version; with a flow of Mapline, its tasks come from the paths of the flow."""
    project = _project(project_id)
    if not payload.version_id:
        raise HTTPException(status_code=422, detail="Choisissez la version à tester.")
    info, model = _version(project, payload.version_id)
    flow = None
    tasks: list[dict[str, Any]] = []
    if payload.flow_id:
        sitemap, flows = _flows(project)
        flow = next((doc for doc in flows if doc["id"] == payload.flow_id), None)
        if not flow or not sitemap:
            raise HTTPException(status_code=422, detail="Ce flow n’est plus dans le projet Mapline importé.")
        tasks = ops.tasks_from_flow(flow, sitemap, {screen["id"] for screen in model["screens"]}, store.new_id)
        if not tasks:
            raise HTTPException(status_code=422, detail="Aucune carte de ce flow n’est liée à un écran du prototype. Liez-les dans Mapline, ou créez un test sans flow.")
    count = len(store.list_records(project_id, "tests"))
    test = {
        "id": store.new_id(), "name": (payload.name or "").strip()[:120] or (flow["name"] if flow else f"Test {count + 1}"), "created_at": store.now(),
        "version_id": payload.version_id, "version_label": info.get("label", ""), "flow": {"id": flow["id"], "name": flow["name"]} if flow else None,
        "profile": None, "scenario": "normal", "device": "auto",
        "tasks": tasks or [{"id": store.new_id(), "title": "Tâche 1", "instruction": "", "start": model.get("start"), "goals": [], "path": []}],
    }
    store.save_record(project_id, "tests", test)
    return {**test, "sessions": 0}


@router.patch("/tests/{test_id}")
def update_test(project_id: str, test_id: str, payload: TestPayload) -> dict[str, Any]:
    test = _record(project_id, "tests", test_id)
    sent = payload.model_fields_set
    if payload.name is not None:
        test["name"] = payload.name.strip()[:120] or test["name"]
    if payload.version_id:
        info, _ = _version(_project(project_id), payload.version_id)
        test["version_id"], test["version_label"] = payload.version_id, info.get("label", "")
    if "profile" in sent:
        test["profile"] = (payload.profile or "")[:64] or None
    if payload.scenario in ops.SCENARIOS:
        test["scenario"] = payload.scenario
    if payload.device in ops.DEVICES:
        test["device"] = payload.device
    if payload.tasks is not None:
        try:
            test["tasks"] = ops.clean_tasks(payload.tasks, store.new_id)
        except ops.TestError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    store.save_record(project_id, "tests", test)
    return test


@router.delete("/tests/{test_id}")
def delete_test(project_id: str, test_id: str) -> dict[str, bool]:
    """Deletes a test with its sessions."""
    _record(project_id, "tests", test_id)
    for session in _sessions_of(project_id, test_id):
        store.delete_record(project_id, "sessions", session["id"])
    store.delete_record(project_id, "tests", test_id)
    return {"ok": True}


# What differs between two copies of the same prototype: when and under what name each was made.
STAMPS = ("generated_at", "version", "project")


@router.get("/tests/{test_id}/freshness")
def get_freshness(project_id: str, test_id: str) -> dict[str, bool]:
    """Whether the prototype changed since the version of the test was frozen."""
    test = _record(project_id, "tests", test_id)
    project = _project(project_id)
    _, frozen = _version(project, test["version_id"])
    library = store.load_global_library()
    context = store.read_text(project_id, "context.md") if project.get("context") else None
    result = assemble(project, context, store.read_specs(project), store.read_figma_files(project), library, store.read_mapline(project), store.read_react(project))
    now = json.loads(json.dumps(build_model(project, result, library)))
    if now.get("model_version") != frozen.get("model_version"):
        return {"changed": True}  # frozen by another version of ProtoLab: nothing can be told, a new copy is right for sure
    return {"changed": {key: value for key, value in now.items() if key not in STAMPS} != {key: value for key, value in frozen.items() if key not in STAMPS}}


def _sessions_of(project_id: str, test_id: str) -> list[dict[str, Any]]:
    return sorted((session for session in store.list_records(project_id, "sessions") if session["test_id"] == test_id),
                  key=lambda session: session["created_at"], reverse=True)


@router.get("/tests/{test_id}/sessions")
def list_sessions(project_id: str, test_id: str) -> list[dict[str, Any]]:
    _record(project_id, "tests", test_id)
    return [ops.session_summary(session) for session in _sessions_of(project_id, test_id)]


@router.get("/tests/{test_id}/synthesis")
def get_synthesis(project_id: str, test_id: str) -> dict[str, Any]:
    test = _record(project_id, "tests", test_id)
    return ops.synthesis(test, _sessions_of(project_id, test_id))


MAX_RESULTS = 20 * 1024 * 1024


def _refuse_constant(value: str) -> None:
    raise ValueError(value)


@router.post("/results")
def import_results(project_id: str, files: list[UploadFile] = File(...)) -> dict[str, Any]:
    """The files sent back by the participants, each a session of the test it names. One refused does
    not stop the others."""
    _project(project_id)
    imported, errors = [], []
    for file in files[:200]:
        try:
            content = file.file.read(MAX_RESULTS + 1)
            if len(content) > MAX_RESULTS:
                raise ops.TestError("Fichier trop gros.")
            try:
                raw = json.loads(content.decode("utf-8-sig"), parse_constant=_refuse_constant)
            except (ValueError, RecursionError) as exc:
                raise ops.TestError("Ce n’est pas un fichier de résultats d’un test ProtoLab.") from exc
            try:
                test = store.load_record(project_id, "tests", ops.results_of(raw, project_id))
            except store.NotFound as exc:
                raise ops.TestError("Le test de ces résultats a été supprimé.") from exc
            known = _sessions_of(project_id, test["id"])
            twin = next((session for session in known if session.get("run") == raw["run"]), None)
            if twin:
                raise ops.TestError(f"Déjà importé : c’est {twin['participant']}.")
            try:
                version = store.load_version(project_id, raw["version"])
            except store.NotFound:
                version = None
            names = {session["participant"] for session in known}
            name = next(f"P{number}" for number in range(1, len(names) + 2) if f"P{number}" not in names)
            session = ops.read_results(raw, test, version, name, store.new_id(), store.new_id, store.now())
            store.save_record(project_id, "sessions", session)
            imported.append({"session": session["id"], "test": test["id"], "test_name": test["name"], "participant": name})
        except ops.TestError as exc:
            errors.append({"file": file.filename or "fichier", "message": str(exc)})
    return {"imported": imported, "import_errors": errors}


@router.get("/sessions/{session_id}")
def get_session(project_id: str, session_id: str) -> dict[str, Any]:
    return ops.session_view(_record(project_id, "sessions", session_id))


class NotePayload(BaseModel):
    kind: str
    text: str = ""
    screen: str | None = None


@router.post("/sessions/{session_id}/notes")
def add_note(project_id: str, session_id: str, payload: NotePayload) -> dict[str, Any]:
    session = _record(project_id, "sessions", session_id)
    try:
        ops.add_note(session, payload.kind, payload.text, store.new_id(), payload.screen)
    except ops.TestError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    store.save_record(project_id, "sessions", session)
    return ops.session_view(session)


@router.delete("/sessions/{session_id}/notes/{note_id}")
def delete_note(project_id: str, session_id: str, note_id: str) -> dict[str, Any]:
    session = _record(project_id, "sessions", session_id)
    session["notes"] = [note for note in session["notes"] if note["id"] != note_id]
    store.save_record(project_id, "sessions", session)
    return ops.session_view(session)


class SessionChange(BaseModel):
    participant: str | None = None
    task: str | None = None
    # success, help, fail; "" gives the result back to what was recorded.
    result: str | None = None


@router.patch("/sessions/{session_id}")
def update_session(project_id: str, session_id: str, payload: SessionChange) -> dict[str, Any]:
    session = _record(project_id, "sessions", session_id)
    if payload.participant and payload.participant.strip():
        session["participant"] = payload.participant.strip()[:60]
    if payload.task and payload.result is not None:
        try:
            ops.set_result(session, payload.task, payload.result or None)
        except ops.TestError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    store.save_record(project_id, "sessions", session)
    return ops.session_view(session)


@router.delete("/sessions/{session_id}")
def delete_session(project_id: str, session_id: str) -> dict[str, bool]:
    _record(project_id, "sessions", session_id)
    store.delete_record(project_id, "sessions", session_id)
    return {"ok": True}
