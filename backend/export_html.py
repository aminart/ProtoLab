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


# Previews of files (iPhone, some mail and Android viewers) run no script: without this, the page is
# empty. The class set by the first script hides it, rather than <noscript>, which not all of them show.
BLOCKED = (
    '<div id="protolab-blocked"><p><b>Ce fichier ne peut pas s’ouvrir ici.</b></p>'
    "<p>Ouvrez-le sur un ordinateur, ou sur un téléphone Android avec Chrome. Il ne fonctionne pas sur un iPhone ni un iPad.</p></div>"
)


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
<style>html,body{{margin:0;min-height:100%;background:#E4E7EC}}
#protolab-blocked{{box-sizing:border-box;max-width:600px;margin:0 auto;padding:48px 24px;color:#101828;font:400 18px/1.5 system-ui,-apple-system,Roboto,sans-serif}}
.protolab-runs #protolab-blocked{{display:none}}</style>
<script>document.documentElement.className="protolab-runs"</script>
</head>
<body>
{BLOCKED}
<div id="protolab-player"></div>
<script>window.__PROTOLAB_MODEL__ = {data};{asked}</script>
<script>{_script_safe(bundle)}</script>
</body>
</html>
"""
