"""User tests of the prototype: the tests (a frozen version and its tasks), the sessions of the
participants, what is recorded in each, and what comes out of them all.

A participant takes the test in an exported file, away from ProtoLab, and sends back a file of results:
`read_results` makes a session of it. That file comes from outside: nothing in it is taken as it is.

    test    = {"id", "name", "created_at", "version_id", "version_label", "flow": {"id", "name"} | None,
               "profile", "scenario", "device", "tasks": [task, …]}
    task    = {"id", "title", "instruction", "start": screen | None, "goals": [screens], "path": [screens]}
    session = {"id", "test_id", "participant", "version_id", "version_label", "screens": {id: name},
               "created_at", "started_at", "ended_at", "tasks": [task + result, …], "events": […], "notes": […], "last_seq",
               "run": id given by the participant's file, so that it is not imported twice}

The values typed by a participant are never recorded, only the name of the field.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from statistics import mean, median
from typing import Any

from mapline_reader import _walk, screen_id
from wording import plural

EVENT_TYPES = ("screen", "click", "miss", "input", "error", "goal", "task_start", "task_end")
RESULTS = ("success", "help", "fail")
NOTE_KINDS = {"block": "Bloque", "friction": "Gêne", "quote": "Verbatim", "idea": "Idée", "help": "Aide donnée", "note": "Note"}
SCENARIOS = ("normal", "empty", "loading", "error")
DEVICES = ("auto", "mobile", "desktop")
MAX_EVENTS = 20000
MAX_TASKS = 30
MAX_PATHS = 6


class TestError(ValueError):
    __test__ = False  # not a test class for pytest


def _text(value: Any, limit: int) -> str:
    return str(value or "").strip()[:limit]


# --- Tasks ------------------------------------------------------------------------------------------


def clean_tasks(raw: Any, new_id: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        raise TestError("Tâches invalides.")
    if len(raw) > MAX_TASKS:
        raise TestError(f"{MAX_TASKS} tâches au plus par test.")
    tasks, used = [], set()
    for item in raw:
        if not isinstance(item, dict):
            raise TestError("Tâche invalide.")
        task_id = item.get("id") if isinstance(item.get("id"), str) and re.fullmatch(r"[a-z0-9_-]{1,64}", item["id"]) else new_id()
        if task_id in used:
            task_id = new_id()
        used.add(task_id)
        tasks.append({
            "id": task_id,
            "title": _text(item.get("title"), 120) or f"Tâche {len(tasks) + 1}",
            "instruction": _text(item.get("instruction"), 2000),
            "start": _text(item.get("start"), 200) or None,
            "goals": [_text(screen, 200) for screen in item.get("goals") or [] if screen][:20],
            "path": [_text(screen, 200) for screen in item.get("path") or [] if screen][:60],
        })
    return tasks


def flow_screens(sitemap: dict[str, Any], flow_id: str) -> dict[str, str]:
    """Card of a flow → the screen it is linked to."""
    linked: dict[str, str] = {}
    for screen, _, _ in _walk(sitemap["roots"] + sitemap["globals"]):
        for link in screen.get("links") or []:
            if link["kind"] == "node" and link["docId"] == flow_id:
                linked.setdefault(link["id"], screen_id(screen["id"]))
    return linked


def tasks_from_flow(doc: dict[str, Any], sitemap: dict[str, Any], available: set[str], new_id: Any) -> list[dict[str, Any]]:
    """One task per path of the flow that goes through different screens: a choice (« Déjà patient ? »)
    gives a variant. Cards without a screen of the prototype are passed over."""
    linked = {card: screen for card, screen in flow_screens(sitemap, doc["id"]).items() if screen in available}
    nodes = {node["id"]: node for node in doc["flow"]["nodes"]}
    outgoing: dict[str, list[dict[str, str]]] = {}
    targets = set()
    for link in doc["flow"]["links"]:
        outgoing.setdefault(link["from"], []).append(link)
        targets.add(link["to"])
    starts = [node_id for node_id, node in nodes.items() if node["kind"] == "start"] or [node_id for node_id in nodes if node_id not in targets]
    found: list[tuple[list[str], list[str]]] = []

    def visit(node_id: str, seen: tuple[str, ...], path: list[str], choices: list[str]) -> None:
        if len(found) >= 200:
            return
        screen = linked.get(node_id)
        if screen and (not path or path[-1] != screen):
            path = path + [screen]
        following = [link for link in outgoing.get(node_id) or [] if link["to"] not in seen and link["to"] != node_id]
        if not following:
            found.append((path, choices))
            return
        for link in following:
            taken = choices + [f"{nodes[node_id]['text']} {link['label']}".strip()] if nodes[node_id]["kind"] == "choice" and link["label"] else choices
            visit(link["to"], seen + (node_id,), path, taken)

    for start in starts[:3]:
        visit(start, (), [], [])
    tasks, known = [], set()
    for path, choices in sorted(found, key=lambda item: -len(item[0])):
        if not path or tuple(path) in known:
            continue
        known.add(tuple(path))
        title = doc["name"] if not tasks else f"{doc['name']} · {', '.join(choices) or 'autre chemin'}"
        tasks.append({"id": new_id(), "title": title[:120], "instruction": "", "start": path[0], "goals": [path[-1]] if len(path) > 1 else [], "path": path})
        if len(tasks) >= MAX_PATHS:
            break
    return tasks


# --- Sessions -----------------------------------------------------------------------------------------


RESULTS_FORMAT = "protolab-resultats"
_ID = re.compile(r"[a-z0-9_-]{1,64}")


def _moment(value: Any) -> datetime | None:
    try:
        moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return moment.astimezone(timezone.utc) if moment.tzinfo else None
    except (ValueError, OverflowError):
        return None


def results_of(raw: Any, project_id: str) -> str:
    """The test a file of results answers to; refused when it is not one of this project."""
    if not isinstance(raw, dict) or raw.get("format") != RESULTS_FORMAT:
        raise TestError("Ce n’est pas un fichier de résultats d’un test ProtoLab.")
    if raw.get("project") != project_id:
        raise TestError("Ces résultats viennent d’un autre projet.")
    if not all(isinstance(raw.get(key), str) and _ID.fullmatch(raw[key]) for key in ("test", "run", "version")):
        raise TestError("Ce fichier de résultats est abîmé.")
    return raw["test"]


def read_results(raw: dict[str, Any], test: dict[str, Any], version: dict[str, Any] | None, participant: str, session_id: str, new_id: Any, at: str) -> dict[str, Any]:
    """The session told by a participant's file, already recognised by `results_of`. `version`: the
    model the participant saw, None when it was deleted since."""
    if not isinstance(raw.get("events"), list) or not raw["events"] or not isinstance(raw.get("tasks"), list) or not raw["tasks"]:
        raise TestError("Ce fichier ne contient aucun résultat.")
    if version:
        screens = {screen["id"]: screen["name"] for screen in version["screens"]}
        label = (version.get("version") or {}).get("label") or ""
    else:
        told = raw.get("screens") if isinstance(raw.get("screens"), dict) else {}
        screens = {_text(key, 200): _text(name, 200) for key, name in list(told.items())[:2000]}
        label = _text(raw.get("version_label"), 120)
    now = datetime.fromisoformat(at)
    started = min(_moment(raw.get("started_at")) or now, now)
    session = {
        "id": session_id, "test_id": test["id"], "run": raw["run"], "participant": participant,
        "version_id": raw["version"], "version_label": label, "screens": screens,
        "profile": test.get("profile"), "scenario": test.get("scenario") or "normal",
        "device": raw["device"] if raw.get("device") in DEVICES else "auto",
        "created_at": at, "started_at": started.isoformat(), "ended_at": None, "last_seq": 0,
        "tasks": [{**task, "result": None, "result_by": None, "ease": None, "gave_up": False} for task in clean_tasks(raw["tasks"], new_id)],
        "events": [], "notes": [],
    }
    add_events(session, raw["events"])
    if not any(run["started"] for run in task_runs(session)):
        raise TestError("Ce fichier ne contient aucun résultat.")
    last = max(event["t"] for event in session["events"])
    end_session(session, (started + timedelta(milliseconds=last)).isoformat())
    comment = _text(raw.get("comment"), 2000)
    if comment:
        # Said once at the end: about the screen where a task failed, if there is one.
        stuck = [run["last_screen"] for run in task_runs(session) if run["result"] == "fail" and run["last_screen"]]
        session["notes"].append({"id": new_id(), "kind": "quote", "text": comment, "screen": stuck[-1] if stuck else None, "task": None, "t": last})
    return session


def _number(value: Any, low: float, high: float) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
        return None
    return min(max(value, low), high)


def add_events(session: dict[str, Any], raw: list[Any]) -> None:
    """Adds what the participant's file saw. Each event has a number: one told twice counts once."""
    tasks = {task["id"]: task for task in session["tasks"]}
    for item in raw:
        if not isinstance(item, dict) or item.get("type") not in EVENT_TYPES or not isinstance(item.get("seq"), int):
            raise TestError("Événement invalide.")
        if item["seq"] <= session["last_seq"] or len(session["events"]) >= MAX_EVENTS:
            continue
        session["last_seq"] = item["seq"]
        event: dict[str, Any] = {"type": item["type"], "t": int(_number(item.get("t"), 0, 86_400_000) or 0)}
        for key, limit in (("screen", 200), ("overlay", 200), ("node", 200), ("label", 120), ("task", 64)):
            if item.get(key):
                event[key] = _text(item[key], limit)
        for key in ("x", "y"):
            value = _number(item.get(key), 0, 1)
            if value is not None:
                event[key] = round(value, 4)
        if event["type"] == "task_end":
            task = tasks.get(event.get("task") or "")
            if task:
                task["gave_up"] = bool(item.get("gave_up"))
                event["gave_up"] = task["gave_up"]
                ease = _number(item.get("ease"), 1, 7)
                if ease is not None:
                    task["ease"] = int(ease)
        session["events"].append(event)


