"""
Unit tests for coach.py — SYNTHETIC fixtures only (never the athlete's real store).
No network: the Claude API is replaced by a scripted fake. Run from the project root:

    python3 -m unittest discover -s src/python -p 'test_*.py'
"""
import copy
import datetime as dt
import json
import os
import random
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import coach  # noqa: E402

TODAY = dt.date(2026, 12, 18)


def make_store(seed=1, days=84, weight_drift_kg_per_day=0.0, hrv_drop=0.0, rhr_rise=0.0, protein_g=120,
               ctl_ramp=0.3, goal_time="5:30:00", profile_extra=None, log_food=True):
    """~12 weeks of a triathlete: runs/rides/swims with HR, distance and
    power on intervals.icu, food log, weigh-ins, HRV / resting HR, CTL/ATL,
    a schedule with a 70.3 race in 10 weeks and a few planned sessions."""
    rng = random.Random(seed)
    acts, nutrition, weights, wellness = [], {}, {}, []
    w = 75.0
    ctl, atl = 50.0, 50.0
    start = TODAY - dt.timedelta(days=days)
    for i in range(days):
        d = start + dt.timedelta(days=i)
        ds = d.isoformat()
        wd = d.weekday()
        day_kcal = 0
        plan = {0: None, 1: ("Run", 50, 145, 10.0), 2: ("Ride", 75, 135, 30.0), 3: ("Swim", 45, 130, 2.2),
                4: ("Run", 40, 140, 8.0), 5: ("Ride", 180, 132, 30.0), 6: ("Run", 95, 142, 10.5)}[wd]
        if plan:
            sport, mins, hr, speed = plan
            mins = mins * (1 + 0.004 * i)
            km = speed * mins / 60 if sport != "Swim" else 2.5 * mins / 45
            if sport == "Run":
                km = mins / 5.3   # 5:18 / km
            kcal = {"Run": 11, "Ride": 9, "Swim": 9}[sport] * mins
            day_kcal += kcal
            acts.append({"id": f"i{i}", "type": sport, "start_date_local": f"{ds}T07:00:00",
                         "moving_time": int(mins * 60), "calories": kcal, "average_heartrate": hr + rng.randint(-4, 4),
                         "max_heartrate": hr + 25, "distance": km * 1000,
                         "icu_hr_zone_times": [mins * 60 * 0.2, mins * 60 * 0.6, mins * 60 * 0.12, mins * 60 * 0.06,
                                               mins * 60 * 0.02],
                         "icu_average_watts": 190 if sport == "Ride" else None,
                         "icu_weighted_avg_watts": 205 if sport == "Ride" else None,
                         "icu_training_load": mins * 0.9})
        if log_food:
            nutrition[ds] = {"manual": None, "macrosfirst": {"calories": 2500 + day_kcal * 0.9, "protein": protein_g,
                                                             "carbs": 300 + day_kcal * 0.18, "fat": 80}}
        w += weight_drift_kg_per_day
        if rng.random() < 0.8:
            weights[ds] = round(w + rng.gauss(0, 0.25), 2)
        ctl += ctl_ramp
        atl = ctl + rng.gauss(-8, 3)
        late = i >= days - 7
        wellness.append({"id": ds, "ctl": round(ctl, 1), "atl": round(atl, 1),
                         "hrv": round(70 - (hrv_drop if late else 0) + rng.gauss(0, 3), 1),
                         "restingHR": round(48 + (rhr_rise if late else 0) + rng.gauss(0, 1), 1)})
    race_date = (TODAY + dt.timedelta(days=70)).isoformat()
    schedule = [
        {"id": "race1", "kind": "race", "raceDate": race_date, "notes": "Ironman 70.3 Lake Town", "durationMin": 330,
         "activityType": "Other", "carbLoadDays": 1, "goalTime": goal_time},
        {"id": "race2", "kind": "race", "raceDate": (TODAY + dt.timedelta(days=200)).isoformat(),
         "notes": "City Marathon", "durationMin": 210, "activityType": "Run"},
        {"id": "rec1", "kind": "recurring", "activityType": "Run", "zone": 2, "durationMin": 60,
         "daysOfWeek": [2, 4, 6], "startDate": (TODAY - dt.timedelta(days=30)).isoformat(), "endDate": None},
    ]
    profile = {"sex": "male", "age": 38, "heightCm": 180, "weightKg": 75, "goal": "maintain",
               "proteinGPerKg": 1.0, "carbProfile": "athlete"}
    profile.update(profile_extra or {})
    return {"profile": profile, "nutrition-log": nutrition, "weight-log": weights,
            "intervals-cache": {"activities": acts, "wellness": wellness, "syncedDates": []},
            "strava-cache": {"activities": [], "syncedDates": []},
            "training-schedule": schedule}


def digest_of(store, **kw):
    return coach.build_digest(store, today=TODAY, **kw)


