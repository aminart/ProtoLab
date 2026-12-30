"""The exported file, where scripts are blocked: it says so instead of showing an empty page."""
import pytest

import export_html


@pytest.mark.parametrize("kind", [{}, {"test": {"tasks": []}}, {"review": {"copy": "c"}}])
def test_blocked_scripts_leave_a_message(monkeypatch, tmp_path, kind):
    bundle = tmp_path / "player.js"
    bundle.write_text("", encoding="utf-8")
    monkeypatch.setattr(export_html, "player_bundle", lambda: bundle)
    page = export_html.build_html({"screens": []}, "T", **kind)
    assert "Ce fichier ne peut pas s’ouvrir ici" in page
    # Hidden before the body is read, so that it never flashes where scripts run.
    assert page.index('className="protolab-runs"') < page.index("<body>") < page.index('id="protolab-blocked"')
    assert ".protolab-runs #protolab-blocked{display:none}" in page