def elapsed(session: dict[str, Any], at: str) -> int:
    if not session.get("started_at"):
        return 0
    return max(0, int((datetime.fromisoformat(at) - datetime.fromisoformat(session["started_at"])).total_seconds() * 1000))


def where(session: dict[str, Any]) -> tuple[str | None, str | None]:
    """The screen and the task of the participant now."""
    screen = task = None
    for event in session["events"]:
        if event["type"] == "screen":
            screen = event.get("overlay") or event.get("screen")
        elif event["type"] == "task_start":
            task = event.get("task")
        elif event["type"] == "task_end":
            task = None
    return screen, task


def end_session(session: dict[str, Any], at: str) -> None:
    """Closes the session. A task still under way ends with it, so that it counts in the results:
    the observer says how it went; without that, only a goal already reached tells."""
    if session.get("ended_at"):
        return
    task = where(session)[1]
    if task:
        last = max((event["t"] for event in session["events"]), default=0)
        session["events"].append({"type": "task_end", "t": max(last, elapsed(session, at)), "task": task, "gave_up": False, "cut": True})
    session["ended_at"] = at


def add_note(session: dict[str, Any], kind: str, text: str, note_id: str, screen: str | None = None) -> None:
    if kind not in NOTE_KINDS:
        raise TestError("Type de note inconnu.")
    if not _text(text, 2000):
        raise TestError("Écrivez la note d’abord.")
    session["notes"].append({"id": note_id, "kind": kind, "text": _text(text, 2000), "screen": screen if screen in session["screens"] else where(session)[0],
                             "task": None, "t": elapsed(session, session["ended_at"] or session["started_at"])})


