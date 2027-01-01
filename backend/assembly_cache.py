"""What is kept from one request to the next, so that a small change does not read the whole mockup again.

Two things are kept, as bytes: whoever asks gets its own copy and may change it.
- each Figma export once converted, as long as its file is the same;
- the assembled screens, as long as everything they come from is the same. The editor asks for the
  project, its structure and its prototype at once: they share one assembly."""
from __future__ import annotations

import hashlib
import json
import pickle
import threading
from collections import OrderedDict
from typing import Any, Callable

import project_store as store
from prototype_builder import convert_file, ConvertedFile


class Kept:
    """The last values made, the oldest dropped beyond `limit` bytes. Two requests for the same one make it once."""

    def __init__(self, limit: int) -> None:
        self._limit = limit
        self._values: OrderedDict[Any, bytes] = OrderedDict()
        self._size = 0
        self._guard = threading.Lock()
        self._making: dict[Any, threading.Lock] = {}

    def get(self, key: Any, make: Callable[[], Any]) -> Any:
        with self._guard:
            making = self._making.setdefault(key, threading.Lock())
        try:
            with making:
                with self._guard:
                    saved = self._values.get(key)
                    if saved is not None:
                        self._values.move_to_end(key)
                if saved is None:
                    made = make()
                    self._save(key, pickle.dumps(made, pickle.HIGHEST_PROTOCOL))
                    return made
        finally:
            with self._guard:
                self._making.pop(key, None)
        return pickle.loads(saved)

    def _save(self, key: Any, value: bytes) -> None:
        with self._guard:
            self._size += len(value) - len(self._values.pop(key, b""))
            self._values[key] = value
            while self._size > self._limit and self._values:
                self._size -= len(self._values.popitem(last=False)[1])


# What a project keeps that no screen is made of: saving them alone makes no new assembly.
ASIDE = ("updated_at", "homes", "chat", "versions", "tests")

_files, _assemblies = Kept(200 * 1024 * 1024), Kept(50 * 1024 * 1024)


def fingerprint(*parts: Any) -> bytes:
    return hashlib.sha256(json.dumps(parts, ensure_ascii=False).encode()).digest()


def _files_of(project: dict[str, Any]) -> list[tuple[dict[str, Any], Any, tuple]]:
    """Each export of the project, where it is, and what says that it changed."""
    found = []
    for meta in store.figma_files(project):
        path = store.figma_path(project["id"], meta["id"])
        try:
            stat = path.stat()
        except OSError:
            continue
        found.append((meta, path, (str(path), stat.st_mtime_ns, stat.st_size, stat.st_ino, meta.get("page_id"), meta.get("name"), meta.get("imported_at"))))
    return found


def assembled(project: dict[str, Any], inputs: tuple, build: Callable[[list[tuple[dict[str, Any], ConvertedFile]]], Any]) -> Any:
    """What `build` makes of the converted exports of the project. `inputs`: everything else it reads."""
    files = _files_of(project)

    def converted() -> list[tuple[dict[str, Any], ConvertedFile]]:
        read = []
        for meta, path, key in files:
            try:
                read.append((meta, _files.get(key, lambda meta=meta, path=path: convert_file(meta, store.read_json(path)))))
            except (OSError, ValueError):
                continue
        return read

    return _assemblies.get(fingerprint({key: value for key, value in project.items() if key not in ASIDE}, inputs, [key for _, _, key in files]), lambda: build(converted()))
