#!/usr/bin/env python3
"""
coach.py — the training coach (the Coach tab). Stdlib only, like
the rest of the backend.

    python3 src/python/coach.py --store secrets/app_store.json [--stance balanced]

Two layers, both over the same digest of the athlete's data:

1. Rule-based checks (`rules_review`, always available, free, deterministic):
   load ramp (CTL), form (TSB), acute:chronic load, training monotony, HRV and
   resting HR against the athlete's own baseline, weight trend against the goal,
   fueling (protein, carbs on long days, energy availability), intensity
   distribution, plan compliance and the planned ramp, race specificity and
   taper, and a rough goal-time feasibility for each upcoming race. Thresholds
   depend on the coaching stance (conservative / balanced / aggressive). Also
   suggests changes to the app's own settings (fueling above all) and asks for
   race goal times it doesn't have.

2. The AI coach (`run_agent`, optional, needs a Claude API key — connector
   `anthropic`): a Messages API tool-use loop. Claude gets the digest and the
   rule findings, can drill into the data with read-only tools (weekly
   summaries, activities, daily series, planned sessions) and finishes by
   calling `submit_review`. Raw HTTP (urllib), not the SDK, because the app
   ships with no third-party packages (the Windows build strips pip).

Everything Claude proposes for the app's settings goes through
`validate_suggestion` (whitelisted keys, bounds, steps), the same as the
rule-based suggestions; the browser applies them only when the athlete clicks.

A review is a plain dict (see `_review_shell`) saved by server.py under the
`coach-reviews` store key. Race goals live on the race entries themselves
(`goalTime`, `goalPriority`, `goalNotes`, optional `raceDistanceKm`), answers
to the coach's questions under `coach-answers`.
"""

import argparse
import datetime as dt
import hashlib
import json
import math
import re
import time
import urllib.error
import urllib.request

import race_training as rt

COACH_VERSION = 1
STANCES = ("conservative", "balanced", "aggressive")
DEFAULT_STANCE = "balanced"

# Per stance: how much load, fatigue and weight loss is tolerated before a
# check says "watch" / "warn", and how much specificity is expected.
STANCE_PARAMS = {
    "conservative": {
        "label": "Conservative",
        "block_ramp_pct": 8, "max_build_weeks": 3, "taper_first_pct": 0.8, "race_week_pct": 0.5,
        "recovery_pct": 0.65,
        "blurb": "Protect health and consistency first: back off early, build slowly, fuel generously.",
        "ctl_ramp_watch": 3, "ctl_ramp_warn": 5,
        "tsb_watch": -10, "tsb_warn": -20,
        "acwr_watch": 1.2, "acwr_warn": 1.35,
        "hrv_z_watch": -0.5, "hrv_z_warn": -1.0,
        "rhr_watch": 2, "rhr_warn": 4,
        "loss_watch_pct": 0.4, "loss_warn_pct": 0.7,
        "plan_ramp_watch_pct": 10,
        "compliance_low": 0.8, "compliance_high": 1.1,
        "monotony_watch": 1.8,
        "long_frac": 0.4,
        "protein": 1.8, "protein_lose": 2.0,
        "goal_stretch_pct": 2, "goal_ambitious_pct": 5,
        "gut_step": 5,
    },
    "balanced": {
        "label": "Balanced",
        "block_ramp_pct": 10, "max_build_weeks": 4, "taper_first_pct": 0.85, "race_week_pct": 0.55,
        "recovery_pct": 0.7,
        "blurb": "Steady progression with sensible risk: push when recovered, hold when signals disagree.",
        "ctl_ramp_watch": 5, "ctl_ramp_warn": 7,
        "tsb_watch": -20, "tsb_warn": -30,
        "acwr_watch": 1.3, "acwr_warn": 1.5,
        "hrv_z_watch": -0.75, "hrv_z_warn": -1.25,
        "rhr_watch": 3, "rhr_warn": 5,
        "loss_watch_pct": 0.6, "loss_warn_pct": 1.0,
        "plan_ramp_watch_pct": 15,
        "compliance_low": 0.75, "compliance_high": 1.2,
        "monotony_watch": 2.0,
        "long_frac": 0.5,
        "protein": 1.6, "protein_lose": 1.8,
        "goal_stretch_pct": 3, "goal_ambitious_pct": 8,
        "gut_step": 10,
    },
    "aggressive": {
        "label": "Aggressive",
        "block_ramp_pct": 13, "max_build_weeks": 5, "taper_first_pct": 0.9, "race_week_pct": 0.6,
        "recovery_pct": 0.75,
        "blurb": "Chase fitness: tolerate deeper fatigue and faster ramps, flag only clear red lines.",
        "ctl_ramp_watch": 7, "ctl_ramp_warn": 10,
        "tsb_watch": -25, "tsb_warn": -40,
        "acwr_watch": 1.4, "acwr_warn": 1.6,
        "hrv_z_watch": -1.0, "hrv_z_warn": -1.5,
        "rhr_watch": 4, "rhr_warn": 7,
        "loss_watch_pct": 0.8, "loss_warn_pct": 1.25,
        "plan_ramp_watch_pct": 20,
        "compliance_low": 0.7, "compliance_high": 1.3,
        "monotony_watch": 2.3,
        "long_frac": 0.6,
        "protein": 1.6, "protein_lose": 2.0,
        "goal_stretch_pct": 5, "goal_ambitious_pct": 12,
        "gut_step": 15,
    },
}

SPORTS = rt.ACTIVITY_TYPES
ZONE_WEIGHT = {1: 1, 2: 2, 3: 3, 4: 4, 5: 5}   # Edwards TRIMP: minutes × zone
NO_HR_WEIGHT = 2                             # a session without HR counts as Zone 2
FFM_FRACTION = {"male": 0.85, "female": 0.76}  # assumed lean fraction (no body-fat data)
EA_LOW = 30.0                                # kcal/kg FFM/day: low energy availability
EA_REDUCED = 40.0
LONG_DAY_MIN = 120
RECENT_DAYS = 14
HISTORY_WEEKS = 12
GOAL_EVIDENCE_DAYS = 120
RIEGEL = 1.06
MAX_REVIEWS = 20
MAX_ANSWERS = 50

FINDING_AREAS = ("load", "intensity", "recovery", "fueling", "weight", "specificity", "consistency",
                 "plan", "goal")
SEVERITIES = ("good", "info", "watch", "warn")
VERDICTS = ("push", "on_track", "hold", "back_off")
ASSESSMENTS = ("on_track", "at_risk", "off_track", "too_early", "unknown")
FEASIBILITY = ("realistic", "stretch", "ambitious", "unlikely", "insufficient_data", "no_goal")
HORIZONS = ("today", "this_week", "this_block")


# ----------------------------------------------------------- tunable settings
# The app settings the coach may suggest changing: profile keys (bounds and
# steps mirror the Setup sliders) and per-race fields. Anything else Claude
# proposes is dropped.
SETTINGS = {
    "proteinGPerKg": {"type": "number", "min": 0.6, "max": 2.5, "step": 0.05, "default": 1.0,
                      "label": "Protein target", "unit": "g/kg/day", "group": "fueling"},
    "carbProfile": {"type": "enum", "values": ["athlete", "recreational"], "default": "athlete",
                    "label": "Carb targets", "group": "fueling"},
    "rtGutCarbGPerH": {"type": "number", "min": 40, "max": 120, "step": 5, "default": 90,
                       "label": "Long-session gut ceiling", "unit": "g carb/h", "group": "fueling",
                       "requires": "raceTrainingMode"},
    "maxPreloadCarbGPerKg": {"type": "number", "min": 6, "max": 14, "step": 0.5, "default": 12,
                             "label": "Max carb pre-load", "unit": "g/kg/day", "group": "fueling"},
    "preloadBorrowRatio": {"type": "number", "min": 0, "max": 1, "step": 0.05, "default": 1.0,
                           "label": "Pre-load funding (share borrowed)", "unit": "", "group": "fueling"},
    "minFatG": {"type": "number", "min": 40, "max": 150, "step": 5, "default": 100,
                "label": "Minimum fat target", "unit": "g/day", "group": "fueling"},
    "carbLoadFatFloorPct": {"type": "number", "min": 0, "max": 20, "step": 1, "default": 10,
                            "label": "Carb-loading fat floor", "unit": "% of Target", "group": "fueling"},
    "neatFactor": {"type": "number", "min": 1.0, "max": 1.8, "step": 0.01, "default": 1.15,
                   "label": "NEAT multiplier", "unit": "× BMR", "group": "energy"},
    "epocSensitivity": {"type": "number", "min": 0.5, "max": 1.5, "step": 0.05, "default": 1.0,
                        "label": "EPOC / recovery sensitivity", "unit": "×", "group": "energy"},
    "fatigueBuffer": {"type": "bool", "default": True, "label": "Fatigue buffer (+5% BMR when TSB < −10)",
                      "group": "energy"},
    "buildRatePct": {"type": "number", "min": 0.1, "max": 0.75, "step": 0.05, "default": 0.25,
                     "label": "Weight gain rate", "unit": "%/week", "group": "goal", "goalHistory": True},
    "loseRatePct": {"type": "number", "min": 0.25, "max": 1.5, "step": 0.05, "default": 0.5,
                    "label": "Weight loss rate", "unit": "%/week", "group": "goal", "goalHistory": True},
    "trendMaxDeficitKcal": {"type": "number", "min": 0, "max": 400, "step": 25, "default": 100,
                            "label": "Max trend pull-down", "unit": "kcal/day", "group": "goal"},
    "rtLightDayMaxKcal": {"type": "number", "min": 100, "max": 2000, "step": 50, "default": 500,
                          "label": "Light training day threshold", "unit": "kcal", "group": "energy",
                          "requires": "raceTrainingMode"},
    "raceTrainingMode": {"type": "bool", "default": False, "label": "Race Training Mode", "group": "energy"},
}
RACE_SETTINGS = {
    "carbLoadDays": {"type": "int", "min": 0, "max": 4, "step": 1, "default": 3,
                     "label": "Carb-loading days", "unit": "days", "group": "fueling"},
}


def settings_spec():
    """What the browser needs to label and apply suggestions."""
    return {"profile": SETTINGS, "race": RACE_SETTINGS}


# ---------------------------------------------------------------- small utils

fnum = rt.fnum
d2s, s2d = rt.d2s, rt.s2d


def _round(v, nd=1):
    return None if v is None else round(v, nd)


def _mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def _sd(xs):
    xs = [x for x in xs if x is not None]
    if len(xs) < 2:
        return None
    m = sum(xs) / len(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1))


def normalize_stance(s):
    s = (s or "").strip().lower()
    return s if s in STANCES else DEFAULT_STANCE


def fmt_duration(sec):
    if sec is None:
        return None
    sec = int(round(sec))
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    return f"{h}:{m:02d}:{s:02d}"


def parse_goal_time(text):
    """'11:30' / '11:30:00' / '3:05:30' → seconds. Two parts are H:MM (a race
    goal is hours long far more often than minutes), three are H:MM:SS. Also
    accepts '45m', '1h05', '1h 5m 30s'. None if unreadable."""
    if text is None:
        return None
    if isinstance(text, (int, float)) and not isinstance(text, bool):
        return int(text) if text > 0 else None
    t = str(text).strip().lower()
    if not t:
        return None
    m = re.fullmatch(r"(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?", t)
    if m:
        h, mi, s = int(m.group(1)), int(m.group(2)), int(m.group(3) or 0)
        if mi >= 60 or s >= 60:
            return None
        total = h * 3600 + mi * 60 + s
        return total or None
    m = re.fullmatch(r"(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?\s*(?:(\d+)\s*s)?", t)
    if m and any(m.groups()):
        total = int(m.group(1) or 0) * 3600 + int(m.group(2) or 0) * 60 + int(m.group(3) or 0)
        return total or None
    m = re.fullmatch(r"(\d+)h(\d{1,2})", t)
    if m:
        return int(m.group(1)) * 3600 + int(m.group(2)) * 60
    return None


# --------------------------------------------------------------- race profile

# (pattern, kind, legs in km). Order matters: the more specific names first.
RACE_PATTERNS = [
    (r"70\.3|half[\s-]*iron|middle distance", "triathlon", {"Swim": 1.9, "Ride": 90.0, "Run": 21.1}),
    (r"ironman|140\.6|full[\s-]*iron|long[\s-]*course tri", "triathlon", {"Swim": 3.8, "Ride": 180.2, "Run": 42.2}),
    (r"olympic|standard[\s-]*distance", "triathlon", {"Swim": 1.5, "Ride": 40.0, "Run": 10.0}),
    (r"sprint", "triathlon", {"Swim": 0.75, "Ride": 20.0, "Run": 5.0}),
    (r"half[\s-]*marathon|\b21\.1\s*k", "run", {"Run": 21.0975}),
    (r"marathon|\b42\.2\s*k", "run", {"Run": 42.195}),
    (r"\b10\s*mile", "run", {"Run": 16.09}),
    (r"\b10\s*k\b", "run", {"Run": 10.0}),
    (r"\b5\s*k\b|parkrun", "run", {"Run": 5.0}),
    (r"century", "ride", {"Ride": 160.9}),
    (r"\btri(athlon)?\b", "triathlon", None),
    (r"fondo|sportive|crit|road race|tt\b|time trial", "ride", None),
]
TRANSITION_SEC = {3.8: 600, 1.9: 420, 1.5: 240, 0.75: 180}   # by swim distance
RUN_FADE = {42.2: 1.08, 21.1: 1.04, 10.0: 1.02, 5.0: 1.0}     # tri run vs a fresh run


def race_profile(race):
    """{kind: triathlon|run|ride|swim|other, legs: {sport: km} | None,
    sports: [..]} from the race's name (notes), activity type and an
    optional raceDistanceKm the athlete entered."""
    name = (race.get("notes") or race.get("name") or "").lower()
    kind, legs = None, None
    for pat, k, lg in RACE_PATTERNS:
        if re.search(pat, name):
            kind, legs = k, (dict(lg) if lg else None)
            break
    atype = race.get("activityType")
    if kind is None:
        kind = {"Run": "run", "Ride": "ride", "Swim": "swim"}.get(atype, "other")
    dist = fnum(race.get("raceDistanceKm"))
    if dist and dist > 0 and kind in ("run", "ride", "swim"):
        legs = {{"run": "Run", "ride": "Ride", "swim": "Swim"}[kind]: dist}
    sports = ["Swim", "Ride", "Run"] if kind == "triathlon" else \
        ([{"run": "Run", "ride": "Ride", "swim": "Swim"}[kind]] if kind in ("run", "ride", "swim")
         else ([atype] if atype in SPORTS else []))
    return {"kind": kind, "legs": legs, "sports": sports}


def race_phase(days_out, duration_min):
    """base / build / peak / taper / race week, from days to the race and
    its length (long races get a longer taper)."""
    taper = 21 if (duration_min or 0) >= 240 else (14 if (duration_min or 0) >= 120 else 10)
    if days_out <= 7:
        return "race_week"
    if days_out <= taper:
        return "taper"
    if days_out <= taper + 28:
        return "peak"
    if days_out <= 16 * 7:
        return "build"
    return "base"


# ------------------------------------------------------------------- sessions

def _zone_minutes_from_icu(raw):
    """intervals.icu's icu_hr_zone_times (seconds per zone, 5–7 zones) as
    minutes in the app's 5 zones (extra top zones fold into Z5)."""
    zt = raw.get("icu_hr_zone_times") if isinstance(raw, dict) else None
    if not isinstance(zt, list) or not zt:
        return None
    secs = [fnum(x, 0) or 0 for x in zt]
    if sum(secs) <= 0:
        return None
    five = secs[:4] + [sum(secs[4:])] if len(secs) > 4 else secs + [0] * (5 - len(secs))
    return [s / 60.0 for s in five[:5]]


def build_sessions(store, today):
    """Every synced session as a flat record with what the coach needs:
    sport, minutes, kcal, HR zone and minutes per zone, a TRIMP-style load,
    and distance/speed/power when the source has them. Same activity
    selection as the energy model (Strava first, intervals.icu on dates
    Strava has nothing for, rt.extract_activities)."""
    recs = rt.extract_activities(store)
    rt.sanitize_ride_kcal(recs)
    athlete = rt.athlete_inputs(store)
    max_hr = rt.estimate_max_hr(recs, athlete, today)
    raw_by_key = {}
    for a in ((store.get("strava-cache") or {}).get("activities")) or []:
        raw_by_key[f"strava-{a.get('id')}"] = a
    icu = ((store.get("intervals-cache") or {}).get("activities")) or []
    icu_by_date = {}
    for a in icu:
        raw_by_key[f"intervals-{a.get('id')}"] = a
        d = (a.get("start_date_local") or a.get("start_date") or "")[:10]
        if d:
            icu_by_date.setdefault(d, []).append(a)
    out = []
    for r in recs:
        if not r["disc"] or r["hours"] <= 0:
            continue
        raw = raw_by_key.get(r["id"]) or {}
        twin = raw if r["provider"] == "intervals" else (rt._same_session(r, icu_by_date.get(r["date"], [])) or {})
        minutes = r["hours"] * 60
        frac = (r["avgHr"] / max_hr[r["disc"]]["bpm"]) if r["avgHr"] else None
        zone = rt.zone_for_hr_frac(frac) if frac else None
        zmin = _zone_minutes_from_icu(twin)
        if zmin:
            scale = minutes / sum(zmin) if sum(zmin) else 1.0
            zmin = [m * scale for m in zmin]
        elif zone:
            zmin = [minutes if z == zone else 0.0 for z in range(1, 6)]
        load = sum(m * ZONE_WEIGHT[i + 1] for i, m in enumerate(zmin)) if zmin else minutes * NO_HR_WEIGHT
        dist_m = fnum(raw.get("distance")) or fnum(twin.get("distance"))
        km = dist_m / 1000.0 if dist_m and dist_m > 0 else None
        watts = fnum(raw.get("average_watts")) or fnum(twin.get("icu_average_watts"))
        np_w = fnum(raw.get("weighted_average_watts")) or fnum(twin.get("icu_weighted_avg_watts"))
        out.append({
            "id": r["id"], "date": r["date"], "sport": r["disc"], "name": r.get("name"),
            "minutes": round(minutes, 1), "kcal": _round(r["kcal"], 0),
            "avgHr": _round(r["avgHr"], 0), "zone": zone, "zoneMinutes": [round(m, 1) for m in zmin] if zmin else None,
            "load": round(load, 1), "icuLoad": fnum(twin.get("icu_training_load")),
            "distanceKm": _round(km, 2),
            "speedKmh": _round(km / (minutes / 60.0), 2) if km and minutes else None,
            "avgWatts": _round(watts, 0), "normWatts": _round(np_w, 0),
            "elevationM": _round(fnum(raw.get("total_elevation_gain")) or fnum(twin.get("total_elevation_gain")), 0),
        })
    out.sort(key=lambda s: (s["date"], s["id"]))
    return out, max_hr, athlete


