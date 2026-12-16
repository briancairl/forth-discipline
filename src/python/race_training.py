#!/usr/bin/env python3
"""
race_training.py — the personalized models behind "Race Training Mode"
(which replaced IronMan mode). Python 3 stdlib only (same rule as server.py).

    python3 src/python/race_training.py --store secrets/app_store.json \
        [--plan configs/schedule_sources/plan.json ...] [--out calibration.json]

Also imported by server.py: POST /api/race-training/calibrate re-fits and
writes the result to the `race-training-calibration` store key via
update_store; a background loop re-fits on its own whenever the logged data
changes (and once a day) while the mode is on; GET
/api/race-training/projection runs project_plan() over the live schedule.

What it learns from the athlete's own logged activities, food log and
weigh-ins (pure functions, unit-tested in test_race_training.py against
synthetic fixtures):

1. Session-cost models (fit_session_costs): kcal per moving hour for each
   activity type (Run, Ride, Swim, Strength, Other — the app's
   ACTIVITY_TYPES) in each heart-rate zone. Activities come from the Strava
   cache (activity-kcal-overrides win; ride calories that disagree with kJ
   are re-derived from kJ), with intervals.icu filling dates Strava has
   nothing for and lending its heart rate to a Strava activity that has
   none. Intensity = average HR / that sport's max HR (profile.hrMaxBpm, else
   intervals.icu's athlete_max_hr, else the 95th percentile of the sport's
   session peaks, else derived from another sport or from age); zones are
   the 5-zone %HRmax model (<60, 60-70, 70-80, 80-90, 90+). Per type: a
   recency-weighted (half-life COST_HALF_LIFE_DAYS) linear fit kcal/h = a +
   b * HR%, evaluated at each zone's reference HR and combined
   (inverse-variance) with the mean of the sessions whose average HR fell in
   that zone. Strength gets one rate (HR barely tracks lifting cost). Every
   cell carries a standard error and a `ready` flag.

2. Energy balance (fit_energy_balance): 1-D Kalman filter over tissue
   weight, w[t+1] = w[t] + (intake[t] - E[t]) / 7700,
   E[t] = neat * BMR(w[t]) + k * sessionKcal[t], over the last
   EB_WINDOW_DAYS of weigh-ins. neat (effective NEAT multiplier, absorbs the
   fatigue buffer) and k (activity scale: 1 + EPOC, net of device bias) come
   from a grid posterior with a Gaussian prior on the app's current settings.
   Reported as NEAT kcal/day and EPOC % of session kcal, each with an SD.

3. Readiness (readiness_*): a cost cell is ready once its type has
   COST_MIN_SESSIONS sessions, the zone isn't an extrapolation, and its
   relative SE is <= COST_REL_SE_READY; the energy balance once there are
   enough weigh-ins over enough days, enough of them food-logged, and the
   daily expenditure SD is <= EB_SD_READY. Both use hysteresis (a looser
   bound to stay ready than to become ready) so the mode doesn't flap. The
   mode is `active` while the energy balance is ready; cost cells apply
   individually. Anything not ready falls back to the app's standard model.

4. Empirical relation (fit_empirical_relation): weekly intake vs load, OLS.

5. Projection (project_plan): per week, mean daily demand/target/carbs,
   with personalized numbers only where they're ready.
"""
import argparse
import datetime as dt
import hashlib
import json
import math
import os
import sys

KCAL_PER_KG = 7700.0
DEFAULT_FTP = 285.0
CALIBRATION_VERSION = 2

# App's generic MET table (src/js/app-source.jsx ZONES) — the standard
# model's planned-session cost, used wherever a personalized cell isn't ready.
APP_ZONE_MET = {1: 4.0, 2: 7.0, 3: 9.0, 4: 11.5, 5: 14.0}
APP_ZONE_IF = {1: 0.55, 2: 0.65, 3: 0.75, 4: 0.85, 5: 0.95}

ACTIVITY_TYPES = ("Run", "Ride", "Swim", "Strength", "Other")
DISCIPLINES = ACTIVITY_TYPES  # older name, kept for callers
HR_FITTED_TYPES = ("Run", "Ride", "Swim", "Other")  # Strength: one rate for all zones
PLAN_DISC_TO_DISC = {"swim": "Swim", "bike": "Ride", "run": "Run", "strength": "Strength", "other": "Other"}
# Live training-schedule activityType -> plan discipline.
SCHEDULE_TYPE_TO_PLAN_DISC = {"Swim": "swim", "Ride": "bike", "Run": "run", "Strength": "strength", "Other": "other"}
DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
# How far ahead to look for live sessions when nothing else bounds the
# projection (no `end`, no races, no plan files).
LIVE_HORIZON_WEEKS = 52
MIN_ACTIVITY_SEC = 600

# Heart-rate zones: 5-zone %HRmax model (mirrored in app-source.jsx ZONES /
# RT_HR_ZONE_UPPER). Upper bounds of Z1..Z4 as a fraction of max HR, and the
# reference average HR a session labelled with that zone is evaluated at.
HR_ZONE_UPPER = [0.60, 0.70, 0.80, 0.90]
HR_ZONE_REF = {1: 0.55, 2: 0.65, 3: 0.75, 4: 0.85, 5: 0.93}
# Typical max HR of each sport relative to running (cycling a few beats
# lower, swimming lower still) — only used to carry a max HR from one sport
# (or the age formula) over to another that has no data of its own.
SPORT_HR_FACTOR = {"Run": 1.0, "Ride": 0.96, "Swim": 0.92, "Strength": 0.95, "Other": 0.97}
MIN_HR_PEAKS = 5

# Session-cost model accuracy gates.
COST_HALF_LIFE_DAYS = 120      # recency weighting: fitness changes what an hour costs
COST_MIN_SESSIONS = 6          # per activity type
COST_MIN_ZONE_SESSIONS = 3     # sessions in a zone that make it "observed", not extrapolated
COST_EXTRAPOLATE_MARGIN = 0.04 # HR fraction beyond the observed range still trusted
COST_REL_SE_READY = 0.10       # become ready at <= 10% relative SE
COST_REL_SE_HOLD = 0.14        # stay ready up to 14%

# Energy-balance (NEAT / EPOC) accuracy gates.
EB_WINDOW_DAYS = 120
EB_MIN_WEIGH_INS = 10
EB_MIN_SPAN_DAYS = 21
EB_MIN_LOGGED_FRACTION = 0.8
EB_SD_READY = 150.0            # kcal/day SD of fitted daily expenditure to activate
EB_SD_HOLD = 200.0             # ... and to stay active
HISTORY_MAX = 90

# Carb periodization by day load (session kcal, calibrated). Piecewise-linear
# so there's no cliff between bands: ~5-7 g/kg easy, 8-10 moderate-long,
# 10-12 big days. Mirrored in app-source.jsx (RT_CARB_LOAD_ANCHORS).
CARB_LOAD_ANCHORS = [(0, 5.0), (600, 6.0), (1200, 7.5), (2000, 9.0), (2800, 10.5), (4000, 12.0)]
# IOC/Burke tiers, same as the app's FUEL_TIERS.
FUEL_TIERS = [(20, 3, 5), (60, 5, 7), (180, 6, 10), (float("inf"), 8, 12)]


# ---------------------------------------------------------------- helpers

def normalize_nutrition_entry(raw):
    """Mirror of server.normalize_nutrition_entry / the JS helper."""
    if not raw:
        return {"manual": None, "macrosfirst": None}
    if isinstance(raw, dict) and ("manual" in raw or "macrosfirst" in raw):
        return {"manual": raw.get("manual"), "macrosfirst": raw.get("macrosfirst")}
    return {"manual": raw, "macrosfirst": None}


def effective_nutrition_entry(raw):
    n = normalize_nutrition_entry(raw)
    return n["macrosfirst"] or n["manual"] or None


def fnum(v, default=None):
    try:
        f = float(v)
        return f if math.isfinite(f) else default
    except (TypeError, ValueError):
        return default


def calc_bmr(sex, kg, cm, age):
    base = 10 * kg + 6.25 * cm - 5 * age
    return base - 161 if sex == "female" else base + 5


def d2s(d):
    return d.isoformat()


def s2d(s):
    return dt.date.fromisoformat(s[:10])


def week_start(d):
    return d - dt.timedelta(days=d.weekday())


def wls(xs, ys, ws):
    """Weighted least squares y = a + b x. Returns (a, b, se_a, se_b, r2)."""
    sw = sum(ws)
    if sw <= 0 or len(xs) < 2:
        return None
    mx = sum(w * x for x, w in zip(xs, ws)) / sw
    my = sum(w * y for y, w in zip(ys, ws)) / sw
    sxx = sum(w * (x - mx) ** 2 for x, w in zip(xs, ws))
    sxy = sum(w * (x - mx) * (y - my) for x, y, w in zip(xs, ys, ws))
    if sxx <= 1e-12:
        return (my, 0.0, None, None, 0.0)
    b = sxy / sxx
    a = my - b * mx
    resid = [y - (a + b * x) for x, y in zip(xs, ys)]
    sse = sum(w * r * r for r, w in zip(resid, ws))
    sst = sum(w * (y - my) ** 2 for y, w in zip(ys, ws))
    n = len(xs)
    sigma2 = sse / sw * n / max(1, n - 2)  # residual variance per unit weight (approx)
    se_b = math.sqrt(sigma2 / sxx * (sw / n)) if n > 2 else None
    se_a = math.sqrt(sigma2 * (1 / n + mx * mx / sxx * (sw / n))) if n > 2 else None
    r2 = 1 - sse / sst if sst > 0 else 0.0
    return (a, b, se_a, se_b, r2)


