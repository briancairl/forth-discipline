"""Version history of the training schedule (stdlib only).

Every write of the `training-schedule` store key is recorded as a version
(the whole schedule after the write), tagged with who made it:

    manual       the athlete, from the Schedule tab / Designer / race editor
    coach        changes applied from a Coach review (by click or auto mode)
    plan import  a plan file in configs/schedule_sources/ (upload or edit)
    restore      a version restored from this history
    existing     the schedule as it was when the history began

so a plan the coach has adjusted can always be put back. Two rules keep it
useful rather than long:

- Bursts of manual edits (each Designer click is a write) collapse into one
  version: a manual write within MANUAL_COALESCE_SEC of a manual version
  replaces it.
- The version just before a coach change ("your plan before the coach") is
  pinned, and pinned versions survive the MAX_VERSIONS trim (up to
  MAX_PINNED of them).

Kept in its own file (secrets/schedule_history.json), not app_store.json,
because whole-schedule snapshots would bloat the store every request reads.
"""

import json
import os
import threading
import time
import uuid

MAX_VERSIONS = 100
MAX_PINNED = 10
MANUAL_COALESCE_SEC = 10 * 60
SOURCES = ("manual", "coach", "plan import", "restore", "existing")


def _canon(schedule):
    return json.dumps(schedule or [], sort_keys=True, separators=(",", ":"))


def diff_summary(before, after):
    """{added, removed, changed, entries}: entries compared by id."""
    def by_id(sched):
        out = {}
        for i, e in enumerate(sched or []):
            if isinstance(e, dict):
                out[str(e.get("id", f"#{i}"))] = _canon(e)
        return out
    a, b = by_id(before), by_id(after)
    return {"added": len(b.keys() - a.keys()), "removed": len(a.keys() - b.keys()),
            "changed": sum(1 for k in a.keys() & b.keys() if a[k] != b[k]), "entries": len(after or [])}


class ScheduleHistory:
    def __init__(self, path, clock=time.time):
        self.path = path
        self.clock = clock
        self._lock = threading.Lock()

    # ---- file
    def _load(self):
        try:
            with open(self.path) as f:
                data = json.load(f)
        except FileNotFoundError:
            return []
        except json.JSONDecodeError:
            os.replace(self.path, f"{self.path}.corrupt-{int(self.clock())}")
            return []
        return data.get("versions", []) if isinstance(data, dict) else []

    def _save(self, versions):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        tmp = f"{self.path}.tmp-{os.getpid()}-{threading.get_ident()}"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump({"version": 1, "versions": versions}, f, separators=(",", ":"))
        os.replace(tmp, self.path)

    def _version(self, schedule, source, note, prev_schedule):
        return {"id": uuid.uuid4().hex[:12], "at": int(self.clock()), "source": source,
                "note": (note or "")[:200] or None, "pinned": False,
                "summary": diff_summary(prev_schedule, schedule), "schedule": schedule or []}

    @staticmethod
    def _trim(versions):
        if len(versions) <= MAX_VERSIONS:
            return versions
        pinned = [v for v in versions if v.get("pinned")]
        drop_pinned = {v["id"] for v in pinned[:-MAX_PINNED]} if len(pinned) > MAX_PINNED else set()
        keep_pinned = {v["id"] for v in pinned} - drop_pinned
        unpinned = [v for v in versions if v["id"] not in keep_pinned and v["id"] not in drop_pinned]
        room = max(0, MAX_VERSIONS - len(keep_pinned))
        keep = keep_pinned | {v["id"] for v in unpinned[-room:]} if room else keep_pinned
        return [v for v in versions if v["id"] in keep]

    # ---- API
    def record(self, before, after, source="manual", note=None):
        """Records a write that turned `before` into `after`. Returns the
        version written (or updated), or None when nothing changed."""
        source = source if source in SOURCES else "manual"
        with self._lock:
            versions = self._load()
            if not versions:
                if not before and not after:
                    return None
                if before:
                    versions.append({**self._version(before, "existing", "Schedule before the history began", []),
                                     "summary": diff_summary([], before)})
            latest = versions[-1] if versions else None
            if latest is not None and _canon(latest["schedule"]) == _canon(after):
                self._save(versions)
                return None
            if source == "coach" and latest is not None and latest["source"] != "coach":
                latest["pinned"] = True
                latest["pinNote"] = "Your plan before the coach's changes"
            now = int(self.clock())
            if (source == "manual" and latest is not None and latest["source"] == "manual"
                    and not latest.get("pinned") and now - latest["at"] <= MANUAL_COALESCE_SEC):
                prev = versions[-2]["schedule"] if len(versions) >= 2 else []
                latest.update({"at": now, "schedule": after or [], "summary": diff_summary(prev, after),
                               "edits": latest.get("edits", 1) + 1})
                if note:
                    latest["note"] = note[:200]
                v = latest
            else:
                v = self._version(after, source, note, latest["schedule"] if latest else [])
                versions.append(v)
            self._save(self._trim(versions))
            return {k: val for k, val in v.items() if k != "schedule"}

    def list(self):
        """Newest first, without the schedules."""
        with self._lock:
            versions = self._load()
        out = [{k: v for k, v in ver.items() if k != "schedule"} for ver in reversed(versions)]
        if out:
            out[0]["current"] = True
        return out

    def get(self, vid):
        with self._lock:
            return next((v for v in self._load() if v.get("id") == vid), None)
