"""Training-schedule version history (schedule_history.py), on a temp file
with a fake clock."""

import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import schedule_history as sh  # noqa: E402


class Clock:
    def __init__(self):
        self.t = 1_000_000

    def __call__(self):
        return self.t


def sched(*ids, mins=60):
    return [{"id": i, "kind": "single", "date": "2027-01-01", "durationMin": mins} for i in ids]


class HistoryTests(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        self.h = sh.ScheduleHistory(os.path.join(tempfile.mkdtemp(), "secrets", "h.json"), clock=self.clock)

    def test_baseline_then_versions(self):
        self.h.record(sched("a"), sched("a", "b"), "manual")
        vs = self.h.list()
        self.assertEqual([v["source"] for v in vs], ["manual", "existing"])
        self.assertTrue(vs[0]["current"])
        self.assertEqual(vs[0]["summary"], {"added": 1, "removed": 0, "changed": 0, "entries": 2})
        self.assertNotIn("schedule", vs[0])
        self.assertIsNone(self.h.record(sched("a", "b"), sched("a", "b"), "manual"))  # no change

    def test_manual_bursts_coalesce(self):
        self.h.record([], sched("a"), "manual")
        self.clock.t += 60
        self.h.record(sched("a"), sched("a", "b"), "manual")
        self.clock.t += 60
        self.h.record(sched("a", "b"), sched("a", "b", "c"), "manual")
        vs = self.h.list()
        self.assertEqual(len(vs), 1)
        self.assertEqual((vs[0]["edits"], vs[0]["summary"]["added"]), (3, 3))
        self.clock.t += sh.MANUAL_COALESCE_SEC + 1
        self.h.record(sched("a", "b", "c"), sched("a"), "manual")
        self.assertEqual(len(self.h.list()), 2)

    def test_coach_pins_the_plan_before_it_and_restore_brings_it_back(self):
        mine = sched("a", "b")
        self.h.record([], mine, "manual")
        self.h.record(mine, sched("a", mins=40), "coach", "2 changes from the AI review")
        self.clock.t += 30
        self.h.record(sched("a", mins=40), sched("a", mins=30), "coach")
        vs = self.h.list()
        self.assertEqual([v["source"] for v in vs], ["coach", "coach", "manual"])
        self.assertEqual([bool(v["pinned"]) for v in vs], [False, False, True])
        self.assertEqual(self.h.get(vs[-1]["id"])["schedule"], mine)
        # a manual edit right after the coach's isn't merged into the pinned version
        self.h.record(sched("a", mins=30), sched("a", "z", mins=30), "manual")
        self.assertEqual(len(self.h.list()), 4)

    def test_trim_keeps_pinned(self):
        self.h.record([], sched("base"), "manual")
        self.h.record(sched("base"), sched("c0"), "coach")
        for i in range(sh.MAX_VERSIONS + 20):
            self.clock.t += sh.MANUAL_COALESCE_SEC + 1
            self.h.record(sched(f"c{i}"), sched(f"c{i + 1}"), "plan import")
        vs = self.h.list()
        self.assertEqual(len(vs), sh.MAX_VERSIONS)
        self.assertTrue(any(v["pinned"] and self.h.get(v["id"])["schedule"] == sched("base") for v in vs))

    def test_corrupt_file_is_set_aside(self):
        os.makedirs(os.path.dirname(self.h.path), exist_ok=True)
        with open(self.h.path, "w") as f:
            f.write("{nope")
        self.assertEqual(self.h.list(), [])
        self.h.record([], sched("a"), "manual")
        self.assertEqual(len(self.h.list()), 1)


if __name__ == "__main__":
    unittest.main()
