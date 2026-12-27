"""French wording shared by the messages of the server."""
from __future__ import annotations


def plural(count: int, one: str, many: str) -> str:
    """« 1 clic », « 3 clics » (0 is singular in French)."""
    return f"{count} {many if count > 1 else one}"
