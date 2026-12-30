"""HTTP API of ProtoLab, and the compiled interface (frontend/dist) served from the same process.

The routes are in the *_api.py modules, one per part of the app; what they share is in api_common.py."""
from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

import ai_activity
import changes
import comments_api
import components_api
import compose_api
import data_api
import editor_api
import figma_api
import library_api
import media_api
import projects_api
import prototype_api
import prototype_settings_api
import screens_api
import securite
import settings_api
import sources_api
import tree_api
import user_tests_api
from app_info import APP_ID, APP_NAME, VERSION
from app_paths import frontend_dist_dir
from openai_client import get_missing_settings, get_model_name, is_custom_configured, vision_enabled

FRONTEND_DIST = frontend_dist_dir()

app = FastAPI(title="ProtoLab API", version=VERSION)
for part in (ai_activity, settings_api, user_tests_api, comments_api, compose_api, projects_api, sources_api, figma_api, media_api, library_api,
             prototype_settings_api, tree_api, screens_api, editor_api, data_api, components_api, prototype_api):
    app.include_router(part.router)

app.middleware("http")(changes.name_the_change)
app.middleware("http")(ai_activity.follow)
# Added last, so it runs first: a request refused here never reaches the project.
securite.proteger(app, APP_NAME)


@app.get("/health")
def portal_health() -> dict[str, str]:
    """Portal contract: answers as soon as the server is up, whatever the AI settings."""
    return {"status": "ok", "app": APP_ID, "name": APP_NAME, "version": VERSION}


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"configured": is_custom_configured(), "missing": get_missing_settings(), "model": get_model_name(), "version": VERSION,
            "vision": vision_enabled()}


# --- Interface ----------------------------------------------------------------------------------------

if FRONTEND_DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str) -> FileResponse:
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Route inconnue.")
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file() and FRONTEND_DIST in candidate.resolve().parents:
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST / "index.html")