def set_result(session: dict[str, Any], task_id: str, result: str | None) -> None:
    task = next((task for task in session["tasks"] if task["id"] == task_id), None)
    if task is None:
        raise TestError("Tâche inconnue.")
    if result is not None and result not in RESULTS:
        raise TestError("Résultat inconnu.")
    task["result"] = result
    task["result_by"] = "observer" if result else None


# --- What a session shows ---------------------------------------------------------------------------------


def task_runs(session: dict[str, Any]) -> list[dict[str, Any]]:
    """Each task of a session as it went: duration, screens, clicks, detours and result. Without a
    result set by the observer: a task given up is a failure, a task whose goal was reached a success."""
    runs = []
    for task in session["tasks"]:
        started = ended = None
        clicks = misses = errors = 0
        path: list[str] = []
        begun = 0  # 1 once the path holds the screen the task starts on: being there is not a detour
        goal = False
        current = cut = False
        shown: str | None = None  # the screen already there when the task starts
        for event in session["events"]:
            if event["type"] == "screen":
                shown = event.get("overlay") or event.get("screen")
            if event["type"] == "task_start":
                current = event.get("task") == task["id"]
                if current and started is None:
                    started = event["t"]
                    path = [shown] if shown else []
                    begun = len(path)
                continue
            if not current:
                continue
            ended = event["t"]
            if event["type"] == "task_end":
                current = False
                cut = bool(event.get("cut"))
            elif event["type"] == "click":
                clicks += 1
            elif event["type"] == "miss":
                clicks += 1
                misses += 1
            elif event["type"] == "error":
                errors += 1
            elif event["type"] == "goal":
                goal = True
            elif event["type"] == "screen":
                screen = event.get("overlay") or event.get("screen")
                if screen and (not path or path[-1] != screen):
                    path.append(screen)
        finished = started is not None and not current
        helped = any(note["kind"] == "help" and note.get("task") == task["id"] for note in session["notes"])
        result = task.get("result")
        if not result and finished and (goal or not cut):
            result = "fail" if task.get("gave_up") else ("help" if helped else "success") if goal or not task["goals"] else "fail"
        expected = task.get("path") or []
        runs.append({
            "id": task["id"], "title": task["title"], "started": started is not None, "finished": finished,
            "duration": (ended or started) - started if started is not None else None,
            "clicks": clicks, "misses": misses, "errors": errors, "path": path, "expected": expected,
            "detours": [screen for screen in path[begun:] if screen not in expected] if expected else [],
            "goal": goal, "result": result, "result_by": task.get("result_by"), "ease": task.get("ease"),
            "last_screen": path[-1] if path else None,
        })
    return runs


