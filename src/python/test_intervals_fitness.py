"""Unit tests for intervals_fitness.py (synthetic data only)."""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import intervals_fitness as fit  # noqa: E402


def well(d, ctl, atl, **extra):
    return {"id": d, "ctl": ctl, "atl": atl, **extra}


class FakeIntervals:
    """wellness.json stand-in: returns records for the asked range from a
    dict of date -> (ctl, atl), and records every call."""

    def __init__(self, data):
        self.data = data
        self.calls = []

    def __call__(self, oldest, newest):
        self.calls.append((oldest, newest))
        return [well(d, *v) for d, v in sorted(self.data.items()) if oldest <= d <= newest]


class Store:
    def __init__(self, cache=None):
        self.cache = cache if cache is not None else {}
        self.saves = 0

    def load(self):
        return self.cache

    def update(self, fn):
        fn(self.cache)
        self.saves += 1
        return self.cache


def run(store, api, today, days, **kw):
    return fit.sync_fitness(store.load, store.update, api, today, days, **kw)


class FitnessPointTests(unittest.TestCase):
    def test_keeps_only_fitness_fields(self):
        p = fit.fitness_point(well("2026-12-01", 50.5, 60, rampRate=2.1, sleepSecs=28000, ctlLoad=55, atlLoad=70))
        self.assertEqual(p, {"ctl": 50.5, "atl": 60.0, "rampRate": 2.1, "ctlLoad": 55.0, "atlLoad": 70.0})

    def test_recovery_numbers_kept(self):
        p = fit.fitness_point({"id": "2026-12-01", "ctl": 50, "atl": 40, "hrv": 62.5, "restingHR": 46})
        self.assertEqual((p["hrv"], p["restingHR"]), (62.5, 46.0))
        # A record with only recovery numbers is still worth caching.
        self.assertEqual(fit.fitness_point({"id": "2026-12-01", "restingHR": 48}), {"restingHR": 48.0})

    def test_record_without_any_numbers_is_none(self):
        self.assertIsNone(fit.fitness_point({"id": "2026-12-01", "sleepSecs": 28000}))
        self.assertIsNone(fit.fitness_point({"id": "2026-12-01", "ctl": "x", "atl": True}))
        self.assertIsNone(fit.fitness_point(None))


class SyncTests(unittest.TestCase):
    def test_first_sync_imports_whole_window_in_one_request(self):
        api = FakeIntervals({"2026-12-08": (40, 50), "2026-12-10": (41, 45)})
        store = Store()
        series, fetched = run(store, api, "2026-12-10", 3)
        self.assertEqual(api.calls, [("2026-12-08", "2026-12-10")])
        self.assertEqual(fetched, 3)
        self.assertEqual([r["date"] for r in series], ["2026-12-08", "2026-12-10"])
        self.assertEqual(series[0]["form"], -10)
        # A day intervals.icu had nothing for is cached as None (asked once).
        self.assertIn("2026-12-09", store.cache["fitness_by_date"])
        self.assertIsNone(store.cache["fitness_by_date"]["2026-12-09"])

    def test_cached_history_not_refetched_without_live(self):
        api = FakeIntervals({"2026-12-01": (40, 50)})
        store = Store()
        run(store, api, "2026-12-10", 10)
        api.calls.clear()
        series, fetched = run(store, api, "2026-12-10", 10, live=False)
        self.assertEqual((api.calls, fetched), ([], 0))
        self.assertEqual(series[0]["ctl"], 40)

    def test_live_refetches_only_recent_days(self):
        api = FakeIntervals({d: (40, 50) for d in fit.date_range("2026-11-01", "2026-12-10")})
        store = Store()
        run(store, api, "2026-12-10", 40)
        api.data["2026-12-09"] = (44, 70)  # a late-synced workout changed yesterday
        api.calls.clear()
        series, fetched = run(store, api, "2026-12-10", 40)
        self.assertEqual(api.calls, [("2026-12-03", "2026-12-10")])
        self.assertEqual(fetched, 8)
        self.assertEqual(next(r for r in series if r["date"] == "2026-12-09")["atl"], 70)

    def test_longer_window_fetches_only_the_missing_older_part_plus_live(self):
        api = FakeIntervals({})
        store = Store()
        run(store, api, "2026-12-10", 30)
        api.calls.clear()
        run(store, api, "2026-12-10", 60, live=False)
        self.assertEqual(api.calls, [("2026-10-12", "2026-11-10")])

    def test_refresh_refetches_everything(self):
        api = FakeIntervals({})
        store = Store()
        run(store, api, "2026-12-10", 30)
        api.calls.clear()
        _, fetched = run(store, api, "2026-12-10", 30, refresh=True)
        self.assertEqual(fetched, 30)
        self.assertEqual(api.calls, [("2026-11-11", "2026-12-10")])

    def test_old_cache_version_is_reimported(self):
        api = FakeIntervals({"2026-12-10": (40, 50)})
        store = Store({"fitness_by_date": {"2026-11-01": {"ctl": 1, "atl": 1}, "2026-12-10": {"ctl": 1, "atl": 1}}})
        series, fetched = run(store, api, "2026-12-10", 3, live=False)
        self.assertEqual((fetched, store.cache["fitness_version"]), (3, fit.FITNESS_CACHE_VERSION))
        self.assertEqual(series[-1]["ctl"], 40)
        self.assertNotIn("2026-11-01", store.cache["fitness_by_date"])  # stale points dropped
        api.calls.clear()
        run(store, api, "2026-12-10", 3, live=False)
        self.assertEqual(api.calls, [])

    def test_days_clamped(self):
        api = FakeIntervals({})
        _, fetched = run(Store(), api, "2026-12-10", 100000)
        self.assertEqual(fetched, fit.FITNESS_MAX_DAYS)


class MergeTests(unittest.TestCase):
    def test_extra_records_kept_but_never_blank_a_real_point(self):
        cache = {"fitness_by_date": {"2026-12-05": {"ctl": 30, "atl": 30}}}
        fit.merge_wellness(cache, [well("2026-12-05", 31, 29), {"id": "2026-12-06", "sleepSecs": 1}], ["2026-12-01"])
        self.assertEqual(cache["fitness_by_date"]["2026-12-05"], {"ctl": 31.0, "atl": 29.0})
        self.assertNotIn("2026-12-06", cache["fitness_by_date"])
        self.assertIsNone(cache["fitness_by_date"]["2026-12-01"])


if __name__ == "__main__":
    unittest.main()