class GoalTimeParsing(unittest.TestCase):
    def test_formats(self):
        self.assertEqual(coach.parse_goal_time("5:30"), 5 * 3600 + 30 * 60)
        self.assertEqual(coach.parse_goal_time("3:05:30"), 3 * 3600 + 5 * 60 + 30)
        self.assertEqual(coach.parse_goal_time("45m"), 45 * 60)
        self.assertEqual(coach.parse_goal_time("1h 5m 30s"), 3930)
        self.assertEqual(coach.parse_goal_time("1h05"), 3900)
        self.assertIsNone(coach.parse_goal_time("5:75"))
        self.assertIsNone(coach.parse_goal_time("fast"))
        self.assertIsNone(coach.parse_goal_time(""))

    def test_race_profiles(self):
        self.assertEqual(coach.race_profile({"notes": "IRONMAN 70.3 Muncie"})["legs"]["Ride"], 90.0)
        self.assertEqual(coach.race_profile({"notes": "Ironman Lake Placid"})["legs"]["Run"], 42.2)
        self.assertEqual(coach.race_profile({"notes": "Half Marathon"})["legs"], {"Run": 21.0975})
        self.assertEqual(coach.race_profile({"notes": "Spring Marathon"})["legs"], {"Run": 42.195})
        p = coach.race_profile({"notes": "Local hill race", "activityType": "Run", "raceDistanceKm": "12"})
        self.assertEqual((p["kind"], p["legs"]), ("run", {"Run": 12.0}))
        self.assertEqual(coach.race_profile({"notes": "Sprint tri"})["sports"], ["Swim", "Ride", "Run"])

    def test_phases(self):
        self.assertEqual(coach.race_phase(5, 330), "race_week")
        self.assertEqual(coach.race_phase(18, 330), "taper")
        self.assertEqual(coach.race_phase(40, 330), "peak")
        self.assertEqual(coach.race_phase(70, 330), "build")
        self.assertEqual(coach.race_phase(200, 330), "base")


class Digest(unittest.TestCase):
    def setUp(self):
        self.store = make_store()
        self.d = digest_of(self.store)

    def test_weeks_and_zones(self):
        weeks = self.d["weeks"]
        self.assertEqual(len(weeks), coach.HISTORY_WEEKS)
        full = [w for w in weeks if not w["partial"]]
        self.assertTrue(all(w["sessions"] == 6 for w in full[-4:]))
        self.assertEqual(sum(full[-1]["zonePct"]), 100)
        self.assertGreater(full[-1]["longestDayMin"], 180)
        self.assertIn("Swim", full[-1]["hoursBySport"])

    def test_races_goal_and_prediction(self):
        r = next(x for x in self.d["races"] if x["id"] == "race1")
        self.assertEqual(r["kind"], "triathlon")
        self.assertEqual(r["phase"], "build")
        self.assertEqual(r["goalTime"], "5:30:00")
        self.assertIn("predicted", r)
        self.assertIn("splits", r["predicted"])
        self.assertTrue(3 * 3600 < r["predicted"]["sec"] < 9 * 3600)
        self.assertEqual(self.d["targetRaceId"], "race1")

    def test_recovery_and_fitness(self):
        self.assertTrue(self.d["recovery"]["hrv"]["enough"])
        self.assertIsNotNone(self.d["fitness"]["ctlRampPerWeek"])
        self.assertTrue(self.d["intensity28d"]["known"])

    def test_targets_from_browser_are_used(self):
        dates = [(TODAY - dt.timedelta(days=i)).isoformat() for i in range(1, 15)]
        targets = [{"date": d, "target": 4000, "carbTargetG": 500, "proteinTargetG": 150} for d in dates]
        d = digest_of(self.store, targets=targets)
        self.assertIn("vsAppTargets", d["nutrition"])
        self.assertLess(d["nutrition"]["vsAppTargets"]["avgGapKcal"], 0)

    def test_public_digest_is_json_and_has_no_internals(self):
        pub = coach.public_digest(self.d)
        self.assertFalse(any(k.startswith("_") for k in pub))
        json.dumps(pub)


class RuleChecks(unittest.TestCase):
    def test_healthy_athlete_gets_no_warnings(self):
        rv = coach.rules_review(digest_of(make_store()), "balanced", make_store())
        self.assertFalse([f for f in rv["findings"] if f["severity"] == "warn"], rv["findings"])
        self.assertIn(rv["verdict"]["status"], ("push", "on_track"))

    def test_strain_signals_back_off(self):
        store = make_store(hrv_drop=15, rhr_rise=7, weight_drift_kg_per_day=-0.12)
        rv = coach.rules_review(digest_of(store), "balanced", store)
        titles = " | ".join(f["title"] for f in rv["findings"])
        self.assertIn("HRV down and resting HR up", titles)
        self.assertIn("Losing weight fast", titles)
        self.assertEqual(rv["verdict"]["status"], "back_off")

    def test_stance_changes_thresholds(self):
        store = make_store(hrv_drop=4.5, rhr_rise=2.5)
        d = digest_of(store)
        sev = {s: [f for f in coach.rules_review(d, s, store)["findings"] if f["area"] == "recovery"
                   and f["severity"] in ("watch", "warn")] for s in coach.STANCES}
        self.assertGreaterEqual(len(sev["conservative"]), len(sev["balanced"]))
        self.assertGreaterEqual(len(sev["balanced"]), len(sev["aggressive"]))
        self.assertGreater(len(sev["conservative"]), len(sev["aggressive"]))

    def test_fueling_setting_suggestions(self):
        store = make_store()
        rv = coach.rules_review(digest_of(store), "balanced", store)
        by_key = {(s["key"], s.get("raceId")): s for s in rv["settingSuggestions"]}
        self.assertEqual(by_key[("proteinGPerKg", None)]["value"], 1.6)
        self.assertEqual(by_key[("proteinGPerKg", None)]["current"], 1.0)
        # 70.3 with a 1-day carb load -> 2 days; Race Training Mode for a long target race
        self.assertEqual(by_key[("carbLoadDays", "race1")]["value"], 2)
        self.assertIn(("raceTrainingMode", None), by_key)

    def test_recreational_carbs_on_heavy_training(self):
        store = make_store(profile_extra={"carbProfile": "recreational"})
        rv = coach.rules_review(digest_of(store), "balanced", store)
        self.assertIn("carbProfile", [s["key"] for s in rv["settingSuggestions"]])

    def test_asks_for_missing_goal_times(self):
        store = make_store(goal_time=None)
        rv = coach.rules_review(digest_of(store), "balanced", store)
        q = [x for x in rv["questions"] if x["kind"] == "goal_time"]
        self.assertEqual([x["raceId"] for x in q], ["race1", "race2"])
        self.assertIn("What time are you trying to hit at Ironman 70.3 Lake Town", q[0]["question"])

    def test_goal_feasibility_scales_with_goal(self):
        d = digest_of(make_store())
        pred = next(r for r in d["races"] if r["id"] == "race1")["predicted"]["sec"]
        for goal_sec, expect in ((pred * 1.05, "realistic"), (pred * 0.975, "stretch"),
                                 (pred * 0.94, "ambitious"), (pred * 0.8, "unlikely")):
            store = make_store(goal_time=coach.fmt_duration(goal_sec))
            dd = digest_of(store)
            out = next(o for o in coach.rules_review(dd, "balanced", store)["raceOutlook"] if o["raceId"] == "race1")
            self.assertEqual(out["goalFeasibility"], expect, (goal_sec, pred))

    def test_too_few_food_logs(self):
        store = make_store(log_food=False)
        rv = coach.rules_review(digest_of(store), "balanced", store)
        self.assertTrue(any("food-logged" in f["title"] for f in rv["findings"]))


