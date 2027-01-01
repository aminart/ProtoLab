"""Fictitious data from a file: a spreadsheet saved as CSV, or JSON.

    demandes.csv         objet;montant;statut       → object « demandes », one record per line
    demandes.json        [{"objet": …}, …]           → object « demandes »
    donnees.json         {"demandes": [...], "clients": [...]}   → one object per key
The type of each column is guessed from its values (number, date, yes/no, e-mail, text).
"""
from __future__ import annotations

import csv
import io
import json
import re
from functools import lru_cache
from pathlib import PurePosixPath
from typing import Any

from ai_enrichment import slug

MAX_RECORDS = 500
DATE = re.compile(r"^(\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{4})$")
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
BOOLEANS = {"oui": True, "non": False, "true": True, "false": False, "vrai": True, "faux": False, "yes": True, "no": False}


class DataError(ValueError):
    pass


@lru_cache(maxsize=20000)
def _number(text: str) -> float | int | None:
    cleaned = re.sub(r"[\s €$£%]", "", text).replace(",", ".")
    if not re.fullmatch(r"-?\d+(\.\d+)?", cleaned):
        return None
    value = float(cleaned)
    return int(value) if value.is_integer() else value


def _iso_date(text: str) -> str:
    if re.match(r"^\d{1,2}/\d{1,2}/\d{4}$", text):
        day, month, year = text.split("/")
        return f"{year}-{int(month):02d}-{int(day):02d}"
    return text


def _guess(values: list[Any]) -> str:
    texts = [str(v).strip() for v in values if v is not None and str(v).strip() != ""]
    if not texts:
        return "text"
    if all(isinstance(v, bool) for v in values if v is not None) or all(t.lower() in BOOLEANS for t in texts):
        return "boolean"
    if all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in values if v is not None) or all(_number(t) is not None for t in texts):
        return "number"
    if all(DATE.match(t) for t in texts):
        return "date"
    if all(EMAIL.match(t) for t in texts):
        return "email"
    distinct = set(texts)
    if len(texts) >= 4 and len(distinct) <= max(2, len(texts) // 3) and all(len(t) <= 30 for t in distinct):
        return "enum"
    return "long_text" if sum(len(t) for t in texts) / len(texts) > 60 else "text"


def _number_look(texts: list[str]) -> dict[str, Any]:
    """« 12,90 € » keeps its currency and its two decimals when it is shown again."""
    filled = [text.strip() for text in texts if text.strip()]
    unit = next((sign for sign in "€$£%" if filled and all(sign in text for text in filled)), None)
    decimals = max((len(match[1]) for text in filled if (match := re.search(r"\d[.,](\d{1,2})(?!\d)", text))), default=0)
    return {**({"unit": unit} if unit else {}), **({"decimals": decimals} if unit and decimals else {})}


def _coerce(value: Any, kind: str) -> Any:
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    text = str(value).strip()
    if kind == "number":
        return value if isinstance(value, (int, float)) and not isinstance(value, bool) else _number(text)
    if kind == "boolean":
        return value if isinstance(value, bool) else BOOLEANS.get(text.lower())
    if kind == "date":
        return _iso_date(text)
    return text


def build_entity(name: str, rows: list[dict[str, Any]]) -> dict[str, Any]:
    rows = [row for row in rows if isinstance(row, dict)][:MAX_RECORDS]
    if not rows:
        raise DataError("aucune ligne de données")
    headers: dict[str, str] = {}
    for row in rows:
        for header in row:
            key = slug(header)
            if key and key not in headers.values():
                headers[str(header)] = key
    id_header = next((h for h, key in headers.items() if key == "id"), None)
    fields = []
    for header, key in headers.items():
        if key == "id":
            continue
        kind = _guess([row.get(header) for row in rows])
        field = {"name": key, "label": str(header).strip(), "type": kind}
        if kind == "number":
            field.update(_number_look([str(row.get(header) or "") for row in rows]))
        if kind == "enum":
            field["options"] = sorted({str(row.get(header)).strip() for row in rows if row.get(header) not in (None, "")})[:20]
        fields.append(field)
    if not fields:
        raise DataError("aucune colonne exploitable")
    entity_name = slug(name) or "donnees"
    records = []
    for index, row in enumerate(rows):
        record = {"id": str(row.get(id_header) or f"{entity_name}_{index + 1}") if id_header else f"{entity_name}_{index + 1}"}
        for header, key in headers.items():
            field = next((f for f in fields if f["name"] == key), None)
            if field:
                record[key] = _coerce(row.get(header), field["type"])
        records.append(record)
    label = name.replace("_", " ").replace("-", " ").strip().capitalize() or "Données"
    return {"entity": {"name": entity_name, "label": label, "fields": fields}, "records": records}


def read_data_file(filename: str, raw: bytes) -> list[dict[str, Any]]:
    stem = PurePosixPath(filename.replace("\\", "/")).stem
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", errors="replace")
    if filename.lower().endswith(".json"):
        try:
            payload = json.loads(text)
        except ValueError as exc:
            raise DataError("JSON invalide") from exc
        if isinstance(payload, list):
            return [build_entity(stem, payload)]
        if isinstance(payload, dict) and payload and all(isinstance(v, list) for v in payload.values()):
            return [build_entity(key, rows) for key, rows in payload.items() if rows]
        raise DataError("attendu une liste d’objets, ou un objet dont chaque clé contient une liste")
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=";,\t")
    except csv.Error:
        dialect = csv.excel
        dialect.delimiter = ";" if sample.count(";") > sample.count(",") else ","
    rows = list(csv.DictReader(io.StringIO(text), dialect=dialect))
    return [build_entity(stem, rows)]


def edited_records(entity: dict[str, Any], rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Records typed in the table of ProtoLab: the columns of the object only, one id each."""
    records: list[dict[str, Any]] = []
    seen: set[str] = set()
    for row in rows[:MAX_RECORDS]:
        record_id = str(row.get("id") or "")[:80]
        count = len(records) + 1
        while not record_id or record_id in seen:
            record_id, count = f"{entity['name']}_n{count}", count + 1
        seen.add(record_id)
        record: dict[str, Any] = {"id": record_id}
        for field in entity["fields"]:
            value = row.get(field["name"])
            if isinstance(value, str):
                value = value.strip()[:2000]
                coerced = _coerce(value, field["type"])
                # « à définir » in a column of numbers: kept as typed.
                value = coerced if coerced is not None else value
            record[field["name"]] = value if isinstance(value, (str, int, float, bool)) else ""
        records.append(record)
    return records
