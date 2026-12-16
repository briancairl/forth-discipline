"""
Unit tests for race_training.py (Race Training Mode) — SYNTHETIC fixtures only (never the
athlete's real store). Run from the project root:

    python3 -m unittest discover -s src/python -p 'test_*.py'
"""
import datetime as dt
import math
import os
import random
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import race_training as ic  # noqa: E402


def bmr_fn(kg):
    return ic.calc_bmr("male", kg, 188.0, 34)


def simulate(true_neat, true_k, n_days=140, seed=1, noise_kg=0.35, start=dt.date(2026, 1, 1)):
    """Daily intake/session kcal with a known expenditure model; weight evolves
    by (intake - E)/7700 and is observed with Gaussian noise ~5 days/week."""
    rng = random.Random(seed)
    w = 74.0
    days, weights = [], {}
    for i in range(n_days):
        d = start + dt.timedelta(days=i)
        # Strongly varying training load (rest / easy / big) and an intake
        # that only partly tracks it, so neat and k are separately identifiable.
        sess = rng.choice([0, 0, 600, 900, 1200, 1800, 2600, 3400])
        e_true = true_neat * bmr_fn(w) + true_k * sess
        intake = e_true + rng.gauss(0, 450) + 250 * math.sin(i / 9.0)
        if rng.random() < 0.72:
            weights[d.isoformat()] = round(w + rng.gauss(0, noise_kg), 2)
        days.append({"date": d.isoformat(), "intake": intake, "carbs": 600.0, "sessionKcal": float(sess)})
        w += (intake - e_true) / ic.KCAL_PER_KG
    return days, weights


class EnergyBalanceRecovery(unittest.TestCase):
    def test_recovers_known_neat_and_scale_with_weak_prior(self):
        days, weights = simulate(1.35, 0.90)
        r = ic.fit_energy_balance(days, weights, bmr_fn, prior_neat=1.2, prior_k=1.1,
                                  prior_sd_neat=1.0, prior_sd_k=1.0)
        self.assertFalse(r["insufficient"])
        self.assertAlmostEqual(r["neat"], 1.35, delta=max(0.08, 2.5 * r["neatSd"]))
        self.assertAlmostEqual(r["activityScale"], 0.90, delta=max(0.08, 2.5 * r["activityScaleSd"]))

    def test_recovers_scale_above_one(self):
        days, weights = simulate(1.20, 1.25, seed=7)
        r = ic.fit_energy_balance(days, weights, bmr_fn, prior_neat=1.3, prior_k=1.0,
                                  prior_sd_neat=1.0, prior_sd_k=1.0)
        self.assertAlmostEqual(r["neat"], 1.20, delta=max(0.08, 2.5 * r["neatSd"]))
        self.assertAlmostEqual(r["activityScale"], 1.25, delta=max(0.08, 2.5 * r["activityScaleSd"]))

    def test_total_expenditure_well_identified_even_when_split_is_not(self):
        # Short window, constant training load: neat vs k is unidentifiable,
        # but the total daily expenditure still must come out right.
        rng = random.Random(3)
        w, days, weights = 74.0, [], {}
        for i in range(60):
            d = (dt.date(2026, 3, 1) + dt.timedelta(days=i)).isoformat()
            sess = 2000.0
            e = 1.25 * bmr_fn(w) + 1.1 * sess
            intake = e + rng.gauss(0, 300)
            if i % 2 == 0:
                weights[d] = w + rng.gauss(0, 0.3)
            days.append({"date": d, "intake": intake, "carbs": 600.0, "sessionKcal": sess})
            w += (intake - e) / ic.KCAL_PER_KG
        r = ic.fit_energy_balance(days, weights, bmr_fn, prior_neat=1.15, prior_k=1.0,
                                  prior_sd_neat=0.10, prior_sd_k=0.15)
        true_total = 1.25 * bmr_fn(74.0) + 1.1 * 2000
        self.assertAlmostEqual(r["meanDailyExpenditure"], true_total, delta=150)
        self.assertLess(r["corrNeatScale"], -0.5)  # the split trades off, as it should

    def test_prior_dominates_with_no_signal(self):
        days, weights = simulate(1.30, 1.0, n_days=20, seed=11, noise_kg=1.5)
        r = ic.fit_energy_balance(days, weights, bmr_fn, prior_neat=1.15, prior_k=1.0,
                                  prior_sd_neat=0.03, prior_sd_k=0.03)
        self.assertAlmostEqual(r["neat"], 1.15, delta=0.05)

    def test_insufficient_weighins(self):
        days, _ = simulate(1.3, 1.0, n_days=10)
        r = ic.fit_energy_balance(days, {days[0]["date"]: 74.0}, bmr_fn, 1.2, 1.0)
        self.assertTrue(r["insufficient"])


