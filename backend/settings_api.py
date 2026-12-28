"""Endpoints of the connection settings screen."""
from __future__ import annotations

import json
import ssl
from dataclasses import replace
from datetime import datetime, timezone
from typing import Any, Literal

import httpx
import openai
from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from openai_client import build_client, get_max_output_tokens
from settings_store import (
    DEFAULT_MODEL,
    DEFAULT_TIMEOUT_SECONDS,
    EffectiveSettings,
    clear_settings,
    get_effective_settings,
    public_settings,
    remove_certificate,
    save_settings,
    save_test_result,
    store_certificate,
)

router = APIRouter(prefix="/api/settings")

TEST_TIMEOUT_SECONDS = 30.0
# A local model is loaded in memory at the first request, which can take a few minutes.
LOCAL_TEST_TIMEOUT_SECONDS = 180.0


class SettingsPayload(BaseModel):
    # None keeps the stored choice.
    kind: Literal["local", "enterprise"] | None = None
    api_base: str = ""
    # None keeps the stored key.
    api_key: str | None = None
    model: str = DEFAULT_MODEL
    timeout: float = Field(default=DEFAULT_TIMEOUT_SECONDS, ge=10, le=1800)
    # None keeps the stored choice.
    vision: bool | None = None


@router.get("")
def read_settings() -> dict[str, Any]:
    return public_settings()


@router.put("")
def update_settings(payload: SettingsPayload) -> dict[str, Any]:
    # A key or an address never holds a line break or a control character (on macOS the key is
    # handed to the keychain tool line by line: a line break would add a command).
    for label, value in (("La clé API", payload.api_key), ("L’URL du service", payload.api_base), ("Le modèle", payload.model)):
        if value and any(ord(char) < 32 or ord(char) == 127 for char in value.strip()):
            raise HTTPException(status_code=422, detail=f"{label} contient un caractère invalide (retour à la ligne, tabulation…).")
    save_settings(payload.api_base, payload.api_key, payload.model, payload.timeout, payload.vision, payload.kind)
    return public_settings()


@router.delete("")
def delete_settings() -> dict[str, Any]:
    clear_settings()
    return public_settings()


def _certificate_bytes(file) -> bytes:
    raw = file.file.read(1_000_001)
    if len(raw) > 1_000_000:
        raise ValueError("Ce fichier est trop lourd pour un certificat (1 Mo au plus).")
    return raw


@router.post("/certificate")
def upload_certificate(file: UploadFile = File(...)) -> dict[str, Any]:
    try:
        store_certificate(file.filename or "certificat.crt", _certificate_bytes(file))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return public_settings()


@router.delete("/certificate")
def delete_certificate() -> dict[str, Any]:
    remove_certificate()
    return public_settings()


def _is_certificate_error(exc: BaseException) -> bool:
    current: BaseException | None = exc
    while current is not None:
        if isinstance(current, ssl.SSLError) or "CERTIFICATE_VERIFY_FAILED" in str(current):
            return True
        current = current.__cause__ or current.__context__
    return False


def _failure(field: str | None, title: str, message: str) -> dict[str, Any]:
    return {"ok": False, "field": field, "title": title, "message": message}


def _diagnose(exc: Exception, settings: EffectiveSettings) -> dict[str, Any]:
    local = settings.is_local
    if _is_certificate_error(exc):
        advice = (
            "Une IA locale s’utilise en général avec une adresse en http://. Si votre serveur a son propre certificat, choisissez « IA d’entreprise » pour l’importer."
            if local
            else "Vérifiez que le fichier .crt est bien celui fourni par votre service informatique."
            if settings.ca_bundle
            else "Ce service a sans doute besoin d’un certificat : importez le fichier .crt fourni par votre service informatique."
        )
        return _failure(
            None if local else "certificate",
            "Échec de la connexion : certificat non reconnu",
            f"Le serveur a été joint, mais la connexion sécurisée a été refusée. {advice}",
        )
    if isinstance(exc, openai.APITimeoutError):
        advice = "Le modèle est peut-être encore en cours de chargement : réessayez dans un instant." if local else "Vérifiez l’URL et votre accès au réseau de l’entreprise."
        return _failure("api_base", "Échec de la connexion : délai dépassé", f"Le service n’a pas répondu à temps. {advice}")
    if isinstance(exc, openai.APIConnectionError):
        advice = "Vérifiez que votre IA locale (Ollama, LM Studio…) est lancée, et son adresse." if local else "Vérifiez l’URL et votre accès au réseau de l’entreprise (VPN)."
        return _failure("api_base", "Échec de la connexion : serveur injoignable", f"Impossible de joindre le service. {advice}")
    if isinstance(exc, (openai.AuthenticationError, openai.PermissionDeniedError)):
        if local:
            return _failure(None, "Échec de la connexion : accès refusé", "Ce service demande une clé API. Choisissez « IA d’entreprise » pour la renseigner.")
        if not settings.api_key:
            return _failure("api_key", "Échec de la connexion : clé API demandée", "Ce service demande une clé API : renseignez-la.")
        return _failure("api_key", "Échec de la connexion : clé API refusée", "Le service a refusé la clé API. Vérifiez qu’elle a été copiée en entier et qu’elle est toujours valide.")
    if isinstance(exc, openai.NotFoundError):
        advice = "Vérifiez que le modèle est téléchargé, que son nom est exact, et que l’URL se termine par /v1." if local else "Vérifiez l’URL (elle se termine souvent par /v1) et le modèle."
        return _failure("api_base", "Échec de la connexion : adresse ou modèle introuvable", f"Le service répond, mais l’URL ou le modèle demandé n’existe pas. {advice}")
    if isinstance(exc, openai.APIStatusError):
        return _failure(None, f"Échec de la connexion : erreur {exc.status_code}", str(exc.message))
    return _failure(None, "Échec de la connexion", str(exc))


