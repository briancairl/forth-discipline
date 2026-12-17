"""Fitness / fatigue / form from intervals.icu, imported and cached.

intervals.icu computes, per day, the athlete's fitness (CTL, 42-day
exponentially weighted training load), fatigue (ATL, 7-day) and form
(TSB = CTL - ATL), and returns them on the athlete's wellness records. This
module keeps a compact copy of those numbers per date inside
caches/intervals_cache.json (key "fitness_by_date"), so the dashboard's chart
can show months of history without asking intervals.icu again for days it
already has.

Unlike a finished activity, a past day's CTL/ATL can still change: a device
that syncs a workout late, or an edited load, makes intervals.icu recompute
every day after it. So the last FITNESS_LIVE_DAYS days are re-fetched on a
live sync (and ?refresh=true re-fetches the whole window); older days are
read from the cache. Pure logic only (no I/O): server.py passes in the cache
dict and a fetch function.
"""

import datetime

FITNESS_LIVE_DAYS = 7
# Bump when a cached point gains fields: a cache from another version is
# dropped and re-imported on the next sync (2: HRV / resting HR added).
FITNESS_CACHE_VERSION = 2
FITNESS_MAX_DAYS = 730
FITNESS_FIELDS = ("ctl", "atl", "rampRate", "ctlLoad", "atlLoad")
# Recovery numbers on the same wellness records (from a watch/strap synced
# to intervals.icu): the dashboard's HRV / resting HR chart uses them on days
# the manual recovery log has nothing for.
RECOVERY_FIELDS = ("hrv", "restingHR")


def _num(v):
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    return None


def wellness_date(w):
    d = (w or {}).get("id") or (w or {}).get("date")
    return d[:10] if isinstance(d, str) and len(d) >= 10 else None


def fitness_point(w):
    """The cached subset of one wellness record, or None when it carries
    neither fitness nor recovery numbers (a record holding only e.g. sleep)."""
    if not isinstance(w, dict):
        return None
    p = {k: _num(w.get(k)) for k in FITNESS_FIELDS + RECOVERY_FIELDS}
    p = {k: v for k, v in p.items() if v is not None}
    if not any(k in p for k in ("ctl", "atl") + RECOVERY_FIELDS):
        return None
    return p


def merge_wellness(cache, wellness, dates):
    """Write the fitness points of `wellness` (a list of intervals.icu
    wellness records) for `dates` into cache["fitness_by_date"]. A date in
    `dates` with no record is cached as None (asked, nothing there), so it
    isn't fetched again until it falls in the live window."""
    by_date = cache.setdefault("fitness_by_date", {})
    got = {}
    for w in wellness or []:
        d = wellness_date(w)
        if d:
            got[d] = fitness_point(w)
    for d in dates:
        by_date[d] = got.get(d)
    # Records outside the asked-for dates (intervals.icu returned more than
    # asked) are still good data: keep them, but never overwrite a real point
    # with a missing one.
    for d, p in got.items():
        if d not in dates and p is not None:
            by_date[d] = p
    return by_date


def date_range(oldest, newest):
    a = datetime.date.fromisoformat(oldest)
    b = datetime.date.fromisoformat(newest)
    out = []
    while a <= b:
        out.append(a.isoformat())
        a += datetime.timedelta(days=1)
    return out


def dates_to_fetch(requested, cache, today, live=True, refresh=False, live_days=FITNESS_LIVE_DAYS):
    """Which of `requested` (sorted ISO dates) need a request to intervals.icu.
    refresh: all of them. live: also the last `live_days` days up to today,
    even if cached. Otherwise only dates never fetched."""
    if refresh or cache.get("fitness_version") != FITNESS_CACHE_VERSION:
        return list(requested)
    by_date = cache.get("fitness_by_date", {})
    live_cutoff = (datetime.date.fromisoformat(today) - datetime.timedelta(days=live_days)).isoformat()
    return [d for d in requested if d not in by_date or (live and d >= live_cutoff)]


def sync_fitness(load_cache, update_cache, fetch_wellness, today, days, live=True, refresh=False):
    """Bring cache["fitness_by_date"] up to date for the `days` days ending
    `today` and return (series, fetched_count).

    load_cache() -> cache dict (a snapshot); update_cache(fn) applies
    fn(cache) to a fresh copy under the cache's lock, saves it and returns it;
    fetch_wellness(oldest, newest) -> [wellness records] is called at most
    once, outside any lock, for one range covering every date that needs it.
    series: {date, ctl, atl, form, rampRate, ctlLoad, atlLoad} for every
    requested date that has numbers, oldest first."""
    days = max(1, min(FITNESS_MAX_DAYS, int(days)))
    oldest = (datetime.date.fromisoformat(today) - datetime.timedelta(days=days - 1)).isoformat()
    requested = date_range(oldest, today)
    todo = dates_to_fetch(requested, load_cache(), today, live=live, refresh=refresh)
    if todo:
        wellness = fetch_wellness(min(todo), max(todo))
        # One request covers min..max, so every date in between is fresh too.
        span = date_range(min(todo), max(todo))

        def apply(c):
            if c.get("fitness_version") != FITNESS_CACHE_VERSION:
                c["fitness_by_date"] = {}
                c["fitness_version"] = FITNESS_CACHE_VERSION
            merge_wellness(c, wellness, span)
        cache = update_cache(apply)
    else:
        cache = load_cache()
    return series_for(cache, requested), len(todo)


def series_for(cache, dates):
    by_date = cache.get("fitness_by_date", {})
    out = []
    for d in dates:
        p = by_date.get(d)
        if not p:
            continue
        ctl, atl = p.get("ctl"), p.get("atl")
        row = {"date": d, "ctl": ctl, "atl": atl,
               "form": round(ctl - atl, 2) if ctl is not None and atl is not None else None}
        for k in ("rampRate", "ctlLoad", "atlLoad") + RECOVERY_FIELDS:
            row[k] = p.get(k)
        out.append(row)
    return out
