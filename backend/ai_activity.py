"""What the model is doing during a request to the AI: followed by the interface, which can stop it.

The interface names its request (X-AI-Request header). While the route works, the call to the model
notes its progress here; GET /api/ai/activity/<name> reads it, POST …/stop cuts the connection to the
model, which then stops computing."""
from __future__ import annotations

import contextvars
import re
import socket
import threading
import time
from dataclasses import dataclass, field
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException

HEADER = "x-ai-request"
NAME = re.compile(r"^[A-Za-z0-9-]{8,64}$")
# Without a word from the model for this long, the service is asked whether it is still there.
SILENCE_SECONDS = 8.0
PROBE_EVERY_SECONDS = 10.0
PROBE_TIMEOUT_SECONDS = 3.0


class Stopped(Exception):
    """The user stopped the request."""


@dataclass
class Activity:
    # "prepare" (before the call), "wait" (nothing received yet), "think", "write".
    phase: str = "prepare"
    model: str = ""
    attempt: int = 0
    # Characters received in this phase.
    received: int = 0
    started: float = field(default_factory=time.monotonic)
    heard: float = field(default_factory=time.monotonic)
    stopped: bool = False
    # Does the service answer something else while the model is silent? None: not asked.
    alive: bool | None = None
    probed: float = 0.0
    streams: list[Any] = field(default_factory=list)
    lock: threading.Lock = field(default_factory=threading.Lock)

    def call(self, model: str) -> None:
        """A new call to the model starts: the first one, or another after an unusable answer."""
        self.check()
        self.model, self.phase, self.received, self.alive = model, "wait", 0, None
        self.attempt += 1
        self.heard = time.monotonic()

    def hear(self, phase: str, text: str) -> None:
        if phase != self.phase:
            self.phase, self.received = phase, 0
        self.received += len(text)
        self.heard, self.alive = time.monotonic(), None

    def check(self) -> None:
        if self.stopped:
            raise Stopped()

    def connected(self, stream: Any) -> None:
        with self.lock:
            self.streams.append(stream)
            stopped = self.stopped
        if stopped:
            _cut(stream)

    def stop(self) -> None:
        with self.lock:
            self.stopped = True
            streams = list(self.streams)
        for stream in streams:
            _cut(stream)


def _cut(stream: Any) -> None:
    """Ends a connection another thread is reading: closing it would leave that thread waiting."""
    try:
        stream.get_extra_info("socket").shutdown(socket.SHUT_RDWR)
    except (OSError, ValueError, AttributeError):
        pass  # Already closed.


RUNNING: dict[str, Activity] = {}
CURRENT: contextvars.ContextVar[Activity | None] = contextvars.ContextVar("ai_activity", default=None)


def current() -> Activity:
    """The activity of the request being answered; one nobody follows when the interface gave no name."""
    return CURRENT.get() or Activity()


def watch(client: httpx.Client, activity: Activity) -> None:
    """Keeps the connections `client` opens, so that they can be cut."""
    def trace(event: str, info: dict[str, Any]) -> None:
        if event in ("connection.connect_tcp.complete", "connection.start_tls.complete", "http11.start_tls.complete"):
            activity.connected(info.get("return_value"))

    def on_request(request: httpx.Request) -> None:
        request.extensions = {**request.extensions, "trace": trace}

    client.event_hooks = {"request": [on_request], "response": []}


async def follow(request, call_next):
    """Opens the activity of a request the interface named, for as long as it is answered."""
    name = request.headers.get(HEADER, "")
    if not NAME.match(name):
        return await call_next(request)
    activity = RUNNING[name] = Activity()
    token = CURRENT.set(activity)
    try:
        return await call_next(request)
    finally:
        CURRENT.reset(token)
        RUNNING.pop(name, None)


def _probe(activity: Activity) -> None:
    """Asks the service for its list of models: a slow model leaves it able to answer, a service that
    is down does not. Whatever it answers, it is there."""
    from openai_client import service_answers

    now = time.monotonic()
    with activity.lock:
        if now - activity.heard < SILENCE_SECONDS or now - activity.probed < PROBE_EVERY_SECONDS:
            return
        activity.probed = now
    alive = service_answers(PROBE_TIMEOUT_SECONDS)
    # The model may have spoken in the meantime.
    if activity.heard < now:
        activity.alive = alive


router = APIRouter(prefix="/api/ai/activity")


def _running(name: str) -> Activity:
    activity = RUNNING.get(name)
    if activity is None:
        raise HTTPException(status_code=404, detail="Cette demande est terminée.")
    return activity


@router.get("/{name}")
def read(name: str) -> dict[str, Any] | None:
    """Null when the request is over, or not there yet."""
    activity = RUNNING.get(name)
    if activity is None:
        return None
    if activity.phase != "prepare":
        _probe(activity)
    return {"phase": activity.phase, "model": activity.model, "attempt": activity.attempt, "received": activity.received,
            "seconds": round(time.monotonic() - activity.started), "silent": round(time.monotonic() - activity.heard), "alive": activity.alive}


@router.post("/{name}/stop")
def stop(name: str) -> dict[str, bool]:
    _running(name).stop()
    return {"ok": True}
