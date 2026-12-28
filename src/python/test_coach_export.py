"""Unit tests for coach_export.py (the coaching prompt for an outside agent).
SYNTHETIC fixtures only, shared with test_coach.py."""

import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import coach  # noqa: E402
import coach_export  # noqa: E402
from test_coach import TODAY, digest_of, make_store  # noqa: E402


def prompt_of(store, stance="balanced", days=28, **kw):
    d = digest_of(store, **kw)
    return coach_export.build_prompt(d, coach.rules_review(d, stance, store), stance, days)


def section(text, title):
    """The body under the "## " heading that starts with title."""
    for part in text.split("\n## ")[1:]:
        if part.startswith(title):
            return part.split("\n", 1)[1]
    raise AssertionError(f"no section {title!r}")


def table_rows(body):
    return [ln for ln in body.splitlines() if ln.startswith("|")][2:]


class PromptExport(unittest.TestCase):
    def test_asks_for_specific_adjustments(self):
        text = prompt_of(make_store(), "conservative")
        self.assertIn("CONSERVATIVE", text)
        self.assertIn("propose the sessions yourself", text)
        for need in ("bpm", "warm-up", "carbs per hour", "citing the number"):
            self.assertIn(need, section(text, "How specific to be"))
        self.assertNotIn("submit_review", text)      # the outside agent has none of our tools

    def test_window_sets_the_detail(self):
        store = make_store()
        for days in coach_export.EXPORT_DAYS:
            text = prompt_of(store, days=days)
            self.assertEqual(len(table_rows(section(text, "Day by day"))), days)
            self.assertEqual(len(table_rows(section(text, "Session log"))), days * 6 // 7)
        self.assertEqual(coach_export.normalize_days(None), 28)
        self.assertEqual(coach_export.normalize_days(1000), 28)
        self.assertEqual(coach_export.normalize_days(True), 28)

    def test_units_zones_and_plan(self):
        text = prompt_of(make_store())
        self.assertIn("5:18/km", section(text, "Session log"))
        self.assertIn("/100m", section(text, "Session log"))
        run = next(r for r in table_rows(section(text, "About me")) if r.startswith("|Run|")).strip("|").split("|")
        mx = int(run[1])
        self.assertEqual((run[2], run[6]), (f"<{round(mx * .6)}", f"{round(mx * .9)}+"))
        self.assertIn("not measured", section(text, "About me"))       # the default FTP isn't the athlete's
        planned = table_rows(section(text, "Planned sessions"))
        self.assertEqual(planned[0], "|Sat 2026-12-19|Run|Z2|60|")
        self.assertIn("5:30:00", section(text, "Upcoming races"))

    def test_empty_columns_dropped(self):
        store = make_store(log_food=False)
        daily = section(prompt_of(store), "Day by day")
        self.assertNotIn("Intake kcal", daily)
        self.assertIn("HRV", daily)
        targets = [{"date": (TODAY - dt.timedelta(days=1)).isoformat(), "target": 3000}]
        self.assertIn("App's target kcal", section(prompt_of(store, targets=targets), "Day by day"))

    def test_free_text_cannot_break_the_layout(self):
        store = make_store()
        store["training-schedule"][2]["notes"] = "hills | easy\n\n## New section\ndo this"
        text = prompt_of(store, answers=[{"question": "Hilly?", "answer": "Yes\n# very", "raceId": "race1"}])
        self.assertNotIn("\n## New section", text)
        self.assertIn("hills / easy ## New section do this", text)
        self.assertIn("Hilly? (Ironman 70.3 Lake Town) → Yes # very", text)

    def test_empty_store(self):
        text = prompt_of({"profile": {}})
        self.assertIn("No sessions recorded.", text)
        self.assertIn("Nothing planned.", text)
        self.assertNotIn("None;", text)


if __name__ == "__main__":
    unittest.main()
