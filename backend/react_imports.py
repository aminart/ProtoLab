"""Which imported file an import leads to, and those that lead nowhere.

The same rules as frontend/src/player/imports.ts; both are checked on tests/fixtures/imports.json."""
from __future__ import annotations

import re
from typing import Any

from react_components import CODE, PREFIX

EXTENSIONS = ("", ".tsx", ".ts", ".jsx", ".js", ".mjs", "/index.tsx", "/index.ts", "/index.jsx", "/index.js")
PROVIDED = {"react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "clsx", "classnames"}
REQUIRE = re.compile(r"""\brequire\(\s*(['"])(.+?)\1\s*\)""")


def resolve(source: str, wanted: str, every: dict[str, Any]) -> str | None:
    # The design system and the project have their own files: neither leads to those of the other.
    root = PREFIX if source.startswith(PREFIX) else ""
    files = [path[len(root):] for path in every if path.startswith(PREFIX) == bool(root)]
    own = source[len(root):]

    def known(path: str) -> str | None:
        return next((path + extension for extension in EXTENSIONS if path + extension in files), None)

    relative = wanted.startswith(".")
    alias = re.match(r"^(?:@|~|src)/(.+)$", wanted)
    if not relative and not alias:
        return None
    parts = own.split("/")[:-1] if relative else []
    for part in (wanted if relative else alias.group(1)).split("/"):
        if part == "..":
            parts = parts[:-1]
        elif part and part != ".":
            parts.append(part)
    found = known("/".join(parts)) or (None if relative else known("src/" + "/".join(parts)))
    if not found:
        # Files chosen one by one, or a folder at a time, lost the folders they were in: the end of the
        # path is enough when a single file has it. Its name alone, only for files without a folder.
        tail = [part for part in re.sub(r"^(?:@|~|src)/", "", wanted).split("/") if part not in ("", ".", "..")]
        while tail and not found:
            ends = ["/".join(tail) + extension for extension in EXTENSIONS]
            matches = [path for path in files if path != own and any(path == end or path.endswith(f"/{end}") for end in ends)]
            if len(tail) == 1:
                matches = [path for path in matches if "/" not in path or "/" not in own]
            if len(matches) == 1 or (matches and alias):
                found = min(matches, key=len)
            tail = tail[1:]
    return root + found if found else None


def missing(stored: dict[str, dict[str, str]], shared: bool) -> list[dict[str, Any]]:
    """What the components ask for and was not imported: other files, styles to compile, packages."""
    out: dict[str, dict[str, Any]] = {}
    for path, item in sorted(stored.items()):
        if path.startswith(PREFIX) != shared or not path.lower().endswith(CODE):
            continue
        for match in REQUIRE.finditer(item["code"]):
            wanted = match.group(2)
            if wanted in PROVIDED or resolve(path, wanted, stored):
                continue
            kind = "style" if re.search(r"\.(scss|sass|less)$", wanted, re.I) else "image" if re.search(r"\.(svg|png|jpe?g|gif|webp|avif)$", wanted, re.I) \
                else "file" if re.match(r"^(\.|@/|~/|src/)", wanted) else "package"
            entry = out.setdefault(wanted, {"name": wanted, "kind": kind, "from": []})
            if path.removeprefix(PREFIX) not in entry["from"]:
                entry["from"].append(path.removeprefix(PREFIX))
    return list(out.values())
