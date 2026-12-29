"""The fonts of the mockups: those delivered with the app, those added to a project, and what the
screens ask for. Nothing is fetched from the Internet."""
from __future__ import annotations

import re
import struct
import zlib
from pathlib import Path
from typing import Any

from app_paths import resource_dir
from context_reader import normalize

EXTENSIONS = (".woff2", ".woff", ".ttf", ".otf")
TYPES = {"woff2": "font/woff2", "woff": "font/woff", "ttf": "font/ttf", "otf": "font/otf"}
ALL = "100 900"
# Family → its files (weight, file) in backend/polices, all under the SIL Open Font License.
DELIVERED: dict[str, list[tuple[str, str]]] = {
    **{name: [(ALL, f"{name.lower().replace(' ', '-')}.woff2")] for name in (
        "Inter", "Open Sans", "Montserrat", "DM Sans", "Nunito Sans", "Nunito", "Work Sans", "Source Sans 3", "Manrope", "Plus Jakarta Sans", "Raleway", "Rubik")},
    "Poppins": [(str(weight), f"poppins-{weight}.woff2") for weight in (400, 500, 600, 700)],
    "Lato": [(str(weight), f"lato-{weight}.woff2") for weight in (400, 700)],
}
# The same fonts under another name in Figma.
SAME = {"intervariable": "Inter", "interdisplay": "Inter", "intertight": "Inter", "sourcesanspro": "Source Sans 3"}
WEIGHTS = (("extralight", 200), ("ultralight", 200), ("thin", 100), ("hairline", 100), ("semibold", 600), ("demibold", 600), ("extrabold", 800), ("ultrabold", 800),
           ("black", 900), ("heavy", 900), ("light", 300), ("medium", 500), ("bold", 700), ("regular", 400), ("normal", 400), ("book", 400), ("roman", 400))
STYLE_WORDS = "|".join(word for word, _ in WEIGHTS)


def _flat(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", normalize(text))


def _family_key(text: str) -> str:
    """« Gotham-SemiBold Italic » → gotham."""
    key = _flat(text)
    return re.sub(rf"(?:{STYLE_WORDS}|italic|oblique|variable|vf|webfont)+$", "", key) or key


def folder() -> Path:
    return resource_dir() / "polices"


def delivered_path(name: str) -> Path | None:
    known = {file for files in DELIVERED.values() for _, file in files}
    return folder() / name if name in known else None


def _tables(raw: bytes) -> dict[bytes, bytes]:
    """The tables « name », « OS/2 » and « fvar » of a font. A woff2 is compressed in a way Python cannot read."""
    wanted = (b"name", b"OS/2", b"fvar")
    out: dict[bytes, bytes] = {}
    if raw[:4] == b"wOFF":
        for index in range(struct.unpack(">H", raw[12:14])[0]):
            tag, offset, packed, size, _ = struct.unpack(">4sLLLL", raw[44 + index * 20:64 + index * 20])
            if tag in wanted and size < 5_000_000:
                data = raw[offset:offset + packed]
                out[tag] = zlib.decompressobj().decompress(data, size) if packed < size else data
        return out
    for index in range(struct.unpack(">H", raw[4:6])[0]):
        tag, _, offset, size = struct.unpack(">4sLLL", raw[12 + index * 16:28 + index * 16])
        if tag in wanted:
            out[tag] = raw[offset:offset + size]
    return out


def _names(table: bytes) -> dict[int, str]:
    _, count, start = struct.unpack(">HHH", table[:6])
    found: dict[int, str] = {}
    for index in range(count):
        platform, _, language, name, size, offset = struct.unpack(">HHHHHH", table[6 + index * 12:18 + index * 12])
        text = table[start + offset:start + offset + size].decode("utf-16-be" if platform in (0, 3) else "latin-1", "ignore").strip()
        if text and (name not in found or language == 0x409):
            found[name] = text
    return found


def describe(filename: str, raw: bytes) -> dict[str, str] | None:
    """{"family", "weight", "style"} of a font file; None when it is not one."""
    if raw[:4] not in (b"wOF2", b"wOFF", b"\x00\x01\x00\x00", b"OTTO", b"true"):
        return None
    stem = filename.replace("\\", "/").rsplit("/", 1)[-1].rsplit(".", 1)[0]
    family, style_name, weight = "", "", None
    if raw[:4] != b"wOF2":
        try:
            tables = _tables(raw)
            names = _names(tables[b"name"]) if b"name" in tables else {}
            family, style_name = names.get(16) or names.get(1) or "", names.get(17) or names.get(2) or ""
            if b"fvar" in tables:
                weight = ALL
            elif len(tables.get(b"OS/2", b"")) >= 6:
                weight = str(min(900, max(100, struct.unpack(">H", tables[b"OS/2"][4:6])[0])))
        except (struct.error, zlib.error):
            return None
    said = _flat(f"{stem} {style_name}")
    if weight is None:
        weight = ALL if re.search(r"variable|wght|vf$", said) else str(next((value for word, value in WEIGHTS if word in said), 400))
    readable = re.sub(r"(?i)[-_ ]*\b(" + STYLE_WORDS + r"|italic|oblique|variable|webfont)\b", "", re.sub(r"[-_]+", " ", re.sub(r"(?<=[a-z])(?=[A-Z])", " ", stem))).strip()
    return {"family": (family or readable or stem)[:80], "weight": weight, "style": "italic" if re.search(r"italic|oblique", said) else "normal"}


def families(value: Any) -> list[str]:
    """The families the layers ask for, in the order they are met."""
    found: dict[str, None] = {}

    def visit(item: Any) -> None:
        if isinstance(item, dict):
            family = item.get("fontFamily")
            if isinstance(family, str):
                name = family.split(",")[0].strip().strip('"')
                if name and name not in ("system-ui", "sans-serif", "serif", "monospace"):
                    found.setdefault(name)
            for inner in item.values():
                if isinstance(inner, (dict, list)):
                    visit(inner)
        elif isinstance(item, list):
            for inner in item:
                visit(inner)

    visit(value)
    return list(found)


def for_model(project: dict[str, Any], used: list[str]) -> list[dict[str, str]]:
    """The font files the prototype loads: those of the project first, else those of the app."""
    by_key: dict[str, list[dict[str, str]]] = {}
    for item in project.get("fonts") or []:
        by_key.setdefault(_family_key(item["family"]), []).append(item)
    delivered = {_flat(name): name for name in DELIVERED}
    out = []
    for family in used:
        own = by_key.get(_family_key(family))
        if own:
            out += [{"family": family, "weight": item["weight"], "style": item["style"], "url": f"/api/projects/{project.get('id', '')}/fonts/{item['file']}"} for item in own]
            continue
        name = delivered.get(_flat(family)) or SAME.get(_flat(family))
        out += [{"family": family, "weight": weight, "style": "normal", "url": f"/api/fonts/{file}"} for weight, file in DELIVERED.get(name or "", [])]
    return out