def wls_predictive(xs, ys, ws):
    """Weighted linear fit with a prediction standard error. Weights are
    relative (hours x recency), normalized to mean 1; the SE is inflated by
    n / n_eff so that down-weighted (old, short) sessions don't count as
    full observations. Returns a dict or None."""
    n = len(xs)
    sw = sum(ws)
    if n < 3 or sw <= 0:
        return None
    wn = [w * n / sw for w in ws]
    mx = sum(w * x for x, w in zip(xs, wn)) / n
    my = sum(w * y for y, w in zip(ys, wn)) / n
    sxx = sum(w * (x - mx) ** 2 for x, w in zip(xs, wn))
    if sxx <= 1e-12:
        return None
    b = sum(w * (x - mx) * (y - my) for x, y, w in zip(xs, ys, wn)) / sxx
    a = my - b * mx
    sse = sum(w * (y - a - b * x) ** 2 for x, y, w in zip(xs, ys, wn))
    sst = sum(w * (y - my) ** 2 for y, w in zip(ys, wn))
    sigma2 = sse / max(1, n - 2)
    n_eff = sw * sw / sum(w * w for w in ws)
    infl = n / max(1.0, n_eff)

    def se_at(x0):
        return math.sqrt(max(0.0, sigma2 * infl * (1.0 / n + (x0 - mx) ** 2 / sxx)))
    return {"a": a, "b": b, "mx": mx, "sxx": sxx, "sigma": math.sqrt(sigma2), "nEff": n_eff, "n": n,
            "s2Infl": sigma2 * infl,
            "r2": 1 - sse / sst if sst > 0 else 0.0, "seAt": se_at,
            "slopeSe": math.sqrt(sigma2 * infl / sxx), "xMin": min(xs), "xMax": max(xs)}


def weighted_mean_se(ys, ws, floor_rel=0.03):
    """Weighted mean and its SE (sd / sqrt(n_eff)); SE None with < 2 points.
    The SD is floored at floor_rel of the mean so two near-identical
    sessions don't claim near-perfect precision."""
    sw = sum(ws)
    if not ys or sw <= 0:
        return None, None
    m = sum(y * w for y, w in zip(ys, ws)) / sw
    if len(ys) < 2:
        return m, None
    var = sum(w * (y - m) ** 2 for y, w in zip(ys, ws)) / sw * len(ys) / (len(ys) - 1)
    sd = max(math.sqrt(var), floor_rel * abs(m))
    n_eff = sw * sw / sum(w * w for w in ws)
    return m, sd / math.sqrt(max(1.0, n_eff))