class WeightTrend(unittest.TestCase):
    def test_kalman_trend_recovers_slope_through_noise(self):
        rng = random.Random(5)
        log = {}
        for i in range(70):
            if rng.random() < 0.7:
                log[(dt.date(2026, 5, 1) + dt.timedelta(days=i)).isoformat()] = 74.0 - 0.03 * i + rng.gauss(0, 0.4)
        tr = ic.weight_trend(log)
        self.assertAlmostEqual(tr[-1]["slopeKgPerDay"] * 7, -0.21, delta=0.08)
        self.assertAlmostEqual(tr[len(tr) // 2]["levelKg"], 74.0 - 0.03 * (len(tr) // 2), delta=0.35)


def _hr_store(n_rides=60, n_runs=40, seed=2, today=dt.date(2026, 7, 31), hr_max=190):
    """Rides with kcal/h = 1200*HR% - 120 and runs with 1300*HR% - 50 (HR% =
    avg HR / 190, set as the profile max), spread over the last ~100 days."""
    rng = random.Random(seed)
    acts = []
    for i in range(n_rides + n_runs):
        ride = i < n_rides
        frac = rng.uniform(0.56, 0.9)
        sec = rng.choice([2700, 3600, 5400, 7200])
        rate = (1200 * frac - 120) if ride else (1300 * frac - 50)
        day = (today - dt.timedelta(days=rng.randint(1, 100))).isoformat()
        acts.append({"id": i, "type": "VirtualRide" if ride else "Run", "start_date_local": day + "T07:00:00Z",
                     "moving_time": sec, "kilojoules": None, "calories": rate * sec / 3600 * rng.gauss(1, 0.03),
                     "average_heartrate": round(frac * hr_max), "max_heartrate": round(min(hr_max, frac * hr_max + 15))})
    return {"profile": {"hrMaxBpm": hr_max, "age": 35}, "strava-cache": {"activities": acts}}


class SessionCost(unittest.TestCase):
    TODAY = dt.date(2026, 7, 31)

    def _fit(self, store, prev=None):
        ath = ic.athlete_inputs(store)
        acts = ic.extract_activities(store, 280.0)
        mx = ic.estimate_max_hr(acts, ath, self.TODAY)
        return ic.fit_session_costs(acts, 75.0, mx, self.TODAY, prev)[0]

    def test_hr_lines_recovered_per_type(self):
        costs = self._fit(_hr_store())
        ride, run = costs["Ride"], costs["Run"]
        self.assertAlmostEqual(ride["fit"]["slopePerHrPct"], 12.0, delta=1.0)
        self.assertAlmostEqual(run["fit"]["slopePerHrPct"], 13.0, delta=1.2)
        # Zone 3 (75% HRmax) of each type, against the known truth.
        self.assertAlmostEqual(ride["kcalPerHourByZone"][3], 1200 * 0.75 - 120, delta=25)
        self.assertAlmostEqual(run["kcalPerHourByZone"][3], 1300 * 0.75 - 50, delta=25)
        self.assertTrue(all(ride["kcalPerHourByZone"][z] <= ride["kcalPerHourByZone"][z + 1] for z in range(1, 5)))
        self.assertEqual(ride["maxHr"]["source"], "profile")

    def test_prediction_terms_reproduce_the_fit(self):
        # The stored line + prediction terms price a workout at any HR (the
        # Schedule's calories editor uses them): at Ride zone 3's reference HR
        # they must give the fit's own value and SE.
        import math
        ride = self._fit(_hr_store())["Ride"]
        f, p = ride["fit"], ride["fit"]["pred"]
        x = ic.HR_ZONE_REF[3]
        rate = f["intercept"] + f["slopePerHrPct"] * x * 100
        se = math.sqrt(p["s2"] * (1 / p["n"] + (x - p["mx"]) ** 2 / p["sxx"]))
        self.assertAlmostEqual(rate, 1200 * x - 120, delta=25)
        self.assertGreater(se, 0)
        self.assertLess(se / rate, ic.COST_REL_SE_READY)
        self.assertEqual(p["n"], ride["nWithHr"])

    def test_ready_cells_and_extrapolation(self):
        costs = self._fit(_hr_store())
        ride = costs["Ride"]
        for z in (2, 3, 4):
            self.assertTrue(ride["zones"][z]["ready"], ride["zones"][z]["reason"])
        # Z1 (55%) lies below every session (>= 56%) by less than the margin -> fine;
        # Z5 (93%) above the max (90%) by less than the margin -> fine too. Nothing is
        # known for Swim / Other, which must stay on the standard model.
        self.assertEqual(costs["Swim"]["readyZones"], [])
        self.assertEqual(costs["Other"]["zones"][2]["reason"], "0/6 sessions")

    def test_too_few_sessions_not_ready(self):
        costs = self._fit(_hr_store(n_rides=4, n_runs=0))
        self.assertEqual(costs["Ride"]["readyZones"], [])
        self.assertIn("4/6 sessions", costs["Ride"]["zones"][3]["reason"])

    def test_no_heart_rate_means_no_zone_model(self):
        store = _hr_store(n_rides=30, n_runs=0)
        for a in store["strava-cache"]["activities"]:
            a.pop("average_heartrate"); a.pop("max_heartrate")
        costs = self._fit(store)
        self.assertEqual(costs["Ride"]["readyZones"], [])
        self.assertIn("heart-rate", costs["Ride"]["zones"][3]["reason"])

    def test_hysteresis_keeps_a_ready_cell(self):
        # Noisy data: relative SE between the ready and hold bounds.
        kcal = [800, 400, 1200, 600, 1000, 500, 1100, 700]  # mean ~790, SE/mean ~13%
        acts = [{"id": i, "type": "Run", "start_date_local": "2026-07-20T07:00:00Z", "moving_time": 3600,
                 "calories": k, "average_heartrate": 140, "max_heartrate": 160} for i, k in enumerate(kcal)]
        store = {"profile": {"hrMaxBpm": 190}, "strava-cache": {"activities": acts}}
        costs = self._fit(store)
        z = ic.zone_for_hr_frac(140 / 190)
        rel = costs["Run"]["zones"][z]["relSe"]
        self.assertTrue(ic.COST_REL_SE_READY < rel <= ic.COST_REL_SE_HOLD, rel)
        self.assertFalse(costs["Run"]["zones"][z]["ready"])
        prev = {"sessionCost": {"Run": {"zones": {z: {"ready": True}}}}}
        self.assertTrue(self._fit(store, prev)["Run"]["zones"][z]["ready"])

    def test_recency_weighting_tracks_a_change(self):
        # Old sessions cost 900 kcal/h, recent ones 700 at the same HR.
        acts = []
        for i in range(20):
            old = i < 10
            day = (self.TODAY - dt.timedelta(days=400 if old else 5)).isoformat()
            acts.append({"id": i, "type": "WeightTraining", "start_date_local": day + "T07:00:00Z",
                         "moving_time": 3600, "calories": 900 if old else 700})
        costs = self._fit({"profile": {}, "strava-cache": {"activities": acts}})
        self.assertLess(costs["Strength"]["kcalPerHourByZone"][1], 730)

    def test_override_wins_and_kj_outlier_replaced(self):
        acts = [{"id": i, "type": "VirtualRide", "start_date_local": "2026-07-01T07:00:00Z", "moving_time": 3600,
                 "kilojoules": 700, "calories": 700} for i in range(10)]
        acts.append({"id": 900, "type": "VirtualRide", "start_date_local": "2026-07-03T07:00:00Z",
                     "moving_time": 3600, "kilojoules": 700, "calories": 3000})
        acts.append({"id": 901, "type": "Run", "start_date_local": "2026-07-03T07:00:00Z",
                     "moving_time": 3600, "kilojoules": None, "calories": 5000})
        store = {"strava-cache": {"activities": acts}, "activity-kcal-overrides": {"strava-901": 960}}
        recs = ic.extract_activities(store, 280.0)
        ic.sanitize_ride_kcal(recs)
        by_id = {a["id"]: a for a in recs}
        self.assertEqual(by_id["strava-901"]["kcal"], 960)
        self.assertTrue(by_id["strava-901"]["overridden"])
        self.assertLess(by_id["strava-900"]["kcal"], 800)  # 3000 kcal re-derived from 700 kJ
        self.assertEqual(by_id["strava-900"]["kcalSource"], "kJ (calories outlier)")


class Activities(unittest.TestCase):
    def test_strava_borrows_heart_rate_from_intervals_and_icu_fills_gaps(self):
        store = {
            "strava-cache": {"activities": [
                {"id": 1, "type": "Ride", "start_date_local": "2026-07-01T07:00:00Z", "moving_time": 3600, "calories": 700}]},
            "intervals-cache": {"activities": [
                {"id": "i1", "type": "Ride", "start_date_local": "2026-07-01T07:01:00", "moving_time": 3620,
                 "average_heartrate": 141, "max_heartrate": 170, "athlete_max_hr": 184},
                {"id": "i2", "type": "Run", "start_date_local": "2026-07-02T07:00:00", "moving_time": 2400,
                 "calories": 500, "average_heartrate": 150}]},
        }
        recs = {a["id"]: a for a in ic.extract_activities(store)}
        self.assertEqual(recs["strava-1"]["avgHr"], 141)
        self.assertEqual(recs["strava-1"]["hrSource"], "intervals.icu")
        self.assertEqual(recs["intervals-i2"]["disc"], "Run")  # date with no Strava activity
        self.assertNotIn("intervals-i1", recs)                 # Strava owns 07-01
        mx = ic.estimate_max_hr(list(recs.values()), {"age": 40})
        self.assertEqual(mx["Ride"], {"bpm": 184, "source": "intervals.icu sport settings"})
        self.assertEqual(mx["Run"]["bpm"], round(184 / ic.SPORT_HR_FACTOR["Ride"]))

    def test_max_hr_from_session_peaks_and_age_fallback(self):
        recs = [{"disc": "Run", "date": "2026-07-01", "maxHr": float(170 + i), "avgHr": 140.0, "athleteMaxHr": None}
                for i in range(20)]
        mx = ic.estimate_max_hr(recs, {"age": 40}, dt.date(2026, 7, 31))
        self.assertAlmostEqual(mx["Run"]["bpm"], 188, delta=1)
        self.assertIn("95th percentile", mx["Run"]["source"])
        none = ic.estimate_max_hr([], {"age": 40}, dt.date(2026, 7, 31))
        self.assertEqual(none["Run"]["bpm"], 180)
        self.assertIn("age", none["Run"]["source"])

    def test_mapping_mirrors_the_app(self):
        self.assertEqual(ic.map_activity_type("TrailRun"), "Run")
        self.assertEqual(ic.map_activity_type("EBikeRide"), "Ride")
        self.assertEqual(ic.map_activity_type("WeightTraining"), "Strength")
        self.assertEqual(ic.map_activity_type("Rowing"), "Other")


def _sim_store(n_days, seed=1, start=dt.date(2026, 6, 1)):
    """Logged food, weigh-ins and HR-tagged sessions from a known model
    (NEAT 1.32 x BMR, k = 1.06)."""
    rng = random.Random(seed)
    acts, weights, nut, w = [], {}, {}, 75.0
    i = 0
    for d in range(n_days):
        ds = (start + dt.timedelta(days=d)).isoformat()
        sess = 0.0
        for _ in range(rng.choice([0, 1, 1, 2])):
            frac = rng.uniform(0.58, 0.9)
            sec = rng.choice([2700, 3600, 5400, 7200])
            kcal = (1200 * frac - 120) * sec / 3600 * rng.gauss(1, 0.05)
            acts.append({"id": i, "type": "Ride", "start_date_local": ds + "T07:00:00Z", "moving_time": sec,
                         "calories": kcal, "average_heartrate": round(frac * 185), "max_heartrate": 180})
            i += 1
            sess += kcal
        e = 1.32 * bmr_fn(w) + 1.06 * sess
        intake = e + rng.gauss(0, 350)
        nut[ds] = {"macrosfirst": {"calories": intake, "carbs": 500}}
        if rng.random() < 0.8:
            weights[ds] = round(w + rng.gauss(0, 0.4), 1)
        w += (intake - e) / ic.KCAL_PER_KG
    store = {"profile": {"sex": "male", "heightCm": 188.0, "age": 34, "neatFactor": 1.2, "hrMaxBpm": 185},
             "strava-cache": {"activities": acts}, "weight-log": weights, "nutrition-log": nut}
    return store, start + dt.timedelta(days=n_days - 1)


class Readiness(unittest.TestCase):
    def test_learning_then_active_with_history(self):
        store, today = _sim_store(10)
        cal = ic.run_calibration(store, today=today)
        self.assertFalse(cal["status"]["active"])
        reqs = {r["key"]: r for r in cal["energyBalance"]["readiness"]["requirements"]}
        self.assertFalse(reqs["span"]["ok"])
        self.assertLess(cal["status"]["progress"], 1.0)

        store, today = _sim_store(70)
        cal2 = ic.run_calibration(store, today=today, prev=cal)
        self.assertTrue(cal2["status"]["active"])
        self.assertEqual(cal2["status"]["activeSince"], today.isoformat())
        self.assertEqual(len(cal2["history"]), 2)
        eb = cal2["energyBalance"]
        self.assertLessEqual(eb["meanDailyExpenditureSd"], ic.EB_SD_READY)
        self.assertAlmostEqual(eb["neat"], 1.32, delta=0.12)
        self.assertIn("epocPct", eb)
        self.assertTrue(cal2["sessionCost"]["Ride"]["readyZones"])

        # Same day again: history entry replaced, activeSince kept.
        cal3 = ic.run_calibration(store, today=today + dt.timedelta(days=3), prev=cal2)
        self.assertEqual(cal3["status"]["activeSince"], today.isoformat())
        self.assertEqual(len(cal3["history"]), 3)

    def test_unlogged_food_blocks_activation(self):
        store, today = _sim_store(70)
        for k in list(store["nutrition-log"])[::2]:
            del store["nutrition-log"][k]
        cal = ic.run_calibration(store, today=today)
        self.assertFalse(cal["status"]["active"])
        reqs = {r["key"]: r for r in cal["energyBalance"]["readiness"]["requirements"]}
        self.assertFalse(reqs["logging"]["ok"])

    def test_old_calibration_version_is_ignored(self):
        store, today = _sim_store(70)
        cal = ic.run_calibration(store, today=today, prev={"version": 1, "status": {"active": True, "activeSince": "2020-01-01"}})
        self.assertEqual(cal["status"]["activeSince"], today.isoformat())

    def test_fingerprint_tracks_inputs(self):
        store, _ = _sim_store(20)
        h = ic.input_fingerprint(store)
        self.assertEqual(h, ic.input_fingerprint(store))
        store["weight-log"]["2026-06-30"] = 74.0
        self.assertNotEqual(h, ic.input_fingerprint(store))


def _ready_costs(rate_fn=lambda z: 600 + 100 * z, ready=True):
    return {d: {"kcalPerHourByZone": {z: rate_fn(z) for z in range(1, 6)},
                "zones": {z: {"ready": ready} for z in range(1, 6)}} for d in ic.ACTIVITY_TYPES}


class Projection(unittest.TestCase):
    def test_projection_uses_zone_and_skips_race_day(self):
        cal = {"sessionCost": _ready_costs(), "energyBalance": {"neat": 1.3, "activityScale": 1.0},
               "status": {"active": True}}
        ath = {"weightKg": 75.0, "sex": "male", "heightCm": 188.0, "age": 34, "goal": "maintain",
               "buildRatePct": 0.2, "loseRatePct": 0.5, "proteinGPerKg": 2.0, "targetWeightKg": None}
        plan = {"weeks": [{"weekStart": "2027-01-04", "phase": "x", "sessions": [
            {"day": "Mon", "disc": "bike", "title": "Bike", "detail": "", "mins": 120, "zone": 4},
            {"day": "Sun", "disc": "run", "title": "RACE — Thing", "detail": "", "mins": 300, "zone": 3},
        ]}]}
        wk = ic.project_plan([plan], cal, ath)[0]
        self.assertEqual(wk["plannedHours"], 2.0)
        bmr = ic.calc_bmr("male", 75, 188, 34)
        # 6 non-race days: one with a 2h Z4 ride (1000 kcal/h) and five rest days
        expect = (6 * 1.3 * bmr + 2000) / 6
        self.assertAlmostEqual(wk["demandKcalPerDay"], expect, delta=1)
        self.assertEqual(len(wk["raceDays"]), 1)

    def test_learning_mode_projects_the_standard_model(self):
        cal = {"sessionCost": _ready_costs(ready=False), "energyBalance": {"neat": 1.5, "activityScale": 1.3},
               "status": {"active": False}}
        ath = {"weightKg": 75.0, "sex": "male", "heightCm": 188.0, "age": 34, "goal": "maintain",
               "buildRatePct": 0.2, "loseRatePct": 0.5, "proteinGPerKg": 2.0, "targetWeightKg": None,
               "neatMode": "multiplier", "neatFactor": 1.2, "epocSensitivity": 1.0}
        plan = {"weeks": [{"weekStart": "2027-01-04", "sessions": [
            {"day": "Mon", "disc": "bike", "title": "Bike", "detail": "", "mins": 120, "zone": 4}]}]}
        wk = ic.project_plan([plan], cal, ath)[0]
        bmr = ic.calc_bmr("male", 75, 188, 34)
        met_kcal = 11.5 * 75 * 2 * 1.08  # MET table x the standard ~8% EPOC
        self.assertAlmostEqual(wk["demandKcalPerDay"], (7 * 1.2 * bmr + met_kcal) / 7, delta=1)
        self.assertEqual(wk["model"], "standard")
        self.assertEqual(wk["personalizedSessionShare"], 0.0)

    def test_carb_anchor_monotone(self):
        vals = [ic.carb_g_per_kg_for_load(x) for x in range(0, 5000, 250)]
        self.assertTrue(all(a <= b for a, b in zip(vals, vals[1:])))
        self.assertEqual(vals[0], 5.0)
        self.assertEqual(ic.carb_g_per_kg_for_load(9999), 12.0)


class LiveScheduleProjection(unittest.TestCase):
    CAL = {"sessionCost": _ready_costs(), "energyBalance": {"neat": 1.3, "activityScale": 1.0},
           "status": {"active": True}}
    ATH = {"weightKg": 75.0, "sex": "male", "heightCm": 188.0, "age": 34, "goal": "maintain",
           "buildRatePct": 0.2, "loseRatePct": 0.5, "proteinGPerKg": 2.0, "targetWeightKg": None}
    # Stale plan: 3 weeks of 5 h rides on Monday.
    PLAN = {"weeks": [{"weekStart": ws, "phase": "Base", "sessions": [
        {"day": "Mon", "disc": "bike", "title": "Long", "detail": "", "mins": 300, "zone": 2}]}
        for ws in ("2027-01-04", "2027-01-11", "2027-01-18")]}

    def test_live_schedule_wins_then_plan_fallback(self):
        schedule = [
            # week 1: a single 60-min Z4 run on Wednesday (plan said 5 h ride)
            {"id": "a", "kind": "single", "activityType": "Run", "zone": 4, "durationMin": 60, "date": "2027-01-06"},
            # week 2: nothing (rest week inside the live span)
            # week 3 doesn't exist live beyond... a recurring Tue swim covering only week 1
            {"id": "b", "kind": "recurring", "activityType": "Swim", "zone": 2, "durationMin": 45,
             "daysOfWeek": [2], "startDate": "2027-01-04", "endDate": "2027-01-10"},
            {"id": "c", "kind": "single", "activityType": "Ride", "zone": 2, "durationMin": 90, "date": "2027-01-12"},
        ]
        weeks, info = ic.live_plan_weeks(schedule, [("road_to_placid", self.PLAN)], "2027-01-04")
        self.assertEqual(info["liveThrough"], "2027-01-11")
        self.assertEqual(info["fallbackSources"], ["road_to_placid"])
        self.assertEqual([w["source"] for w in weeks], ["schedule", "schedule", "road_to_placid"])
        self.assertEqual(weeks[0]["phase"], "Base")  # phase label borrowed from the plan
        proj = ic.project_plan([{"weeks": weeks}], self.CAL, self.ATH)
        self.assertEqual(proj[0]["plannedHours"], 1.8)   # 60 + 45 min, not the plan's 5 h
        self.assertEqual(proj[1]["plannedHours"], 1.5)
        self.assertEqual(proj[2]["plannedHours"], 5.0)   # fallback week from the plan file

    def test_empty_week_inside_live_span_is_rest_not_fallback(self):
        schedule = [
            {"id": "a", "kind": "single", "activityType": "Run", "zone": 2, "durationMin": 60, "date": "2027-01-04"},
            {"id": "b", "kind": "single", "activityType": "Run", "zone": 2, "durationMin": 60, "date": "2027-01-18"},
        ]
        weeks, _ = ic.live_plan_weeks(schedule, [("p", self.PLAN)], "2027-01-04")
        self.assertEqual(weeks[1]["source"], "schedule")
        self.assertEqual(weeks[1]["sessions"], [])

    def test_no_live_sessions_falls_back_entirely(self):
        weeks, info = ic.live_plan_weeks([], [("p", self.PLAN)], "2027-01-04")
        self.assertIsNone(info["liveThrough"])
        self.assertEqual([w["source"] for w in weeks], ["p", "p", "p"])

    def test_race_entry_skips_day_no_auto_taper(self):
        # Old races may still carry taperDays; durations are used as stored.
        schedule = [
            {"id": "r", "kind": "race", "activityType": "Other", "raceDate": "2027-01-10", "taperDays": 7,
             "durationMin": 300, "notes": "Thing 70.3"},
            {"id": "s", "kind": "recurring", "activityType": "Ride", "zone": 2, "durationMin": 100,
             "daysOfWeek": [0, 1, 2, 3, 4, 5, 6], "startDate": "2027-01-04", "endDate": "2027-01-10"},
        ]
        weeks, _ = ic.live_plan_weeks(schedule, [], "2027-01-04")
        mins = {s["day"]: s["mins"] for s in weeks[0]["sessions"] if s["disc"]}
        self.assertEqual(mins["Mon"], 100)
        self.assertEqual(mins["Sat"], 100)  # race eve: unchanged
        proj = ic.project_plan([{"weeks": weeks}], self.CAL, self.ATH)[0]
        self.assertEqual(len(proj["raceDays"]), 1)
        self.assertEqual(proj["daysCounted"], 6)

    def test_today_drops_elapsed_days(self):
        schedule = [{"id": "a", "kind": "single", "activityType": "Ride", "zone": 2, "durationMin": 120, "date": "2027-01-04"},
                    {"id": "b", "kind": "single", "activityType": "Ride", "zone": 2, "durationMin": 60, "date": "2027-01-08"}]
        weeks, _ = ic.live_plan_weeks(schedule, [], "2027-01-04")
        wk = ic.project_plan([{"weeks": weeks}], self.CAL, self.ATH, today=ic.s2d("2027-01-07"))[0]
        self.assertEqual(wk["daysCounted"], 4)
        self.assertEqual(wk["plannedHours"], 1.0)

    def test_skip_dates_and_open_ended_recurring(self):
        schedule = [{"id": "a", "kind": "recurring", "activityType": "Run", "zone": 2, "durationMin": 30,
                     "daysOfWeek": [1], "startDate": "2027-01-04", "endDate": None, "skipDates": ["2027-01-11"]}]
        weeks, info = ic.live_plan_weeks(schedule, [], "2027-01-04", "2027-01-25")
        self.assertEqual(info["liveThrough"], "2027-01-25")
        self.assertEqual([len(w["sessions"]) for w in weeks], [1, 0, 1, 1])


if __name__ == "__main__":
    unittest.main()