class Suggestions(unittest.TestCase):
    def setUp(self):
        self.store = make_store()

    def test_clamps_and_steps(self):
        s = coach.validate_suggestion({"key": "proteinGPerKg", "value": 3.3, "reason": "x"}, self.store, "coach")
        self.assertEqual(s["value"], 2.5)
        s = coach.validate_suggestion({"key": "rtGutCarbGPerH", "value": "83", "reason": "x"}, self.store, "coach")
        self.assertEqual(s["value"], 85)
        self.assertIn("Race Training Mode", s["reason"])

    def test_rejects_unknown_unchanged_and_bad(self):
        v = coach.validate_suggestion
        self.assertIsNone(v({"key": "goal", "value": "lose"}, self.store, "coach"))
        self.assertIsNone(v({"key": "proteinGPerKg", "value": 1.0}, self.store, "coach"))
        self.assertIsNone(v({"key": "carbProfile", "value": "keto"}, self.store, "coach"))
        self.assertIsNone(v({"key": "fatigueBuffer", "value": 3}, self.store, "coach"))
        self.assertIsNone(v({"key": "carbLoadDays", "raceId": "nope", "value": 2}, self.store, "coach"))
        self.assertIsNone(v({"key": "carbLoadDays", "value": 2}, self.store, "coach"))  # needs raceId

    def test_race_setting(self):
        s = coach.validate_suggestion({"key": "carbLoadDays", "raceId": "race1", "value": 2.6}, self.store, "coach")
        self.assertEqual((s["kind"], s["raceId"], s["current"], s["value"]), ("race", "race1", 1, 3))


def day(n):
    return (TODAY + dt.timedelta(days=n)).isoformat()


def rec1_ref(store, n_from=0):
    """The first upcoming occurrence of the fixture's recurring run."""
    occ = next(o for o in coach.upcoming_occurrences(store["training-schedule"], TODAY) if o["ref"].startswith("rec1@")
               and o["date"] >= day(n_from))
    return occ