PROBE_TIMEOUT_SECONDS = 180.0
MAX_PROMPT_CHARS = 60_000
# Room for a model that reasons before it answers: its reasoning counts in max_tokens. A model
# that answers directly stops long before.
PROBE_ANSWER_TOKENS = 2000
# French text takes 4 to 5 characters per token: far above, the service did not read everything.
MAX_CHARS_PER_TOKEN = 8
_FILLER = (
    "Ce paragraphe sert uniquement à mesurer la taille de texte que le service accepte en une seule requête. "
)


def _chars(value: int) -> str:
    return f"{value:,}".replace(",", "\u202f")  # French thousands separator


def _check(name: str, ok: bool, message: str) -> dict[str, Any]:
    return {"name": name, "ok": ok, "message": message}


def _answer(response: Any) -> tuple[str, bool]:
    """Text of the answer, and whether the model used all its tokens before giving one."""
    choice = response.choices[0]
    text = (choice.message.content or "").strip()
    return text, not text and getattr(choice, "finish_reason", None) == "length"


def _still_thinking(name: str) -> dict[str, Any]:
    return _check(
        name,
        False,
        f"Non vérifié : le modèle réfléchit longtemps et n’a pas répondu en {_chars(PROBE_ANSWER_TOKENS)} tokens. "
        "Les réponses risquent d’être lentes.",
    )


def _probe_output_length(client: Any, model: str) -> dict[str, Any]:
    tokens = get_max_output_tokens()
    try:
        client.chat.completions.create(model=model, max_tokens=tokens, messages=[{"role": "user", "content": "Réponds OK."}])
    except openai.BadRequestError as exc:
        return _check(
            "Longueur de réponse",
            False,
            f"{_chars(tokens)} tokens refusés ({exc.message}). La génération continuera sans limite explicite ; "
            "fixez une valeur acceptée avec CUSTOM_MAX_OUTPUT_TOKENS dans le .env.",
        )
    return _check("Longueur de réponse", True, f"{_chars(tokens)} tokens acceptés ; une réponse plus longue est reprise automatiquement.")


def _probe_json_mode(client: Any, model: str) -> dict[str, Any]:
    try:
        response = client.chat.completions.create(
            model=model,
            max_tokens=PROBE_ANSWER_TOKENS,
            response_format={"type": "json_object"},
            messages=[{"role": "user", "content": 'Réponds uniquement avec ce JSON : {"ok": true}'}],
        )
    except openai.BadRequestError:
        return _check("Mode JSON", False, "Non pris en charge : les réponses du modèle seront vérifiées et redemandées si besoin.")
    content, thinking = _answer(response)
    if thinking:
        return _still_thinking("Mode JSON")
    try:
        json.loads(content[content.find("{") : content.rfind("}") + 1])
    except ValueError:
        return _check("Mode JSON", False, "Accepté, mais la réponse n’est pas un JSON valide.")
    return _check("Mode JSON", True, "Pris en charge.")