def _week_start(d, week_start=1):
    """The first day of d's week; week_start is the app's profile.weekStart
    (0 = Sunday, 1 = Monday)."""
    js_day = (d.weekday() + 1) % 7          # 0 = Sunday, like JS getDay()
    return d - dt.timedelta(days=(js_day - week_start) % 7)


def profile_week_start(profile):
    return 1 if (profile or {}).get("weekStart") == 1 else 0


def weekly_summary(sessions, today, weeks=HISTORY_WEEKS, week_start=1):
    """Weeks (starting on the athlete's week-start day), oldest first,
    ending with the current (partial) week."""
    cur = _week_start(today, week_start)
    starts = [cur - dt.timedelta(weeks=i) for i in range(weeks - 1, -1, -1)]
    by_week = {d2s(w): [] for w in starts}
    for s in sessions:
        k = d2s(_week_start(s2d(s["date"]), week_start))
        if k in by_week:
            by_week[k].append(s)
    out = []
    for w in starts:
        k = d2s(w)
        ss = by_week[k]
        zone_min = [0.0] * 5
        known = 0.0
        for s in ss:
            if s["zoneMinutes"]:
                for i, m in enumerate(s["zoneMinutes"]):
                    zone_min[i] += m
                known += s["minutes"]
        per_day = {}
        for s in ss:
            per_day[s["date"]] = per_day.get(s["date"], 0) + s["minutes"]
        hours = {sp: round(sum(s["minutes"] for s in ss if s["sport"] == sp) / 60.0, 2) for sp in SPORTS}
        out.append({
            "weekStart": k, "partial": w == cur,
            "sessions": len(ss), "hours": round(sum(s["minutes"] for s in ss) / 60.0, 2),
            "hoursBySport": {sp: h for sp, h in hours.items() if h},
            "load": round(sum(s["load"] for s in ss)),
            "kcal": round(sum(s["kcal"] or 0 for s in ss)),
            "zonePct": [round(100 * m / known) for m in zone_min] if known else None,
            "longestBySportMin": {sp: round(max(s["minutes"] for s in ss if s["sport"] == sp))
                                  for sp in SPORTS if any(s["sport"] == sp for s in ss)},
            "longestDayMin": round(max(per_day.values())) if per_day else 0,
            "distanceKmBySport": {sp: round(sum(s["distanceKm"] or 0 for s in ss if s["sport"] == sp), 1)
                                  for sp in SPORTS if any(s["sport"] == sp and s["distanceKm"] for s in ss)},
        })
    return out


# --------------------------------------------------------------- daily series

def fitness_series(store, fitness_by_date):
    """{date: {ctl, atl, rampRate, hrv, restingHR}} from the server's
    intervals.icu fitness cache, topped up with the store's wellness copy."""
    out = {}
    for w in ((store.get("intervals-cache") or {}).get("wellness")) or []:
        d = ((w or {}).get("id") or "")[:10]
        if d:
            out[d] = {k: fnum(w.get(k)) for k in ("ctl", "atl", "rampRate", "hrv", "restingHR") if fnum(w.get(k)) is not None}
    for d, p in (fitness_by_date or {}).items():
        if isinstance(p, dict):
            out.setdefault(d, {}).update({k: v for k, v in p.items() if v is not None})
    return out


def recovery_series(store, fit):
    """{date: {hrv, rhr}}: the manual recovery log wins per field, else
    intervals.icu's wellness numbers (same rule as the dashboard card)."""
    out = {}
    for d, p in fit.items():
        e = {}
        if p.get("hrv"):
            e["hrv"] = p["hrv"]
        if p.get("restingHR"):
            e["rhr"] = p["restingHR"]
        if e:
            out[d] = e
    for d, p in (store.get("recovery-log") or {}).items():
        if not isinstance(p, dict):
            continue
        e = out.setdefault(d, {})
        if fnum(p.get("hrv")):
            e["hrv"] = fnum(p["hrv"])
        if fnum(p.get("restingHr")):
            e["rhr"] = fnum(p["restingHr"])
    return out


def daily_rows(store, sessions, fit, rec, today, days, targets=None):
    """One row per date (oldest first) ending yesterday: training minutes,
    load, kcal, intake and macros, weight, CTL/ATL/TSB, HRV, RHR and — when
    the browser sent them — the app's own targets for that day."""
    nut = store.get("nutrition-log") or {}
    weights = {k: fnum(v) for k, v in (store.get("weight-log") or {}).items() if fnum(v)}
    by_date = {}
    for s in sessions:
        by_date.setdefault(s["date"], []).append(s)
    tmap = {t.get("date"): t for t in (targets or []) if isinstance(t, dict) and t.get("date")}
    rows = []
    for i in range(days, 0, -1):
        d = d2s(today - dt.timedelta(days=i))
        ss = by_date.get(d, [])
        e = rt.effective_nutrition_entry(nut.get(d)) or {}
        kcal_in = fnum(e.get("calories"))
        f = fit.get(d, {})
        ctl, atl = f.get("ctl"), f.get("atl")
        t = tmap.get(d) or {}
        rows.append({
            "date": d,
            "trainingMin": round(sum(s["minutes"] for s in ss)), "load": round(sum(s["load"] for s in ss)),
            "exerciseKcal": round(sum(s["kcal"] or 0 for s in ss)),
            "sports": sorted({s["sport"] for s in ss}),
            "intake": kcal_in if kcal_in and kcal_in > 0 else None,
            "protein": fnum(e.get("protein")), "carbs": fnum(e.get("carbs")), "fat": fnum(e.get("fat")),
            "weight": weights.get(d),
            "ctl": _round(ctl), "atl": _round(atl), "tsb": _round(ctl - atl) if ctl is not None and atl is not None else None,
            "hrv": (rec.get(d) or {}).get("hrv"), "rhr": (rec.get(d) or {}).get("rhr"),
            "target": fnum(t.get("target")), "carbTarget": fnum(t.get("carbTargetG")),
            "proteinTarget": fnum(t.get("proteinTargetG")), "demand": fnum(t.get("demand")),
        })
    return rows


# ------------------------------------------------------------------- the digest

def _last(rows, n):
    return rows[-n:] if n else []


def _fitness_now(fit, today):
    dates = sorted(d for d in fit if d <= d2s(today) and fit[d].get("ctl") is not None)
    if not dates:
        return None
    last = dates[-1]
    p = fit[last]

    def ctl_on_or_before(day):
        cand = [d for d in dates if d <= day]
        return fit[cand[-1]].get("ctl") if cand else None
    ctl7 = ctl_on_or_before(d2s(s2d(last) - dt.timedelta(days=7)))
    ctl28 = ctl_on_or_before(d2s(s2d(last) - dt.timedelta(days=28)))
    tsbs = [fit[d]["ctl"] - fit[d]["atl"] for d in dates[-28:] if fit[d].get("atl") is not None]
    return {
        "date": last, "ctl": _round(p.get("ctl")), "atl": _round(p.get("atl")),
        "tsb": _round(p["ctl"] - p["atl"]) if p.get("atl") is not None else None,
        "ctlRampPerWeek": _round(p["ctl"] - ctl7) if ctl7 is not None else None,
        "ctlChange28d": _round(p["ctl"] - ctl28) if ctl28 is not None else None,
        "minTsb28d": _round(min(tsbs)) if tsbs else None,
        "daysTsbBelowMinus20Last14": sum(1 for d in dates[-14:] if fit[d].get("atl") is not None
                                         and fit[d]["ctl"] - fit[d]["atl"] < -20),
    }


def _recovery_stats(rec, today, key):
    def vals(lo, hi):
        return [(rec.get(d2s(today - dt.timedelta(days=i))) or {}).get(key) for i in range(lo, hi + 1)]
    recent = [v for v in vals(0, 6) if v is not None]
    base = [v for v in vals(8, 60) if v is not None]
    if len(recent) < 3 or len(base) < 10:
        return {"recent7": _round(_mean(recent)), "baseline": _round(_mean(base)), "readings": len(recent) + len(base),
                "enough": False}
    m, sd = _mean(base), _sd(base) or 0.0
    r = _mean(recent)
    return {"recent7": _round(r), "baseline": _round(m), "baselineSd": _round(sd),
            "z": _round((r - m) / sd, 2) if sd else None, "delta": _round(r - m), "enough": True,
            "readings": len(recent) + len(base)}


def _weight_stats(store, profile, today):
    wl = store.get("weight-log") or {}
    trend = rt.weight_trend(wl)
    if len(trend) < 2:
        return None
    last = trend[-1]
    level = last["levelKg"]
    by_date = {t["date"]: t for t in trend}

    def level_at(days_back):
        d = d2s(s2d(last["date"]) - dt.timedelta(days=days_back))
        return (by_date.get(d) or {}).get("levelKg")
    l14, l28 = level_at(14), level_at(28)
    rate14 = (level - l14) / 2.0 if l14 is not None else None
    rate28 = (level - l28) / 4.0 if l28 is not None else None
    goal = profile.get("goal") or "maintain"
    goal_pct = (-(fnum(profile.get("loseRatePct"), 0.5)) if goal == "lose"
                else fnum(profile.get("buildRatePct"), 0.25) if goal == "build" else 0.0)
    rate = rate14 if rate14 is not None else rate28
    return {
        "latestKg": _round(fnum(wl[max(wl)]) if wl else None, 1), "trendKg": _round(level, 2),
        "lastWeighIn": last["date"], "weighInsLast28d": sum(1 for k in wl if k >= d2s(today - dt.timedelta(days=28))),
        "rateKgPerWeek14d": _round(rate14, 2), "rateKgPerWeek28d": _round(rate28, 2),
        "ratePctPerWeek": _round(100 * rate / level, 2) if rate is not None and level else None,
        "goal": goal, "goalRatePctPerWeek": goal_pct,
        "targetWeightKg": fnum(profile.get("targetWeightKg")),
    }


def _nutrition_stats(rows, sessions, weight_kg, sex, days=RECENT_DAYS):
    recent = _last(rows, days)
    logged = [r for r in recent if r["intake"]]
    if not logged:
        return {"loggedDays": 0, "days": days}
    wkg = weight_kg or 75.0
    ffm = wkg * FFM_FRACTION.get(sex, 0.85)
    ea = [(r["intake"] - r["exerciseKcal"]) / ffm for r in logged]
    long_days = [r for r in logged if r["trainingMin"] >= LONG_DAY_MIN and r["carbs"] is not None]
    hard = [r for r in logged if r["trainingMin"] >= 60]
    easy = [r for r in logged if r["trainingMin"] < 30]
    with_t = [r for r in logged if r["target"]]
    out = {
        "days": days, "loggedDays": len(logged),
        "avgIntakeKcal": round(_mean([r["intake"] for r in logged])),
        "avgExerciseKcal": round(_mean([r["exerciseKcal"] for r in recent]) or 0),
        "proteinGPerKg": _round(_mean([r["protein"] / wkg for r in logged if r["protein"] is not None]), 2),
        "carbsGPerKg": _round(_mean([r["carbs"] / wkg for r in logged if r["carbs"] is not None]), 2),
        "fatGPerKg": _round(_mean([r["fat"] / wkg for r in logged if r["fat"] is not None]), 2),
        "longDays": len(long_days),
        "longDayCarbsGPerKg": _round(_mean([r["carbs"] / wkg for r in long_days]), 2),
        "hardDayIntakeKcal": round(_mean([r["intake"] for r in hard])) if hard else None,
        "easyDayIntakeKcal": round(_mean([r["intake"] for r in easy])) if easy else None,
        "energyAvailability": {
            "avgKcalPerKgFfm": _round(_mean(ea), 1),
            "daysBelow30": sum(1 for x in ea if x < EA_LOW),
            "ffmKgAssumed": round(ffm, 1),
            "note": "estimated: lean mass assumed from sex (no body-fat data); device exercise kcal",
        },
    }
    if with_t:
        out["vsAppTargets"] = {
            "days": len(with_t),
            "avgTargetKcal": round(_mean([r["target"] for r in with_t])),
            "avgGapKcal": round(_mean([r["intake"] - r["target"] for r in with_t])),
            "avgCarbGapG": _round(_mean([r["carbs"] - r["carbTarget"] for r in with_t
                                         if r["carbs"] is not None and r["carbTarget"]]), 0),
            "avgProteinGapG": _round(_mean([r["protein"] - r["proteinTarget"] for r in with_t
                                            if r["protein"] is not None and r["proteinTarget"]]), 0),
        }
    return out


def _acwr_and_monotony(rows):
    last7 = [r["load"] for r in _last(rows, 7)]
    last28 = [r["load"] for r in _last(rows, 28)]
    acute = sum(last7) / 7.0 if last7 else 0
    chronic = sum(last28) / 28.0 if last28 else 0
    sd7 = _sd(last7) if len(last7) >= 2 else None
    return {
        "acuteLoadPerDay": round(acute, 1), "chronicLoadPerDay": round(chronic, 1),
        "acwr": _round(acute / chronic, 2) if chronic > 0 else None,
        "monotony": _round(acute / sd7, 2) if sd7 else None,
        "strain": round(sum(last7) * (acute / sd7)) if sd7 else None,
    }


def _intensity(sessions, today, days=28):
    since = d2s(today - dt.timedelta(days=days))
    zm = [0.0] * 5
    known = unknown = 0.0
    for s in sessions:
        if s["date"] < since:
            continue
        if s["zoneMinutes"]:
            for i, m in enumerate(s["zoneMinutes"]):
                zm[i] += m
            known += s["minutes"]
        else:
            unknown += s["minutes"]
    if known <= 0:
        return {"days": days, "known": False, "minutesWithoutHr": round(unknown)}
    pct = [100 * m / known for m in zm]
    return {"days": days, "known": True, "zonePct": [round(p) for p in pct],
            "lowPct": round(pct[0] + pct[1]), "midPct": round(pct[2]), "highPct": round(pct[3] + pct[4]),
            "minutesWithoutHr": round(unknown)}


def _zone(z, default=2):
    try:
        return min(5, max(1, int(z)))
    except (TypeError, ValueError):
        return default


def _planned(schedule, day_s):
    """The planned (non-race) sessions on one date. `ref` is
    "<entry id>@<date>", the same key the browser's plannedOccurrence uses,
    so a schedule change can name one occurrence of a recurring series."""
    out = []
    for e in rt.scheduled_sessions_for_date(schedule, day_s):
        mins = fnum(e.get("durationMin"), 0) or 0
        if mins > 0:
            out.append({"ref": f"{e.get('id')}@{day_s}", "date": day_s,
                        "sport": rt.map_activity_type(e.get("activityType")) or "Other",
                        "zone": _zone(e.get("zone")), "minutes": round(mins), "notes": e.get("notes") or "",
                        "key": bool(e.get("key")), "recurring": e.get("kind") != "single"})
    return out


def _plan_stats(schedule, sessions, today):
    past = [p for i in range(1, 22) for p in _planned(schedule, d2s(today - dt.timedelta(days=i)))]
    since = d2s(today - dt.timedelta(days=21))
    actual_min = sum(s["minutes"] for s in sessions if since <= s["date"] < d2s(today))
    planned_min = sum(p["minutes"] for p in past)
    nxt = [p for i in range(0, 14) for p in _planned(schedule, d2s(today + dt.timedelta(days=i)))]
    since28 = d2s(today - dt.timedelta(days=28))
    recent_week_min = sum(s["minutes"] for s in sessions if since28 <= s["date"] < d2s(today)) / 4.0
    next_week_min = sum(p["minutes"] for p in nxt if p["date"] < d2s(today + dt.timedelta(days=7)))
    return {
        "last21d": {"plannedMin": round(planned_min), "actualMin": round(actual_min),
                    "ratio": _round(actual_min / planned_min, 2) if planned_min else None},
        "recentWeeklyMin": round(recent_week_min),
        "next7dPlannedMin": round(next_week_min),
        "plannedRampPct": _round(100 * (next_week_min - recent_week_min) / recent_week_min, 0)
        if recent_week_min > 60 and next_week_min else None,
        "next14d": nxt[:40],
    }