class ScheduleChanges(unittest.TestCase):
    def setUp(self):
        self.store = make_store()
        self.sched = self.store["training-schedule"]
        self.occ = rec1_ref(self.store)

    def v(self, ch):
        return coach.validate_schedule_change(ch, self.sched, TODAY, "coach")

    def test_refs_match_the_browser_key(self):
        self.assertEqual(self.occ["ref"], f"rec1@{self.occ['date']}")
        self.assertTrue(self.occ["recurring"])
        races = [o for o in coach.upcoming_occurrences(self.sched, TODAY, 400) if o["ref"].startswith("race")]
        self.assertEqual(races, [])

    def test_modify(self):
        c = self.v({"op": "modify", "ref": self.occ["ref"], "zone": 1, "durationMin": 43, "reason": "easy"})
        self.assertEqual((c["before"]["minutes"], c["after"]["minutes"], c["after"]["zone"]), (60, 45, 1))
        self.assertTrue(c["recurring"])
        self.assertIsNone(self.v({"op": "modify", "ref": self.occ["ref"], "zone": 2, "durationMin": 60}))
        self.assertIsNone(self.v({"op": "modify", "ref": self.occ["ref"], "activityType": "Rowing"}))
        self.assertIsNone(self.v({"op": "modify", "ref": "nope@" + self.occ["date"], "zone": 1}))

    def test_window_and_races(self):
        past = (TODAY - dt.timedelta(days=2)).isoformat()
        self.assertIsNone(self.v({"op": "add", "date": past, "activityType": "Run", "durationMin": 30}))
        self.assertIsNone(self.v({"op": "add", "date": day(coach.SCHEDULE_HORIZON_DAYS + 1), "activityType": "Run",
                                  "durationMin": 30}))
        self.assertIsNone(self.v({"op": "move", "ref": self.occ["ref"], "toDate": self.occ["date"]}))
        race_store = make_store()
        race_store["training-schedule"][0]["raceDate"] = day(10)
        self.assertIsNone(coach.validate_schedule_change(
            {"op": "add", "date": day(10), "activityType": "Run", "durationMin": 30}, race_store["training-schedule"],
            TODAY, "coach"))
        mv = self.v({"op": "move", "ref": self.occ["ref"], "toDate": day(20), "reason": "spread"})
        self.assertEqual((mv["toDate"], mv["after"]["date"], mv["before"]["date"]), (day(20), day(20), self.occ["date"]))
        rm = self.v({"op": "remove", "ref": self.occ["ref"]})
        self.assertIsNone(rm["after"])

    def test_add_and_dedupe(self):
        a = self.v({"op": "add", "date": day(3), "activityType": "Swim", "zone": 9, "durationMin": 2000})
        self.assertEqual((a["after"]["zone"], a["after"]["minutes"]), (5, coach.SESSION_MAX))
        self.assertIsNone(self.v({"op": "add", "date": day(3), "activityType": "Swim"}))
        out, dropped = coach.clean_schedule_changes(
            [{"op": "remove", "ref": self.occ["ref"]}, {"op": "modify", "ref": self.occ["ref"], "zone": 1},
             {"op": "bogus"}], self.sched, TODAY, "coach")
        self.assertEqual(([c["op"] for c in out], dropped), (["remove"], 2))
        self.assertTrue(out[0]["key"].startswith("c"))

    def test_back_off_softens_hard_sessions(self):
        store = make_store(hrv_drop=15, rhr_rise=7, weight_drift_kg_per_day=-0.12)
        store["training-schedule"].append({"id": "hard1", "kind": "single", "activityType": "Run", "zone": 4,
                                           "durationMin": 60, "date": day(1)})
        rv = coach.rules_review(digest_of(store), "balanced", store)
        self.assertEqual(rv["verdict"]["status"], "back_off")
        ch = next(c for c in rv["scheduleChanges"] if c["ref"] == f"hard1@{day(1)}")
        self.assertEqual((ch["op"], ch["after"]["zone"], ch["after"]["minutes"]), ("modify", 2, 40))

    def test_planned_ramp_is_trimmed(self):
        store = make_store()
        for i, n in enumerate((1, 2, 3)):
            store["training-schedule"].append({"id": f"big{i}", "kind": "single", "activityType": "Ride", "zone": 2,
                                               "durationMin": 300, "date": day(n)})
        d = digest_of(store)
        self.assertGreater(d["plan"]["plannedRampPct"], 15)
        rv = coach.rules_review(d, "balanced", store)
        trims = [c for c in rv["scheduleChanges"] if c["op"] == "modify" and c["ref"].startswith("big")]
        self.assertTrue(trims)
        self.assertTrue(all(c["after"]["minutes"] >= 0.7 * c["before"]["minutes"] - 5 for c in trims))

    def test_missing_discipline_adds_a_session(self):
        store = make_store()
        store["intervals-cache"]["activities"] = [a for a in store["intervals-cache"]["activities"] if a["type"] != "Swim"]
        rv = coach.rules_review(digest_of(store), "balanced", store)
        adds = [c for c in rv["scheduleChanges"] if c["op"] == "add"]
        self.assertEqual([c["after"]["sport"] for c in adds], ["Swim"])
        self.assertTrue(day(1) <= adds[0]["date"] <= day(7))

    def test_agent_changes_validated(self):
        d = digest_of(self.store)
        rules = coach.rules_review(d, "balanced", self.store)
        sub = copy.deepcopy(SUBMISSION)
        sub["scheduleChanges"] = [{"op": "modify", "ref": self.occ["ref"], "zone": 1, "reason": "easier"},
                                  {"op": "remove", "ref": "race1@" + day(70), "reason": "no"},
                                  {"op": "add", "date": day(2), "activityType": "Ride", "zone": 2, "durationMin": 90,
                                   "reason": "aerobic"}]
        rv = coach.run_agent(d, rules, self.store, "balanced", "k",
                             send=FakeClaude([resp([tool_use("t", "submit_review", sub)])]))
        self.assertEqual([c["op"] for c in rv["scheduleChanges"]], ["modify", "add"])
        self.assertEqual(rv["droppedScheduleChanges"], 1)
        self.assertTrue(all(c["source"] == "coach" for c in rv["scheduleChanges"]))

    def test_mark_applied(self):
        st = {}
        coach.mark_applied(st, ["ca", "cb", 3], "r1")
        self.assertEqual(sorted(st[coach.APPLIED_KEY]), ["ca", "cb"])
        coach.mark_applied(st, ["ca"], undo=True)
        self.assertEqual(sorted(st[coach.APPLIED_KEY]), ["cb"])


def block_store(week_minutes, race_weeks_out=None, stance_profile=None):
    """make_store() with its schedule replaced by a plan of single sessions:
    week i (from this week, Sunday weeks) totals week_minutes[i], split
    Tue run 25% (Z2) / Wed swim 15% (Z2) / Thu ride 30% (Z4) / Sat ride 30% (Z2).
    The 70.3 sits in the last week."""
    store = make_store()
    ws = TODAY - dt.timedelta(days=(TODAY.weekday() + 1) % 7)   # Sunday
    sched = []
    for i, total in enumerate(week_minutes):
        for off, sport, share, zone in ((2, "Run", 0.25, 2), (3, "Swim", 0.15, 2), (4, "Ride", 0.30, 4),
                                        (6, "Ride", 0.30, 2)):
            dte = ws + dt.timedelta(weeks=i, days=off)
            if dte < TODAY:
                continue
            sched.append({"id": f"w{i}{sport}{off}", "kind": "single", "activityType": sport, "zone": zone,
                          "durationMin": round(total * share), "date": dte.isoformat()})
    weeks_out = race_weeks_out if race_weeks_out is not None else len(week_minutes) - 1
    race_day = ws + dt.timedelta(weeks=weeks_out, days=6)
    sched.append({"id": "race1", "kind": "race", "raceDate": race_day.isoformat(), "notes": "Ironman 70.3 Lake Town",
                  "durationMin": 330, "activityType": "Other", "carbLoadDays": 2, "goalTime": "5:30:00"})
    store["training-schedule"] = sched
    store["profile"].update(stance_profile or {})
    return store