def _probe_prompt_size(client: Any, model: str) -> dict[str, Any]:
    """Largest prompt ProtoLab sends: one screen outline + its spec + the context excerpt."""
    target = MAX_PROMPT_CHARS
    for size in (target, target // 2, target // 4):
        prompt = (_FILLER * (size // len(_FILLER) + 1))[:size] + "\nRéponds OK."
        try:
            response = client.chat.completions.create(model=model, max_tokens=1, messages=[{"role": "user", "content": prompt}])
        except openai.BadRequestError:
            continue
        # Ollama cuts a prompt longer than its context without any error; only the count shows it.
        read = getattr(getattr(response, "usage", None), "prompt_tokens", None)
        if read and size / read > MAX_CHARS_PER_TOKEN:
            return _check(
                "Taille de prompt",
                False,
                f"{_chars(size)} caractères acceptés, mais le service n’en a lu qu’une partie ({_chars(read)} tokens) : le modèle ignorerait "
                "une partie des écrans chargés. Augmentez sa longueur de contexte, à 32 000 tokens ou plus si la mémoire du poste le permet "
                "(dans Ollama : Settings › Context length).",
            )
        if size == target:
            return _check("Taille de prompt", True, f"{_chars(size)} caractères acceptés : les budgets actuels conviennent.")
        return _check(
            "Taille de prompt",
            False,
            f"{_chars(target)} caractères refusés, {_chars(size)} acceptés : les écrans très chargés ou les longues specs "
            "risquent d’être refusés par le service.",
        )
    return _check(
        "Taille de prompt",
        False,
        f"Même {_chars(target // 4)} caractères sont refusés : le service accepte des requêtes trop courtes pour ProtoLab.",
    )


def _probe_vision(client: Any, model: str) -> dict[str, Any]:
    """A red square: a model that reads images names its colour."""
    try:
        response = client.chat.completions.create(
            model=model,
            max_tokens=PROBE_ANSWER_TOKENS,
            messages=[{"role": "user", "content": [
                {"type": "text", "text": "De quelle couleur est cette image ? Réponds en un mot."},
                {"type": "image_url", "image_url": {"url": RED_SQUARE}},
            ]}],
        )
    except openai.BadRequestError as exc:
        return _check("Images", False, f"Refusées par le service ({exc.message}) : décochez « Le modèle lit les images ».")
    answer, thinking = _answer(response)
    if thinking:
        return _still_thinking("Images")
    answer = answer.lower()
    if "rouge" in answer or "red" in answer:
        return _check("Images", True, "Lues : le chat recevra une capture de l’écran.")
    return _check("Images", False, f"Acceptées, mais mal lues (réponse : « {answer[:40]} ») : ce modèle ne semble pas voir les images.")


def _red_square() -> str:
    """A 16 × 16 red PNG, as a data URL."""
    import base64
    import struct
    import zlib

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    rows = b"".join(b"\x00" + b"\xdc\x26\x26" * 16 for _ in range(16))
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 16, 16, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(png).decode()


RED_SQUARE = _red_square()


def run_capability_checks(candidate: Any) -> list[dict[str, Any]]:
    """What the generation relies on, checked once the connection works."""
    client = build_client(candidate, timeout_seconds=PROBE_TIMEOUT_SECONDS)
    checks = []
    probes = [_probe_output_length, _probe_json_mode, _probe_prompt_size] + ([_probe_vision] if candidate.vision else [])
    for probe in probes:
        try:
            checks.append(probe(client, candidate.model))
        except (openai.OpenAIError, httpx.HTTPError, ssl.SSLError, OSError) as exc:
            name = {"_probe_output_length": "Longueur de réponse", "_probe_json_mode": "Mode JSON", "_probe_vision": "Images"}.get(probe.__name__, "Taille de prompt")
            checks.append(_check(name, False, f"Test impossible : {_diagnose(exc, candidate)['title']}"))
    return checks


@router.post("/test")
def test_connection(payload: SettingsPayload) -> dict[str, Any]:
    """Tests the values typed in the form (not yet saved) with the stored certificate."""
    settings = get_effective_settings()
    candidate = replace(
        settings,
        kind=settings.kind if payload.kind is None or "kind" in settings.env_fields else payload.kind,
        api_base=settings.api_base if "api_base" in settings.env_fields else payload.api_base.strip(),
        api_key=settings.api_key if payload.api_key is None or "api_key" in settings.env_fields else payload.api_key.strip(),
        model=settings.model if "model" in settings.env_fields else (payload.model.strip() or DEFAULT_MODEL),
        vision=settings.vision if payload.vision is None or "vision" in settings.env_fields else payload.vision,
    )
    tested_at = datetime.now(timezone.utc).isoformat()

    if not candidate.configured:
        return {**_failure(None, "Paramètres incomplets", f"À renseigner : {', '.join(candidate.missing)}."), "at": tested_at}

    try:
        client = build_client(candidate, timeout_seconds=LOCAL_TEST_TIMEOUT_SECONDS if candidate.is_local else TEST_TIMEOUT_SECONDS)
        client.chat.completions.create(model=candidate.model, max_tokens=1, messages=[{"role": "user", "content": "ping"}])
        result: dict[str, Any] = {"ok": True, "field": None, "title": "Connexion opérationnelle", "message": f"modèle {candidate.model}"}
        result["checks"] = run_capability_checks(candidate)
    except (openai.OpenAIError, httpx.HTTPError, ssl.SSLError, OSError) as exc:
        result = _diagnose(exc, candidate)

    result.update({"at": tested_at, "model": candidate.model, "kind": candidate.kind})
    save_test_result(result)
    return result