def interp(anchors, x):
    if x <= anchors[0][0]:
        return anchors[0][1]
    for (x0, y0), (x1, y1) in zip(anchors, anchors[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return anchors[-1][1]


def carb_g_per_kg_for_load(session_kcal):
    return interp(CARB_LOAD_ANCHORS, max(0.0, session_kcal))


def ioc_carb_g_per_kg(duration_min, avg_if):
    blend = min(1.0, max(0.0, (avg_if - 0.5) / 0.8))
    for max_min, lo, hi in FUEL_TIERS:
        if duration_min < max_min:
            return lo + (hi - lo) * blend
    return FUEL_TIERS[-1][1]


def _median(v):
    s = sorted(v)
    n = len(s)
    if not n:
        return None
    return s[n // 2] if n % 2 else 0.5 * (s[n // 2 - 1] + s[n // 2])


def _percentile(sorted_vals, q):
    if not sorted_vals:
        return None
    pos = q * (len(sorted_vals) - 1)
    lo = int(math.floor(pos))
    hi = min(len(sorted_vals) - 1, lo + 1)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (pos - lo)


def map_activity_type(raw):
    """Mirror of app-source.jsx mapToActivityType."""
    t = (raw or "").lower()
    if "run" in t or "hike" in t or "walk" in t:
        return "Run"
    if "ride" in t or "bike" in t or "cycl" in t:
        return "Ride"
    if "swim" in t:
        return "Swim"
    if "weight" in t or "strength" in t or "workout" in t:
        return "Strength"
    return "Other"


def _act_date(a):
    return (a.get("start_date_local") or a.get("start_date") or "")[:10]


def _hr(v):
    f = fnum(v)
    return f if f is not None and 60 <= f <= 230 else None


# ------------------------------------------------------- athlete inputs

def mode_enabled(profile):
    """profile.raceTrainingMode, or the IronMan-mode flag it replaced."""
    p = profile or {}
    if "raceTrainingMode" in p:
        return bool(p.get("raceTrainingMode"))
    return bool(p.get("ironmanMode"))


def athlete_inputs(store, plans=None):
    p = store.get("profile") or {}
    weights = {k: fnum(v) for k, v in (store.get("weight-log") or {}).items() if fnum(v)}
    latest_w = weights[max(weights)] if weights else fnum(p.get("weightKg"), 75.0)
    ftp, ftp_src = None, None
    for w in sorted(((store.get("intervals-cache") or {}).get("wellness") or []),
                    key=lambda x: x.get("id") or "", reverse=True):
        for si in (w.get("sportInfo") or []):
            if si.get("type") == "Ride" and fnum(si.get("eftp")):
                ftp, ftp_src = fnum(si["eftp"]), f"intervals.icu eFTP ({w.get('id')})"
                break
        if ftp:
            break
    if not ftp:
        for plan in plans or []:
            f = fnum(((plan.get("meta") or {}).get("athlete") or {}).get("estFTP"))
            if f:
                ftp, ftp_src = f, "plan meta.athlete.estFTP"
                break
    if not ftp:
        ftp, ftp_src = DEFAULT_FTP, "default"
    hr_max = fnum(p.get("hrMaxBpm"))
    return {
        "sex": p.get("sex") or "male",
        "heightCm": fnum(p.get("heightCm"), 180.0),
        "age": fnum(p.get("age"), 35.0),
        "weightKg": latest_w,
        "neatMode": p.get("neatMode") or "multiplier",
        "neatFactor": fnum(p.get("neatFactor"), 1.15),
        "neatOffset": fnum(p.get("neatOffset"), 400.0),
        "epocSensitivity": fnum(p.get("epocSensitivity"), 1.0),
        "fatigueBuffer": bool(p.get("fatigueBuffer", True)),
        "goal": p.get("goal") or "maintain",
        "buildRatePct": fnum(p.get("buildRatePct"), 0.25),
        "loseRatePct": fnum(p.get("loseRatePct"), 0.5),
        "proteinGPerKg": fnum(p.get("proteinGPerKg"), 1.0),
        "targetWeightKg": fnum(p.get("targetWeightKg")),
        "hrMaxBpm": hr_max if hr_max and 120 <= hr_max <= 230 else None,
        "ftp": ftp, "ftpSource": ftp_src,
    }


# ------------------------------------------------- 1. session-cost model

def _record(provider, a, date, overrides):
    key = f"{provider}-{a.get('id')}"
    sec = fnum(a.get("moving_time"), 0) or 0
    kcal = fnum(a.get("calories"))
    overridden = key in overrides and fnum(overrides[key]) is not None
    if overridden:
        kcal = fnum(overrides[key])
    if provider == "strava":
        kj = fnum(a.get("kilojoules"))
    else:
        j = fnum(a.get("icu_joules"))
        kj = j / 1000.0 if j else None
    avg, peak = _hr(a.get("average_heartrate")), _hr(a.get("max_heartrate"))
    return {"id": key, "provider": provider, "date": date, "type": a.get("type"),
            "disc": map_activity_type(a.get("type")), "hours": sec / 3600.0,
            "kcal": kcal if kcal and kcal > 0 else None, "kj": kj,
            "avgHr": avg, "maxHr": peak, "hrSource": provider if avg else None,
            "athleteMaxHr": _hr(a.get("athlete_max_hr")),
            "ss": fnum(a.get("suffer_score")), "overridden": overridden, "name": a.get("name")}


def _same_session(rec, candidates):
    """The intervals.icu activity that is the same session as a Strava one
    (same date and sport, moving time within 10% / 2 min), if any."""
    best, best_d = None, None
    sec = rec["hours"] * 3600
    for c in candidates:
        if map_activity_type(c.get("type")) != rec["disc"]:
            continue
        d = abs((fnum(c.get("moving_time"), 0) or 0) - sec)
        if d <= max(120.0, 0.1 * sec) and (best_d is None or d < best_d):
            best, best_d = c, d
    return best


def extract_activities(store, ftp=DEFAULT_FTP):
    """Flattens the activity caches into per-activity records: Strava first
    (same per-date priority as the app), intervals.icu for dates Strava has
    nothing for. A Strava activity without heart rate borrows it from the
    matching intervals.icu session. kcal = override > calories (rides are
    sanity-checked against kJ in sanitize_ride_kcal)."""
    overrides = store.get("activity-kcal-overrides") or {}
    strava = ((store.get("strava-cache") or {}).get("activities")) or []
    icu = ((store.get("intervals-cache") or {}).get("activities")) or []
    icu_by_date = {}
    for a in icu:
        d = _act_date(a)
        if d:
            icu_by_date.setdefault(d, []).append(a)
    out, strava_dates = [], set()
    for a in strava:
        date = _act_date(a)
        if not date:
            continue
        strava_dates.add(date)
        rec = _record("strava", a, date, overrides)
        if rec["avgHr"] is None:
            m = _same_session(rec, icu_by_date.get(date, []))
            if m and _hr(m.get("average_heartrate")):
                rec["avgHr"], rec["maxHr"] = _hr(m.get("average_heartrate")), _hr(m.get("max_heartrate"))
                rec["athleteMaxHr"] = rec["athleteMaxHr"] or _hr(m.get("athlete_max_hr"))
                rec["hrSource"] = "intervals.icu"
        out.append(rec)
    for d, acts in icu_by_date.items():
        if d in strava_dates:
            continue
        for a in acts:
            out.append(_record("intervals", a, d, overrides))
    return out


def sanitize_ride_kcal(activities):
    """Ride calories vs kJ: calories should track mechanical work closely for
    power-metered rides (Strava's own conversion lands ~1 kcal per kJ).
    Rides without calories get kJ x the athlete's median ratio; wild outliers
    are replaced the same way. Mutates the records; returns notes."""
    by_type_ratio = {}
    for a in activities:
        if a["disc"] == "Ride" and a["kcal"] and a["kj"] and a["hours"] * 3600 >= MIN_ACTIVITY_SEC and not a["overridden"]:
            by_type_ratio.setdefault(a["type"], []).append(a["kcal"] / a["kj"])
    ratio_med = {t: _median(v) for t, v in by_type_ratio.items()}
    all_r = [r for v in by_type_ratio.values() for r in v]
    ratio_all = _median(all_r) if all_r else 1.0
    replaced = []
    for a in activities:
        if a["disc"] != "Ride" or not a["kj"] or a["overridden"] or a.get("kcalSource"):
            continue
        r_ref = ratio_med.get(a["type"], ratio_all) or ratio_all
        if a["kcal"] is None:
            a["kcal"], a["kcalSource"] = a["kj"] * r_ref, "kJ"
        elif not (0.8 * r_ref <= a["kcal"] / a["kj"] <= 1.25 * r_ref):
            replaced.append((a["date"], a["name"], round(a["kcal"]), round(a["kj"] * r_ref)))
            a["kcal"], a["kcalSource"] = a["kj"] * r_ref, "kJ (calories outlier)"
    notes = []
    if replaced:
        notes.append(f"{len(replaced)} ride(s) had calories inconsistent with kJ and were re-derived from kJ: "
                     + "; ".join(f"{d} '{n}' {c}->{k} kcal" for d, n, c, k in replaced[:6]))
    return notes, {"median": round(ratio_all, 3) if all_r else None,
                   "byType": {t: round(v, 3) for t, v in ratio_med.items()}}


def estimate_max_hr(activities, athlete, today=None):
    """Max HR per activity type: {type: {"bpm", "source"}}. Priority: the
    profile's hrMaxBpm (every sport) > intervals.icu's configured
    athlete_max_hr for that sport (latest) > the 95th percentile of that
    sport's session peaks over the last year (>= MIN_HR_PEAKS sessions) >
    another sport's value scaled by SPORT_HR_FACTOR > 208 - 0.7 x age."""
    if athlete.get("hrMaxBpm"):
        return {t: {"bpm": round(athlete["hrMaxBpm"]), "source": "profile"} for t in ACTIVITY_TYPES}
    today = today or dt.date.today()
    since = d2s(today - dt.timedelta(days=365))
    out = {}
    for t in ACTIVITY_TYPES:
        cfg = sorted((a["date"], a["athleteMaxHr"]) for a in activities if a["disc"] == t and a.get("athleteMaxHr"))
        if cfg:
            out[t] = {"bpm": round(cfg[-1][1]), "source": "intervals.icu sport settings"}
            continue
        peaks = sorted(a["maxHr"] for a in activities if a["disc"] == t and a.get("maxHr") and a["date"] >= since
                       and (a["avgHr"] is None or a["maxHr"] >= a["avgHr"]))
        if len(peaks) >= MIN_HR_PEAKS:
            out[t] = {"bpm": round(_percentile(peaks, 0.95)), "source": f"95th percentile of {len(peaks)} session peaks"}
    if out:
        run_equiv = _median([v["bpm"] / SPORT_HR_FACTOR[t] for t, v in out.items()])
        src = "scaled from " + ", ".join(sorted(out))
    else:
        run_equiv = 208 - 0.7 * (athlete.get("age") or 35)
        src = "age estimate (208 − 0.7 × age)"
    for t in ACTIVITY_TYPES:
        if t not in out:
            out[t] = {"bpm": round(run_equiv * SPORT_HR_FACTOR[t]), "source": src}
    return out


def zone_for_hr_frac(x):
    if x is None:
        return None
    for i, ub in enumerate(HR_ZONE_UPPER):
        if x < ub:
            return i + 1
    return 5


def _recency(date_s, today):
    age = max(0, (today - s2d(date_s)).days)
    return 0.5 ** (age / COST_HALF_LIFE_DAYS)


def _prev_cell_ready(prev, disc, z):
    try:
        zones = prev["sessionCost"][disc]["zones"]
        return bool((zones.get(z) or zones.get(str(z)) or {}).get("ready"))
    except (KeyError, TypeError, AttributeError):
        return False


def fit_session_costs(activities, weight_kg, max_hr=None, today=None, prev=None):
    """Personalized kcal/h per activity type and HR zone. Returns
    ({type: {...}}, notes). `prev` is the previous calibration (hysteresis
    for the ready flags). Ride kcal must already be sanitized (or this
    calls sanitize_ride_kcal itself when it hasn't been)."""
    today = today or dt.date.today()
    if max_hr is None:
        max_hr = estimate_max_hr(activities, {}, today)
    notes = []
    if not any(a.get("_sanitized") for a in activities):
        n, _ = sanitize_ride_kcal(activities)
        notes += n
        for a in activities:
            a["_sanitized"] = True
    result = {}
    for disc in ACTIVITY_TYPES:
        rows = [a for a in activities if a["disc"] == disc and a["kcal"] and a["hours"] * 3600 >= MIN_ACTIVITY_SEC]
        rates = [a["kcal"] / a["hours"] for a in rows]
        # Robust: drop per-activity rates more than 3.5 MAD from the median
        # (e.g. a 12-minute swim logged at 1,800 kcal/h).
        med = _median(rates) if rates else None
        mad = _median([abs(r - med) for r in rates]) if rates else None
        kept = [a for a in rows if med is None or not mad or abs(a["kcal"] / a["hours"] - med) <= 3.5 * 1.4826 * mad]
        n_out = len(rows) - len(kept)
        hr_max = max_hr[disc]["bpm"]
        for a in kept:
            a["w"] = a["hours"] * _recency(a["date"], today)
            a["x"] = (a["avgHr"] / hr_max) if a["avgHr"] else None
            if a["x"] is not None and not (0.35 <= a["x"] <= 1.05):
                a["x"] = None  # strap/optical glitch
        with_x = [a for a in kept if a["x"] is not None]
        overall, overall_se = weighted_mean_se([a["kcal"] / a["hours"] for a in kept], [a["w"] for a in kept])
        fit, fit_note = None, None
        if disc in HR_FITTED_TYPES:
            if len(with_x) >= 4 and (max(a["x"] for a in with_x) - min(a["x"] for a in with_x)) >= 0.04:
                fit = wls_predictive([a["x"] for a in with_x], [a["kcal"] / a["hours"] for a in with_x], [a["w"] for a in with_x])
                if fit and fit["b"] <= 0:
                    fit, fit_note = None, "heart rate doesn't explain cost yet (flat or negative slope)"
            elif len(with_x) < 4:
                fit_note = f"needs heart-rate data ({len(with_x)}/4 sessions with HR)"
            else:
                fit_note = "all sessions at the same heart rate — no spread to fit"
        n_type = len(kept)
        kcal_by_zone, detail, ready_zones = {}, {}, []
        for z in range(1, 6):
            ref = HR_ZONE_REF[z]
            bin_rows = [a for a in with_x if zone_for_hr_frac(a["x"]) == z]
            bin_mean, bin_se = weighted_mean_se([a["kcal"] / a["hours"] for a in bin_rows], [a["w"] for a in bin_rows])
            met = APP_ZONE_MET[z] * weight_kg
            extrapolated = False
            if disc == "Strength":
                val, se, src = overall, overall_se, "single rate (all zones)"
            elif fit:
                val, se = fit["a"] + fit["b"] * ref, fit["seAt"](ref)
                src = "HR fit"
                if bin_se is not None and len(bin_rows) >= 2:
                    wf, wb = 1 / max(se, 1e-6) ** 2, 1 / max(bin_se, 1e-6) ** 2
                    val = (val * wf + bin_mean * wb) / (wf + wb)
                    se = math.sqrt(1 / (wf + wb))
                    src = "HR fit + zone sessions"
                extrapolated = (len(bin_rows) < COST_MIN_ZONE_SESSIONS and
                                not (fit["xMin"] - COST_EXTRAPOLATE_MARGIN <= ref <= fit["xMax"] + COST_EXTRAPOLATE_MARGIN))
            elif bin_mean is not None:
                val, se, src = bin_mean, bin_se, "zone sessions only"
            else:
                val, se, src = overall, overall_se, "overall mean"
            if val is None:
                val, se, src = met, None, "MET (no data)"
            if z > 1 and val < kcal_by_zone[z - 1]:
                val = kcal_by_zone[z - 1]  # never cheaper at a higher zone
            rel = (se / val) if (se is not None and val > 0) else None
            thr = COST_REL_SE_HOLD if _prev_cell_ready(prev, disc, z) else COST_REL_SE_READY
            if n_type < COST_MIN_SESSIONS:
                ready, reason = False, f"{n_type}/{COST_MIN_SESSIONS} sessions"
            elif disc != "Strength" and not fit and len(bin_rows) < COST_MIN_ZONE_SESSIONS:
                ready, reason = False, fit_note or "not enough sessions in this zone"
            elif extrapolated:
                ready, reason = False, "no sessions near this zone yet"
            elif rel is None:
                ready, reason = False, "not enough sessions to measure spread"
            elif rel > thr:
                ready, reason = False, f"±{rel * 100:.0f}% (needs ≤{thr * 100:.0f}%)"
            else:
                ready, reason = True, f"±{rel * 100:.0f}%"
            if ready:
                ready_zones.append(z)
            kcal_by_zone[z] = round(val, 1)
            detail[z] = {"kcalPerHour": round(val, 1), "se": round(se, 1) if se is not None else None,
                         "relSe": round(rel, 3) if rel is not None else None, "ready": ready, "reason": reason,
                         "source": src, "n": len(bin_rows), "hours": round(sum(a["hours"] for a in bin_rows), 2),
                         "empiricalKcalPerHour": round(bin_mean, 1) if bin_mean is not None else None,
                         "refHrPct": round(ref * 100), "refHrBpm": round(ref * hr_max),
                         "appMetKcalPerHour": round(met, 1), "biasVsMetPct": round(100 * (val / met - 1), 1)}
        # Progress toward a ready cell, for the UI: sessions, then precision
        # of the best-covered zone.
        best_rel = min((detail[z]["relSe"] for z in detail if detail[z]["relSe"] is not None), default=None)
        progress = min(1.0, n_type / COST_MIN_SESSIONS)
        if progress >= 1.0 and best_rel:
            progress = min(1.0, COST_REL_SE_READY / best_rel)
        result[disc] = {
            "kcalPerHourByZone": kcal_by_zone,
            "zones": detail,
            "readyZones": ready_zones,
            "progress": round(progress, 2),
            "n": n_type, "nWithHr": len(with_x), "hours": round(sum(a["hours"] for a in kept), 1),
            "outliersDropped": n_out,
            "maxHr": max_hr[disc],
            "overallKcalPerHour": round(overall, 1) if overall else None,
            "intensityProxy": "single rate" if disc == "Strength" else "average HR / max HR",
            "fit": ({"intercept": round(fit["a"], 1), "slopePerHrPct": round(fit["b"] / 100, 2),
                     "slopeSE": round(fit["slopeSe"] / 100, 2), "r2": round(fit["r2"], 3),
                     "hrPctRange": [round(fit["xMin"] * 100), round(fit["xMax"] * 100)],
                     # Prediction SE at any HR fraction x (kcal/h), for pricing one
                     # workout at its own average HR: sqrt(s2 * (1/n + (x - mx)^2 / sxx)).
                     "pred": {"mx": round(fit["mx"], 5), "sxx": round(fit["sxx"], 6),
                              "s2": round(fit["s2Infl"], 2), "n": fit["n"]}} if fit else None),
            "fitNote": fit_note,
        }
    swim = [a for a in activities if a["disc"] == "Swim" and a["kcal"] and a["hours"] * 3600 >= MIN_ACTIVITY_SEC]
    if len(swim) >= 5:
        srates = [a["kcal"] / a["hours"] for a in swim]
        near = sum(1 for r in srates if abs(r - _median(srates)) < 25)
        if near / len(srates) > 0.4:
            notes.append(f"{near}/{len(srates)} swims sit within ±25 kcal/h of {round(_median(srates))} kcal/h — "
                         "the device appears to apply a near-fixed per-minute rate for pool swims, so swim "
                         "calories carry little intensity information.")
    return result, notes


def cell(costs, disc, zone):
    d = (costs or {}).get(disc)
    if not d:
        return None
    z = min(5, max(1, int(zone) if zone else 2))
    zones = d.get("zones") or {}
    c = zones.get(z) or zones.get(str(z))
    rate = (d.get("kcalPerHourByZone") or {}).get(z) or (d.get("kcalPerHourByZone") or {}).get(str(z))
    return {"rate": fnum(rate), "ready": bool(c and c.get("ready"))}


def session_kcal(costs, disc, zone, minutes, weight_kg=75.0, ready_only=False):
    """kcal for one session. With ready_only, a cell that isn't ready falls
    back to the app's standard MET estimate (what the app itself does)."""
    z = min(5, max(1, int(zone) if zone else 2))
    c = cell(costs, disc, z)
    if c and c["rate"] and (c["ready"] or not ready_only):
        return c["rate"] * minutes / 60.0
    return APP_ZONE_MET[z] * weight_kg * minutes / 60.0

# --------------------------------------------- weight trend (local-linear KF)

def weight_trend(weight_log, r_kg=0.45, q_level=0.02, q_slope=0.002):
    """Local-linear-trend Kalman filter + RTS smoother over daily steps.
    State [level kg, slope kg/day]. Returns list of dicts per day from first
    to last weigh-in. Mirrored in app-source.jsx (smoothWeightTrend) as a
    forward filter only — the app wants 'as of today', not hindsight."""
    items = sorted((k, fnum(v)) for k, v in (weight_log or {}).items() if fnum(v))
    if len(items) < 2:
        return []
    d0, d1 = s2d(items[0][0]), s2d(items[-1][0])
    obs = dict(items)
    n = (d1 - d0).days + 1
    x = [items[0][1], 0.0]
    P = [[1.0, 0.0], [0.0, 0.01]]
    R = r_kg ** 2
    Q = [[q_level ** 2, 0.0], [0.0, q_slope ** 2]]
    xs_f, Ps_f, xs_p, Ps_p = [], [], [], []
    for i in range(n):
        if i > 0:
            x = [x[0] + x[1], x[1]]
            P = [[P[0][0] + 2 * P[0][1] + P[1][1] + Q[0][0], P[0][1] + P[1][1]],
                 [P[0][1] + P[1][1], P[1][1] + Q[1][1]]]
        xs_p.append(list(x))
        Ps_p.append([row[:] for row in P])
        z = obs.get(d2s(d0 + dt.timedelta(days=i)))
        if z is not None:
            S = P[0][0] + R
            K0, K1 = P[0][0] / S, P[0][1] / S
            y = z - x[0]
            x = [x[0] + K0 * y, x[1] + K1 * y]
            P = [[(1 - K0) * P[0][0], (1 - K0) * P[0][1]],
                 [P[0][1] - K1 * P[0][0], P[1][1] - K1 * P[0][1]]]
        xs_f.append(list(x))
        Ps_f.append([row[:] for row in P])
    # RTS smoother, F = [[1,1],[0,1]]
    xs = [None] * n
    Ps = [None] * n
    xs[-1], Ps[-1] = xs_f[-1], Ps_f[-1]
    for i in range(n - 2, -1, -1):
        Pf = Ps_f[i]
        Pp = Ps_p[i + 1]
        # C = Pf F^T Pp^-1
        PfFt = [[Pf[0][0] + Pf[0][1], Pf[0][1]], [Pf[1][0] + Pf[1][1], Pf[1][1]]]
        det = Pp[0][0] * Pp[1][1] - Pp[0][1] * Pp[1][0]
        inv = [[Pp[1][1] / det, -Pp[0][1] / det], [-Pp[1][0] / det, Pp[0][0] / det]]
        C = [[PfFt[r][0] * inv[0][c] + PfFt[r][1] * inv[1][c] for c in range(2)] for r in range(2)]
        dx = [xs[i + 1][0] - xs_p[i + 1][0], xs[i + 1][1] - xs_p[i + 1][1]]
        xs[i] = [xs_f[i][0] + C[0][0] * dx[0] + C[0][1] * dx[1], xs_f[i][1] + C[1][0] * dx[0] + C[1][1] * dx[1]]
        dP = [[Ps[i + 1][r][c] - Pp[r][c] for c in range(2)] for r in range(2)]
        CdP = [[C[r][0] * dP[0][c] + C[r][1] * dP[1][c] for c in range(2)] for r in range(2)]
        Ps[i] = [[Pf[r][c] + CdP[r][0] * C[c][0] + CdP[r][1] * C[c][1] for c in range(2)] for r in range(2)]
    out = []
    for i in range(n):
        out.append({"date": d2s(d0 + dt.timedelta(days=i)),
                    "levelKg": xs[i][0], "levelSd": math.sqrt(max(0, Ps[i][0][0])),
                    "slopeKgPerDay": xs[i][1], "slopeSd": math.sqrt(max(0, Ps[i][1][1])),
                    "filteredLevelKg": xs_f[i][0], "filteredSlopeKgPerDay": xs_f[i][1],
                    "observedKg": obs.get(d2s(d0 + dt.timedelta(days=i)))})
    return out


# ------------------------------------------------ 2. energy-balance fit

def build_daily(store, costs, start, end, ftp=DEFAULT_FTP, max_hr=None, activities=None):
    """Per-day intake, carbs and session kcal, counted the way the app counts
    actual days (override > calories > kJ-derived; intervals.icu only on
    dates Strava has nothing for). An activity with no kcal at all is
    modeled from the session-cost fit at its HR zone (Z2 without HR)."""
    nut = store.get("nutrition-log") or {}
    if activities is None:
        activities = extract_activities(store, ftp)
        sanitize_ride_kcal(activities)
    by_date = {}
    for a in activities:
        by_date.setdefault(a["date"], []).append(a)
    synced = set(((store.get("strava-cache") or {}).get("syncedDates")) or []) | \
        set(((store.get("intervals-cache") or {}).get("syncedDates")) or [])
    days = []
    d = start
    while d <= end:
        k = d2s(d)
        e = effective_nutrition_entry(nut.get(k))
        intake = fnum(e.get("calories")) if e else None
        if intake is not None and intake <= 0:
            intake = None
        carbs = fnum(e.get("carbs")) if e else None
        kcal, hours, imputed = 0.0, 0.0, 0
        for a in by_date.get(k, []):
            hours += a["hours"]
            if a["kcal"]:
                kcal += a["kcal"]
            elif a["disc"]:
                z = 2
                if a.get("avgHr") and max_hr:
                    z = zone_for_hr_frac(a["avgHr"] / max_hr[a["disc"]]["bpm"]) or 2
                kcal += session_kcal(costs, a["disc"], z, a["hours"] * 60)
                imputed += 1
        days.append({"date": k, "intake": intake, "carbs": carbs, "sessionKcal": kcal, "hours": hours,
                     "imputed": imputed, "synced": k in synced or bool(by_date.get(k))})
        d += dt.timedelta(days=1)
    return days


def _kf_loglik(days, weights, neat, k, bmr_fn, w0, q_kg=0.05, r_kg=0.45, carb_mean=None):
    w, P = w0, 0.5 ** 2
    ll = 0.0
    prev = None
    for day in days:
        z = weights.get(day["date"])
        if z is not None:
            R = r_kg ** 2
            # glycogen/water: the morning after a big day or a big carb swing
            # carries extra, non-tissue weight noise.
            if prev is not None:
                if prev["sessionKcal"] > 2000:
                    R *= 2.0
                if carb_mean and prev["carbs"] is not None and abs(prev["carbs"] - carb_mean) > 200:
                    R *= 1.5
            S = P + R
            y = z - w
            ll += -0.5 * (math.log(2 * math.pi * S) + y * y / S)
            K = P / S
            w += K * y
            P *= (1 - K)
        if day["intake"] is not None:
            E = neat * bmr_fn(w) + k * day["sessionKcal"]
            w += (day["intake"] - E) / KCAL_PER_KG
            P += q_kg ** 2
        else:
            P += q_kg ** 2 + (600 / KCAL_PER_KG) ** 2  # unknown intake: ~±600 kcal
        prev = day
    return ll


def fit_energy_balance(days, weights, bmr_fn, prior_neat, prior_k, prior_sd_neat=0.10, prior_sd_k=0.15,
                       neat_grid=(0.9, 1.9, 0.01), k_grid=(0.5, 1.6, 0.01), q_kg=0.05, r_kg=0.45):
    """Grid posterior over (neat, k). `days` must start on/just before the
    first weigh-in. Returns posterior summary + data-only MLE."""
    wdays = [d for d in days if d["date"] in weights]
    if len(wdays) < 5:
        return {"insufficient": True, "nWeighIns": len(wdays)}
    w0 = weights[wdays[0]["date"]]
    carbs = [d["carbs"] for d in days if d["carbs"] is not None]
    carb_mean = sum(carbs) / len(carbs) if carbs else None

    def frange(lo, hi, st):
        n = int(round((hi - lo) / st)) + 1
        return [round(lo + i * st, 6) for i in range(n)]
    ng, kg = frange(*neat_grid), frange(*k_grid)
    grid = []
    best_ll, best = -1e18, None
    for nv in ng:
        row = []
        for kv in kg:
            ll = _kf_loglik(days, weights, nv, kv, bmr_fn, w0, q_kg, r_kg, carb_mean)
            lp = -0.5 * ((nv - prior_neat) / prior_sd_neat) ** 2 - 0.5 * ((kv - prior_k) / prior_sd_k) ** 2
            row.append((ll, ll + lp))
            if ll > best_ll:
                best_ll, best = ll, (nv, kv)
        grid.append(row)
    mx = max(c[1] for row in grid for c in row)
    tot = m_n = m_k = 0.0
    for i, nv in enumerate(ng):
        for j, kv in enumerate(kg):
            p = math.exp(grid[i][j][1] - mx)
            tot += p
            m_n += p * nv
            m_k += p * kv
    m_n /= tot
    m_k /= tot
    v_n = v_k = c_nk = 0.0
    for i, nv in enumerate(ng):
        for j, kv in enumerate(kg):
            p = math.exp(grid[i][j][1] - mx) / tot
            v_n += p * (nv - m_n) ** 2
            v_k += p * (kv - m_k) ** 2
            c_nk += p * (nv - m_n) * (kv - m_k)
    sd_n, sd_k = math.sqrt(v_n), math.sqrt(v_k)
    corr = c_nk / (sd_n * sd_k) if sd_n > 0 and sd_k > 0 else 0.0
    # How much the data moved us: posterior SD vs prior SD (1.0 = learned nothing)
    # Data-only (flat-prior) marginal SD of the total daily expenditure level
    # is the better-identified quantity; report it.
    mean_bmr = sum(bmr_fn(weights[d["date"]]) for d in wdays) / len(wdays)
    logged = [d for d in days if d["intake"] is not None]
    mean_sess = sum(d["sessionKcal"] for d in logged) / len(logged)
    mean_intake = sum(d["intake"] for d in logged) / len(logged)
    tot_e_mean = m_n * mean_bmr + m_k * mean_sess
    tot_e_var = (mean_bmr * sd_n) ** 2 + (mean_sess * sd_k) ** 2 + 2 * mean_bmr * mean_sess * c_nk
    return {
        "insufficient": False,
        "neat": round(m_n, 3), "neatSd": round(sd_n, 3),
        "activityScale": round(m_k, 3), "activityScaleSd": round(sd_k, 3),
        "corrNeatScale": round(corr, 3),
        "prior": {"neat": prior_neat, "neatSd": prior_sd_neat, "activityScale": prior_k, "activityScaleSd": prior_sd_k},
        "shrinkage": {"neatSdRatio": round(sd_n / prior_sd_neat, 2), "activityScaleSdRatio": round(sd_k / prior_sd_k, 2)},
        "dataOnlyMle": {"neat": best[0], "activityScale": best[1]},
        "meanDailyExpenditure": round(tot_e_mean), "meanDailyExpenditureSd": round(math.sqrt(max(0, tot_e_var))),
        "meanDailyIntake": round(mean_intake), "meanDailySessionKcal": round(mean_sess), "meanBmr": round(mean_bmr),
        "nDays": len(days), "nWeighIns": len(wdays), "nLoggedDays": len(logged),
        # The same two parameters as burns: NEAT above BMR (kcal/day at the
        # window's mean BMR) and EPOC as a share of session kcal (k - 1, net
        # of any device bias — k < 1 means the device over-reads).
        "neatKcalPerDay": round((m_n - 1) * mean_bmr), "neatKcalPerDaySd": round(sd_n * mean_bmr),
        "epocPct": round((m_k - 1) * 100, 1), "epocPctSd": round(sd_k * 100, 1),
        "epocKcalPerDay": round((m_k - 1) * mean_sess),
        "noise": {"processKgPerDay": q_kg, "measurementKg": r_kg},
    }


# ------------------------------------------------ 3. empirical relation

def fit_empirical_relation(store, trend, today=None):
    today = today or dt.date.today()
    nut = store.get("nutrition-log") or {}
    acts = ((store.get("strava-cache") or {}).get("activities")) or []
    overrides = store.get("activity-kcal-overrides") or {}
    wk = {}
    for k, raw in nut.items():
        e = effective_nutrition_entry(raw)
        if not e or fnum(e.get("calories")) is None:
            continue
        ws = d2s(week_start(s2d(k)))
        w = wk.setdefault(ws, {"intake": [], "hours": 0.0, "actKcal": 0.0, "actKcalN": 0, "actN": 0, "ctl": []})
        w["intake"].append(fnum(e["calories"]))
    first_act = None
    for a in acts:
        k = (a.get("start_date_local") or "")[:10]
        if not k:
            continue
        first_act = k if first_act is None or k < first_act else first_act
        ws = d2s(week_start(s2d(k)))
        w = wk.setdefault(ws, {"intake": [], "hours": 0.0, "actKcal": 0.0, "actKcalN": 0, "actN": 0, "ctl": []})
        w["hours"] += (fnum(a.get("moving_time"), 0) or 0) / 3600
        w["actN"] += 1
        kc = fnum(overrides.get(f"strava-{a.get('id')}")) or fnum(a.get("calories"))
        if kc:
            w["actKcal"] += kc
            w["actKcalN"] += 1
    # intervals.icu seeds CTL at 0 on the first day it has history, so CTL
    # is an artifact of that start date (not fitness) for roughly one
    # 42-day time constant afterwards — skip that warm-up.
    wellness = [x for x in ((store.get("intervals-cache") or {}).get("wellness")) or []
                if fnum(x.get("ctl")) is not None and x.get("id")]
    ctl_valid_from = None
    if wellness:
        ctl_valid_from = d2s(s2d(min(x["id"] for x in wellness)) + dt.timedelta(days=42))
    for x in wellness:
        if x["id"] >= ctl_valid_from:
            ws = d2s(week_start(s2d(x["id"])))
            if ws in wk:
                wk[ws]["ctl"].append(fnum(x["ctl"]))
    slope_by_date = {t["date"]: t["slopeKgPerDay"] for t in trend}
    cur_ws = d2s(week_start(today))
    rows, excluded = [], []
    for ws in sorted(wk):
        w = wk[ws]
        if ws >= cur_ws or len(w["intake"]) < 5:
            excluded.append((ws, "partial/current week"))
            continue
        if first_act and ws < d2s(week_start(s2d(first_act))):
            excluded.append((ws, "before first Strava activity (training unknown)"))
            continue
        intake = sum(w["intake"]) / len(w["intake"])
        slopes = [slope_by_date[d2s(s2d(ws) + dt.timedelta(days=i))] for i in range(7)
                  if d2s(s2d(ws) + dt.timedelta(days=i)) in slope_by_date]
        slope = sum(slopes) / len(slopes) if slopes else None
        stable = intake - slope * KCAL_PER_KG if slope is not None else intake
        rows.append({"weekStart": ws, "intake": round(intake), "hours": round(w["hours"], 2),
                     "actKcalPerDay": round(w["actKcal"] / 7) if w["actN"] and w["actKcalN"] >= 0.8 * w["actN"] else None,
                     "ctl": round(sum(w["ctl"]) / len(w["ctl"]), 1) if w["ctl"] else None,
                     "trendKgPerWeek": round(slope * 7, 3) if slope is not None else None,
                     "weightStableIntake": round(stable), "weightKnown": slope is not None})

    def ols(key, rows_):
        pts = [(r[key], r["weightStableIntake"]) for r in rows_ if r[key] is not None]
        f = wls([p[0] for p in pts], [p[1] for p in pts], [1.0] * len(pts))
        if not f:
            return None
        resid = [y - (f[0] + f[1] * x) for x, y in pts]
        sd = math.sqrt(sum(r * r for r in resid) / max(1, len(pts) - 2))
        return {"intercept": round(f[0]), "slope": round(f[1], 2), "slopeSE": round(f[3], 2) if f[3] else None,
                "r2": round(f[4], 3), "residualSd": round(sd), "n": len(pts),
                "xRange": [min(p[0] for p in pts), max(p[0] for p in pts)]}
    return {
        "weeks": rows,
        "excludedWeeks": excluded,
        "vsHours": ols("hours", rows),
        "vsHoursWeighInWeeksOnly": ols("hours", [r for r in rows if r["weightKnown"]]),
        "vsActivityKcalPerDay": ols("actKcalPerDay", rows),
        "vsCtl": ols("ctl", rows),
        "ctlValidFrom": ctl_valid_from,
        "note": ("Weeks without weigh-ins are assumed weight-stable (intake taken as-is); weeks with "
                 "weigh-ins are corrected by the smoothed weight slope x 7700 kcal/kg."),
    }


# ---------------------------------------------------- 4. plan projection

def classify_zone(disc, title, detail):
    """Same heuristic as schedule_sync.classify_zone (duplicated to keep this
    module importable on its own)."""
    if disc == "strength":
        return 1
    text = f"{title} {detail}".lower()
    if "recovery" in text and "spin" in text:
        return 1
    if any(k in text for k in ["dress rehearsal", "marathon pace", "tempo", "threshold", "race power",
                                "race-pace", "race pace", "hills", "surges", "70.3 pace"]):
        return 3
    return 2


def day_carb_g_per_kg(sessions_for_day, costs, k_scale, weight_kg=75.0, personalized=True):
    """sessions_for_day: list of (disc, zone, mins). Returns
    (gPerKg, sessionKcal, personalMinutes). Session kcal uses a personalized
    cell only where it's ready; the day-load carb periodization only applies
    while the mode is active (personalized=True) — otherwise it's the app's
    plain IOC/Burke tier."""
    mins = sum(m for _, _, m in sessions_for_day)
    kcal, personal_min = 0.0, 0.0
    for d, z, m in sessions_for_day:
        c = cell(costs, d, z)
        if c and c["ready"]:
            personal_min += m
        kcal += k_scale * session_kcal(costs, d, z, m, weight_kg, ready_only=True)
    avg_if = (sum(APP_ZONE_IF.get(z, 0.65) * m for _, z, m in sessions_for_day) / mins) if mins else 0.5
    g = ioc_carb_g_per_kg(mins, avg_if)
    if personalized:
        g = max(g, carb_g_per_kg_for_load(kcal))
    return g, kcal, personal_min


def standard_neat(athlete, bmr):
    """The app's standard NEAT multiplier (profile neatFactor, or the offset
    expressed as a multiplier)."""
    if athlete.get("neatMode") == "offset":
        return 1 + (athlete.get("neatOffset") or 0.0) / bmr
    return athlete.get("neatFactor") or 1.15


def project_plan(plans, calibration, athlete, start=None, end=None, today=None):
    """Weekly projection from plan JSON(s). Returns list of week dicts.
    Uses the latest athlete weight throughout (no projected weight drift).

    Each week may carry a "source" (echoed back) — live_plan_weeks() tags
    weeks expanded from the live training-schedule vs plan-file fallbacks.
    With `today`, days before it are left out of that week's averages: the
    live schedule drops a plan's past single sessions, so the current week's
    elapsed days would otherwise read as rest days."""
    today_s = d2s(today) if today else None
    costs = calibration["sessionCost"]
    eb = calibration["energyBalance"]
    w = athlete["weightKg"]
    bmr = calc_bmr(athlete["sex"], w, athlete["heightCm"], athlete["age"])
    # Personalized NEAT / EPOC only while the mode is active (energy balance
    # ready); otherwise the app's standard model: profile NEAT and the
    # average EPOC heuristic (~8% x sensitivity).
    active = bool((calibration.get("status") or {}).get("active"))
    if active:
        neat, k = eb["neat"], eb["activityScale"]
    else:
        neat, k = standard_neat(athlete, bmr), 1 + 0.08 * (athlete.get("epocSensitivity") or 1.0)
    goal = athlete["goal"]
    goal_kcal = 0.0
    if goal == "build":
        goal_kcal = athlete["buildRatePct"] / 100 * w * KCAL_PER_KG / 7
    elif goal == "lose":
        goal_kcal = -athlete["loseRatePct"] / 100 * w * KCAL_PER_KG / 7
    protein_g = (athlete.get("targetWeightKg") or w) * athlete["proteinGPerKg"]
    # Several plan files can cover the same week (an old export left beside
    # a regenerated one). Callers pass plans oldest -> newest; for each week
    # the LAST plan that has it wins outright (never summed, which would
    # double-count).
    weeks = {}
    for plan in plans:
        for wk in plan.get("weeks", []):
            ws = wk.get("weekStart")
            if not ws:
                continue
            if start and ws < start:
                continue
            if end and ws > end:
                continue
            weeks[ws] = {"wk": wk, "sessions": list(wk.get("sessions", []))}
    out = []
    for ws in sorted(weeks):
        wk = weeks[ws]["wk"]
        days = {i: [] for i in range(7)}
        race_days = []
        planned_min = 0
        for s in weeks[ws]["sessions"]:
            mins = fnum(s.get("mins"), 0) or 0
            if mins <= 0:
                continue
            try:
                di = DAY_NAMES.index(s["day"])
            except (KeyError, ValueError):
                continue
            if (s.get("title") or "").upper().startswith("RACE"):
                # Race day itself is excluded from the weekly averages (the
                # app's race entry + carb-load logic handles it). Checked
                # before the discipline so a race entry with no plan
                # discipline (the live schedule's "Other") still counts.
                race_days.append({"day": s["day"], "title": s["title"], "mins": mins})
                continue
            disc = PLAN_DISC_TO_DISC.get(s.get("disc"))
            if not disc:
                continue
            if today_s and d2s(s2d(ws) + dt.timedelta(days=di)) < today_s:
                continue
            zone = s.get("zone") if isinstance(s.get("zone"), int) else classify_zone(s["disc"], s.get("title", ""), s.get("detail", ""))
            planned_min += mins
            days[di].append((disc, zone, mins))
        race_idx = {DAY_NAMES.index(r["day"]) for r in race_days}
        dem, carbs, gkg, sess, tgt, fats = [], [], [], [], [], []
        personal_min = 0.0
        for i in range(7):
            if i in race_idx:
                continue  # race day itself is excluded from the weekly average
            if today_s and d2s(s2d(ws) + dt.timedelta(days=i)) < today_s:
                continue  # already elapsed (see docstring)
            g, skcal, pm = day_carb_g_per_kg(days[i], costs, k, w, personalized=active)
            personal_min += pm
            d = neat * bmr + skcal
            # Same macro bookkeeping as the app: fat fills the remainder,
            # floored at 20% of Target; Target never below the macro sum.
            t = d + goal_kcal
            if active and skcal > 0:
                t = max(t, d)  # the mode's training-day floor
            fat = max(t * 0.20 / 9, (t - g * w * 4 - protein_g * 4) / 9)
            t = max(t, g * w * 4 + protein_g * 4 + fat * 9)
            dem.append(d)
            tgt.append(t)
            fats.append(fat)
            sess.append(skcal)
            gkg.append(g)
            carbs.append(g * w)
        n = len(dem) or 1
        avg_dem = sum(dem) / n
        avg_carb = sum(carbs) / n
        target = sum(tgt) / n
        carb_kcal_share = avg_carb * 4 / target if target else None
        out.append({
            "weekStart": ws, "phase": wk.get("phase"), "source": wk.get("source"),
            "daysCounted": len(dem), "plannedHours": round(planned_min / 60, 1),
            "planTotalHours": wk.get("totalHours"),
            "sessionKcalPerDay": round(sum(sess) / n),
            "demandKcalPerDay": round(avg_dem), "targetKcalPerDay": round(target),
            "peakDayDemandKcal": round(max(dem)) if dem else None,
            "daysOver6500": sum(1 for x in tgt if x > 6500),
            "carbGPerDay": round(avg_carb), "carbGPerKg": round(avg_carb / w, 2),
            "peakDayCarbGPerKg": round(max(gkg), 1) if gkg else None,
            "proteinGPerDay": round(protein_g),
            "fatGPerDay": round(sum(fats) / n),
            "carbShareOfTarget": round(carb_kcal_share, 2) if carb_kcal_share else None,
            "raceDays": race_days,
            "model": "personalized" if active else "standard",
            "personalizedSessionShare": round(personal_min / planned_min, 2) if planned_min else None,
        })
    return out


def _js_weekday(d):
    """Python date -> the app's daysOfWeek numbering (0 = Sun .. 6 = Sat)."""
    return (d.weekday() + 1) % 7


def scheduled_sessions_for_date(schedule, date_s):
    """Mirror of app-source.jsx getScheduledSessionsForDate: the non-race
    entries (single or recurring) that fall on date_s."""
    out = []
    wd = None
    for e in schedule:
        kind = e.get("kind")
        if kind == "race":
            continue
        if kind == "single":
            if e.get("date") == date_s:
                out.append(e)
            continue
        if wd is None:
            wd = _js_weekday(s2d(date_s))
        if wd not in (e.get("daysOfWeek") or []):
            continue
        if not e.get("startDate") or date_s < e["startDate"]:
            continue
        if e.get("endDate") and date_s > e["endDate"]:
            continue
        if date_s in (e.get("skipDates") or []):
            continue
        out.append(e)
    return out


def schedule_week(schedule, races, ws):
    """One Monday-start week of the live training-schedule in plan-week shape
    ({weekStart, sessions: [{day, disc, mins, zone, title}]}). Race entries
    become "RACE — ..." sessions so project_plan drops their day; durations
    are used as stored (a taper is planned as shorter sessions, there's no
    automatic one). Returns (week, n_training_sessions)."""
    sessions, n = [], 0
    race_by_date = {r["raceDate"]: r for r in races}
    for i in range(7):
        ds = d2s(s2d(ws) + dt.timedelta(days=i))
        race = race_by_date.get(ds)
        if race:
            sessions.append({"day": DAY_NAMES[i], "disc": None, "mins": fnum(race.get("durationMin"), 0) or 1,
                             "title": f"RACE — {race.get('notes') or 'race'}"})
        for e in scheduled_sessions_for_date(schedule, ds):
            mins = fnum(e.get("durationMin"), 0) or 0
            disc = SCHEDULE_TYPE_TO_PLAN_DISC.get(e.get("activityType"))
            n += 1  # counts toward "the schedule covers this week" even if unmodelled (Other)
            if not disc or mins <= 0:
                continue
            z = e.get("zone")
            try:
                z = min(5, max(1, int(z)))
            except (TypeError, ValueError):
                z = 2
            sessions.append({"day": DAY_NAMES[i], "disc": disc, "mins": round(mins),
                             "zone": z, "title": e.get("notes") or e.get("activityType") or ""})
    return {"weekStart": ws, "sessions": sessions}, n


def live_plan_weeks(schedule, plans, start, end=None):
    """Plan-shaped weeks for project_plan, taken from the live
    `training-schedule` store key, falling back to plan files for weeks the
    schedule doesn't reach.

    plans: [(tag, plan_dict)] oldest -> newest (a later file wins a week).
    Weeks from `start` through the last week holding any live session come
    from the schedule (an empty week in that span is a genuine rest week,
    not a gap). Weeks after it fall back to the newest plan file that has
    them, tagged with that file's name; with no plan week either, the week
    is left out. A live week borrows the plan's `phase` label when a plan
    covers it. Returns (weeks, info) with info = {liveThrough, fallbackSources}.
    """
    schedule = [e for e in (schedule or []) if isinstance(e, dict)]
    races = sorted((e for e in schedule if e.get("kind") == "race" and e.get("raceDate")),
                   key=lambda r: r["raceDate"])
    plan_weeks = {}
    for tag, plan in plans or []:
        for wk in plan.get("weeks", []):
            ws = wk.get("weekStart")
            if ws:
                plan_weeks[ws] = (tag, wk)
    start = d2s(week_start(s2d(start)))
    if end:
        horizon = d2s(week_start(s2d(end)))
    else:
        candidates = [ws for ws in plan_weeks]
        candidates += [d2s(week_start(s2d(r["raceDate"]))) for r in races]
        candidates += [d2s(week_start(s2d(e["date"]))) for e in schedule
                       if e.get("kind") == "single" and e.get("date")]
        candidates += [d2s(week_start(s2d(e["endDate"]))) for e in schedule
                       if e.get("kind") not in ("race", "single") and e.get("endDate")]
        if any(e.get("kind") not in ("race", "single") and not e.get("endDate") for e in schedule):
            candidates.append(d2s(s2d(start) + dt.timedelta(weeks=LIVE_HORIZON_WEEKS)))
        horizon = max([c for c in candidates if c >= start], default=start)
    live, live_through = {}, None
    ws = start
    while ws <= horizon:
        wk, n = schedule_week(schedule, races, ws)
        live[ws] = wk
        if n:
            live_through = ws
        ws = d2s(s2d(ws) + dt.timedelta(weeks=1))
    out, fallback = [], []
    for ws in sorted(live):
        plan = plan_weeks.get(ws)
        if live_through and ws <= live_through:
            wk = dict(live[ws], source="schedule")
            if plan:
                wk["phase"] = plan[1].get("phase")
            out.append(wk)
        elif plan:
            out.append(dict(plan[1], weekStart=ws, source=plan[0]))
            if plan[0] not in fallback:
                fallback.append(plan[0])
    return out, {"liveThrough": live_through, "fallbackSources": fallback}


# ------------------------------------------------------------ readiness

def energy_balance_readiness(eb, days, weights, prev_ready=False):
    """Whether the NEAT / EPOC fit is accurate enough to replace the app's
    standard numbers. Returns {ready, progress, requirements: [...]}, each
    requirement {key, label, ok, have, need}. Looser precision bound to stay
    ready than to become ready (EB_SD_HOLD vs EB_SD_READY)."""
    wkeys = sorted(k for k in weights if days and days[0]["date"] <= k <= days[-1]["date"])
    n_w = len(wkeys)
    span = (s2d(wkeys[-1]) - s2d(wkeys[0])).days if n_w >= 2 else 0
    logged = sum(1 for d in days if d["intake"] is not None)
    frac = logged / len(days) if days else 0.0
    sd = None if eb.get("insufficient") else fnum(eb.get("meanDailyExpenditureSd"))
    thr = EB_SD_HOLD if prev_ready else EB_SD_READY
    reqs = [
        {"key": "weighIns", "label": "weigh-ins", "ok": n_w >= EB_MIN_WEIGH_INS, "have": n_w, "need": EB_MIN_WEIGH_INS},
        {"key": "span", "label": "days between first and last weigh-in", "ok": span >= EB_MIN_SPAN_DAYS,
         "have": span, "need": EB_MIN_SPAN_DAYS},
        {"key": "logging", "label": "% of days food-logged", "ok": frac >= EB_MIN_LOGGED_FRACTION,
         "have": round(frac * 100), "need": round(EB_MIN_LOGGED_FRACTION * 100)},
        {"key": "precision", "label": "± kcal/day on daily expenditure", "ok": sd is not None and sd <= thr,
         "have": round(sd) if sd is not None else None, "need": round(thr), "lowerIsBetter": True},
    ]
    parts = [min(1.0, n_w / EB_MIN_WEIGH_INS), min(1.0, span / EB_MIN_SPAN_DAYS),
             min(1.0, frac / EB_MIN_LOGGED_FRACTION), min(1.0, thr / sd) if sd else 0.0]
    return {"ready": all(r["ok"] for r in reqs), "progress": round(min(parts), 2), "requirements": reqs}


def input_fingerprint(store):
    """Hash of everything the calibration reads, so the server can tell when
    a re-fit would change anything."""
    p = store.get("profile") or {}
    prof = {k: p.get(k) for k in ("sex", "heightCm", "age", "neatMode", "neatFactor", "neatOffset",
                                  "epocSensitivity", "fatigueBuffer", "hrMaxBpm")}
    sc = (store.get("strava-cache") or {}).get("activities") or []
    ic_ = (store.get("intervals-cache") or {}).get("activities") or []
    blob = {
        "profile": prof,
        "weights": store.get("weight-log") or {},
        "intake": {k: (effective_nutrition_entry(v) or {}).get("calories")
                   for k, v in (store.get("nutrition-log") or {}).items()},
        "strava": sorted((str(a.get("id")), str(a.get("calories")), str(a.get("average_heartrate")),
                          str(a.get("moving_time"))) for a in sc),
        "icu": sorted((str(a.get("id")), str(a.get("calories")), str(a.get("average_heartrate"))) for a in ic_),
        "overrides": store.get("activity-kcal-overrides") or {},
    }
    return hashlib.sha1(json.dumps(blob, sort_keys=True, default=str).encode()).hexdigest()


# ------------------------------------------------------------- driver

def run_calibration(store, plans=None, today=None, prev=None):
    """Fits everything and returns the calibration dict. `prev` is the
    previous calibration (readiness hysteresis, activeSince, history)."""
    today = today or dt.date.today()
    prev = prev if isinstance(prev, dict) and prev.get("version") == CALIBRATION_VERSION else None
    ath = athlete_inputs(store, plans)
    acts = extract_activities(store, ath["ftp"])
    notes, ride_ratio = sanitize_ride_kcal(acts)
    for a in acts:
        a["_sanitized"] = True
    max_hr = estimate_max_hr(acts, ath, today)
    costs, cost_notes = fit_session_costs(acts, ath["weightKg"], max_hr, today, prev)
    notes += cost_notes
    weights = {k: fnum(v) for k, v in (store.get("weight-log") or {}).items() if fnum(v) and k <= d2s(today)}
    trend = weight_trend(weights)
    eb = {"insufficient": True, "nWeighIns": len(weights)}
    window, days = None, []
    if len(weights) >= 2:
        w_end = s2d(max(weights))
        w_start = max(s2d(min(weights)), w_end - dt.timedelta(days=EB_WINDOW_DAYS))
        win_weights = {k: v for k, v in weights.items() if d2s(w_start) <= k <= d2s(w_end)}
        days = build_daily(store, costs, w_start, w_end, ath["ftp"], max_hr, acts)
        imputed = sum(d["imputed"] for d in days)
        if imputed:
            notes.append(f"{imputed} activity(ies) in the weigh-in window had no calories/kJ; modeled from the session-cost fit.")

        def bmr_fn(wkg):
            return calc_bmr(ath["sex"], wkg, ath["heightCm"], ath["age"])
        # Prior: the app's CURRENT standard model, expressed in this model's
        # terms. Effective NEAT absorbs the +5% fatigue buffer when it's
        # enabled; the activity scale absorbs EPOC (5-12% of session kcal x
        # epocSensitivity; ~8% typical).
        if ath["neatMode"] == "offset":
            mean_bmr = sum(bmr_fn(v) for v in win_weights.values()) / len(win_weights)
            prior_neat = 1 + ath["neatOffset"] / mean_bmr
        else:
            prior_neat = ath["neatFactor"]
        if ath["fatigueBuffer"]:
            prior_neat += 0.05
        prior_k = 1 + 0.08 * ath["epocSensitivity"]
        eb = fit_energy_balance(days, win_weights, bmr_fn, round(prior_neat, 3), round(prior_k, 3))
        window = {"start": d2s(w_start), "end": d2s(w_end), "days": EB_WINDOW_DAYS}
        if not eb.get("insufficient"):
            if eb["shrinkage"]["neatSdRatio"] > 0.8 and eb["shrinkage"]["activityScaleSdRatio"] > 0.8:
                notes.append("Weigh-in data barely narrowed NEAT or EPOC individually (posterior SD > 80% of "
                             "prior SD); the TOTAL expenditure level is what the data pins down — the NEAT vs "
                             "EPOC split leans on the prior.")
    prev_status = (prev or {}).get("status") or {}
    eb_ready = energy_balance_readiness(eb, days, weights, prev_ready=bool(prev_status.get("active")))
    if eb.get("insufficient"):
        eb.update({"neat": ath["neatFactor"], "activityScale": 1 + 0.08 * ath["epocSensitivity"],
                   "neatSd": None, "activityScaleSd": None})
    eb["readiness"] = eb_ready
    active = eb_ready["ready"]
    active_since = None
    if active:
        active_since = prev_status.get("activeSince") if prev_status.get("active") else None
        active_since = active_since or d2s(today)
    n_cells = sum(len(costs[t]["readyZones"]) for t in ACTIVITY_TYPES)
    status = {
        "active": active,
        "activeSince": active_since,
        "energyBalanceReady": eb_ready["ready"],
        "costCellsReady": n_cells,
        "costCellsTotal": 5 * len(ACTIVITY_TYPES),
        "readyTypes": [t for t in ACTIVITY_TYPES if costs[t]["readyZones"]],
        "progress": eb_ready["progress"],
        # When `active` last flipped (or the first fit).
        "changedOn": (prev_status.get("changedOn") if prev and bool(prev_status.get("active")) == active
                      else d2s(today)),
    }
    empirical = fit_empirical_relation(store, trend, today)
    nut = store.get("nutrition-log") or {}
    act_dates = sorted(a["date"] for a in acts)
    data_window = {
        "nutrition": [min(nut), max(nut)] if nut else None,
        "weighIns": [min(weights), max(weights)] if weights else None,
        "nWeighIns": len(weights),
        "activities": [act_dates[0], act_dates[-1]] if act_dates else None,
        "activitiesWithCalories": sum(1 for a in acts if a["kcal"]),
        "activitiesWithHeartRate": sum(1 for a in acts if a["avgHr"]),
        "nActivities": len(acts),
    }
    # One entry per fit date: how the personalized numbers move over time.
    entry = {"date": d2s(today), "active": active,
             "neat": eb.get("neat"), "neatSd": eb.get("neatSd"),
             "epocPct": eb.get("epocPct"), "maintenance": eb.get("meanDailyExpenditure"),
             "maintenanceSd": eb.get("meanDailyExpenditureSd"),
             "costs": {t: [costs[t]["kcalPerHourByZone"][z] for z in range(1, 6)] for t in ACTIVITY_TYPES},
             "readyCells": n_cells}
    history = [h for h in ((prev or {}).get("history") or []) if h.get("date") != entry["date"]]
    history = (history + [entry])[-HISTORY_MAX:]
    last_t = trend[-1] if trend else None
    return {
        "version": CALIBRATION_VERSION,
        "fittedAt": dt.datetime.now().isoformat(timespec="seconds"),
        "fittedOn": d2s(today),
        "inputHash": input_fingerprint(store),
        "status": status,
        "dataWindow": data_window,
        "energyBalanceWindow": window,
        "athlete": {k: ath[k] for k in ("weightKg", "heightCm", "age", "sex", "ftp", "ftpSource", "hrMaxBpm")},
        "maxHr": max_hr,
        "hrZones": {"upper": HR_ZONE_UPPER, "ref": HR_ZONE_REF},
        "sessionCost": {d: costs[d] for d in ACTIVITY_TYPES},
        "rideCalPerKj": ride_ratio,
        "energyBalance": eb,
        "empirical": empirical,
        "weightTrend": ({"date": last_t["date"], "levelKg": round(last_t["filteredLevelKg"], 2),
                         "slopeKgPerWeek": round(last_t["filteredSlopeKgPerDay"] * 7, 3),
                         "smoothedSlopeKgPerWeek": round(last_t["slopeKgPerDay"] * 7, 3),
                         "slopeSdKgPerWeek": round(last_t["slopeSd"] * 7, 3)} if last_t else None),
        "thresholds": {"costRelSeReady": COST_REL_SE_READY, "costRelSeHold": COST_REL_SE_HOLD,
                       "costMinSessions": COST_MIN_SESSIONS, "ebSdReady": EB_SD_READY, "ebSdHold": EB_SD_HOLD,
                       "ebMinWeighIns": EB_MIN_WEIGH_INS, "ebMinSpanDays": EB_MIN_SPAN_DAYS,
                       "ebMinLoggedFraction": EB_MIN_LOGGED_FRACTION, "costHalfLifeDays": COST_HALF_LIFE_DAYS,
                       "ebWindowDays": EB_WINDOW_DAYS},
        "history": history,
        "carbLoadAnchors": CARB_LOAD_ANCHORS,
        "notes": notes,
    }


def load_plans(paths):
    plans = []
    for p in paths or []:
        with open(p) as f:
            data = json.load(f)
        if isinstance(data, dict) and "weeks" in data:
            plans.append(data)
    return plans


def main(argv=None):
    ap = argparse.ArgumentParser(description="Fit the Race Training Mode models from an app store.")
    ap.add_argument("--store", required=True)
    ap.add_argument("--plan", action="append", default=[],
                    help="plan JSON (repeatable, oldest first — a later file wins for any week both cover)")
    ap.add_argument("--out", help="write calibration (+ projection) JSON here; default stdout")
    ap.add_argument("--from", dest="start", help="projection start week (YYYY-MM-DD)")
    ap.add_argument("--to", dest="end", help="projection end week (YYYY-MM-DD)")
    ap.add_argument("--today", help="override today's date (YYYY-MM-DD)")
    args = ap.parse_args(argv)
    with open(args.store) as f:
        store = json.load(f)
    plans = load_plans(args.plan)
    today = s2d(args.today) if args.today else None
    cal = run_calibration(store, plans, today, prev=store.get("race-training-calibration"))
    out = {"calibration": cal}
    if plans:
        out["projection"] = project_plan(plans, cal, athlete_inputs(store, plans), args.start, args.end)
    text = json.dumps(out, indent=2)
    if args.out:
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        with open(args.out, "w") as f:
            f.write(text)
    else:
        sys.stdout.write(text + "\n")
    eb = cal["energyBalance"]
    st = cal["status"]
    print(f"[race-training] {'active' if st['active'] else 'learning'} · NEAT(eff) {eb.get('neat')} ± "
          f"{eb.get('neatSd')}, EPOC {eb.get('epocPct')}% ± {eb.get('epocPctSd')} · "
          f"{st['costCellsReady']}/{st['costCellsTotal']} cost cells ready", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