STEEP = [600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1400]   # minutes/week, race in the last week


class BlockPlan(unittest.TestCase):
    def setUp(self):
        self.store = block_store(STEEP)
        self.d = digest_of(self.store)
        self.b = self.d["block"]

    def test_view_and_shape(self):
        b = self.b
        self.assertEqual(len(b["weeks"]), 10)
        self.assertEqual(b["weekStartsOn"], 0)
        self.assertEqual(b["weeks"][0]["weekStart"], "2026-12-13")
        self.assertTrue(b["weeks"][-1]["isRaceWeek"])
        self.assertEqual(b["peakWeek"], b["weeks"][8]["weekStart"])
        self.assertEqual(b["weeks"][8]["phase"], "peak")
        self.assertEqual(b["weeks"][-1]["phase"], "race_week")
        self.assertEqual(b["weeks"][0]["phase"], "this_week")
        self.assertGreater(b["weeks"][0]["doneMin"], 0)
        self.assertEqual(b["longestBuildStreak"], 8)
        self.assertGreater(b["impliedRampPctPerWeek"], 0)
        self.assertEqual(b["weeks"][3]["bySportMin"]["Swim"], 135)

    def test_light_plan_ahead_doesnt_make_this_week_the_peak(self):
        store = make_store()            # ~10 h/week done, only 3 x 60 min runs planned ahead
        d = digest_of(store)
        b = d["block"]
        self.assertEqual(b["weeks"][0]["phase"], "this_week")
        self.assertNotEqual(b["peakWeek"], b["weeks"][0]["weekStart"])
        far = [w for w in b["weeks"] if w["weeksToRace"] is not None and w["weeksToRace"] > coach.TAPER_WINDOW_WEEKS]
        self.assertFalse([w for w in far if w["phase"] == "taper"])
        titles = " | ".join(f["title"] for f in coach.rules_review(d, "balanced", store)["findings"])
        self.assertIn("The plan peaks", titles)

    def test_monday_weeks(self):
        b = digest_of(block_store(STEEP, stance_profile={"weekStart": 1}))["block"]
        self.assertEqual(b["weeks"][0]["weekStart"], "2026-12-14")
        self.assertEqual(digest_of(block_store(STEEP, stance_profile={"weekStart": 1}))["weeks"][-1]["weekStart"],
                         "2026-12-14")

    def test_rules_flag_ramp_streak_and_taper_and_propose_blocks(self):
        rv = coach.rules_review(self.d, "balanced", self.store)
        titles = " | ".join(f["title"] for f in rv["findings"])
        self.assertIn("build weeks in a row", titles)
        self.assertIn("Taper for Ironman 70.3 Lake Town", titles)
        ops = {c["op"]: c for c in rv["blockChanges"]}
        self.assertIn("recovery_weeks", ops)
        self.assertIn("taper", ops)
        taper = ops["taper"]
        self.assertEqual([w["weekStart"] for w in taper["weeks"]][-1], self.b["weeks"][-1]["weekStart"])
        self.assertTrue(all(w["afterLiveMin"] < w["beforeLiveMin"] for w in taper["weeks"]))
        # race week ends near the stance's race-week share of the peak
        last = taper["weeks"][-1]
        self.assertAlmostEqual(last["afterLiveMin"] / self.b["peakMin"], 0.55, delta=0.05)
        rec = ops["recovery_weeks"]
        self.assertTrue(all(w["factor"] < 1 for w in rec["weeks"]))
        self.assertTrue(rec["label"].startswith("Every 5th week"))

    def test_good_block_is_quiet(self):
        good = [600, 650, 700, 500, 750, 800, 850, 600, 900, 950, 700, 500, 400]  # recovery every 4th, peak 4 out
        store = block_store(good)
        rv = coach.rules_review(digest_of(store), "balanced", store)
        plan_warn = [f for f in rv["findings"] if f["area"] == "plan" and f["severity"] in ("warn", "watch")
                     and "Taper" not in f["title"] and "build weeks" not in f["title"]]
        self.assertFalse([c for c in rv["blockChanges"] if c["op"] == "recovery_weeks"], rv["blockChanges"])
        self.assertFalse(plan_warn, plan_warn)

    def v(self, ch):
        return coach.validate_block_change(ch, self.store["training-schedule"], self.b, TODAY, "balanced", "coach")

    def test_scale_weeks_with_sport_filter(self):
        wk = self.b["weeks"]
        c = self.v({"op": "scale_weeks", "fromWeek": wk[2]["weekStart"], "toWeek": wk[3]["weekStart"], "pct": 80,
                    "sports": ["Ride"], "reason": "less bike"})
        self.assertEqual(len(c["weeks"]), 2)
        self.assertEqual(c["weeks"][0]["afterLiveMin"], 800 - round(0.6 * 800 * 0.2))
        self.assertIn("Ride at 80%", c["label"])
        self.assertIsNone(self.v({"op": "scale_weeks", "fromWeek": wk[2]["weekStart"], "toWeek": wk[3]["weekStart"],
                                  "pct": 100}))
        self.assertIsNone(self.v({"op": "scale_weeks", "fromWeek": "2030-01-01", "toWeek": "2030-02-01", "pct": 80}))

    def test_cap_ramp_shift_zone_and_add_weekly(self):
        wk = self.b["weeks"]
        cap = self.v({"op": "cap_ramp", "fromWeek": wk[0]["weekStart"], "toWeek": wk[8]["weekStart"], "ratePct": 5})
        self.assertTrue(cap and all(w["factor"] < 1 for w in cap["weeks"]))
        z = self.v({"op": "shift_zone", "fromWeek": wk[1]["weekStart"], "toWeek": wk[2]["weekStart"],
                    "fromZone": 4, "toZone": 3, "sports": ["Ride"]})
        self.assertEqual([(w["zoneFrom"], w["zoneTo"], w["sessions"]) for w in z["weeks"]], [(4, 3, 1), (4, 3, 1)])
        self.assertIsNone(self.v({"op": "shift_zone", "fromWeek": wk[1]["weekStart"], "toWeek": wk[2]["weekStart"],
                                  "fromZone": 5, "toZone": 3}))
        a = self.v({"op": "add_weekly", "fromWeek": wk[1]["weekStart"], "toWeek": wk[7]["weekStart"], "weekday": "Sat",
                    "activityType": "Run", "zone": 2, "durationMin": 22, "notes": "Brick run"})
        self.assertEqual(a["entry"]["daysOfWeek"], [6])
        self.assertEqual(a["entry"]["durationMin"], 20)
        self.assertEqual(a["entry"]["startDate"], wk[1]["weekStart"])
        self.assertEqual(len(a["weeks"]), 7)
        self.assertIsNone(self.v({"op": "add_weekly", "fromWeek": wk[1]["weekStart"], "toWeek": wk[2]["weekStart"],
                                  "weekday": 9, "activityType": "Run", "durationMin": 20}))

    def test_plan_file_weeks_fill_the_view(self):
        store = block_store(STEEP[:4], race_weeks_out=9)
        later = (TODAY - dt.timedelta(days=TODAY.weekday()) + dt.timedelta(weeks=6)).isoformat()   # a Monday
        plan = {"weeks": [{"weekStart": later, "sessions": [{"day": "Sat", "disc": "bike", "mins": 240, "zone": 2},
                                                             {"day": "Sun", "disc": "run", "mins": 120}]}]}
        b = digest_of(store, plans=[("road_plan", plan)])["block"]
        filed = [w for w in b["weeks"] if w["source"] == "plan file"]
        self.assertTrue(filed)
        self.assertEqual(sum(w["plannedMin"] for w in filed), 360)
        self.assertEqual(sum(w["liveMin"] for w in filed), 0)

    def test_agent_block_changes(self):
        rules = coach.rules_review(self.d, "balanced", self.store)
        wk = self.b["weeks"]
        sub = copy.deepcopy(SUBMISSION)
        sub["raceOutlook"] = []
        sub["blockChanges"] = [
            {"op": "recovery_weeks", "fromWeek": wk[0]["weekStart"], "toWeek": wk[7]["weekStart"], "every": 4, "pct": 70,
             "reason": "3:1"},
            {"op": "taper", "startWeek": wk[7]["weekStart"], "firstPct": 80, "raceWeekPct": 50, "reason": "taper"},
            {"op": "explode", "reason": "?"}]
        rv = coach.run_agent(self.d, rules, self.store, "balanced", "k",
                             send=FakeClaude([resp([tool_use("t", "submit_review", sub)])]))
        self.assertEqual([c["op"] for c in rv["blockChanges"]], ["recovery_weeks", "taper"])
        self.assertEqual(rv["droppedBlockChanges"], 1)
        self.assertEqual(len(rv["block"]["weeks"]), 10)
        self.assertIn("block", json.loads(json.dumps(rv)))