def _races(schedule, today):
    out = []
    for e in schedule:
        if not isinstance(e, dict) or e.get("kind") != "race" or not e.get("raceDate"):
            continue
        if e["raceDate"] < d2s(today):
            continue
        days_out = (s2d(e["raceDate"]) - today).days
        dur = fnum(e.get("durationMin"), 0) or 0
        prof = race_profile(e)
        goal_sec = parse_goal_time(e.get("goalTime"))
        out.append({
            "id": e.get("id"), "name": e.get("notes") or "Race", "date": e["raceDate"], "daysOut": days_out,
            "weeksOut": round(days_out / 7.0, 1), "durationMin": round(dur), "activityType": e.get("activityType"),
            "kind": prof["kind"], "legsKm": prof["legs"], "sports": prof["sports"],
            "phase": race_phase(days_out, dur),
            "carbLoadDays": e.get("carbLoadDays") if e.get("carbLoadDays") is not None else 3,
            "goalTime": fmt_duration(goal_sec) if goal_sec else None, "goalSec": goal_sec,
            "goalPriority": e.get("goalPriority") or None, "goalNotes": e.get("goalNotes") or None,
        })
    out.sort(key=lambda r: r["date"])
    return out


def _target_race(races):
    """The race the block is aimed at: the nearest A-priority race, else the
    nearest race of 90+ min, else the nearest race."""
    if not races:
        return None
    a = [r for r in races if (r.get("goalPriority") or "").upper() == "A"]
    if a:
        return a[0]
    long_ = [r for r in races if r["durationMin"] >= 90]
    return (long_ or races)[0]


def performance_evidence(sessions, today, days=GOAL_EVIDENCE_DAYS):
    """Per sport over the last `days`: longest session and distance, and the
    best sustained paces/speeds (from sessions long enough to mean something),
    plus ride power. Training sessions, not races: an upper bound on what's
    been shown, not a test result."""
    since = d2s(today - dt.timedelta(days=days))
    out = {}
    for sp in ("Run", "Ride", "Swim"):
        ss = [s for s in sessions if s["sport"] == sp and s["date"] >= since]
        if not ss:
            continue
        withd = [s for s in ss if s["distanceKm"] and s["minutes"] >= 10]
        e = {"sessions": len(ss), "longestMin": round(max(s["minutes"] for s in ss)),
             "longestKm": _round(max((s["distanceKm"] or 0) for s in ss), 1) or None,
             "sessionsWithDistance": len(withd)}
        if sp == "Run" and withd:
            q = [s for s in withd if s["distanceKm"] >= 3 and s["minutes"] >= 15]
            if q:
                best = min(q, key=lambda s: s["minutes"] / s["distanceKm"])
                e["bestPaceMinPerKm"] = round(best["minutes"] / best["distanceKm"], 2)
                e["bestPaceRun"] = {"date": best["date"], "km": best["distanceKm"], "min": best["minutes"]}
            longr = [s for s in withd if s["minutes"] >= 75]
            if longr:
                e["longRunAvgPaceMinPerKm"] = round(sum(s["minutes"] for s in longr) / sum(s["distanceKm"] for s in longr), 2)
        if sp == "Ride" and withd:
            longr = [s for s in withd if s["minutes"] >= 120]
            if longr:
                e["bestLongRideKmh"] = round(max(s["speedKmh"] for s in longr), 1)
                e["longRideAvgKmh"] = round(sum(s["distanceKm"] for s in longr) / (sum(s["minutes"] for s in longr) / 60), 1)
            pw = [s for s in ss if s["normWatts"] or s["avgWatts"]]
            if pw:
                e["recentAvgWatts"] = round(_mean([s["avgWatts"] for s in pw if s["avgWatts"]]) or 0) or None
                hour_np = [s["normWatts"] for s in pw if s["minutes"] >= 60 and s["normWatts"]]
                e["bestNormWatts60m"] = max(hour_np) if hour_np else None
        if sp == "Swim" and withd:
            q = [s for s in withd if s["distanceKm"] >= 0.75]
            if q:
                best = min(q, key=lambda s: s["minutes"] / s["distanceKm"])
                e["bestPaceSecPer100m"] = round(best["minutes"] * 60 / (best["distanceKm"] * 10))
                e["avgPaceSecPer100m"] = round(sum(s["minutes"] for s in q) * 60 / (sum(s["distanceKm"] for s in q) * 10))
        out[sp] = e
    return out


def _riegel_best(sessions, today, target_km):
    since = d2s(today - dt.timedelta(days=GOAL_EVIDENCE_DAYS))
    best = None
    for s in sessions:
        if s["sport"] != "Run" or s["date"] < since or not s["distanceKm"] or s["distanceKm"] < 3 or s["minutes"] < 15:
            continue
        pred = s["minutes"] * 60 * (target_km / s["distanceKm"]) ** RIEGEL
        if best is None or pred < best[0]:
            best = (pred, s)
    return best


def predict_race_time(race, sessions, evidence, today):
    """A rough finish-time estimate from training data, or None:
    - run: Riegel (T2 = T1 × (D2/D1)^1.06) from the best qualifying run;
    - ride: the best average speed of rides of 2 h+;
    - triathlon: best swim pace + long-ride speed + a faded Riegel run +
      transitions.
    Training runs are rarely all-out, so this leans slow."""
    legs = race.get("legsKm")
    if not legs:
        return None
    kind = race.get("kind")
    if kind == "run":
        b = _riegel_best(sessions, today, legs["Run"])
        return {"sec": b[0], "basis": f"Riegel from a {b[1]['distanceKm']} km run on {b[1]['date']}"} if b else None
    if kind == "ride":
        kmh = (evidence.get("Ride") or {}).get("bestLongRideKmh")
        return {"sec": legs["Ride"] / kmh * 3600, "basis": f"best 2 h+ ride average {kmh} km/h"} if kmh else None
    if kind == "triathlon" and all(k in legs for k in ("Swim", "Ride", "Run")):
        sw = (evidence.get("Swim") or {}).get("avgPaceSecPer100m") or (evidence.get("Swim") or {}).get("bestPaceSecPer100m")
        kmh = (evidence.get("Ride") or {}).get("longRideAvgKmh") or (evidence.get("Ride") or {}).get("bestLongRideKmh")
        b = _riegel_best(sessions, today, legs["Run"])
        if not (sw and kmh and b):
            return None
        fade = RUN_FADE.get(legs["Run"], 1.05)
        t2 = TRANSITION_SEC.get(legs["Swim"], 300)
        swim_s = sw * legs["Swim"] * 10
        bike_s = legs["Ride"] / kmh * 3600
        run_s = b[0] * fade
        return {"sec": swim_s + bike_s + run_s + t2,
                "splits": {"swim": fmt_duration(swim_s), "bike": fmt_duration(bike_s), "run": fmt_duration(run_s),
                           "transitions": fmt_duration(t2)},
                "basis": f"swim {sw}s/100m, long-ride {kmh} km/h, run from a {b[1]['distanceKm']} km run ×{fade} fade"}
    return None


def build_digest(store, today=None, fitness_by_date=None, targets=None, answers=None, plans=None):
    # The athlete's instructions and keep-as-planned rules come from the store.
    """Everything the coach looks at, summarized. Pure: the server passes
    the store (with Strava's cached HR/distance/power merged in), the
    intervals.icu fitness cache, the plan files ([(tag, plan)], oldest
    first) and, optionally, the browser's daily targets."""
    today = today or dt.date.today()
    profile = store.get("profile") or {}
    ws = profile_week_start(profile)
    sessions, max_hr, athlete = build_sessions(store, today)
    fit = fitness_series(store, fitness_by_date)
    rec = recovery_series(store, fit)
    rows = daily_rows(store, sessions, fit, rec, today, 90, targets)
    schedule = [e for e in (store.get("training-schedule") or []) if isinstance(e, dict)]
    races = _races(schedule, today)
    evidence = performance_evidence(sessions, today)
    for r in races:
        pred = predict_race_time(r, sessions, evidence, today)
        if pred:
            r["predicted"] = {"time": fmt_duration(pred["sec"]), "sec": round(pred["sec"]), "basis": pred["basis"],
                              **({"splits": pred["splits"]} if pred.get("splits") else {})}
    weight = _weight_stats(store, profile, today)
    wkg = (weight or {}).get("trendKg") or athlete["weightKg"]
    target = _target_race(races)
    return {
        "version": COACH_VERSION, "today": d2s(today),
        "athlete": {"sex": athlete["sex"], "age": athlete["age"], "weightKg": _round(wkg, 1),
                    "goal": profile.get("goal") or "maintain", "ftp": athlete["ftp"], "ftpSource": athlete["ftpSource"],
                    "maxHr": {k: v["bpm"] for k, v in max_hr.items()}},
        "settings": current_settings(profile),
        "raceTrainingMode": bool(rt.mode_enabled(profile)),
        "races": races, "targetRaceId": target["id"] if target else None,
        "phase": target["phase"] if target else None,
        "weekStartsOn": ws,
        "weeks": weekly_summary(sessions, today, week_start=ws),
        "fitness": _fitness_now(fit, today),
        "loadBalance": _acwr_and_monotony(rows),
        "intensity28d": _intensity(sessions, today),
        "recovery": {"hrv": _recovery_stats(rec, today, "hrv"), "restingHr": _recovery_stats(rec, today, "rhr")},
        "weight": weight,
        "nutrition": _nutrition_stats(rows, sessions, wkg, athlete["sex"]),
        "nutrition28d": _nutrition_stats(rows, sessions, wkg, athlete["sex"], days=28),
        "plan": _plan_stats(schedule, sessions, today),
        "block": block_view(schedule, plans, sessions, today, ws, target),
        "evidence": evidence,
        "athleteInstructions": [f.get("text") for f in (store.get(FEEDBACK_KEY) or []) if isinstance(f, dict)],
        "keepAsPlanned": [{k: r.get(k) for k in ("id", "entryId", "sport", "weekday", "label")}
                          for r in (store.get(PROTECTED_KEY) or []) if isinstance(r, dict)],
        "answers": [{"question": a.get("question"), "answer": a.get("answer"), "at": a.get("at"),
                     "raceId": a.get("raceId")} for a in (answers or [])[-20:]],
        "dataCoverage": {
            "sessionsLast28d": sum(1 for s in sessions if s["date"] >= d2s(today - dt.timedelta(days=28))),
            "sessionsWithHrPct": round(100 * sum(1 for s in sessions if s["zoneMinutes"]) / len(sessions)) if sessions else 0,
            "fitnessDays": len(fit), "hrvReadings60d": sum(1 for d, v in rec.items()
                                                          if v.get("hrv") and d >= d2s(today - dt.timedelta(days=60))),
            "foodLoggedDays28d": sum(1 for r in _last(rows, 28) if r["intake"]),
            "weighIns28d": (weight or {}).get("weighInsLast28d", 0),
        },
        # Not shown to Claude up front (it asks via tools); kept for the tools.
        "_sessions": sessions, "_rows": rows, "_schedule": schedule,
        "_upcoming": upcoming_occurrences(schedule, today),
    }


def public_digest(digest):
    return {k: v for k, v in digest.items() if not k.startswith("_")}


# ------------------------------------------------------------ settings values

def current_settings(profile):
    out = {}
    for k, spec in SETTINGS.items():
        v = profile.get(k)
        if spec["type"] == "number":
            v = fnum(v, spec["default"])
        elif spec["type"] == "bool":
            v = spec["default"] if v is None else bool(v)
        elif spec["type"] == "enum":
            v = v if v in spec["values"] else spec["default"]
        out[k] = v
    if "raceTrainingMode" not in profile and profile.get("ironmanMode") is not None:
        out["raceTrainingMode"] = bool(profile.get("ironmanMode"))
    return out


def _coerce(spec, value):
    t = spec["type"]
    if t == "bool":
        if isinstance(value, bool):
            return value
        if isinstance(value, str) and value.strip().lower() in ("true", "false", "on", "off"):
            return value.strip().lower() in ("true", "on")
        return None
    if t == "enum":
        return value if value in spec["values"] else None
    v = fnum(value)
    if v is None or isinstance(value, bool):
        return None
    v = min(spec["max"], max(spec["min"], v))
    step = spec["step"]
    v = round(round((v - spec["min"]) / step) * step + spec["min"], 6)
    if t == "int":
        return int(round(v))
    return round(v, 4)


def validate_suggestion(s, store, source):
    """A setting suggestion (from the rules or from Claude) checked against
    the whitelist, clamped to the slider's range and step, with the current
    value attached. None when the key is unknown, the race isn't an upcoming
    one, the value is unreadable or it's what's already set."""
    if not isinstance(s, dict):
        return None
    key, reason = s.get("key"), str(s.get("reason") or "").strip()
    race_id = s.get("raceId")
    profile = store.get("profile") or {}
    if race_id:
        spec = RACE_SETTINGS.get(key)
        race = next((e for e in (store.get("training-schedule") or [])
                     if isinstance(e, dict) and e.get("kind") == "race" and str(e.get("id")) == str(race_id)), None)
        if not spec or not race:
            return None
        cur = race.get(key)
        cur = spec["default"] if cur is None else cur
        target = {"kind": "race", "raceId": race.get("id"), "raceName": race.get("notes") or "Race", "key": key}
    else:
        spec = SETTINGS.get(key)
        if not spec:
            return None
        cur = current_settings(profile)[key]
        target = {"kind": "profile", "key": key}
    value = _coerce(spec, s.get("value"))
    if value is None:
        return None
    if spec["type"] in ("number", "int") and fnum(cur) is not None and abs(fnum(cur) - value) < 1e-9:
        return None
    if spec["type"] not in ("number", "int") and cur == value:
        return None
    if spec.get("requires") and not current_settings(profile).get(spec["requires"]):
        reason = (reason + " " if reason else "") + f"(Takes effect once {SETTINGS[spec['requires']]['label']} is on.)"
    return {**target, "label": spec["label"], "unit": spec.get("unit", ""), "step": spec.get("step"),
            "current": cur, "value": value,
            "reason": reason[:600], "source": source, "goalHistory": bool(spec.get("goalHistory"))}


# ------------------------------------------- the athlete's instructions
# Two kinds, both kept server-side:
# - instructions (`coach-feedback`): free text ("at least keep the swim on
#   Monday", "no runs two days in a row"), given to Claude in every AI review
#   as the athlete's own decisions;
# - keep-as-planned rules (`coach-protected`), enforced here for the rules and
#   Claude alike: a session series (entryId), or a sport and/or weekday, that
#   no proposal may remove, move or change, and that block changes skip.
FEEDBACK_KEY = "coach-feedback"
PROTECTED_KEY = "coach-protected"
MAX_FEEDBACK = 30
MAX_PROTECTED = 50
WEEKDAY_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
SPORT_WORDS = [(r"\bswim\w*", "Swim"), (r"\b(ride|rides|riding|bike|bikes|biking|cycl\w*)\b", "Ride"),
               (r"\b(run|runs|running)\b", "Run"), (r"\b(strength|gym|lift\w*|weights)\b", "Strength")]
WEEKDAY_WORDS = [(r"\bsun(day)?s?\b", 0), (r"\bmon(day)?s?\b", 1), (r"\btue(s|sday)?s?\b", 2), (r"\bwed(nesday)?s?\b", 3),
                 (r"\bthu(rs|rsday)?s?\b", 4), (r"\bfri(day)?s?\b", 5), (r"\bsat(urday)?s?\b", 6)]
KEEP_WORDS = r"\b(keep|kept|leave|protect|preserve|always|never (drop|remove|move|cut|touch)|don'?t (drop|remove|move|cut|touch|skip))\b"


def _entry_of_ref(ref):
    return str(ref).rsplit("@", 1)[0] if "@" in str(ref) else None


def protection_label(rule, schedule=None):
    if rule.get("entryId"):
        e = next((x for x in schedule or [] if isinstance(x, dict) and str(x.get("id")) == str(rule["entryId"])), None)
        what = (e or {}).get("notes") or (e or {}).get("activityType") or "this session"
        when = ""
        if e and e.get("kind") != "single" and e.get("daysOfWeek"):
            when = " on " + "/".join(WEEKDAY_FULL[d] + "s" for d in e["daysOfWeek"] if 0 <= d <= 6)
        elif e and e.get("date"):
            when = f" on {e['date']}"
        return f"Keep {what}{when} as planned"
    sport = rule.get("sport")
    wd = rule.get("weekday")
    if sport and wd is not None:
        return f"Keep {sport.lower()} sessions on {WEEKDAY_FULL[wd]}s as planned"
    if sport:
        return f"Keep every {sport.lower()} session as planned"
    return f"Keep {WEEKDAY_FULL[wd]}s as planned"


def clean_protection(body, schedule):
    """{entryId} or {sport?, weekday?} (at least one) → a stored rule, or
    raises ValueError."""
    if not isinstance(body, dict):
        raise ValueError("expected an object")
    rule = {}
    if body.get("entryId"):
        eid = str(body["entryId"])
        e = next((x for x in schedule or [] if isinstance(x, dict) and str(x.get("id")) == eid), None)
        if not e or e.get("kind") == "race":
            raise ValueError("no such session")
        rule["entryId"] = eid
    else:
        sport = body.get("sport")
        if sport is not None and sport not in SPORTS:
            raise ValueError("unknown sport")
        wd = body.get("weekday")
        if wd is not None:
            wd = int(fnum(wd, -1)) if fnum(wd) is not None else -1
            if not 0 <= wd <= 6:
                raise ValueError("weekday must be 0 (Sunday) .. 6")
        if sport is None and wd is None:
            raise ValueError("name a session, a sport or a weekday")
        rule["sport"], rule["weekday"] = sport, wd
    rule["label"] = str(body.get("label") or "").strip()[:160] or protection_label(rule, schedule)
    rule["id"] = f"k{int(time.time() * 1000)}"
    rule["at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    return rule


def occ_protected(occ, protected):
    """Whether a planned occurrence ({ref, sport, date}) is kept as planned."""
    if not protected:
        return None
    eid = _entry_of_ref(occ.get("ref"))
    wd = (s2d(occ["date"]).weekday() + 1) % 7
    for r in protected:
        if r.get("entryId"):
            if eid is not None and str(r["entryId"]) == eid:
                return r
        elif (r.get("sport") in (None, occ.get("sport"))) and (r.get("weekday") in (None, wd)):
            return r
    return None


def parse_feedback(text):
    """Keep-as-planned rules a free-text instruction clearly asks for ("at
    least keep the swim on Monday" → swim on Mondays): a keep word plus a
    sport and/or a weekday. Suggestions only; the athlete confirms them."""
    t = (text or "").lower()
    if not re.search(KEEP_WORDS, t):
        return []
    sports = [sp for pat, sp in SPORT_WORDS if re.search(pat, t)]
    days = [wd for pat, wd in WEEKDAY_WORDS if re.search(pat, t)]
    out = []
    for sp in sports or [None]:
        for wd in days or [None]:
            if sp is None and wd is None:
                continue
            rule = {"sport": sp, "weekday": wd}
            out.append({**rule, "label": protection_label(rule)})
    return out[:4]


def add_feedback(store, text):
    text = str(text or "").strip()
    if not text:
        raise ValueError("write an instruction first")
    items = [f for f in (store.get(FEEDBACK_KEY) or []) if isinstance(f, dict)]
    items.append({"id": f"f{int(time.time() * 1000)}", "text": text[:600],
                  "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")})
    store[FEEDBACK_KEY] = items[-MAX_FEEDBACK:]
    return store


