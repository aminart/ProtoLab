"""The prototype as one HTML file: the player and the frozen model, opened without the app."""
from __future__ import annotations

import html
import json
import re
from typing import Any

from app_info import APP_NAME, VERSION
from app_paths import player_bundle


class PlayerMissing(RuntimeError):
    pass


def _script_safe(text: str) -> str:
    """The player's own code placed in a <script>: « </script> » cannot end it, and « <!-- » cannot
    make the browser look for its end further on."""
    return re.sub(r"</(script)", r"<\\/\1", text, flags=re.I).replace("<!--", "<\\!--").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def _data(value: dict[str, Any]) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def build_html(model: dict[str, Any], title: str, test: dict[str, Any] | None = None, review: dict[str, Any] | None = None) -> str:
    """With `test`, the file of a participant: the instructions, the prototype, then the results to send back.
    With `review`, the file sent to be commented on."""
    try:
        bundle = player_bundle().read_text(encoding="utf-8")
    except OSError as exc:
        raise PlayerMissing("Le lecteur de prototype n’est pas compilé (npm run build dans frontend).") from exc
    # In the data, every « < » is written \u003c: names and texts of the mockup cannot open a tag.
    data = _data(model)
    asked = f"window.__PROTOLAB_TEST__ = {_data(test)};" if test else f"window.__PROTOLAB_REVIEW__ = {_data(review)};" if review else ""
    return f"""<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="frame-src 'none'">
<meta name="generator" content="{APP_NAME} {VERSION}">
<title>{html.escape(title)}</title>
<style>html,body{{margin:0;min-height:100%;background:#E4E7EC}}</style>
</head>
<body>
<div id="protolab-player"></div>
<script>window.__PROTOLAB_MODEL__ = {data};{asked}</script>
<script>{_script_safe(bundle)}</script>
</body>
</html>
"""