class AthleteInstructions(unittest.TestCase):
    def test_parse_feedback(self):
        p = coach.parse_feedback("At least keep the swim on Monday")
        self.assertEqual([(r["sport"], r["weekday"]) for r in p], [("Swim", 1)])
        self.assertIn("swim sessions on Mondays", p[0]["label"])
        self.assertEqual([(r["sport"], r["weekday"]) for r in coach.parse_feedback("don't drop my Tues and Thurs runs")],
                         [("Run", 2), ("Run", 4)])
        self.assertEqual(coach.parse_feedback("Leave Saturdays alone")[0]["weekday"], 6)
        self.assertEqual(coach.parse_feedback("I prefer shorter swims"), [])   # no keep word
        self.assertEqual(coach.parse_feedback("keep it easy"), [])            # no sport / day

    def test_clean_protection(self):
        sched = make_store()["training-schedule"]
        r = coach.clean_protection({"entryId": "rec1"}, sched)
        self.assertEqual(r["entryId"], "rec1")
        self.assertIn("Tuesdays/Thursdays/Saturdays", r["label"])
        with self.assertRaises(ValueError):
            coach.clean_protection({"entryId": "race1"}, sched)
        with self.assertRaises(ValueError):
            coach.clean_protection({}, sched)
        with self.assertRaises(ValueError):
            coach.clean_protection({"sport": "Rowing"}, sched)
        self.assertEqual(coach.clean_protection({"sport": "Swim", "weekday": "1"}, sched)["weekday"], 1)

    def test_kept_sessions_are_untouchable(self):
        store = make_store()
        occ = rec1_ref(store)
        js_wd = (dt.date.fromisoformat(occ["date"]).weekday() + 1) % 7   # 0 = Sunday
        for rule in ({"entryId": "rec1"}, {"sport": "Run", "weekday": js_wd}, {"weekday": js_wd}, {"sport": "Run"}):
            keep = [coach.clean_protection(rule, store["training-schedule"])]
            self.assertIsNone(coach.validate_schedule_change({"op": "remove", "ref": occ["ref"]},
                                                             store["training-schedule"], TODAY, "coach", keep), rule)
        keep = [coach.clean_protection({"sport": "Swim"}, store["training-schedule"])]
        self.assertIsNotNone(coach.validate_schedule_change({"op": "remove", "ref": occ["ref"]},
                                                            store["training-schedule"], TODAY, "coach", keep))

    def test_rules_and_blocks_respect_kept_sessions(self):
        store = make_store(hrv_drop=15, rhr_rise=7, weight_drift_kg_per_day=-0.12)
        store["training-schedule"].append({"id": "hard1", "kind": "single", "activityType": "Run", "zone": 4,
                                           "durationMin": 60, "date": day(1)})
        store["coach-protected"] = [coach.clean_protection({"entryId": "hard1"}, store["training-schedule"])]
        rv = coach.rules_review(digest_of(store), "balanced", store)
        self.assertFalse([c for c in rv["scheduleChanges"] if c.get("ref", "").startswith("hard1@")])
        bstore = block_store(STEEP)
        bstore["coach-protected"] = [{"id": "k1", "sport": "Swim", "weekday": None, "label": "swims"}]
        d = digest_of(bstore)
        self.assertEqual(d["keepAsPlanned"][0]["sport"], "Swim")
        wk = d["block"]["weeks"]
        c = coach.validate_block_change({"op": "scale_weeks", "fromWeek": wk[2]["weekStart"], "toWeek": wk[2]["weekStart"],
                                         "pct": 50}, bstore["training-schedule"], d["block"], TODAY, "balanced", "coach",
                                        d["keepAsPlanned"])
        # 800 min week: 15% swim (120) kept, the other 680 halved
        self.assertEqual(c["weeks"][0]["afterLiveMin"], 800 - 340)
        self.assertIsNone(coach.validate_block_change(
            {"op": "scale_weeks", "fromWeek": wk[2]["weekStart"], "toWeek": wk[2]["weekStart"], "pct": 50,
             "sports": ["Swim"]}, bstore["training-schedule"], d["block"], TODAY, "balanced", "coach", d["keepAsPlanned"]))

    def test_instructions_and_revision_reach_claude(self):
        store = make_store()
        store["coach-feedback"] = [{"id": "f1", "text": "At least keep the swim on Monday"}]
        d = digest_of(store)
        self.assertEqual(d["athleteInstructions"], ["At least keep the swim on Monday"])
        rules = coach.rules_review(d, "balanced", store)
        prev = {"id": "r9", "verdict": {"status": "back_off", "headline": "x"}, "summary": "dropped everything",
                "scheduleChanges": [{"op": "remove", "ref": "rec1@" + day(1), "date": day(1), "reason": "rest",
                                     "key": "c1", "before": {"sport": "Run"}}]}
        fake = FakeClaude([resp([tool_use("t", "submit_review", SUBMISSION)])])
        rv = coach.run_agent(d, rules, store, "balanced", "k", send=fake,
                             revision={"feedback": "Too much rest. Keep Monday swims.", "previous": prev})
        msg = fake.bodies[0]["messages"][0]["content"]
        self.assertIn("At least keep the swim on Monday", msg)
        self.assertIn("<athlete_feedback>\nToo much rest. Keep Monday swims.", msg)
        self.assertIn("dropped everything", msg)
        self.assertNotIn('"key"', msg.split("<previous_review>")[1].split("</previous_review>")[0])
        self.assertEqual((rv["revisionOf"], rv["revisionFeedback"]), ("r9", "Too much rest. Keep Monday swims."))