def add_protection(store, rule):
    rules = [r for r in (store.get(PROTECTED_KEY) or []) if isinstance(r, dict)]
    same = lambda r: (r.get("entryId"), r.get("sport"), r.get("weekday")) == \
        (rule.get("entryId"), rule.get("sport"), rule.get("weekday"))
    if not any(same(r) for r in rules):
        rules.append(rule)
    store[PROTECTED_KEY] = rules[-MAX_PROTECTED:]
    return store


def drop_by_id(store, key, item_id):
    store[key] = [x for x in (store.get(key) or []) if isinstance(x, dict) and x.get("id") != item_id]
    return store


# ----------------------------------------------------------- schedule changes
# The coach may propose changes to the planned sessions of the next
# SCHEDULE_HORIZON_DAYS days: modify (duration / zone / sport / notes), move,
# remove, add. Every proposal, from the rules or from Claude, is checked here
# against the live schedule; the browser applies them (one by one, all at
# once, or automatically when the athlete opted in) with the Designer's own
# helpers, and records what it applied (`coach-schedule-applied`). Races are
# never touched.
SCHEDULE_HORIZON_DAYS = 28
SCHEDULE_OPS = ("modify", "move", "remove", "add")
MAX_SCHEDULE_CHANGES = 12
SESSION_MIN, SESSION_MAX = 10, 600


def upcoming_occurrences(schedule, today, days=SCHEDULE_HORIZON_DAYS):
    out = []
    for i in range(days + 1):
        out.extend(_planned(schedule, d2s(today + dt.timedelta(days=i))))
    return out


def _race_dates(schedule):
    return {e.get("raceDate") for e in schedule if isinstance(e, dict) and e.get("kind") == "race"}


def _session_view(sport, zone, minutes, notes, date):
    return {"date": date, "sport": sport, "zone": zone, "minutes": minutes, "notes": notes}


def validate_schedule_change(ch, schedule, today, source, protected=None):
    """A proposed schedule change checked against the live schedule, with
    the session as it is (`before`) and as it would be (`after`), or None
    when it doesn't apply: unknown op or session, outside today ..
    today + SCHEDULE_HORIZON_DAYS, onto a race day, unreadable values, or no
    actual change."""
    if not isinstance(ch, dict) or ch.get("op") not in SCHEDULE_OPS:
        return None
    op = ch["op"]
    lo, hi = d2s(today), d2s(today + dt.timedelta(days=SCHEDULE_HORIZON_DAYS))
    races = _race_dates(schedule)
    reason = str(ch.get("reason") or "").strip()[:600]

    def in_window(d):
        return isinstance(d, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", d) and lo <= d <= hi

    def minutes(v):
        m = fnum(v)
        if m is None or isinstance(v, bool):
            return None
        return int(min(SESSION_MAX, max(SESSION_MIN, round(m / 5) * 5)))

    if op == "add":
        date = ch.get("date")
        sport = ch.get("activityType")
        mins = minutes(ch.get("durationMin"))
        if not in_window(date) or date in races or sport not in SPORTS or mins is None:
            return None
        after = _session_view(sport, _zone(ch.get("zone")), mins, str(ch.get("notes") or "").strip()[:200], date)
        out = {"op": op, "date": date, "before": None, "after": after}
    else:
        ref = str(ch.get("ref") or "")
        date = ref.rsplit("@", 1)[-1] if "@" in ref else None
        if not in_window(date):
            return None
        occ = next((o for o in _planned(schedule, date) if o["ref"] == ref), None)
        if not occ or occ_protected(occ, protected):
            return None
        before = _session_view(occ["sport"], occ["zone"], occ["minutes"], occ["notes"], date)
        if op == "remove":
            after = None
        elif op == "move":
            to = ch.get("toDate")
            if not in_window(to) or to == date or to in races:
                return None
            after = {**before, "date": to}
        else:
            after = dict(before)
            if ch.get("durationMin") is not None:
                m = minutes(ch.get("durationMin"))
                if m is None:
                    return None
                after["minutes"] = m
            if ch.get("zone") is not None:
                after["zone"] = _zone(ch.get("zone"), before["zone"])
            if ch.get("activityType") is not None:
                if ch["activityType"] not in SPORTS:
                    return None
                after["sport"] = ch["activityType"]
            if ch.get("notes") is not None:
                after["notes"] = str(ch.get("notes")).strip()[:200]
            if after == before:
                return None
        out = {"op": op, "ref": ref, "date": date, "before": before, "after": after,
               "recurring": occ["recurring"], "keySession": occ["key"]}
        if op == "move":
            out["toDate"] = after["date"]
    out["reason"] = reason
    out["source"] = source
    out["key"] = "c" + hashlib.sha1(json.dumps([op, out.get("ref"), out["date"], out["after"]],
                                               sort_keys=True).encode()).hexdigest()[:12]
    return out


def clean_schedule_changes(changes, schedule, today, source, protected=None):
    """Validated changes, at most one per session (the first wins), capped;
    a change to a kept-as-planned session is dropped."""
    out, seen = [], set()
    dropped = 0
    for ch in changes or []:
        v = validate_schedule_change(ch, schedule, today, source, protected)
        if not v or (v.get("ref") and v["ref"] in seen) or v["key"] in {x["key"] for x in out}:
            dropped += 1
            continue
        if v.get("ref"):
            seen.add(v["ref"])
        out.append(v)
    return out[:MAX_SCHEDULE_CHANGES], dropped + max(0, len(out) - MAX_SCHEDULE_CHANGES)


def rule_schedule_changes(d, stance, findings, status):
    """Schedule proposals from the rule checks:
    - back off: the hard (Z4+) sessions of the next 3 days become Z2, 30% shorter;
    - the next 7 days ramp past the stance's limit: the longest sessions are
      trimmed (each by at most 30%) back to recent volume + the limit;
    - a discipline of the target race missing for 3 weeks (build/peak): one
      45-min Z2 session of it on the lightest day of the coming week."""
    P = STANCE_PARAMS[stance]
    today = s2d(d["today"])
    upcoming = d["_upcoming"]
    out = []
    if status == "back_off":
        soon = d2s(today + dt.timedelta(days=2))
        for o in upcoming:
            if o["date"] <= soon and o["zone"] >= 4:
                out.append({"op": "modify", "ref": o["ref"], "zone": 2, "durationMin": o["minutes"] * 0.7,
                            "reason": "Recovery signals say back off: keep the session, take the intensity out."})
    pl = d["plan"]
    if pl["plannedRampPct"] is not None and pl["plannedRampPct"] > P["plan_ramp_watch_pct"] \
            and d.get("phase") not in ("taper", "race_week") and status != "back_off":
        target = pl["recentWeeklyMin"] * (1 + P["plan_ramp_watch_pct"] / 100.0)
        excess = pl["next7dPlannedMin"] - target
        week_end = d2s(today + dt.timedelta(days=6))
        for o in sorted((o for o in upcoming if o["date"] <= week_end and o["minutes"] >= 45),
                        key=lambda o: -o["minutes"]):
            if excess <= 0:
                break
            cut = min(excess, o["minutes"] * 0.3)
            if cut < 5:
                continue
            excess -= cut
            out.append({"op": "modify", "ref": o["ref"], "durationMin": o["minutes"] - cut,
                        "reason": f"Brings the coming week back within a {P['plan_ramp_watch_pct']}% ramp "
                                  f"over your recent ~{round(pl['recentWeeklyMin'] / 60, 1)} h/week."})
    target = next((r for r in d["races"] if r["id"] == d.get("targetRaceId")), None)
    if target and target["phase"] in ("build", "peak"):
        for sport in [f["sport"] for f in findings if f["area"] == "specificity" and f.get("sport")]:
            days = [d2s(today + dt.timedelta(days=i)) for i in range(1, 8)]
            days = [x for x in days if x not in _race_dates(d["_schedule"])]
            if not days:
                continue
            load = {x: sum(o["minutes"] for o in upcoming if o["date"] == x) for x in days}
            day = min(days, key=lambda x: (load[x], x))
            out.append({"op": "add", "date": day, "activityType": sport, "zone": 2, "durationMin": 45,
                        "notes": f"Easy {sport.lower()} (coach)",
                        "reason": f"{target['name']} includes {sport.lower()}ing and there's been none in 3 weeks."})
    return out


# ------------------------------------------------------------ the block view
# Every week from this one to the target race's week (or the next
# BLOCK_DEFAULT_WEEKS without one): planned volume by sport, intensity, long
# and key sessions, from the live schedule and, past its last session, the
# plan files (the importer only brings ~8 weeks of a plan into the schedule).
# Plus the block's shape: recovery weeks, the peak week, the taper, and the
# ramp it takes to get from recent training to the peak.
BLOCK_DEFAULT_WEEKS = 12
BLOCK_MAX_WEEKS = 40
RECOVERY_DIP = 0.8       # a week under 80% of the bigger neighbour is a recovery week
TAPER_WINDOW_WEEKS = 4   # "taper" only in the last weeks before the race


def _plan_file_items(plans, lo, hi):
    """Sessions of the plan files dated lo..hi (newest file wins a plan week)."""
    by_week = {}
    for tag, plan in plans or []:
        for wk in (plan or {}).get("weeks", []) or []:
            if isinstance(wk, dict) and wk.get("weekStart"):
                by_week[wk["weekStart"]] = (tag, wk)
    out = []
    for wstart, (tag, wk) in by_week.items():
        try:
            base = s2d(wstart)
        except ValueError:
            continue
        for sess in wk.get("sessions", []) or []:
            if not isinstance(sess, dict) or sess.get("day") not in rt.DAY_NAMES:
                continue
            date = d2s(base + dt.timedelta(days=rt.DAY_NAMES.index(sess["day"])))
            sport = rt.PLAN_DISC_TO_DISC.get(str(sess.get("disc") or "").lower())
            mins = fnum(sess.get("mins"), 0) or 0
            if lo <= date <= hi and sport and mins > 0:
                out.append({"date": date, "sport": sport, "zone": _zone(sess.get("zone")), "minutes": round(mins),
                            "key": bool(sess.get("key")), "source": tag})
    return out


def block_view(schedule, plans, sessions, today, week_start, race):
    first = _week_start(today, week_start)
    if race:
        last = _week_start(s2d(race["date"]), week_start)
    else:
        last = first + dt.timedelta(weeks=BLOCK_DEFAULT_WEEKS - 1)
    last = min(last, first + dt.timedelta(weeks=BLOCK_MAX_WEEKS - 1))
    lo, hi = d2s(first), d2s(last + dt.timedelta(days=6))
    live = []
    d = today        # what's left of this week onward (what's done this week comes from the activities)
    while d2s(d) <= hi:
        for o in _planned(schedule, d2s(d)):
            live.append({**o, "source": "schedule"})
        d += dt.timedelta(days=1)
    live_through = max((o["date"] for o in live), default=None)
    filed = [o for o in _plan_file_items(plans, lo, hi) if not live_through or o["date"] > live_through]
    items = live + filed
    weeks = []
    w = first
    while w <= last:
        a, b = d2s(w), d2s(w + dt.timedelta(days=6))
        its = [o for o in items if a <= o["date"] <= b]
        per_day = {}
        for o in its:
            per_day[o["date"]] = per_day.get(o["date"], 0) + o["minutes"]
        sources = sorted({o["source"] for o in its})
        to_race = (s2d(race["date"]) - w).days // 7 if race else None
        weeks.append({
            "weekStart": a, "weeksToRace": to_race, "isRaceWeek": bool(race and a <= race["date"] <= b),
            "plannedMin": sum(o["minutes"] for o in its),
            "liveMin": sum(o["minutes"] for o in its if o["source"] == "schedule"),
            "bySportMin": {sp: sum(o["minutes"] for o in its if o["sport"] == sp) for sp in SPORTS
                           if any(o["sport"] == sp for o in its)},
            "hardMin": sum(o["minutes"] for o in its if o["zone"] >= 4),
            "longestBySportMin": {sp: max(o["minutes"] for o in its if o["sport"] == sp) for sp in SPORTS
                                  if any(o["sport"] == sp for o in its)},
            "longestDayMin": max(per_day.values()) if per_day else 0,
            "keySessions": sum(1 for o in its if o["key"]), "sessions": len(its),
            "source": "schedule" if sources == ["schedule"] else ("none" if not sources else
                                                                    "plan file" if "schedule" not in sources else "mixed"),
            "planFiles": [x for x in sources if x != "schedule"],
        })
        w += dt.timedelta(weeks=1)
    # This week is partly over: its volume is what's been done so far plus
    # what's still planned, and it's labelled as such, not as build/recovery.
    if weeks:
        done = sum(x["minutes"] for x in sessions if weeks[0]["weekStart"] <= x["date"] < d2s(today))
        weeks[0]["doneMin"] = round(done)
        weeks[0]["plannedMin"] += round(done)
    # shape
    # The peak is the biggest week ahead (this week mixes done and planned
    # minutes, so it only counts when it's the only week before the race).
    pre_race = [wk for wk in weeks[1:] if not wk["isRaceWeek"]] or [wk for wk in weeks[:1] if not wk["isRaceWeek"]]
    peak = max(pre_race, key=lambda wk: wk["plannedMin"], default=None) if pre_race else None
    if peak and peak["plannedMin"] <= 0:
        peak = None
    for i, wk in enumerate(weeks):
        prev = weeks[i - 1]["plannedMin"] if i else None
        nxt = weeks[i + 1]["plannedMin"] if i + 1 < len(weeks) else None
        before_peak = peak is not None and wk["weekStart"] < peak["weekStart"]
        in_taper_window = race is not None and wk["weeksToRace"] is not None and wk["weeksToRace"] <= TAPER_WINDOW_WEEKS
        neigh = max([x for x in (prev, nxt) if x is not None] or [0])
        if wk["isRaceWeek"]:
            wk["phase"] = "race_week"
        elif i == 0 and not (peak is not None and wk["weekStart"] == peak["weekStart"]):
            wk["phase"] = "this_week"
        elif peak is not None and wk["weekStart"] == peak["weekStart"]:
            wk["phase"] = "peak"
        elif peak is not None and wk["weekStart"] > peak["weekStart"] and in_taper_window:
            wk["phase"] = "taper"
        elif wk["plannedMin"] == 0:
            wk["phase"] = "empty"
        elif i > 0 and neigh and wk["plannedMin"] < RECOVERY_DIP * neigh:
            wk["phase"] = "recovery"
        else:
            wk["phase"] = "build"
        wk["pctOfPeak"] = round(wk["plannedMin"] / peak["plannedMin"], 2) if peak else None
    recent = [w2 for w2 in weekly_summary(sessions, today, 5, week_start) if not w2["partial"]][-4:]
    recent_min = round(60 * _mean([w2["hours"] for w2 in recent])) if recent else 0
    streak = longest = 0
    for wk in weeks:
        if peak is None or wk["weekStart"] > peak["weekStart"]:
            break
        if wk["phase"] in ("build", "peak"):
            streak += 1
            longest = max(longest, streak)
        else:
            streak = 0
    weeks_to_peak = (s2d(peak["weekStart"]) - first).days // 7 if peak else None
    ramp = None
    if peak and recent_min > 60 and weeks_to_peak and weeks_to_peak > 0:
        ramp = round(100 * ((peak["plannedMin"] / recent_min) ** (1.0 / weeks_to_peak) - 1), 1)
    taper = [wk for wk in weeks if wk["phase"] in ("taper", "race_week")]
    return {
        "raceId": race["id"] if race else None, "weekStartsOn": week_start,
        "weeks": weeks,
        "liveThrough": live_through,
        "recentWeeklyMin": recent_min,
        "peakWeek": peak["weekStart"] if peak else None, "peakMin": peak["plannedMin"] if peak else None,
        "peakWeeksToRace": peak["weeksToRace"] if peak else None,
        "weeksToPeak": weeks_to_peak, "impliedRampPctPerWeek": ramp,
        "longestBuildStreak": longest,
        "recoveryWeeks": [wk["weekStart"] for wk in weeks if wk["phase"] == "recovery"],
        "taperWeeks": len(taper),
        "taperPctOfPeak": [wk["pctOfPeak"] for wk in taper],
        "emptyWeeks": [wk["weekStart"] for wk in weeks if wk["plannedMin"] == 0 and not wk["isRaceWeek"]],
    }


def taper_weeks_wanted(race_min, stance):
    """Taper length (weeks, race week included) for a race of race_min."""
    if race_min >= 240:
        return 2 if stance == "aggressive" else 3
    if race_min >= 120:
        return 2
    return 1


# ---------------------------------------------------------- block changes
# High-level, repeatable changes over ranges of weeks (proposed only; never
# auto-applied). Each is normalized here into concrete per-week actions on
# the LIVE schedule (plan-file-only weeks can't be edited until imported):
#   scale_weeks     {fromWeek, toWeek, pct, sports?, zones?}
#   cap_ramp        {fromWeek, toWeek, ratePct}: each week at most recent
#                   weekly volume × (1 + rate)^n, n weeks from now
#   recovery_weeks  {fromWeek, toWeek, every, pct}: every `every`-th week down
#                   to pct of the weeks before it
#   taper           {startWeek, firstPct, raceWeekPct}: from startWeek through
#                   race week, linearly from firstPct to raceWeekPct of the peak
#   shift_zone      {fromWeek, toWeek, fromZone, toZone, sports?}
#   add_weekly      {fromWeek, toWeek, weekday 0-6 (0 = Sunday), activityType,
#                   zone, durationMin, notes}: a recurring session for the block
BLOCK_OPS = ("scale_weeks", "cap_ramp", "recovery_weeks", "taper", "shift_zone", "add_weekly")
MAX_BLOCK_CHANGES = 6
WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]