def screen_times(session: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Per screen: how many visits, how long (during the tasks), clicks without effect, form errors."""
    screens: dict[str, dict[str, Any]] = {}
    current = None
    since = 0
    running = False

    def row(screen: str) -> dict[str, Any]:
        return screens.setdefault(screen, {"visits": 0, "time": 0, "clicks": [], "misses": 0, "errors": 0})

    for event in session["events"]:
        if event["type"] in ("screen", "task_end", "task_start"):
            if current and running:
                row(current)["time"] += max(0, event["t"] - since)
            since = event["t"]
            if event["type"] == "task_start":
                running = True
            elif event["type"] == "task_end":
                running = False
        if event["type"] == "screen":
            current = event.get("overlay") or event.get("screen")
            if current and running:
                row(current)["visits"] += 1
        elif event["type"] == "task_start" and current:
            row(current)["visits"] += 1
        elif event["type"] in ("click", "miss") and running:
            screen = event.get("overlay") or event.get("screen")
            if screen:
                if event["type"] == "miss":
                    row(screen)["misses"] += 1
                if "x" in event and "y" in event:
                    row(screen)["clicks"].append({"x": event["x"], "y": event["y"], "miss": event["type"] == "miss", "label": event.get("label", "")})
        elif event["type"] == "error" and running and event.get("screen"):
            row(event["screen"])["errors"] += 1
    return screens


def session_summary(session: dict[str, Any]) -> dict[str, Any]:
    runs = task_runs(session)
    durations = [run["duration"] for run in runs if run["duration"] is not None]
    return {
        "time": sum(durations) if durations else None,
        "id": session["id"], "test_id": session["test_id"], "participant": session["participant"], "created_at": session["created_at"],
        "started_at": session["started_at"], "ended_at": session["ended_at"], "version_label": session["version_label"], "version_id": session["version_id"],
        "tasks": len(runs), "done": sum(run["finished"] for run in runs), "success": sum(run["result"] == "success" for run in runs),
        "help": sum(run["result"] == "help" for run in runs), "fail": sum(run["result"] == "fail" for run in runs), "notes": len(session["notes"]),
    }


def session_view(session: dict[str, Any]) -> dict[str, Any]:
    return {**session, "runs": task_runs(session)}


# --- All the sessions of a test ------------------------------------------------------------------------------


def synthesis(test: dict[str, Any], sessions: list[dict[str, Any]]) -> dict[str, Any]:
    """Success, time and ease of each task; and, screen by screen, where the participants got stuck.

    A screen « bloque » when a task failed there or an observer noted a block; it is a « gêne » when
    someone needed help, said so in a note, had a form refused, or when at least half of its visitors
    clicked where nothing happens. Each screen says why it is marked."""
    sessions = [session for session in sessions if session.get("started_at")]
    all_runs = {session["id"]: task_runs(session) for session in sessions}
    order = [task["id"] for task in test["tasks"]]
    titles = {task["id"]: task["title"] for task in test["tasks"]}
    for session in sessions:
        for task in session["tasks"]:
            if task["id"] not in titles:
                order.append(task["id"])
                titles[task["id"]] = f"{task['title']} (retirée du test)"
    tasks = []
    for task_id in order:
        runs = [run for runs in all_runs.values() for run in runs if run["id"] == task_id and run["finished"]]
        eases = [run["ease"] for run in runs if run["ease"]]
        times = [run["duration"] for run in runs if run["duration"] is not None]
        tasks.append({
            "id": task_id, "title": titles[task_id], "count": len(runs),
            "success": sum(run["result"] == "success" for run in runs), "help": sum(run["result"] == "help" for run in runs),
            "fail": sum(run["result"] == "fail" for run in runs),
            "time": int(median(times)) if times else None, "ease": round(mean(eases), 1) if eases else None,
            "misses": sum(run["misses"] for run in runs), "detoured": sum(bool(run["detours"]) for run in runs),
        })
    names: dict[str, str] = {}
    for session in sorted(sessions, key=lambda item: item["created_at"]):
        names.update(session["screens"])
    screens: dict[str, dict[str, Any]] = {}

    def row(screen: str) -> dict[str, Any]:
        return screens.setdefault(screen, {"id": screen, "name": names.get(screen, screen), "visitors": [], "times": [], "misses": 0, "missed_by": 0,
                                           "errors": 0, "failed": [], "helped": [], "notes": [], "clicks": []})

    for session in sessions:
        who = session["participant"]
        for screen, data in screen_times(session).items():
            item = row(screen)
            if data["visits"]:
                item["visitors"].append(who)
                item["times"].append(data["time"])
            item["misses"] += data["misses"]
            item["missed_by"] += bool(data["misses"])
            item["errors"] += data["errors"]
            item["clicks"] += [{**click, "version": session["version_id"]} for click in data["clicks"]]
        for run in all_runs[session["id"]]:
            if run["finished"] and run["result"] == "fail" and run["last_screen"]:
                row(run["last_screen"])["failed"].append(who)
        for note in session["notes"]:
            if note.get("screen"):
                row(note["screen"])["notes"].append({**note, "participant": who})
                if note["kind"] == "help":
                    row(note["screen"])["helped"].append(who)
    rank = {screen: index for index, screen in enumerate(dict.fromkeys(screen for task in test["tasks"] for screen in task.get("path") or []))}
    out = []
    for item in screens.values():
        kinds = [note["kind"] for note in item["notes"]]
        reasons = []
        level = "fluid"
        if item["failed"]:
            reasons.append(plural(len(item["failed"]), "échec sur cet écran", "échecs sur cet écran"))
        if "block" in kinds:
            reasons.append(plural(kinds.count("block"), "blocage noté", "blocages notés"))
        if reasons:
            level = "block"
        minor = []
        if item["helped"]:
            minor.append(plural(len(item["helped"]), "aide donnée", "aides données"))
        if "friction" in kinds:
            minor.append(plural(kinds.count("friction"), "gêne notée", "gênes notées"))
        if item["errors"]:
            minor.append(plural(item["errors"], "saisie refusée", "saisies refusées"))
        if item["visitors"] and item["missed_by"] * 2 >= len(item["visitors"]) and item["misses"]:
            minor.append(plural(item["misses"], "clic sans effet", "clics sans effet"))
        if minor and level == "fluid":
            level = "friction"
        times = item.pop("times")
        out.append({**item, "visitors": len(item["visitors"]), "time": int(median(times)) if times else None, "level": level, "reasons": reasons + minor})
    weight = {"block": 0, "friction": 1, "fluid": 2}
    out.sort(key=lambda item: (rank.get(item["id"], len(rank)), weight[item["level"]], item["name"].lower()))
    return {
        "sessions": len(sessions), "participants": [session["participant"] for session in sessions],
        # Those who did every task they were given.
        "succeeded": sum(all(run["result"] in ("success", "help") for run in runs) for runs in all_runs.values()),
        "versions": list(dict.fromkeys(session["version_label"] for session in sessions)),
        "tasks": tasks, "screens": out,
        "quotes": [{**note, "participant": session["participant"], "screen_name": names.get(note.get("screen") or "", "")}
                   for session in sessions for note in session["notes"] if note["kind"] == "quote" and note["text"]],
    }