class FakeClaude:
    """Scripted Messages API: each call pops the next response. Records
    request bodies."""

    def __init__(self, responses):
        self.responses = list(responses)
        self.bodies = []

    def __call__(self, body):
        self.bodies.append(copy.deepcopy(body))
        return self.responses.pop(0)


def tool_use(id_, name, inp):
    return {"type": "tool_use", "id": id_, "name": name, "input": inp}


def resp(content, stop="tool_use"):
    return {"model": "claude-opus-5-5", "stop_reason": stop, "content": content,
            "usage": {"input_tokens": 1000, "output_tokens": 200, "cache_read_input_tokens": 800}}


SUBMISSION = {
    "verdict": {"status": "hold", "headline": "Hold this week."},
    "summary": "Solid block. Hold load until HRV settles.",
    "raceOutlook": [{"raceId": "race1", "assessment": "on_track", "goalFeasibility": "stretch",
                     "reasoning": "Long rides are there; run durability needs work."},
                    {"raceId": "ghost", "assessment": "on_track", "goalFeasibility": "realistic", "reasoning": "?"}],
    "findings": [{"area": "fueling", "severity": "watch", "title": "Low carbs on long days", "detail": "5 g/kg."},
                 {"area": "nonsense", "severity": "panic", "title": "x", "detail": "y"}],
    "recommendations": [{"priority": 5, "horizon": "this_week", "title": "Fuel long rides", "detail": "80 g/h."}],
    "settingSuggestions": [{"key": "proteinGPerKg", "value": 1.8, "reason": "Heavy block."},
                           {"key": "goal", "value": "lose", "reason": "nope"},
                           {"key": "carbLoadDays", "raceId": "race1", "value": 2, "reason": "70.3."}],
    "questions": [{"question": "Is the run course hilly?", "why": "Changes pacing.", "kind": "text"}],
}