def _week_key(v, block):
    """A week given as any date in it → its week start, if it's in the block."""
    if not isinstance(v, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
        return None
    try:
        k = d2s(_week_start(s2d(v), block["weekStartsOn"]))
    except ValueError:
        return None
    return k if any(w["weekStart"] == k for w in block["weeks"]) else None


def _live_week_items(schedule, week_start_s, sports=None, zones=None, today=None, protected=None):
    """Planned sessions of one week, from today on (past days are history),
    minus kept-as-planned ones."""
    a = s2d(week_start_s)
    out = []
    for i in range(7):
        day = a + dt.timedelta(days=i)
        if today and day < today:
            continue
        for o in _planned(schedule, d2s(day)):
            if occ_protected(o, protected):
                continue
            if (not sports or o["sport"] in sports) and (not zones or o["zone"] in zones):
                out.append(o)
    return out


def validate_block_change(ch, schedule, block, today, stance, source, protected=None):
    """A block change normalized to per-week actions, with each week's live
    minutes now (`beforeLiveMin`, the browser's staleness check) and after.
    None when it doesn't apply (unknown op, weeks outside the block, nothing
    to change, bad values)."""
    if not isinstance(ch, dict) or ch.get("op") not in BLOCK_OPS or not block or not block.get("weeks"):
        return None
    op = ch["op"]
    weeks = block["weeks"]
    wk_by = {w["weekStart"]: w for w in weeks}
    this_week = weeks[0]["weekStart"]
    sports = [x for x in (ch.get("sports") or []) if x in SPORTS] or None
    zones = sorted({_zone(z) for z in (ch.get("zones") or [])}) or None
    reason = str(ch.get("reason") or "").strip()[:600]
    if op == "taper":
        a = _week_key(ch.get("startWeek") or ch.get("fromWeek"), block)
        race_wk = next((w["weekStart"] for w in weeks if w["isRaceWeek"]), None)
        b = race_wk
    else:
        a, b = _week_key(ch.get("fromWeek"), block), _week_key(ch.get("toWeek"), block)
    if not a or not b or b < a:
        return None
    span = [w["weekStart"] for w in weeks if a <= w["weekStart"] <= b]
    actions = []   # {weekStart, factor} or {weekStart, zoneFrom, zoneTo}

    def pct(v, lo, hi):
        x = fnum(v)
        if x is None or isinstance(v, bool):
            return None
        x = x / 100.0 if x > 3 else x          # 70 or 0.7
        return min(hi, max(lo, x))

    if op == "scale_weeks":
        f = pct(ch.get("pct"), 0.3, 1.5)
        if f is None or abs(f - 1) < 0.02:
            return None
        actions = [{"weekStart": k, "factor": round(f, 3)} for k in span]
        label = f"{', '.join(sports) if sports else 'All sessions'}{' in Z' + '/'.join(map(str, zones)) if zones else ''} at {round(f * 100)}%"
    elif op == "cap_ramp":
        rate = pct(ch.get("ratePct"), 0.0, 0.3)
        base = block.get("recentWeeklyMin") or 0
        if rate is None or base <= 60:
            return None
        for k in span:
            n = (s2d(k) - s2d(this_week)).days // 7
            cap = base * (1 + rate) ** max(1, n)
            planned = wk_by[k]["liveMin"]
            if planned > cap * 1.02:
                actions.append({"weekStart": k, "factor": round(cap / planned, 3)})
        label = f"Ramp capped at +{round(rate * 100)}%/week from ~{round(base / 60, 1)} h"
    elif op == "recovery_weeks":
        every = int(fnum(ch.get("every"), 0) or 0)
        f = pct(ch.get("pct"), 0.4, 0.95)
        if every < 2 or every > 6 or f is None:
            return None
        for i, k in enumerate(span):
            if (i + 1) % every:
                continue
            prev = [wk_by[x]["liveMin"] for x in span[max(0, i - every + 1):i]]
            ref = _mean(prev) or 0
            planned = wk_by[k]["liveMin"]
            if planned and ref and planned > f * ref * 1.03:
                actions.append({"weekStart": k, "factor": round(f * ref / planned, 3)})
        label = f"Every {every}{'nd' if every == 2 else 'rd' if every == 3 else 'th'} week a recovery week at {round(f * 100)}%"
    elif op == "taper":
        first = pct(ch.get("firstPct"), 0.4, 1.0)
        last = pct(ch.get("raceWeekPct"), 0.2, 0.9)
        peak = block.get("peakMin")
        if first is None or last is None or not peak:
            return None
        n = len(span)
        for i, k in enumerate(span):
            target = peak * (first + (last - first) * (i / (n - 1) if n > 1 else 1))
            planned = wk_by[k]["liveMin"]
            if planned > target * 1.03:
                actions.append({"weekStart": k, "factor": round(target / planned, 3)})
        label = f"{n}-week taper: {round(first * 100)}% → {round(last * 100)}% of the peak week"
    elif op == "shift_zone":
        zf, zt = _zone(ch.get("fromZone"), 0), _zone(ch.get("toZone"), 0)
        if not zf or not zt or zf == zt:
            return None
        zones = [zf]
        actions = [{"weekStart": k, "zoneFrom": zf, "zoneTo": zt} for k in span
                   if _live_week_items(schedule, k, sports, zones, today, protected)]
        label = f"{', '.join(sports) if sports else 'Sessions'} in Z{zf} → Z{zt}"
    else:  # add_weekly
        wd = ch.get("weekday")
        if isinstance(wd, str) and wd[:3].title() in WEEKDAY_NAMES:
            wd = WEEKDAY_NAMES.index(wd[:3].title())
        wd = int(fnum(wd, -1)) if fnum(wd) is not None else -1
        sport = ch.get("activityType")
        mins = fnum(ch.get("durationMin"))
        if not 0 <= wd <= 6 or sport not in SPORTS or not mins:
            return None
        mins = int(min(SESSION_MAX, max(SESSION_MIN, round(mins / 5) * 5)))
        start = max(s2d(a), today)
        end = s2d(b) + dt.timedelta(days=6)
        race_days = _race_dates(schedule)
        first_day = next((start + dt.timedelta(days=i) for i in range(7)
                          if (start + dt.timedelta(days=i)).weekday() == (wd - 1) % 7), None)
        if not first_day or first_day > end:
            return None
        entry = {"activityType": sport, "zone": _zone(ch.get("zone")), "durationMin": mins, "daysOfWeek": [wd],
                 "startDate": d2s(start), "endDate": d2s(end), "notes": str(ch.get("notes") or "").strip()[:200],
                 "skipDates": sorted(x for x in race_days if x and d2s(start) <= x <= d2s(end))}
        actions = [{"weekStart": k, "addMin": mins} for k in span if k >= d2s(_week_start(start, block["weekStartsOn"]))]
        label = f"Every {WEEKDAY_NAMES[wd]}: {sport} Z{entry['zone']} · {mins} min"
    if not actions:
        return None
    rows = []
    for act in actions:
        k = act["weekStart"]
        if "factor" in act:
            items = _live_week_items(schedule, k, sports, zones, today, protected)
            if not items:
                continue
            delta = sum(o["minutes"] for o in items) * (act["factor"] - 1)
            rows.append({**act, "beforeLiveMin": wk_by[k]["liveMin"], "afterLiveMin": round(wk_by[k]["liveMin"] + delta)})
        elif "zoneFrom" in act:
            n = len(_live_week_items(schedule, k, sports, [act["zoneFrom"]], today, protected))
            rows.append({**act, "beforeLiveMin": wk_by[k]["liveMin"], "afterLiveMin": wk_by[k]["liveMin"], "sessions": n})
        else:
            rows.append({**act, "beforeLiveMin": wk_by[k]["liveMin"], "afterLiveMin": wk_by[k]["liveMin"] + act["addMin"]})
    if not rows:
        return None
    out = {"op": op, "fromWeek": a, "toWeek": b, "label": label, "sports": sports, "zones": zones,
           "weeks": rows, "reason": reason, "source": source,
           "planFileWeeks": [k for k in span if wk_by[k]["source"] == "plan file"]}
    if op == "add_weekly":
        out["entry"] = entry
    out["key"] = "b" + hashlib.sha1(json.dumps([op, a, b, label, rows, out.get("entry")], sort_keys=True,
                                               default=str).encode()).hexdigest()[:12]
    return out


def clean_block_changes(changes, schedule, block, today, stance, source, protected=None):
    out, dropped = [], 0
    for ch in changes or []:
        v = validate_block_change(ch, schedule, block, today, stance, source, protected)
        if not v or v["key"] in {x["key"] for x in out}:
            dropped += 1
            continue
        out.append(v)
    return out[:MAX_BLOCK_CHANGES], dropped + max(0, len(out) - MAX_BLOCK_CHANGES)


def block_findings(d, stance):
    """Checks of the block's shape against the target race → (findings,
    proposed block changes)."""
    P = STANCE_PARAMS[stance]
    b = d.get("block") or {}
    race = next((r for r in d["races"] if r["id"] == d.get("targetRaceId")), None)
    F, C = [], []
    if not race or not b.get("weeks"):
        return F, C
    weeks = b["weeks"]
    want_taper = taper_weeks_wanted(race["durationMin"], stance)
    if b.get("impliedRampPctPerWeek") is not None and b["impliedRampPctPerWeek"] > P["block_ramp_pct"]:
        F.append(_finding("plan", "warn" if b["impliedRampPctPerWeek"] > P["block_ramp_pct"] + 5 else "watch",
                          f"Peak week is a steep climb (+{b['impliedRampPctPerWeek']}%/week)",
                          f"Getting from ~{round(b['recentWeeklyMin'] / 60, 1)} h/week now to the "
                          f"{round(b['peakMin'] / 60, 1)} h peak on {b['peakWeek']} takes "
                          f"{b['impliedRampPctPerWeek']}% more every week; this stance allows about {P['block_ramp_pct']}%."))
        C.append({"op": "cap_ramp", "fromWeek": weeks[0]["weekStart"], "toWeek": b["peakWeek"],
                  "ratePct": P["block_ramp_pct"],
                  "reason": f"Grows volume at most {P['block_ramp_pct']}% a week toward the peak, so the peak is reachable."})
    if b.get("longestBuildStreak", 0) > P["max_build_weeks"] and b.get("peakWeek"):
        F.append(_finding("plan", "watch", f"{b['longestBuildStreak']} build weeks in a row before the peak",
                          f"No lighter week for {b['longestBuildStreak']} weeks; this stance wants one at least every "
                          f"{P['max_build_weeks'] + 1}."))
        C.append({"op": "recovery_weeks", "fromWeek": weeks[0]["weekStart"],
                  "toWeek": d2s(s2d(b["peakWeek"]) - dt.timedelta(weeks=1)), "every": P["max_build_weeks"] + 1,
                  "pct": P["recovery_pct"] * 100,
                  "reason": f"A recovery week every {P['max_build_weeks'] + 1} weeks lets the build stick."})
    if b.get("peakWeeksToRace") is not None and race["daysOut"] > 14:
        if b["peakWeeksToRace"] < want_taper:
            F.append(_finding("plan", "warn", f"Peak week is too close to {race['name']}",
                              f"The biggest week is {b['peakWeeksToRace']} week(s) before race week; a "
                              f"{race['durationMin'] // 60} h race wants about {want_taper} weeks of taper after it."))
        taper_pcts = [x for x in b.get("taperPctOfPeak") or [] if x is not None]
        no_taper = len(taper_pcts) < want_taper or (taper_pcts and taper_pcts[0] > P["taper_first_pct"] + 0.05)
        shallow = taper_pcts and taper_pcts[-1] > P["race_week_pct"] + 0.1
        if no_taper or shallow:
            F.append(_finding("plan", "watch", f"Taper for {race['name']} isn't there yet",
                              f"Planned taper: {len(taper_pcts)} week(s) at "
                              f"{', '.join(str(round(x * 100)) + '%' for x in taper_pcts) or 'nothing'} of the peak; "
                              f"this stance wants ~{want_taper} weeks ending near {round(P['race_week_pct'] * 100)}%."))
            race_wk = next(w["weekStart"] for w in weeks if w["isRaceWeek"])
            start = d2s(s2d(race_wk) - dt.timedelta(weeks=want_taper - 1))
            if start > weeks[0]["weekStart"]:
                C.append({"op": "taper", "startWeek": start, "firstPct": P["taper_first_pct"] * 100,
                          "raceWeekPct": P["race_week_pct"] * 100,
                          "reason": f"Shed fatigue before {race['name']} while keeping some intensity."})
    if b.get("peakWeeksToRace") is not None and b["peakWeeksToRace"] > TAPER_WINDOW_WEEKS + 1 and race["daysOut"] > 49:
        after = [w["plannedMin"] for w in weeks if w["weekStart"] > b["peakWeek"] and not w["isRaceWeek"]]
        F.append(_finding("plan", "watch", f"The plan peaks {b['peakWeeksToRace']} weeks before {race['name']}",
                          f"The biggest planned week is the week of {b['peakWeek']}; after it the plan averages "
                          f"{round((_mean(after) or 0) / 60, 1)} h/week, so it doesn't build toward race day yet "
                          "(an unfinished plan, or volume that should move later)."))
    if b.get("emptyWeeks"):
        F.append(_finding("plan", "info", f"{len(b['emptyWeeks'])} week(s) before the race have nothing planned",
                          "Weeks from " + b["emptyWeeks"][0] + (" on" if len(b["emptyWeeks"]) > 1 else "")
                          + ": the coach can only judge (and change) what's on the schedule or in a plan file."))
    return F, C


# --------------------------------------------------------------- rule checks

def _finding(area, severity, title, detail):
    return {"area": area, "severity": severity, "title": title, "detail": detail}


def rule_findings(d, stance):
    """Deterministic checks over the digest → (findings, suggestions,
    goal assessments by race id)."""
    P = STANCE_PARAMS[stance]
    F, S = [], []
    fit, lb, rec = d["fitness"], d["loadBalance"], d["recovery"]
    phase = d.get("phase")
    settings = d["settings"]

    # --- load & form
    if fit and fit.get("ctlRampPerWeek") is not None:
        r = fit["ctlRampPerWeek"]
        if r >= P["ctl_ramp_warn"]:
            F.append(_finding("load", "warn", f"Fitness is ramping fast (+{r} CTL/week)",
                              f"CTL rose {r} points in 7 days; {P['label'].lower()} limit is about {P['ctl_ramp_warn']}. "
                              "Fast ramps are where injuries and illness come from."))
        elif r >= P["ctl_ramp_watch"]:
            F.append(_finding("load", "watch", f"Solid ramp (+{r} CTL/week)",
                              "Productive, but hold this rate rather than adding more until recovery markers confirm it's absorbed."))
        elif r < -5 and phase not in ("taper", "race_week"):
            F.append(_finding("load", "info", f"Fitness is dropping ({r} CTL/week)",
                              "Load has fallen well below recent levels outside a taper. Fine for a recovery week; "
                              "if it continues it costs fitness."))
    if fit and fit.get("tsb") is not None:
        t = fit["tsb"]
        if t <= P["tsb_warn"]:
            F.append(_finding("load", "warn", f"Deep fatigue (form {t})",
                              f"Form (TSB) is {t}, past this stance's {P['tsb_warn']} line. Plan easy days until it recovers."))
        elif t <= P["tsb_watch"]:
            F.append(_finding("load", "watch", f"Carrying fatigue (form {t})",
                              "Normal in a build block; make sure the next recovery week actually happens."))
        elif t > 15 and phase in ("base", "build"):
            F.append(_finding("load", "info", f"Very fresh (form {t}) mid-block",
                              "Lots of freshness outside a taper usually means load could go up a little."))
    if lb.get("acwr") is not None and lb["chronicLoadPerDay"] > 20:
        a = lb["acwr"]
        if a >= P["acwr_warn"]:
            F.append(_finding("load", "warn", f"Load spike (acute:chronic {a})",
                              "The last 7 days are far above the 4-week average."))
        elif a >= P["acwr_watch"]:
            F.append(_finding("load", "watch", f"Load above usual (acute:chronic {a})",
                              "This week is noticeably heavier than the last month's average."))
    if lb.get("monotony") is not None and lb["monotony"] >= P["monotony_watch"]:
        F.append(_finding("load", "watch", f"Every day looks the same (monotony {lb['monotony']})",
                          "Little variation between hard and easy days raises strain. Make easy days easier "
                          "or add a full rest day."))

    # --- recovery
    hrv, rhr = rec["hrv"], rec["restingHr"]
    hrv_bad = rhr_bad = None
    if hrv.get("enough") and hrv.get("z") is not None:
        z = hrv["z"]
        if z <= P["hrv_z_warn"]:
            hrv_bad = "warn"
        elif z <= P["hrv_z_watch"]:
            hrv_bad = "watch"
        if hrv_bad:
            F.append(_finding("recovery", hrv_bad, f"HRV below your baseline ({hrv['recent7']} vs {hrv['baseline']} ms)",
                              f"7-day HRV is {abs(z)} SD under your 60-day baseline."))
        elif z >= 0.5:
            F.append(_finding("recovery", "good", "HRV at or above baseline",
                              f"7-day HRV {hrv['recent7']} ms vs baseline {hrv['baseline']} ms: absorbing the training."))
    if rhr.get("enough") and rhr.get("delta") is not None:
        dl = rhr["delta"]
        if dl >= P["rhr_warn"]:
            rhr_bad = "warn"
        elif dl >= P["rhr_watch"]:
            rhr_bad = "watch"
        if rhr_bad:
            F.append(_finding("recovery", rhr_bad, f"Resting HR up {dl} bpm",
                              f"7-day resting HR {rhr['recent7']} vs baseline {rhr['baseline']} bpm: fatigue, "
                              "illness coming on, heat or poor sleep."))
    if hrv_bad and rhr_bad:
        F.append(_finding("recovery", "warn", "HRV down and resting HR up together",
                          "Both markers agree: the strongest sign of under-recovery the app can see."))
    if not hrv.get("enough") and not rhr.get("enough"):
        F.append(_finding("recovery", "info", "Not enough HRV / resting HR data",
                          "Log HRV or resting HR most mornings (Log tab, or sync a watch to intervals.icu) "
                          "for recovery checks; about 2 weeks gives a baseline."))

    # --- weight
    w = d.get("weight")
    if w and w.get("ratePctPerWeek") is not None:
        rate, goal_rate = w["ratePctPerWeek"], w["goalRatePctPerWeek"]
        excess_loss = goal_rate - rate   # >0: losing faster than the goal asks
        if rate < 0 and excess_loss >= P["loss_warn_pct"]:
            F.append(_finding("weight", "warn", f"Losing weight fast ({rate}%/week)",
                              f"Goal is {goal_rate}%/week. Losing this much faster while training hard usually means "
                              "under-fueling: expect slower recovery and stalled adaptation."))
        elif rate < 0 and excess_loss >= P["loss_watch_pct"]:
            F.append(_finding("weight", "watch", f"Weight trending down ({rate}%/week)",
                              f"Faster than the {goal_rate}%/week goal. Check intake on hard days."))
        elif w["goal"] == "lose" and rate > 0.2:
            F.append(_finding("weight", "info", f"Weight trending up ({rate}%/week) on a loss goal",
                              "Trend calibration will pull targets down slowly; check logging is complete."))
        if w["goal"] == "lose" and phase in ("peak", "taper", "race_week"):
            F.append(_finding("weight", "watch", "Still on a weight-loss goal close to the race",
                              "In the last weeks before a race a deficit costs more performance than the weight it saves. "
                              "Consider switching the goal to Maintain."))
            if settings["loseRatePct"] > 0.25:
                S.append({"key": "loseRatePct", "value": 0.25,
                          "reason": "Smallest deficit while race-specific work and the taper matter most."})
        elif w["goal"] == "lose" and phase == "build" and settings["loseRatePct"] > 0.5:
            S.append({"key": "loseRatePct", "value": 0.5 if stance != "conservative" else 0.25,
                      "reason": "A faster loss rate competes with the build block's recovery."})

    # --- fueling
    n = d["nutrition"]
    weekly_h = _mean([wk["hours"] for wk in d["weeks"][-5:-1]]) or 0
    if n.get("loggedDays", 0) >= 5:
        ea = n["energyAvailability"]
        if ea["avgKcalPerKgFfm"] is not None and ea["avgKcalPerKgFfm"] < EA_LOW:
            F.append(_finding("fueling", "warn", f"Low energy availability (~{ea['avgKcalPerKgFfm']} kcal/kg lean mass)",
                              "Below ~30 kcal/kg lean mass a day, the body starts cutting back (hormones, bone, immunity: RED-S). "
                              "Estimated, but worth taking seriously."))
        elif ea["avgKcalPerKgFfm"] is not None and ea["avgKcalPerKgFfm"] < EA_REDUCED and stance == "conservative":
            F.append(_finding("fueling", "watch", f"Reduced energy availability (~{ea['avgKcalPerKgFfm']} kcal/kg lean mass)",
                              "Not dangerous short-term, but under the ~45 that full recovery wants."))
        p = n.get("proteinGPerKg")
        want = P["protein_lose"] if (w or {}).get("goal") == "lose" else P["protein"]
        if weekly_h >= 5 and settings["proteinGPerKg"] < want - 0.05:
            S.append({"key": "proteinGPerKg", "value": want,
                      "reason": f"About {weekly_h:.0f} h/week of training: {want} g/kg/day supports recovery"
                                + (" and protects muscle in a deficit." if (w or {}).get("goal") == "lose" else ".")})
        if p is not None and weekly_h >= 5 and p < 1.4:
            F.append(_finding("fueling", "watch", f"Protein intake low ({p} g/kg/day)",
                              "Endurance athletes in heavy training generally do better at 1.6 g/kg/day or more, spread over meals."))
        lc = n.get("longDayCarbsGPerKg")
        if lc is not None and n["longDays"] >= 2 and lc < 6:
            F.append(_finding("fueling", "watch", f"Carbs low on long days ({lc} g/kg)",
                              "On 2 h+ training days 6–10 g/kg is the usual range; low carbs on those days blunt quality and recovery."))
        gap = (n.get("vsAppTargets") or {}).get("avgGapKcal")
        if gap is not None and gap < -300:
            F.append(_finding("fueling", "watch", f"Eating ~{abs(gap)} kcal/day under the app's targets",
                              "Consistently under target on logged days."))
    elif n.get("loggedDays", 0) < 5:
        F.append(_finding("fueling", "info", "Too few food-logged days for fueling checks",
                          f"{n.get('loggedDays', 0)} of the last {n.get('days')} days are logged."))
    if settings["carbProfile"] == "recreational" and not d["raceTrainingMode"]:
        longest = max([wk["longestDayMin"] for wk in d["weeks"][-4:]] or [0])
        if weekly_h >= 7 or longest >= 150:
            S.append({"key": "carbProfile", "value": "athlete",
                      "reason": f"~{weekly_h:.0f} h/week with days up to {longest // 60} h {longest % 60:02d} min: the "
                                "athlete carb tiers fit this load better than the recreational curve."})

    # --- intensity
    it = d["intensity28d"]
    if it.get("known"):
        if it["midPct"] >= 30:
            F.append(_finding("intensity", "watch", f"{it['midPct']}% of time in Zone 3",
                              "A lot of moderate 'grey zone' work: too hard to recover from easily, too easy to "
                              "drive top-end gains. Most plans keep this under ~20%."))
        if it["highPct"] >= 25 and phase in ("base", None):
            F.append(_finding("intensity", "watch", f"{it['highPct']}% of time in Zones 4–5 during base",
                              "Heavy intensity this early tends to peak too soon."))
        if it["lowPct"] >= 75 and it["midPct"] < 20:
            F.append(_finding("intensity", "good", f"Good intensity distribution ({it['lowPct']}% easy)",
                              "Mostly easy with focused hard work: what endurance gains are built on."))
        if phase in ("taper", "race_week") and it["highPct"] < 3:
            F.append(_finding("intensity", "info", "No intensity in the taper",
                              "A taper cuts volume, not all intensity: short race-pace efforts keep you sharp."))

    # --- plan
    pl = d["plan"]
    ratio = pl["last21d"]["ratio"]
    if ratio is not None and pl["last21d"]["plannedMin"] >= 180:
        if ratio < P["compliance_low"]:
            F.append(_finding("consistency", "watch", f"{round(ratio * 100)}% of planned training done (3 weeks)",
                              "Missed sessions add up. If the plan doesn't fit life right now, make it smaller."))
        elif ratio > P["compliance_high"]:
            F.append(_finding("consistency", "watch", f"Doing {round(ratio * 100)}% of planned volume",
                              "Consistently more than planned eats into the recovery the plan builds in."))
        elif 0.9 <= ratio <= 1.1:
            F.append(_finding("consistency", "good", "Training matches the plan",
                              f"{round(ratio * 100)}% of planned minutes over 3 weeks."))
    if pl["plannedRampPct"] is not None and pl["plannedRampPct"] > P["plan_ramp_watch_pct"] \
            and phase not in ("taper", "race_week"):
        F.append(_finding("plan", "watch", f"Next 7 days plan +{pl['plannedRampPct']:.0f}% over the recent average",
                          f"{pl['next7dPlannedMin'] // 60} h {pl['next7dPlannedMin'] % 60:02d} planned vs about "
                          f"{pl['recentWeeklyMin'] // 60} h {pl['recentWeeklyMin'] % 60:02d} a week lately."))

    # --- races: specificity, taper, fueling settings, goals
    goals = {}
    for r in d["races"]:
        goals[r["id"]] = assess_goal(r, stance)
        is_target = r["id"] == d.get("targetRaceId")
        if is_target and r["phase"] in ("build", "peak") and r["durationMin"] >= 180:
            longest = max([wk["longestDayMin"] for wk in d["weeks"][-4:]] or [0])
            want = P["long_frac"] * r["durationMin"]
            if longest < want:
                F.append(_finding("specificity", "watch", f"Longest day is short for {r['name']}",
                                  f"Longest training day in 4 weeks: {longest // 60} h {longest % 60:02d}; this stance expects "
                                  f"about {int(want) // 60} h {int(want) % 60:02d} by now for a {r['durationMin'] // 60} h race."))
            recent_sports = {sp for wk in d["weeks"][-3:] for sp in wk["hoursBySport"]}
            for sp in r["sports"]:
                if sp not in recent_sports:
                    F.append({**_finding("specificity", "warn", f"No {sp.lower()} training in 3 weeks",
                                         f"{r['name']} includes {sp.lower()}ing."), "sport": sp})
        if is_target and r["phase"] in ("taper", "race_week") and len(d["weeks"]) >= 5:
            last_full = d["weeks"][-2]["hours"]
            prior = _mean([wk["hours"] for wk in d["weeks"][-6:-2]]) or 0
            if prior and last_full > 0.9 * prior:
                F.append(_finding("plan", "warn", f"Not tapering for {r['name']}",
                                  f"Last week {last_full:.1f} h vs {prior:.1f} h/week before: volume should be coming down."))
        # fueling settings for the race
        if r["durationMin"] >= 240 and (r["carbLoadDays"] or 0) < 2:
            S.append({"key": "carbLoadDays", "raceId": r["id"], "value": 3 if stance == "aggressive" else 2,
                      "reason": f"{r['name']} is {r['durationMin'] // 60} h+: 2–3 days of carb loading tops up glycogen."})
        elif 90 <= r["durationMin"] < 150 and (r["carbLoadDays"] or 0) >= 3:
            S.append({"key": "carbLoadDays", "raceId": r["id"], "value": 1,
                      "reason": "For a race under ~2.5 h, a 1-day load is enough; longer just adds weight."})
        if is_target and r["durationMin"] >= 240 and r["daysOut"] <= 16 * 7:
            if not d["raceTrainingMode"]:
                S.append({"key": "raceTrainingMode", "value": True,
                          "reason": f"{r['name']} is a long race: Race Training Mode adds per-session fueling plans "
                                    "(pre, during, after) and learns your own burn rates."})
            elif settings["rtGutCarbGPerH"] < 90:
                S.append({"key": "rtGutCarbGPerH", "value": min(120, settings["rtGutCarbGPerH"] + P["gut_step"]),
                          "reason": f"Race-day fueling for a {r['durationMin'] // 60} h race works best at 80–110 g/h. Raise "
                                    "the ceiling gradually and practise it in long sessions."})
        if goals[r["id"]] and goals[r["id"]]["feasibility"] in ("ambitious", "unlikely") and is_target:
            g = goals[r["id"]]
            F.append(_finding("goal", "watch", f"{r['name']} goal {r['goalTime']} looks {g['feasibility']}",
                              g["reasoning"]))
    return F, S, goals


def assess_goal(race, stance):
    """Goal-time feasibility from the rough prediction (predict_race_time)."""
    P = STANCE_PARAMS[stance]
    if not race.get("goalSec"):
        return {"feasibility": "no_goal", "reasoning": "No goal time set yet."}
    pred = race.get("predicted")
    if not pred:
        return {"feasibility": "insufficient_data",
                "reasoning": "Not enough pace/speed data for this race type to estimate a finish time "
                             "(needs distance on recent sessions of each sport). The AI coach can still judge it."}
    gap = 100 * (pred["sec"] - race["goalSec"]) / pred["sec"]   # >0: goal faster than predicted
    if gap <= 0:
        f, msg = "realistic", "at or slower than"
    elif gap <= P["goal_stretch_pct"]:
        f, msg = "stretch", f"{gap:.1f}% faster than"
    elif gap <= P["goal_ambitious_pct"]:
        f, msg = "ambitious", f"{gap:.1f}% faster than"
    else:
        f, msg = "unlikely", f"{gap:.1f}% faster than"
    weeks = race["daysOut"] / 7.0
    more = (f" With {weeks:.0f} weeks to go, some of that gap can close with training."
            if f in ("stretch", "ambitious") and weeks >= 8 else "")
    return {"feasibility": f, "gapPct": round(gap, 1),
            "reasoning": f"Goal {race['goalTime']} is {msg} a rough estimate of {pred['time']} from training data "
                         f"({pred['basis']}). Training sessions aren't all-out, so the estimate leans slow.{more}"}


def _verdict(findings, stance, d):
    score = {"warn": 0, "watch": 0}
    for f in findings:
        if f["area"] in ("load", "recovery", "fueling", "weight") and f["severity"] in score:
            score[f["severity"]] += 1
    pts = 2 * score["warn"] + score["watch"]
    back, hold = {"conservative": (2, 1), "balanced": (3, 2), "aggressive": (4, 3)}[stance]
    if pts >= back:
        return "back_off", "Ease off: recovery and load signals say you're not absorbing the work."
    if pts >= hold:
        return "hold", "Hold the current load: a couple of signals need to settle before adding more."
    fresh = (d.get("fitness") or {}).get("tsb")
    if stance != "conservative" and d.get("phase") in ("base", "build", "peak") and (fresh is None or fresh > -15):
        return "push", "Room to build: recovery is fine and load is under control."
    return "on_track", "On track: keep doing what you're doing."


def _questions(d):
    """Ask for what the coach needs: a goal time for each upcoming race
    without one (the target race first)."""
    out = []
    races = sorted(d["races"], key=lambda r: (r["id"] != d.get("targetRaceId"), r["date"]))
    for r in races:
        if not r.get("goalTime"):
            out.append({"id": f"goal-{r['id']}", "kind": "goal_time", "raceId": r["id"],
                        "question": f"What time are you trying to hit at {r['name']} ({r['date']})?",
                        "why": "So the coach can judge whether it's realistic and whether training supports it."})
    return out[:4]


def _review_shell(stance, mode):
    return {"version": COACH_VERSION, "id": f"r{int(time.time() * 1000)}",
            "createdAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "stance": stance, "mode": mode}


def rules_review(digest, stance=DEFAULT_STANCE, store=None):
    stance = normalize_stance(stance)
    findings, sugg, goals = rule_findings(digest, stance)
    status, headline = _verdict(findings, stance, digest)
    bf, bc = block_findings(digest, stance)
    findings.extend(bf)
    store = store or {}
    block_changes, _ = clean_block_changes(bc, digest["_schedule"], digest.get("block"), s2d(digest["today"]),
                                           stance, "rules", digest.get("keepAsPlanned"))
    changes, _ = clean_schedule_changes(rule_schedule_changes(digest, stance, findings, status),
                                        digest["_schedule"], s2d(digest["today"]), "rules", digest.get("keepAsPlanned"))
    suggestions = [v for v in (validate_suggestion(s, store, "rules") for s in sugg) if v]
    order = {"warn": 0, "watch": 1, "info": 2, "good": 3}
    findings.sort(key=lambda f: order[f["severity"]])
    outlook = []
    for r in digest["races"]:
        g = goals.get(r["id"]) or {}
        outlook.append({"raceId": r["id"], "name": r["name"], "date": r["date"], "daysOut": r["daysOut"],
                        "phase": r["phase"], "goalTime": r.get("goalTime"), "predicted": r.get("predicted"),
                        "goalFeasibility": g.get("feasibility", "no_goal"), "gapPct": g.get("gapPct"),
                        "assessment": "unknown", "reasoning": g.get("reasoning", "")})
    recs = _rule_recommendations(findings, status)
    return {**_review_shell(stance, "rules"),
            "verdict": {"status": status, "headline": headline},
            "summary": _summary_text(digest, findings, status),
            "raceOutlook": outlook, "findings": findings, "recommendations": recs,
            "settingSuggestions": suggestions, "scheduleChanges": changes, "blockChanges": block_changes,
            "block": _block_summary(digest), "questions": _questions(digest),
            "metrics": _metrics(digest)}


def _block_summary(d):
    """The block view as the Coach tab draws it (no per-sport detail)."""
    b = d.get("block") or {}
    keep = ("weekStart", "weeksToRace", "isRaceWeek", "plannedMin", "liveMin", "doneMin", "hardMin", "longestDayMin",
            "keySessions", "source", "phase", "pctOfPeak", "bySportMin")
    return {**{k: v for k, v in b.items() if k != "weeks"},
            "weeks": [{k: w.get(k) for k in keep} for w in b.get("weeks", [])]}


def _rule_recommendations(findings, status):
    recs = []
    if status == "back_off":
        recs.append({"priority": 1, "horizon": "this_week", "title": "Take 2–3 easy days",
                     "detail": "Swap the next hard session for Zone 1–2 or rest, then re-check HRV and form."})
    for f in findings:
        if f["severity"] == "warn" and f["area"] == "fueling":
            recs.append({"priority": 1, "horizon": "today", "title": "Eat more around training",
                         "detail": "Add carbs before and during sessions and a recovery meal after; aim to hit the app's daily targets."})
        if f["severity"] == "warn" and f["area"] == "specificity":
            recs.append({"priority": 2, "horizon": "this_block", "title": f["title"].replace("No ", "Bring back "),
                         "detail": f["detail"]})
    return recs[:5]


def _summary_text(d, findings, status):
    bits = []
    t = next((r for r in d["races"] if r["id"] == d.get("targetRaceId")), None)
    if t:
        bits.append(f"{t['name']} in {t['daysOut']} days ({t['phase'].replace('_', ' ')}).")
    wk = [w for w in d["weeks"] if not w["partial"]][-4:]
    if wk:
        bits.append(f"Last 4 weeks averaged {_mean([w['hours'] for w in wk]):.1f} h.")
    f = d.get("fitness")
    if f and f.get("ctl") is not None:
        bits.append(f"Fitness {f['ctl']}, form {f['tsb']}.")
    warns = sum(1 for x in findings if x["severity"] == "warn")
    watches = sum(1 for x in findings if x["severity"] == "watch")
    bits.append(f"{warns} warning(s), {watches} to watch." if warns or watches else "No warning signs.")
    return " ".join(bits)


def _metrics(d):
    f = d.get("fitness") or {}
    return {"ctl": f.get("ctl"), "atl": f.get("atl"), "tsb": f.get("tsb"), "ctlRampPerWeek": f.get("ctlRampPerWeek"),
            "acwr": d["loadBalance"].get("acwr"),
            "hrvZ": d["recovery"]["hrv"].get("z"), "rhrDelta": d["recovery"]["restingHr"].get("delta"),
            "weightRatePct": (d.get("weight") or {}).get("ratePctPerWeek"),
            "proteinGPerKg": d["nutrition"].get("proteinGPerKg"),
            "eaKcalPerKgFfm": (d["nutrition"].get("energyAvailability") or {}).get("avgKcalPerKgFfm"),
            "lowPct": d["intensity28d"].get("lowPct"), "midPct": d["intensity28d"].get("midPct"),
            "highPct": d["intensity28d"].get("highPct")}


# ================================================================ the AI coach

ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
ANTHROPIC_VERSION = "2026-10-21"
FALLBACK_BETA = "server-side-fallback-2026-07-01"
DEFAULT_MODEL = "claude-opus-5-5"
DEFAULT_EFFORT = "high"
MAX_TURNS = 10
MAX_TOKENS = 16000
REQUEST_TIMEOUT = 600


class CoachError(Exception):
    pass


STANCE_GUIDE = {
    "conservative": ("CONSERVATIVE: protect health and consistency above all. Prefer the smaller progression, "
                     "recommend recovery at the first credible sign of strain, fuel generously, and keep weight loss "
                     "out of hard blocks. Call a goal 'ambitious' early."),
    "balanced": ("BALANCED: steady, sustainable progression. Push when recovery markers support it, hold when "
                 "signals disagree, back off when they agree on strain."),
    "aggressive": ("AGGRESSIVE: the athlete wants to chase performance and accepts more risk. Tolerate deeper "
                   "fatigue and faster ramps, back the athlete's ambitious goals where any credible path exists, "
                   "but never wave through red lines: low energy availability, HRV and resting HR both degraded, "
                   "pain/illness reports, or a missing discipline before a race."),
}

SYSTEM_PROMPT = """You are the coach inside Fourth Discipline, a self-hosted app for endurance athletes that models training energy demand against nutrition and sets daily calorie and macro targets.

Your job: review the athlete's recent training, recovery, fueling and weight, judge how well current training patterns serve their upcoming races and goal times, and give clear, specific coaching calls. Write to the athlete directly ("you"), plainly, like a good coach who has looked at the numbers. Be concrete: cite the numbers you base each call on. Say when data is missing or thin instead of guessing, and keep estimated values (energy availability, predicted finish times) labeled as estimates.

What you receive: a JSON digest (weekly summaries for 12 weeks, CTL/ATL/TSB from intervals.icu, HRV and resting HR vs the athlete's 60-day baseline, smoothed weight trend vs goal, nutrition over 14 and 28 days, plan compliance and the next 14 days of planned sessions, upcoming races with goal times and a rough predicted time, per-sport performance evidence, the app's current settings, and answers the athlete gave to earlier questions), plus the app's own rule-based findings. The rules are simple thresholds: agree, disagree or refine them, but say why. Use the tools to look deeper (individual sessions, daily series, longer history) when a call depends on it; don't fetch what the digest already shows.

Conventions in the data: zones are 5 heart-rate zones by % of max HR (Z1 <60, Z2 60-70, Z3 70-80, Z4 80-90, Z5 90+). "load" is minutes × zone number (Edwards TRIMP; sessions without HR count as Zone 2). Week starts are Mondays; the last week is partial. Distances in km, paces in min/km (run) or s/100 m (swim), speeds in km/h, weights in kg.

Race goals: for each upcoming race with a goal time, judge feasibility (realistic / stretch / ambitious / unlikely / insufficient_data) from the performance evidence, the time left, the phase, the trend in fitness and the course notes, and say what in the current training supports or undermines it (volume, long sessions, race-specific intensity, discipline balance, fueling practice). For a race without a goal time, set goalFeasibility to no_goal and ask for the goal in questions. Ask at most three questions, only ones whose answers would change your advice (for example goal time, course profile, past results at the distance, injury history, available training hours).

App settings you may suggest changing (settingSuggestions; the athlete applies each with one click, values outside the range are clamped):
- proteinGPerKg (0.6-2.5 g/kg/day, flat daily protein target).
- carbProfile ("athlete" = IOC/Burke tiers by session duration, carbs can raise the calorie target; "recreational" = smooth lower curve that fits inside the target; ignored while Race Training Mode is on).
- rtGutCarbGPerH (40-120 g/h, in-session carb ceiling for long or race-specific sessions in Race Training Mode; raise gradually as the gut is trained).
- maxPreloadCarbGPerKg (6-14 g/kg, ceiling for the day-before pre-load bump), preloadBorrowRatio (0-1: share of pre-load carbs funded by raising that day's target and debiting the next day; 0 = take it out of fat), minFatG (40-150 g), carbLoadFatFloorPct (0-20 %, fat floor on race carb-loading days).
- neatFactor (1.0-1.8 x BMR), epocSensitivity (0.5-1.5), fatigueBuffer (true/false: +5% BMR when TSB < -10).
- buildRatePct (0.1-0.75 %/week) / loseRatePct (0.25-1.5 %/week), trendMaxDeficitKcal (0-400).
- raceTrainingMode (true/false: learns personal burn rates, adds per-session fueling plans), rtLightDayMaxKcal (100-2000).
- carbLoadDays for a race (0-4, pass raceId): days of carb loading before a race of 90+ min.
Suggest a setting change only with a reason grounded in the data; fueling settings matter most. Don't change the goal itself (maintain/build/lose): recommend it in words if needed.

Schedule changes (scheduleChanges): concrete edits to planned sessions from today through the next 28 days, which the athlete applies with one click (or which apply automatically if they opted in, with an undo). Each names a session by its `ref` from plan.next14d or get_planned_sessions:
- {"op": "modify", "ref", and any of "durationMin", "zone", "activityType", "notes"}: change that one session (one date of a recurring series changes only that date).
- {"op": "move", "ref", "toDate"}: move it to another date.
- {"op": "remove", "ref"}: drop it.
- {"op": "add", "date", "activityType", "zone", "durationMin", "notes"}: a new single session.
Races can't be changed. Propose changes only where they follow from your review (backing off, fixing a ramp, adding specificity, a taper, a missing discipline, moving hard days apart), keep them few and specific, and give each a reason. Respect what the athlete's plan is built around (key sessions, the weekly rhythm) unless that is the problem. The rule findings include the rules' own proposals; keep, change or drop them. An empty list is fine.

The block (digest.block): every week from this one to the target race's week, with planned minutes (liveMin = what's in the schedule; weeks marked "plan file" are only in an imported plan file and can't be edited yet), sport split, hard (Z4+) minutes, longest day, key sessions, a phase guess (build / recovery / peak / taper / race_week / empty), % of the peak week, the recent actual weekly volume, the ramp it implies to reach the peak, the longest run of build weeks without a lighter one, and the taper so far. Use it to square current training with the peak week and the taper: is the peak reachable from where the athlete is, placed sensibly (long races peak ~3 weeks out), separated by recovery weeks, and followed by a real taper (volume down progressively, intensity kept)? Is race-specific work (long sessions, bricks, race-pace intensity) growing toward the peak?

Block changes (blockChanges): high-level changes over ranges of weeks, for structure that repeats through the block. They're proposed only (the athlete applies each), and act on the sessions already in the schedule:
- {"op": "scale_weeks", "fromWeek", "toWeek", "pct", optional "sports", "zones"}: those weeks' (matching) sessions at pct %.
- {"op": "cap_ramp", "fromWeek", "toWeek", "ratePct"}: each week at most recent weekly volume × (1 + rate)^n.
- {"op": "recovery_weeks", "fromWeek", "toWeek", "every", "pct"}: every Nth week down to pct % of the weeks before it.
- {"op": "taper", "startWeek", "firstPct", "raceWeekPct"}: weeks from startWeek through race week stepped down linearly from firstPct to raceWeekPct % of the peak week.
- {"op": "shift_zone", "fromWeek", "toWeek", "fromZone", "toZone", optional "sports"}: e.g. turn Z3 into Z2 for a base block.
- {"op": "add_weekly", "fromWeek", "toWeek", "weekday" (0 = Sunday), "activityType", "zone", "durationMin", "notes"}: a weekly session through a block (a brick run, a long-run progression day, a strength session).
Weeks are given as any date in them. Prefer a few structural changes over many single-session edits; leave weeks far out alone unless their structure is the problem. Use scheduleChanges for the next days and blockChanges for the shape of the block.

The athlete's own instructions (digest.athleteInstructions) and keep-as-planned rules (digest.keepAsPlanned) are their decisions about their training: follow them. A keep-as-planned session (by entryId, i.e. the part of a ref before "@", or by sport and/or weekday, 0 = Sunday) can't be removed, moved or changed, and block changes leave it alone; proposals that touch one are dropped. If an instruction costs something against the goal, follow it anyway and say what it costs and how you've compensated elsewhere.

You are not a doctor. If the data suggests illness, injury or RED-S, say so plainly and recommend seeing a professional.

When you're done, call submit_review exactly once with the full review. Don't write the review as plain text."""


def _tool_defs():
    return [
        {"name": "get_weekly_summary",
         "description": "Weekly training totals (Monday weeks): hours by sport, sessions, load, % time per HR zone, "
                        "longest session per sport, longest day, distance by sport. Call when you need more history "
                        "than the 12 weeks in the digest.",
         "input_schema": {"type": "object", "properties": {
             "weeks": {"type": "integer", "minimum": 1, "maximum": 52, "description": "How many weeks back, incl. this one."}},
             "required": ["weeks"]}},
        {"name": "get_activities",
         "description": "Individual sessions between two dates: sport, minutes, kcal, avg HR, zone, minutes per zone, "
                        "load, distance, speed, power, elevation. Call to check long sessions, key workouts, paces or "
                        "what a week actually contained.",
         "input_schema": {"type": "object", "properties": {
             "from": {"type": "string", "description": "YYYY-MM-DD, inclusive"},
             "to": {"type": "string", "description": "YYYY-MM-DD, inclusive"},
             "sport": {"type": "string", "enum": list(SPORTS), "description": "Optional filter"}},
             "required": ["from", "to"]}},
        {"name": "get_daily_series",
         "description": "Day-by-day values over the last 90 days: trainingMin, load, exerciseKcal, intake, protein, "
                        "carbs, fat, weight, ctl, atl, tsb, hrv, rhr, and the app's target/carbTarget/proteinTarget "
                        "when known. Call to see trends, e.g. fueling on specific days or recovery after a block.",
         "input_schema": {"type": "object", "properties": {
             "metrics": {"type": "array", "items": {"type": "string", "enum": [
                 "trainingMin", "load", "exerciseKcal", "intake", "protein", "carbs", "fat", "weight", "ctl", "atl",
                 "tsb", "hrv", "rhr", "target", "carbTarget", "proteinTarget", "demand"]}},
             "from": {"type": "string", "description": "YYYY-MM-DD"},
             "to": {"type": "string", "description": "YYYY-MM-DD"}},
             "required": ["metrics", "from", "to"]}},
        {"name": "get_planned_sessions",
         "description": "Planned sessions from the athlete's schedule between two dates (ref, sport, zone, minutes, "
                        "notes, key-session flag, whether it's one date of a recurring series). Call to judge the "
                        "coming weeks of the plan, and before proposing schedule changes past the 14 days in the digest.",
         "input_schema": {"type": "object", "properties": {
             "from": {"type": "string"}, "to": {"type": "string"}}, "required": ["from", "to"]}},
        {"name": "submit_review",
         "description": "Submit the finished review. Call exactly once, at the end.",
         "input_schema": {"type": "object", "properties": {
             "verdict": {"type": "object", "properties": {
                 "status": {"type": "string", "enum": list(VERDICTS)},
                 "headline": {"type": "string", "description": "One sentence."}}, "required": ["status", "headline"]},
             "summary": {"type": "string", "description": "3-6 sentences: the overall picture."},
             "raceOutlook": {"type": "array", "items": {"type": "object", "properties": {
                 "raceId": {"type": "string"},
                 "assessment": {"type": "string", "enum": list(ASSESSMENTS),
                                "description": "Is training on course for this race?"},
                 "goalFeasibility": {"type": "string", "enum": list(FEASIBILITY)},
                 "reasoning": {"type": "string"}}, "required": ["raceId", "assessment", "goalFeasibility", "reasoning"]}},
             "findings": {"type": "array", "items": {"type": "object", "properties": {
                 "area": {"type": "string", "enum": list(FINDING_AREAS)},
                 "severity": {"type": "string", "enum": list(SEVERITIES)},
                 "title": {"type": "string"}, "detail": {"type": "string"}},
                 "required": ["area", "severity", "title", "detail"]}},
             "recommendations": {"type": "array", "items": {"type": "object", "properties": {
                 "priority": {"type": "integer", "minimum": 1, "maximum": 3},
                 "horizon": {"type": "string", "enum": list(HORIZONS)},
                 "title": {"type": "string"}, "detail": {"type": "string"}},
                 "required": ["priority", "horizon", "title", "detail"]}},
             "settingSuggestions": {"type": "array", "items": {"type": "object", "properties": {
                 "key": {"type": "string", "enum": list(SETTINGS) + list(RACE_SETTINGS)},
                 "raceId": {"type": "string", "description": "Only for carbLoadDays."},
                 "value": {"type": ["number", "string", "boolean"]},
                 "reason": {"type": "string"}}, "required": ["key", "value", "reason"]}},
             "scheduleChanges": {"type": "array", "description": "Changes to planned sessions in the next 28 days.",
                                 "items": {"type": "object", "properties": {
                 "op": {"type": "string", "enum": list(SCHEDULE_OPS)},
                 "ref": {"type": "string", "description": "The session's ref (modify / move / remove)."},
                 "date": {"type": "string", "description": "YYYY-MM-DD (add only)."},
                 "toDate": {"type": "string", "description": "YYYY-MM-DD (move only)."},
                 "activityType": {"type": "string", "enum": list(SPORTS)},
                 "zone": {"type": "integer", "minimum": 1, "maximum": 5},
                 "durationMin": {"type": "integer", "minimum": SESSION_MIN, "maximum": SESSION_MAX},
                 "notes": {"type": "string"},
                 "reason": {"type": "string"}}, "required": ["op", "reason"]}},
             "blockChanges": {"type": "array", "description": "High-level changes over ranges of weeks up to the race.",
                              "items": {"type": "object", "properties": {
                 "op": {"type": "string", "enum": list(BLOCK_OPS)},
                 "fromWeek": {"type": "string", "description": "YYYY-MM-DD, any day of the first week."},
                 "toWeek": {"type": "string", "description": "YYYY-MM-DD, any day of the last week."},
                 "startWeek": {"type": "string", "description": "taper only: first taper week."},
                 "pct": {"type": "number", "description": "scale_weeks / recovery_weeks: % of planned (e.g. 85)."},
                 "ratePct": {"type": "number", "description": "cap_ramp: max weekly growth %."},
                 "every": {"type": "integer", "minimum": 2, "maximum": 6},
                 "firstPct": {"type": "number"}, "raceWeekPct": {"type": "number"},
                 "fromZone": {"type": "integer"}, "toZone": {"type": "integer"},
                 "sports": {"type": "array", "items": {"type": "string", "enum": list(SPORTS)}},
                 "zones": {"type": "array", "items": {"type": "integer"}},
                 "weekday": {"type": "integer", "minimum": 0, "maximum": 6, "description": "add_weekly: 0 = Sunday."},
                 "activityType": {"type": "string", "enum": list(SPORTS)},
                 "zone": {"type": "integer", "minimum": 1, "maximum": 5},
                 "durationMin": {"type": "integer"}, "notes": {"type": "string"},
                 "reason": {"type": "string"}}, "required": ["op", "reason"]}},
             "questions": {"type": "array", "items": {"type": "object", "properties": {
                 "question": {"type": "string"}, "why": {"type": "string"},
                 "raceId": {"type": "string", "description": "Set when asking for a race's goal time."},
                 "kind": {"type": "string", "enum": ["goal_time", "text"]}},
                 "required": ["question", "why", "kind"]}}},
             "required": ["verdict", "summary", "raceOutlook", "findings", "recommendations", "settingSuggestions",
                          "scheduleChanges", "blockChanges", "questions"]}},
    ]


def _clip_date(s, default):
    return s if isinstance(s, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", s) else default


def run_tool(name, args, digest):
    """Read-only data tools for the agent. Returns a JSON-able value."""
    args = args if isinstance(args, dict) else {}
    today = s2d(digest["today"])
    if name == "get_weekly_summary":
        weeks = int(min(52, max(1, fnum(args.get("weeks"), 12) or 12)))
        return weekly_summary(digest["_sessions"], today, weeks, digest["weekStartsOn"])
    if name == "get_activities":
        lo = _clip_date(args.get("from"), d2s(today - dt.timedelta(days=14)))
        hi = _clip_date(args.get("to"), d2s(today))
        sp = args.get("sport")
        out = [s for s in digest["_sessions"] if lo <= s["date"] <= hi and (not sp or s["sport"] == sp)]
        return {"count": len(out), "sessions": out[-150:], "truncated": len(out) > 150}
    if name == "get_daily_series":
        lo = _clip_date(args.get("from"), d2s(today - dt.timedelta(days=28)))
        hi = _clip_date(args.get("to"), d2s(today))
        keys = [k for k in (args.get("metrics") or []) if isinstance(k, str)] or ["trainingMin", "intake"]
        return [{"date": r["date"], **{k: r.get(k) for k in keys}} for r in digest["_rows"] if lo <= r["date"] <= hi]
    if name == "get_planned_sessions":
        lo = _clip_date(args.get("from"), d2s(today))
        hi = _clip_date(args.get("to"), d2s(today + dt.timedelta(days=14)))
        out, d = [], s2d(lo)
        while d <= s2d(hi) and len(out) < 200:
            out.extend(_planned(digest["_schedule"], d2s(d)))
            d += dt.timedelta(days=1)
        return out
    raise CoachError(f"unknown tool {name}")


def http_send(api_key, body, timeout=REQUEST_TIMEOUT, retries=2):
    """POST /v1/messages. Retries 429/5xx/529 twice with backoff (raw HTTP
    has no SDK retry logic)."""
    data = json.dumps(body).encode()
    headers = {"content-type": "application/json", "x-api-key": api_key, "anthropic-version": ANTHROPIC_VERSION,
               "anthropic-beta": FALLBACK_BETA}
    for attempt in range(retries + 1):
        req = urllib.request.Request(ANTHROPIC_URL, data=data, method="POST", headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode())
        except urllib.error.HTTPError as e:
            text = e.read().decode(errors="replace")
            if e.code in (429, 500, 502, 503, 504, 529) and attempt < retries:
                wait = fnum(e.headers.get("retry-after"), None) if e.headers else None
                time.sleep(min(60, wait if wait else 5 * (attempt + 1)))
                continue
            try:
                msg = (json.loads(text).get("error") or {}).get("message") or text[:300]
            except (json.JSONDecodeError, AttributeError):
                msg = text[:300]
            if e.code in (401, 403):
                raise CoachError(f"The Anthropic API refused the key ({e.code}): {msg}") from None
            raise CoachError(f"Anthropic API error {e.code}: {msg}") from None
        except (urllib.error.URLError, OSError) as e:
            if attempt < retries:
                time.sleep(5 * (attempt + 1))
                continue
            raise CoachError(f"Couldn't reach the Anthropic API: {getattr(e, 'reason', e)}") from None
    raise CoachError("Anthropic API: out of retries")


def _revision_block(revision):
    """The athlete's feedback on a previous review, asking for a revised one."""
    if not revision or not revision.get("feedback"):
        return ""
    prev = revision.get("previous") or {}
    compact = {k: prev.get(k) for k in ("verdict", "summary", "recommendations") if prev.get(k) is not None}
    for k, fields in (("scheduleChanges", ("op", "ref", "date", "toDate", "before", "after", "reason")),
                      ("blockChanges", ("op", "label", "fromWeek", "toWeek", "reason")),
                      ("settingSuggestions", ("key", "raceId", "value", "reason"))):
        compact[k] = [{f: c.get(f) for f in fields if c.get(f) is not None} for c in prev.get(k) or []]
    return ("<revision_request>\nThe athlete read your previous review and asks you to revise it. Their feedback, "
            "in their words:\n<athlete_feedback>\n" + str(revision["feedback"])[:1500] + "\n</athlete_feedback>\n"
            "<previous_review>\n" + json.dumps(compact, separators=(",", ":"), default=str) + "\n</previous_review>\n"
            "Revise the review to follow the feedback: keep what still holds, change what it asks, and say in the "
            "summary what you changed and what (if anything) it costs.\n</revision_request>\n\n")


def _user_message(digest, rules, stance, revision=None):
    return (f"Today is {digest['today']}. Coaching stance: {STANCE_GUIDE[stance]}\n\n"
            "<digest>\n" + json.dumps(public_digest(digest), separators=(",", ":"), default=str) + "\n</digest>\n\n"
            "<rule_findings>\n" + json.dumps({"verdict": rules["verdict"], "findings": rules["findings"],
                                              "settingSuggestions": rules["settingSuggestions"],
                                              "scheduleChanges": rules.get("scheduleChanges", []),
                                              "blockChanges": rules.get("blockChanges", []),
                                              "goalChecks": rules["raceOutlook"]},
                                             separators=(",", ":"), default=str) + "\n</rule_findings>\n\n"
            + _revision_block(revision) +
            "Review this athlete now, then call submit_review.")


def _validate_submission(inp):
    """Light schema check of submit_review's input. Returns an error string
    or None."""
    if not isinstance(inp, dict):
        return "input must be an object"
    v = inp.get("verdict")
    if not isinstance(v, dict) or v.get("status") not in VERDICTS or not isinstance(v.get("headline"), str):
        return "verdict.status must be one of " + ", ".join(VERDICTS) + " and verdict.headline a string"
    if not isinstance(inp.get("summary"), str):
        return "summary must be a string"
    for k in ("raceOutlook", "findings", "recommendations", "settingSuggestions", "scheduleChanges", "blockChanges",
              "questions"):
        if not isinstance(inp.get(k, []), list):
            return f"{k} must be an array"
    return None


def _clean_list(items, fields, enums=None, limit=12):
    out = []
    for it in items or []:
        if not isinstance(it, dict):
            continue
        row = {}
        for f in fields:
            v = it.get(f)
            if enums and f in enums and v not in enums[f]:
                v = enums[f][0] if f != "severity" else "info"
            row[f] = v if not isinstance(v, str) else v.strip()[:1500]
        out.append(row)
    return out[:limit]


def finish_agent_review(inp, digest, rules, store, stance, meta):
    """Turns submit_review's input into a stored review: enums checked,
    settings validated, race outlook joined with the race facts."""
    races = {str(r["id"]): r for r in digest["races"]}
    outlook = []
    seen = set()
    for o in inp.get("raceOutlook") or []:
        if not isinstance(o, dict) or str(o.get("raceId")) not in races:
            continue
        r = races[str(o["raceId"])]
        seen.add(str(r["id"]))
        rule = next((x for x in rules["raceOutlook"] if str(x["raceId"]) == str(r["id"])), {})
        feas = o.get("goalFeasibility")
        # The race's goal is a fact: "no_goal" for a race that has one (or a
        # verdict on a goal that doesn't exist) falls back to the rule check.
        if feas not in FEASIBILITY or (feas == "no_goal") != (not r.get("goalTime")):
            feas = rule.get("goalFeasibility") or ("no_goal" if not r.get("goalTime") else "insufficient_data")
        outlook.append({"raceId": r["id"], "name": r["name"], "date": r["date"], "daysOut": r["daysOut"],
                        "phase": r["phase"], "goalTime": r.get("goalTime"), "predicted": r.get("predicted"),
                        "assessment": o.get("assessment") if o.get("assessment") in ASSESSMENTS else "unknown",
                        "goalFeasibility": feas, "gapPct": rule.get("gapPct"),
                        "reasoning": str(o.get("reasoning") or "")[:2000]})
    for o in rules["raceOutlook"]:
        if str(o["raceId"]) not in seen:
            outlook.append(o)
    outlook.sort(key=lambda o: o["date"])
    keep = digest.get("keepAsPlanned")
    changes, dropped_changes = clean_schedule_changes(inp.get("scheduleChanges"), digest["_schedule"],
                                                      s2d(digest["today"]), "coach", keep)
    block_changes, dropped_block = clean_block_changes(inp.get("blockChanges"), digest["_schedule"],
                                                       digest.get("block"), s2d(digest["today"]), stance, "coach", keep)
    sugg, dropped = [], 0
    for s in inp.get("settingSuggestions") or []:
        v = validate_suggestion(s, store, "coach")
        if v:
            sugg.append(v)
        else:
            dropped += 1
    questions = []
    for q in _clean_list(inp.get("questions"), ("question", "why", "raceId", "kind"),
                         {"kind": ["text", "goal_time"]}, limit=3):
        if not q.get("question"):
            continue
        if q["kind"] == "goal_time" and str(q.get("raceId")) not in races:
            q["kind"] = "text"
        q["id"] = "q" + hashlib.sha1(q["question"].encode()).hexdigest()[:10]
        questions.append(q)
    asked = {str(q.get("raceId")) for q in questions if q["kind"] == "goal_time"}
    for q in rules["questions"]:
        if str(q["raceId"]) not in asked:
            questions.append(q)
    order = {"warn": 0, "watch": 1, "info": 2, "good": 3}
    findings = _clean_list(inp.get("findings"), ("area", "severity", "title", "detail"),
                           {"area": list(FINDING_AREAS), "severity": list(SEVERITIES)}, limit=14)
    findings.sort(key=lambda f: order.get(f["severity"], 2))
    recs = _clean_list(inp.get("recommendations"), ("priority", "horizon", "title", "detail"),
                       {"horizon": list(HORIZONS)}, limit=8)
    for r in recs:
        r["priority"] = int(min(3, max(1, fnum(r.get("priority"), 2) or 2)))
    recs.sort(key=lambda r: r["priority"])
    return {**_review_shell(stance, "agent"), **meta,
            "verdict": {"status": inp["verdict"]["status"], "headline": inp["verdict"]["headline"].strip()[:300]},
            "summary": inp["summary"].strip()[:4000],
            "raceOutlook": outlook, "findings": findings, "recommendations": recs,
            "settingSuggestions": sugg, "droppedSuggestions": dropped,
            "scheduleChanges": changes, "droppedScheduleChanges": dropped_changes,
            "blockChanges": block_changes, "droppedBlockChanges": dropped_block, "block": rules.get("block"),
            "questions": questions,
            "metrics": rules["metrics"], "rulesVerdict": rules["verdict"]}


def run_agent(digest, rules, store, stance, api_key, send=None, model=DEFAULT_MODEL, effort=DEFAULT_EFFORT,
              progress=None, revision=None):
    """The tool-use loop. `send(body) -> response dict` is injectable for
    tests (default: http_send with api_key). Returns the finished review."""
    stance = normalize_stance(stance)
    send = send or (lambda body: http_send(api_key, body))
    messages = [{"role": "user", "content": _user_message(digest, rules, stance, revision)}]
    tools = _tool_defs()
    usage = {"input_tokens": 0, "output_tokens": 0, "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0}
    served = set()
    bad_submits = 0
    for turn in range(MAX_TURNS):
        if progress:
            progress(f"thinking (step {turn + 1})")
        body = {
            "model": model, "max_tokens": MAX_TOKENS,
            "thinking": {"type": "adaptive"},
            "output_config": {"effort": effort},
            "system": SYSTEM_PROMPT,
            "tools": tools,
            "messages": messages,
            # Caches tools + system + the conversation so far: every turn of the
            # loop re-sends the same prefix.
            "cache_control": {"type": "ephemeral"},
            # On a safety-classifier refusal, the API re-runs on a fallback model.
            "fallbacks": "default",
        }
        resp = send(body)
        for k in usage:
            usage[k] += int((resp.get("usage") or {}).get(k) or 0)
        if resp.get("model"):
            served.add(resp["model"])
        stop = resp.get("stop_reason")
        content = resp.get("content") or []
        if stop == "refusal":
            raise CoachError("Claude declined to complete this review.")
        if stop == "max_tokens":
            raise CoachError("The review ran out of output room; try again.")
        messages.append({"role": "assistant", "content": content})
        calls = [b for b in content if isinstance(b, dict) and b.get("type") == "tool_use"]
        if not calls:
            if stop == "pause_turn":
                continue
            # Ended without submitting: ask once more for the tool call.
            messages.append({"role": "user", "content": "Please call submit_review with your full review now."})
            bad_submits += 1
            if bad_submits > 2:
                raise CoachError("Claude finished without submitting a review.")
            continue
        results = []
        submitted = None
        for c in calls:
            if c.get("name") == "submit_review":
                err = _validate_submission(c.get("input"))
                if err:
                    bad_submits += 1
                    results.append({"type": "tool_result", "tool_use_id": c["id"], "is_error": True,
                                    "content": f"Invalid review: {err}. Fix it and call submit_review again."})
                else:
                    submitted = c["input"]
                    results.append({"type": "tool_result", "tool_use_id": c["id"], "content": "Saved."})
                continue
            if progress:
                progress(f"looking at data ({c.get('name')})")
            try:
                out = run_tool(c.get("name"), c.get("input"), digest)
                results.append({"type": "tool_result", "tool_use_id": c["id"],
                                "content": json.dumps(out, separators=(",", ":"), default=str)})
            except Exception as e:  # a bad tool call goes back to Claude, not up
                results.append({"type": "tool_result", "tool_use_id": c["id"], "is_error": True, "content": str(e)})
        if submitted is not None:
            meta = {"model": ", ".join(sorted(served)) or model, "usage": usage, "turns": turn + 1}
            if revision and revision.get("feedback"):
                meta["revisionOf"] = (revision.get("previous") or {}).get("id")
                meta["revisionFeedback"] = str(revision["feedback"])[:1500]
            return finish_agent_review(submitted, digest, rules, store, stance, meta)
        if bad_submits > 2:
            raise CoachError("Claude's review didn't validate after several tries.")
        messages.append({"role": "user", "content": results})
    raise CoachError("The review took too many steps; try again.")


# ------------------------------------------------------------------ store keys

REVIEWS_KEY = "coach-reviews"
ANSWERS_KEY = "coach-answers"
APPLIED_KEY = "coach-schedule-applied"   # {change key: {"at", "reviewId"}}
MAX_APPLIED = 300


def add_review(store, review):
    reviews = [r for r in (store.get(REVIEWS_KEY) or []) if isinstance(r, dict)]
    store[REVIEWS_KEY] = [review] + reviews[:MAX_REVIEWS - 1]
    return store


def clean_answer(body):
    """{question, answer, raceId?} from the browser → a stored answer, or
    raises ValueError."""
    if not isinstance(body, dict):
        raise ValueError("expected an object")
    q = str(body.get("question") or "").strip()
    a = str(body.get("answer") or "").strip()
    if not q or not a:
        raise ValueError("question and answer are required")
    return {"id": f"a{int(time.time() * 1000)}", "question": q[:500], "answer": a[:2000],
            "raceId": body.get("raceId") or None,
            "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")}


def mark_applied(store, keys, review_id=None, undo=False):
    """Records (or, with undo, forgets) schedule changes the browser applied,
    so no device applies or offers them again."""
    applied = store.get(APPLIED_KEY) if isinstance(store.get(APPLIED_KEY), dict) else {}
    now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    for k in keys or []:
        if not isinstance(k, str) or not k:
            continue
        if undo:
            applied.pop(k, None)
        else:
            applied[k] = {"at": now, "reviewId": review_id}
    if len(applied) > MAX_APPLIED:
        applied = dict(sorted(applied.items(), key=lambda kv: kv[1].get("at") or "")[-MAX_APPLIED:])
    store[APPLIED_KEY] = applied
    return store


def add_answer(store, ans):
    answers = [a for a in (store.get(ANSWERS_KEY) or []) if isinstance(a, dict)]
    store[ANSWERS_KEY] = (answers + [ans])[-MAX_ANSWERS:]
    return store


# ------------------------------------------------------------------------ CLI

def main(argv=None):
    ap = argparse.ArgumentParser(description="Rule-based coach review of an app_store.json (no API calls).")
    ap.add_argument("--store", required=True)
    ap.add_argument("--stance", default=DEFAULT_STANCE, choices=STANCES)
    ap.add_argument("--fitness-cache", help="caches/intervals_cache.json (for CTL/ATL/HRV)")
    ap.add_argument("--plan", action="append", help="a plan file (configs/schedule_sources/*.json), repeatable")
    ap.add_argument("--digest", action="store_true", help="print the digest instead of the review")
    args = ap.parse_args(argv)
    with open(args.store) as f:
        store = json.load(f)
    fit = None
    if args.fitness_cache:
        with open(args.fitness_cache) as f:
            fit = (json.load(f) or {}).get("fitness_by_date")
    plans = []
    for path in args.plan or []:
        with open(path) as f:
            plans.append((path.rsplit("/", 1)[-1].rsplit(".", 1)[0], json.load(f)))
    digest = build_digest(store, fitness_by_date=fit, answers=store.get(ANSWERS_KEY), plans=plans)
    out = public_digest(digest) if args.digest else rules_review(digest, args.stance, store)
    print(json.dumps(out, indent=2, default=str))


if __name__ == "__main__":
    main()