class Agent(unittest.TestCase):
    def setUp(self):
        self.store = make_store()
        self.d = digest_of(self.store)
        self.rules = coach.rules_review(self.d, "balanced", self.store)

    def test_tool_loop_and_validation(self):
        fake = FakeClaude([
            resp([{"type": "thinking", "thinking": "", "signature": "sig"},
                  tool_use("t1", "get_activities", {"from": "2026-12-01", "to": "2026-12-17", "sport": "Ride"}),
                  tool_use("t2", "get_daily_series", {"metrics": ["hrv", "intake"], "from": "2026-12-10",
                                                      "to": "2026-12-17"})]),
            resp([tool_use("t3", "submit_review", {"verdict": {"status": "maybe"}})]),
            resp([tool_use("t4", "submit_review", SUBMISSION)]),
        ])
        rv = coach.run_agent(self.d, self.rules, self.store, "balanced", "k", send=fake)
        # request shape
        b0 = fake.bodies[0]
        self.assertEqual(b0["model"], coach.DEFAULT_MODEL)
        self.assertEqual(b0["thinking"], {"type": "adaptive"})
        self.assertEqual(b0["output_config"], {"effort": "high"})
        self.assertEqual(b0["fallbacks"], "default")
        self.assertNotIn("_sessions", b0["messages"][0]["content"])
        # tool results came back in one user message, thinking block passed back unchanged
        b1 = fake.bodies[1]
        self.assertEqual(b1["messages"][1]["content"][0]["type"], "thinking")
        results = b1["messages"][2]["content"]
        self.assertEqual([r["tool_use_id"] for r in results], ["t1", "t2"])
        acts = json.loads(results[0]["content"])
        self.assertTrue(acts["count"] > 0 and all(s["sport"] == "Ride" for s in acts["sessions"]))
        # invalid submission was bounced with is_error
        self.assertTrue(fake.bodies[2]["messages"][-1]["content"][0]["is_error"])
        # cleaned review
        self.assertEqual(rv["mode"], "agent")
        self.assertEqual(rv["verdict"]["status"], "hold")
        self.assertEqual([o["raceId"] for o in rv["raceOutlook"]], ["race1", "race2"])  # ghost dropped, race2 from rules
        self.assertEqual(rv["raceOutlook"][0]["goalFeasibility"], "stretch")
        self.assertEqual(rv["findings"][1]["severity"], "info")
        self.assertEqual(rv["recommendations"][0]["priority"], 3)
        keys = sorted(s["key"] for s in rv["settingSuggestions"])
        self.assertEqual(keys, ["carbLoadDays", "proteinGPerKg"])
        self.assertEqual(rv["droppedSuggestions"], 1)
        self.assertEqual(rv["questions"][0]["question"], "Is the run course hilly?")
        self.assertEqual(rv["usage"]["input_tokens"], 3000)

    def test_goal_feasibility_cannot_contradict_the_race(self):
        sub = copy.deepcopy(SUBMISSION)
        sub["raceOutlook"] = [{"raceId": "race1", "assessment": "on_track", "goalFeasibility": "no_goal", "reasoning": "?"},
                              {"raceId": "race2", "assessment": "too_early", "goalFeasibility": "realistic", "reasoning": "?"}]
        rv = coach.run_agent(self.d, self.rules, self.store, "balanced", "k",
                             send=FakeClaude([resp([tool_use("t", "submit_review", sub)])]))
        by = {o["raceId"]: o for o in rv["raceOutlook"]}
        rule = {o["raceId"]: o for o in self.rules["raceOutlook"]}
        self.assertEqual(by["race1"]["goalFeasibility"], rule["race1"]["goalFeasibility"])  # has a goal
        self.assertEqual(by["race2"]["goalFeasibility"], "no_goal")                          # has none

    def test_refusal_and_no_submit(self):
        with self.assertRaises(coach.CoachError):
            coach.run_agent(self.d, self.rules, self.store, "balanced", "k",
                            send=FakeClaude([resp([], stop="refusal")]))
        text = resp([{"type": "text", "text": "Here's my review..."}], stop="end_turn")
        with self.assertRaises(coach.CoachError):
            coach.run_agent(self.d, self.rules, self.store, "balanced", "k", send=FakeClaude([text] * 4))

    def test_bad_tool_input_is_returned_as_error(self):
        fake = FakeClaude([resp([tool_use("t1", "drop_tables", {})]),
                           resp([tool_use("t2", "submit_review", SUBMISSION)])])
        coach.run_agent(self.d, self.rules, self.store, "aggressive", "k", send=fake)
        self.assertTrue(fake.bodies[1]["messages"][-1]["content"][0]["is_error"])
        self.assertIn("AGGRESSIVE", fake.bodies[0]["messages"][0]["content"])


class StoreHelpers(unittest.TestCase):
    def test_reviews_and_answers_are_capped(self):
        s = {}
        for i in range(coach.MAX_REVIEWS + 5):
            coach.add_review(s, {"id": i})
        self.assertEqual(len(s[coach.REVIEWS_KEY]), coach.MAX_REVIEWS)
        self.assertEqual(s[coach.REVIEWS_KEY][0]["id"], coach.MAX_REVIEWS + 4)
        a = coach.clean_answer({"question": "Q?", "answer": " 5:30 ", "raceId": "race1"})
        self.assertEqual(a["answer"], "5:30")
        with self.assertRaises(ValueError):
            coach.clean_answer({"question": "Q?", "answer": ""})


if __name__ == "__main__":
    unittest.main()
