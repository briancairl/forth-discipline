(() => {
  const { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } = React;
  const {
    ComposedChart,
    Bar,
    Line,
    Cell,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ReferenceLine,
    ResponsiveContainer
  } = Recharts;
  const Papa = window.Papa;
  (function() {
    const realFetch = window.fetch.bind(window);
    let leaving = false;
    window.fetch = async (...args) => {
      const res = await realFetch(...args);
      if (res.status !== 401) return res;
      let flagged = false;
      try {
        flagged = !!(await res.clone().json()).signin;
      } catch {
      }
      if (!flagged) return res;
      if (!leaving) {
        leaving = true;
        window.location.assign("/signin?next=" + encodeURIComponent(window.location.pathname + window.location.search + window.location.hash));
      }
      return new Promise(() => {
      });
    };
  })();
  const ink = "var(--ink)";
  const panel = "var(--panel)";
  const panel2 = "var(--panel2)";
  const line = "var(--line)";
  const paper = "var(--paper)";
  const cyan = "var(--cyan)";
  const amber = "var(--amber)";
  const coral = "var(--coral)";
  const mint = "var(--mint)";
  const lavender = "var(--lavender)";
  const gold = "var(--gold)";
  const dim = "var(--dim)";
  const mono = "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
  const grotesk = "'Space Grotesk', system-ui, sans-serif";
  const body = "'Inter', system-ui, sans-serif";
  function fmt(n, d = 0) {
    if (n === null || n === void 0 || Number.isNaN(n)) return "\u2014";
    return n.toLocaleString(void 0, { maximumFractionDigits: d, minimumFractionDigits: d });
  }
  function toISODate(d) {
    return d.toISOString().slice(0, 10);
  }
  function toLocalISODate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function parseFlexibleDate(raw) {
    if (raw === null || raw === void 0) return null;
    let s = String(raw).trim();
    if (!s) return null;
    s = s.replace(/[T ]\d{1,2}:\d{2}(:\d{2})?(\s*[AaPp][Mm])?$/, "");
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) {
      const [, y, mo, d] = m;
      const dt = new Date(Number(y), Number(mo) - 1, Number(d));
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) {
      let [, mo, d, y] = m;
      if (y.length === 2) y = (Number(y) < 70 ? "20" : "19") + y;
      const dt = new Date(Number(y), Number(mo) - 1, Number(d));
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    const native = new Date(s);
    return Number.isNaN(native.getTime()) ? null : native;
  }
  function daysAgo(n) {
    const d = /* @__PURE__ */ new Date();
    d.setDate(d.getDate() - n);
    return d;
  }
  const KG_PER_LB = 0.45359237;
  const CM_PER_IN = 2.54;
  function kgToLb(kg) {
    return kg / KG_PER_LB;
  }
  function lbToKg(lb) {
    return lb * KG_PER_LB;
  }
  function cmToIn(cm) {
    return cm / CM_PER_IN;
  }
  function inToCm(inch) {
    return inch * CM_PER_IN;
  }
  function weightUnitLabel(units) {
    return units === "imperial" ? "lb" : "kg";
  }
  function heightUnitLabel(units) {
    return units === "imperial" ? "in" : "cm";
  }
  function kgToDisplay(kg, units) {
    return units === "imperial" ? kgToLb(kg) : kg;
  }
  function displayToKg(v, units) {
    return units === "imperial" ? lbToKg(v) : v;
  }
  function gPerKgToDisplay(g, units) {
    return units === "imperial" ? g * KG_PER_LB : g;
  }
  function displayToGPerKg(g, units) {
    return units === "imperial" ? g / KG_PER_LB : g;
  }
  function cmToDisplayLen(cm, units) {
    return units === "imperial" ? cmToIn(cm) : cm;
  }
  function displayToCm(v, units) {
    return units === "imperial" ? inToCm(v) : v;
  }
  function roundTo(n, decimals) {
    const f = 10 ** decimals;
    return Math.round(n * f) / f;
  }
  function useUnitInput(metricStr, units, toDisplay, toMetric, decimals = 1) {
    const [text, setText] = useState("");
    const lastSyncedRef = useRef({ metric: void 0, units: void 0 });
    useEffect(() => {
      if (metricStr === lastSyncedRef.current.metric && units === lastSyncedRef.current.units) return;
      lastSyncedRef.current = { metric: metricStr, units };
      const num = parseFloat(metricStr);
      setText(Number.isNaN(num) ? "" : String(roundTo(toDisplay(num, units), decimals)));
    }, [metricStr, units]);
    function onChange(e, onChangeMetric) {
      var _a;
      const raw = e.target.value;
      setText(raw);
      const num = parseFloat(raw);
      const metric = raw.trim() === "" ? "" : Number.isNaN(num) ? (_a = lastSyncedRef.current.metric) != null ? _a : "" : String(toMetric(num, units));
      lastSyncedRef.current = { metric, units };
      onChangeMetric(metric);
    }
    return [text, onChange];
  }
  async function fetchWithRetry(url, options, retries = 2, backoffMs = 300) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetch(url, options);
      } catch (e) {
        if (attempt >= retries) throw e;
        await new Promise((r) => setTimeout(r, backoffMs * (attempt + 1)));
        continue;
      }
      if (res.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, backoffMs * (attempt + 1)));
        continue;
      }
      return res;
    }
  }
  const TRAINING_RANGE_OPTIONS = [14, 21, 30, 60];
  const DEFAULT_TRAINING_RANGE_DAYS = 21;
  async function storageGet(key, fallback) {
    try {
      const res = await fetchWithRetry(`/api/store?key=${encodeURIComponent(key)}`);
      if (!res.ok) return fallback;
      const data = await res.json();
      return data.value !== null && data.value !== void 0 ? data.value : fallback;
    } catch (e) {
      console.error("storage get failed", key, e);
      return fallback;
    }
  }
  async function storageSet(key, value, params = null) {
    const extra = params ? Object.entries(params).filter(([, v]) => v != null && v !== "").map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("") : "";
    try {
      await fetchWithRetry(`/api/store?key=${encodeURIComponent(key)}${extra}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(value)
      });
    } catch (e) {
      console.error("storage set failed", key, e);
    }
  }
  async function apiSaveNutritionDay(date, manual) {
    const res = await fetchWithRetry(`/api/nutrition/day?date=${date}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manual })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Save failed (${res.status}).`);
    return data.entry;
  }
  async function apiDeleteNutritionDay(date) {
    const res = await fetchWithRetry(`/api/nutrition/day/delete?date=${date}`, { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Delete failed (${res.status}).`);
    }
  }
  async function apiSaveNutritionBulk(days) {
    const res = await fetchWithRetry("/api/nutrition/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ days })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Import failed (${res.status}).`);
    return data.count;
  }
  async function apiImportScheduleFile(filename, data) {
    const res = await fetchWithRetry("/api/schedule/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename, data })
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || `Import failed (${res.status}).`);
    return result;
  }
  async function apiSetScheduleMatchOverride(date, plannedKey, actualKey) {
    const body2 = { plannedKey };
    if (actualKey !== void 0) body2.actualKey = actualKey;
    const res = await fetchWithRetry(`/api/schedule/match-override?date=${date}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body2)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Save failed (${res.status}).`);
    return data;
  }
  async function apiSetActivityKcalOverride(activityKey, kcal) {
    const res = await fetchWithRetry("/api/activity/kcal-override", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activityKey, kcal })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Save failed (${res.status}).`);
    return data;
  }
  async function apiSaveWeightDay(date, kg) {
    const res = await fetchWithRetry(`/api/weight/day?date=${date}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kg })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Save failed (${res.status}).`);
    return data.kg;
  }
  async function apiSaveRecoveryDay(date, entry) {
    var _a, _b;
    const res = await fetchWithRetry(`/api/recovery/day?date=${date}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hrv: (_a = entry.hrv) != null ? _a : null, restingHr: (_b = entry.restingHr) != null ? _b : null })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Save failed (${res.status}).`);
    return data.entry;
  }
  async function apiDeleteRecoveryDay(date) {
    const res = await fetchWithRetry(`/api/recovery/day/delete?date=${date}`, { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Delete failed (${res.status}).`);
    }
  }
  async function apiDeleteWeightDay(date) {
    const res = await fetchWithRetry(`/api/weight/day/delete?date=${date}`, { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Delete failed (${res.status}).`);
    }
  }
  function normalizeNutritionEntry(raw) {
    var _a, _b;
    if (!raw) return { manual: null, macrosfirst: null };
    if (raw.manual !== void 0 || raw.macrosfirst !== void 0) {
      return { manual: (_a = raw.manual) != null ? _a : null, macrosfirst: (_b = raw.macrosfirst) != null ? _b : null };
    }
    return { manual: raw, macrosfirst: null };
  }
  function effectiveNutritionEntry(raw) {
    const n = normalizeNutritionEntry(raw);
    return n.macrosfirst || n.manual || null;
  }
  function calcBMR(sex, weightKg, heightCm, age) {
    if (!weightKg || !heightCm || !age) return null;
    const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
    return sex === "female" ? base - 161 : base + 5;
  }
  function activityKcal(act) {
    if (typeof act.calories === "number" && act.calories > 0) return act.calories;
    if (typeof act.icu_joules === "number" && act.icu_joules > 0) {
      const mechanicalKcal = act.icu_joules / 4184;
      return mechanicalKcal / 0.24;
    }
    return 0;
  }
  function stravaActivityKcal(act) {
    if (typeof act.calories === "number" && act.calories > 0) return act.calories;
    if (typeof act.kilojoules === "number") return act.kilojoules / 4.184 / 0.24;
    return 0;
  }
  function kcalOverrideFor(kcalOverrides, provider, act) {
    const ov = kcalOverrides && kcalOverrides[`${provider}-${act.id}`];
    return typeof ov === "number" && ov >= 0 ? ov : null;
  }
  function hrKcalEstimate(avgHr, durationMin, sex, weightKg, age) {
    if (!(avgHr >= 60 && avgHr <= 230) || !(durationMin > 0) || !(weightKg > 0) || !(age > 0)) return null;
    const kjPerMin = sex === "female" ? -20.4022 + 0.4472 * avgHr - 0.1263 * weightKg + 0.074 * age : -55.0969 + 0.6309 * avgHr + 0.1988 * weightKg + 0.2017 * age;
    const kcal = kjPerMin / 4.184 * durationMin;
    return kcal > 0 ? Math.round(kcal) : null;
  }
  function effectiveActivityKcal(provider, act, kcalOverrides) {
    const ov = kcalOverrideFor(kcalOverrides, provider, act);
    if (ov !== null) return ov;
    return provider === "strava" ? stravaActivityKcal(act) : activityKcal(act);
  }
  function intensityFactor(act) {
    if (typeof act.icu_intensity === "number") return act.icu_intensity;
    if (typeof act.icu_training_load === "number" && act.moving_time) {
      const hrs = act.moving_time / 3600;
      if (hrs <= 0) return 0.7;
      const loadPerHr = act.icu_training_load / hrs;
      return Math.min(1.3, loadPerHr / 80);
    }
    return 0.7;
  }
  function epocFactorFor(IF) {
    if (IF >= 0.85) return 0.12;
    if (IF >= 0.7) return 0.08;
    return 0.05;
  }
  function stravaIntensityFactor(act) {
    if (typeof act.suffer_score === "number" && act.moving_time) {
      const hrs = act.moving_time / 3600;
      if (hrs <= 0) return 0.7;
      const perHr = act.suffer_score / hrs;
      return Math.min(1.3, Math.max(0.3, perHr / 60));
    }
    return 0.7;
  }
  const FUEL_TIERS = [
    { tier: "rest", label: "Rest / light", maxMin: 20, carbLo: 3, carbHi: 5, proLo: 1.2, proHi: 1.4 },
    { tier: "moderate", label: "Moderate (~1h)", maxMin: 60, carbLo: 5, carbHi: 7, proLo: 1.4, proHi: 1.6 },
    { tier: "endurance", label: "Endurance (1\u20133h)", maxMin: 180, carbLo: 6, carbHi: 10, proLo: 1.6, proHi: 1.8 },
    { tier: "extreme", label: "High-volume (3h+)", maxMin: Infinity, carbLo: 8, carbHi: 12, proLo: 1.8, proHi: 2 }
  ];
  function classifyTrainingTier(durationMin) {
    return FUEL_TIERS.find((t) => durationMin < t.maxMin) || FUEL_TIERS[FUEL_TIERS.length - 1];
  }
  function intensityBlend(avgIF) {
    return Math.min(1, Math.max(0, (avgIF - 0.5) / (1.3 - 0.5)));
  }
  const RECREATIONAL_MIN_CARB_G_PER_KG = 3;
  const RECREATIONAL_REFERENCE_IF = 0.65;
  const RECREATIONAL_CARB_ANCHORS = [
    [0, 3],
    [15, 3.25],
    [30, 3.5],
    [45, 4],
    [60, 4.5],
    [75, 5],
    [90, 5.5],
    [120, 6.25],
    [180, 7.5],
    [240, 8.5],
    [300, 9.5],
    [360, 10]
  ];
  const RECREATIONAL_TIERS = [
    { tier: "rest", label: "Rest / very light", maxMin: 15, carbLo: 3, carbHi: 3.25 },
    { tier: "light", label: "Light (15\u201360 min)", maxMin: 60, carbLo: 3.25, carbHi: 4.5 },
    { tier: "moderate", label: "Moderate (1\u20132h)", maxMin: 120, carbLo: 4.5, carbHi: 6.25 },
    { tier: "long", label: "Long (2h+)", maxMin: Infinity, carbLo: 6.25, carbHi: 10 }
  ];
  function isRecreationalCarbs(profile) {
    return !!profile && profile.carbProfile === "recreational" && !profile.raceTrainingMode;
  }
  function recreationalLoadMin(durationMin, avgIF) {
    if (!(durationMin > 0)) return 0;
    return durationMin * (avgIF > 0 ? avgIF : RECREATIONAL_REFERENCE_IF) / RECREATIONAL_REFERENCE_IF;
  }
  function recreationalCarbGPerKg(loadMin) {
    const a = RECREATIONAL_CARB_ANCHORS;
    if (!(loadMin > 0)) return a[0][1];
    for (let i = 1; i < a.length; i++) {
      if (loadMin <= a[i][0]) {
        const [x0, y0] = a[i - 1], [x1, y1] = a[i];
        return y0 + (y1 - y0) * (loadMin - x0) / (x1 - x0);
      }
    }
    return a[a.length - 1][1];
  }
  function classifyRecreationalTier(loadMin) {
    return RECREATIONAL_TIERS.find((t) => loadMin < t.maxMin) || RECREATIONAL_TIERS[RECREATIONAL_TIERS.length - 1];
  }
  function carbTiersFor(profile) {
    return isRecreationalCarbs(profile) ? RECREATIONAL_TIERS : FUEL_TIERS;
  }
  const ZONES = [
    { n: 1, label: "Zone 1 \xB7 Recovery", hrPct: "<60% HRmax", met: 4, if: 0.55 },
    { n: 2, label: "Zone 2 \xB7 Aerobic", hrPct: "60\u201370% HRmax", met: 7, if: 0.65 },
    { n: 3, label: "Zone 3 \xB7 Tempo", hrPct: "70\u201380% HRmax", met: 9, if: 0.75 },
    { n: 4, label: "Zone 4 \xB7 Threshold", hrPct: "80\u201390% HRmax", met: 11.5, if: 0.85 },
    { n: 5, label: "Zone 5 \xB7 VO2max", hrPct: "90%+ HRmax", met: 14, if: 0.95 }
  ];
  const ACTIVITY_TYPES = ["Run", "Ride", "Swim", "Strength", "Other"];
  function normalizeActivityType(t) {
    return ACTIVITY_TYPES.includes(t) ? t : "Other";
  }
  const FORWARD_DAYS = 4;
  function estimatePlannedKcal(session, durationMin, weightKg, matchedRates) {
    const src = session.sourceActivity;
    if (src && src.durationMin > 0 && src.kcal > 0) {
      return src.kcal / src.durationMin * durationMin;
    }
    const learnedRate = matchedRates && matchedRates[`${session.activityType}_Z${session.zone}`];
    if (learnedRate > 0) return learnedRate * durationMin;
    const z = ZONES[session.zone - 1];
    if (!z || !weightKg) return 0;
    return z.met * weightKg * (durationMin / 60);
  }
  function mapToActivityType(rawType) {
    const t = (rawType || "").toLowerCase();
    if (t.includes("run") || t.includes("hike") || t.includes("walk")) return "Run";
    if (t.includes("ride") || t.includes("bike") || t.includes("cycl")) return "Ride";
    if (t.includes("swim")) return "Swim";
    if (t.includes("weight") || t.includes("strength") || t.includes("workout")) return "Strength";
    return "Other";
  }
  function nearestZone(IF) {
    let best = ZONES[0], bestDiff = Infinity;
    for (const z of ZONES) {
      const diff = Math.abs(z.if - IF);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = z;
      }
    }
    return best.n;
  }
  const ACTIVITY_LIBRARY_DAYS = 180;
  function localStartSec(startDateLocal) {
    const m = /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(startDateLocal || "");
    return m ? +m[1] * 3600 + +m[2] * 60 + +(m[3] || 0) : null;
  }
  function getActivityLibrary(stravaData, intervalsData, kcalOverrides) {
    const byDateStrava = {};
    for (const a of stravaData.activities) {
      const d = (a.start_date_local || "").slice(0, 10);
      if (!d) continue;
      (byDateStrava[d] || (byDateStrava[d] = [])).push(a);
    }
    const byDateIntervals = {};
    for (const a of intervalsData.activities) {
      const d = (a.start_date_local || a.start_date || "").slice(0, 10);
      if (!d) continue;
      (byDateIntervals[d] || (byDateIntervals[d] = [])).push(a);
    }
    const cutoff = toISODate(daysAgo(ACTIVITY_LIBRARY_DAYS));
    const dates = new Set([...Object.keys(byDateStrava), ...Object.keys(byDateIntervals)].filter((d) => d >= cutoff));
    const out = [];
    for (const d of dates) {
      const stravaActs = byDateStrava[d] || [];
      const acts = stravaActs.length ? stravaActs.map((a) => ({ provider: "strava", raw: a })) : (byDateIntervals[d] || []).map((a) => ({ provider: "intervals", raw: a }));
      for (const { provider, raw: a } of acts) {
        const deviceKcal = provider === "strava" ? stravaActivityKcal(a) : activityKcal(a);
        const override = kcalOverrideFor(kcalOverrides, provider, a);
        const kcal = override !== null ? override : deviceKcal;
        const durationMin = Math.round((a.moving_time || 0) / 60);
        if (!durationMin || !kcal && override === null) continue;
        const IF = provider === "strava" ? stravaIntensityFactor(a) : intensityFactor(a);
        out.push({
          key: `${provider}-${a.id}`,
          provider,
          date: d,
          name: a.name || a.type || "Activity",
          rawType: a.type,
          activityType: mapToActivityType(a.type),
          durationMin,
          startTime: /^\d{2}:\d{2}/.test((a.start_date_local || "").slice(11, 16)) ? a.start_date_local.slice(11, 16) : null,
          // Wall-clock span (seconds since local midnight + elapsed incl. pauses),
          // so matchDayActivities can tell a workout split into back-to-back
          // recordings apart from two separate sessions. Strava entries cached
          // before elapsed_time was stored fall back to moving_time.
          startSec: localStartSec(a.start_date_local),
          elapsedSec: a.elapsed_time || a.moving_time || 0,
          elapsedKnown: !!a.elapsed_time,
          kcal: Math.round(kcal),
          kcalOverridden: override !== null,
          deviceKcal: Math.round(deviceKcal),
          avgHr: typeof a.average_heartrate === "number" && a.average_heartrate > 0 ? a.average_heartrate : null,
          intensityFactor: IF,
          zone: nearestZone(IF)
        });
      }
    }
    out.sort((a, b) => a.date < b.date ? 1 : -1);
    return out;
  }
  function isPreloadWorthy(session, recreational = false) {
    return session.durationMin >= 90 || !recreational && session.zone >= 4;
  }
  function getScheduledSessionsForDate(schedule, dateStr) {
    const weekday = (/* @__PURE__ */ new Date(dateStr + "T00:00:00")).getDay();
    return schedule.filter((s) => {
      if (s.kind === "race") return false;
      if (s.kind === "single") return s.date === dateStr;
      if (!s.daysOfWeek.includes(weekday)) return false;
      if (dateStr < s.startDate) return false;
      if (s.endDate && dateStr > s.endDate) return false;
      if (Array.isArray(s.skipDates) && s.skipDates.includes(dateStr)) return false;
      return true;
    });
  }
  function getRaces(schedule) {
    return schedule.filter((s) => s.kind === "race");
  }
  function weekdayOfKey(key) {
    return (/* @__PURE__ */ new Date(`${key}T12:00:00Z`)).getUTCDay();
  }
  function weekStartKey(key, weekStart = 0) {
    return shiftDateKey(key, -((weekdayOfKey(key) - weekStart + 7) % 7));
  }
  function getWeekStart(profile) {
    return profile && profile.weekStart === 1 ? 1 : 0;
  }
  function weekdayOrder(weekStart) {
    return [0, 1, 2, 3, 4, 5, 6].map((i) => (i + weekStart) % 7);
  }
  let scheduleIdSeq = 0;
  function newScheduleId() {
    scheduleIdSeq = (scheduleIdSeq + 1) % 1e6;
    return `${Date.now()}-${scheduleIdSeq}-${Math.random().toString(36).slice(2, 8)}`;
  }
  function plannedOccurrence(s, date) {
    return {
      key: `${s.id}@${date}`,
      id: s.id,
      date,
      recurring: s.kind !== "single",
      activityType: s.activityType,
      zone: s.zone,
      durationMin: s.durationMin || 0,
      startTime: s.startTime || null,
      notes: s.notes || "",
      source: s.source || null,
      entry: s
    };
  }
  function expandPlannedOccurrences(schedule, fromKey, toKey) {
    const out = [];
    for (const s of schedule) {
      if (s.kind === "race") continue;
      if (s.kind === "single") {
        if (s.date >= fromKey && s.date <= toKey) out.push(plannedOccurrence(s, s.date));
        continue;
      }
      if (!Array.isArray(s.daysOfWeek) || !s.startDate) continue;
      const start = s.startDate > fromKey ? s.startDate : fromKey;
      const end = s.endDate && s.endDate < toKey ? s.endDate : toKey;
      for (let k = start; k <= end; k = shiftDateKey(k, 1)) {
        if (!s.daysOfWeek.includes(weekdayOfKey(k))) continue;
        if (Array.isArray(s.skipDates) && s.skipDates.includes(k)) continue;
        out.push(plannedOccurrence(s, k));
      }
    }
    out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    return out;
  }
  function actualOccurrences(activityLibrary, fromKey, toKey) {
    return activityLibrary.filter((a) => a.date >= fromKey && a.date <= toKey).map((a) => ({
      key: a.key,
      date: a.date,
      actual: true,
      activityType: a.activityType,
      zone: a.zone,
      durationMin: a.durationMin,
      startTime: a.startTime || null,
      notes: a.name,
      activity: a
    })).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  }
  function quantizeMinutes(min, step, mode = "nearest") {
    if (!step) return min;
    const f = mode === "up" ? Math.ceil : mode === "down" ? Math.floor : Math.round;
    return Math.max(step, f(min / step) * step);
  }
  function detachFromSource(s) {
    if (!s.source) return s;
    const { source, ...rest } = s;
    return { ...rest, editedFrom: source };
  }
  function singleFromOccurrence(o, date, durationMin) {
    const e = {
      id: newScheduleId(),
      kind: "single",
      activityType: o.activityType,
      zone: o.zone,
      durationMin,
      date,
      notes: o.notes || ""
    };
    if (o.startTime) e.startTime = o.startTime;
    if (o.actual) {
      const a = o.activity;
      e.sourceActivity = { key: a.key, date: a.date, name: a.name, durationMin: a.durationMin, kcal: a.kcal, intensityFactor: a.intensityFactor };
    } else if (o.entry) {
      if (o.entry.sourceActivity) e.sourceActivity = o.entry.sourceActivity;
      if (o.entry.fuel) e.fuel = o.entry.fuel;
      if (o.entry.key === true) e.key = true;
      e.linkId = sessionLinkId(o.entry);
      if (o.entry.followsId) e.followsId = o.entry.followsId;
      if (o.entry.stackOnActuals === true) e.stackOnActuals = true;
    }
    return e;
  }
  function addSkipDates(s, dates) {
    return { ...s, skipDates: Array.from(/* @__PURE__ */ new Set([...s.skipDates || [], ...dates])).sort() };
  }
  function designerDelete(schedule, occs) {
    const singles = /* @__PURE__ */ new Set();
    const skips = /* @__PURE__ */ new Map();
    for (const o of occs) {
      if (o.actual) continue;
      if (o.recurring) (skips.get(o.id) || skips.set(o.id, []).get(o.id)).push(o.date);
      else singles.add(o.id);
    }
    return schedule.filter((s) => s.kind === "race" || !singles.has(s.id)).map((s) => s.kind !== "race" && skips.has(s.id) ? addSkipDates(s, skips.get(s.id)) : s);
  }
  function designerShift(schedule, occs, days, victims = []) {
    const base = victims.length ? designerDelete(schedule, victims) : schedule;
    const moved = /* @__PURE__ */ new Map();
    const skips = /* @__PURE__ */ new Map();
    const added = [];
    for (const o of occs) {
      if (o.actual) continue;
      const to = shiftDateKey(o.date, days);
      if (o.recurring) {
        (skips.get(o.id) || skips.set(o.id, []).get(o.id)).push(o.date);
        added.push(singleFromOccurrence(o, to, o.durationMin));
      } else moved.set(o.id, to);
    }
    const out = base.map((s) => {
      if (s.kind === "race") return s;
      if (moved.has(s.id)) return { ...detachFromSource(s), date: moved.get(s.id) };
      if (skips.has(s.id)) return addSkipDates(s, skips.get(s.id));
      return s;
    });
    return out.concat(added);
  }
  function designerAdjust(schedule, occs, fn) {
    const singles = /* @__PURE__ */ new Map();
    const skips = /* @__PURE__ */ new Map();
    const added = [];
    for (const o of occs) {
      if (o.actual) continue;
      const next = Math.max(0, Math.round(fn(o.durationMin, o)));
      if (next === o.durationMin) continue;
      if (o.recurring) {
        (skips.get(o.id) || skips.set(o.id, []).get(o.id)).push(o.date);
        added.push(singleFromOccurrence(o, o.date, next));
      } else singles.set(o.id, next);
    }
    const out = schedule.map((s) => {
      if (s.kind === "race") return s;
      if (singles.has(s.id)) return { ...detachFromSource(s), durationMin: singles.get(s.id) };
      if (skips.has(s.id)) return addSkipDates(s, skips.get(s.id));
      return s;
    });
    return { schedule: out.concat(added), changed: singles.size + added.length };
  }
  function designerCopyPlan(occs, {
    targetStart,
    placeOf,
    blockDays,
    reps,
    scalePct,
    progressPct,
    typeScalePct = null,
    typeProgressPct = null
  }) {
    var _a;
    const out = [];
    for (let r = 0; r < reps; r++) {
      for (const o of occs) {
        const type = normalizeActivityType(o.activityType);
        const typePct = typeScalePct ? (_a = typeScalePct[type]) != null ? _a : 100 : 100;
        const prog = typeProgressPct && typeProgressPct[type] != null ? typeProgressPct[type] : progressPct;
        const factor = scalePct / 100 * (typePct / 100) * Math.pow(1 + prog / 100, r);
        const dur = Math.round(o.durationMin * factor);
        if (dur <= 0) continue;
        out.push({ occ: o, date: shiftDateKey(targetStart, placeOf(o) + r * blockDays), durationMin: dur, rep: r });
      }
    }
    return out;
  }
  function capDayDurations(items, limits, quantStep = 0) {
    const out = items.map((it) => it.durationMin);
    if (!limits) return out;
    const typeOf = (it) => {
      var _a;
      return normalizeActivityType((_a = it.activityType) != null ? _a : it.occ && it.occ.activityType);
    };
    const shrink = (idxs, max) => {
      const total = idxs.reduce((s, i) => s + out[i], 0);
      if (!(max > 0) || total <= max) return;
      const f = max / total;
      for (const i of idxs) {
        const d = out[i] * f;
        const q = quantStep ? Math.floor(d / quantStep) * quantStep : 0;
        out[i] = q > 0 ? q : Math.max(1, Math.floor(d));
      }
    };
    const byDate = /* @__PURE__ */ new Map();
    items.forEach((it, i) => (byDate.get(it.date) || byDate.set(it.date, []).get(it.date)).push(i));
    for (const [date, idxs] of byDate) {
      const lim = limits.dates && Object.prototype.hasOwnProperty.call(limits.dates, date) ? limits.dates[date] : (limits.weekly || {})[weekdayOfKey(date)];
      if (!lim) continue;
      for (const t of ACTIVITY_TYPES) if (lim[t]) shrink(idxs.filter((i) => typeOf(items[i]) === t), lim[t]);
      if (lim.all) shrink(idxs, lim.all);
    }
    return out;
  }
  const DAY_LIMIT_KEYS = ["all", ...ACTIVITY_TYPES];
  function dayLimitsRawFor(raw, d) {
    const v = raw && raw[d];
    return v && typeof v === "object" ? v : v != null && v !== "" ? { all: v } : {};
  }
  function parseLimitRow(row) {
    const lim = {};
    for (const k of DAY_LIMIT_KEYS) {
      const h = parseFloat(row && row[k]);
      if (h > 0) lim[k] = Math.round(h * 60);
    }
    return lim;
  }
  function getDayLimitsMin(profile) {
    const raw = profile && profile.designerDayLimits || {};
    const weekly = {};
    for (let d = 0; d < 7; d++) {
      const lim = parseLimitRow(dayLimitsRawFor(raw, d));
      if (Object.keys(lim).length) weekly[d] = lim;
    }
    const dates = {};
    for (const [date, row] of Object.entries(profile && profile.designerDateLimits || {})) dates[date] = parseLimitRow(row);
    const any = Object.keys(weekly).length || Object.values(dates).some((l) => Object.keys(l).length);
    return any ? { weekly, dates } : null;
  }
  function fmtLimitRow(lim) {
    const types = ACTIVITY_TYPES.filter((t) => lim[t]).map((t) => `${t} ${fmtHours(lim[t])}`).join(", ");
    if (!lim.all && !types) return "no limit";
    return `${lim.all ? fmtHours(lim.all) : ""}${lim.all && types ? ` (${types})` : types}`;
  }
  function fmtDayLimits(limits, weekStart = 0) {
    if (!limits) return "";
    const weekly = limits.weekly || {};
    const parts = weekdayOrder(weekStart).filter((d) => weekly[d]).map((d) => `${WEEKDAY_LABELS[d]} ${fmtLimitRow(weekly[d])}`);
    const n = Object.keys(limits.dates || {}).length;
    if (n) parts.push(`${n} date override${n === 1 ? "" : "s"}`);
    return parts.join(" \xB7 ");
  }
  function finishPlan(plan, { quantStep = 0, quantMode = "nearest", dayLimits = null } = {}) {
    let out = quantStep ? plan.map((p) => ({ ...p, durationMin: quantizeMinutes(p.durationMin, quantStep, quantMode) })) : plan;
    if (dayLimits) {
      const capped = capDayDurations(out, dayLimits, quantStep);
      out = out.map((p, i) => capped[i] === p.durationMin ? p : { ...p, durationMin: capped[i], capped: true });
    }
    return out;
  }
  function raceBuildFrame(startWeek, raceDate, weekStart, cycleLen, taperWeeks, tail = 0) {
    const raceWeek = weekStartKey(raceDate, weekStart);
    const avail = Math.round(daysBetweenKeys(startWeek, shiftDateKey(raceWeek, -7 * (taperWeeks + 1))) / 7);
    if (avail < 0) return null;
    const t = Math.max(0, Math.min(tail, cycleLen - 1));
    const cycles = Math.floor((avail + t) / cycleLen);
    if (!cycles) return { raceWeek, cycles, lead: avail, truncate: 0 };
    return { raceWeek, cycles, lead: avail + t - cycles * cycleLen, truncate: t };
  }
  function raceBuildPush(weeks, startWeek) {
    return (w) => weeks.push({ wk: shiftDateKey(startWeek, 7 * weeks.length), src: 0, ...w });
  }
  function pushTaper(push, taperWeeks, src) {
    for (let i = 1; i <= taperWeeks; i++) push({ phase: "taper", taper: i, src, label: i === taperWeeks ? "Race week" : `Taper ${i}` });
  }
  function periodizedWeeks({ startWeek, raceDate, weekStart = 0, up = 3, down = 1, taperWeeks = 3 }) {
    const frame = raceBuildFrame(startWeek, raceDate, weekStart, Math.max(1, up + down), taperWeeks, down);
    if (!frame) return null;
    const weeks = [];
    const push = raceBuildPush(weeks, startWeek);
    for (let i = 0; i < frame.lead; i++) push({ phase: "lead", label: `Lead-in ${i + 1}` });
    for (let c = 0; c < frame.cycles; c++) {
      const last = c === frame.cycles - 1;
      const span = [0, up + down - 1 - (last ? frame.truncate : 0)];
      for (let k = 0; k < up; k++) push({ phase: "build", cycle: c, step: k, n: c, pos: k, span, label: `Cycle ${c + 1} \xB7 build ${k + 1}` });
      for (let k = 0; k < down - (last ? frame.truncate : 0); k++) {
        push({ phase: "recovery", cycle: c, n: c, pos: up + k, span, label: `Cycle ${c + 1} \xB7 recovery${down > 1 ? ` ${k + 1}` : ""}` });
      }
    }
    push({ phase: "recovery", peakBlock: true, cycle: Math.max(0, frame.cycles - 1), label: "Peak block \xB7 recovery" });
    push({ phase: "peak", peakBlock: true, cycle: frame.cycles, step: Math.max(0, up - 1), label: "Peak block \xB7 peak week" });
    pushTaper(push, taperWeeks, 0);
    return { weeks, ...frame };
  }
  function baseCycleOrder(cycleLen, downSet) {
    const ids = Array.from({ length: cycleLen }, (_, i) => i);
    if (!downSet || !downSet.size || downSet.size >= cycleLen) return ids;
    let end = -1;
    for (let e = 0; e < cycleLen; e++) if (downSet.has(e) && !downSet.has((e + 1) % cycleLen)) end = e;
    return ids.map((i) => (end + 1 + i) % cycleLen);
  }
  function baseCycleWeeks({ startWeek, raceDate, weekStart = 0, cycleLen, order = null, downSet = null, peakSrc = 0, taperWeeks = 3 }) {
    const seq = order || Array.from({ length: cycleLen }, (_, i) => i);
    const isDown = (src) => !!(downSet && downSet.has(src));
    let tail = 0;
    while (tail < seq.length && isDown(seq[seq.length - 1 - tail])) tail++;
    const frame = raceBuildFrame(startWeek, raceDate, weekStart, Math.max(1, cycleLen), taperWeeks, tail);
    if (!frame) return null;
    const tick = (src) => isDown(src) ? "R" : String(src + 1);
    const name = (src) => `base week ${src + 1}${isDown(src) ? ", recovery" : ""}`;
    const weeks = [];
    const push = raceBuildPush(weeks, startWeek);
    const leadSpan = [cycleLen - frame.lead, cycleLen - 1];
    for (let i = 0; i < frame.lead; i++) {
      const src = seq[cycleLen - frame.lead + i];
      push({
        phase: "lead",
        src,
        down: isDown(src),
        tick: tick(src),
        n: -1,
        pos: cycleLen - frame.lead + i,
        span: leadSpan,
        label: `Lead-in (${name(src)})`
      });
    }
    for (let c = 0; c < frame.cycles; c++) {
      const weeksIn = cycleLen - (c === frame.cycles - 1 ? frame.truncate : 0);
      const span = [0, weeksIn - 1];
      seq.slice(0, weeksIn).forEach((src, k) => push({
        phase: "cycle",
        cycle: c,
        src,
        down: isDown(src),
        tick: tick(src),
        n: c,
        pos: k,
        span,
        label: `Cycle ${c + 1} \xB7 week ${k + 1} (${name(src)})`
      }));
    }
    const lastCycle = Math.max(0, frame.cycles - 1);
    const downSrc = tail ? seq[seq.length - 1] : [...seq].reverse().find(isDown);
    if (downSrc !== void 0) {
      push({ phase: "cycle", peakBlock: true, cycle: lastCycle, src: downSrc, down: true, tick: "R", label: `Peak block \xB7 recovery (${name(downSrc)})` });
    } else {
      push({ phase: "recovery", peakBlock: true, cycle: lastCycle, src: peakSrc, tick: "R", label: `Peak block \xB7 recovery (base week ${peakSrc + 1} at Recovery %)` });
    }
    push({ phase: "peak", peakBlock: true, cycle: frame.cycles, step: 0, src: peakSrc, label: `Peak block \xB7 peak week (base week ${peakSrc + 1})` });
    pushTaper(push, taperWeeks, peakSrc);
    return { weeks, ...frame };
  }
  function raceBuildPlan(occs, {
    weeks,
    weekOf = () => 0,
    dayOf,
    raceDate,
    progressKeys = /* @__PURE__ */ new Set(),
    buildPct = 10,
    growthPct = 5,
    typeGrowthPct = null,
    typeScalePct = null,
    downPct = 65,
    peakPct = 100,
    raceWeekPct = 50
  }) {
    const taperWeeks = weeks.filter((w) => w.phase === "taper").length;
    const peakWeek = weeks.find((w) => w.phase === "peak");
    const out = [];
    weeks.forEach((w, i) => {
      var _a;
      for (const o of occs) {
        if (weekOf(o) !== w.src) continue;
        const date = shiftDateKey(w.wk, dayOf(o));
        if (date >= raceDate) continue;
        const t = normalizeActivityType(o.activityType);
        const g = 1 + (typeGrowthPct && typeGrowthPct[t] != null ? typeGrowthPct[t] : growthPct) / 100;
        const build = (step) => progressKeys.has(o.key) ? Math.pow(1 + buildPct / 100, step) : 1;
        const base = typeScalePct ? ((_a = typeScalePct[t]) != null ? _a : 100) / 100 : 1;
        let f;
        if (w.phase === "lead") f = 1;
        else if (w.phase === "build") f = Math.pow(g, w.cycle) * build(w.step);
        else if (w.phase === "cycle") f = Math.pow(g, w.cycle);
        else if (w.phase === "recovery") f = Math.pow(g, w.cycle) * downPct / 100;
        else {
          const peak = Math.pow(g, peakWeek.cycle) * build(peakWeek.step) * peakPct / 100;
          f = w.phase === "peak" ? peak : peak * (100 - (100 - raceWeekPct) * w.taper / taperWeeks) / 100;
        }
        const dur = Math.round(o.durationMin * base * f);
        if (dur > 0) out.push({ occ: o, date, durationMin: dur, rep: i, phase: w.phase });
      }
    });
    return out;
  }
  function weeksToRanges(weekKeys) {
    const sorted = Array.from(new Set(weekKeys)).sort();
    const out = [];
    for (const wk of sorted) {
      const last = out[out.length - 1];
      if (last && shiftDateKey(last.to, 1) === wk) last.to = shiftDateKey(wk, 6);
      else out.push({ from: wk, to: shiftDateKey(wk, 6) });
    }
    return out;
  }
  function designerCopy(schedule, plan, targetFrom, targetTo, replace) {
    const base = replace ? designerDelete(schedule, expandPlannedOccurrences(schedule, targetFrom, targetTo)) : schedule;
    return base.concat(plan.map((p) => {
      const e = singleFromOccurrence(p.occ, p.date, p.durationMin);
      if (p.block) e.block = p.block;
      return e;
    }));
  }
  function newBlockPlanId() {
    return `build-${newScheduleId()}`;
  }
  function blockTagFor(week, plan, slot, q, len) {
    const tag = { plan, phase: week.phase, slot, q: q || 0 };
    if (Number.isInteger(week.n)) Object.assign(tag, { n: week.n, pos: week.pos, len, span: week.span });
    return tag;
  }
  function blockOf(s) {
    return s && s.kind === "single" && s.block && s.block.plan && Number.isInteger(s.block.n) ? s.block : null;
  }
  function blockName(n) {
    return n < 0 ? "Lead-in block" : `Block ${n + 1}`;
  }
  function blockWeekMap(schedule, ws) {
    const votes = /* @__PURE__ */ new Map();
    for (const s of schedule) {
      const b = blockOf(s);
      if (!b) continue;
      const wk = weekStartKey(s.date, ws);
      const m = votes.get(wk) || votes.set(wk, /* @__PURE__ */ new Map()).get(wk);
      const k = `${b.plan}|${b.n}|${b.pos}`;
      const v = m.get(k) || m.set(k, { b, count: 0 }).get(k);
      v.count++;
    }
    const out = /* @__PURE__ */ new Map();
    for (const [wk, m] of votes) {
      let best = null;
      for (const v of m.values()) if (!best || v.count > best.count) best = v;
      out.set(wk, { plan: best.b.plan, n: best.b.n, pos: best.b.pos, len: best.b.len, phase: best.b.phase });
    }
    return out;
  }
  function blockStartIn(weekMap, plan, n) {
    for (const [wk, w] of weekMap) if (w.plan === plan && w.n === n) return shiftDateKey(wk, -7 * w.pos);
    return null;
  }
  function planBlocks(schedule, plan, ws) {
    const byN = /* @__PURE__ */ new Map();
    for (const s of schedule) {
      const b = blockOf(s);
      if (b && b.plan === plan && !byN.has(b.n)) byN.set(b.n, { n: b.n, span: b.span || [0, (b.len || 1) - 1] });
    }
    const map = blockWeekMap(schedule, ws);
    return Array.from(byN.values()).map((t) => ({ ...t, start: blockStartIn(map, plan, t.n) })).filter((t) => t.start).sort((a, b) => a.n - b.n);
  }
  function findBlockEdit(before, after, ws) {
    if (before === after) return null;
    const beforeById = new Map(before.map((s) => [s.id, s]));
    const afterIds = new Set(after.map((s) => s.id));
    const changed = [];
    for (const s of after) {
      const o = beforeById.get(s.id);
      if (!o) changed.push(s);
      else if (o !== s && JSON.stringify(o) !== JSON.stringify(s)) changed.push(o, s);
    }
    for (const o of before) if (!afterIds.has(o.id)) changed.push(o);
    if (!changed.length) return null;
    const mapB = blockWeekMap(before, ws), mapA = blockWeekMap(after, ws);
    let hit = null;
    for (const e of changed) {
      if (e.kind !== "single" || !e.date) continue;
      const wk = weekStartKey(e.date, ws);
      const w = mapB.get(wk) || mapA.get(wk);
      if (!w) continue;
      if (hit && (hit.plan !== w.plan || hit.n !== w.n)) return null;
      if (!hit) hit = { plan: w.plan, n: w.n, len: w.len, positions: /* @__PURE__ */ new Set() };
      hit.positions.add(w.pos);
    }
    return hit && { ...hit, positions: Array.from(hit.positions).sort((a, b) => a - b) };
  }
  function propagateBlockEdit(before, after, edit, targets, { ws = 0, dayLimits = null } = {}) {
    var _a, _b;
    const { plan, n } = edit;
    const none = { schedule: after, targets: [] };
    const inBlock = (s, nn) => {
      const b = blockOf(s);
      return !!b && b.plan === plan && b.n === nn;
    };
    const srcBefore = before.filter((s) => inBlock(s, n));
    const srcBeforeById = new Map(srcBefore.map((s) => [s.id, s]));
    const beforeIds = new Set(before.map((s) => s.id));
    const planTags = before.concat(after).map((s) => blockOf(s)).filter((b) => b && b.plan === plan);
    const proto = planTags.find((b) => b.n === n) || planTags[0];
    if (!proto) return none;
    const len = proto.len || 1, q = proto.q || 0;
    let nextSlot = 1 + planTags.reduce((m, b) => Number.isInteger(b.slot) && b.slot > m ? b.slot : m, -1);
    const phaseAt = (nn, p) => {
      let any = null;
      for (const b of planTags) if (b.pos === p) {
        if (b.n === nn) return b.phase;
        any = any || b.phase;
      }
      return any || proto.phase;
    };
    const spanOf = (nn) => {
      const b = planTags.find((t) => t.n === nn && t.span);
      return b ? b.span : [0, len - 1];
    };
    const tagFor = (nn, p, slot) => ({ plan, phase: phaseAt(nn, p), slot, q, n: nn, pos: p, len, span: spanOf(nn) });
    const mapB = blockWeekMap(before, ws), mapA = blockWeekMap(after, ws);
    const srcStart = blockStartIn(mapB, plan, n) || blockStartIn(mapA, plan, n);
    if (!srcStart) return none;
    const retag = /* @__PURE__ */ new Map();
    const arrangement = /* @__PURE__ */ new Map();
    const memberIds = /* @__PURE__ */ new Set();
    for (const p of edit.positions) {
      const sw = shiftDateKey(srcStart, 7 * p), end = shiftDateKey(sw, 6);
      const list = [];
      for (const s of after) {
        if (s.kind !== "single" || s.date < sw || s.date > end) continue;
        const b = blockOf(s);
        const was = srcBeforeById.get(s.id);
        const mine = b && b.plan === plan && b.n === n;
        if (!mine && !was && (beforeIds.has(s.id) || b)) continue;
        const slot = mine && Number.isInteger(b.slot) ? b.slot : was && Number.isInteger(was.block.slot) ? was.block.slot : nextSlot++;
        list.push({ s, slot, off: daysBetweenKeys(sw, s.date) });
        memberIds.add(s.id);
        const tag = tagFor(n, p, slot);
        if (JSON.stringify(s.block) !== JSON.stringify(tag)) retag.set(s.id, { ...s, block: tag });
      }
      arrangement.set(p, list);
    }
    for (const s of after) {
      if (inBlock(s, n) && edit.positions.includes(s.block.pos) && !memberIds.has(s.id)) {
        const { block, ...rest } = s;
        retag.set(s.id, rest);
      }
    }
    const total = (list) => list.reduce((a, s) => a + (s.durationMin || 0), 0);
    const typeOf = (s) => normalizeActivityType(s.activityType);
    const ratio = (num, den) => num > 0 && den > 0 ? num / den : null;
    const slotMinutes = (list) => {
      const m = /* @__PURE__ */ new Map();
      for (const s of list) m.set(s.block.slot, (m.get(s.block.slot) || 0) + (s.durationMin || 0));
      return m;
    };
    const srcSlotMin = slotMinutes(srcBefore);
    const removeIds = /* @__PURE__ */ new Set();
    const added = [];
    const stats = [];
    for (const tn of targets) {
      if (tn === n) continue;
      const tCur = after.filter((s) => inBlock(s, tn));
      const tStart = blockStartIn(mapA, plan, tn) || shiftDateKey(srcStart, 7 * len * (tn - n));
      const span = spanOf(tn);
      const tSlotMin = slotMinutes(tCur);
      const stat = { n: tn, beforeMin: 0, afterMin: 0, sessions: 0 };
      for (const p of edit.positions) {
        if (p < span[0] || p > span[1]) continue;
        const tw = shiftDateKey(tStart, 7 * p);
        const tP = tCur.filter((s) => s.block.pos === p);
        const sP = srcBefore.filter((s) => s.block.pos === p);
        const weekR = (_b = (_a = ratio(total(tP), total(sP))) != null ? _a : ratio(total(tCur), total(srcBefore))) != null ? _b : 1;
        const sportR = (t) => {
          var _a2;
          return (_a2 = ratio(total(tP.filter((s) => typeOf(s) === t)), total(sP.filter((s) => typeOf(s) === t)))) != null ? _a2 : weekR;
        };
        const reuse = /* @__PURE__ */ new Map();
        for (const s of tP) {
          removeIds.add(s.id);
          if (!reuse.has(s.block.slot)) reuse.set(s.block.slot, s.id);
        }
        stat.beforeMin += total(tP);
        const week = [];
        for (const { s, slot, off } of arrangement.get(p) || []) {
          const sb = srcSlotMin.get(slot), tb = tSlotMin.get(slot);
          let dur;
          if (sb > 0 && tb > 0 && s.durationMin === sb) dur = tb;
          else {
            dur = s.durationMin * (sb > 0 && tb > 0 ? tb / sb : sportR(typeOf(s)));
            dur = Math.max(1, Math.round(q ? quantizeMinutes(dur, q) : dur));
          }
          const date = shiftDateKey(tw, off);
          const e = singleFromOccurrence(plannedOccurrence(s, date), date, dur);
          if (reuse.has(slot)) {
            e.id = reuse.get(slot);
            reuse.delete(slot);
          }
          e.block = tagFor(tn, p, slot);
          week.push(e);
        }
        if (dayLimits) {
          const capped = capDayDurations(week, dayLimits, q);
          week.forEach((e, i) => {
            e.durationMin = capped[i];
          });
        }
        stat.afterMin += total(week);
        stat.sessions += week.length;
        added.push(...week);
      }
      stats.push(stat);
    }
    const schedule = after.filter((s) => !removeIds.has(s.id)).map((s) => retag.get(s.id) || s).concat(added);
    return { schedule, targets: stats };
  }
  function expandRepeatingToSingles(entry) {
    const out = [];
    if (!entry.endDate) return out;
    for (let k = entry.startDate; k <= entry.endDate; k = shiftDateKey(k, 1)) {
      if (!entry.daysOfWeek.includes(weekdayOfKey(k))) continue;
      const e = {
        id: newScheduleId(),
        kind: "single",
        activityType: entry.activityType,
        zone: entry.zone,
        durationMin: entry.durationMin,
        date: k,
        notes: entry.notes || ""
      };
      if (entry.startTime) e.startTime = entry.startTime;
      if (entry.followsId) e.followsId = entry.followsId;
      if (entry.stackOnActuals === true) e.stackOnActuals = true;
      if (entry.sourceActivity) e.sourceActivity = entry.sourceActivity;
      out.push(e);
    }
    return out;
  }
  function getUpcomingRace(schedule, dateStr) {
    const races = getRaces(schedule).filter((s) => s.raceDate >= dateStr);
    races.sort((a, b) => a.raceDate < b.raceDate ? -1 : 1);
    return races[0] || null;
  }
  function daysBetween(fromStr, toStr) {
    return Math.round((/* @__PURE__ */ new Date(toStr + "T00:00:00") - /* @__PURE__ */ new Date(fromStr + "T00:00:00")) / 864e5);
  }
  const CARB_LOAD_DAYS = 3;
  const CARB_LOAD_MIN_DURATION = 90;
  function raceCarbLoadDays(race) {
    var _a;
    return (_a = race.carbLoadDays) != null ? _a : CARB_LOAD_DAYS;
  }
  function getCarbLoadState(schedule, dateStr) {
    const race = getUpcomingRace(schedule, dateStr);
    if (!race || race.durationMin < CARB_LOAD_MIN_DURATION) return null;
    const carbLoadDays = raceCarbLoadDays(race);
    if (!carbLoadDays) return null;
    const daysToRace = daysBetween(dateStr, race.raceDate);
    if (daysToRace <= 0 || daysToRace > carbLoadDays) return null;
    return { race, daysToRace };
  }
  function plannedMatchKey(planned) {
    return planned.isRace ? `race:${planned.id}` : `session:${planned.id}`;
  }
  const BACK_TO_BACK_GAP_SEC = 5 * 60;
  function groupBackToBackActivities(actuals) {
    const timed = actuals.filter((a) => a.startSec != null).sort((a, b) => a.startSec - b.startSec);
    const groups = actuals.filter((a) => a.startSec == null).map((a) => [a]);
    const openByType = {};
    for (const a of timed) {
      const chain = openByType[a.activityType];
      const last = chain && chain[chain.length - 1];
      const gap = last ? a.startSec - (last.startSec + (last.elapsedSec || last.durationMin * 60)) : null;
      if (last && gap >= -60 && gap <= BACK_TO_BACK_GAP_SEC) {
        chain.push(a);
      } else {
        const g = [a];
        groups.push(g);
        openByType[a.activityType] = g;
      }
    }
    return groups.map((g) => g.length === 1 ? g[0] : {
      group: g,
      activityType: g[0].activityType,
      durationMin: g.reduce((sum, x) => sum + x.durationMin, 0)
    });
  }
  function matchDayActivities(plannedItems, actuals, overrides) {
    overrides = overrides || {};
    const byKey = {};
    for (const a of actuals) byKey[a.key] = a;
    const claimed = /* @__PURE__ */ new Set();
    for (const planned of plannedItems) {
      const forced = overrides[plannedMatchKey(planned)];
      if (Array.isArray(forced)) forced.forEach((k) => claimed.add(k));
      else if (forced) claimed.add(forced);
    }
    const remaining = groupBackToBackActivities(actuals.filter((a) => !claimed.has(a.key)));
    const pairs = [];
    for (const planned of plannedItems) {
      const pk = plannedMatchKey(planned);
      if (Object.prototype.hasOwnProperty.call(overrides, pk)) {
        const forced = overrides[pk];
        let actual;
        if (Array.isArray(forced)) {
          const matched = forced.map((k) => byKey[k]).filter(Boolean);
          actual = matched.length === 0 ? null : matched.length === 1 ? matched[0] : matched;
        } else {
          actual = forced ? byKey[forced] || null : null;
        }
        pairs.push({ planned, actual, manual: true });
        continue;
      }
      const candidates = remaining.filter((a) => a.activityType === planned.activityType);
      let match = null;
      if (candidates.length) {
        candidates.sort((a, b) => Math.abs(a.durationMin - planned.durationMin) - Math.abs(b.durationMin - planned.durationMin));
        match = candidates[0];
        remaining.splice(remaining.indexOf(match), 1);
      }
      pairs.push({ planned, actual: match && match.group ? match.group : match, manual: false });
    }
    return { pairs, extras: remaining.flatMap((c) => c.group || [c]) };
  }
  const MIN_MATCHED_KCAL_SAMPLES = 2;
  const MATCHED_KCAL_LOOKBACK_DAYS = 120;
  function buildMatchedKcalRates(schedule, stravaData, intervalsData, matchOverrides, kcalOverrides) {
    const activityLibrary = getActivityLibrary(stravaData, intervalsData, kcalOverrides);
    const byDate = {};
    for (const a of activityLibrary) (byDate[a.date] || (byDate[a.date] = [])).push(a);
    const races = getRaces(schedule);
    const cutoff = toISODate(daysAgo(MATCHED_KCAL_LOOKBACK_DAYS));
    const todayKey = toISODate(/* @__PURE__ */ new Date());
    const totals = {};
    for (const dateKey of Object.keys(byDate)) {
      if (dateKey < cutoff || dateKey >= todayKey) continue;
      const sessions = getScheduledSessionsForDate(schedule, dateKey);
      const raceToday = races.find((r) => r.raceDate === dateKey);
      const plannedItems = raceToday ? [{ ...raceToday, isRace: true }, ...sessions] : sessions;
      if (!plannedItems.length) continue;
      const { pairs } = matchDayActivities(plannedItems, byDate[dateKey], (matchOverrides || {})[dateKey]);
      for (const { planned, actual } of pairs) {
        if (!actual || planned.isRace) continue;
        const key = `${planned.activityType}_Z${planned.zone}`;
        const t = totals[key] || (totals[key] = { kcal: 0, min: 0, n: 0 });
        for (const a of Array.isArray(actual) ? actual : [actual]) {
          t.kcal += a.kcal;
          t.min += a.durationMin;
        }
        t.n += 1;
      }
    }
    const rates = {};
    for (const [key, t] of Object.entries(totals)) {
      if (t.n >= MIN_MATCHED_KCAL_SAMPLES && t.min > 0) rates[key] = t.kcal / t.min;
    }
    return rates;
  }
  const KCAL_PER_KG_TISSUE = 7700;
  const ROLLOVER_DEBT_CAP_KCAL = 600;
  const GOAL_DEFAULTS = {
    build: { ratePct: 0.25, min: 0.1, max: 0.75 },
    lose: { ratePct: 0.5, min: 0.25, max: 1.5 }
  };
  function getGoalParams(profile) {
    if (profile.goal === "build") return { sign: 1, ratePct: parseFloat(profile.buildRatePct) || GOAL_DEFAULTS.build.ratePct, label: "Building" };
    if (profile.goal === "lose") return { sign: -1, ratePct: parseFloat(profile.loseRatePct) || GOAL_DEFAULTS.lose.ratePct, label: "Losing" };
    return { sign: 0, ratePct: 0, label: "Maintaining" };
  }
  function resolveGoalSettingsForDate(profile, dateKey) {
    const history = profile.goalHistory;
    const flat = { goal: profile.goal, buildRatePct: profile.buildRatePct, loseRatePct: profile.loseRatePct };
    if (!Array.isArray(history) || history.length === 0) return flat;
    let effective = null;
    let earliest = null;
    for (const entry of history) {
      if (!earliest || entry.date < earliest.date) earliest = entry;
      if (entry.date <= dateKey && (!effective || entry.date > effective.date)) effective = entry;
    }
    return effective || earliest || flat;
  }
  function getGoalParamsForDate(profile, dateKey) {
    return getGoalParams(resolveGoalSettingsForDate(profile, dateKey));
  }
  function shiftDateKey(key, n) {
    const d = /* @__PURE__ */ new Date(`${key}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function daysBetweenKeys(a, b) {
    return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
  }
  const DEFAULT_TARGET_WINDOW_DAYS = 21;
  const TARGET_WINDOW_MIN_DAYS = 14;
  const TARGET_WINDOW_MAX_DAYS = 60;
  function getTargetWindowDays(profile) {
    const n = parseInt(profile.targetWindowDays, 10);
    if (isNaN(n)) return DEFAULT_TARGET_WINDOW_DAYS;
    return Math.max(TARGET_WINDOW_MIN_DAYS, Math.min(TARGET_WINDOW_MAX_DAYS, n));
  }
  function targetAnchorKey(dateKey, todayKey) {
    const tomorrowKey = shiftDateKey(todayKey, 1);
    return dateKey < tomorrowKey ? dateKey : tomorrowKey;
  }
  function weightEntriesInWindow(weightLog, anchorKey, windowDays) {
    const startKey = shiftDateKey(anchorKey, -windowDays);
    return Object.entries(weightLog).filter(([d]) => d >= startKey && d < anchorKey).sort(([a], [b]) => a < b ? -1 : 1);
  }
  const TREND_CORRECTION_MAX_SURPLUS_KCAL = 400;
  const TREND_DEFICIT_DEFAULT_KCAL = 100;
  const TREND_DEFICIT_MIN_KCAL = 0;
  const TREND_DEFICIT_MAX_KCAL = 400;
  function getTrendMaxDeficitKcal(profile) {
    const v = parseFloat(profile.trendMaxDeficitKcal);
    return isNaN(v) ? TREND_DEFICIT_DEFAULT_KCAL : Math.min(TREND_DEFICIT_MAX_KCAL, Math.max(TREND_DEFICIT_MIN_KCAL, v));
  }
  function computeTrendCorrection(weightLog, goalSign, ratePct, anchorKey, windowDays = DEFAULT_TARGET_WINDOW_DAYS, maxDeficitKcal = TREND_DEFICIT_DEFAULT_KCAL) {
    const entries = weightEntriesInWindow(weightLog, anchorKey, windowDays);
    if (entries.length < 8) return { insufficient: true, n: entries.length };
    const d0 = entries[0][0];
    const spanDays = daysBetweenKeys(d0, entries[entries.length - 1][0]);
    if (spanDays < 10) return { insufficient: true, n: entries.length, spanDays };
    const xs = entries.map(([d]) => daysBetweenKeys(d0, d));
    const ys = entries.map(([, kg]) => kg);
    const n = xs.length;
    const meanX = xs.reduce((a, b) => a + b, 0) / n;
    const meanY = ys.reduce((a, b) => a + b, 0) / n;
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) {
      num += (xs[i] - meanX) * (ys[i] - meanY);
      den += (xs[i] - meanX) ** 2;
    }
    if (den === 0) return { insufficient: true, n };
    const actualWeeklyRateKg = num / den * 7;
    const targetWeeklyRateKg = goalSign * (ratePct / 100) * meanY;
    const rawCorrection = (targetWeeklyRateKg - actualWeeklyRateKg) * KCAL_PER_KG_TISSUE / 7;
    const correctionKcal = Math.max(-maxDeficitKcal, Math.min(TREND_CORRECTION_MAX_SURPLUS_KCAL, rawCorrection));
    return { insufficient: false, n, spanDays, actualWeeklyRateKg, targetWeeklyRateKg, correctionKcal };
  }
  function weightOnOrBefore(weightLog, sortedKeys, dateKey) {
    let lo = 0, hi = sortedKeys.length - 1, found = null;
    while (lo <= hi) {
      const mid = lo + hi >> 1;
      if (sortedKeys[mid] <= dateKey) {
        found = sortedKeys[mid];
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return found === null ? null : weightLog[found];
  }
  function computeRollingAvgWeight(weightLog, windowDays = 7) {
    const entries = Object.entries(weightLog);
    if (!entries.length) return null;
    const mostRecent = entries.map(([d]) => d).sort().pop();
    const cutoff = new Date(mostRecent);
    cutoff.setDate(cutoff.getDate() - (windowDays - 1));
    const inWindow = entries.filter(([d]) => new Date(d) >= cutoff).map(([, kg]) => kg);
    return inWindow.length ? inWindow.reduce((s, kg) => s + kg, 0) / inWindow.length : null;
  }
  function computeGoalWeightStatus(profile, weightTrendAvg) {
    const target = parseFloat(profile.targetWeightKg);
    if (!target || weightTrendAvg === null) return null;
    const diffKg = weightTrendAvg - target;
    const pct = Math.abs(diffKg) / target * 100;
    const direction = diffKg > 0 ? "above" : "below";
    if (profile.goal === "build") {
      if (diffKg <= 0) return null;
      return { severity: "high", pct, diffKg, direction, weightTrendAvg, target, suggestMaintain: true };
    }
    if (profile.goal === "lose") {
      if (diffKg >= 0) return null;
      return { severity: "high", pct, diffKg, direction, weightTrendAvg, target, suggestMaintain: true };
    }
    let severity = null;
    if (pct >= 10) severity = "high";
    else if (pct >= 5) severity = "medium";
    else if (pct >= 2) severity = "low";
    if (!severity) return null;
    return { severity, pct, diffKg, direction, weightTrendAvg, target, suggestMaintain: false };
  }
  function formatWeightGoalMessage(status, units) {
    const u = weightUnitLabel(units);
    const avg = fmt(kgToDisplay(status.weightTrendAvg, units), 1);
    const target = fmt(kgToDisplay(status.target, units), 1);
    const pct = fmt(status.pct, 1);
    return status.suggestMaintain ? `Averaging ${avg} ${u} (7-day) \u2014 ${pct}% ${status.direction} your ${target} ${u} target. Consider switching to Maintain.` : `Averaging ${avg} ${u} (7-day) \u2014 ${pct}% ${status.direction} your ${target} ${u} target weight.`;
  }
  const RT_CAL_VERSION = 2;
  const RT_CARB_LOAD_ANCHORS = [[0, 5], [600, 6], [1200, 7.5], [2e3, 9], [2800, 10.5], [4e3, 12]];
  const RT_UNDERFUEL_KCAL = 300;
  const RT_WEIGHT_DROP_PCT_PER_WEEK = 0.3;
  const RT_DEFAULT_GUT_CARB_G_PER_H = 90;
  const RT_LIGHT_DAY_DEFAULT_KCAL = 500;
  const RT_LIGHT_DAY_MIN_KCAL = 100;
  const RT_LIGHT_DAY_MAX_KCAL = 2e3;
  function getRtLightDayMaxKcal(profile) {
    const v = parseFloat(profile.rtLightDayMaxKcal);
    return isNaN(v) ? RT_LIGHT_DAY_DEFAULT_KCAL : Math.min(RT_LIGHT_DAY_MAX_KCAL, Math.max(RT_LIGHT_DAY_MIN_KCAL, v));
  }
  function getRtGutCarbGPerH(profile) {
    return Math.min(120, Math.max(40, parseFloat(profile.rtGutCarbGPerH) || RT_DEFAULT_GUT_CARB_G_PER_H));
  }
  function migrateIronmanProfile(p) {
    if (!p) return p;
    const out = { ...p };
    if (out.raceTrainingMode === void 0 && out.ironmanMode !== void 0) out.raceTrainingMode = !!out.ironmanMode;
    if (out.rtGutCarbGPerH === void 0 && out.imGutCarbGPerH !== void 0) out.rtGutCarbGPerH = out.imGutCarbGPerH;
    if (out.rtLightDayMaxKcal === void 0 && out.imLightDayMaxKcal !== void 0) out.rtLightDayMaxKcal = out.imLightDayMaxKcal;
    delete out.ironmanMode;
    delete out.imGutCarbGPerH;
    delete out.imLightDayMaxKcal;
    return out;
  }
  function rtModel(profile, cal) {
    if (!profile.raceTrainingMode) return null;
    const ok = !!(cal && cal.version === RT_CAL_VERSION && cal.sessionCost && cal.energyBalance);
    const eb = ok ? cal.energyBalance : null;
    const active = !!(ok && cal.status && cal.status.active && parseFloat(eb.neat) > 0 && parseFloat(eb.activityScale) > 0);
    return { cal: ok ? cal : null, active, neat: active ? parseFloat(eb.neat) : null, scale: active ? parseFloat(eb.activityScale) : null };
  }
  function rtCell(rt, activityType, zone) {
    if (!rt || !rt.cal) return null;
    const d = rt.cal.sessionCost[normalizeActivityType(activityType)];
    if (!d) return null;
    const z = Math.min(5, Math.max(1, parseInt(zone, 10) || 2));
    const c = (d.zones || {})[z];
    const rate = parseFloat((d.kcalPerHourByZone || {})[z]);
    return c && rate > 0 ? { rate, ready: !!c.ready, relSe: c.relSe, reason: c.reason } : null;
  }
  const RT_HR_ZONE_UPPER = [0.6, 0.7, 0.8, 0.9];
  const RT_COST_REL_SE_READY = 0.1;
  const RT_COST_MIN_SESSIONS = 6;
  function rtActivityKcalEstimate(rt, activityType, avgHr, durationMin) {
    var _a;
    if (!rt || !rt.cal || !(durationMin > 0)) return null;
    const type = normalizeActivityType(activityType);
    const d = rt.cal.sessionCost[type];
    if (!d || !(d.n >= RT_COST_MIN_SESSIONS)) return null;
    const hours = durationMin / 60;
    const cellAt = (z, source, extra = {}) => {
      var _a2;
      const c = (d.zones || {})[z];
      const rate = parseFloat((d.kcalPerHourByZone || {})[z]);
      if (!c || !(rate > 0) || c.source === "MET (no data)") return null;
      const se = typeof c.se === "number" ? c.se * hours : null;
      return {
        kcal: Math.round(rate * hours),
        se: se !== null ? Math.round(se) : null,
        relSe: (_a2 = c.relSe) != null ? _a2 : null,
        accurate: !!c.ready,
        zone: z,
        source,
        ...extra
      };
    };
    if (type === "Strength") return cellAt(2, "your Strength rate");
    const maxHrBpm = d.maxHr && parseFloat(d.maxHr.bpm);
    if (!(avgHr > 0) || !(maxHrBpm > 0)) return null;
    const x = avgHr / maxHrBpm;
    if (x < 0.35 || x > 1.05) return null;
    const hrPct = Math.round(x * 100);
    let zone = 5;
    for (let i = 0; i < RT_HR_ZONE_UPPER.length; i++) if (x < RT_HR_ZONE_UPPER[i]) {
      zone = i + 1;
      break;
    }
    const f = d.fit;
    if (f && Array.isArray(f.hrPctRange) && x * 100 >= f.hrPctRange[0] - 4 && x * 100 <= f.hrPctRange[1] + 4) {
      const rate = f.intercept + f.slopePerHrPct * x * 100;
      if (rate > 0) {
        const p = f.pred;
        const seRate = p && p.n > 0 && p.sxx > 0 ? Math.sqrt(Math.max(0, p.s2 * (1 / p.n + (x - p.mx) ** 2 / p.sxx))) : null;
        const cell = (d.zones || {})[zone] || {};
        const relSe = seRate !== null ? seRate / rate : (_a = cell.relSe) != null ? _a : null;
        return {
          kcal: Math.round(rate * hours),
          se: relSe !== null ? Math.round(relSe * rate * hours) : null,
          relSe,
          accurate: relSe !== null && relSe <= RT_COST_REL_SE_READY,
          zone,
          hrPct,
          maxHrBpm,
          source: `your ${type} heart-rate line`
        };
      }
    }
    return cellAt(zone, `your ${type} zone ${zone} rate`, { hrPct, maxHrBpm });
  }
  function rtPlannedSessionKcal(rt, session, durationMin) {
    const src = session.sourceActivity;
    if (src && src.durationMin > 0 && src.kcal > 0) return null;
    const c = rtCell(rt, session.activityType, session.zone);
    return c && c.ready ? c.rate * (durationMin / 60) : null;
  }
  function plannedSessionCost(session, durationMin, weightKg, matchedRates, rt) {
    const personal = rt ? rtPlannedSessionKcal(rt, session, durationMin) : null;
    return personal !== null ? { kcal: personal, personalized: true } : { kcal: estimatePlannedKcal(session, durationMin, weightKg, matchedRates), personalized: false };
  }
  function zoneBurnRates(activityType, weightKg, matchedRates, rt) {
    return ZONES.map((z) => {
      const s = { activityType, zone: z.n };
      const c = rtCell(rt, activityType, z.n);
      const { kcal, personalized } = plannedSessionCost(s, 60, weightKg, matchedRates, rt);
      return { zone: z.n, rate: kcal, personalized, cell: c };
    });
  }
  function rtGoalFloorSummary(rows) {
    const training = rows.filter((r) => r.rtMode && r.rtFloorKcal > 0);
    const floored = training.filter((r) => r.rtFloorApplied);
    if (!floored.length) return null;
    const first = floored[0];
    return {
      trainingDays: training.length,
      flooredDays: floored.length,
      restDays: rows.filter((r) => r.rtMode && !(r.rtFloorKcal > 0)).length,
      goalKcal: first.rtGoalKcal,
      trendKcal: first.rtTrendKcal,
      goalSign: first.rtGoalSign,
      netKcal: first.rtGoalKcal + first.rtTrendKcal,
      repaidKcal: first.repaidKcal || 0,
      date: first.date,
      label: first.label
    };
  }
  function rtInterp(anchors, x) {
    if (x <= anchors[0][0]) return anchors[0][1];
    for (let i = 1; i < anchors.length; i++) {
      const [x0, y0] = anchors[i - 1], [x1, y1] = anchors[i];
      if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
    return anchors[anchors.length - 1][1];
  }
  function rtCarbGPerKgForLoad(sessionKcal) {
    return rtInterp(RT_CARB_LOAD_ANCHORS, Math.max(0, sessionKcal || 0));
  }
  const RT_CARB_SHARE_BY_ZONE = { 1: 0.45, 2: 0.55, 3: 0.7, 4: 0.85, 5: 0.95 };
  const RT_EFFORT_SHAPES = {
    recovery: { label: "Easy / recovery", pre: null, post: null, note: "Normal meals; nothing extra needed." },
    steady: { label: "Steady aerobic", pre: null, post: [0.8, 0.25], note: "Carbs in-session past ~75 min." },
    long: { label: "Long endurance", pre: [1, 2], post: [1, 0.3], note: "Practise race-day fueling: start early, every 15\u201320 min." },
    intensity: { label: "Short intensity", pre: [1, 1.5], post: [1, 0.3], note: "Arrive fuelled \u2014 glycogen limits quality work." },
    raceSpecific: { label: "Long race-specific", pre: [1.5, 2], post: [1.2, 0.3], note: "Race-pace work at race-day intake: rehearse the plan." },
    strength: { label: "Strength", pre: null, post: [0.5, 0.3], note: "Protein soon after; carbs if endurance work follows." }
  };
  const RT_FUEL_MIN_SESSION_MIN = 60;
  function rtEffortShape(activityType, zone, durationMin) {
    if (activityType === "Strength") return "strength";
    if (zone >= 4 && durationMin < 120) return "intensity";
    if (zone >= 3 && durationMin >= 120) return "raceSpecific";
    if (durationMin >= 150) return "long";
    if (zone <= 1 || durationMin < 60) return "recovery";
    return "steady";
  }
  function rtInSessionFuel(shape, leg, effortMin, gut, planFuel) {
    const t = leg.activityType;
    const z = parseInt(leg.zone, 10) || 2;
    let carb = 0;
    if ((t === "Ride" || t === "Run" || t === "Other") && effortMin >= RT_FUEL_MIN_SESSION_MIN && shape !== "recovery" && shape !== "strength") {
      if (shape === "long" || shape === "raceSpecific") carb = effortMin >= 180 ? gut : Math.min(gut, 75);
      else if (effortMin >= 150) carb = Math.min(gut, 75);
      else if (effortMin >= 90) carb = 60;
      else carb = shape === "steady" && effortMin < 75 ? 0 : 30;
      if (t === "Run") carb = Math.min(carb, Math.min(gut, 75));
    }
    const pf = planFuel || {};
    if (!carb && typeof pf.carbGPerH !== "number") return null;
    const fluid = Math.min(1e3, 500 + (z >= 3 ? 150 : 0) + (effortMin >= 180 ? 150 : 0) + (t === "Run" ? 100 : 0));
    const sodium = Math.min(1e3, 500 + (effortMin >= 150 ? 200 : 0) + (z >= 3 ? 100 : 0) + (effortMin >= 240 ? 200 : 0));
    const pick = (k, v) => typeof pf[k] === "number" ? pf[k] : v;
    return {
      carbGPerH: pick("carbGPerH", carb),
      fluidMlPerH: pick("fluidMlPerH", fluid),
      sodiumMgPerH: pick("sodiumMgPerH", sodium),
      fromPlan: typeof pf.carbGPerH === "number"
    };
  }
  function rtDayEfforts(sessions) {
    const ordered = orderDaySessions(sessions);
    const efforts = [];
    const byLink = /* @__PURE__ */ new Map();
    for (const s of ordered) {
      const prev = s.after ? byLink.get(sessionLinkId(s.after)) : null;
      if (prev) prev.legs.push(s);
      else efforts.push({ legs: [s] });
      byLink.set(sessionLinkId(s), prev || efforts[efforts.length - 1]);
    }
    return efforts;
  }
  function rtSessionFueling(sessions, kcalFor, weightKg, gut) {
    return rtDayEfforts(sessions).map(({ legs }) => {
      const durationMin = legs.reduce((s, l) => s + (l.durationMin || 0), 0);
      const zone = durationMin > 0 ? Math.round(legs.reduce((s, l) => s + (parseInt(l.zone, 10) || 2) * l.durationMin, 0) / durationMin) : 2;
      const type = legs.length === 1 ? legs[0].activityType : legs.every((l) => l.activityType === "Strength") ? "Strength" : "Brick";
      const shapeId = rtEffortShape(type, zone, durationMin);
      const shape = RT_EFFORT_SHAPES[shapeId];
      let kcal = 0, carbBurnG = 0, personalized = true;
      const legPlans = legs.map((l) => {
        const k = kcalFor(l);
        kcal += k.kcal;
        personalized = personalized && k.personalized;
        carbBurnG += k.kcal * (RT_CARB_SHARE_BY_ZONE[parseInt(l.zone, 10) || 2] || 0.6) / 4;
        const fuel = rtInSessionFuel(shapeId, l, durationMin, gut, l.fuel);
        const hours = (l.durationMin || 0) / 60;
        return { session: l, fuel, totalCarbG: fuel ? fuel.carbGPerH * hours : 0, kcal: k.kcal, personalized: k.personalized };
      });
      const range = (r) => r && weightKg ? [r[0] * weightKg, r[1] * weightKg] : null;
      return {
        shape: shapeId,
        label: shape.label,
        note: shape.note,
        legs: legPlans,
        durationMin,
        zone,
        brick: legs.length > 1,
        kcal,
        personalized,
        carbBurnGPerH: durationMin > 0 ? carbBurnG / (durationMin / 60) : 0,
        inSessionCarbG: legPlans.reduce((s, l) => s + l.totalCarbG, 0),
        preCarbG: range(shape.pre),
        postCarbG: shape.post && weightKg ? shape.post[0] * weightKg : null,
        postProteinG: shape.post && weightKg ? shape.post[1] * weightKg : null
      };
    });
  }
  function rtIsKeySession(session) {
    return session.key === true || (parseInt(session.zone, 10) || 0) >= 4 || session.durationMin >= 120;
  }
  function rtWeightTrend(weightLog) {
    const keys = Object.keys(weightLog).filter((k) => typeof weightLog[k] === "number").sort();
    if (keys.length < 5) return null;
    const R = 0.45 * 0.45, Ql = 0.02 * 0.02, Qs = 2e-3 * 2e-3;
    let x0 = weightLog[keys[0]], x1 = 0;
    let p00 = 1, p01 = 0, p11 = 0.01;
    const n = daysBetweenKeys(keys[0], keys[keys.length - 1]);
    for (let i = 0; i <= n; i++) {
      const key = shiftDateKey(keys[0], i);
      if (i > 0) {
        x0 = x0 + x1;
        const n00 = p00 + 2 * p01 + p11 + Ql, n01 = p01 + p11, n11 = p11 + Qs;
        p00 = n00;
        p01 = n01;
        p11 = n11;
      }
      const z = weightLog[key];
      if (typeof z === "number") {
        const S = p00 + R, k0 = p00 / S, k1 = p01 / S, y = z - x0;
        x0 += k0 * y;
        x1 += k1 * y;
        const n00 = (1 - k0) * p00, n01 = (1 - k0) * p01, n11 = p11 - k1 * p01;
        p00 = n00;
        p01 = n01;
        p11 = n11;
      }
    }
    return {
      date: keys[keys.length - 1],
      levelKg: x0,
      slopeKgPerWeek: x1 * 7,
      slopeSdKgPerWeek: Math.sqrt(Math.max(0, p11)) * 7,
      pctPerWeek: x1 * 7 / x0 * 100
    };
  }
  async function apiRaceTrainingCalibrate() {
    const res = await fetchWithRetry("/api/race-training/calibrate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tzOffsetMin: -(/* @__PURE__ */ new Date()).getTimezoneOffset() })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Re-fit failed (${res.status}).`);
    return data.calibration;
  }
  function Icon({ path, size = 14, color = "currentColor" }) {
    return /* @__PURE__ */ React.createElement(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: color,
        strokeWidth: "2",
        strokeLinecap: "round",
        strokeLinejoin: "round",
        style: { flexShrink: 0 }
      },
      /* @__PURE__ */ React.createElement("path", { d: path })
    );
  }
  const ICONS = {
    settings: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z",
    upload: "M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12",
    activity: "M22 12h-4l-3 9L9 3l-3 9H2",
    info: "M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4M12 8h.01",
    refresh: "M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15",
    flame: "M8.5 14.5A2.5 2.5 0 0011 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 11-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 001.5 2.5z",
    gauge: "M12 15l3.5-3.5M20.5 12a8.5 8.5 0 10-17 0",
    warn: "M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01",
    check: "M20 6L9 17l-5-5",
    link: "M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71",
    pencil: "M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4z",
    trash: "M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6h14z",
    plus: "M12 5v14M5 12h14",
    calendar: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z",
    trophy: "M8 21h8M12 17v4M7 4h10v4a5 5 0 01-10 0V4zM7 4H3v2a4 4 0 004 4M17 4h4v2a4 4 0 01-4 4",
    sun: "M12 17a5 5 0 100-10 5 5 0 000 10zM12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42",
    moon: "M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z",
    user: "M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z",
    download: "M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3",
    search: "M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.35-4.35",
    chevronRight: "M9 18l6-6-6-6",
    chevronLeft: "M15 18l-6-6 6-6",
    barChart: "M12 20V10M18 20V4M6 20v-4",
    copy: "M20 9h-9a2 2 0 00-2 2v9a2 2 0 002 2h9a2 2 0 002-2v-9a2 2 0 00-2-2zM5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1",
    undo: "M3 7v6h6M21 17a9 9 0 00-15-6.7L3 13",
    database: "M12 8c4.97 0 9-1.34 9-3s-4.03-3-9-3-9 1.34-9 3 4.03 3 9 3zM21 12c0 1.66-4 3-9 3s-9-1.34-9-3M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"
  };
  const SEVERITY_COLOR = { low: cyan, medium: amber, high: coral };
  const SEVERITY_BG = { low: "rgba(79,209,217,0.08)", medium: "rgba(232,163,61,0.1)", high: "rgba(225,96,77,0.12)" };
  const BANNER_STYLE = {
    info: { color: cyan, bg: "rgba(79,209,217,0.08)" },
    success: { color: mint, bg: "rgba(127,200,169,0.12)" },
    warning: { color: amber, bg: "rgba(232,163,61,0.1)" },
    error: { color: coral, bg: "rgba(225,96,77,0.12)" }
  };
  function Banner({ kind = "info", children }) {
    const s = BANNER_STYLE[kind] || BANNER_STYLE.info;
    const iconPath = kind === "success" ? ICONS.check : ICONS.warn;
    return /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14, background: s.bg, border: `1px solid ${s.color}`, borderRadius: 4, padding: "10px 12px", fontSize: 12.5, display: "flex", gap: 8, alignItems: "flex-start" } }, /* @__PURE__ */ React.createElement(Icon, { path: iconPath, size: 14, color: s.color }), /* @__PURE__ */ React.createElement("span", { style: { flex: 1 } }, children));
  }
  function App() {
    const [tab, setTab] = useState(null);
    const appUpdate = useAppUpdate();
    const [theme, setTheme] = useState(() => document.documentElement.dataset.theme === "light" ? "light" : "dark");
    const toggleTheme = useCallback(() => {
      setTheme((prev) => {
        const next = prev === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        localStorage.setItem("theme", next);
        return next;
      });
    }, []);
    const [profile, setProfile] = useState({
      sex: "male",
      weightKg: "",
      heightCm: "",
      age: "",
      neatMode: "multiplier",
      neatFactor: 1.15,
      neatOffset: 400,
      epocSensitivity: 1,
      fatigueBuffer: true,
      goal: "maintain",
      buildRatePct: GOAL_DEFAULTS.build.ratePct,
      loseRatePct: GOAL_DEFAULTS.lose.ratePct,
      goalHistory: [],
      targetWeightKg: "",
      trendCalibration: true,
      trendMaxDeficitKcal: TREND_DEFICIT_DEFAULT_KCAL,
      rtLightDayMaxKcal: RT_LIGHT_DAY_DEFAULT_KCAL,
      targetWindowDays: DEFAULT_TARGET_WINDOW_DAYS,
      proteinGPerKg: 1,
      minFatG: 100,
      carbLoadFatFloorPct: 10,
      maxPreloadCarbGPerKg: 12,
      preloadBorrowRatio: 1,
      preloadDebtStrategy: "absorb",
      carbProfile: "athlete",
      units: "metric"
    });
    const units = profile.units || "metric";
    const toggleUnits = useCallback(() => {
      setProfile((p) => ({ ...p, units: (p.units || "metric") === "imperial" ? "metric" : "imperial" }));
    }, []);
    const [loaded, setLoaded] = useState(false);
    const [nutrition, setNutrition] = useState({});
    const [weightLog, setWeightLog] = useState({});
    const [recoveryLog, setRecoveryLog] = useState({});
    const [schedule, setSchedule] = useState([]);
    const [matchOverrides, setMatchOverrides] = useState({});
    const [kcalOverrides, setKcalOverrides] = useState({});
    const [csvPreview, setCsvPreview] = useState(null);
    const [colMap, setColMap] = useState({ date: "", calories: "", protein: "", carbs: "", fat: "" });
    const [intervalsData, setIntervalsData] = useState({ activities: [], wellness: [], syncedDates: [] });
    const [intervalsStatus, setIntervalsStatus] = useState({ configured: false, checked: false });
    const [rangeDays, setRangeDays] = useState(DEFAULT_TRAINING_RANGE_DAYS);
    const [fetching, setFetching] = useState(false);
    const [fetchError, setFetchError] = useState(null);
    const [lastFetched, setLastFetched] = useState(null);
    const [stravaStatus, setStravaStatus] = useState({ connected: false, checked: false });
    const [stravaData, setStravaData] = useState({ activities: [], syncedDates: [] });
    const [stravaFetching, setStravaFetching] = useState(false);
    const [stravaError, setStravaError] = useState(null);
    const [stravaLastFetched, setStravaLastFetched] = useState(null);
    const [macrosfirstStatus, setMacrosfirstStatus] = useState({ connected: false, checked: false });
    const [macrosfirstLastAutoSync, setMacrosfirstLastAutoSync] = useState(null);
    const [macrosfirstFetching, setMacrosfirstFetching] = useState(false);
    const [macrosfirstError, setMacrosfirstError] = useState(null);
    const [macrosfirstPushError, setMacrosfirstPushError] = useState(null);
    const [macrosfirstPushing, setMacrosfirstPushing] = useState(false);
    const [macrosfirstPushRequest, setMacrosfirstPushRequest] = useState(0);
    const [rtCal, setRtCal] = useState(null);
    const [rtCalibrating, setRtCalibrating] = useState(false);
    const [rtCalError, setRtCalError] = useState(null);
    const [rtProjection, setRtProjection] = useState(null);
    const [rtProjectionError, setRtProjectionError] = useState(null);
    const [fitness, setFitness] = useState({ days: [], fetchedAt: null });
    const [fitnessFetching, setFitnessFetching] = useState(false);
    const [fitnessError, setFitnessError] = useState(null);
    const [dashView, setDashViewState] = useState(() => {
      const v = parseInt(localStorage.getItem("dashboard-view"), 10);
      return DASH_VIEWS.some((w) => w.days === v) ? v : DASH_VIEWS[0].days;
    });
    function setDashView(v) {
      localStorage.setItem("dashboard-view", String(v));
      setDashViewState(v);
    }
    const dashHistoryDays = Math.max(dashView, rangeDays);
    useEffect(() => {
      (async () => {
        const [p, n, w, sched, matchOv, kcalOv, cached, stravaCached, mfLastSync, recovery, savedRangeDays] = await Promise.all([
          storageGet("profile", null),
          storageGet("nutrition-log", {}),
          storageGet("weight-log", {}),
          storageGet("training-schedule", []),
          storageGet("schedule-match-overrides", {}),
          storageGet("activity-kcal-overrides", {}),
          storageGet("intervals-cache", null),
          storageGet("strava-cache", null),
          storageGet("macrosfirst-last-auto-sync", null),
          storageGet("recovery-log", {}),
          storageGet("training-range-days", null)
        ]);
        if (TRAINING_RANGE_OPTIONS.includes(savedRangeDays)) setRangeDays(savedRangeDays);
        setNutrition(n);
        setWeightLog(w);
        setRecoveryLog(recovery || {});
        setSchedule(sched.map((e) => e.activityType && !ACTIVITY_TYPES.includes(e.activityType) ? { ...e, activityType: "Other" } : e));
        setMatchOverrides(matchOv);
        setKcalOverrides(kcalOv || {});
        setMacrosfirstLastAutoSync(mfLastSync);
        const latestWeightDate = Object.keys(w).sort().pop();
        const merged = migrateIronmanProfile({ ...p || {} });
        if (latestWeightDate) merged.weightKg = String(w[latestWeightDate]);
        if (p || latestWeightDate) setProfile((prev) => ({ ...prev, ...merged }));
        if (cached) {
          setIntervalsData({
            activities: cached.activities || [],
            wellness: cached.wellness || [],
            syncedDates: cached.syncedDates || []
          });
          setLastFetched(cached.fetchedAt || null);
        }
        if (stravaCached) {
          setStravaData({ activities: stravaCached.activities || [], syncedDates: stravaCached.syncedDates || [] });
          setStravaLastFetched(stravaCached.fetchedAt || null);
        }
        setLoaded(true);
      })();
      loadConnectionStatus();
    }, []);
    const [connectorsInfo, setConnectorsInfo] = useState(null);
    function loadConnectionStatus() {
      fetch("/api/connectors").then((r) => r.json()).then(setConnectorsInfo).catch(() => setConnectorsInfo({ connectors: [], unreachable: true }));
      fetch("/api/strava/status").then((r) => r.json()).then((s) => {
        setStravaStatus({ ...s, checked: true });
      }).catch(() => setStravaStatus({ connected: false, checked: true, unreachable: true }));
      fetch("/api/intervals/status").then((r) => r.json()).then((s) => {
        setIntervalsStatus({ ...s, checked: true });
      }).catch(() => setIntervalsStatus({ configured: false, checked: true, unreachable: true }));
      fetch("/api/macrosfirst/status").then((r) => r.json()).then((s) => {
        setMacrosfirstStatus({ ...s, checked: true });
      }).catch(() => setMacrosfirstStatus({ connected: false, checked: true, unreachable: true }));
    }
    const [connectResult, setConnectResult] = useState(() => takeConnectResultFromUrl());
    useEffect(() => {
      if (connectResult) setTab((cur) => cur != null ? cur : "setup");
    }, []);
    const [pendingFirstSync, setPendingFirstSync] = useState(() => (connectResult == null ? void 0 : connectResult.ok) ? [connectResult.id] : []);
    function onConnectionsChanged(id, action) {
      if (action === "connect") setPendingFirstSync((p) => [...p.filter((x) => x !== id), id]);
      setConnectResult(null);
      loadConnectionStatus();
    }
    useEffect(() => {
      if (loaded) storageSet("profile", profile);
    }, [profile, loaded]);
    function changeRangeDays(days) {
      setRangeDays(days);
      storageSet("training-range-days", days);
    }
    useEffect(() => {
      if (!loaded || !profile.raceTrainingMode) return;
      let cancelled = false;
      storageGet("race-training-calibration", null).then((cal) => {
        if (cancelled) return;
        if (cal && cal.version === RT_CAL_VERSION) setRtCal(cal);
        else recalibrateRaceTraining();
      });
      return () => {
        cancelled = true;
      };
    }, [loaded, profile.raceTrainingMode]);
    useEffect(() => {
      if (!loaded || !profile.raceTrainingMode) return;
      let cancelled = false;
      setRtProjectionError(null);
      fetchWithRetry("/api/race-training/projection").then((r) => r.json().then((d) => ({ ok: r.ok, d }))).then(({ ok, d }) => {
        if (cancelled) return;
        if (!ok || d.error) setRtProjectionError(d.error || "Projection request failed.");
        setRtProjection(d);
      }).catch((e) => {
        if (!cancelled) setRtProjectionError(e.message || "Could not reach /api/race-training/projection.");
      });
      return () => {
        cancelled = true;
      };
    }, [loaded, profile.raceTrainingMode, rtCal]);
    async function recalibrateRaceTraining() {
      setRtCalibrating(true);
      setRtCalError(null);
      try {
        const cal = await apiRaceTrainingCalibrate();
        setRtCal(cal);
        const sc = await storageGet("strava-cache", null);
        const hrById = {};
        for (const a of sc && sc.activities || []) {
          if (a.average_heartrate != null || a.max_heartrate != null) hrById[a.id] = a;
        }
        setStravaData((prev) => {
          let changed = false;
          const activities = prev.activities.map((a) => {
            var _a, _b;
            const h = hrById[a.id];
            if (!h || a.average_heartrate != null && a.max_heartrate != null) return a;
            changed = true;
            return { ...a, average_heartrate: (_a = a.average_heartrate) != null ? _a : h.average_heartrate, max_heartrate: (_b = a.max_heartrate) != null ? _b : h.max_heartrate };
          });
          return changed ? { ...prev, activities } : prev;
        });
      } catch (e) {
        setRtCalError(e.message || "Re-fit failed.");
      } finally {
        setRtCalibrating(false);
      }
    }
    const [importError, setImportError] = useState(null);
    const [importNotice, setImportNotice] = useState(null);
    const saveSchedule = useCallback((next, meta = null) => {
      setSchedule(next);
      storageSet("training-schedule", next, meta);
    }, []);
    function addScheduleEntry(entry) {
      saveSchedule([...schedule, { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }]);
    }
    function updateScheduleEntry(id, entry) {
      saveSchedule(schedule.map((s) => s.id === id ? { ...entry, id } : s));
    }
    function deleteScheduleEntry(id) {
      saveSchedule(schedule.filter((s) => s.id !== id));
    }
    async function setScheduleMatchOverride(date, plannedKey, actualKey) {
      setMatchOverrides((prev) => {
        const day = { ...prev[date] || {} };
        if (actualKey === void 0) delete day[plannedKey];
        else day[plannedKey] = actualKey;
        const next = { ...prev };
        if (Object.keys(day).length) next[date] = day;
        else delete next[date];
        return next;
      });
      await apiSetScheduleMatchOverride(date, plannedKey, actualKey);
    }
    async function setActivityKcalOverride(activityKey, kcal) {
      const prevValue = kcalOverrides[activityKey];
      const apply = (value) => setKcalOverrides((prev) => {
        const next = { ...prev };
        if (value === null || value === void 0) delete next[activityKey];
        else next[activityKey] = value;
        return next;
      });
      apply(kcal);
      try {
        await apiSetActivityKcalOverride(activityKey, kcal);
      } catch (e) {
        apply(prevValue);
        throw e;
      }
    }
    const bmr = useMemo(
      () => calcBMR(profile.sex, parseFloat(profile.weightKg), parseFloat(profile.heightCm), parseFloat(profile.age)),
      [profile.sex, profile.weightKg, profile.heightCm, profile.age]
    );
    const fullyConfigured = !!bmr && stravaStatus.connected === true && macrosfirstStatus.connected === true;
    useEffect(() => {
      if (tab !== null) return;
      if (!loaded || !stravaStatus.checked || !intervalsStatus.checked || !macrosfirstStatus.checked) return;
      setTab(fullyConfigured ? "dashboard" : "setup");
    }, [tab, loaded, stravaStatus.checked, intervalsStatus.checked, macrosfirstStatus.checked, fullyConfigured]);
    useEffect(() => {
      if (!loaded || !pendingFirstSync.length) return;
      const ready = { strava: stravaStatus.connected, intervals: intervalsStatus.configured, macrosfirst: macrosfirstStatus.connected };
      const go = pendingFirstSync.filter((id) => ready[id]);
      if (!go.length) return;
      setPendingFirstSync((p) => p.filter((id) => !go.includes(id)));
      if (go.includes("strava")) fetchStrava();
      if (go.includes("intervals")) {
        fetchIntervals();
        fetchFitness({ live: true });
      }
      if (go.includes("macrosfirst")) syncMacrosFirstAndPush();
    }, [loaded, pendingFirstSync, stravaStatus.connected, intervalsStatus.configured, macrosfirstStatus.connected]);
    useEffect(() => {
      const t = setTimeout(() => setTab((cur) => cur != null ? cur : "setup"), 8e3);
      return () => clearTimeout(t);
    }, []);
    const goalParams = useMemo(() => getGoalParams(profile), [profile.goal, profile.buildRatePct, profile.loseRatePct]);
    const targetWindowDays = getTargetWindowDays(profile);
    const trendCorrection = useMemo(
      () => computeTrendCorrection(weightLog, goalParams.sign, goalParams.ratePct, toLocalISODate(/* @__PURE__ */ new Date()), targetWindowDays, getTrendMaxDeficitKcal(profile)),
      [weightLog, goalParams, targetWindowDays, profile.trendMaxDeficitKcal]
    );
    const weightTrendAvg = useMemo(() => computeRollingAvgWeight(weightLog), [weightLog]);
    const weightGoalStatus = useMemo(
      () => computeGoalWeightStatus(profile, weightTrendAvg),
      [profile.goal, profile.targetWeightKg, weightTrendAvg]
    );
    function guessColumnMapping(fields) {
      const guess = (patterns) => fields.find((f) => patterns.some((p) => f.toLowerCase().includes(p))) || "";
      return {
        date: guess(["date"]),
        calories: guess(["calorie", "kcal", "energy"]),
        protein: guess(["protein"]),
        carbs: guess(["carb"]),
        fat: guess(["fat"])
      };
    }
    function handleCSVFile(file) {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (res) => {
          const fields = res.meta.fields || [];
          setColMap(guessColumnMapping(fields));
          setCsvPreview({ fields, rows: res.data });
          setImportError(null);
        },
        error: (err) => setImportError("Could not parse CSV: " + err.message)
      });
    }
    const [scheduleImportError, setScheduleImportError] = useState(null);
    const [scheduleImportNotice, setScheduleImportNotice] = useState(null);
    async function handleScheduleFile(file) {
      setScheduleImportError(null);
      setScheduleImportNotice(null);
      try {
        let parsed;
        try {
          parsed = JSON.parse(await file.text());
        } catch (e) {
          throw new Error(`"${file.name}" isn't valid JSON.`);
        }
        const result = await apiImportScheduleFile(file.name, parsed);
        setSchedule(result.schedule);
        setScheduleImportNotice(
          `Imported "${result.filename}" as source "${result.source}" \u2014 it'll auto-reimport from now on whenever that file's contents change.`
        );
      } catch (e) {
        setScheduleImportError(e.message || "Import failed.");
      }
    }
    async function syncMacrosFirst() {
      if (!macrosfirstStatus.connected) return;
      setMacrosfirstFetching(true);
      setMacrosfirstError(null);
      try {
        const res = await fetch("/api/macrosfirst/sync", { method: "POST" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `MacrosFirst sync failed (${res.status}).`);
        setNutrition((prev) => {
          const next = { ...prev };
          for (const [key, macros] of Object.entries(data.days)) {
            next[key] = { ...normalizeNutritionEntry(next[key]), macrosfirst: macros };
          }
          return next;
        });
        const now = (/* @__PURE__ */ new Date()).toISOString();
        setMacrosfirstLastAutoSync(now);
        storageSet("macrosfirst-last-auto-sync", now);
      } catch (e) {
        setMacrosfirstError(e.message || "Could not reach the local server's MacrosFirst sync.");
      } finally {
        setMacrosfirstFetching(false);
      }
    }
    async function importMappedCSV(preview = csvPreview, map = colMap) {
      var _a, _b, _c, _d, _e, _f;
      if (!preview || !map.date || !map.calories) {
        setImportError("Map at least the date and calories columns first.");
        return;
      }
      setImportError(null);
      const days = {};
      const skippedExamples = [];
      for (const row of preview.rows) {
        const rawDate = row[map.date];
        const d = parseFlexibleDate(rawDate);
        if (!d) {
          if (skippedExamples.length < 3) skippedExamples.push(JSON.stringify(rawDate));
          continue;
        }
        const key = toISODate(d);
        const existing = normalizeNutritionEntry(nutrition[key]);
        days[key] = {
          calories: parseFloat(row[map.calories]) || 0,
          protein: map.protein ? parseFloat(row[map.protein]) || 0 : (_b = (_a = existing.macrosfirst) == null ? void 0 : _a.protein) != null ? _b : 0,
          carbs: map.carbs ? parseFloat(row[map.carbs]) || 0 : (_d = (_c = existing.macrosfirst) == null ? void 0 : _c.carbs) != null ? _d : 0,
          fat: map.fat ? parseFloat(row[map.fat]) || 0 : (_f = (_e = existing.macrosfirst) == null ? void 0 : _e.fat) != null ? _f : 0
        };
      }
      const importedDates = Object.keys(days);
      if (importedDates.length) {
        try {
          await apiSaveNutritionBulk(days);
        } catch (e) {
          setImportError(e.message || "Could not import \u2014 the local server's /api/nutrition/bulk request failed.");
          return;
        }
        setNutrition((prev) => {
          const next = { ...prev };
          for (const key of importedDates) {
            next[key] = { ...normalizeNutritionEntry(next[key]), macrosfirst: days[key] };
          }
          return next;
        });
      }
      setCsvPreview(null);
      if (importedDates.length === 0) {
        setImportNotice(null);
        setImportError(`0 rows imported \u2014 the date column's values couldn't be parsed. Example raw value(s): ${skippedExamples.join(", ")}. Double-check the date column is mapped correctly, or tell me what format that is and I'll add support for it.`);
      } else {
        setImportNotice(`Imported ${importedDates.length} day(s) of nutrition data from MacrosFirst${skippedExamples.length ? ` (${skippedExamples.length} row(s) skipped \u2014 unparseable date)` : ""}. These take priority over any manual entries for the same days.`);
      }
      if (stravaStatus.connected) {
        const missing = importedDates.filter((d) => !stravaData.syncedDates.includes(d));
        if (missing.length) fetchStrava(missing);
      }
      if (intervalsStatus.configured) {
        const missing = importedDates.filter((d) => !intervalsData.syncedDates.includes(d));
        if (missing.length) fetchIntervals(missing);
      }
    }
    async function saveManualDay(date, entry) {
      const merged = await apiSaveNutritionDay(date, entry);
      setNutrition((prev) => ({ ...prev, [date]: merged }));
      if (stravaStatus.connected && !stravaData.syncedDates.includes(date)) fetchStrava([date]);
      if (intervalsStatus.configured && !intervalsData.syncedDates.includes(date)) fetchIntervals([date]);
    }
    async function deleteNutritionDay(date) {
      await apiDeleteNutritionDay(date);
      setNutrition((prev) => {
        const next = { ...prev };
        delete next[date];
        return next;
      });
    }
    async function saveManualWeight(date, kg) {
      const savedKg = await apiSaveWeightDay(date, kg);
      setWeightLog((prev) => ({ ...prev, [date]: savedKg }));
    }
    async function saveRecoveryDay(date, entry) {
      const saved = await apiSaveRecoveryDay(date, entry);
      setRecoveryLog((prev) => {
        const next = { ...prev };
        if (saved) next[date] = saved;
        else delete next[date];
        return next;
      });
    }
    async function deleteRecoveryDay(date) {
      await apiDeleteRecoveryDay(date);
      setRecoveryLog((prev) => {
        const next = { ...prev };
        delete next[date];
        return next;
      });
    }
    async function deleteWeightDay(date) {
      await apiDeleteWeightDay(date);
      setWeightLog((prev) => {
        const next = { ...prev };
        delete next[date];
        return next;
      });
    }
    async function fetchFitness({ live = false, days = dashHistoryDays } = {}) {
      if (!intervalsStatus.configured) return;
      setFitnessFetching(true);
      setFitnessError(null);
      try {
        const today = toLocalISODate(/* @__PURE__ */ new Date());
        const res = await fetch(`/api/intervals/fitness?days=${days}&live=${live}&today=${today}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `intervals.icu fitness request failed (${res.status}).`);
        setFitness({ days: data.days || [], fetchedAt: (/* @__PURE__ */ new Date()).toISOString() });
      } catch (e) {
        setFitnessError(e.message || "Could not load fitness and fatigue from intervals.icu.");
      } finally {
        setFitnessFetching(false);
      }
    }
    useEffect(() => {
      if (loaded && intervalsStatus.configured) fetchFitness({ days: dashHistoryDays });
    }, [loaded, intervalsStatus.configured, dashHistoryDays]);
    async function fetchIntervals(dates) {
      if (!intervalsStatus.configured) return [];
      if (dates && dates.length === 0) return [];
      setFetching(true);
      setFetchError(null);
      try {
        const url = dates && dates.length ? `/api/intervals/activities?dates=${dates.join(",")}` : `/api/intervals/activities?days=${rangeDays}`;
        const res = await fetch(url);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `intervals.icu request failed (${res.status}).`);
        const fetchedAt = (/* @__PURE__ */ new Date()).toISOString();
        let newDates = [];
        setIntervalsData((prev) => {
          const resynced = new Set(data.syncedDates || []);
          const keptActs = prev.activities.filter((a) => !resynced.has((a.start_date_local || a.start_date || "").slice(0, 10)));
          const keptWell = prev.wellness.filter((w) => !resynced.has(w.id || w.date));
          const merged = {
            activities: [...keptActs, ...data.activities],
            wellness: [...keptWell, ...data.wellness],
            syncedDates: Array.from(/* @__PURE__ */ new Set([...prev.syncedDates, ...data.syncedDates || []])).sort()
          };
          storageSet("intervals-cache", { ...merged, fetchedAt });
          return merged;
        });
        newDates = Array.from(new Set(
          data.activities.map((a) => (a.start_date_local || a.start_date || "").slice(0, 10)).filter(Boolean)
        ));
        setLastFetched(fetchedAt);
        return newDates;
      } catch (e) {
        setFetchError(e.message || "Could not reach the local server's intervals.icu proxy.");
        return [];
      } finally {
        setFetching(false);
      }
    }
    async function fetchStrava(dates) {
      if (!stravaStatus.connected) return;
      if (dates && dates.length === 0) return;
      setStravaFetching(true);
      setStravaError(null);
      try {
        const url = dates && dates.length ? `/api/strava/activities?dates=${dates.join(",")}` : `/api/strava/activities?days=${rangeDays}`;
        const res = await fetch(url);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Strava request failed (${res.status}).`);
        const fetchedAt = (/* @__PURE__ */ new Date()).toISOString();
        setStravaData((prev) => {
          const resynced = new Set(data.syncedDates || []);
          const keptOld = prev.activities.filter((a) => !resynced.has((a.start_date_local || "").slice(0, 10)));
          const merged = [...keptOld, ...data.activities];
          const syncedSet = /* @__PURE__ */ new Set([...prev.syncedDates, ...data.syncedDates || []]);
          const next = { activities: merged, syncedDates: Array.from(syncedSet).sort() };
          storageSet("strava-cache", { ...next, fetchedAt });
          return next;
        });
        setStravaLastFetched(fetchedAt);
      } catch (e) {
        setStravaError(e.message || "Could not reach the local server's Strava proxy.");
      } finally {
        setStravaFetching(false);
      }
    }
    async function pullAll() {
      await Promise.all([fetchIntervals(), fetchStrava()]);
      setTab("dashboard");
    }
    function requestMacrosFirstTargetPush() {
      if (macrosfirstStatus.connected && macrosfirstStatus.pushTargets) setMacrosfirstPushRequest((n) => n + 1);
    }
    async function syncMacrosFirstAndPush() {
      await syncMacrosFirst();
      requestMacrosFirstTargetPush();
    }
    async function setMacrosfirstPushTargets(enabled) {
      if (enabled && !confirm(
        "Write this app's daily calorie and macro targets into MacrosFirst every time you Sync (and on the nightly auto-sync)?\n\nMacrosFirst stores targets per weekday, so each sync rewrites the next 7 days. If your MacrosFirst plan is on Autopilot or Copilot, the first push switches it to Manual and MacrosFirst stops recalculating it weekly."
      )) return;
      setMacrosfirstPushError(null);
      try {
        const res = await fetch("/api/macrosfirst/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pushTargets: enabled })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Couldn't save the setting (${res.status}).`);
        setMacrosfirstStatus((s) => ({ ...s, pushTargets: data.pushTargets }));
        if (data.pushTargets) setMacrosfirstPushRequest((n) => n + 1);
      } catch (e) {
        setMacrosfirstPushError(e.message || "Couldn't save the setting.");
      }
    }
    const [syncAllRunning, setSyncAllRunning] = useState(false);
    const [syncAllFinishedAt, setSyncAllFinishedAt] = useState(null);
    async function syncAll() {
      setSyncAllRunning(true);
      try {
        await Promise.all([fetchIntervals(), fetchFitness({ live: true }), fetchStrava(), syncMacrosFirst()]);
        requestMacrosFirstTargetPush();
        if (profile.raceTrainingMode) recalibrateRaceTraining();
      } finally {
        setSyncAllRunning(false);
        setSyncAllFinishedAt((/* @__PURE__ */ new Date()).toISOString());
      }
    }
    const matchedKcalRates = useMemo(
      () => buildMatchedKcalRates(schedule, stravaData, intervalsData, matchOverrides, kcalOverrides),
      [schedule, stravaData, intervalsData, matchOverrides, kcalOverrides]
    );
    const dailyRows = useMemo(() => {
      var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k;
      if (!bmr) return [];
      const wellByDate = {};
      for (const w of intervalsData.wellness) {
        const d = w.id || w.date;
        if (d) wellByDate[d] = w;
      }
      const actByDate = {};
      for (const a of intervalsData.activities) {
        const d = (a.start_date_local || a.start_date || "").slice(0, 10);
        if (!d) continue;
        if (!actByDate[d]) actByDate[d] = [];
        actByDate[d].push(a);
      }
      const stravaByDate = {};
      for (const a of stravaData.activities) {
        const d = (a.start_date_local || "").slice(0, 10);
        if (!d) continue;
        if (!stravaByDate[d]) stravaByDate[d] = [];
        stravaByDate[d].push(a);
      }
      const stravaSyncedSet = new Set(stravaData.syncedDates);
      const todayKey = toLocalISODate(/* @__PURE__ */ new Date());
      const sortedWeightKeys = Object.keys(weightLog).sort();
      const libraryByDate = {};
      for (const a of getActivityLibrary(stravaData, intervalsData, kcalOverrides)) (libraryByDate[a.date] || (libraryByDate[a.date] = [])).push(a);
      const days = [];
      const rt = rtModel(profile, rtCal);
      const rtActive = !!(rt && rt.active);
      const rtNeat = rtActive ? rt.neat : null;
      const rtScale = rtActive ? rt.scale : null;
      const rtGut = getRtGutCarbGPerH(profile);
      let carryRepaymentKcal = 0;
      for (let i = rangeDays - 1 + targetWindowDays; i >= -FORWARD_DAYS; i--) {
        const d = daysAgo(i);
        const key = toLocalISODate(d);
        const anchorKey = targetAnchorKey(key, todayKey);
        const stravaActs = stravaByDate[key] || [];
        const intervalsActs = actByDate[key] || [];
        const stravaSynced = stravaSyncedSet.has(key);
        const scheduledSessions = getScheduledSessionsForDate(schedule, key);
        const carbLoad = getCarbLoadState(schedule, key);
        const upcomingRace = getUpcomingRace(schedule, key);
        const raceToday = upcomingRace && upcomingRace.raceDate === key ? upcomingRace : null;
        const weightForDay = (_b = (_a = weightLog[key]) != null ? _a : weightOnOrBefore(weightLog, sortedWeightKeys, key)) != null ? _b : parseFloat(profile.weightKg) || null;
        let exerciseKcal = 0, epocKcal = 0, source = null;
        const plannedKcalById = /* @__PURE__ */ new Map();
        let durationSec = 0, ifWeightedSum = 0;
        if (stravaActs.length) {
          source = "strava";
          for (const a of stravaActs) {
            const kcal = effectiveActivityKcal("strava", a, kcalOverrides);
            exerciseKcal += kcal;
            const IF = stravaIntensityFactor(a);
            epocKcal += kcal * epocFactorFor(IF) * profile.epocSensitivity;
            durationSec += a.moving_time || 0;
            ifWeightedSum += IF * (a.moving_time || 0);
          }
        } else if (intervalsActs.length) {
          source = "intervals";
          for (const a of intervalsActs) {
            const kcal = effectiveActivityKcal("intervals", a, kcalOverrides);
            exerciseKcal += kcal;
            const IF = intensityFactor(a);
            epocKcal += kcal * epocFactorFor(IF) * profile.epocSensitivity;
            durationSec += a.moving_time || 0;
            ifWeightedSum += IF * (a.moving_time || 0);
          }
        } else if (scheduledSessions.length) {
          source = "planned";
          for (const s of scheduledSessions) {
            const baseIF = s.sourceActivity ? s.sourceActivity.intensityFactor : ZONES[s.zone - 1].if;
            const cost = plannedSessionCost(s, s.durationMin, weightForDay, matchedKcalRates, rt);
            const kcal = cost.kcal;
            plannedKcalById.set(s.id, cost);
            exerciseKcal += kcal;
            epocKcal += kcal * epocFactorFor(baseIF) * profile.epocSensitivity;
            durationSec += s.durationMin * 60;
            ifWeightedSum += baseIF * (s.durationMin * 60);
          }
        } else if (raceToday) {
          source = "planned";
          const raceIF = raceToday.sourceActivity ? raceToday.sourceActivity.intensityFactor : ZONES[raceToday.zone - 1].if;
          const kcal = plannedSessionCost(raceToday, raceToday.durationMin, weightForDay, matchedKcalRates, rt).kcal;
          exerciseKcal += kcal;
          epocKcal += kcal * epocFactorFor(raceIF) * profile.epocSensitivity;
          durationSec += raceToday.durationMin * 60;
          ifWeightedSum += raceIF * (raceToday.durationMin * 60);
        } else if (stravaSynced) {
          source = "strava";
        }
        let stackedKcal = 0;
        const stackedSessions = [];
        if ((source === "strava" || source === "intervals") && key >= todayKey && scheduledSessions.some((s) => s.stackOnActuals)) {
          const plannedItems = raceToday ? [{ ...raceToday, isRace: true }, ...scheduledSessions] : scheduledSessions;
          const { pairs } = matchDayActivities(plannedItems, libraryByDate[key] || [], (matchOverrides || {})[key]);
          for (const { planned: s, actual } of pairs) {
            if (actual || s.isRace || !s.stackOnActuals) continue;
            const baseIF = s.sourceActivity ? s.sourceActivity.intensityFactor : ZONES[s.zone - 1].if;
            const cost = plannedSessionCost(s, s.durationMin, weightForDay, matchedKcalRates, rt);
            plannedKcalById.set(s.id, cost);
            exerciseKcal += cost.kcal;
            epocKcal += cost.kcal * epocFactorFor(baseIF) * profile.epocSensitivity;
            durationSec += s.durationMin * 60;
            ifWeightedSum += baseIF * (s.durationMin * 60);
            stackedKcal += cost.kcal;
            stackedSessions.push(s);
          }
        }
        const durationMin = durationSec / 60;
        const avgIF = durationSec > 0 ? ifWeightedSum / durationSec : 0.5;
        const goalParamsForDay = getGoalParamsForDate(profile, key);
        const windowWeights = weightEntriesInWindow(weightLog, anchorKey, targetWindowDays);
        const windowAvgWeight = windowWeights.length ? windowWeights.reduce((sum, [, kg]) => sum + kg, 0) / windowWeights.length : null;
        const bmrWeight = goalParamsForDay.sign === 0 ? windowAvgWeight != null ? windowAvgWeight : weightForDay : weightForDay;
        const dayBmr = bmrWeight ? calcBMR(profile.sex, bmrWeight, parseFloat(profile.heightCm), parseFloat(profile.age)) : bmr;
        const w = wellByDate[key];
        const ctl = (_c = w == null ? void 0 : w.ctl) != null ? _c : null;
        const atl = (_d = w == null ? void 0 : w.atl) != null ? _d : null;
        const tsb = ctl !== null && atl !== null ? ctl - atl : null;
        let fatigueBuffer = profile.fatigueBuffer && tsb !== null && tsb < -10 ? dayBmr * 0.05 : 0;
        let baseline = profile.neatMode === "offset" ? dayBmr + (parseFloat(profile.neatOffset) || 0) : dayBmr * (parseFloat(profile.neatFactor) || 1.15);
        if (rtActive) {
          baseline = dayBmr * rtNeat;
          epocKcal = exerciseKcal * (rtScale - 1);
          fatigueBuffer = 0;
        }
        const demand = baseline + exerciseKcal + epocKcal + fatigueBuffer;
        const nutritionEntry = effectiveNutritionEntry(nutrition[key]);
        const nutritionSource = nutritionEntry ? normalizeNutritionEntry(nutrition[key]).macrosfirst ? "macrosfirst" : "manual" : null;
        const intake = (_e = nutritionEntry == null ? void 0 : nutritionEntry.calories) != null ? _e : null;
        const goalAdjustmentKcal = weightForDay ? goalParamsForDay.sign * (goalParamsForDay.ratePct / 100) * weightForDay * KCAL_PER_KG_TISSUE / 7 : 0;
        const dayTrend = computeTrendCorrection(weightLog, goalParamsForDay.sign, goalParamsForDay.ratePct, anchorKey, targetWindowDays, getTrendMaxDeficitKcal(profile));
        const dayTrendCorrection = profile.trendCalibration ? dayTrend : null;
        const calibrationKcal = dayTrendCorrection && !dayTrendCorrection.insufficient ? dayTrendCorrection.correctionKcal : 0;
        const baseTarget = demand + goalAdjustmentKcal + calibrationKcal;
        const recreational = isRecreationalCarbs(profile);
        const recLoadMin = recreational ? recreationalLoadMin(durationMin, avgIF) : 0;
        const recCarbGPerKg = recreational ? recreationalCarbGPerKg(recLoadMin) : null;
        const fuelTier = recreational ? classifyRecreationalTier(recLoadMin) : classifyTrainingTier(durationMin);
        const tomorrowKey = toLocalISODate(daysAgo(i - 1));
        const tomorrowSessions = getScheduledSessionsForDate(schedule, tomorrowKey);
        const preloadSession = tomorrowSessions.filter((s) => isPreloadWorthy(s, recreational)).sort((a, b) => b.durationMin - a.durationMin)[0];
        const preloadTier = preloadSession && !recreational ? classifyTrainingTier(preloadSession.durationMin) : null;
        const recPreloadGPerKg = preloadSession && recreational ? recreationalCarbGPerKg(recreationalLoadMin(
          preloadSession.durationMin,
          preloadSession.sourceActivity ? preloadSession.sourceActivity.intensityFactor : ZONES[preloadSession.zone - 1].if
        )) : null;
        const preloading = recreational ? recPreloadGPerKg !== null && recPreloadGPerKg > recCarbGPerKg : !!(preloadTier && FUEL_TIERS.indexOf(preloadTier) > FUEL_TIERS.indexOf(fuelTier));
        const raceLoading = !!carbLoad;
        const effectiveTier = raceLoading ? FUEL_TIERS[FUEL_TIERS.length - 1] : preloading && preloadTier ? preloadTier : fuelTier;
        const blend = intensityBlend(avgIF);
        const effectiveBlend = raceLoading ? 1 : blend;
        const iocCarbGPerKg = recreational ? recCarbGPerKg : fuelTier.carbLo + (fuelTier.carbHi - fuelTier.carbLo) * blend;
        const rtCarbGPerKg = rtActive ? Math.max(iocCarbGPerKg, rtCarbGPerKgForLoad(exerciseKcal + epocKcal)) : null;
        const normalCarbTargetG = weightForDay ? weightForDay * (rtActive ? rtCarbGPerKg : iocCarbGPerKg) : null;
        const preloadCapGPerKg = parseFloat(profile.maxPreloadCarbGPerKg) || 12;
        let effectiveCarbGPerKg = effectiveTier.carbLo + (effectiveTier.carbHi - effectiveTier.carbLo) * effectiveBlend;
        if (recreational && !raceLoading) effectiveCarbGPerKg = preloading ? recPreloadGPerKg : recCarbGPerKg;
        if (preloading || raceLoading) effectiveCarbGPerKg = Math.min(effectiveCarbGPerKg, preloadCapGPerKg);
        if (rtActive) effectiveCarbGPerKg = preloading || raceLoading ? Math.max(rtCarbGPerKg, effectiveCarbGPerKg) : rtCarbGPerKg;
        let carbTargetG = weightForDay ? weightForDay * effectiveCarbGPerKg : null;
        const extraCarbKcal = (preloading || raceLoading) && carbTargetG !== null && normalCarbTargetG !== null && carbTargetG > normalCarbTargetG ? (carbTargetG - normalCarbTargetG) * 4 : 0;
        const borrowRatio = Math.min(1, Math.max(0, parseFloat(profile.preloadBorrowRatio)));
        const borrowedKcal = raceLoading ? extraCarbKcal : extraCarbKcal * (isNaN(borrowRatio) ? 1 : borrowRatio);
        const repaidKcal = carryRepaymentKcal;
        const rtLightTrainingDay = rtActive && exerciseKcal > 0 && exerciseKcal + epocKcal <= getRtLightDayMaxKcal(profile) && !preloading && !raceLoading;
        const rtFloorKcal = rtActive && exerciseKcal > 0 ? demand + (rtLightTrainingDay ? Math.min(0, calibrationKcal) : 0) : 0;
        const carbDrivenTargetRaw = baseTarget - repaidKcal + borrowedKcal;
        const carbDrivenTarget = rtActive ? Math.max(carbDrivenTargetRaw, rtFloorKcal) : carbDrivenTargetRaw;
        const proteinWeightKg = parseFloat(profile.targetWeightKg) || weightForDay;
        const proteinTargetG = proteinWeightKg ? proteinWeightKg * (parseFloat(profile.proteinGPerKg) || 1) : null;
        const carbLoadFatFloorPct = parseFloat(profile.carbLoadFatFloorPct);
        const fatFloorG = raceLoading ? carbDrivenTarget * (isNaN(carbLoadFatFloorPct) ? 10 : carbLoadFatFloorPct) / 100 / 9 : preloading && !recreational ? Math.max(carbDrivenTarget * 0.2 / 9, parseFloat(profile.minFatG) || 100) : carbDrivenTarget * 0.2 / 9;
        if (recreational && !preloading && !raceLoading && carbTargetG !== null) {
          const roomCarbG = (carbDrivenTarget - (proteinTargetG || 0) * 4 - fatFloorG * 9) / 4;
          carbTargetG = Math.max(weightForDay * RECREATIONAL_MIN_CARB_G_PER_KG, Math.min(carbTargetG, roomCarbG));
        }
        const fatRemainderG = (carbDrivenTarget - (carbTargetG || 0) * 4 - (proteinTargetG || 0) * 4) / 9;
        const fatTargetG = weightForDay ? Math.max(fatFloorG, fatRemainderG) : null;
        const macroFloorKcal = (carbTargetG || 0) * 4 + (proteinTargetG || 0) * 4 + (fatTargetG || 0) * 9;
        const target = weightForDay ? Math.max(carbDrivenTarget, macroFloorKcal) : carbDrivenTarget;
        const debtStrategy = profile.preloadDebtStrategy || "absorb";
        let carbTargetGDisplay = carbTargetG;
        let fatTargetGDisplay = fatTargetG;
        let targetDisplay = target;
        if (debtStrategy === "flexCarbs" && !preloading && !raceLoading && carbTargetG !== null && target > carbDrivenTarget) {
          const carbFlexFloorG = Math.min(carbTargetG, weightForDay * (recreational ? RECREATIONAL_MIN_CARB_G_PER_KG : fuelTier.carbLo));
          const neededCarbTargetG = (carbDrivenTarget - (proteinTargetG || 0) * 4 - fatFloorG * 9) / 4;
          carbTargetGDisplay = Math.max(carbFlexFloorG, Math.min(carbTargetG, neededCarbTargetG));
          const fatRemainderGDisplay = (carbDrivenTarget - carbTargetGDisplay * 4 - (proteinTargetG || 0) * 4) / 9;
          fatTargetGDisplay = Math.max(fatFloorG, fatRemainderGDisplay);
          const macroFloorKcalDisplay = carbTargetGDisplay * 4 + (proteinTargetG || 0) * 4 + fatTargetGDisplay * 9;
          targetDisplay = Math.max(carbDrivenTarget, macroFloorKcalDisplay);
        }
        const isFutureOrToday = key >= todayKey;
        let floorExcessKcal = preloading && !raceLoading && target > carbDrivenTarget ? target - carbDrivenTarget : 0;
        let carbRepaymentKcal = raceLoading ? 0 : borrowedKcal;
        if (!raceLoading && preloading && !isFutureOrToday && carbTargetG) {
          const actualCarbsG = (_f = nutritionEntry == null ? void 0 : nutritionEntry.carbs) != null ? _f : 0;
          const attainment = Math.min(1, Math.max(0, actualCarbsG / carbTargetG));
          carbRepaymentKcal *= attainment;
        }
        if (!raceLoading && preloading && !isFutureOrToday && fatTargetG) {
          const actualFatG = (_g = nutritionEntry == null ? void 0 : nutritionEntry.fat) != null ? _g : 0;
          const fatAttainment = Math.min(1, Math.max(0, actualFatG / fatTargetG));
          floorExcessKcal *= fatAttainment;
        }
        const newDebtToday = carbRepaymentKcal + (raceLoading ? 0 : floorExcessKcal);
        if (debtStrategy === "rolloverCapped") {
          const targetWithoutRepayBase = weightForDay ? Math.max(baseTarget + borrowedKcal, macroFloorKcal) : baseTarget + borrowedKcal;
          const targetWithoutRepay = rtActive ? Math.max(targetWithoutRepayBase, rtFloorKcal) : targetWithoutRepayBase;
          const realizedRepayment = targetWithoutRepay - target;
          const unrealizedRepayment = Math.max(0, repaidKcal - realizedRepayment);
          carryRepaymentKcal = Math.min(newDebtToday + unrealizedRepayment, ROLLOVER_DEBT_CAP_KCAL);
        } else {
          carryRepaymentKcal = newDebtToday;
        }
        const gap = intake !== null && !isFutureOrToday ? intake - targetDisplay : null;
        const trainingMissing = !stravaSynced && intervalsActs.length === 0 && source !== "planned";
        const nutritionMissing = intake === null;
        const weightMissing = weightLog[key] === void 0;
        if (i > rangeDays - 1) continue;
        days.push({
          date: key,
          label: d.toLocaleDateString(void 0, { month: "short", day: "numeric" }),
          bmr: dayBmr,
          baseline,
          exerciseKcal,
          epocKcal,
          fatigueBuffer,
          demand,
          target: targetDisplay,
          intake,
          gap,
          tsb,
          source,
          weight: (_h = weightLog[key]) != null ? _h : null,
          protein: (_i = nutritionEntry == null ? void 0 : nutritionEntry.protein) != null ? _i : null,
          carbs: (_j = nutritionEntry == null ? void 0 : nutritionEntry.carbs) != null ? _j : null,
          fat: (_k = nutritionEntry == null ? void 0 : nutritionEntry.fat) != null ? _k : null,
          nutritionSource,
          activityCount: stravaActs.length || intervalsActs.length || scheduledSessions.length,
          trainingMissing: trainingMissing && !isFutureOrToday,
          nutritionMissing: nutritionMissing && !isFutureOrToday,
          weightMissing: weightMissing && !isFutureOrToday,
          durationMin,
          fuelTier,
          carbTargetG: carbTargetGDisplay,
          proteinTargetG,
          fatTargetG: fatTargetGDisplay,
          isFutureOrToday,
          scheduledSessions,
          preloading,
          preloadSession,
          borrowedKcal,
          repaidKcal,
          stackedKcal,
          stackedSessions,
          // planned-but-not-yet-synced sessions counted on top of synced ones
          // Every term that sums to this day's Target, in the order the model
          // applies them — the Target vs. intake tooltip renders it as a
          // stack-up. The floor terms are whatever the Race Training under-fueling
          // floor and the macro (fat) floor / debt strategy added on top, so
          // the parts always sum exactly to the displayed Target.
          targetStack: {
            bmr: dayBmr,
            neat: baseline - dayBmr,
            exercise: exerciseKcal - stackedKcal,
            stacked: stackedKcal,
            epoc: epocKcal,
            fatigue: fatigueBuffer,
            demand,
            goal: goalAdjustmentKcal,
            calibration: calibrationKcal,
            repaid: -repaidKcal,
            borrowed: borrowedKcal,
            rtFloor: carbDrivenTarget - carbDrivenTargetRaw,
            macroFloor: targetDisplay - carbDrivenTarget,
            macroFloorWhy: macroFloorReason(targetDisplay - carbDrivenTarget, carbDrivenTarget, carbTargetGDisplay, proteinTargetG, fatTargetGDisplay, weightForDay, raceLoading, preloading && !recreational, parseFloat(profile.minFatG) || 100),
            target: targetDisplay,
            rt: rtActive
          },
          raceLoading,
          race: (carbLoad == null ? void 0 : carbLoad.race) || raceToday || null,
          // Weight-change rate over this day's fixed target window (same
          // regression the trend correction uses), and the goal's rate.
          actualRateKgWk: dayTrend.insufficient ? null : dayTrend.actualWeeklyRateKg,
          goalRateKgWk: dayTrend.insufficient ? weightForDay ? goalParamsForDay.sign * (goalParamsForDay.ratePct / 100) * weightForDay : null : dayTrend.targetWeeklyRateKg,
          ...rtActive ? {
            rtGoalKcal: goalAdjustmentKcal,
            rtTrendKcal: calibrationKcal,
            rtGoalSign: goalParamsForDay.sign,
            rtMode: true,
            rtCarbGPerKg,
            rtFloorKcal,
            rtLightTrainingDay,
            rtFloorApplied: rtFloorKcal > 0 && carbDrivenTargetRaw < rtFloorKcal
          } : null,
          // Fueling minimums by effort shape — guidance only, shown whenever
          // the mode is on (personal or standard session costs alike).
          ...rt ? {
            rtFueling: source === "planned" || stackedSessions.length ? rtSessionFueling(source === "planned" ? scheduledSessions : stackedSessions, (l) => plannedKcalById.get(l.id) || plannedSessionCost(l, l.durationMin, weightForDay, matchedKcalRates, rt), weightForDay, rtGut) : [],
            rtPlannedPersonal: [...plannedKcalById.values()].filter((v) => v.personalized).length,
            rtPlannedTotal: plannedKcalById.size,
            rtKeySessions: scheduledSessions.filter(rtIsKeySession)
          } : null
        });
      }
      return days;
    }, [intervalsData, stravaData, nutrition, weightLog, schedule, bmr, profile, rangeDays, targetWindowDays, matchedKcalRates, rtCal, kcalOverrides, matchOverrides]);
    useEffect(() => {
      if (!macrosfirstPushRequest || !macrosfirstStatus.pushTargets) return;
      const todayKey = toLocalISODate(/* @__PURE__ */ new Date());
      const targets = {};
      for (const r of dailyRows) {
        if (r.date < todayKey) continue;
        const t = { calories: r.target, protein: r.proteinTargetG, carbs: r.carbTargetG, fat: r.fatTargetG };
        if (Object.values(t).every((v) => Number.isFinite(v) && v >= 0)) targets[r.date] = t;
      }
      if (!Object.keys(targets).length) {
        setMacrosfirstPushError("No targets to send to MacrosFirst yet. Finish the athlete profile, then Sync again.");
        return;
      }
      let cancelled = false;
      setMacrosfirstPushing(true);
      setMacrosfirstPushError(null);
      (async () => {
        try {
          const res = await fetch("/api/macrosfirst/push-targets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            // The server's clock may be UTC (Docker), so it takes "today" from ours.
            body: JSON.stringify({ targets, tzOffsetMin: -(/* @__PURE__ */ new Date()).getTimezoneOffset() })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `Pushing targets to MacrosFirst failed (${res.status}).`);
          if (cancelled) return;
          setMacrosfirstStatus((s) => ({ ...s, lastTargetPush: data }));
          const c = data.todayCheck;
          if (c && !c.matches) {
            const line2 = (t) => `${fmt(t.calories)} kcal, P ${fmt(t.protein)} / C ${fmt(t.carbs)} / F ${fmt(t.fat)} g`;
            setMacrosfirstPushError(`MacrosFirst still shows ${line2(c.macrosfirst)} for today (${c.date}); this app sent ${line2(c.sent)}. MacrosFirst may keep a day's target fixed once the day has started.`);
          }
        } catch (e) {
          if (!cancelled) setMacrosfirstPushError(e.message || "Couldn't reach the local server to push targets.");
        } finally {
          if (!cancelled) setMacrosfirstPushing(false);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [macrosfirstPushRequest]);
    const rtStatus = useMemo(() => {
      const rt = rtModel(profile, rtCal);
      if (!rt) return null;
      const todayKey = toLocalISODate(/* @__PURE__ */ new Date());
      const past = dailyRows.filter((r) => r.date < todayKey && r.intake !== null).slice(-7);
      const avgIntake = past.length ? past.reduce((s, r) => s + r.intake, 0) / past.length : null;
      const avgDemand = past.length ? past.reduce((s, r) => s + r.demand, 0) / past.length : null;
      const rollingGap = avgIntake !== null ? avgIntake - avgDemand : null;
      const trend = rtWeightTrend(weightLog);
      const today = dailyRows.find((r) => r.date === todayKey) || null;
      const upcoming = dailyRows.filter((r) => r.date >= todayKey);
      const recentKey = dailyRows.filter((r) => r.date <= todayKey && r.date >= shiftDateKey(todayKey, -1) && r.rtKeySessions && r.rtKeySessions.length);
      return {
        active: rt.active,
        cal: rt.cal,
        nDays: past.length,
        avgIntake,
        avgDemand,
        rollingGap,
        underfueled: rt.active && rollingGap !== null && past.length >= 4 && rollingGap < -RT_UNDERFUEL_KCAL,
        trend,
        weightFalling: rt.active && !!(trend && trend.pctPerWeek < -RT_WEIGHT_DROP_PCT_PER_WEEK),
        today,
        remainingKcal: today ? today.target - (today.intake || 0) : null,
        remainingCarbG: today && today.carbTargetG !== null ? today.carbTargetG - (today.carbs || 0) : null,
        remainingProteinG: today && today.proteinTargetG !== null ? today.proteinTargetG - (today.protein || 0) : null,
        upcoming,
        recentKey,
        weightKg: parseFloat(profile.weightKg) || null,
        goalFloor: rtGoalFloorSummary(upcoming)
      };
    }, [dailyRows, weightLog, profile, rtCal]);
    const summary = useMemo(() => {
      const withIntake = dailyRows.filter((d) => d.intake !== null);
      const withGap = dailyRows.filter((d) => d.gap !== null);
      const trainingMissingDays = dailyRows.filter((d) => d.trainingMissing).length;
      const nutritionMissingDays = dailyRows.filter((d) => d.nutritionMissing).length;
      if (!withIntake.length) return { trainingMissingDays, nutritionMissingDays, noIntake: true };
      const avgGap = withGap.length ? withGap.reduce((s, d) => s + d.gap, 0) / withGap.length : null;
      const avgDemand = dailyRows.reduce((s, d) => s + d.demand, 0) / dailyRows.length;
      const avgTarget = dailyRows.reduce((s, d) => s + d.target, 0) / dailyRows.length;
      const avgIntake = withIntake.reduce((s, d) => s + d.intake, 0) / withIntake.length;
      const deficitDays = withGap.filter((d) => d.gap < -300).length;
      return { avgGap, avgDemand, avgTarget, avgIntake, deficitDays, trackedDays: withGap.length, trainingMissingDays, nutritionMissingDays };
    }, [dailyRows]);
    const fuelingByTier = useMemo(() => {
      const groups = {};
      for (const d of dailyRows) {
        if (d.carbTargetG === null || d.isFutureOrToday) continue;
        if (d.carbs === null && d.protein === null) continue;
        const key = d.fuelTier.tier;
        if (!groups[key]) groups[key] = { tier: key, label: d.fuelTier.label, days: [] };
        groups[key].days.push(d);
      }
      return carbTiersFor(profile).map((t) => groups[t.tier]).filter(Boolean).map((g) => {
        const n = g.days.length;
        const avgCarb = g.days.reduce((s, d) => {
          var _a;
          return s + ((_a = d.carbs) != null ? _a : 0);
        }, 0) / n;
        const avgCarbTarget = g.days.reduce((s, d) => s + d.carbTargetG, 0) / n;
        const avgProtein = g.days.reduce((s, d) => {
          var _a;
          return s + ((_a = d.protein) != null ? _a : 0);
        }, 0) / n;
        const avgProteinTarget = g.days.reduce((s, d) => s + d.proteinTargetG, 0) / n;
        const avgFat = g.days.reduce((s, d) => {
          var _a;
          return s + ((_a = d.fat) != null ? _a : 0);
        }, 0) / n;
        const avgFatTarget = g.days.reduce((s, d) => {
          var _a;
          return s + ((_a = d.fatTargetG) != null ? _a : 0);
        }, 0) / n;
        return { ...g, n, avgCarb, avgCarbTarget, avgProtein, avgProteinTarget, avgFat, avgFatTarget };
      });
    }, [dailyRows, profile]);
    return /* @__PURE__ */ React.createElement("div", { style: { background: ink, minHeight: "100vh", color: paper, fontFamily: body } }, /* @__PURE__ */ React.createElement("style", null, `
        * { box-sizing: border-box; }
        input, select, button { font-family: ${body}; }
        input:focus, select:focus { outline: 2px solid ${cyan}; outline-offset: 1px; }
        .card { background: ${panel}; border: 1px solid ${line}; border-radius: 6px; }
        .panel-head { width: 100%; display: flex; align-items: center; gap: 9px; padding: 16px 22px; background: none; border: none; color: ${paper}; cursor: pointer; text-align: left; font: inherit; flex-wrap: wrap; }
        .panel-head:hover { background: ${panel2}; }
        .panel-head:focus-visible { outline: 2px solid ${cyan}; outline-offset: -2px; }
        .panel-summary { margin-left: auto; font-size: 11.5px; color: ${dim}; font-family: ${mono}; }
        .cal-day { position: relative; }
        .cal-add, .chip-del { opacity: 0; transition: opacity 0.12s; }
        .cal-day:hover .cal-add, .cal-add:focus-visible { opacity: 1; }
        .cal-chip-wrap { position: relative; min-width: 0; }
        .cal-chip-wrap:hover .chip-del, .chip-del:focus-visible { opacity: 1; }
        @media (hover: none) { .cal-add, .chip-del { opacity: 1; } }
        @media (max-width: 700px) { .chip-del { display: none; } }
        .modal-body table.data thead th { position: sticky; top: 0; background: ${panel}; z-index: 1; }
        .cal-week .cal-chip-text { display: inline !important; }
        .cal-week .cal-chip-emoji { display: none !important; }
        .cal-week .cal-chip-wrap:has(.cal-chip-kcal) > div:first-child { padding-right: 20px !important; }
        @media (max-width: 700px) { .cal-week .chip-del { display: flex; } }
        .subtab { padding: 7px 14px; border-radius: 4px; font-size: 12.5px; font-weight: 600; cursor: pointer; border: 1px solid ${line}; background: transparent; color: ${dim}; }
        .subtab.active { background: ${panel2}; color: ${cyan}; border-color: ${cyan}; }
        .fieldlabel { font-size: 11px; text-transform: uppercase; letter-spacing: 0.07em; color: ${dim}; margin-bottom: 6px; display:block; font-weight:600; }
        .inp { width: 100%; background: ${panel2}; border: 1px solid ${line}; color: ${paper}; border-radius: 4px; padding: 9px 10px; font-size: 14px; font-family: ${mono}; }
        .navbtn { display:flex; align-items:center; gap:8px; padding: 10px 14px; border-radius: 5px; cursor:pointer; font-size:13px; font-weight:600; border:1px solid transparent; }
        .navbtn.active { background: ${panel2}; border-color: ${line}; color: ${cyan}; }
        .navbtn:not(.active) { color: ${dim}; }
        .navbtn:not(.active):hover { color: ${paper}; }
        .btn-primary { background: ${cyan}; color: ${ink}; border:none; padding: 10px 18px; border-radius: 4px; font-weight:700; font-size: 13px; cursor:pointer; letter-spacing:0.02em; display:inline-flex; align-items:center; gap:7px; }
        .btn-primary:disabled { opacity: 0.5; cursor: default; }
        .btn-link { background: none; border: none; padding: 0; color: ${cyan}; cursor: pointer; font-size: inherit; font-family: inherit; text-decoration: underline; }
        .btn-ghost { background: transparent; color: ${paper}; border: 1px solid ${line}; padding: 9px 16px; border-radius: 4px; font-weight:600; font-size: 13px; cursor:pointer; }
        table.data { width:100%; border-collapse: collapse; font-family: ${mono}; font-size: 12.5px; }
        table.data th { text-align:right; padding: 8px 10px; color: ${dim}; font-weight:600; border-bottom: 1px solid ${line}; text-transform:uppercase; font-size:10.5px; letter-spacing:0.05em; position: sticky; top: 0; background: ${panel}; z-index: 1; }
        table.data td { text-align:right; padding: 7px 10px; border-bottom: 1px solid ${line}; }
        table.data th:first-child, table.data td:first-child { text-align:left; font-family: ${body}; }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .spin { animation: spin 1s linear infinite; }
        .cal-chip-emoji { display: none; }
        .cal-chip-time { font-weight: 700; opacity: 0.8; }
        @media (max-width: 700px) {
          .cal-chip-text { display: none; }
          .cal-chip-emoji { display: inline; }
          .cal-month { grid-template-columns: repeat(7, minmax(0, 1fr)) !important; }
          .cal-month .cal-wk-head { display: none; }
          .cal-month .cal-wk-done { grid-column: 1 / -1; flex-direction: row !important; justify-content: flex-start !important; width: auto !important; padding: 4px 8px !important; gap: 10px !important; }
          .cal-month .cal-wk-done svg { width: 34px; height: 34px; }
          .cal-month .cal-wk-legend { flex-direction: row !important; flex-wrap: wrap; column-gap: 10px !important; }
          .cal-month .cal-limit-text { display: none; }
        }
        * { scrollbar-color: ${line} transparent; scrollbar-width: thin; }
        *::-webkit-scrollbar { width: 10px; height: 10px; background: transparent; }
        *::-webkit-scrollbar-track { background: transparent; }
        *::-webkit-scrollbar-thumb { background: ${line}; border-radius: 6px; border: 2px solid transparent; background-clip: padding-box; }
        *::-webkit-scrollbar-thumb:hover { background: ${dim}; background-clip: padding-box; }
        *::-webkit-scrollbar-corner { background: transparent; }
      `), /* @__PURE__ */ React.createElement("div", { style: { borderBottom: `1px solid ${line}` } }, /* @__PURE__ */ React.createElement("div", { style: { padding: "14px clamp(12px, 4vw, 28px)", maxWidth: 1400, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", rowGap: 10 } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10 } }, /* @__PURE__ */ React.createElement("img", { src: "/logo-header.png", alt: "", width: 28, height: 28, style: { borderRadius: 6, display: "block" } }), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 700, fontSize: 17, letterSpacing: "-0.01em" } }, "Fourth Discipline"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, fontFamily: mono, marginTop: 1 } }, "swim \xB7 bike \xB7 run \xB7 fuel \u2014 local build"))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" } }, [
      { id: "setup", label: "Setup", icon: ICONS.settings },
      { id: "import", label: "Log", icon: ICONS.upload },
      { id: "schedule", label: "Schedule", icon: ICONS.calendar },
      { id: "designer", label: "Designer", icon: ICONS.barChart },
      { id: "dashboard", label: "Dashboard", icon: ICONS.activity },
      { id: "coach", label: "Coach", icon: ICONS.user }
    ].map(({ id, label, icon }) => /* @__PURE__ */ React.createElement("div", { key: id, className: `navbtn ${tab === id ? "active" : ""}`, onClick: () => setTab(id) }, /* @__PURE__ */ React.createElement(Icon, { path: icon, size: 14 }), " ", label)), /* @__PURE__ */ React.createElement(
      "div",
      {
        className: "navbtn",
        onClick: toggleUnits,
        title: units === "imperial" ? "Switch to metric (kg/cm)" : "Switch to imperial (lb/in)",
        "aria-label": "Toggle unit system",
        style: { marginLeft: 6 }
      },
      units === "imperial" ? "LB" : "KG"
    ), /* @__PURE__ */ React.createElement(
      "div",
      {
        className: "navbtn",
        onClick: toggleTheme,
        title: theme === "dark" ? "Switch to light mode" : "Switch to dark mode",
        "aria-label": "Toggle color theme",
        style: { marginLeft: 6 }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: theme === "dark" ? ICONS.sun : ICONS.moon, size: 14 })
    )))), /* @__PURE__ */ React.createElement("div", { style: { padding: "20px clamp(12px, 4vw, 28px)", maxWidth: 1400, margin: "0 auto" } }, /* @__PURE__ */ React.createElement(UpdateBanner, { upd: appUpdate, onOpenUpdate: () => {
      writePanelState("setup", { ...readPanelState("setup"), update: true });
      setTab("setup");
    } }), tab === "setup" && /* @__PURE__ */ React.createElement(
      SetupTab,
      {
        profile,
        setProfile,
        bmr,
        lastFetched,
        stravaStatus,
        stravaError,
        stravaLastFetched,
        stravaSyncedCount: stravaData.syncedDates.length,
        intervalsStatus,
        intervalsSyncedCount: intervalsData.syncedDates.length,
        goalParams,
        trendCorrection,
        weightTrendAvg,
        weightGoalStatus,
        rtCal,
        rtCalibrating,
        rtCalError,
        onRecalibrate: recalibrateRaceTraining,
        rtGoalFloor: rtStatus ? rtStatus.goalFloor : null,
        onFetch: pullAll,
        fetching: fetching || stravaFetching,
        fetchError,
        rangeDays,
        setRangeDays: changeRangeDays,
        onImportScheduleFile: handleScheduleFile,
        scheduleImportError,
        scheduleImportNotice,
        macrosfirstStatus,
        macrosfirstFetching,
        macrosfirstError,
        onSyncMacrosFirst: syncMacrosFirstAndPush,
        macrosfirstLastAutoSync,
        onSetMacrosfirstPushTargets: setMacrosfirstPushTargets,
        macrosfirstPushing,
        macrosfirstPushError,
        connectorsInfo,
        connectResult,
        onDismissConnectResult: () => setConnectResult(null),
        onConnectionsChanged,
        appUpdate
      }
    ), tab === "import" && /* @__PURE__ */ React.createElement(
      ImportTab,
      {
        onFile: handleCSVFile,
        csvPreview,
        colMap,
        setColMap,
        onImport: importMappedCSV,
        nutrition,
        onSaveManualDay: saveManualDay,
        onDeleteDay: deleteNutritionDay,
        weightLog,
        onSaveWeight: saveManualWeight,
        onDeleteWeight: deleteWeightDay,
        recoveryLog,
        onSaveRecovery: saveRecoveryDay,
        onDeleteRecovery: deleteRecoveryDay,
        importError,
        importNotice,
        units,
        stravaData,
        intervalsData,
        kcalOverrides
      }
    ), tab === "schedule" && /* @__PURE__ */ React.createElement(
      ScheduleTab,
      {
        schedule,
        onAdd: addScheduleEntry,
        onUpdate: updateScheduleEntry,
        onDelete: deleteScheduleEntry,
        stravaData,
        intervalsData,
        matchOverrides,
        onSetMatchOverride: setScheduleMatchOverride,
        profile,
        setProfile,
        kcalOverrides,
        onSetKcalOverride: setActivityKcalOverride,
        weightLog,
        matchedKcalRates,
        rtCal,
        onScheduleRestored: setSchedule
      }
    ), tab === "designer" && /* @__PURE__ */ React.createElement(
      TrainingDesignerTab,
      {
        schedule,
        onReplaceSchedule: saveSchedule,
        onAdd: addScheduleEntry,
        onUpdate: updateScheduleEntry,
        onDelete: deleteScheduleEntry,
        stravaData,
        intervalsData,
        matchOverrides,
        onSetMatchOverride: setScheduleMatchOverride,
        profile,
        setProfile,
        kcalOverrides,
        onSetKcalOverride: setActivityKcalOverride,
        weightLog,
        matchedKcalRates,
        rtCal
      }
    ), tab === null && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, padding: "40px 0", textAlign: "center" } }, "Loading\u2026"), tab === "dashboard" && /* @__PURE__ */ React.createElement(
      DashboardSyncBar,
      {
        onSync: syncAll,
        running: syncAllRunning || fetching || stravaFetching || macrosfirstFetching || macrosfirstPushing,
        finishedAt: syncAllFinishedAt,
        sources: [
          { name: "Strava", connected: !!stravaStatus.connected, lastSynced: stravaLastFetched, error: stravaError },
          { name: "intervals.icu", connected: !!intervalsStatus.configured, lastSynced: lastFetched, error: fetchError },
          { name: "MacrosFirst", connected: !!macrosfirstStatus.connected, lastSynced: macrosfirstLastAutoSync, error: macrosfirstError || macrosfirstPushError }
        ],
        onOpenSetup: () => setTab("setup")
      }
    ), tab === "dashboard" && /* @__PURE__ */ React.createElement(
      DashboardTab,
      {
        rows: dailyRows,
        summary,
        bmr,
        fuelingByTier,
        recreationalCarbs: isRecreationalCarbs(profile),
        goalParams,
        trendCorrection,
        trendCalibration: profile.trendCalibration,
        proteinGPerKg: profile.proteinGPerKg,
        weightGoalStatus,
        targetWeightKg: parseFloat(profile.targetWeightKg) || null,
        units,
        targetWindowDays,
        rtStatus,
        rtProjection: profile.raceTrainingMode ? rtProjection : null,
        rtProjectionError: profile.raceTrainingMode ? rtProjectionError : null,
        rtCalibrating,
        rtCalError,
        onRtRecalibrate: recalibrateRaceTraining,
        fitness: intervalsStatus.configured ? {
          days: fitness.days,
          fetching: fitnessFetching,
          error: fitnessError
        } : null,
        recovery: { log: recoveryLog, intervalsDays: intervalsStatus.configured ? fitness.days : [] },
        weightLog,
        view: dashView,
        onViewChange: setDashView,
        historyDays: dashHistoryDays,
        rangeDays
      }
    ), tab === "coach" && /* @__PURE__ */ React.createElement(
      CoachPanel,
      {
        profile,
        setProfile,
        schedule,
        onUpdateRace: updateScheduleEntry,
        onReplaceSchedule: saveSchedule,
        onScheduleRestored: setSchedule,
        rows: dailyRows,
        onOpenSetup: () => setTab("setup")
      }
    )));
  }
  function Field({ label, children }) {
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("span", { className: "fieldlabel" }, label), children);
  }
  function ConfirmRange({ value, onCommit, format = (v) => v, ...rangeProps }) {
    const [draft, setDraft] = useState(null);
    useEffect(() => {
      setDraft(null);
    }, [value]);
    const pending = draft !== null && String(draft) !== String(value);
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(
      "input",
      {
        type: "range",
        ...rangeProps,
        value: draft != null ? draft : value,
        onChange: (e) => setDraft(e.target.value),
        onKeyDown: (e) => {
          if (!pending) return;
          if (e.key === "Enter") {
            e.preventDefault();
            onCommit(draft);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setDraft(null);
          }
        },
        style: { width: "100%", ...pending ? { accentColor: amber } : null }
      }
    ), pending && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginTop: 6, padding: "6px 8px", border: `1px solid ${amber}`, borderRadius: 4, fontSize: 12 } }, /* @__PURE__ */ React.createElement("span", { style: { flex: 1 } }, "Change ", format(value), " \u2192 ", /* @__PURE__ */ React.createElement("b", null, format(draft)), "?"), /* @__PURE__ */ React.createElement(
      "button",
      {
        onClick: () => onCommit(draft),
        style: { padding: "4px 10px", borderRadius: 4, fontWeight: 700, fontSize: 12, cursor: "pointer", border: "none", background: amber, color: ink }
      },
      "Apply"
    ), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setDraft(null), style: { padding: "4px 10px", fontSize: 12 } }, "Cancel")));
  }
  function readPanelState(storageKey) {
    try {
      return JSON.parse(localStorage.getItem(`panels:${storageKey}`) || "null") || {};
    } catch {
      return {};
    }
  }
  function writePanelState(storageKey, state) {
    try {
      localStorage.setItem(`panels:${storageKey}`, JSON.stringify(state));
    } catch {
    }
  }
  function PanelList({ storageKey, panels, placeholder = "Filter panels\u2026", toolbar = null }) {
    const [saved, setSaved] = useState(() => readPanelState(storageKey));
    const [query, setQuery] = useState("");
    const [searchClosed, setSearchClosed] = useState({});
    const bodyRefs = useRef({});
    useEffect(() => {
      setSearchClosed({});
    }, [query]);
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const searching = terms.length > 0;
    const shown = panels.filter((p) => p && !p.hidden);
    const matches = (p) => {
      var _a;
      if (!searching) return true;
      const hay = `${p.title} ${p.keywords || ""} ${((_a = bodyRefs.current[p.id]) == null ? void 0 : _a.textContent) || ""}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    };
    const isOpen = (p) => {
      var _a;
      return searching ? !searchClosed[p.id] : (_a = saved[p.id]) != null ? _a : !!p.defaultOpen;
    };
    const persist = (next) => {
      setSaved(next);
      writePanelState(storageKey, next);
    };
    const toggle = (p) => {
      if (searching) setSearchClosed((c) => ({ ...c, [p.id]: !c[p.id] }));
      else persist({ ...saved, [p.id]: !isOpen(p) });
    };
    const setAll = (open) => {
      if (searching) {
        setSearchClosed(open ? {} : Object.fromEntries(shown.map((p) => [p.id, true])));
        return;
      }
      persist(Object.fromEntries(shown.map((p) => [p.id, open])));
    };
    const visibleCount = shown.filter(matches).length;
    return /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 12 } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("div", { style: { position: "relative", flex: "1 1 280px" } }, /* @__PURE__ */ React.createElement("span", { style: { position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", display: "flex", pointerEvents: "none" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.search, size: 14, color: dim })), /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "search",
        value: query,
        onChange: (e) => setQuery(e.target.value),
        onKeyDown: (e) => {
          if (e.key === "Escape") setQuery("");
        },
        placeholder,
        "aria-label": "Filter panels",
        style: { paddingLeft: 32 }
      }
    )), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setAll(true), style: { padding: "8px 12px", fontSize: 12 } }, "Expand all"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setAll(false), style: { padding: "8px 12px", fontSize: 12 } }, "Collapse all"), toolbar)), searching && visibleCount === 0 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, padding: "4px 2px" } }, "No panels match \u201C", query.trim(), "\u201D."), shown.map((p) => {
      const open = isOpen(p);
      return /* @__PURE__ */ React.createElement("div", { key: p.id, className: "card", style: { display: matches(p) ? "block" : "none" } }, /* @__PURE__ */ React.createElement("button", { className: "panel-head", onClick: () => toggle(p), "aria-expanded": open }, /* @__PURE__ */ React.createElement("span", { style: { display: "flex", transform: open ? "rotate(90deg)" : "none", transition: "transform 0.15s" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.chevronRight, size: 14, color: dim })), p.icon && /* @__PURE__ */ React.createElement(Icon, { path: p.icon, size: 16, color: p.iconColor || cyan }), /* @__PURE__ */ React.createElement("span", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 15 } }, p.title), p.summary && /* @__PURE__ */ React.createElement("span", { className: "panel-summary" }, p.summary)), /* @__PURE__ */ React.createElement("div", { ref: (el) => {
        bodyRefs.current[p.id] = el;
      }, style: { display: open ? "block" : "none", padding: "2px 22px 22px" } }, p.content));
    }));
  }
  const modalStack = [];
  function Modal({ title, onClose, children, icon = ICONS.database, iconColor = cyan, maxWidth = 1100, toolbar = null, scrollKey }) {
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const bodyRef = useRef(null);
    useEffect(() => {
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    }, [scrollKey]);
    useEffect(() => {
      const token = {};
      modalStack.push(token);
      const onKey = (e) => {
        if (e.key === "Escape" && modalStack[modalStack.length - 1] === token) onCloseRef.current();
      };
      window.addEventListener("keydown", onKey);
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        window.removeEventListener("keydown", onKey);
        modalStack.splice(modalStack.indexOf(token), 1);
        document.body.style.overflow = prevOverflow;
      };
    }, []);
    return /* @__PURE__ */ React.createElement(
      "div",
      {
        onMouseDown: (e) => {
          if (e.target === e.currentTarget) onClose();
        },
        style: { position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.55)", display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "clamp(8px, 4vh, 48px) clamp(8px, 3vw, 32px)" }
      },
      /* @__PURE__ */ React.createElement(
        "div",
        {
          role: "dialog",
          "aria-modal": "true",
          "aria-label": title,
          className: "card",
          style: { width: "100%", maxWidth, maxHeight: "100%", display: "flex", flexDirection: "column", boxShadow: "0 18px 48px rgba(0,0,0,0.5)", overflow: "hidden" }
        },
        /* @__PURE__ */ React.createElement("div", { style: { padding: "22px 22px 0", flexShrink: 0 } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, gap: 12 } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 700, fontSize: 16, display: "flex", alignItems: "center", gap: 8 } }, /* @__PURE__ */ React.createElement(Icon, { path: icon, size: 16, color: iconColor }), " ", title), /* @__PURE__ */ React.createElement("button", { onClick: onClose, "aria-label": "Close", style: { background: "none", border: "none", color: dim, cursor: "pointer", fontSize: 22, lineHeight: 1, padding: 0 } }, "\xD7")), toolbar),
        /* @__PURE__ */ React.createElement("div", { ref: bodyRef, className: "modal-body", style: { overflowY: "auto", overscrollBehavior: "contain", minHeight: 0, flex: "1 1 auto", padding: "0 22px 22px" } }, children)
      )
    );
  }
  function ScheduleImportPanel({ onImportFile, importFileError, importFileNotice }) {
    const [dragOver, setDragOver] = useState(false);
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16, lineHeight: 1.5 } }, "Drop a periodized training-plan export, or a plain list of schedule entries, as a .json file. It's saved under ", /* @__PURE__ */ React.createElement("code", null, "schedule_sources/"), " and re-imported automatically from then on whenever that file's contents change \u2014 no need to come back here and re-upload it."), /* @__PURE__ */ React.createElement(
      "div",
      {
        onDragOver: (e) => {
          e.preventDefault();
          setDragOver(true);
        },
        onDragLeave: () => setDragOver(false),
        onDrop: (e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files[0]) onImportFile(e.dataTransfer.files[0]);
        },
        style: {
          border: `1.5px dashed ${dragOver ? cyan : line}`,
          borderRadius: 6,
          padding: "28px 20px",
          textAlign: "center",
          background: dragOver ? "rgba(79,209,217,0.05)" : "transparent",
          transition: "all 0.15s"
        }
      },
      /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "center", marginBottom: 10 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.upload, size: 22, color: dim })),
      /* @__PURE__ */ React.createElement("div", { style: { fontSize: 13, marginBottom: 12 } }, "Drop a .json schedule file here, or"),
      /* @__PURE__ */ React.createElement("label", { className: "btn-ghost", style: { display: "inline-block" } }, "Choose file", /* @__PURE__ */ React.createElement(
        "input",
        {
          type: "file",
          accept: ".json,application/json",
          style: { display: "none" },
          onChange: (e) => {
            if (e.target.files[0]) onImportFile(e.target.files[0]);
            e.target.value = "";
          }
        }
      ))
    ), importFileError && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, importFileError), !importFileError && importFileNotice && /* @__PURE__ */ React.createElement(Banner, { kind: "success" }, importFileNotice));
  }
  const CONNECTOR_LOOK = {
    strava: { icon: ICONS.flame, color: amber },
    intervals: { icon: ICONS.activity, color: cyan },
    macrosfirst: { icon: ICONS.upload, color: mint },
    anthropic: { icon: ICONS.user, color: lavender }
  };
  const CONNECTOR_METHOD_LABEL = { oauth: "signed in", api_key: "API key", token: "access token" };
  function connectorSummary(info, id) {
    var _a, _b, _c;
    const c = (_a = info == null ? void 0 : info.connectors) == null ? void 0 : _a.find((x) => x.id === id);
    if (!c) return info ? "unavailable" : "checking\u2026";
    if ((_b = c.status) == null ? void 0 : _b.problem) return "needs sign-in";
    return ((_c = c.status) == null ? void 0 : _c.connected) ? "connected" : "not connected";
  }
  function takeConnectResultFromUrl() {
    try {
      const q = new URLSearchParams(window.location.search);
      const id = q.get("connector");
      if (!id) return null;
      window.history.replaceState(null, "", window.location.pathname + window.location.hash);
      writePanelState("setup", { ...readPanelState("setup"), connections: true });
      return { id, ok: q.get("result") === "connected", message: q.get("message") };
    } catch {
      return null;
    }
  }
  function ConnectedAppsPanel({ info, result, onDismissResult, onChanged, extras = {} }) {
    var _a;
    if (!info) return /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, "Checking connections\u2026");
    if (info.unreachable) {
      return /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: coral } }, "Can't reach the server. Make sure this page is served by ", /* @__PURE__ */ React.createElement("code", null, "server.py"), ", not a plain file server.");
    }
    const resultName = result && (((_a = info.connectors.find((c) => c.id === result.id)) == null ? void 0 : _a.name) || result.id);
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, lineHeight: 1.5 } }, "Where this app gets your training and food data. Sign-ins and keys stay on the server (", /* @__PURE__ */ React.createElement("code", null, "secrets/connections.json"), "), never in the browser, and every device that logs in here shares them."), result && /* @__PURE__ */ React.createElement(Banner, { kind: result.ok ? "success" : "error" }, result.ok ? `${resultName} is connected. Pulling your data now.` : `${resultName}: ${result.message || "sign-in failed."}`, " ", /* @__PURE__ */ React.createElement("button", { className: "btn-link", onClick: onDismissResult }, "Dismiss")), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 12, marginTop: 16 } }, info.connectors.map((c) => /* @__PURE__ */ React.createElement(ConnectorCard, { key: c.id, c, onChanged, extra: extras[c.id] }))));
  }
  function ConnectorFields({ fields, values, onChange, autoFocus }) {
    return /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" } }, fields.map((f, i) => /* @__PURE__ */ React.createElement(Field, { key: f.name, label: f.label }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: f.secret ? "password" : "text",
        autoComplete: "off",
        spellCheck: false,
        placeholder: f.placeholder || "",
        autoFocus: autoFocus && i === 0,
        value: values[f.name] || "",
        onChange: (e) => onChange({ ...values, [f.name]: e.target.value })
      }
    ))));
  }
  function ConnectorSteps({ steps, url, label }) {
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("ol", { style: { margin: "0 0 12px", paddingLeft: 20, fontSize: 12.5, lineHeight: 1.6, color: paper } }, steps.map((s, i) => /* @__PURE__ */ React.createElement("li", { key: i }, s))), url && /* @__PURE__ */ React.createElement(
      "a",
      {
        className: "btn-ghost",
        href: url,
        target: "_blank",
        rel: "noreferrer",
        style: { textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6, marginBottom: 14, fontSize: 12.5 }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.link, size: 12 }),
      " ",
      label || "Open",
      " \u2197"
    ));
  }
  function CopyValue({ label, value }) {
    const [copied, setCopied] = useState(false);
    const canCopy = typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext;
    return /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("span", { style: { color: dim, minWidth: 200 } }, label), /* @__PURE__ */ React.createElement("code", { style: { userSelect: "all", background: panel, border: `1px solid ${line}`, borderRadius: 3, padding: "2px 6px" } }, value), canCopy && /* @__PURE__ */ React.createElement("button", { className: "btn-link", onClick: () => navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }).catch(() => {
    }) }, copied ? "copied" : "copy"));
  }
  function ConnectorCard({ c, onChanged, extra }) {
    var _a;
    const st = c.status || {};
    const app = c.appSetup;
    const look = CONNECTOR_LOOK[c.id] || { icon: ICONS.link, color: cyan };
    const [openMethod, setOpenMethod] = useState(null);
    const [showApp, setShowApp] = useState(false);
    const [values, setValues] = useState({});
    const [appValues, setAppValues] = useState({});
    const [busy, setBusy] = useState(null);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const needsApp = !!(app && app.required && !app.configured);
    const connected = !!st.connected;
    const acct = st.account || {};
    const who = acct.name || (acct.id != null && acct.id !== "0" ? `athlete ${acct.id}` : null);
    const post = async (action, payload) => {
      setBusy(action);
      setError(null);
      setNotice(null);
      try {
        const res = await fetch(`/api/connectors/${c.id}/${action}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload || {})
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
        setValues({});
        setAppValues({});
        setOpenMethod(null);
        setShowApp(false);
        if (data.signedOut) setNotice(`That's a different API application, so you're signed out of ${c.name}. Sign in again.`);
        onChanged(c.id, action);
      } catch (e) {
        setError(e.message || "Request failed.");
      } finally {
        setBusy(null);
      }
    };
    const disconnect = () => {
      const revoke = c.id === "strava" ? " This also revokes the app's access in your Strava account." : "";
      if (confirm(`Disconnect ${c.name}?${revoke}

Data already synced stays; nothing new comes in until you connect again.`)) post("disconnect");
    };
    const statusColor = st.problem ? coral : connected ? mint : dim;
    const statusText = st.problem ? "Needs sign-in" : connected ? "Connected" : "Not connected";
    const appSetupForm = app && /* @__PURE__ */ React.createElement("div", { style: { border: `1px dashed ${line}`, borderRadius: 4, padding: "12px 14px", marginTop: 12 } }, /* @__PURE__ */ React.createElement("div", { style: { fontWeight: 600, fontSize: 13, marginBottom: 8 } }, app.configured ? "Change the API application" : "One-time setup: your own API application"), /* @__PURE__ */ React.createElement(ConnectorSteps, { steps: app.steps, url: app.consoleUrl, label: app.consoleLabel }), ((_a = app.values) == null ? void 0 : _a.length) > 0 && /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 6, marginBottom: 12 } }, app.values.map((v) => /* @__PURE__ */ React.createElement(CopyValue, { key: v.label, label: v.label, value: v.value }))), app.note && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: amber, marginBottom: 12, lineHeight: 1.5 } }, app.note), /* @__PURE__ */ React.createElement("form", { onSubmit: (e) => {
      e.preventDefault();
      post("app", { fields: appValues });
    } }, /* @__PURE__ */ React.createElement(ConnectorFields, { fields: app.fields, values: appValues, onChange: setAppValues }), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, marginTop: 12 } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", type: "submit", disabled: !!busy }, busy === "app" ? "Saving\u2026" : "Save"), app.configured && /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", type: "button", onClick: () => setShowApp(false) }, "Cancel"))));
    const methods = c.authMethods || [];
    const connectControls = /* @__PURE__ */ React.createElement("div", { style: { marginTop: 12 } }, needsApp && appSetupForm, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: needsApp ? 12 : 0 } }, methods.map((m, i) => {
      if (m.type === "oauth") {
        return m.ready ? /* @__PURE__ */ React.createElement("a", { key: m.type, className: "btn-primary", href: m.startUrl, style: { textDecoration: "none" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.link, size: 13, color: ink }), " ", m.label) : /* @__PURE__ */ React.createElement("button", { key: m.type, className: "btn-primary", disabled: true, title: "Finish the setup above first" }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.link, size: 13, color: ink }), " ", m.label);
      }
      if (openMethod === m.type) return null;
      return /* @__PURE__ */ React.createElement("button", { key: m.type, className: i === 0 ? "btn-primary" : "btn-ghost", onClick: () => {
        setOpenMethod(m.type);
        setError(null);
      } }, i === 0 && /* @__PURE__ */ React.createElement(Icon, { path: ICONS.link, size: 13, color: ink }), " ", m.label);
    })), methods.filter((m) => m.type === "oauth" && m.ready).length > 0 && (app == null ? void 0 : app.note) && !needsApp && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 8, lineHeight: 1.5 } }, app.note), methods.filter((m) => m.type === openMethod).map((m) => /* @__PURE__ */ React.createElement(
      "form",
      {
        key: m.type,
        onSubmit: (e) => {
          e.preventDefault();
          post("connect", { method: m.type, fields: values });
        },
        style: { border: `1px dashed ${line}`, borderRadius: 4, padding: "12px 14px", marginTop: 12 }
      },
      /* @__PURE__ */ React.createElement(ConnectorSteps, { steps: m.steps || [], url: m.helpUrl, label: m.helpLabel }),
      /* @__PURE__ */ React.createElement(ConnectorFields, { fields: m.fields || [], values, onChange: setValues, autoFocus: true }),
      /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, marginTop: 12 } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", type: "submit", disabled: !!busy }, busy === "connect" ? "Checking\u2026" : "Check & connect"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", type: "button", onClick: () => {
        setOpenMethod(null);
        setValues({});
        setError(null);
      } }, "Cancel"))
    )));
    return /* @__PURE__ */ React.createElement("div", { "data-connector": c.id, style: { border: `1px solid ${line}`, borderRadius: 6, padding: "14px 16px", background: panel2 } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 15, display: "flex", alignItems: "center", gap: 8 } }, /* @__PURE__ */ React.createElement(Icon, { path: look.icon, size: 16, color: look.color }), " ", c.name), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.07em", color: dim, border: `1px solid ${line}`, borderRadius: 3, padding: "1px 6px" } }, c.category), /* @__PURE__ */ React.createElement("span", { style: { marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: statusColor, fontWeight: 600 } }, /* @__PURE__ */ React.createElement("span", { style: { width: 8, height: 8, borderRadius: 4, background: statusColor } }), " ", statusText)), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginTop: 6, lineHeight: 1.5 } }, c.description), connected && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, marginTop: 12, flexWrap: "wrap", fontSize: 13 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.check, size: 15, color: mint }), /* @__PURE__ */ React.createElement("span", null, who ? /* @__PURE__ */ React.createElement(React.Fragment, null, "Connected as ", /* @__PURE__ */ React.createElement("b", null, who)) : "Connected", /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, ` \xB7 ${CONNECTOR_METHOD_LABEL[st.method] || st.method}`, st.connectedAt ? ` \xB7 since ${new Date(st.connectedAt * 1e3).toLocaleDateString()}` : "")), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", style: { marginLeft: "auto", padding: "5px 12px", fontSize: 12 }, disabled: !!busy, onClick: disconnect }, busy === "disconnect" ? "Disconnecting\u2026" : "Disconnect")), st.problem && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, st.problem), !connected && connectControls, connected && (app == null ? void 0 : app.configured) && (showApp ? appSetupForm : /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 8 } }, app.summary, " \xB7 ", /* @__PURE__ */ React.createElement("button", { className: "btn-link", onClick: () => setShowApp(true) }, "change"))), notice && /* @__PURE__ */ React.createElement(Banner, { kind: "warning" }, notice), error && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, error), extra && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14, paddingTop: 12, borderTop: `1px solid ${line}` } }, extra));
  }
  function SetupTab({ profile, setProfile, bmr, lastFetched, stravaStatus, stravaError, stravaLastFetched, stravaSyncedCount, intervalsStatus, intervalsSyncedCount, goalParams, trendCorrection, weightTrendAvg, weightGoalStatus, rtCal, rtCalibrating, rtCalError, onRecalibrate, rtGoalFloor, onFetch, fetching, fetchError, rangeDays, setRangeDays, onImportScheduleFile, scheduleImportError, scheduleImportNotice, macrosfirstStatus, macrosfirstFetching, macrosfirstError, onSyncMacrosFirst, macrosfirstLastAutoSync, onSetMacrosfirstPushTargets, macrosfirstPushing, macrosfirstPushError, connectorsInfo, connectResult, onDismissConnectResult, onConnectionsChanged, appUpdate }) {
    var _a, _b, _c, _d;
    const set = (k) => (e) => setProfile((p) => ({ ...p, [k]: e.target.value }));
    const units = profile.units || "metric";
    const [weightText, onWeightChange] = useUnitInput(profile.weightKg, units, kgToDisplay, displayToKg, 1);
    const [heightText, onHeightChange] = useUnitInput(profile.heightCm, units, cmToDisplayLen, displayToCm, 1);
    const panels = [
      {
        id: "profile",
        title: "Athlete profile",
        icon: ICONS.user,
        defaultOpen: true,
        keywords: "sex weight height age bmr mifflin",
        summary: bmr ? `BMR ${fmt(bmr)} kcal` : null,
        content: /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 14 } }, /* @__PURE__ */ React.createElement(Field, { label: "Sex" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: profile.sex, onChange: set("sex") }, /* @__PURE__ */ React.createElement("option", { value: "male" }, "Male"), /* @__PURE__ */ React.createElement("option", { value: "female" }, "Female"))), /* @__PURE__ */ React.createElement(Field, { label: `Weight (${weightUnitLabel(units)})` }, /* @__PURE__ */ React.createElement(
          "input",
          {
            className: "inp",
            value: weightText,
            onChange: (e) => onWeightChange(e, (v) => setProfile((p) => ({ ...p, weightKg: v }))),
            placeholder: units === "imperial" ? "154" : "70"
          }
        )), /* @__PURE__ */ React.createElement(Field, { label: `Height (${heightUnitLabel(units)})` }, /* @__PURE__ */ React.createElement(
          "input",
          {
            className: "inp",
            value: heightText,
            onChange: (e) => onHeightChange(e, (v) => setProfile((p) => ({ ...p, heightCm: v }))),
            placeholder: units === "imperial" ? "70" : "178"
          }
        )), /* @__PURE__ */ React.createElement(Field, { label: "Age" }, /* @__PURE__ */ React.createElement("input", { className: "inp", value: profile.age, onChange: set("age"), placeholder: "34" }))), bmr && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 16, fontFamily: mono, fontSize: 13, color: cyan } }, "Mifflin-St Jeor BMR: ", /* @__PURE__ */ React.createElement("b", null, fmt(bmr), " kcal/day")))
      },
      {
        id: "training-data",
        title: "Training data",
        icon: ICONS.refresh,
        defaultOpen: true,
        keywords: "pull fetch days history range strava intervals sync",
        summary: `${rangeDays} days`,
        content: /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16, lineHeight: 1.5 } }, "How many days of history the dashboard covers, and how far back a manual pull reaches into Strava and intervals.icu. Data is cached server-side by date, so a pull only re-fetches today plus any missing days. Your choice is saved and kept the next time you open the app, on any device."), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "flex-end", gap: 14, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement(Field, { label: "Days of training data to pull" }, /* @__PURE__ */ React.createElement("select", { className: "inp", style: { width: 140 }, value: rangeDays, onChange: (e) => setRangeDays(parseInt(e.target.value)) }, TRAINING_RANGE_OPTIONS.map((d) => /* @__PURE__ */ React.createElement("option", { key: d, value: d }, d, " days")))), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: onFetch, disabled: fetching }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.refresh, size: 13, color: ink }), fetching ? "Fetching\u2026" : "Pull training data")), lastFetched && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 10, fontSize: 11.5, color: dim, fontFamily: mono } }, "intervals last synced ", new Date(lastFetched).toLocaleString()), fetchError && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, fetchError))
      },
      {
        id: "schedule-import",
        title: "Import schedule",
        icon: ICONS.calendar,
        keywords: "training plan json file upload schedule_sources sessions races",
        summary: scheduleImportError ? "import failed" : null,
        content: /* @__PURE__ */ React.createElement(ScheduleImportPanel, { onImportFile: onImportScheduleFile, importFileError: scheduleImportError, importFileNotice: scheduleImportNotice })
      },
      {
        id: "connections",
        title: "Connected Apps",
        icon: ICONS.link,
        defaultOpen: !!connectorsInfo && ((_a = connectorsInfo.connectors) == null ? void 0 : _a.some((c) => {
          var _a2;
          return !((_a2 = c.status) == null ? void 0 : _a2.connected) && c.id !== "intervals";
        })),
        keywords: "strava intervals.icu intervals macrosfirst macros first connect sign in login oauth api key token disconnect training nutrition calories wellness tsb ctl atl sync push targets nutritional plan",
        summary: ["strava", "intervals", "macrosfirst"].map((id) => {
          var _a2;
          const c = (_a2 = connectorsInfo == null ? void 0 : connectorsInfo.connectors) == null ? void 0 : _a2.find((x) => x.id === id);
          return `${c ? c.name : id} ${connectorSummary(connectorsInfo, id)}`;
        }).join(" \xB7 "),
        content: /* @__PURE__ */ React.createElement(
          ConnectedAppsPanel,
          {
            info: connectorsInfo,
            result: connectResult,
            onDismissResult: onDismissConnectResult,
            onChanged: onConnectionsChanged,
            extras: {
              strava: stravaLastFetched || stravaError ? /* @__PURE__ */ React.createElement(React.Fragment, null, stravaLastFetched && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, fontFamily: mono } }, "last synced ", new Date(stravaLastFetched).toLocaleString(), " \xB7 ", stravaSyncedCount, " day", stravaSyncedCount === 1 ? "" : "s", " covered"), stravaError && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, stravaError)) : null,
              intervals: lastFetched ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, fontFamily: mono } }, "last synced ", new Date(lastFetched).toLocaleString(), " \xB7 ", intervalsSyncedCount, " day", intervalsSyncedCount === 1 ? "" : "s", " covered") : null,
              macrosfirst: macrosfirstStatus.connected ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: onSyncMacrosFirst, disabled: macrosfirstFetching }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.refresh, size: 13, color: ink }), " ", macrosfirstFetching ? "Syncing\u2026" : "Sync now")), /* @__PURE__ */ React.createElement("div", { style: { marginTop: 10, fontSize: 11.5, color: dim, fontFamily: mono } }, macrosfirstLastAutoSync ? `Last automatic sync: ${new Date(macrosfirstLastAutoSync).toLocaleString()}` : 'No automatic sync yet \u2014 runs daily (set macrosfirst_sync_time in config.json, default 04:00), or click "Sync now".'), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 8, marginTop: 18, fontSize: 12.5, cursor: "pointer" } }, /* @__PURE__ */ React.createElement(
                "input",
                {
                  type: "checkbox",
                  checked: !!macrosfirstStatus.pushTargets,
                  onChange: (e) => onSetMacrosfirstPushTargets(e.target.checked)
                }
              ), "Push my daily targets to MacrosFirst on every sync"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 6, marginLeft: 24, lineHeight: 1.5 } }, "Writes this app's calorie, protein, carb and fat targets for today and the coming days into your MacrosFirst Nutritional Plan whenever you Sync, and on the nightly auto-sync. MacrosFirst keeps one set of targets per weekday, so each push rewrites the next 7 days. Turning this on switches an Autopilot or Copilot plan to Manual. Saved as ", /* @__PURE__ */ React.createElement("code", null, "macrosfirst_push_targets"), " in ", /* @__PURE__ */ React.createElement("code", null, "config.json"), "."), macrosfirstStatus.pushTargets && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 8, marginLeft: 24, fontSize: 11.5, color: dim, fontFamily: mono } }, macrosfirstPushing ? "Pushing targets\u2026" : macrosfirstStatus.lastTargetPush ? `Last push: ${new Date(macrosfirstStatus.lastTargetPush.at).toLocaleString()} \xB7 ${Object.keys(macrosfirstStatus.lastTargetPush.pushed || {}).length} day(s)` + (macrosfirstStatus.lastTargetPush.changed ? "" : " \xB7 already up to date") : "No push yet \u2014 happens on the next Sync."), macrosfirstStatus.pushTargets && ((_b = macrosfirstStatus.lastTargetPush) == null ? void 0 : _b.previousMode) && macrosfirstStatus.lastTargetPush.previousMode !== "Manual" && macrosfirstStatus.lastTargetPush.changed && /* @__PURE__ */ React.createElement(Banner, { kind: "info" }, "Your MacrosFirst plan was on ", macrosfirstStatus.lastTargetPush.previousMode, "; it's now Manual, with targets from this app.")), macrosfirstError && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, macrosfirstError), macrosfirstPushError && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, macrosfirstPushError)) : macrosfirstError ? /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, macrosfirstError) : null
            }
          }
        )
      },
      {
        id: "tuning",
        title: "Model tuning",
        icon: ICONS.gauge,
        iconColor: amber,
        keywords: "neat epoc protein carb recreational athlete preload fat floor debt fatigue buffer tsb sliders",
        content: /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 20 } }, /* @__PURE__ */ React.createElement(Field, { label: "Non-training activity (NEAT)" }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 6, marginBottom: 10 } }, [["multiplier", "Multiplier"], ["offset", "Fixed offset"]].map(([id, label]) => /* @__PURE__ */ React.createElement(
          "button",
          {
            key: id,
            onClick: () => setProfile((p) => ({ ...p, neatMode: id })),
            className: id === (profile.neatMode || "multiplier") ? "" : "btn-ghost",
            style: id === (profile.neatMode || "multiplier") ? { flex: 1, padding: "7px 10px", borderRadius: 4, fontWeight: 700, fontSize: 12, cursor: "pointer", border: "none", background: cyan, color: ink } : { flex: 1, padding: "7px 10px", fontSize: 12 }
          },
          label
        ))), (profile.neatMode || "multiplier") === "offset" ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(
          "input",
          {
            className: "inp",
            type: "number",
            step: "25",
            value: profile.neatOffset,
            onChange: (e) => setProfile((p) => ({ ...p, neatOffset: e.target.value })),
            style: { width: "100%" }
          }
        ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "A flat kcal/day added to BMR to cover daily NEAT/light activity, before training is added on top.")) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(
          ConfirmRange,
          {
            min: "1.0",
            max: "1.8",
            step: "0.01",
            value: profile.neatFactor,
            format: (v) => `${v}\xD7`,
            onCommit: (v) => setProfile((p) => ({ ...p, neatFactor: v }))
          }
        ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "BMR \xD7 ", profile.neatFactor, "\xD7 covers daily NEAT/light activity, before training is added on top."))), /* @__PURE__ */ React.createElement(Field, { label: `EPOC / recovery sensitivity \u2014 ${profile.epocSensitivity}\xD7` }, /* @__PURE__ */ React.createElement(
          ConfirmRange,
          {
            min: "0.5",
            max: "1.5",
            step: "0.05",
            value: profile.epocSensitivity,
            format: (v) => `${v}\xD7`,
            onCommit: (v) => setProfile((p) => ({ ...p, epocSensitivity: v }))
          }
        ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Scales the post-exercise afterburn estimate (5\u201312% of session kcal by intensity).")), /* @__PURE__ */ React.createElement(Field, { label: "Carb targets" }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 6, marginBottom: 10 } }, [["athlete", "Athlete"], ["recreational", "Recreational"]].map(([id, label]) => /* @__PURE__ */ React.createElement(
          "button",
          {
            key: id,
            onClick: () => setProfile((p) => ({ ...p, carbProfile: id })),
            className: id === (profile.carbProfile || "athlete") ? "" : "btn-ghost",
            style: id === (profile.carbProfile || "athlete") ? { flex: 1, padding: "7px 10px", borderRadius: 4, fontWeight: 700, fontSize: 12, cursor: "pointer", border: "none", background: cyan, color: ink } : { flex: 1, padding: "7px 10px", fontSize: 12 }
          },
          label
        ))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, (profile.carbProfile || "athlete") === "recreational" ? `For lighter training. Carbs rise smoothly with intensity-weighted training minutes (3 g/kg resting, ~3.5 at 30 min, ~4.5 at 60 min of Zone 2, 10 g/kg at 6h) and fit inside the calorie Target instead of raising it, down to no less than ${RECREATIONAL_MIN_CARB_G_PER_KG} g/kg. Pre-loads only before 90+ min sessions. Race carb-loading is unchanged.` : "IOC/Burke tiers for structured endurance training: 3\u20135 g/kg rest, 5\u20137 for ~1h, 6\u201310 for 1\u20133h, 8\u201312 for 3h+. Carbs take priority, so on a low-calorie day they can raise the calorie Target.", profile.raceTrainingMode && " Race Training Mode is on, so the athlete targets apply until it's turned off.")), /* @__PURE__ */ React.createElement(Field, { label: `Protein target \u2014 ${fmt(gPerKgToDisplay(parseFloat(profile.proteinGPerKg) || 0, units), 2)} g/${weightUnitLabel(units)}/day` }, /* @__PURE__ */ React.createElement(
          ConfirmRange,
          {
            min: units === "imperial" ? 0.3 : 0.6,
            max: units === "imperial" ? 1.2 : 2.5,
            step: units === "imperial" ? 0.02 : 0.05,
            value: gPerKgToDisplay(parseFloat(profile.proteinGPerKg) || 0, units),
            format: (v) => `${fmt(parseFloat(v), 2)} g/${weightUnitLabel(units)}`,
            onCommit: (v) => setProfile((p) => ({ ...p, proteinGPerKg: String(displayToGPerKg(parseFloat(v), units)) }))
          }
        ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Flat daily rate, not tier-scaled like carbs. Default ", fmt(gPerKgToDisplay(1, units), 2), " g/", weightUnitLabel(units), "; athlete guidelines typically range ", fmt(gPerKgToDisplay(1.2, units), 2), "\u2013", fmt(gPerKgToDisplay(2, units), 2), "+ g/", weightUnitLabel(units), ".")), /* @__PURE__ */ React.createElement(Field, { label: `Max carb pre-load \u2014 ${profile.maxPreloadCarbGPerKg} g/kg/day` }, /* @__PURE__ */ React.createElement(
          ConfirmRange,
          {
            min: "6",
            max: "14",
            step: "0.5",
            value: profile.maxPreloadCarbGPerKg,
            format: (v) => `${v} g/kg`,
            onCommit: (v) => setProfile((p) => ({ ...p, maxPreloadCarbGPerKg: v }))
          }
        ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Ceiling on the tomorrow's-session/race pre-load bump only \u2014 a day's own carbs for training actually done that day are never capped by this. Classic carb-loading protocols top out around 10\u201312 g/kg/day; more shows no extra glycogen benefit and raises GI-distress risk.")), /* @__PURE__ */ React.createElement(Field, { label: `Pre-load funding \u2014 ${Math.round(profile.preloadBorrowRatio * 100)}% borrowed` }, /* @__PURE__ */ React.createElement(
          ConfirmRange,
          {
            min: "0",
            max: "1",
            step: "0.05",
            value: profile.preloadBorrowRatio,
            format: (v) => `${Math.round(v * 100)}%`,
            onCommit: (v) => setProfile((p) => ({ ...p, preloadBorrowRatio: v }))
          }
        ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "How pre-loaded carbs get funded: 0% shrinks that day's fat target to make room; 100% raises that day's calorie Target instead, and debits the same amount from the next day's Target to balance it out.")), /* @__PURE__ */ React.createElement(Field, { label: `Minimum fat target \u2014 ${profile.minFatG}g/day` }, /* @__PURE__ */ React.createElement(
          ConfirmRange,
          {
            min: "40",
            max: "150",
            step: "5",
            value: profile.minFatG,
            format: (v) => `${v}g`,
            onCommit: (v) => setProfile((p) => ({ ...p, minFatG: v }))
          }
        ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Fat is normally floored at 20% of Target (ISSN's usual minimum), but a big carb pre-load day can still price it down near nothing \u2014 this flat gram floor backstops that for essential-fatty-acid and fat-soluble-vitamin intake. 100g defaults comfortably inside the ~100\u2013150g/day typical range for an athlete's calorie load. Doesn't apply on race carb-loading days (see below), or with Recreational carb targets.")), /* @__PURE__ */ React.createElement(Field, { label: `Carb-loading fat floor \u2014 ${(_c = profile.carbLoadFatFloorPct) != null ? _c : 10}% of Target` }, /* @__PURE__ */ React.createElement(
          ConfirmRange,
          {
            min: "0",
            max: "20",
            step: "1",
            value: (_d = profile.carbLoadFatFloorPct) != null ? _d : 10,
            format: (v) => `${v}%`,
            onCommit: (v) => setProfile((p) => ({ ...p, carbLoadFatFloorPct: v }))
          }
        ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "On a race's carb-loading days, carbs deliberately displace other macros, so the usual 20% floor and the gram minimum above are lifted and fat is only held to this (lower) share of Target. Short-term loading protocols commonly run fat around 10\u201315% of intake.")), /* @__PURE__ */ React.createElement(Field, { label: "Pre-load debt handling" }, /* @__PURE__ */ React.createElement(
          "select",
          {
            className: "inp",
            value: profile.preloadDebtStrategy || "absorb",
            onChange: (e) => setProfile((p) => ({ ...p, preloadDebtStrategy: e.target.value }))
          },
          /* @__PURE__ */ React.createElement("option", { value: "absorb" }, "1 \u2014 Absorb at the floor (default)"),
          /* @__PURE__ */ React.createElement("option", { value: "flexCarbs" }, "2 \u2014 Flex carbs to collect the debt"),
          /* @__PURE__ */ React.createElement("option", { value: "rolloverCapped" }, "3 \u2014 Roll debt forward (capped)")
        ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, profile.preloadDebtStrategy === "flexCarbs" ? "On the day a pre-load is repaid, if carbs + protein alone already exceed what's owed back, that day's carb target itself flexes down toward its tier's low end (never below it) so the repayment actually reduces Target instead of being swallowed by the macro floor." : profile.preloadDebtStrategy === "rolloverCapped" ? `Any repayment the macro floor swallows (see "Absorb") rolls forward to the next day instead of being written off, capped at ${ROLLOVER_DEBT_CAP_KCAL} kcal outstanding so it can't compound indefinitely \u2014 anything past the cap is still written off.` : "The usual behavior: if carb + protein minimums alone leave no room for a pre-load repayment to lower Target, that unpaid portion is simply written off rather than carried or forced through. Simple, but on a high-carb/high-protein setup the repayment can be invisible most of the time."))), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 8, marginTop: 18, fontSize: 12.5, cursor: "pointer" } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: profile.fatigueBuffer, onChange: (e) => setProfile((p) => ({ ...p, fatigueBuffer: e.target.checked })) }), "Add a +5% BMR recovery buffer on days with a strongly negative training stress balance (TSB < \u221210)"), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, fontSize: 12, color: dim, alignItems: "flex-start", marginTop: 18 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.info, size: 14, color: dim }), /* @__PURE__ */ React.createElement("div", null, "BMR uses the Mifflin-St Jeor equation. The training and recovery adjustments beyond that are heuristics commonly used in endurance-coaching practice, not a single peer-reviewed formula \u2014 tune the sliders above to match how your coach or experience calibrates it.")), /* @__PURE__ */ React.createElement(ExpenditureAudit, { profile, setProfile, rtActive: !!(rtModel(profile, rtCal) || {}).active }))
      },
      {
        id: "goal",
        title: "Goal",
        icon: ICONS.trophy,
        iconColor: amber,
        keywords: "maintain build lose rate target weight trend calibration window race training mode ironman heart rate zones neat epoc fueling",
        summary: (goalParams == null ? void 0 : goalParams.label) || null,
        content: /* @__PURE__ */ React.createElement(
          GoalCard,
          {
            profile,
            setProfile,
            goalParams,
            trendCorrection,
            weightTrendAvg,
            weightGoalStatus,
            rtGoalFloor,
            rtCal,
            rtCalibrating,
            rtCalError,
            onRecalibrate
          }
        )
      },
      {
        id: "calendar-export",
        title: "Calendar export",
        icon: ICONS.calendar,
        keywords: "google calendar ics ical export sync apple outlook subscribe feed webcal workouts start time",
        content: /* @__PURE__ */ React.createElement(CalendarExportCard, null)
      },
      {
        id: "account",
        title: "Account",
        icon: ICONS.user,
        keywords: "account sign in sign out log out login logout password change devices sessions username",
        content: /* @__PURE__ */ React.createElement(AccountCard, null)
      },
      {
        id: "update",
        title: "App update",
        icon: ICONS.download,
        keywords: "update upgrade git pull docker rebuild version",
        content: /* @__PURE__ */ React.createElement(UpdateCard, { upd: appUpdate })
      }
    ];
    return /* @__PURE__ */ React.createElement(PanelList, { storageKey: "setup", panels, placeholder: "Search setup (strava, protein, calendar\u2026)" });
  }
  const CAL_WEEK_CHOICES = [4, 8, 12, 16, 26, 52];
  const GCAL_NEW_CALENDAR_NAME = "Training (Fourth Discipline)";
  function browserTimeZone() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
    } catch {
      return null;
    }
  }
  function calendarTzPayload() {
    return { timeZone: browserTimeZone(), tzOffsetMin: -(/* @__PURE__ */ new Date()).getTimezoneOffset() };
  }
  async function postJson(url, body2) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body2 || {}) });
    let data = {};
    try {
      data = await res.json();
    } catch {
    }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
    return data;
  }
  function fmtCalDate(key) {
    return (/* @__PURE__ */ new Date(key + "T00:00:00")).toLocaleDateString(void 0, { month: "short", day: "numeric" });
  }
  function CalendarExportCard() {
    const [info, setInfo] = useState(null);
    const [loadError, setLoadError] = useState(null);
    const [calendars, setCalendars] = useState(null);
    const [calError, setCalError] = useState(null);
    const [busy, setBusy] = useState(null);
    const [error, setError] = useState(null);
    const [confirmRemove, setConfirmRemove] = useState(false);
    const [copied, setCopied] = useState(false);
    const [calChanged, setCalChanged] = useState(false);
    async function load() {
      try {
        const res = await fetch("/api/gcal/status");
        if (!res.ok) throw new Error();
        setInfo(await res.json());
        setLoadError(null);
      } catch {
        setLoadError("Can't reach the local server.");
      }
    }
    async function loadCalendars() {
      setCalError(null);
      try {
        const res = await fetch("/api/gcal/calendars");
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Could not list calendars (${res.status}).`);
        setCalendars(data.calendars);
      } catch (e) {
        setCalError(e.message);
        setCalendars([]);
      }
    }
    useEffect(() => {
      load();
    }, []);
    useEffect(() => {
      if ((info == null ? void 0 : info.connected) && calendars === null) loadCalendars();
    }, [info == null ? void 0 : info.connected]);
    async function run(kind, fn) {
      setBusy(kind);
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError(e.message || "Something went wrong.");
      } finally {
        setBusy(null);
      }
    }
    const saveSettings = (patch) => run("settings", async () => {
      const data = await postJson("/api/gcal/settings", { ...patch, ...calendarTzPayload() });
      setInfo((i) => ({ ...i, settings: data.settings }));
    });
    const exportNow = () => run("sync", async () => {
      const hadCalendar = !!info.settings.calendarId;
      try {
        const data = await postJson("/api/gcal/sync", calendarTzPayload());
        setInfo((i) => ({ ...i, settings: data.settings, last: data.last }));
        setCalChanged(false);
        if (!hadCalendar) loadCalendars();
      } finally {
        load();
      }
    });
    const removeAll = () => run("remove", async () => {
      await postJson("/api/gcal/remove");
      setConfirmRemove(false);
      await load();
    });
    const disconnect = () => run("disconnect", async () => {
      await postJson("/api/gcal/disconnect");
      setCalendars(null);
      await load();
    });
    const setFeed = (enabled) => run("feed", async () => {
      const data = await postJson("/api/calendar/feed", { enabled });
      setInfo((i) => ({ ...i, feedPath: data.feedPath }));
    });
    if (loadError) return /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: coral } }, loadError);
    if (!info) return /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, "Checking\u2026");
    const st = info.settings || {};
    const last = info.last;
    const isLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);
    const port = window.location.port || (window.location.protocol === "https:" ? "443" : "80");
    const feedUrl = info.feedPath ? `${window.location.origin}${info.feedPath}` : null;
    const icsHref = `/api/calendar/export.ics?tz=${encodeURIComponent(browserTimeZone() || "")}`;
    const calOptions = calendars || [];
    const selectedKnown = !st.calendarId || calOptions.some((c) => c.id === st.calendarId);
    const heading = (icon, color, text, extra) => /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14, marginBottom: 6, display: "flex", alignItems: "center", gap: 7 } }, /* @__PURE__ */ React.createElement(Icon, { path: icon, size: 15, color }), " ", text, " ", extra);
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16, lineHeight: 1.5 } }, "Sends planned sessions and races to your calendar, from a week ago to ", st.weeksAhead || 12, " weeks ahead. Sessions with a start time become timed events; ones without (start time not specified) become all-day events. Set a start time when adding or editing a session."), heading(ICONS.calendar, cyan, "Google Calendar"), !info.configured ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, lineHeight: 1.6 } }, "Not configured. One-time setup:", /* @__PURE__ */ React.createElement("ol", { style: { margin: "6px 0 0", paddingLeft: 20 } }, /* @__PURE__ */ React.createElement("li", null, "In the ", /* @__PURE__ */ React.createElement("a", { href: "https://console.cloud.google.com/apis/library/calendar-json.googleapis.com", target: "_blank", rel: "noreferrer", style: { color: cyan } }, "Google Cloud console"), ", create a project and enable the Google Calendar API."), /* @__PURE__ */ React.createElement("li", null, "Set up the OAuth consent screen (External) and add your Google account as a test user."), /* @__PURE__ */ React.createElement("li", null, "Create an OAuth client ID of type ", /* @__PURE__ */ React.createElement("b", null, "Web application"), " with the redirect URI ", /* @__PURE__ */ React.createElement("code", null, "http://localhost:", port, "/gcal/callback"), "."), /* @__PURE__ */ React.createElement("li", null, "Put its ID and secret in ", /* @__PURE__ */ React.createElement("code", null, "config.json"), " as ", /* @__PURE__ */ React.createElement("code", null, "google_client_id"), " / ", /* @__PURE__ */ React.createElement("code", null, "google_client_secret"), " and restart the server."))) : !info.connected ? isLocal ? /* @__PURE__ */ React.createElement("a", { className: "btn-primary", href: "/gcal/login", style: { textDecoration: "none", width: "fit-content" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.link, size: 13, color: ink }), " Connect Google Calendar") : /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, lineHeight: 1.5 } }, "Connect from ", /* @__PURE__ */ React.createElement("code", null, "http://localhost:", port, "/"), " on the computer running ", /* @__PURE__ */ React.createElement("code", null, "server.py"), " \u2014 Google only allows that address for this kind of app. Every device shares the connection once it's made.") : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, fontSize: 13, marginBottom: 14 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.check, size: 15, color: mint }), /* @__PURE__ */ React.createElement("span", null, "Connected", info.email ? ` as ${info.email}` : ""), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: disconnect, disabled: !!busy, style: { marginLeft: "auto", padding: "5px 10px", fontSize: 12 } }, busy === "disconnect" ? "Disconnecting\u2026" : "Disconnect")), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 14, marginBottom: 12 } }, /* @__PURE__ */ React.createElement(Field, { label: "Calendar" }, /* @__PURE__ */ React.createElement(
      "select",
      {
        className: "inp",
        value: st.calendarId || "",
        disabled: !!busy,
        onChange: (e) => {
          const c = calOptions.find((x) => x.id === e.target.value);
          setCalChanged(!!last && last.ok);
          saveSettings({ calendarId: e.target.value || null, calendarSummary: c ? c.summary : null });
        }
      },
      /* @__PURE__ */ React.createElement("option", { value: "" }, `New calendar: \u201C${GCAL_NEW_CALENDAR_NAME}\u201D`),
      !selectedKnown && /* @__PURE__ */ React.createElement("option", { value: st.calendarId }, st.calendarSummary || st.calendarId),
      calOptions.map((c) => /* @__PURE__ */ React.createElement("option", { key: c.id, value: c.id }, c.summary, c.primary ? " (primary)" : ""))
    )), /* @__PURE__ */ React.createElement(Field, { label: "Export ahead" }, /* @__PURE__ */ React.createElement(
      "select",
      {
        className: "inp",
        value: st.weeksAhead || 12,
        disabled: !!busy,
        onChange: (e) => saveSettings({ weeksAhead: parseInt(e.target.value) })
      },
      CAL_WEEK_CHOICES.map((n) => /* @__PURE__ */ React.createElement("option", { key: n, value: n }, n, " weeks"))
    ))), !st.calendarId && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginBottom: 10 } }, "A separate calendar keeps workouts easy to show, hide or share on their own. It's created on the first export."), calChanged && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: amber, marginBottom: 10 } }, "Events already exported to the previous calendar stay there. Switch back and use \u201CRemove exported events\u201D if you want them gone."), calError && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, calError), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, cursor: "pointer", marginBottom: 14 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: !!st.autoSync, disabled: !!busy, onChange: (e) => saveSettings({ autoSync: e.target.checked }) }), "Keep it in sync automatically (after every schedule change, and daily)"), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: exportNow, disabled: !!busy }, /* @__PURE__ */ React.createElement(Icon, { path: busy === "sync" ? ICONS.refresh : ICONS.upload, size: 13, color: ink }), busy === "sync" ? "Exporting\u2026" : "Export / replace in Google Calendar"), !confirmRemove ? /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setConfirmRemove(true),
        disabled: !!busy || !st.calendarId,
        style: { color: coral, borderColor: coral }
      },
      "Remove exported events"
    ) : /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, padding: "6px 10px", border: `1px solid ${coral}`, borderRadius: 4 } }, "Delete every event this app added to \u201C", st.calendarSummary || "the calendar", "\u201D?", /* @__PURE__ */ React.createElement(
      "button",
      {
        onClick: removeAll,
        disabled: !!busy,
        style: { padding: "4px 10px", borderRadius: 4, fontWeight: 700, fontSize: 12, cursor: "pointer", border: "none", background: coral, color: ink }
      },
      busy === "remove" ? "Removing\u2026" : "Delete"
    ), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setConfirmRemove(false), style: { padding: "4px 10px", fontSize: 12 } }, "Cancel"))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 8, lineHeight: 1.5 } }, "Export replaces this app's events in that window with the current schedule: new sessions are added, changed ones updated, deleted ones removed. Your other events are never touched. Edits made in Google Calendar are overwritten on the next export."), last && (last.ok ? /* @__PURE__ */ React.createElement("div", { style: { marginTop: 10, fontSize: 11.5, color: dim, fontFamily: mono } }, last.trigger === "remove" ? /* @__PURE__ */ React.createElement(React.Fragment, null, "removed ", last.removed, " event", last.removed === 1 ? "" : "s") : /* @__PURE__ */ React.createElement(React.Fragment, null, last.total, " event", last.total === 1 ? "" : "s", " ", fmtCalDate(last.from), "\u2013", fmtCalDate(last.to), " in ", last.calendarSummary || "calendar", ":", " ", "+", last.inserted, " added \xB7 ", last.updated, " updated \xB7 ", last.deleted, " removed \xB7 ", last.unchanged, " unchanged"), " \xB7 ", new Date(last.time).toLocaleString(), last.trigger && last.trigger !== "manual" && last.trigger !== "remove" ? ` (auto: ${last.trigger})` : "") : /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, "Last export failed", last.time ? ` (${new Date(last.time).toLocaleString()})` : "", ": ", last.error))), error && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, error), /* @__PURE__ */ React.createElement("div", { style: { borderTop: `1px solid ${line}`, margin: "20px 0 16px" } }), heading(ICONS.download, amber, "Other calendar apps", /* @__PURE__ */ React.createElement("span", { style: { color: dim, fontWeight: 400, fontSize: 12.5 } }, "(Apple Calendar, Outlook, Thunderbird\u2026)")), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 12, lineHeight: 1.5 } }, "Download an ", /* @__PURE__ */ React.createElement("code", null, ".ics"), " file to import once. Importing a newer file into Apple Calendar or Outlook updates the same events instead of duplicating them. Or subscribe to a link so the app refreshes it by itself."), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 14 } }, /* @__PURE__ */ React.createElement("a", { className: "btn-ghost", href: icsHref, download: true, style: { textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.download, size: 13, color: paper }), " Download .ics"), !feedUrl && /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setFeed(true), disabled: !!busy }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.link, size: 13, color: paper }), " ", busy === "feed" ? "Creating\u2026" : "Create subscription link")), feedUrl && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(Field, { label: "Subscription link" }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("input", { className: "inp", readOnly: true, value: feedUrl, onFocus: (e) => e.target.select(), style: { flex: "1 1 260px", fontSize: 12 } }), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        style: { padding: "6px 12px", fontSize: 12 },
        onClick: async () => {
          try {
            await navigator.clipboard.writeText(feedUrl);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
          }
        }
      },
      copied ? "Copied" : "Copy"
    ), /* @__PURE__ */ React.createElement("a", { className: "btn-ghost", href: feedUrl.replace(/^https?:/, "webcal:"), style: { padding: "6px 12px", fontSize: 12, textDecoration: "none" } }, "Open in calendar app"))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 6, lineHeight: 1.5 } }, "Anyone with this link can read your training schedule (nothing else), without logging in \u2014 calendar apps can't. It only works for devices that can reach this server (same network or tailnet). Google Calendar's \u201CFrom URL\u201D fetches from Google's servers, so use the Google export above instead."), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, marginTop: 10 } }, /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setFeed(true), disabled: !!busy, style: { padding: "6px 12px", fontSize: 12 } }, "New link (old one stops working)"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setFeed(false), disabled: !!busy, style: { padding: "6px 12px", fontSize: 12, color: coral, borderColor: coral } }, "Turn off"))));
  }
  const UPDATE_STALE_MS = 2 * 60 * 1e3;
  function fmtAgo(sec) {
    if (!sec) return "";
    const mins = Math.round((Date.now() / 1e3 - sec) / 60);
    if (mins < 15) return "active now";
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.round(hours / 24);
    return days < 45 ? `${days} day${days === 1 ? "" : "s"} ago` : new Date(sec * 1e3).toLocaleDateString();
  }
  function AccountCard() {
    const [info, setInfo] = useState(null);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const [busy, setBusy] = useState(null);
    const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
    const [showPw, setShowPw] = useState(false);
    async function load() {
      try {
        const res = await fetch("/api/auth/account");
        if (!res.ok) throw new Error();
        setInfo(await res.json());
      } catch {
        setError("Could not load the account from the local server.");
      }
    }
    useEffect(() => {
      load();
      const onVisible = () => {
        if (document.visibilityState === "visible") load();
      };
      document.addEventListener("visibilitychange", onVisible);
      return () => document.removeEventListener("visibilitychange", onVisible);
    }, []);
    async function act(kind, url, body2, after) {
      setBusy(kind);
      setError(null);
      setNotice(null);
      try {
        const data = await postJson(url, body2);
        if (after) after(data);
        await load();
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(null);
      }
    }
    function signOut() {
      setBusy("signout");
      postJson("/api/auth/signout").finally(() => window.location.assign("/signin"));
    }
    function changePassword(e) {
      e.preventDefault();
      const min = (info == null ? void 0 : info.minPasswordLength) || 8;
      if (pw.next.length < min) return setError(`Use at least ${min} characters for the new password.`);
      if (pw.next !== pw.confirm) return setError("The two new passwords don't match.");
      act("password", "/api/auth/password", { current: pw.current, new: pw.next }, () => {
        setPw({ current: "", next: "", confirm: "" });
        setNotice("Password changed. Every other device was signed out and needs the new password.");
      });
    }
    if (!info) return error ? /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, error) : /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, "Loading\u2026");
    const others = info.sessions.filter((s) => !s.current).length;
    const pwType = showPw ? "text" : "password";
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 13 } }, "Signed in as ", /* @__PURE__ */ React.createElement("b", { style: { fontFamily: mono } }, info.username)), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: signOut, disabled: !!busy }, busy === "signout" ? "Signing out\u2026" : "Sign out")), /* @__PURE__ */ React.createElement("div", { className: "fieldlabel", style: { marginTop: 20 } }, "Signed-in devices"), /* @__PURE__ */ React.createElement("div", { style: { border: `1px solid ${line}`, borderRadius: 4 } }, info.sessions.map((s, i) => /* @__PURE__ */ React.createElement("div", { key: s.id, style: { display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderTop: i ? `1px solid ${line}` : "none", fontSize: 12.5 } }, /* @__PURE__ */ React.createElement("div", { style: { flex: 1, minWidth: 0 } }, /* @__PURE__ */ React.createElement("div", { style: { fontWeight: 600 } }, s.device, s.current && /* @__PURE__ */ React.createElement("span", { style: { marginLeft: 8, fontSize: 10.5, fontWeight: 700, color: cyan, letterSpacing: "0.06em", textTransform: "uppercase" } }, "This device")), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, fontFamily: mono, marginTop: 2 } }, [s.address, s.current ? "active now" : fmtAgo(s.last_seen), s.created_at && `since ${new Date(s.created_at * 1e3).toLocaleDateString()}`].filter(Boolean).join(" \xB7 "))), !s.current && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        style: { padding: "5px 10px", fontSize: 12 },
        disabled: !!busy,
        onClick: () => act(s.id, "/api/auth/revoke", { id: s.id })
      },
      busy === s.id ? "\u2026" : "Sign out"
    )))), others > 0 && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        style: { marginTop: 10 },
        disabled: !!busy,
        onClick: () => act("others", "/api/auth/signout-others", {}, (d) => setNotice(`Signed out ${d.signedOut} other device${d.signedOut === 1 ? "" : "s"}.`))
      },
      busy === "others" ? "Signing out\u2026" : `Sign out ${others} other device${others === 1 ? "" : "s"}`
    ), /* @__PURE__ */ React.createElement("form", { onSubmit: changePassword, style: { marginTop: 24, paddingTop: 18, borderTop: `1px solid ${line}` } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14, marginBottom: 10 } }, "Change password"), /* @__PURE__ */ React.createElement("input", { type: "text", autoComplete: "username", value: info.username, readOnly: true, hidden: true }), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 } }, /* @__PURE__ */ React.createElement(Field, { label: "Current password" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: pwType,
        autoComplete: "current-password",
        value: pw.current,
        onChange: (e) => setPw((p) => ({ ...p, current: e.target.value }))
      }
    )), /* @__PURE__ */ React.createElement(Field, { label: "New password" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: pwType,
        autoComplete: "new-password",
        value: pw.next,
        onChange: (e) => setPw((p) => ({ ...p, next: e.target.value }))
      }
    )), /* @__PURE__ */ React.createElement(Field, { label: "Confirm new password" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: pwType,
        autoComplete: "new-password",
        value: pw.confirm,
        onChange: (e) => setPw((p) => ({ ...p, confirm: e.target.value }))
      }
    ))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 14, marginTop: 14, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", type: "submit", disabled: !!busy || !pw.current || !pw.next }, busy === "password" ? "Saving\u2026" : "Change password"), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: dim, cursor: "pointer" } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: showPw, onChange: (e) => setShowPw(e.target.checked) }), " Show passwords")), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 10, lineHeight: 1.5 } }, "Changing it signs out every other device. Forgot it? On the server, run", /* @__PURE__ */ React.createElement("code", null, " python3 src/python/server.py --reset-login"), " and create the account again from the sign-in page with the new setup code. Your data is kept.")), notice && /* @__PURE__ */ React.createElement(Banner, { kind: "success" }, notice), error && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, error));
  }
  const UPDATE_RECHECK_MS = 6 * 60 * 60 * 1e3;
  const UPDATE_PHASE_TEXT = {
    starting: "Starting the update\u2026",
    checking: "Checking the latest release\u2026",
    downloading: "Downloading the new version\u2026",
    installing: "Installing. The app restarts by itself\u2026",
    restarting: "Restarting\u2026"
  };
  function checkedAgo(iso) {
    const t = Date.parse(iso || "");
    if (!t) return "";
    const mins = Math.round((Date.now() - t) / 6e4);
    if (mins < 2) return "just now";
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.round(mins / 60);
    return hours < 48 ? `${hours} h ago` : new Date(t).toLocaleDateString();
  }
  function useAppUpdate() {
    const [info, setInfo] = useState(null);
    const [phase, setPhase] = useState(null);
    const [error, setError] = useState(null);
    const [checking, setChecking] = useState(false);
    const started = useRef(null);
    const refresh = useCallback(async () => {
      try {
        const res = await fetch("/api/update/status");
        if (!res.ok) throw new Error();
        const data = await res.json();
        setInfo(data);
        return data;
      } catch {
        return null;
      }
    }, []);
    useEffect(() => {
      refresh();
      const id = setInterval(refresh, UPDATE_RECHECK_MS);
      return () => clearInterval(id);
    }, [refresh]);
    useEffect(() => {
      if (!phase) return;
      const id = setInterval(async () => {
        const data = await refresh();
        if (!data) return setPhase("restarting");
        const s = started.current;
        if (s && data.version && data.version !== s.fromVersion) return window.location.reload();
        const prog = data.progress;
        if (!prog || !s || Date.parse(prog.time) < s.at - 5e3) return;
        if (prog.state === "failed") {
          setError(prog.error || "The update failed.");
          setPhase(null);
          started.current = null;
        } else if (prog.state === "up-to-date") {
          setPhase(null);
          started.current = null;
        } else if (UPDATE_PHASE_TEXT[prog.state]) setPhase(prog.state);
      }, 2e3);
      return () => clearInterval(id);
    }, [phase, refresh]);
    async function checkNow() {
      setChecking(true);
      setError(null);
      try {
        const res = await fetch("/api/update/check", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Couldn't check (${res.status}).`);
        await refresh();
      } catch (e) {
        setError(e.message || "Couldn't check for updates.");
      } finally {
        setChecking(false);
      }
    }
    async function updateNow() {
      setError(null);
      started.current = { at: Date.now(), fromVersion: info == null ? void 0 : info.version };
      setPhase("starting");
      try {
        const res = await fetch("/api/update", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `The update didn't start (${res.status}).`);
      } catch (e) {
        setError(e.message || "The update didn't start.");
        setPhase(null);
        started.current = null;
        refresh();
      }
    }
    async function setAutoCheck(on) {
      setError(null);
      try {
        const res = await fetch("/api/update/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ autoCheck: on })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Couldn't save (${res.status}).`);
        await refresh();
      } catch (e) {
        setError(e.message || "Couldn't save the setting.");
      }
    }
    return { info, phase, error, checking, checkNow, updateNow, setAutoCheck };
  }
  function UpdateBanner({ upd, onOpenUpdate }) {
    const { info, phase, error } = upd;
    const check = info == null ? void 0 : info.check;
    const latest = check == null ? void 0 : check.latest;
    const [dismissed, setDismissed] = useState(() => {
      try {
        return localStorage.getItem("update-dismissed");
      } catch {
        return null;
      }
    });
    const show = phase || error || (check == null ? void 0 : check.available) && dismissed !== latest;
    if (!show) return null;
    const later = () => {
      setDismissed(latest);
      try {
        localStorage.setItem("update-dismissed", latest || "");
      } catch {
      }
    };
    const windows = (info == null ? void 0 : info.mode) === "windows";
    const btn = { padding: "6px 12px", fontSize: 12 };
    return /* @__PURE__ */ React.createElement("div", { role: "status", style: {
      display: "flex",
      alignItems: "center",
      gap: 10,
      flexWrap: "wrap",
      marginBottom: 16,
      padding: "10px 14px",
      borderRadius: 6,
      border: `1px solid ${error ? coral : cyan}`,
      background: error ? "rgba(225,96,77,0.12)" : "rgba(79,209,217,0.08)",
      fontSize: 13
    } }, /* @__PURE__ */ React.createElement(Icon, { path: error ? ICONS.warn : ICONS.download, size: 15, color: error ? coral : cyan }), /* @__PURE__ */ React.createElement("span", { style: { flex: 1, minWidth: 220 } }, error ? /* @__PURE__ */ React.createElement(React.Fragment, null, "Update: ", error) : phase ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("b", null, "Updating to ", latest, "."), " ", UPDATE_PHASE_TEXT[phase], " This page reloads when it's back.") : windows ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("b", null, "Fourth Discipline ", latest, " is available."), " You have ", info.version, ".") : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("b", null, check.behindBy, " new update", check.behindBy === 1 ? "" : "s", " on main"), " since this install (", check.current, ").")), !phase && !error && windows && /* @__PURE__ */ React.createElement("button", { className: "btn-primary", style: btn, onClick: upd.updateNow }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.download, size: 12, color: ink }), " Update now"), !phase && !error && !windows && /* @__PURE__ */ React.createElement("button", { className: "btn-primary", style: btn, onClick: onOpenUpdate }, "Open App update"), !phase && !error && (check == null ? void 0 : check.url) && /* @__PURE__ */ React.createElement("a", { className: "btn-link", href: check.url, target: "_blank", rel: "noreferrer" }, "What's new"), !phase && !error && /* @__PURE__ */ React.createElement("button", { className: "btn-link", onClick: later }, "Later"), error && /* @__PURE__ */ React.createElement("button", { className: "btn-link", onClick: onOpenUpdate }, "Details"));
  }
  function UpdateCheckSection({ upd }) {
    const { info, phase, checking } = upd;
    if (!(info == null ? void 0 : info.checkSupported)) return null;
    const check = info.check;
    const windows = info.mode === "windows";
    let line2;
    if (!(check == null ? void 0 : check.checkedAt) && !(check == null ? void 0 : check.error)) line2 = "Not checked yet.";
    else if (check.available) line2 = windows ? /* @__PURE__ */ React.createElement(React.Fragment, null, "Version ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, check.latest), " is available.") : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, check.behindBy, " new update", check.behindBy === 1 ? "" : "s"), " on main since this install (", check.current, ").");
    else if (check.checkedAt) line2 = windows ? "You have the latest version." : `Up to date with main (${check.current}).`;
    return /* @__PURE__ */ React.createElement("div", { style: { marginBottom: 16 } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, lineHeight: 1.6 } }, line2, " ", (check == null ? void 0 : check.url) && check.available && /* @__PURE__ */ React.createElement("a", { href: check.url, target: "_blank", rel: "noreferrer", style: { color: cyan } }, "What's new"), (check == null ? void 0 : check.checkedAt) && /* @__PURE__ */ React.createElement("span", { style: { color: dim, fontFamily: mono, fontSize: 11.5 } }, " \xB7 checked ", checkedAgo(check.checkedAt))), (check == null ? void 0 : check.error) && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: coral, marginTop: 4 } }, "Last check failed: ", check.error), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 } }, windows && (check == null ? void 0 : check.available) && /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: upd.updateNow, disabled: !!phase }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.download, size: 13, color: ink }), " ", phase ? "Updating\u2026" : "Update now"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: upd.checkNow, disabled: checking || !!phase }, checking ? "Checking\u2026" : "Check now")), phase && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginTop: 10 } }, UPDATE_PHASE_TEXT[phase], " This page reloads when it's back."), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 8, marginTop: 14, fontSize: 12.5, cursor: "pointer" } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: !!info.autoCheck, onChange: (e) => upd.setAutoCheck(e.target.checked) }), "Check for updates once a day"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4, marginLeft: 24, lineHeight: 1.5 } }, "Asks GitHub whether there's ", windows ? "a newer release" : "anything new on main", "; nothing from the app is sent.", windows ? " Updates only install when you click Update now." : ""), upd.error && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, upd.error));
  }
  function UpdateCard({ upd }) {
    var _a, _b;
    const [info, setInfo] = useState(null);
    const [requesting, setRequesting] = useState(false);
    const [error, setError] = useState(null);
    const [requestedAt, setRequestedAt] = useState(null);
    async function poll() {
      try {
        const res = await fetch("/api/update/status");
        if (!res.ok) throw new Error();
        const data = await res.json();
        setInfo(data);
        return data;
      } catch {
        return null;
      }
    }
    useEffect(() => {
      poll();
    }, []);
    const state = (_a = info == null ? void 0 : info.status) == null ? void 0 : _a.state;
    const statusTime = ((_b = info == null ? void 0 : info.status) == null ? void 0 : _b.time) ? Date.parse(info.status.time) : 0;
    const waitingOnHost = requestedAt && ((info == null ? void 0 : info.pending) || statusTime < requestedAt);
    const busy = requesting || waitingOnHost || state === "running";
    useEffect(() => {
      if (!busy) return;
      const id = setInterval(async () => {
        const data = await poll();
        const st2 = data == null ? void 0 : data.status;
        if ((st2 == null ? void 0 : st2.state) === "updated" && requestedAt && Date.parse(st2.time) >= requestedAt) {
          window.location.reload();
        }
      }, 3e3);
      return () => clearInterval(id);
    }, [busy, requestedAt]);
    async function requestUpdate() {
      setRequesting(true);
      setError(null);
      try {
        const res = await fetch("/api/update", { method: "POST" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Update request failed (${res.status}).`);
        setRequestedAt(Math.floor(Date.parse(data.requested_at) / 1e3) * 1e3);
        await poll();
      } catch (e) {
        setError(e.message || "Could not reach the local server.");
      } finally {
        setRequesting(false);
      }
    }
    const stale = waitingOnHost && (info == null ? void 0 : info.pending) && Date.now() - requestedAt > UPDATE_STALE_MS;
    const st = info == null ? void 0 : info.status;
    if ((info == null ? void 0 : info.mode) === "windows") {
      return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 12, lineHeight: 1.5 } }, info.version ? /* @__PURE__ */ React.createElement(React.Fragment, null, "Installed version ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, info.version), ". ") : null, "Updating replaces the app and keeps your data, sign-in and connections."), /* @__PURE__ */ React.createElement(UpdateCheckSection, { upd }), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, lineHeight: 1.5 } }, "Or download ", /* @__PURE__ */ React.createElement("code", null, "FourthDiscipline-Setup.exe"), " from the", " ", /* @__PURE__ */ React.createElement("a", { href: info.releasesUrl, target: "_blank", rel: "noreferrer", style: { color: cyan } }, "releases page"), " and run it."));
    }
    if ((info == null ? void 0 : info.mode) === "remote") {
      return /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, lineHeight: 1.5 } }, "This install was deployed from another machine. To update it, run", /* @__PURE__ */ React.createElement("code", null, " deploy/deploy.sh <user@this-host>"), " from that machine's checkout \u2014 only the app is replaced; this host's data (config, secrets, caches, logs) is kept.");
    }
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement(UpdateCheckSection, { upd }), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16, lineHeight: 1.5 } }, "Pulls the latest ", /* @__PURE__ */ React.createElement("code", null, "origin/main"), " and rebuilds/restarts the Docker container \u2014 only if main has moved since the last update. Runs on the host via the watcher ", /* @__PURE__ */ React.createElement("code", null, "install.sh"), " sets up (or run", /* @__PURE__ */ React.createElement("code", null, " ./update.sh"), " there by hand). The app is briefly unavailable while it restarts."), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: requestUpdate, disabled: busy }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.refresh, size: 13, color: ink }), " ", busy ? "Updating\u2026" : "Update"), stale ? /* @__PURE__ */ React.createElement(Banner, { kind: "warning" }, "No response from the host yet. The update watcher only exists on systemd hosts after running", /* @__PURE__ */ React.createElement("code", null, " ./install.sh"), " \u2014 otherwise run ", /* @__PURE__ */ React.createElement("code", null, "./update.sh"), " on the host.") : st && /* @__PURE__ */ React.createElement(Banner, { kind: st.state === "error" ? "error" : st.state === "running" ? "info" : "success" }, st.message, st.time && /* @__PURE__ */ React.createElement("span", { style: { color: dim, fontFamily: mono, fontSize: 11.5 } }, " \xB7 ", new Date(st.time).toLocaleString())), error && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, error));
  }
  function recordGoalHistory(p, overrides) {
    const today = toLocalISODate(/* @__PURE__ */ new Date());
    const history = Array.isArray(p.goalHistory) ? [...p.goalHistory] : [];
    if (history.length === 0) {
      history.push({ date: "0000-01-01", goal: p.goal, buildRatePct: p.buildRatePct, loseRatePct: p.loseRatePct });
    }
    const next = { goal: p.goal, buildRatePct: p.buildRatePct, loseRatePct: p.loseRatePct, ...overrides };
    const filtered = history.filter((h) => h.date !== today);
    filtered.push({ date: today, goal: next.goal, buildRatePct: next.buildRatePct, loseRatePct: next.loseRatePct });
    return { ...p, ...overrides, goalHistory: filtered };
  }
  function GoalCard({ profile, setProfile, goalParams, trendCorrection, weightTrendAvg, weightGoalStatus, rtCal, rtCalibrating, rtCalError, onRecalibrate, rtGoalFloor }) {
    const setGoal = (goal) => setProfile((p) => recordGoalHistory(p, { goal }));
    const range = profile.goal === "build" ? GOAL_DEFAULTS.build : profile.goal === "lose" ? GOAL_DEFAULTS.lose : null;
    const rateKey = profile.goal === "build" ? "buildRatePct" : "loseRatePct";
    const units = profile.units || "metric";
    const wUnit = weightUnitLabel(units);
    const [targetWeightText, onTargetWeightChange] = useUnitInput(profile.targetWeightKg, units, kgToDisplay, displayToKg, 1);
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16, lineHeight: 1.6 } }, "Shifts your daily Target (shown alongside modeled TDEE on the dashboard) by a steady surplus or deficit for 2\u20133x/week lifting. Defaults: ~0.25%/week gain (a common lean-bulk ceiling for experienced lifters) and ~0.5%/week loss (the conservative end of a sustainable-deficit range) \u2014 both adjustable below."), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 6, marginBottom: profile.goal === "maintain" ? 0 : 18 } }, [["maintain", "Maintain"], ["build", "Build"], ["lose", "Lose"]].map(([id, label]) => /* @__PURE__ */ React.createElement(
      "button",
      {
        key: id,
        onClick: () => setGoal(id),
        className: id === profile.goal ? "" : "btn-ghost",
        style: id === profile.goal ? { flex: 1, padding: "10px 14px", borderRadius: 4, fontWeight: 700, fontSize: 13, cursor: "pointer", border: "none", background: cyan, color: ink } : { flex: 1, padding: "10px 14px" }
      },
      label
    ))), /* @__PURE__ */ React.createElement(Field, { label: `Target weight (${wUnit})` }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        value: targetWeightText,
        onChange: (e) => onTargetWeightChange(e, (v) => setProfile((p) => ({ ...p, targetWeightKg: v }))),
        placeholder: units === "imperial" ? "154" : "70"
      }
    ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "What ", goalParams.label.toLowerCase(), " is aiming for \u2014 kept separate from the current weight above so the goal doesn't shift just because you logged a new weigh-in.", weightTrendAvg !== null && ` Currently averaging ${fmt(kgToDisplay(weightTrendAvg, units), 1)} ${wUnit} (7-day).`)), weightGoalStatus && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14, display: "flex", gap: 8, background: SEVERITY_BG[weightGoalStatus.severity], border: `1px solid ${SEVERITY_COLOR[weightGoalStatus.severity]}`, borderRadius: 4, padding: "10px 12px", fontSize: 12.5, alignItems: "flex-start" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.warn, size: 15, color: SEVERITY_COLOR[weightGoalStatus.severity] }), /* @__PURE__ */ React.createElement("span", null, formatWeightGoalMessage(weightGoalStatus, units))), range && /* @__PURE__ */ React.createElement(Field, { label: `${profile.goal === "build" ? "Weight gain" : "Weight loss"} rate \u2014 ${profile[rateKey]}%/week` }, /* @__PURE__ */ React.createElement(
      ConfirmRange,
      {
        min: range.min,
        max: range.max,
        step: "0.05",
        value: profile[rateKey],
        format: (v) => `${v}%/week`,
        onCommit: (v) => setProfile((p) => recordGoalHistory(p, { [rateKey]: v }))
      }
    ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Safe range ", range.min, "\u2013", range.max, "%/week. Faster ", profile.goal === "build" ? "gains skew toward fat" : "loss risks muscle and performance", ".")), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 8, marginTop: 18, fontSize: 12.5, cursor: "pointer" } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: profile.trendCalibration, onChange: (e) => setProfile((p) => ({ ...p, trendCalibration: e.target.checked })) }), "Auto-calibrate the target from your logged weight trend"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 6, marginLeft: 24, lineHeight: 1.5 } }, "Compares your actual weight trend (needs ~10+ days logged) against the ", goalParams.label.toLowerCase(), " rate above, and nudges the daily target toward what your real data says you need \u2014 rather than trusting the formula alone."), /* @__PURE__ */ React.createElement(Field, { label: `Target window \u2014 ${getTargetWindowDays(profile)} days` }, /* @__PURE__ */ React.createElement(
      ConfirmRange,
      {
        min: TARGET_WINDOW_MIN_DAYS,
        max: TARGET_WINDOW_MAX_DAYS,
        step: "1",
        value: getTargetWindowDays(profile),
        format: (v) => `${v} days`,
        onCommit: (v) => setProfile((p) => ({ ...p, targetWindowDays: parseInt(v, 10) }))
      }
    ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Each day's target is computed from the weigh-ins in the fixed window of days just before it (trend calibration and the maintenance weight baseline), so a past day's target never moves as new data arrives or as the dashboard range scrolls. Longer = steadier but slower to react.")), /* @__PURE__ */ React.createElement(Field, { label: `Max trend pull-down \u2014 ${fmt(getTrendMaxDeficitKcal(profile))} kcal/day` }, /* @__PURE__ */ React.createElement(
      ConfirmRange,
      {
        min: TREND_DEFICIT_MIN_KCAL,
        max: TREND_DEFICIT_MAX_KCAL,
        step: "25",
        value: getTrendMaxDeficitKcal(profile),
        format: (v) => `\u2212${v} kcal/day`,
        onCommit: (v) => setProfile((p) => ({ ...p, trendMaxDeficitKcal: parseFloat(v) }))
      }
    ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "When your weight is rising faster than the ", goalParams.label.toLowerCase(), " rate, trend calibration trims the target by at most this much \u2014 a slow pull back rather than a hard cut. Falling behind the rate can still be corrected upward by up to +", TREND_CORRECTION_MAX_SURPLUS_KCAL, " kcal/day.")), /* @__PURE__ */ React.createElement(
      RaceTrainingSettings,
      {
        profile,
        setProfile,
        rtCal,
        rtCalibrating,
        rtCalError,
        onRecalibrate
      }
    ), trendCorrection && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 12, fontFamily: mono, fontSize: 12, color: dim } }, trendCorrection.insufficient ? `Gathering data \u2014 ${trendCorrection.n} weight entries in the last ${getTargetWindowDays(profile)} days, need ~8+ spanning 10+ days.` : `Trend: ${trendCorrection.actualWeeklyRateKg >= 0 ? "+" : ""}${fmt(kgToDisplay(trendCorrection.actualWeeklyRateKg, units), 2)} ${wUnit}/wk actual vs ${trendCorrection.targetWeeklyRateKg >= 0 ? "+" : ""}${fmt(kgToDisplay(trendCorrection.targetWeeklyRateKg, units), 2)} ${wUnit}/wk target \u2192 correction ${trendCorrection.correctionKcal >= 0 ? "+" : ""}${fmt(trendCorrection.correctionKcal)} kcal/day`), rtGoalFloor && /* @__PURE__ */ React.createElement(RtGoalFloorNote, { info: rtGoalFloor, goalLabel: goalParams.label, lightDayMaxKcal: getRtLightDayMaxKcal(profile) }));
  }
  function ExpenditureAudit({ profile, setProfile, rtActive }) {
    var _a;
    const [days, setDays] = useState(56);
    const [audit, setAudit] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [showWindows, setShowWindows] = useState(false);
    async function run(n = days) {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/expenditure/audit?days=${n}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Audit failed (${res.status}).`);
        setAudit(data);
      } catch (e) {
        setError(e.message || "Could not reach the server.");
      } finally {
        setLoading(false);
      }
    }
    const p = audit && audit.ok ? audit.pooled : null;
    const rec = audit && audit.ok ? audit.recommendation : null;
    const offsetMode = (profile.neatMode || "multiplier") === "offset";
    const signed = (v) => `${v >= 0 ? "+" : "\u2212"}${fmt(Math.abs(v))}`;
    const cell = { padding: "3px 10px 3px 0", whiteSpace: "nowrap" };
    const num = { ...cell, textAlign: "right", fontFamily: mono };
    const recValue = rec ? offsetMode ? rec.neatOffset : rec.neatFactor : null;
    const curValue = offsetMode ? parseFloat(profile.neatOffset) : parseFloat(profile.neatFactor);
    const alreadyApplied = rec && Math.abs(recValue - curValue) < (offsetMode ? 13 : 6e-3);
    const lr = audit && audit.ok ? audit.loadResponse : null;
    const sp = audit && audit.ok ? audit.split : null;
    return /* @__PURE__ */ React.createElement("div", { style: { marginTop: 18, paddingTop: 16, borderTop: `1px solid ${line}` } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("div", { style: { fontWeight: 600, fontSize: 13, flex: 1, minWidth: 200 } }, "Estimate NEAT + EPOC from my data"), /* @__PURE__ */ React.createElement("select", { className: "inp", value: days, onChange: (e) => {
      const n = parseInt(e.target.value, 10);
      setDays(n);
      if (audit) run(n);
    }, style: { width: "auto" } }, [28, 56, 84, 120].map((n) => /* @__PURE__ */ React.createElement("option", { key: n, value: n }, "Last ", n, " days"))), /* @__PURE__ */ React.createElement("button", { onClick: () => run(), disabled: loading, style: { padding: "7px 12px", fontSize: 12 } }, loading ? "Analyzing\u2026" : audit ? "Re-run" : "Analyze")), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 6 } }, "Uses your food log, weigh-ins and synced workouts: what you ate, minus what went into (or came out of) body weight, is what you burned. Take away device workout calories and the rest is BMR + food thermogenesis + NEAT + EPOC \u2014 compared here with what the sliders above assume."), error && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, error), audit && !audit.ok && /* @__PURE__ */ React.createElement(Banner, { kind: "warning" }, audit.reason), p && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 12 } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, fontFamily: mono, marginBottom: 6 } }, p.start, " \u2192 ", p.end, " \xB7 ", p.days, " days \xB7 ", audit.weighInsInWindow, " weigh-ins \xB7 ", Math.round(p.intakeCoverage * 100), "% food-logged \xB7 ", Math.round(p.exerciseCoverage * 100), "% training synced"), /* @__PURE__ */ React.createElement("div", { style: { overflowX: "auto" } }, /* @__PURE__ */ React.createElement("table", { style: { fontSize: 12.5, borderCollapse: "collapse" } }, /* @__PURE__ */ React.createElement("tbody", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { style: cell }, "Mean logged intake"), /* @__PURE__ */ React.createElement("td", { style: num }, fmt(p.meanIntake)), /* @__PURE__ */ React.createElement("td", { style: { ...cell, color: dim } }, "kcal/day")), /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { style: cell }, "Stored as body weight"), /* @__PURE__ */ React.createElement("td", { style: num }, signed(p.storageKcal)), /* @__PURE__ */ React.createElement("td", { style: { ...cell, color: dim } }, "trend ", p.rateKgPerWeek >= 0 ? "+" : "", p.rateKgPerWeek, " kg/wk")), /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { style: { ...cell, fontWeight: 600 } }, "Observed expenditure"), /* @__PURE__ */ React.createElement("td", { style: { ...num, fontWeight: 600 } }, fmt(p.observedTdee)), /* @__PURE__ */ React.createElement("td", { style: { ...cell, color: dim } }, "\xB1 ", fmt(p.sd))), /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { style: cell }, "\u2212 Workouts (device)"), /* @__PURE__ */ React.createElement("td", { style: num }, fmt(p.exerciseKcal)), /* @__PURE__ */ React.createElement("td", { style: { ...cell, color: dim } }, p.trainingHoursPerDay, " h/day")), /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { style: { ...cell, fontWeight: 600 } }, "= Non-exercise"), /* @__PURE__ */ React.createElement("td", { style: { ...num, fontWeight: 600 } }, fmt(p.nonExercise)), /* @__PURE__ */ React.createElement("td", { style: { ...cell, color: dim } }, p.nonExerciseFactor, "\xD7 BMR")), /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { style: { ...cell, paddingLeft: 14, color: dim } }, "BMR"), /* @__PURE__ */ React.createElement("td", { style: { ...num, color: dim } }, fmt(p.bmr)), /* @__PURE__ */ React.createElement("td", null)), /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { style: { ...cell, paddingLeft: 14, color: dim } }, "Food thermogenesis (~10%)"), /* @__PURE__ */ React.createElement("td", { style: { ...num, color: dim } }, fmt(p.tef)), /* @__PURE__ */ React.createElement("td", null)), /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { style: { ...cell, paddingLeft: 14 } }, "NEAT + EPOC + other"), /* @__PURE__ */ React.createElement("td", { style: num }, fmt(p.neatEpocOther)), /* @__PURE__ */ React.createElement("td", null)), /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { style: cell }, "Model assumes (non-exercise)"), /* @__PURE__ */ React.createElement("td", { style: num }, fmt(p.app.nonExercise)), /* @__PURE__ */ React.createElement("td", { style: { ...cell, color: dim } }, p.app.nonExerciseFactor, "\xD7 BMR \xB7 EPOC ", fmt(p.app.epoc), p.app.fatigue ? ` \xB7 buffer ${fmt(p.app.fatigue)}` : "")), /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { style: { ...cell, fontWeight: 600 } }, "Gap"), /* @__PURE__ */ React.createElement("td", { style: { ...num, fontWeight: 600, color: rec.changeSuggested ? amber : mint } }, signed(p.gap)), /* @__PURE__ */ React.createElement("td", { style: { ...cell, color: dim } }, "kcal/day ", p.gap > 0 ? "model is under-counting" : "model is over-counting"))))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 12, padding: "8px 10px", border: `1px solid ${rec.changeSuggested ? amber : line}`, borderRadius: 4, fontSize: 12.5 } }, /* @__PURE__ */ React.createElement("span", { style: { flex: 1, minWidth: 220 } }, offsetMode ? /* @__PURE__ */ React.createElement(React.Fragment, null, "Suggested NEAT offset ", /* @__PURE__ */ React.createElement("b", null, fmt(rec.neatOffset), " kcal"), " \xB1 ", fmt(rec.neatOffsetSd), " (now ", fmt(curValue), ")") : /* @__PURE__ */ React.createElement(React.Fragment, null, "Suggested NEAT factor ", /* @__PURE__ */ React.createElement("b", null, rec.neatFactor, "\xD7"), " \xB1 ", rec.neatFactorSd, " (now ", curValue, "\xD7)"), " ", "\xB7 confidence ", rec.confidence, rec.changeSuggested ? "" : " \xB7 within noise of the current setting"), profile.raceTrainingMode && rtActive ? /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11.5, color: dim } }, "Race Training Mode is using your personal NEAT \u2014 it re-fits on its own (Setup \u2192 Goal).") : /* @__PURE__ */ React.createElement(
      "button",
      {
        disabled: alreadyApplied,
        onClick: () => setProfile((pr) => offsetMode ? { ...pr, neatOffset: String(rec.neatOffset) } : { ...pr, neatFactor: String(Math.min(1.8, Math.max(1, rec.neatFactor))) }),
        style: { padding: "5px 12px", borderRadius: 4, fontWeight: 700, fontSize: 12, cursor: alreadyApplied ? "default" : "pointer", border: "none", background: alreadyApplied ? line : amber, color: ink }
      },
      alreadyApplied ? "Applied" : "Apply"
    )), lr && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 8 } }, "Training-load response (", lr.nWindows, " two-week blocks): non-exercise burn moves ", signed(lr.slopePer100Kcal), lr.slopeSe != null ? ` \xB1 ${fmt(lr.slopeSe)}` : "", " kcal per extra 100 kcal/day of training; the model's EPOC adds ", (_a = lr.appSlopePer100Kcal) != null ? _a : "\u2014", ".", lr.note ? ` ${lr.note}` : lr.slopeSe != null && Math.abs(lr.slopePer100Kcal - (lr.appSlopePer100Kcal || 0)) > 2 * lr.slopeSe ? lr.slopePer100Kcal > (lr.appSlopePer100Kcal || 0) ? " Hard blocks cost more than the EPOC setting allows for \u2014 consider raising EPOC sensitivity." : " You likely move less on big training blocks (NEAT compensation) \u2014 EPOC sensitivity could come down." : " Consistent with the current EPOC setting."), sp && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 6 } }, "Kalman fit (", sp.span[0], " \u2192 ", sp.span[1], "): expenditure \u2248 ", sp.bmrMultiplier, "\xD7 BMR + ", sp.exerciseMultiplier, "\xD7 workout kcal", sp.identified ? "." : " \u2014 training load didn't vary enough to separate the two reliably; trust the total above, not this split."), audit.notes.map((n, i) => /* @__PURE__ */ React.createElement("div", { key: i, style: { fontSize: 11.5, color: amber, marginTop: 6 } }, n)), audit.windows.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 10 } }, /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setShowWindows((v) => !v), style: { padding: "4px 10px", fontSize: 11.5 } }, showWindows ? "Hide" : "Show", " rolling two-week estimates (", audit.windows.length, ")"), showWindows && /* @__PURE__ */ React.createElement("div", { style: { overflowX: "auto", marginTop: 8 } }, /* @__PURE__ */ React.createElement("table", { className: "data" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "From"), /* @__PURE__ */ React.createElement("th", null, "Intake"), /* @__PURE__ */ React.createElement("th", null, "kg/wk"), /* @__PURE__ */ React.createElement("th", null, "Burned"), /* @__PURE__ */ React.createElement("th", null, "Workouts"), /* @__PURE__ */ React.createElement("th", null, "Non-ex."), /* @__PURE__ */ React.createElement("th", null, "\xD7 BMR"), /* @__PURE__ */ React.createElement("th", null, "\xB1"))), /* @__PURE__ */ React.createElement("tbody", null, audit.windows.slice().reverse().map((w) => /* @__PURE__ */ React.createElement("tr", { key: w.start }, /* @__PURE__ */ React.createElement("td", null, w.start), /* @__PURE__ */ React.createElement("td", null, fmt(w.meanIntake)), /* @__PURE__ */ React.createElement("td", null, w.rateKgPerWeek >= 0 ? "+" : "", w.rateKgPerWeek), /* @__PURE__ */ React.createElement("td", null, fmt(w.observedTdee)), /* @__PURE__ */ React.createElement("td", null, fmt(w.exerciseKcal)), /* @__PURE__ */ React.createElement("td", null, fmt(w.nonExercise)), /* @__PURE__ */ React.createElement("td", null, w.nonExerciseFactor), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, fmt(w.sd)))))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Two-week windows are noisy (water and glycogen swings); the pooled number above is the one to act on."))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 8 } }, "These are effective numbers: food that never gets logged, device calories that read high or low, and BMR counted inside workout calories all show up here. That's what the targets need, since they're compared with the same log and devices.")));
  }
  function RtGoalFloorNote({ info, goalLabel, lightDayMaxKcal }) {
    const signed = (v) => `${v >= 0 ? "+" : "\u2212"}${fmt(Math.abs(v))}`;
    const allTraining = info.flooredDays === info.trainingDays;
    return /* @__PURE__ */ React.createElement(Banner, { kind: "warning" }, /* @__PURE__ */ React.createElement("b", null, "Goal masked on ", info.flooredDays, " of ", info.trainingDays, " upcoming training day", info.trainingDays === 1 ? "" : "s", "."), " ", "On ", info.label, ", ", goalLabel.toLowerCase(), " adds ", signed(info.goalKcal), " kcal and trend calibration ", signed(info.trendKcal), " kcal", info.repaidKcal > 0 ? `, and a pre-load repayment takes ${fmt(info.repaidKcal)} kcal` : "", " \u2014 net ", signed(info.netKcal - info.repaidKcal), " kcal, which would put Target below your personal demand, so Race Training Mode's training-day floor pins it to demand instead.", info.goalSign >= 0 && info.trendKcal < 0 ? ` You're already gaining faster than this goal's rate, so the trend correction cancels the surplus; switching maintain \u2194 build won't change those days. On light training days (\u2264 ${fmt(lightDayMaxKcal)} kcal of training) the trend's small deficit still applies.` : info.goalSign < 0 ? " A deficit only lands on rest days in Race Training Mode." : "", " ", info.restDays > 0 ? `Rest days (${info.restDays} upcoming) still follow the goal.` : allTraining ? "With no upcoming rest days, the goal currently has no visible effect." : "");
  }
  function RtBurnRateTable({ cal, showFootnote = true }) {
    const sc = cal.sessionCost || {};
    const cellStyle = { padding: "3px 8px", textAlign: "right", fontFamily: mono, whiteSpace: "nowrap" };
    return /* @__PURE__ */ React.createElement("div", { style: { overflowX: "auto" } }, /* @__PURE__ */ React.createElement("table", { style: { fontSize: 11.5, borderCollapse: "collapse" } }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", { style: { color: dim } }, /* @__PURE__ */ React.createElement("th", { style: { ...cellStyle, textAlign: "left", fontFamily: "inherit" } }, "kcal/h"), ZONES.map((z) => /* @__PURE__ */ React.createElement("th", { key: z.n, style: { ...cellStyle, fontFamily: "inherit" }, title: `${z.label} \xB7 ${z.hrPct}` }, "Z", z.n)), /* @__PURE__ */ React.createElement("th", { style: { ...cellStyle, textAlign: "left", fontFamily: "inherit" } }, "Max HR"), /* @__PURE__ */ React.createElement("th", { style: { ...cellStyle, fontFamily: "inherit" } }, "Sessions"))), /* @__PURE__ */ React.createElement("tbody", null, ACTIVITY_TYPES.map((t) => sc[t] && /* @__PURE__ */ React.createElement("tr", { key: t }, /* @__PURE__ */ React.createElement("td", { style: { ...cellStyle, textAlign: "left", fontFamily: "inherit" } }, t), [1, 2, 3, 4, 5].map((z) => {
      const c = sc[t].zones[z] || {};
      return /* @__PURE__ */ React.createElement(
        "td",
        {
          key: z,
          style: { ...cellStyle, color: c.ready ? paper : dim, fontWeight: c.ready ? 600 : 400, opacity: c.ready ? 1 : 0.6 },
          title: `${t} Z${z} (~${c.refHrBpm} bpm avg): ${fmt(c.kcalPerHour)} kcal/h \u2014 ${c.ready ? `in use, ${c.reason}` : `standard estimate in use (${c.reason})`}; ${c.n} session${c.n === 1 ? "" : "s"} in this zone`
        },
        fmt(c.kcalPerHour),
        c.ready ? "" : "*"
      );
    }), /* @__PURE__ */ React.createElement("td", { style: { ...cellStyle, textAlign: "left", color: dim }, title: sc[t].maxHr ? sc[t].maxHr.source : "" }, sc[t].maxHr ? `${sc[t].maxHr.bpm} bpm` : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { ...cellStyle, color: dim } }, sc[t].n, sc[t].nWithHr < sc[t].n ? ` (${sc[t].nWithHr} HR)` : ""))))), showFootnote && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Bold = accurate enough and in use for planned sessions (Dashboard, Schedule, projection); * = what's been learned so far, not accurate enough yet, so planned sessions there still use the standard estimate (hover for why). Zones are % of each sport's max HR (Z1 <60, Z2 60\u201370, Z3 70\u201380, Z4 80\u201390, Z5 90+), from each session's average HR. Recent sessions count more (half-life ", cal.thresholds ? cal.thresholds.costHalfLifeDays : 120, " days)."));
  }
  function RaceTrainingSettings({ profile, setProfile, rtCal, rtCalibrating, rtCalError, onRecalibrate }) {
    const on = !!profile.raceTrainingMode;
    const cal = rtCal && rtCal.version === RT_CAL_VERSION ? rtCal : null;
    const eb = cal && cal.energyBalance;
    const sc = cal && cal.sessionCost;
    const active = !!(cal && cal.status && cal.status.active);
    const gut = getRtGutCarbGPerH(profile);
    const [hrText, setHrText] = useState(profile.hrMaxBpm ? String(profile.hrMaxBpm) : "");
    useEffect(() => {
      setHrText(profile.hrMaxBpm ? String(profile.hrMaxBpm) : "");
    }, [profile.hrMaxBpm]);
    const commitHr = () => {
      const v = parseFloat(hrText);
      const next = v >= 120 && v <= 230 ? Math.round(v) : "";
      if (String(next) !== String(profile.hrMaxBpm || "")) setProfile((p) => ({ ...p, hrMaxBpm: next }));
      setHrText(next ? String(next) : "");
    };
    const signed = (v) => `${v >= 0 ? "+" : "\u2212"}${fmt(Math.abs(v))}`;
    const history = cal ? (cal.history || []).slice(-6).reverse() : [];
    const cellStyle = { padding: "3px 8px", textAlign: "right", fontFamily: mono, whiteSpace: "nowrap" };
    return /* @__PURE__ */ React.createElement("div", { style: { marginTop: 18, paddingTop: 16, borderTop: `1px solid ${line}` } }, /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, cursor: "pointer", fontWeight: 600 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: on, onChange: (e) => setProfile((p) => ({ ...p, raceTrainingMode: e.target.checked })) }), "Race Training Mode"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 6, marginLeft: 24, lineHeight: 1.5 } }, "Learns from your logged activities, food and weigh-ins what each kind of session costs you per hour in each heart-rate zone, and how much you burn outside training (NEAT) and after it (EPOC), re-fitting on its own as new data comes in. Planned sessions are then costed with your own numbers, a training day's target never drops below your personal demand, carbs follow the day's load, and every planned session gets fueling minimums for its effort shape. Each model is only used once it's accurate; until then the standard model fills in, and it switches over by itself."), on && /* @__PURE__ */ React.createElement("div", { style: { marginLeft: 24, marginTop: 10 } }, !cal ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: amber } }, rtCalibrating ? "Fitting your models\u2026" : "No models fitted yet.") : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, marginBottom: 8 } }, /* @__PURE__ */ React.createElement("b", { style: { color: active ? mint : amber } }, active ? "Active" : "Learning"), /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, active ? ` \u2014 personal NEAT / EPOC in use since ${cal.status.activeSince}.` : " \u2014 targets use the standard model for now.", " ", "Last fitted ", cal.fittedOn, "; re-fits automatically when your data changes.")), /* @__PURE__ */ React.createElement(RtReadiness, { cal }), eb && !eb.insufficient && /* @__PURE__ */ React.createElement("div", { style: { fontFamily: mono, fontSize: 11.5, color: dim, lineHeight: 1.7, marginTop: 10 } }, /* @__PURE__ */ React.createElement("div", null, "NEAT ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, fmt(eb.neat, 2), "\xD7 BMR"), " (\xB1", fmt(eb.neatSd, 2), ") \u2248 ", signed(eb.neatKcalPerDay || 0), " \xB1 ", fmt(eb.neatKcalPerDaySd), " kcal/day above BMR"), /* @__PURE__ */ React.createElement("div", null, "EPOC ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, fmt(eb.epocPct, 1), "%"), " of session kcal (\xB1", fmt(eb.epocPctSd, 1), ") \u2248 ", signed(eb.epocKcalPerDay || 0), " kcal/day \xB7 net of device bias"), /* @__PURE__ */ React.createElement("div", null, "Maintenance over the last ", cal.energyBalanceWindow ? `${cal.energyBalanceWindow.start} \u2192 ${cal.energyBalanceWindow.end}` : "window", ": ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, fmt(eb.meanDailyExpenditure), " \xB1 ", fmt(eb.meanDailyExpenditureSd)), " kcal/day")), sc && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 10 } }, /* @__PURE__ */ React.createElement(RtBurnRateTable, { cal })), history.length > 1 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 10 } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginBottom: 2 } }, "Recent re-fits"), /* @__PURE__ */ React.createElement("table", { style: { fontSize: 11.5, borderCollapse: "collapse", color: dim } }, /* @__PURE__ */ React.createElement("tbody", null, history.map((h) => /* @__PURE__ */ React.createElement("tr", { key: h.date }, /* @__PURE__ */ React.createElement("td", { style: { ...cellStyle, textAlign: "left" } }, h.date), /* @__PURE__ */ React.createElement("td", { style: cellStyle }, h.maintenance ? `${fmt(h.maintenance)} kcal/d` : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: cellStyle }, "NEAT ", fmt(h.neat, 2), "\xD7"), /* @__PURE__ */ React.createElement("td", { style: cellStyle }, "EPOC ", h.epocPct !== null && h.epocPct !== void 0 ? `${fmt(h.epocPct, 1)}%` : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: cellStyle }, h.readyCells, " cells"), /* @__PURE__ */ React.createElement("td", { style: { ...cellStyle, color: h.active ? mint : amber } }, h.active ? "active" : "learning")))))), (cal.notes || []).map((n, i) => /* @__PURE__ */ React.createElement("div", { key: i, style: { fontSize: 11, color: amber, marginTop: 6 } }, n))), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: onRecalibrate, disabled: rtCalibrating, style: { marginTop: 10, padding: "6px 12px", fontSize: 12 } }, rtCalibrating ? "Re-fitting\u2026" : "Re-fit now"), rtCalError && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 6, fontSize: 11.5, color: coral } }, rtCalError), /* @__PURE__ */ React.createElement(Field, { label: "Max heart rate (bpm)" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "number",
        min: "120",
        max: "230",
        value: hrText,
        placeholder: "auto",
        onChange: (e) => setHrText(e.target.value),
        onBlur: commitHr,
        onKeyDown: (e) => {
          if (e.key === "Enter") commitHr();
        },
        style: { maxWidth: 220 }
      }
    ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Sets the heart-rate zones for every sport. Leave blank to use intervals.icu's sport settings or each sport's highest recorded heart rates. Takes effect on the next re-fit.")), /* @__PURE__ */ React.createElement(Field, { label: `Long-session gut ceiling \u2014 ${gut} g carb/h` }, /* @__PURE__ */ React.createElement(
      ConfirmRange,
      {
        min: "40",
        max: "120",
        step: "5",
        value: gut,
        format: (v) => `${v} g/h`,
        onCommit: (v) => setProfile((p) => ({ ...p, rtGutCarbGPerH: v }))
      }
    ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "What your gut is currently trained to absorb in long or race-specific sessions (runs are capped at 75 g/h); used when a planned session has no ", /* @__PURE__ */ React.createElement("code", null, "fuel"), " of its own. Build toward 90\u2013110 g/h over the block (glucose:fructose mixes), practising in training first.")), /* @__PURE__ */ React.createElement(Field, { label: `Light training day \u2014 \u2264 ${fmt(getRtLightDayMaxKcal(profile))} kcal` }, /* @__PURE__ */ React.createElement(
      ConfirmRange,
      {
        min: RT_LIGHT_DAY_MIN_KCAL,
        max: RT_LIGHT_DAY_MAX_KCAL,
        step: "50",
        value: getRtLightDayMaxKcal(profile),
        format: (v) => `\u2264 ${v} kcal`,
        onCommit: (v) => setProfile((p) => ({ ...p, rtLightDayMaxKcal: parseFloat(v) }))
      }
    ), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "A training day whose predicted session calories are at or below this counts as light: the training-day floor still holds, but the trend's slow pull-down (when gaining faster than the goal) is let through instead of waiting for a rest day. Pre-load and race carb-load days never count as light."))));
  }
  function ImportTab({ onFile, csvPreview, colMap, setColMap, onImport, nutrition, onSaveManualDay, onDeleteDay, weightLog, onSaveWeight, onDeleteWeight, recoveryLog, onSaveRecovery, onDeleteRecovery, importError, importNotice, units, stravaData, intervalsData, kcalOverrides }) {
    const [dragOver, setDragOver] = useState(false);
    const [storedView, setStoredView] = useState(null);
    const dayCount = Object.keys(nutrition).length;
    const weightCount = Object.keys(weightLog).length;
    const recoveryCount = Object.keys(recoveryLog).length;
    const trainingCount = stravaData.activities.length + intervalsData.activities.length;
    const panels = [
      {
        id: "manual-nutrition",
        title: "Enter a day's macros",
        icon: ICONS.plus,
        defaultOpen: true,
        keywords: "nutrition protein carbs fat calories manual intake food",
        content: /* @__PURE__ */ React.createElement(ManualEntryCard, { nutrition, onSave: onSaveManualDay })
      },
      {
        id: "weight",
        title: "Log weight",
        icon: ICONS.plus,
        defaultOpen: true,
        keywords: "weigh-in body weight scale",
        summary: weightCount ? `${weightCount} day${weightCount === 1 ? "" : "s"} logged` : null,
        content: /* @__PURE__ */ React.createElement(WeightEntryCard, { weightLog, onSave: onSaveWeight, units })
      },
      {
        id: "recovery",
        title: "Log HRV & resting heart rate",
        icon: ICONS.plus,
        keywords: "hrv heart rate variability resting hr rhr pulse recovery morning readiness",
        summary: recoveryCount ? `${recoveryCount} day${recoveryCount === 1 ? "" : "s"} logged` : null,
        content: /* @__PURE__ */ React.createElement(RecoveryEntryCard, { recoveryLog, onSave: onSaveRecovery })
      },
      {
        id: "csv",
        title: "Import a CSV",
        icon: ICONS.upload,
        keywords: "csv spreadsheet excel file upload map columns",
        summary: csvPreview ? `${csvPreview.rows.length} rows to map` : null,
        content: /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16, lineHeight: 1.5 } }, "MacrosFirst Premium \u2192 Download Food Log (Excel), or export any spreadsheet as CSV. Drop the file here and map its columns below."), /* @__PURE__ */ React.createElement(
          "div",
          {
            onDragOver: (e) => {
              e.preventDefault();
              setDragOver(true);
            },
            onDragLeave: () => setDragOver(false),
            onDrop: (e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]);
            },
            style: {
              border: `1.5px dashed ${dragOver ? cyan : line}`,
              borderRadius: 6,
              padding: "36px 20px",
              textAlign: "center",
              background: dragOver ? "rgba(79,209,217,0.05)" : "transparent",
              transition: "all 0.15s"
            }
          },
          /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "center", marginBottom: 10 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.upload, size: 22, color: dim })),
          /* @__PURE__ */ React.createElement("div", { style: { fontSize: 13, marginBottom: 12 } }, "Drop your CSV export here, or"),
          /* @__PURE__ */ React.createElement("label", { className: "btn-ghost", style: { display: "inline-block" } }, "Choose file", /* @__PURE__ */ React.createElement("input", { type: "file", accept: ".csv", style: { display: "none" }, onChange: (e) => e.target.files[0] && onFile(e.target.files[0]) }))
        ), importError && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, importError), !importError && importNotice && /* @__PURE__ */ React.createElement(Banner, { kind: "success" }, importNotice), csvPreview && /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14, marginBottom: 4, marginTop: 20, paddingTop: 16, borderTop: `1px solid ${line}` } }, "Map columns"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16 } }, csvPreview.rows.length, " rows found. Match the columns to the fields below."), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))", gap: 12 } }, ["date", "calories", "protein", "carbs", "fat"].map((k) => /* @__PURE__ */ React.createElement(Field, { key: k, label: k }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: colMap[k], onChange: (e) => setColMap((m) => ({ ...m, [k]: e.target.value })) }, /* @__PURE__ */ React.createElement("option", { value: "" }, "\u2014 none \u2014"), csvPreview.fields.map((f) => /* @__PURE__ */ React.createElement("option", { key: f, value: f }, f)))))), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", style: { marginTop: 18 }, onClick: () => onImport() }, "Import ", csvPreview.rows.length, " rows")))
      }
    ];
    const storedButton = /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setStoredView("nutrition"),
        style: { padding: "8px 12px", fontSize: 12, display: "flex", alignItems: "center", gap: 6 },
        title: "Browse and edit everything stored on the server"
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.database, size: 13, color: cyan }),
      " Stored data\u2026"
    );
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(PanelList, { storageKey: "log", panels, placeholder: "Search log (weight, HRV, csv, macros\u2026)", toolbar: storedButton }), storedView && /* @__PURE__ */ React.createElement(
      Modal,
      {
        title: "Stored data",
        onClose: () => setStoredView(null),
        scrollKey: storedView,
        toolbar: /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap" } }, [
          ["nutrition", `Nutrition (${dayCount})`],
          ["training", `Training (${trainingCount})`],
          ["weight", `Weight (${weightCount})`],
          ["recovery", `HRV & resting HR (${recoveryCount})`]
        ].map(([id, label]) => /* @__PURE__ */ React.createElement("button", { key: id, className: `subtab ${storedView === id ? "active" : ""}`, onClick: () => setStoredView(id) }, label)))
      },
      storedView === "nutrition" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: dayCount ? 16 : 0 } }, dayCount, " day", dayCount === 1 ? "" : "s", " of intake saved. Click the pencil to edit a day."), dayCount > 0 && /* @__PURE__ */ React.createElement("div", { style: { overflowX: "auto" } }, /* @__PURE__ */ React.createElement(NutritionLogTable, { nutrition, onSave: onSaveManualDay, onDelete: onDeleteDay }))),
      storedView === "training" && /* @__PURE__ */ React.createElement(TrainingLogView, { stravaData, intervalsData, kcalOverrides }),
      storedView === "weight" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: weightCount ? 16 : 0 } }, weightCount, " day", weightCount === 1 ? "" : "s", " of weight saved. Click the pencil to edit a day."), weightCount > 0 && /* @__PURE__ */ React.createElement("div", { style: { overflowX: "auto" } }, /* @__PURE__ */ React.createElement(WeightLogTable, { weightLog, onSave: onSaveWeight, onDelete: onDeleteWeight, units }))),
      storedView === "recovery" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: recoveryCount ? 16 : 0 } }, recoveryCount, " day", recoveryCount === 1 ? "" : "s", " of HRV / resting heart rate logged by hand. Click the pencil to edit a day."), recoveryCount > 0 && /* @__PURE__ */ React.createElement("div", { style: { overflowX: "auto" } }, /* @__PURE__ */ React.createElement(RecoveryLogTable, { recoveryLog, onSave: onSaveRecovery, onDelete: onDeleteRecovery })))
    ));
  }
  function TrainingLogView({ stravaData, intervalsData, kcalOverrides }) {
    const [filter, setFilter] = useState("");
    const rows = useMemo(() => {
      const stravaDates = /* @__PURE__ */ new Set();
      const out = [];
      for (const a of stravaData.activities) {
        const date = (a.start_date_local || "").slice(0, 10);
        if (!date) continue;
        stravaDates.add(date);
        out.push({
          key: `strava-${a.id}`,
          date,
          provider: "strava",
          name: a.name || a.type || "Activity",
          type: a.type || "",
          durationMin: Math.round((a.moving_time || 0) / 60),
          kcal: stravaActivityKcal(a),
          override: kcalOverrideFor(kcalOverrides, "strava", a),
          IF: stravaIntensityFactor(a)
        });
      }
      for (const a of intervalsData.activities) {
        const date = (a.start_date_local || a.start_date || "").slice(0, 10);
        if (!date) continue;
        out.push({
          key: `intervals-${a.id}`,
          date,
          provider: "intervals",
          name: a.name || a.type || "Activity",
          type: a.type || "",
          durationMin: Math.round((a.moving_time || 0) / 60),
          kcal: activityKcal(a),
          override: kcalOverrideFor(kcalOverrides, "intervals", a),
          IF: intensityFactor(a)
        });
      }
      for (const r of out) r.superseded = r.provider === "intervals" && stravaDates.has(r.date);
      out.sort((x, y) => x.date === y.date ? y.provider.localeCompare(x.provider) : x.date < y.date ? 1 : -1);
      return out;
    }, [stravaData, intervalsData, kcalOverrides]);
    const terms = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown = terms.length ? rows.filter((r) => {
      const hay = `${r.date} ${r.provider} ${r.name} ${r.type}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    }) : rows;
    const syncedDays = (/* @__PURE__ */ new Set([...stravaData.syncedDates, ...intervalsData.syncedDates])).size;
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 12, lineHeight: 1.5 } }, rows.length, " cached activit", rows.length === 1 ? "y" : "ies", " across ", syncedDays, " synced day", syncedDays === 1 ? "" : "s", ". Read-only \u2014 this is what the server has cached from Strava and intervals.icu. On days Strava has data, intervals.icu copies are ignored by the model (shown dimmed). Change how many days get pulled in Setup \u2192 Training data. A kcal marked * is your own figure: click a matched workout on the Schedule calendar to change or reset it."), rows.length > 0 && /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "search",
        value: filter,
        onChange: (e) => setFilter(e.target.value),
        placeholder: "Filter by date, name or type\u2026",
        style: { marginBottom: 12, maxWidth: 320 }
      }
    ), shown.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { overflowX: "auto" } }, /* @__PURE__ */ React.createElement("table", { className: "data" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Date"), /* @__PURE__ */ React.createElement("th", { style: { textAlign: "left" } }, "Activity"), /* @__PURE__ */ React.createElement("th", { style: { textAlign: "left" } }, "Type"), /* @__PURE__ */ React.createElement("th", null, "Duration"), /* @__PURE__ */ React.createElement("th", null, "kcal"), /* @__PURE__ */ React.createElement("th", null, "IF"))), /* @__PURE__ */ React.createElement("tbody", null, shown.map((r) => /* @__PURE__ */ React.createElement("tr", { key: r.key, style: r.superseded ? { opacity: 0.45 } : void 0, title: r.superseded ? "Superseded by Strava data for this day" : void 0 }, /* @__PURE__ */ React.createElement("td", { style: { whiteSpace: "nowrap" } }, r.date, /* @__PURE__ */ React.createElement(ProviderBadge, { provider: r.provider })), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left" } }, r.name), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left", color: dim } }, r.type), /* @__PURE__ */ React.createElement("td", null, r.durationMin ? `${Math.floor(r.durationMin / 60)}:${String(r.durationMin % 60).padStart(2, "0")}` : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { color: amber } }, r.override !== null ? /* @__PURE__ */ React.createElement("span", { title: `Your figure \u2014 the device reported ${fmt(r.kcal)} kcal. Change or reset it from the workout on the Schedule calendar.` }, fmt(r.override), "*") : r.kcal ? fmt(r.kcal) : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, fmt(r.IF, 2))))))), rows.length > 0 && shown.length === 0 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, "No activities match \u201C", filter.trim(), "\u201D."));
  }
  function ProviderBadge({ provider }) {
    const isStrava = provider === "strava";
    return /* @__PURE__ */ React.createElement("span", { style: {
      fontSize: 10,
      fontWeight: 700,
      letterSpacing: "0.04em",
      textTransform: "uppercase",
      padding: "2px 6px",
      borderRadius: 3,
      marginLeft: 8,
      background: isStrava ? "rgba(232,163,61,0.15)" : "rgba(79,209,217,0.12)",
      color: isStrava ? amber : cyan
    } }, isStrava ? "Strava" : "intervals");
  }
  function macroCalories(protein, carbs, fat) {
    return protein * 4 + carbs * 4 + fat * 9;
  }
  function ManualEntryCard({ nutrition, onSave }) {
    const [date, setDate] = useState(() => toISODate(/* @__PURE__ */ new Date()));
    const [protein, setProtein] = useState("");
    const [carbs, setCarbs] = useState("");
    const [fat, setFat] = useState("");
    const [status, setStatus] = useState("idle");
    const [errorMsg, setErrorMsg] = useState(null);
    const dateRef = useRef(date);
    const normalized = normalizeNutritionEntry(nutrition[date]);
    const hasMacrosFirst = !!normalized.macrosfirst;
    useEffect(() => {
      dateRef.current = date;
      const applyPrefill = (source) => {
        var _a, _b, _c;
        const existing = normalizeNutritionEntry(source[date]);
        const prefill = existing.macrosfirst || existing.manual;
        setProtein(prefill ? String((_a = prefill.protein) != null ? _a : "") : "");
        setCarbs(prefill ? String((_b = prefill.carbs) != null ? _b : "") : "");
        setFat(prefill ? String((_c = prefill.fat) != null ? _c : "") : "");
      };
      applyPrefill(nutrition);
      setStatus("idle");
      setErrorMsg(null);
      storageGet("nutrition-log", null).then((fresh) => {
        if (dateRef.current === date && fresh) applyPrefill(fresh);
      });
    }, [date]);
    const p = parseFloat(protein) || 0;
    const c = parseFloat(carbs) || 0;
    const f = parseFloat(fat) || 0;
    const calories = macroCalories(p, c, f);
    const hasAny = protein !== "" || carbs !== "" || fat !== "";
    async function handleSave() {
      setStatus("saving");
      setErrorMsg(null);
      try {
        await onSave(date, { calories, protein: p, carbs: c, fat: f });
        setStatus("saved");
        setTimeout(() => setStatus((s) => s === "saved" ? "idle" : s), 1500);
      } catch (e) {
        setStatus("error");
        setErrorMsg(e.message || "Save failed \u2014 check the local server connection and retry.");
      }
    }
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16, lineHeight: 1.5 } }, "Skip the CSV for a single day \u2014 type in totals from MacrosFirst (or anywhere) and calories are computed automatically (4 kcal/g protein & carbs, 9 kcal/g fat). Pick a date that's already logged to edit it. A MacrosFirst import always takes priority over a manual entry for the same day."), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(90px, 1fr))", gap: 14 } }, /* @__PURE__ */ React.createElement(Field, { label: "Date" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "date", value: date, max: toISODate(/* @__PURE__ */ new Date()), onChange: (e) => setDate(e.target.value) })), /* @__PURE__ */ React.createElement(Field, { label: "Protein (g)" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", step: "1", value: protein, onChange: (e) => setProtein(e.target.value), placeholder: "0" })), /* @__PURE__ */ React.createElement(Field, { label: "Carbs (g)" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", step: "1", value: carbs, onChange: (e) => setCarbs(e.target.value), placeholder: "0" })), /* @__PURE__ */ React.createElement(Field, { label: "Fat (g)" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", step: "1", value: fat, onChange: (e) => setFat(e.target.value), placeholder: "0" }))), hasMacrosFirst && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14, background: "rgba(232,163,61,0.1)", border: `1px solid ${amber}`, borderRadius: 4, padding: "9px 12px", fontSize: 12, color: paper, display: "flex", gap: 8, alignItems: "flex-start" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.warn, size: 14, color: amber }), /* @__PURE__ */ React.createElement("span", null, "MacrosFirst data already exists for this day and will be used everywhere in the app instead of what you save here \u2014 unless that import is later removed.")), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 14, marginTop: 16 } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: mono, fontSize: 13, color: amber } }, "\u2248 ", fmt(calories), " kcal"), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: handleSave, disabled: !hasAny || status === "saving" }, status === "saving" ? "Saving\u2026" : normalized.manual ? "Update manual entry" : "Save this day"), status === "saved" && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 5, fontSize: 12.5, color: mint } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.check, size: 13, color: mint }), " Saved")), status === "error" && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, errorMsg, " ", /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", style: { padding: "2px 8px", marginLeft: 8 }, onClick: handleSave }, "Retry")));
  }
  function SourceBadge({ source }) {
    const isMF = source === "macrosfirst";
    return /* @__PURE__ */ React.createElement("span", { style: {
      fontSize: 10,
      fontWeight: 700,
      letterSpacing: "0.04em",
      textTransform: "uppercase",
      padding: "2px 6px",
      borderRadius: 3,
      marginLeft: 8,
      background: isMF ? "rgba(232,163,61,0.15)" : "rgba(124,139,143,0.15)",
      color: isMF ? amber : dim
    } }, isMF ? "MacrosFirst" : "Manual");
  }
  function NutritionLogTable({ nutrition, onSave, onDelete }) {
    const [editingDate, setEditingDate] = useState(null);
    const editingDateRef = useRef(null);
    const [draft, setDraft] = useState({ protein: "", carbs: "", fat: "" });
    const [status, setStatus] = useState("idle");
    const [errorMsg, setErrorMsg] = useState(null);
    const dates = Object.keys(nutrition).sort().reverse();
    function startEdit(date) {
      var _a, _b, _c;
      editingDateRef.current = date;
      setEditingDate(date);
      setStatus("idle");
      setErrorMsg(null);
      const eff = effectiveNutritionEntry(nutrition[date]);
      setDraft({ protein: String((_a = eff == null ? void 0 : eff.protein) != null ? _a : ""), carbs: String((_b = eff == null ? void 0 : eff.carbs) != null ? _b : ""), fat: String((_c = eff == null ? void 0 : eff.fat) != null ? _c : "") });
      storageGet("nutrition-log", null).then((fresh) => {
        var _a2, _b2, _c2;
        if (editingDateRef.current !== date || !fresh) return;
        const freshEff = effectiveNutritionEntry(fresh[date]);
        setDraft({ protein: String((_a2 = freshEff == null ? void 0 : freshEff.protein) != null ? _a2 : ""), carbs: String((_b2 = freshEff == null ? void 0 : freshEff.carbs) != null ? _b2 : ""), fat: String((_c2 = freshEff == null ? void 0 : freshEff.fat) != null ? _c2 : "") });
      });
    }
    function cancelEdit() {
      editingDateRef.current = null;
      setEditingDate(null);
    }
    async function commitEdit(date) {
      const p = parseFloat(draft.protein) || 0;
      const c = parseFloat(draft.carbs) || 0;
      const f = parseFloat(draft.fat) || 0;
      setStatus("saving");
      setErrorMsg(null);
      try {
        await onSave(date, { calories: macroCalories(p, c, f), protein: p, carbs: c, fat: f });
        editingDateRef.current = null;
        setEditingDate(null);
        setStatus("idle");
      } catch (e) {
        setStatus("error");
        setErrorMsg(e.message || "Save failed \u2014 check the local server connection and retry.");
      }
    }
    return /* @__PURE__ */ React.createElement("table", { className: "data" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Date"), /* @__PURE__ */ React.createElement("th", null, "Protein (g)"), /* @__PURE__ */ React.createElement("th", null, "Carbs (g)"), /* @__PURE__ */ React.createElement("th", null, "Fat (g)"), /* @__PURE__ */ React.createElement("th", null, "Calories"), /* @__PURE__ */ React.createElement("th", null))), /* @__PURE__ */ React.createElement("tbody", null, dates.map((date) => {
      const normalized = normalizeNutritionEntry(nutrition[date]);
      const e = normalized.macrosfirst || normalized.manual;
      const source = normalized.macrosfirst ? "macrosfirst" : "manual";
      const editing = editingDate === date;
      return /* @__PURE__ */ React.createElement(React.Fragment, { key: date }, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", null, date, /* @__PURE__ */ React.createElement(SourceBadge, { source })), editing ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("input", { className: "inp", style: { padding: "4px 6px", textAlign: "right" }, type: "number", value: draft.protein, onChange: (ev) => setDraft((d) => ({ ...d, protein: ev.target.value })) })), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("input", { className: "inp", style: { padding: "4px 6px", textAlign: "right" }, type: "number", value: draft.carbs, onChange: (ev) => setDraft((d) => ({ ...d, carbs: ev.target.value })) })), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("input", { className: "inp", style: { padding: "4px 6px", textAlign: "right" }, type: "number", value: draft.fat, onChange: (ev) => setDraft((d) => ({ ...d, fat: ev.target.value })) })), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, "\u2248 ", fmt(macroCalories(parseFloat(draft.protein) || 0, parseFloat(draft.carbs) || 0, parseFloat(draft.fat) || 0))), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left", whiteSpace: "nowrap" } }, /* @__PURE__ */ React.createElement(
        "button",
        {
          className: "btn-ghost",
          style: { padding: "4px 10px", marginRight: 6 },
          onClick: () => commitEdit(date),
          disabled: status === "saving",
          title: source === "macrosfirst" ? "Saves as a manual fallback \u2014 MacrosFirst data still takes priority for this day" : void 0
        },
        status === "saving" ? "Saving\u2026" : "Save"
      ), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", style: { padding: "4px 10px" }, onClick: cancelEdit, disabled: status === "saving" }, "Cancel"))) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("td", null, fmt(e.protein)), /* @__PURE__ */ React.createElement("td", null, fmt(e.carbs)), /* @__PURE__ */ React.createElement("td", null, fmt(e.fat)), /* @__PURE__ */ React.createElement("td", { style: { color: amber } }, fmt(e.calories)), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left", whiteSpace: "nowrap" } }, /* @__PURE__ */ React.createElement("button", { title: "Edit", onClick: () => startEdit(date), style: { background: "none", border: "none", cursor: "pointer", padding: 4, color: dim } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.pencil, size: 13, color: dim })), /* @__PURE__ */ React.createElement("button", { title: "Delete", onClick: () => {
        if (confirm(`Delete ${source === "macrosfirst" ? "the MacrosFirst import and any manual entry" : "the manual entry"} for ${date}?`)) onDelete(date);
      }, style: { background: "none", border: "none", cursor: "pointer", padding: 4, color: dim } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trash, size: 13, color: coral }))))), editing && status === "error" && /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { colSpan: 6, style: { padding: 0 } }, /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, errorMsg, " ", /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", style: { padding: "2px 8px", marginLeft: 8 }, onClick: () => commitEdit(date) }, "Retry")))));
    })));
  }
  function WeightEntryCard({ weightLog, onSave, units }) {
    const [date, setDate] = useState(() => toISODate(/* @__PURE__ */ new Date()));
    const [metricKg, setMetricKg] = useState("");
    const [status, setStatus] = useState("idle");
    const [errorMsg, setErrorMsg] = useState(null);
    const dateRef = useRef(date);
    useEffect(() => {
      dateRef.current = date;
      const existingKg = weightLog[date];
      setMetricKg(existingKg === void 0 ? "" : String(existingKg));
      setStatus("idle");
      setErrorMsg(null);
      storageGet("weight-log", null).then((fresh) => {
        if (dateRef.current !== date || !fresh) return;
        const freshKg = fresh[date];
        setMetricKg(freshKg === void 0 ? "" : String(freshKg));
      });
    }, [date]);
    const [text, onChange] = useUnitInput(metricKg, units, kgToDisplay, displayToKg, 1);
    const wUnit = weightUnitLabel(units);
    async function handleSave() {
      const kg = parseFloat(metricKg);
      if (Number.isNaN(kg) || kg <= 0) return;
      setStatus("saving");
      setErrorMsg(null);
      try {
        await onSave(date, Math.round(kg * 100) / 100);
        setStatus("saved");
        setTimeout(() => setStatus((s) => s === "saved" ? "idle" : s), 1500);
      } catch (e) {
        setStatus("error");
        setErrorMsg(e.message || "Save failed \u2014 check the local server connection and retry.");
      }
    }
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16, lineHeight: 1.5 } }, "Feeds directly into BMR and fueling targets for that day \u2014 body weight shifts across a training block, so this keeps demand and g/kg targets tracking you rather than a fixed Setup value."), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 14, alignItems: "end" } }, /* @__PURE__ */ React.createElement(Field, { label: "Date" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "date", value: date, max: toISODate(/* @__PURE__ */ new Date()), onChange: (e) => setDate(e.target.value) })), /* @__PURE__ */ React.createElement(Field, { label: `Weight (${wUnit})` }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", step: "0.1", value: text, onChange: (e) => onChange(e, setMetricKg), placeholder: units === "imperial" ? "154.0" : "70.0" }))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 14, marginTop: 16 } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: handleSave, disabled: !text || status === "saving" }, status === "saving" ? "Saving\u2026" : weightLog[date] !== void 0 ? "Update this day" : "Save this day"), status === "saved" && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 5, fontSize: 12.5, color: mint } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.check, size: 13, color: mint }), " Saved")), status === "error" && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, errorMsg, " ", /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", style: { padding: "2px 8px", marginLeft: 8 }, onClick: handleSave }, "Retry")));
  }
  const RECOVERY_INPUT_LIMITS = { hrv: [1, 300], restingHr: [20, 150] };
  function parseRecoveryField(text, key) {
    if (String(text).trim() === "") return null;
    const v = parseFloat(text);
    const [lo, hi] = RECOVERY_INPUT_LIMITS[key];
    return Number.isFinite(v) && v >= lo && v <= hi ? v : void 0;
  }
  function RecoveryEntryCard({ recoveryLog, onSave }) {
    const [date, setDate] = useState(() => toLocalISODate(/* @__PURE__ */ new Date()));
    const [hrv, setHrv] = useState("");
    const [rhr, setRhr] = useState("");
    const [status, setStatus] = useState("idle");
    const [errorMsg, setErrorMsg] = useState(null);
    const dateRef = useRef(date);
    useEffect(() => {
      dateRef.current = date;
      const fill = (e) => {
        setHrv(e && e.hrv !== void 0 ? String(e.hrv) : "");
        setRhr(e && e.restingHr !== void 0 ? String(e.restingHr) : "");
      };
      fill(recoveryLog[date]);
      setStatus("idle");
      setErrorMsg(null);
      storageGet("recovery-log", null).then((fresh) => {
        if (dateRef.current !== date || !fresh) return;
        fill(fresh[date]);
      });
    }, [date]);
    const hrvVal = parseRecoveryField(hrv, "hrv");
    const rhrVal = parseRecoveryField(rhr, "restingHr");
    const existing = recoveryLog[date];
    const invalid = hrvVal === void 0 || rhrVal === void 0;
    const empty = hrvVal === null && rhrVal === null;
    async function handleSave() {
      if (invalid || empty && !existing) return;
      setStatus("saving");
      setErrorMsg(null);
      try {
        await onSave(date, { hrv: hrvVal, restingHr: rhrVal });
        setStatus("saved");
        setTimeout(() => setStatus((s) => s === "saved" ? "idle" : s), 1500);
      } catch (e) {
        setStatus("error");
        setErrorMsg(e.message || "Save failed \u2014 check the local server connection and retry.");
      }
    }
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16, lineHeight: 1.5 } }, "Morning readings, ideally taken the same way each day (on waking, before getting up). Either field can be left blank. Plotted on the Dashboard next to fitness and fatigue; on days you don't log, intervals.icu's own HRV / resting HR (from a synced watch or strap) are shown instead when it has them."), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 14, alignItems: "end" } }, /* @__PURE__ */ React.createElement(Field, { label: "Date" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "date", value: date, max: toLocalISODate(/* @__PURE__ */ new Date()), onChange: (e) => setDate(e.target.value) })), /* @__PURE__ */ React.createElement(Field, { label: "HRV (rMSSD, ms)" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "1", max: "300", step: "1", value: hrv, onChange: (e) => setHrv(e.target.value), placeholder: "65" })), /* @__PURE__ */ React.createElement(Field, { label: "Resting HR (bpm)" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "20", max: "150", step: "1", value: rhr, onChange: (e) => setRhr(e.target.value), placeholder: "48" }))), invalid && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: coral, marginTop: 10 } }, hrvVal === void 0 ? "HRV should be between 1 and 300 ms. " : "", rhrVal === void 0 ? "Resting HR should be between 20 and 150 bpm." : ""), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 14, marginTop: 16 } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: handleSave, disabled: invalid || empty && !existing || status === "saving" }, status === "saving" ? "Saving\u2026" : existing ? empty ? "Clear this day" : "Update this day" : "Save this day"), status === "saved" && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 5, fontSize: 12.5, color: mint } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.check, size: 13, color: mint }), " Saved")), status === "error" && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, errorMsg, " ", /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", style: { padding: "2px 8px", marginLeft: 8 }, onClick: handleSave }, "Retry")));
  }
  function RecoveryLogTable({ recoveryLog, onSave, onDelete }) {
    const [editingDate, setEditingDate] = useState(null);
    const [draft, setDraft] = useState({ hrv: "", rhr: "" });
    const [status, setStatus] = useState("idle");
    const [errorMsg, setErrorMsg] = useState(null);
    const dates = Object.keys(recoveryLog).sort().reverse();
    const show = (v) => v === void 0 || v === null ? "\u2014" : fmt(v, 0);
    function startEdit(date) {
      const e = recoveryLog[date] || {};
      setEditingDate(date);
      setStatus("idle");
      setErrorMsg(null);
      setDraft({ hrv: e.hrv !== void 0 ? String(e.hrv) : "", rhr: e.restingHr !== void 0 ? String(e.restingHr) : "" });
    }
    async function commitEdit(date) {
      const hrv = parseRecoveryField(draft.hrv, "hrv");
      const restingHr = parseRecoveryField(draft.rhr, "restingHr");
      if (hrv === void 0 || restingHr === void 0) {
        setStatus("error");
        setErrorMsg("HRV should be 1\u2013300 ms and resting HR 20\u2013150 bpm (leave a field blank to clear it).");
        return;
      }
      setStatus("saving");
      setErrorMsg(null);
      try {
        await onSave(date, { hrv, restingHr });
        setEditingDate(null);
        setStatus("idle");
      } catch (e) {
        setStatus("error");
        setErrorMsg(e.message || "Save failed \u2014 check the local server connection and retry.");
      }
    }
    const cellInput = (key) => /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        style: { padding: "4px 6px", textAlign: "right", width: 80 },
        type: "number",
        step: "1",
        value: draft[key],
        onChange: (ev) => setDraft((d) => ({ ...d, [key]: ev.target.value }))
      }
    );
    return /* @__PURE__ */ React.createElement("table", { className: "data" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Date"), /* @__PURE__ */ React.createElement("th", null, "HRV (ms)"), /* @__PURE__ */ React.createElement("th", null, "Resting HR (bpm)"), /* @__PURE__ */ React.createElement("th", null))), /* @__PURE__ */ React.createElement("tbody", null, dates.map((date) => {
      const e = recoveryLog[date] || {};
      const editing = editingDate === date;
      return /* @__PURE__ */ React.createElement(React.Fragment, { key: date }, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", null, date), editing ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("td", null, cellInput("hrv")), /* @__PURE__ */ React.createElement("td", null, cellInput("rhr")), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left", whiteSpace: "nowrap" } }, /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", style: { padding: "4px 10px", marginRight: 6 }, onClick: () => commitEdit(date), disabled: status === "saving" }, status === "saving" ? "Saving\u2026" : "Save"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", style: { padding: "4px 10px" }, onClick: () => setEditingDate(null), disabled: status === "saving" }, "Cancel"))) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("td", null, show(e.hrv)), /* @__PURE__ */ React.createElement("td", null, show(e.restingHr)), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left", whiteSpace: "nowrap" } }, /* @__PURE__ */ React.createElement("button", { title: "Edit", onClick: () => startEdit(date), style: { background: "none", border: "none", cursor: "pointer", padding: 4, color: dim } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.pencil, size: 13, color: dim })), /* @__PURE__ */ React.createElement("button", { title: "Delete", onClick: () => {
        if (confirm(`Delete HRV / resting HR for ${date}?`)) onDelete(date);
      }, style: { background: "none", border: "none", cursor: "pointer", padding: 4, color: dim } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trash, size: 13, color: coral }))))), editing && status === "error" && /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { colSpan: 4, style: { padding: 0 } }, /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, errorMsg))));
    })));
  }
  function WeightLogTable({ weightLog, onSave, onDelete, units }) {
    const [editingDate, setEditingDate] = useState(null);
    const editingDateRef = useRef(null);
    const [draft, setDraft] = useState("");
    const [status, setStatus] = useState("idle");
    const [errorMsg, setErrorMsg] = useState(null);
    const dates = Object.keys(weightLog).sort().reverse();
    function startEdit(date) {
      editingDateRef.current = date;
      setEditingDate(date);
      setStatus("idle");
      setErrorMsg(null);
      setDraft(String(roundTo(kgToDisplay(weightLog[date], units), 1)));
      storageGet("weight-log", null).then((fresh) => {
        if (editingDateRef.current !== date || !fresh || fresh[date] === void 0) return;
        setDraft(String(roundTo(kgToDisplay(fresh[date], units), 1)));
      });
    }
    function cancelEdit() {
      editingDateRef.current = null;
      setEditingDate(null);
    }
    async function commitEdit(date) {
      const v = parseFloat(draft);
      if (Number.isNaN(v) || v <= 0) return;
      setStatus("saving");
      setErrorMsg(null);
      try {
        await onSave(date, Math.round(displayToKg(v, units) * 100) / 100);
        editingDateRef.current = null;
        setEditingDate(null);
        setStatus("idle");
      } catch (e) {
        setStatus("error");
        setErrorMsg(e.message || "Save failed \u2014 check the local server connection and retry.");
      }
    }
    return /* @__PURE__ */ React.createElement("table", { className: "data" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Date"), /* @__PURE__ */ React.createElement("th", null, "Weight (", weightUnitLabel(units), ")"), /* @__PURE__ */ React.createElement("th", null))), /* @__PURE__ */ React.createElement("tbody", null, dates.map((date) => {
      const kg = weightLog[date];
      const editing = editingDate === date;
      return /* @__PURE__ */ React.createElement(React.Fragment, { key: date }, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", null, date), editing ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("input", { className: "inp", style: { padding: "4px 6px", textAlign: "right" }, type: "number", step: "0.1", value: draft, onChange: (ev) => setDraft(ev.target.value) })), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left", whiteSpace: "nowrap" } }, /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", style: { padding: "4px 10px", marginRight: 6 }, onClick: () => commitEdit(date), disabled: status === "saving" }, status === "saving" ? "Saving\u2026" : "Save"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", style: { padding: "4px 10px" }, onClick: cancelEdit, disabled: status === "saving" }, "Cancel"))) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("td", null, fmt(kgToDisplay(kg, units), 1)), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left", whiteSpace: "nowrap" } }, /* @__PURE__ */ React.createElement("button", { title: "Edit", onClick: () => startEdit(date), style: { background: "none", border: "none", cursor: "pointer", padding: 4, color: dim } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.pencil, size: 13, color: dim })), /* @__PURE__ */ React.createElement("button", { title: "Delete", onClick: () => {
        if (confirm(`Delete weight entry for ${date}?`)) onDelete(date);
      }, style: { background: "none", border: "none", cursor: "pointer", padding: 4, color: dim } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trash, size: 13, color: coral }))))), editing && status === "error" && /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { colSpan: 3, style: { padding: 0 } }, /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, errorMsg, " ", /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", style: { padding: "2px 8px", marginLeft: 8 }, onClick: () => commitEdit(date) }, "Retry")))));
    })));
  }
  const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const ACTIVITY_COLORS = { Run: coral, Ride: cyan, Swim: mint, Strength: gold, Other: amber };
  const ACTIVITY_EMOJI = { Run: "\u{1F3C3}", Ride: "\u{1F6B4}", Swim: "\u{1F3CA}", Strength: "\u{1F3CB}\uFE0F", Other: "\u26A1" };
  function emptyScheduleForm() {
    return {
      kind: "recurring",
      activityType: "Run",
      zone: 2,
      durationMin: "45",
      daysOfWeek: [],
      startDate: toLocalISODate(/* @__PURE__ */ new Date()),
      endDate: "",
      ongoing: true,
      notes: "",
      date: toLocalISODate(/* @__PURE__ */ new Date()),
      startTime: "",
      // "" = not specified
      followsId: "",
      // "" = own start time; else the link id of the session this one starts right after
      stackOnActuals: false,
      // count its estimate on top of the day's synced workouts until it's matched (see dailyRows)
      raceDate: toLocalISODate(/* @__PURE__ */ new Date()),
      carbLoadEnabled: true,
      carbLoadDays: String(CARB_LOAD_DAYS),
      // Race goal (the Coach judges it): finish time "H:MM[:SS]", A/B/C priority, course notes,
      // and a distance for races whose name doesn't say it (e.g. "Hill race" → 12 km).
      goalTime: "",
      goalPriority: "",
      goalNotes: "",
      raceDistanceKm: "",
      sourceActivity: null
    };
  }
  function sourceActivityLabel(src) {
    return `${src.date} \xB7 ${src.name} \xB7 ${src.durationMin}min \xB7 ${src.kcal}kcal`;
  }
  function scheduleRowStyle(highlighted) {
    return {
      display: "flex",
      alignItems: "center",
      gap: 12,
      padding: "10px 12px",
      background: highlighted ? "rgba(79,209,217,0.15)" : panel2,
      border: `1px solid ${highlighted ? cyan : line}`,
      borderRadius: 5,
      fontSize: 12.5,
      transition: "background 0.3s, border-color 0.3s"
    };
  }
  function scheduleEntryFromForm(form) {
    const base = {
      activityType: form.activityType,
      zone: form.zone,
      durationMin: parseInt(form.durationMin) || 0,
      notes: form.notes,
      sourceActivity: form.sourceActivity,
      startTime: form.kind !== "race" && form.followsId ? null : normalizeStartTime(form.startTime)
    };
    if (form.kind !== "race" && form.followsId) base.followsId = form.followsId;
    if (form.kind !== "race" && form.stackOnActuals) base.stackOnActuals = true;
    if (form.kind === "race") {
      const goal = {};
      if ((form.goalTime || "").trim()) goal.goalTime = form.goalTime.trim();
      if (form.goalPriority) goal.goalPriority = form.goalPriority;
      if ((form.goalNotes || "").trim()) goal.goalNotes = form.goalNotes.trim();
      if (parseFloat(form.raceDistanceKm) > 0) goal.raceDistanceKm = parseFloat(form.raceDistanceKm);
      return {
        kind: "race",
        ...base,
        raceDate: form.raceDate,
        carbLoadDays: form.carbLoadEnabled ? Math.max(1, parseInt(form.carbLoadDays) || CARB_LOAD_DAYS) : 0,
        ...goal
      };
    }
    if (form.kind === "single") return { kind: "single", ...base, date: form.date };
    return {
      kind: "recurring",
      ...base,
      daysOfWeek: form.daysOfWeek,
      startDate: form.startDate,
      endDate: form.ongoing ? null : form.endDate || null,
      ...form.skipDates && form.skipDates.length ? { skipDates: form.skipDates } : {}
    };
  }
  function scheduleFormFromEntry(s) {
    const common = {
      ...emptyScheduleForm(),
      activityType: normalizeActivityType(s.activityType),
      zone: s.zone,
      durationMin: String(s.durationMin),
      notes: s.notes || "",
      sourceActivity: s.sourceActivity || null,
      startTime: normalizeStartTime(s.startTime) || "",
      followsId: s.kind !== "race" && s.followsId ? s.followsId : "",
      stackOnActuals: s.kind !== "race" && s.stackOnActuals === true
    };
    if (s.kind === "race") {
      return {
        ...common,
        kind: "race",
        raceDate: s.raceDate,
        carbLoadEnabled: raceCarbLoadDays(s) > 0,
        carbLoadDays: String(raceCarbLoadDays(s) || CARB_LOAD_DAYS),
        goalTime: s.goalTime || "",
        goalPriority: s.goalPriority || "",
        goalNotes: s.goalNotes || "",
        raceDistanceKm: s.raceDistanceKm ? String(s.raceDistanceKm) : ""
      };
    }
    if (s.kind === "single") return { ...common, kind: "single", date: s.date };
    return {
      ...common,
      kind: "recurring",
      daysOfWeek: s.daysOfWeek,
      startDate: s.startDate,
      endDate: s.endDate || "",
      ongoing: !s.endDate,
      skipDates: s.skipDates || []
    };
  }
  function scheduleEntryLabel(s) {
    const at = s.startTime ? `${fmtStartTime(s.startTime)} \xB7 ` : "";
    if (s.kind === "race") return at + (s.notes || `${s.activityType} race`);
    return `${at}${s.activityType} Z${s.zone} \xB7 ${s.durationMin} min${s.notes ? ` \xB7 ${s.notes}` : ""}`;
  }
  function normalizeStartTime(v) {
    const m = typeof v === "string" ? v.trim().match(/^(\d{1,2}):(\d{2})/) : null;
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return `${m[1].padStart(2, "0")}:${m[2]}`;
  }
  function fmtStartTime(t) {
    if (!t) return "";
    const [h, m] = t.split(":").map(Number);
    return new Date(2e3, 0, 1, h, m).toLocaleTimeString(void 0, { hour: "numeric", minute: "2-digit" });
  }
  function byStartTime(a, b) {
    if (!a.startTime || !b.startTime) return a.startTime ? -1 : b.startTime ? 1 : 0;
    return a.startTime < b.startTime ? -1 : a.startTime > b.startTime ? 1 : 0;
  }
  function sessionLinkId(s) {
    return s && (s.linkId || s.id) || null;
  }
  function addMinutesToTime(t, min) {
    const [h, m] = t.split(":").map(Number);
    const total = h * 60 + m + Math.round(min || 0);
    if (total >= 24 * 60) return null;
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  }
  function orderDaySessions(sessions) {
    const byLink = /* @__PURE__ */ new Map();
    for (const x of sessions) if (!byLink.has(sessionLinkId(x))) byLink.set(sessionLinkId(x), x);
    const prevOf = (x) => {
      const p = x.followsId ? byLink.get(x.followsId) : null;
      return p && p !== x ? p : null;
    };
    const memo = /* @__PURE__ */ new Map();
    function start(x, seen = /* @__PURE__ */ new Set()) {
      if (memo.has(x)) return memo.get(x);
      const p = prevOf(x);
      let t = x.startTime || null;
      if (p && !seen.has(x)) {
        seen.add(x);
        const ps = start(p, seen);
        t = ps ? addMinutesToTime(ps, p.durationMin) : null;
      }
      memo.set(x, t);
      return t;
    }
    const out = [];
    const placed = /* @__PURE__ */ new Set();
    function place(x) {
      if (placed.has(x)) return;
      placed.add(x);
      out.push({ ...x, startTime: start(x), after: prevOf(x) });
      sessions.filter((y) => prevOf(y) === x).forEach(place);
    }
    const roots = sessions.filter((x) => !prevOf(x) || placed.has(prevOf(x))).map((x) => ({ ...x, startTime: start(x), _x: x })).sort(byStartTime).map((r) => r._x);
    roots.forEach(place);
    sessions.forEach(place);
    return out;
  }
  function shortSessionLabel(s) {
    return `${s.activityType} Z${s.zone} \xB7 ${s.durationMin}m${s.notes ? ` \xB7 ${s.notes}` : ""}`;
  }
  function brickCandidates(schedule, form, selfId) {
    const selfLink = selfId ? sessionLinkId(schedule.find((x) => x.id === selfId)) : null;
    const leadsToSelf = (x) => {
      const seen = /* @__PURE__ */ new Set();
      let cur = x;
      while (cur && cur.followsId && !seen.has(cur)) {
        if (selfLink && cur.followsId === selfLink) return true;
        seen.add(cur);
        cur = schedule.find((y) => sessionLinkId(y) === cur.followsId && y.kind !== "race");
      }
      return false;
    };
    const days = form.kind === "single" ? [weekdayOfKey(form.date)] : form.daysOfWeek;
    const out = [];
    const seenLinks = /* @__PURE__ */ new Set();
    for (const x of schedule) {
      if (x.kind === "race" || x.id === selfId || selfLink && sessionLinkId(x) === selfLink) continue;
      const ok = form.kind === "single" ? x.kind === "single" ? x.date === form.date : getScheduledSessionsForDate([x], form.date).length > 0 : x.kind !== "single" && (x.daysOfWeek || []).some((d) => days.includes(d));
      if (!ok || leadsToSelf(x) || seenLinks.has(sessionLinkId(x))) continue;
      seenLinks.add(sessionLinkId(x));
      out.push(x);
    }
    return out;
  }
  const TRANSITION_SLOW_RATIO = 1.25;
  const TRANSITION_MAX_SEC = 2 * 3600;
  const TRANSITION_OVERLAP_SEC = 60;
  const SPORT_NOUN = { Ride: "Bike" };
  function sportNoun(t) {
    return SPORT_NOUN[t] || t;
  }
  function activityEndSec(a) {
    return a.startSec + (a.elapsedSec || a.durationMin * 60);
  }
  function buildBrickTransitions(schedule, activityLibrary, matchOverrides) {
    const byDate = {};
    for (const a of activityLibrary) (byDate[a.date] || (byDate[a.date] = [])).push(a);
    const races = getRaces(schedule);
    const transitions = [], skipped = [];
    for (const date of Object.keys(byDate).sort().reverse()) {
      const sessions = orderDaySessions(getScheduledSessionsForDate(schedule, date));
      if (!sessions.length) continue;
      const race = races.find((r) => r.raceDate === date);
      const { pairs, extras } = matchDayActivities(
        race ? [{ ...race, isRace: true }, ...sessions] : sessions,
        byDate[date],
        (matchOverrides || {})[date]
      );
      const loggedFor = new Map(pairs.map((p) => [p.planned.id, p.actual ? [].concat(p.actual) : []]));
      rtDayEfforts(sessions).forEach(({ legs }, n) => {
        const recs = legs.flatMap((l, leg) => loggedFor.get(l.id).map((a) => ({ a, leg })));
        const sports = new Set(recs.map((r) => r.a.activityType));
        if (sports.size < 2) return;
        const skip = (key, label, reason) => skipped.push({ id: `${date}-${n}-${key}`, date, label, reason });
        if (recs.some((r) => r.a.startSec == null)) {
          return skip("t", [...sports].map(sportNoun).join(" + "), "a workout has no start time");
        }
        const first = Math.min(...recs.map((r) => r.a.startSec)), last = Math.max(...recs.map((r) => r.a.startSec));
        for (const a of extras) {
          if (a.startSec != null && sports.has(a.activityType) && a.startSec > first && a.startSec < last) recs.push({ a, leg: null });
        }
        recs.sort((x, y) => x.a.startSec - y.a.startSec);
        const blocks = [];
        for (const r of recs) {
          const cur = blocks[blocks.length - 1];
          if (cur && cur[0].a.activityType === r.a.activityType) cur.push(r);
          else blocks.push([r]);
        }
        for (let i = 1; i < blocks.length; i++) {
          const from = blocks[i - 1], to = blocks[i];
          const fromType = from[0].a.activityType, toType = to[0].a.activityType;
          const label = `${sportNoun(fromType)} \u2192 ${sportNoun(toType)}`;
          const fromLeg = Math.max(...from.map((r) => r.leg == null ? -1 : r.leg));
          const toLeg = Math.min(...to.map((r) => r.leg == null ? legs.length : r.leg));
          const missing = legs.find((l, k) => k > fromLeg && k < toLeg && fromLeg >= 0 && toLeg < legs.length && !loggedFor.get(l.id).length && l.activityType !== fromType && l.activityType !== toType);
          if (missing) {
            skip(i, label, `the ${sportNoun(missing.activityType).toLowerCase()} in between isn't logged`);
            continue;
          }
          const lastFrom = from.reduce((m, r) => activityEndSec(r.a) > activityEndSec(m.a) ? r : m);
          const sec = to[0].a.startSec - activityEndSec(lastFrom.a);
          if (sec < -TRANSITION_OVERLAP_SEC) {
            skip(i, label, "the recordings overlap");
            continue;
          }
          if (sec > TRANSITION_MAX_SEC) {
            skip(i, label, `${fmtTransition(sec)} apart, so not counted as a brick`);
            continue;
          }
          transitions.push({
            id: `${date}-${n}-${i}`,
            date,
            type: `${fromType}>${toType}`,
            label,
            sec: Math.max(0, sec),
            from: from.map((r) => r.a),
            to: to.map((r) => r.a),
            approx: !lastFrom.a.elapsedKnown
          });
        }
      });
    }
    const byType = {};
    for (const t of transitions) (byType[t.type] || (byType[t.type] = [])).push(t);
    for (const list of Object.values(byType)) {
      const mean = list.reduce((sum, t) => sum + t.sec, 0) / list.length;
      for (const t of list) {
        t.mean = mean;
        t.slow = t.sec > mean * TRANSITION_SLOW_RATIO;
      }
    }
    return { transitions, skipped };
  }
  function fmtTransition(sec) {
    const s = Math.round(sec), h = Math.floor(s / 3600), pad = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
  }
  function transitionOverPct(t) {
    return Math.round((t.sec / t.mean - 1) * 100);
  }
  function transitionLegsText(t) {
    const side = (acts) => acts.map((a) => `${sportNoun(a.activityType)} ${a.durationMin}m`).join(" + ");
    return `${side(t.from)} \u2192 ${side(t.to)}`;
  }
  const TRANSITION_BIN_STEPS = [15, 30, 60, 120, 300, 600, 900];
  const TRANSITION_MAX_BINS = 12;
  function transitionBins(list) {
    const secs = list.map((t) => t.sec);
    const lo = Math.min(...secs), hi = Math.max(...secs);
    const from = (st) => Math.floor(lo / st) * st;
    const count = (st) => Math.floor((hi - from(st)) / st) + 1;
    const step = TRANSITION_BIN_STEPS.find((st) => count(st) <= TRANSITION_MAX_BINS) || TRANSITION_BIN_STEPS[TRANSITION_BIN_STEPS.length - 1];
    const start = Math.max(0, from(step) - step);
    const n = Math.round((from(step) - start) / step) + count(step) + 1;
    const bins = Array.from({ length: n }, (_, i) => ({ x0: start + i * step, x1: start + (i + 1) * step, items: [] }));
    for (const t of list) bins[Math.floor((t.sec - start) / step)].items.push(t);
    return { bins, step };
  }
  function TransitionHistogram({ list, width = 0, height = 0 }) {
    const [hover, setHover] = useState(null);
    const { bins, step } = useMemo(() => transitionBins(list), [list]);
    if (!width) return null;
    const m = { top: 40, right: 12, bottom: 38, left: 34 };
    const w = width - m.left - m.right, h = height - m.top - m.bottom;
    const x0 = bins[0].x0, x1 = bins[bins.length - 1].x1;
    const X = (sec) => m.left + (sec - x0) / (x1 - x0) * w;
    const maxN = Math.max(...bins.map((b2) => b2.items.length));
    const yStep = Math.max(1, Math.ceil(maxN / 4));
    const yMax = Math.ceil(maxN / yStep) * yStep;
    const Y = (n) => m.top + h - n / yMax * h;
    const slot = w / bins.length;
    const barW = slot - 2;
    const labelEvery = Math.ceil(44 / slot);
    const mean = list[0].mean, limit = mean * TRANSITION_SLOW_RATIO;
    const bar = (x, yTop, yBottom, fill, round) => {
      const r = round ? Math.min(4, yBottom - yTop, barW / 2) : 0;
      return /* @__PURE__ */ React.createElement("path", { fill, d: `M${x},${yBottom}V${yTop + r}q0,${-r} ${r},${-r}H${x + barW - r}q${r},0 ${r},${r}V${yBottom}Z` });
    };
    const refLine = (sec, text, row) => {
      if (sec > x1) return null;
      const x = X(sec), room = 90, right = row === 1 ? x > room : x > width - room;
      return /* @__PURE__ */ React.createElement("g", null, /* @__PURE__ */ React.createElement("line", { x1: x, x2: x, y1: m.top - 24 + row * 15, y2: m.top + h, stroke: dim, strokeWidth: 1.5, strokeDasharray: "6 4" }), /* @__PURE__ */ React.createElement("text", { x: x + (right ? -5 : 5), y: m.top - 17 + row * 15, textAnchor: right ? "end" : "start", fontSize: 11, fill: paper }, text));
    };
    const b = hover !== null ? bins[hover] : null;
    const range = (x) => `${fmtTransition(x.x0)}\u2013${fmtTransition(x.x1)}`;
    return /* @__PURE__ */ React.createElement("div", { style: { position: "relative", width, height } }, /* @__PURE__ */ React.createElement(
      "svg",
      {
        width,
        height,
        role: "img",
        style: { display: "block", fontFamily: mono },
        "aria-label": `${list[0].label} transition times: ${list.length} logged, mean ${fmtTransition(mean)}. Every value is in the table below.`
      },
      Array.from({ length: yMax / yStep + 1 }, (_, i) => i * yStep).map((n) => /* @__PURE__ */ React.createElement("g", { key: n }, /* @__PURE__ */ React.createElement("line", { x1: m.left, x2: m.left + w, y1: Y(n), y2: Y(n), stroke: line, strokeWidth: 1 }), /* @__PURE__ */ React.createElement("text", { x: m.left - 8, y: Y(n) + 4, textAnchor: "end", fontSize: 11, fill: dim }, n))),
      bins.map((bin, i) => {
        const ok = bin.items.filter((t) => !t.slow).length, slow = bin.items.length - ok;
        const x = m.left + i * slot + (slot - barW) / 2;
        return /* @__PURE__ */ React.createElement("g", { key: bin.x0 }, ok > 0 && bar(x, Y(ok), Y(0), cyan, slow === 0), slow > 0 && bar(x, Y(ok + slow), Y(ok) - (ok ? 2 : 0), amber, true));
      }),
      refLine(mean, `mean ${fmtTransition(mean)}`, 1),
      refLine(limit, `+25% ${fmtTransition(limit)}`, 0),
      bins.map((bin, i) => i % labelEvery === 0 && /* @__PURE__ */ React.createElement("text", { key: bin.x0, x: m.left + i * slot, y: m.top + h + 16, textAnchor: "middle", fontSize: 11, fill: dim }, fmtTransition(bin.x0))),
      /* @__PURE__ */ React.createElement("text", { x: m.left + w / 2, y: height - 5, textAnchor: "middle", fontSize: 11, fill: dim }, "transition time (min:sec)"),
      bins.map((bin, i) => /* @__PURE__ */ React.createElement(
        "rect",
        {
          key: bin.x0,
          x: m.left + i * slot,
          y: m.top,
          width: slot,
          height: h,
          fill: paper,
          fillOpacity: hover === i && bin.items.length ? 0.06 : 0,
          tabIndex: bin.items.length ? 0 : void 0,
          style: { outline: "none" },
          "aria-label": bin.items.length ? `${range(bin)}: ${bin.items.length}` : void 0,
          onMouseEnter: () => setHover(i),
          onMouseLeave: () => setHover(null),
          onClick: () => setHover(i),
          onFocus: () => setHover(i),
          onBlur: () => setHover(null)
        }
      ))
    ), b && b.items.length > 0 && /* @__PURE__ */ React.createElement("div", { style: {
      position: "absolute",
      top: m.top,
      pointerEvents: "none",
      zIndex: 2,
      background: panel2,
      border: `1px solid ${line}`,
      borderRadius: 4,
      padding: "8px 10px",
      fontFamily: mono,
      fontSize: 11.5,
      whiteSpace: "nowrap",
      ...hover < bins.length / 2 ? { left: m.left + (hover + 1) * slot + 6 } : { right: width - m.left - hover * slot + 6 }
    } }, /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginBottom: 4 } }, range(b), " \xB7 ", b.items.length, " brick", b.items.length === 1 ? "" : "s"), b.items.slice(0, 6).map((t) => /* @__PURE__ */ React.createElement("div", { key: t.id, style: { display: "flex", justifyContent: "space-between", gap: 14 } }, /* @__PURE__ */ React.createElement("span", null, fmtCalDate(t.date)), /* @__PURE__ */ React.createElement("span", null, fmtTransition(t.sec), t.slow ? ` \xB7 +${transitionOverPct(t)}%` : ""))), b.items.length > 6 && /* @__PURE__ */ React.createElement("div", { style: { color: dim } }, "+", b.items.length - 6, " more")));
  }
  function BrickTransitionsCard({ data }) {
    const { transitions, skipped } = data;
    const [picked, setPicked] = useState(null);
    const types = useMemo(() => {
      const map = /* @__PURE__ */ new Map();
      for (const t of transitions) {
        const e = map.get(t.type) || { id: t.type, label: t.label, n: 0, slow: 0 };
        e.n += 1;
        if (t.slow) e.slow += 1;
        map.set(t.type, e);
      }
      return [...map.values()].sort((a, b) => b.n - a.n || (a.label < b.label ? -1 : 1));
    }, [transitions]);
    const type = types.find((t) => t.id === picked) || types.find((t) => t.id === "Ride>Run") || types[0] || null;
    const list = useMemo(() => transitions.filter((t) => type && t.type === type.id), [transitions, type && type.id]);
    const slow = list.filter((t) => t.slow);
    const sorted = list.map((t) => t.sec).sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    const median = sorted.length ? sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2 : 0;
    const key = (color, text) => /* @__PURE__ */ React.createElement("span", { style: { display: "inline-flex", alignItems: "center", gap: 5 } }, /* @__PURE__ */ React.createElement("span", { style: { width: 9, height: 9, borderRadius: 2, background: color } }), " ", text);
    const cell = { padding: "5px 12px 5px 0", borderBottom: `1px solid ${line}`, textAlign: "left", verticalAlign: "top" };
    return /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: 22, gridColumn: "1 / -1", minWidth: 0 } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 15, display: "flex", alignItems: "center", gap: 7, marginRight: "auto" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.barChart, size: 16, color: cyan }), " Brick transition times"), types.length > 0 && /* @__PURE__ */ React.createElement("div", { role: "group", "aria-label": "Brick type", style: { display: "flex", gap: 4, flexWrap: "wrap" } }, types.map((t) => /* @__PURE__ */ React.createElement(
      "button",
      {
        key: t.id,
        "aria-pressed": t === type,
        className: `subtab ${t === type ? "active" : ""}`,
        onClick: () => setPicked(t.id),
        title: t.slow ? `${t.slow} more than 25% over the mean` : void 0,
        style: { padding: "6px 11px", fontSize: 12 }
      },
      t.label,
      " (",
      t.n,
      ")"
    )))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, lineHeight: 1.5 } }, "From the end of one sport to the start of the next, in logged workouts matched to a planned brick. Back-to-back workouts of the same sport count as one leg. Last ", ACTIVITY_LIBRARY_DAYS, " days, races not included."), !type && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginTop: 14 } }, "Transition times will show here once brick workouts are scheduled and completed. To schedule one, set a session to start \u201CRight after another session (brick)\u201D."), type && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 18, flexWrap: "wrap", fontFamily: mono, fontSize: 12, color: dim, margin: "14px 0 2px" } }, /* @__PURE__ */ React.createElement("span", null, "mean ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, fmtTransition(list[0].mean))), /* @__PURE__ */ React.createElement("span", null, "median ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, fmtTransition(median))), /* @__PURE__ */ React.createElement("span", null, "fastest ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, fmtTransition(sorted[0]))), /* @__PURE__ */ React.createElement("span", null, "slowest ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, fmtTransition(sorted[sorted.length - 1])))), /* @__PURE__ */ React.createElement(ResponsiveContainer, { width: "100%", height: 230 }, /* @__PURE__ */ React.createElement(TransitionHistogram, { list })), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 14, flexWrap: "wrap", fontSize: 11, color: dim, marginTop: 6 } }, key(cyan, "bricks per time range"), slow.length > 0 && key(amber, "more than 25% over the mean")), slow.length > 0 && /* @__PURE__ */ React.createElement(Banner, { kind: "warning" }, /* @__PURE__ */ React.createElement("b", null, slow.length, " slow ", type.label, " transition", slow.length === 1 ? "" : "s"), ", more than 25% over the ", fmtTransition(list[0].mean), " mean:", /* @__PURE__ */ React.createElement("div", { style: { maxHeight: 170, overflowY: "auto", marginTop: 4 } }, slow.map((t) => /* @__PURE__ */ React.createElement("div", { key: t.id, style: { lineHeight: 1.7 } }, fmtCalDate(t.date), ": ", /* @__PURE__ */ React.createElement("b", null, t.approx ? "~" : "", fmtTransition(t.sec)), " (+", transitionOverPct(t), "%) ", /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, "\xB7 ", transitionLegsText(t))))))), (list.length > 0 || skipped.length > 0) && /* @__PURE__ */ React.createElement("details", { style: { marginTop: 14, fontSize: 12.5 } }, /* @__PURE__ */ React.createElement("summary", { style: { cursor: "pointer", color: dim } }, list.length > 0 ? `All ${type.label} transitions (${list.length})` : "", list.length > 0 && skipped.length > 0 ? " \xB7 " : "", skipped.length > 0 ? `not counted, all types (${skipped.length})` : ""), list.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { maxHeight: 280, overflow: "auto", marginTop: 8 } }, /* @__PURE__ */ React.createElement("table", { style: { borderCollapse: "collapse", width: "100%", fontSize: 12, fontVariantNumeric: "tabular-nums" } }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", { style: { color: dim } }, ["Date", "Transition", "vs mean", "Workouts"].map((c) => /* @__PURE__ */ React.createElement("th", { key: c, style: { ...cell, fontWeight: 500 } }, c)))), /* @__PURE__ */ React.createElement("tbody", null, list.map((t) => /* @__PURE__ */ React.createElement("tr", { key: t.id }, /* @__PURE__ */ React.createElement("td", { style: { ...cell, whiteSpace: "nowrap" } }, fmtCalDate(t.date)), /* @__PURE__ */ React.createElement("td", { style: cell }, t.approx ? "~" : "", fmtTransition(t.sec)), /* @__PURE__ */ React.createElement("td", { style: { ...cell, whiteSpace: "nowrap" } }, t.mean > 0 ? `${transitionOverPct(t) > 0 ? "+" : ""}${transitionOverPct(t)}%` : "\u2014", " ", t.slow && /* @__PURE__ */ React.createElement(Icon, { path: ICONS.warn, size: 11, color: amber })), /* @__PURE__ */ React.createElement("td", { style: { ...cell, color: dim } }, transitionLegsText(t))))))), list.some((t) => t.approx) && /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginTop: 8 } }, "~ The synced workout has no total elapsed time, so any pauses in it count as transition."), skipped.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 10, color: dim, lineHeight: 1.7 } }, "Not counted (if a match is wrong, correct it with the pencil on that day):", skipped.map((x) => /* @__PURE__ */ React.createElement("div", { key: x.id }, fmtCalDate(x.date), " \xB7 ", x.label, ": ", x.reason)))));
  }
  function ScheduleEntryEditor({
    initialForm,
    isEdit,
    activityLibrary,
    onSave,
    onCancel,
    onDelete,
    allowedKinds = ["single", "race"],
    requireEndDate = false,
    saveLabel = null,
    weekStart = 0,
    schedule = [],
    editingId = null,
    rt = null,
    weightKg = null,
    matchedRates = null
  }) {
    var _a;
    const [form, setForm] = useState(initialForm);
    const zoneRates = rt ? zoneBurnRates(normalizeActivityType(form.activityType), weightKg, matchedRates, rt) : null;
    const [error, setError] = useState(null);
    function applySourceActivity(key) {
      const src = activityLibrary.find((a) => a.key === key);
      if (!src) {
        setForm((f) => ({ ...f, sourceActivity: null }));
        return;
      }
      setForm((f) => ({
        ...f,
        activityType: src.activityType,
        zone: src.zone,
        durationMin: String(src.durationMin),
        sourceActivity: { key: src.key, date: src.date, name: src.name, durationMin: src.durationMin, kcal: src.kcal, intensityFactor: src.intensityFactor }
      }));
    }
    function toggleDay(n) {
      setForm((f) => ({
        ...f,
        daysOfWeek: f.daysOfWeek.includes(n) ? f.daysOfWeek.filter((d) => d !== n) : [...f.daysOfWeek, n].sort()
      }));
    }
    function handleSubmit() {
      if (form.kind === "recurring" && form.daysOfWeek.length === 0) {
        setError("Pick at least one day of the week.");
        return;
      }
      if (form.kind === "recurring" && requireEndDate) {
        if (!form.endDate) {
          setError("Pick an end date.");
          return;
        }
        if (form.endDate < form.startDate) {
          setError("The end date is before the start date.");
          return;
        }
        onSave(scheduleEntryFromForm({ ...form, ongoing: false }));
        return;
      }
      onSave(scheduleEntryFromForm(form));
    }
    return /* @__PURE__ */ React.createElement("div", { onKeyDown: (e) => {
      if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "checkbox") handleSubmit();
    } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16, lineHeight: 1.5 } }, form.kind === "race" ? "A one-off event on a specific date. Carbs load up in the final days before it; plan the taper itself as shorter sessions (the Designer's periodized template builds one)." : form.kind === "single" ? "A single session on one specific date \u2014 doesn't repeat, and won't affect any other day." : requireEndDate ? "Adds one single session on each picked weekday between the start and end dates. Each one can then be edited, scaled or removed on its own." : /* @__PURE__ */ React.createElement(React.Fragment, null, "Repeats on the days you pick, within the date range. Projects up to ", FORWARD_DAYS, " days ahead on the dashboard as an estimate \u2014 once a real activity syncs in for that day, it takes over automatically.")), !isEdit && allowedKinds.length > 1 && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 4, marginBottom: 16 } }, allowedKinds.includes("recurring") && /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        onClick: () => setForm((f) => ({ ...f, kind: "recurring" })),
        style: form.kind === "recurring" ? { flex: 1, padding: "9px 6px", borderRadius: 4, fontWeight: 700, fontSize: 12.5, cursor: "pointer", border: "none", background: cyan, color: ink, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 } : { flex: 1, padding: "9px 6px", borderRadius: 4, fontWeight: 600, fontSize: 12.5, cursor: "pointer", border: `1px solid ${line}`, background: "transparent", color: dim, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.calendar, size: 13, color: form.kind === "recurring" ? ink : dim }),
      " Recurring session"
    ), allowedKinds.includes("single") && /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        onClick: () => setForm((f) => ({ ...f, kind: "single" })),
        style: form.kind === "single" ? { flex: 1, padding: "9px 6px", borderRadius: 4, fontWeight: 700, fontSize: 12.5, cursor: "pointer", border: "none", background: cyan, color: ink, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 } : { flex: 1, padding: "9px 6px", borderRadius: 4, fontWeight: 600, fontSize: 12.5, cursor: "pointer", border: `1px solid ${line}`, background: "transparent", color: dim, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.calendar, size: 13, color: form.kind === "single" ? ink : dim }),
      " Single session"
    ), allowedKinds.includes("race") && /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        onClick: () => setForm((f) => ({ ...f, kind: "race" })),
        style: form.kind === "race" ? { flex: 1, padding: "9px 6px", borderRadius: 4, fontWeight: 700, fontSize: 12.5, cursor: "pointer", border: "none", background: cyan, color: ink, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 } : { flex: 1, padding: "9px 6px", borderRadius: 4, fontWeight: 600, fontSize: 12.5, cursor: "pointer", border: `1px solid ${line}`, background: "transparent", color: dim, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trophy, size: 13, color: form.kind === "race" ? ink : dim }),
      " Race"
    )), /* @__PURE__ */ React.createElement("div", { style: { marginBottom: 14 } }, /* @__PURE__ */ React.createElement(Field, { label: "Model demand on" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: ((_a = form.sourceActivity) == null ? void 0 : _a.key) || "", onChange: (e) => applySourceActivity(e.target.value) }, /* @__PURE__ */ React.createElement("option", { value: "" }, "Manual (MET estimate from activity type / zone / duration below)"), activityLibrary.map((a) => /* @__PURE__ */ React.createElement("option", { key: a.key, value: a.key }, sourceActivityLabel(a)))), form.sourceActivity ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Demand estimate will scale from this session's actual ", fmt(form.sourceActivity.kcal / form.sourceActivity.durationMin, 1), " kcal/min \u2014 activity type/zone below were pre-filled from it, and duration can still be adjusted.") : activityLibrary.length === 0 ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "No synced Strava/intervals.icu activities in the last ", ACTIVITY_LIBRARY_DAYS, " days yet.") : null)), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14, marginBottom: 14 } }, /* @__PURE__ */ React.createElement(Field, { label: "Activity type" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: form.activityType, onChange: (e) => setForm((f) => ({ ...f, activityType: e.target.value })) }, ACTIVITY_TYPES.map((t) => /* @__PURE__ */ React.createElement("option", { key: t, value: t }, t)))), /* @__PURE__ */ React.createElement(Field, { label: form.kind === "race" ? "Expected finish time (min)" : "Duration (min)" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "1", value: form.durationMin, onChange: (e) => setForm((f) => ({ ...f, durationMin: e.target.value })) }))), /* @__PURE__ */ React.createElement(Field, { label: "Intensity zone" }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 4 } }, ZONES.map((z) => /* @__PURE__ */ React.createElement(
      "button",
      {
        key: z.n,
        type: "button",
        onClick: () => setForm((f) => ({ ...f, zone: z.n })),
        title: z.hrPct,
        style: form.zone === z.n ? { flex: 1, padding: "9px 6px", borderRadius: 4, fontWeight: 700, fontSize: 12, cursor: "pointer", border: "none", background: cyan, color: ink } : { flex: 1, padding: "9px 6px", borderRadius: 4, fontWeight: 600, fontSize: 12, cursor: "pointer", border: `1px solid ${line}`, background: "transparent", color: dim }
      },
      "Z",
      z.n,
      zoneRates && zoneRates[z.n - 1].rate > 0 && /* @__PURE__ */ React.createElement("span", { style: { display: "block", fontFamily: mono, fontSize: 10, fontWeight: zoneRates[z.n - 1].personalized ? 700 : 400, opacity: zoneRates[z.n - 1].personalized ? 1 : 0.7 } }, fmt(zoneRates[z.n - 1].rate), zoneRates[z.n - 1].personalized ? "" : "*")
    ))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, ZONES[form.zone - 1].label, " \xB7 ", ZONES[form.zone - 1].hrPct), zoneRates && (() => {
      const zr = zoneRates[(parseInt(form.zone, 10) || 2) - 1];
      const mins = parseFloat(form.durationMin);
      const src = form.sourceActivity;
      return /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 2 } }, src ? /* @__PURE__ */ React.createElement(React.Fragment, null, "Costed from the picked activity (", fmt(src.kcal / src.durationMin * 60), " kcal/h).") : /* @__PURE__ */ React.createElement(React.Fragment, null, "kcal/h per zone for ", normalizeActivityType(form.activityType), " as planned sessions are costed (bold = your personal rate, * = standard estimate", zr.cell && !zr.personalized ? `; your Z${zr.zone} rate is still learning: ${zr.cell.reason}` : "", ").", mins > 0 && zr.rate > 0 && /* @__PURE__ */ React.createElement(React.Fragment, null, " This session: ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, "~", fmt(zr.rate * mins / 60), " kcal"), ".")));
    })()), form.kind === "race" ? /* @__PURE__ */ React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 14, marginTop: 14, alignItems: "end" } }, /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 150px" } }, /* @__PURE__ */ React.createElement(Field, { label: "Race date" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "date", value: form.raceDate, onChange: (e) => setForm((f) => ({ ...f, raceDate: e.target.value })) }))), /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 150px" } }, /* @__PURE__ */ React.createElement(Field, { label: "Carb-load starts (days before race)" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "number",
        min: "1",
        value: form.carbLoadDays,
        disabled: !form.carbLoadEnabled,
        onChange: (e) => setForm((f) => ({ ...f, carbLoadDays: e.target.value })),
        style: { opacity: form.carbLoadEnabled ? 1 : 0.5 }
      }
    ))), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, marginBottom: 10, cursor: "pointer", whiteSpace: "nowrap" } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: form.carbLoadEnabled, onChange: (e) => setForm((f) => ({ ...f, carbLoadEnabled: e.target.checked })) }), "Enable carb-loading"), form.carbLoadEnabled && (parseInt(form.durationMin) || 0) < CARB_LOAD_MIN_DURATION && /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 100%", fontSize: 11, color: dim } }, "Carb-loading only kicks in for races of ", CARB_LOAD_MIN_DURATION, "+ min \u2014 shorter efforts don't deplete enough glycogen to benefit."), /* @__PURE__ */ React.createElement(RaceGoalFields, { form, setForm })) : form.kind === "single" ? /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14 } }, /* @__PURE__ */ React.createElement(Field, { label: "Date" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "date", value: form.date, onChange: (e) => setForm((f) => ({ ...f, date: e.target.value })) }))) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14 } }, /* @__PURE__ */ React.createElement("span", { className: "fieldlabel" }, "Days of week"), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 4 } }, weekdayOrder(weekStart).map((n) => [WEEKDAY_LABELS[n], n]).map(([label, n]) => /* @__PURE__ */ React.createElement(
      "button",
      {
        key: n,
        type: "button",
        onClick: () => toggleDay(n),
        style: form.daysOfWeek.includes(n) ? { flex: 1, padding: "8px 4px", borderRadius: 4, fontWeight: 700, fontSize: 11.5, cursor: "pointer", border: "none", background: amber, color: ink } : { flex: 1, padding: "8px 4px", borderRadius: 4, fontWeight: 600, fontSize: 11.5, cursor: "pointer", border: `1px solid ${line}`, background: "transparent", color: dim }
      },
      label
    )))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 14, marginTop: 14, alignItems: "end" } }, /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 140px" } }, /* @__PURE__ */ React.createElement(Field, { label: "Start date" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "date", value: form.startDate, onChange: (e) => setForm((f) => ({ ...f, startDate: e.target.value })) }))), /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 140px" } }, /* @__PURE__ */ React.createElement(Field, { label: "End date" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "date",
        value: form.endDate,
        disabled: form.ongoing && !requireEndDate,
        onChange: (e) => setForm((f) => ({ ...f, endDate: e.target.value })),
        style: { opacity: form.ongoing && !requireEndDate ? 0.5 : 1 }
      }
    ))), !requireEndDate && /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, marginBottom: 10, cursor: "pointer", whiteSpace: "nowrap" } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: form.ongoing, onChange: (e) => setForm((f) => ({ ...f, ongoing: e.target.checked })) }), "Ongoing"))), /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14 } }, /* @__PURE__ */ React.createElement(Field, { label: "Start time" }, form.kind !== "race" && (() => {
      const cands = brickCandidates(schedule, form, editingId);
      const current = form.followsId ? schedule.find((x) => sessionLinkId(x) === form.followsId) : null;
      const list = current && !cands.includes(current) ? [current, ...cands] : cands;
      if (!list.length && !form.followsId) return null;
      return /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 4, marginBottom: 8, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement(
        "button",
        {
          type: "button",
          onClick: () => setForm((f) => ({ ...f, followsId: "" })),
          className: `subtab ${!form.followsId ? "active" : ""}`,
          style: { padding: "6px 11px", fontSize: 12 }
        },
        "At a set time"
      ), /* @__PURE__ */ React.createElement(
        "button",
        {
          type: "button",
          onClick: () => setForm((f) => ({ ...f, followsId: f.followsId || sessionLinkId(list[0]) || "" })),
          disabled: !list.length,
          className: `subtab ${form.followsId ? "active" : ""}`,
          style: { padding: "6px 11px", fontSize: 12 }
        },
        "Right after another session (brick)"
      ), form.followsId && /* @__PURE__ */ React.createElement(
        "select",
        {
          className: "inp",
          value: form.followsId,
          "aria-label": "Starts right after",
          onChange: (e) => setForm((f) => ({ ...f, followsId: e.target.value })),
          style: { marginTop: 6 }
        },
        !current && /* @__PURE__ */ React.createElement("option", { value: form.followsId }, "(that session is no longer on the schedule)"),
        list.map((x) => /* @__PURE__ */ React.createElement("option", { key: x.id, value: sessionLinkId(x) }, x.startTime ? `${fmtStartTime(x.startTime)} \xB7 ` : "", shortSessionLabel(x), x.kind === "single" ? "" : ` \xB7 ${(x.daysOfWeek || []).map((n) => WEEKDAY_LABELS[n]).join("/")}`))
      ));
    })(), form.kind !== "race" && form.followsId ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, lineHeight: 1.5 } }, "Starts as soon as that session ends, on ", form.kind === "single" ? "this date" : "each day both happen", ". Its time follows along if that session moves or changes length; if it's untimed, this one is too.") : /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "time",
        value: form.startTime || "",
        "aria-label": "Start time",
        onChange: (e) => setForm((f) => ({ ...f, startTime: e.target.value })),
        style: { width: 150 }
      }
    ), form.startTime ? /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: "btn-ghost",
        onClick: () => setForm((f) => ({ ...f, startTime: "" })),
        style: { padding: "6px 10px", fontSize: 12 }
      },
      "Clear (not specified)"
    ) : /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11.5, color: dim } }, "Not specified \u2014 exported to calendars as an all-day event")))), /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14 } }, /* @__PURE__ */ React.createElement(Field, { label: "Notes (optional)" }, /* @__PURE__ */ React.createElement("input", { className: "inp", value: form.notes, onChange: (e) => setForm((f) => ({ ...f, notes: e.target.value })), placeholder: form.kind === "race" ? "e.g. Boston Marathon" : "e.g. track intervals" }))), form.kind !== "race" && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14 } }, /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, cursor: "pointer" } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: !!form.stackOnActuals, onChange: (e) => setForm((f) => ({ ...f, stackOnActuals: e.target.checked })) }), "Count it before it's synced, on top of the day's other workouts"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4, marginLeft: 24, lineHeight: 1.5 } }, "Once any workout has synced for a day, the dashboard normally counts only what's synced, so a later session that day isn't in the day's burn or targets until it's uploaded. With this on, until an activity is matched to this session its estimate is added on top. Applies to today and later only: on a past day a session that was never matched just didn't happen.")), form.kind === "recurring" && form.skipDates && form.skipDates.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14, fontSize: 11.5, color: dim, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 } }, "Skipped days:", form.skipDates.slice().sort().map((d) => /* @__PURE__ */ React.createElement("span", { key: d, style: { display: "inline-flex", alignItems: "center", gap: 4, border: `1px solid ${line}`, borderRadius: 3, padding: "1px 6px", fontFamily: mono } }, d, /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        title: "Restore this day",
        onClick: () => setForm((f) => ({ ...f, skipDates: f.skipDates.filter((x) => x !== d) })),
        style: { background: "none", border: "none", color: dim, cursor: "pointer", padding: 0, fontSize: 13, lineHeight: 1 }
      },
      "\xD7"
    )))), error && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, error), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, marginTop: 18 } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: handleSubmit }, saveLabel || (isEdit ? "Save changes" : form.kind === "race" ? "Add race" : "Add to schedule")), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: onCancel }, "Cancel"), onDelete && /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: onDelete, style: { marginLeft: "auto", color: coral, borderColor: coral, display: "flex", alignItems: "center", gap: 6 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trash, size: 13, color: coral }), " Delete")));
  }
  const COMPLETION_TYPE_ORDER = ["Run", "Ride", "Strength", "Swim", "Other"];
  function weekCompletion(days, todayKey) {
    const planned = {}, done = {};
    for (const day of days) {
      const raceKeys = /* @__PURE__ */ new Set();
      for (const { planned: p, actual } of day.pairs) {
        if (p.isRace) {
          for (const a of actual ? Array.isArray(actual) ? actual : [actual] : []) raceKeys.add(a.key);
          continue;
        }
        const t = normalizeActivityType(p.activityType);
        planned[t] = (planned[t] || 0) + (p.durationMin || 0);
      }
      for (const a of day.dayActuals) {
        if (raceKeys.has(a.key)) continue;
        const t = normalizeActivityType(a.activityType);
        done[t] = (done[t] || 0) + (a.durationMin || 0);
      }
    }
    const types = COMPLETION_TYPE_ORDER.filter((t) => planned[t] > 0).map((t) => ({
      type: t,
      plannedMin: planned[t],
      doneMin: done[t] || 0,
      pct: (done[t] || 0) / planned[t]
    }));
    const plannedMin = types.reduce((sum, t) => sum + t.plannedMin, 0);
    const doneCappedMin = types.reduce((sum, t) => sum + Math.min(t.doneMin, t.plannedMin), 0);
    return {
      types,
      plannedMin,
      doneCappedMin,
      pct: plannedMin ? doneCappedMin / plannedMin : null,
      unplanned: COMPLETION_TYPE_ORDER.filter((t) => !planned[t] && done[t] > 0).map((t) => ({ type: t, min: done[t] })),
      upcoming: days[0].key > todayKey
    };
  }
  function fmtHoursShort(min) {
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h ? `${h}h${m ? String(m).padStart(2, "0") : ""}` : `${m}m`;
  }
  function completionTitle(t) {
    return `${t.type} \xB7 ${fmtHours(t.doneMin)} of ${fmtHours(t.plannedMin)} planned \xB7 ${Math.round(t.pct * 100)}%`;
  }
  function WeekCompletionDonut({ stats, size = 104, compact = false }) {
    const thick = size * (compact ? 0.17 : 0.14);
    const r = size / 2 - thick / 2 - 1;
    const c = size / 2;
    const gapDeg = stats.types.length > 1 ? 2 / (2 * Math.PI * r) * 360 : 0;
    const pt = (deg) => {
      const a = (deg - 90) * Math.PI / 180;
      return `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`;
    };
    const arc = (from, to, color, opacity) => to - from >= 359.99 ? /* @__PURE__ */ React.createElement("circle", { cx: c, cy: c, r, fill: "none", stroke: color, strokeOpacity: opacity, strokeWidth: thick }) : to - from > 0.05 ? /* @__PURE__ */ React.createElement(
      "path",
      {
        d: `M ${pt(from)} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${pt(to)}`,
        fill: "none",
        stroke: color,
        strokeOpacity: opacity,
        strokeWidth: thick
      }
    ) : null;
    let start = 0;
    const segs = stats.types.map((t) => {
      const sweep = t.plannedMin / stats.plannedMin * 360;
      const from = start + gapDeg / 2, to = start + sweep - gapDeg / 2;
      start += sweep;
      const color = ACTIVITY_COLORS[t.type] || dim;
      return /* @__PURE__ */ React.createElement("g", { key: t.type }, /* @__PURE__ */ React.createElement("title", null, completionTitle(t)), arc(from, to, color, 0.22), arc(from, from + (to - from) * Math.min(1, t.pct), color, 1));
    });
    const center = !stats.plannedMin ? "\u2014" : stats.upcoming ? (compact ? fmtHoursShort : fmtHours)(stats.plannedMin) : `${Math.round(stats.pct * 100)}%`;
    const sub = !stats.plannedMin ? "no plan" : stats.upcoming ? "planned" : "done";
    return /* @__PURE__ */ React.createElement(
      "svg",
      {
        viewBox: `0 0 ${size} ${size}`,
        width: size,
        height: size,
        role: "img",
        style: { display: "block", flexShrink: 0 },
        "aria-label": stats.plannedMin ? `${stats.upcoming ? `${fmtHours(stats.plannedMin)} planned` : `${Math.round(stats.pct * 100)}% of planned time done`}: ${stats.types.map(completionTitle).join("; ")}` : "Nothing planned"
      },
      !stats.plannedMin && /* @__PURE__ */ React.createElement("circle", { cx: c, cy: c, r, fill: "none", stroke: line, strokeWidth: thick }),
      segs,
      /* @__PURE__ */ React.createElement(
        "text",
        {
          x: c,
          y: c + (compact ? 1 : 2),
          textAnchor: "middle",
          fill: paper,
          style: { fontFamily: grotesk, fontWeight: 700, fontSize: size * (stats.upcoming ? 0.17 : 0.21) }
        },
        center
      ),
      /* @__PURE__ */ React.createElement(
        "text",
        {
          x: c,
          y: c + size * (compact ? 0.17 : 0.16),
          textAnchor: "middle",
          fill: dim,
          style: { fontFamily: body, fontSize: size * (compact ? 0.12 : 0.1) }
        },
        sub
      )
    );
  }
  function WeekCompletionLegend({ stats, compact = false }) {
    if (!stats.plannedMin) {
      return /* @__PURE__ */ React.createElement("div", { style: { fontSize: compact ? 10 : 12, color: dim } }, "Nothing planned", compact ? "" : " this week", ".");
    }
    const swatch = (type) => /* @__PURE__ */ React.createElement("span", { style: { width: 8, height: 8, borderRadius: 2, background: ACTIVITY_COLORS[type] || dim, display: "inline-block", flexShrink: 0 } });
    if (compact) {
      return /* @__PURE__ */ React.createElement("div", { className: "cal-wk-legend", style: { display: "flex", flexDirection: "column", gap: 1, fontSize: 10, lineHeight: 1.35 } }, stats.types.map((t) => /* @__PURE__ */ React.createElement("div", { key: t.type, title: completionTitle(t), style: { display: "flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" } }, swatch(t.type), /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, t.type), /* @__PURE__ */ React.createElement("span", { style: { marginLeft: "auto", paddingLeft: 4, fontFamily: mono, color: paper } }, stats.upcoming ? fmtHoursShort(t.plannedMin) : `${Math.round(t.pct * 100)}%`))));
    }
    return /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "auto auto auto", justifyContent: "start", columnGap: 14, rowGap: 3, alignItems: "center", fontSize: 12.5 } }, stats.types.map((t) => /* @__PURE__ */ React.createElement(React.Fragment, { key: t.type }, /* @__PURE__ */ React.createElement("span", { title: completionTitle(t), style: { display: "flex", alignItems: "center", gap: 6 } }, swatch(t.type), t.type), /* @__PURE__ */ React.createElement("span", { style: { fontFamily: mono, fontSize: 11.5, color: dim } }, fmtHours(t.doneMin), " / ", fmtHours(t.plannedMin)), /* @__PURE__ */ React.createElement("span", { style: { fontFamily: mono, fontWeight: 600, textAlign: "right" } }, Math.round(t.pct * 100), "%"))), stats.unplanned.length > 0 && /* @__PURE__ */ React.createElement("span", { style: { gridColumn: "1 / -1", fontSize: 11, color: dim, marginTop: 2 } }, "Also logged, not planned: ", stats.unplanned.map((u) => `${u.type} ${fmtHours(u.min)}`).join(", ")));
  }
  function ActivityKcalOverrideEditor({ activities, onSave, onClose, profile = {}, weightLog = {}, rt = null }) {
    const [inputs, setInputs] = useState(() => Object.fromEntries(activities.map((a) => [a.key, String(a.kcal)])));
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(null);
    const parsed = activities.map((a) => {
      const raw = (inputs[a.key] || "").trim();
      const n = raw === "" ? null : Number(raw);
      return { a, raw, n, valid: raw === "" || Number.isFinite(n) && n >= 0 && n <= 2e4 };
    });
    const allValid = parsed.every((p) => p.valid);
    const target = (p) => p.n === null || Math.round(p.n) === p.a.deviceKcal ? null : Math.round(p.n);
    const changes = parsed.filter((p) => p.valid && target(p) !== (p.a.kcalOverridden ? p.a.kcal : null));
    async function save() {
      if (!allValid || saving) return;
      setSaving(true);
      setError(null);
      try {
        for (const p of changes) await onSave(p.a.key, target(p));
        onClose();
      } catch (e) {
        setError(e.message || "Couldn't save.");
        setSaving(false);
      }
    }
    const age = parseFloat(profile.age);
    const hrEstimate = (a) => {
      const kg = parseFloat(weightLog[a.date]) || parseFloat(profile.weightKg);
      return a.avgHr ? hrKcalEstimate(a.avgHr, a.durationMin, profile.sex, kg, age) : null;
    };
    const missingProfile = !(parseFloat(profile.weightKg) > 0) || !(age > 0);
    const total = parsed.reduce((sum, p) => sum + (p.valid && p.n !== null ? Math.round(p.n) : p.a.deviceKcal), 0);
    return /* @__PURE__ */ React.createElement(Modal, { title: "Calories burned", onClose, icon: ICONS.flame, iconColor: amber, maxWidth: 420 }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: dim, marginBottom: 14, lineHeight: 1.5 } }, "Use your own figure when the device's estimate is off, or the estimate from the workout's heart rate. It replaces the device's number everywhere the app counts this workout. Leave a field blank to go back to the device's number."), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", flexDirection: "column", gap: 14 } }, parsed.map((p, i) => /* @__PURE__ */ React.createElement("div", { key: p.a.key }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, fontWeight: 600, marginBottom: 2, display: "flex", alignItems: "center", gap: 6 } }, /* @__PURE__ */ React.createElement("span", { style: { width: 8, height: 8, borderRadius: 2, background: ACTIVITY_COLORS[p.a.activityType] || dim, display: "inline-block", flexShrink: 0 } }), p.a.name, /* @__PURE__ */ React.createElement(ProviderBadge, { provider: p.a.provider })), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginBottom: 6 } }, p.a.date, p.a.startTime ? ` \xB7 ${fmtStartTime(p.a.startTime)}` : "", " \xB7 ", p.a.activityType, " \xB7 ", p.a.durationMin, "m", " ", "\xB7 device: ", p.a.deviceKcal, " kcal"), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8 } }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "number",
        min: "0",
        step: "1",
        inputMode: "numeric",
        autoFocus: i === 0,
        "aria-label": `Calories burned, ${p.a.name}`,
        value: inputs[p.a.key],
        placeholder: String(p.a.deviceKcal),
        onChange: (e) => setInputs((prev) => ({ ...prev, [p.a.key]: e.target.value })),
        onKeyDown: (e) => {
          if (e.key === "Enter") save();
        },
        style: { width: 120, borderColor: p.valid ? void 0 : coral }
      }
    ), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12, color: dim } }, "kcal"), p.raw !== "" && p.raw !== String(p.a.deviceKcal) && /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: "btn-ghost",
        style: { padding: "5px 9px", fontSize: 11.5, marginLeft: "auto" },
        onClick: () => setInputs((prev) => ({ ...prev, [p.a.key]: String(p.a.deviceKcal) }))
      },
      "Use device's"
    )), (() => {
      const useBtn = (value) => p.raw !== String(value) && /* @__PURE__ */ React.createElement(
        "button",
        {
          type: "button",
          className: "btn-ghost",
          style: { padding: "4px 8px", fontSize: 11.5, flexShrink: 0 },
          onClick: () => setInputs((prev) => ({ ...prev, [p.a.key]: String(value) }))
        },
        "Use this"
      );
      const line2 = (key, label, title, value, note) => /* @__PURE__ */ React.createElement("div", { key, style: { display: "flex", alignItems: "center", gap: 8, marginTop: 6, fontSize: 11.5, color: dim } }, /* @__PURE__ */ React.createElement("span", { title }, label, ": ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, "~", fmt(value), " kcal"), note), useBtn(value));
      const lines = [];
      const mine = rtActivityKcalEstimate(rt, p.a.activityType, p.a.avgHr, p.a.durationMin);
      if (mine) {
        const hrText = mine.hrPct ? `${Math.round(p.a.avgHr)} bpm = ${mine.hrPct}% of max ${Math.round(mine.maxHrBpm)}` : null;
        lines.push(line2(
          "rt",
          `From ${mine.source}${hrText ? ` (${hrText})` : ""}`,
          "Race Training Mode's fit of your own workouts' calories against heart rate, at this workout's average heart rate and moving time. \xB1 is how sure the fit is of your typical cost at this heart rate, not this one workout.",
          mine.kcal,
          /* @__PURE__ */ React.createElement(React.Fragment, null, mine.se !== null && /* @__PURE__ */ React.createElement("span", null, " \xB1 ", fmt(mine.se)), !mine.accurate && /* @__PURE__ */ React.createElement("span", { style: { color: amber } }, " \xB7 still learning", mine.relSe !== null ? ` (\xB1${Math.round(mine.relSe * 100)}%)` : ""))
        ));
      }
      const est = hrEstimate(p.a);
      if (est !== null) {
        lines.push(line2(
          "keytel",
          `${mine ? "Generic formula" : "From heart rate"} (avg ${Math.round(p.a.avgHr)} bpm)`,
          "Keytel et al. (2005) heart-rate equation: average HR, moving time, and your sex, age and weight that day",
          est,
          null
        ));
      }
      if (lines.length) return /* @__PURE__ */ React.createElement(React.Fragment, null, lines);
      return /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 6 } }, !p.a.avgHr ? "No heart-rate data synced for this workout." : missingProfile ? "Add your weight and age in Setup \u2192 Athlete profile to estimate from heart rate." : "Heart-rate data looks off, so no estimate from it.");
    })(), !p.valid && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: coral, marginTop: 4 } }, "Enter a number from 0 to 20,000.")))), parsed.length > 1 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: dim, marginTop: 12 } }, "Total: ", /* @__PURE__ */ React.createElement("b", { style: { color: amber } }, fmt(total), " kcal")), error && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: coral, marginTop: 12 } }, error), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, marginTop: 18, justifyContent: "flex-end" } }, /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn-ghost", onClick: onClose }, "Cancel"), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn-primary", onClick: save, disabled: !allValid || saving }, saving ? "Saving\u2026" : "Save")));
  }
  function ScheduleTab({
    schedule,
    onAdd,
    onUpdate,
    onDelete,
    stravaData,
    intervalsData,
    matchOverrides,
    onSetMatchOverride,
    kcalOverrides = {},
    onSetKcalOverride = null,
    profile,
    setProfile,
    weightLog,
    matchedKcalRates,
    rtCal = null,
    // Training designer embedding: show just this one week (the first day of a week, per profile.weekStart) in
    // Week view, without the view switcher / week navigation / list button,
    // and outline the occurrences whose `${id}@${date}` is in highlightKeys.
    embedWeekStart = null,
    highlightKeys = null,
    onScheduleRestored = null
  }) {
    var _a;
    const [editor, setEditor] = useState(null);
    const dateLimitOverrides = profile && profile.designerDateLimits || {};
    const hasDateOverrides = Object.keys(dateLimitOverrides).length > 0;
    const [confirmDelete, setConfirmDelete] = useState(null);
    const [listView, setListView] = useState(null);
    const [showCalendarExport, setShowCalendarExport] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [editingMatchDay, setEditingMatchDay] = useState(null);
    const [editingKcalKeys, setEditingKcalKeys] = useState(null);
    const [calView, setCalViewState] = useState(() => {
      try {
        return localStorage.getItem("schedule-view") === "week" ? "week" : "month";
      } catch {
        return "month";
      }
    });
    const setCalView = (v) => {
      setCalViewState(v);
      try {
        localStorage.setItem("schedule-view", v);
      } catch {
      }
    };
    const [weekOffset, setWeekOffset] = useState(0);
    const [monthOffset, setMonthOffset] = useState(0);
    const weekListRef = useRef(null);
    const [scrollTodayTick, setScrollTodayTick] = useState(0);
    const showActual = profile.scheduleShowActual !== false;
    const showCalories = profile.scheduleShowCalories !== false;
    const rt = rtModel(profile, rtCal);
    const activityLibrary = useMemo(
      () => getActivityLibrary(stravaData, intervalsData, kcalOverrides),
      [stravaData, intervalsData, kcalOverrides]
    );
    const actualsByDate = useMemo(() => {
      const map = {};
      for (const a of activityLibrary) (map[a.date] || (map[a.date] = [])).push(a);
      return map;
    }, [activityLibrary]);
    const brickData = useMemo(
      () => buildBrickTransitions(schedule, activityLibrary, matchOverrides),
      [schedule, activityLibrary, matchOverrides]
    );
    const slowTransitionsByDate = useMemo(() => {
      const map = {};
      for (const t of brickData.transitions) if (t.slow) (map[t.date] || (map[t.date] = [])).push(t);
      return map;
    }, [brickData]);
    const recurring = schedule.filter((s) => s.kind !== "race" && s.kind !== "single");
    const singles = schedule.filter((s) => s.kind === "single").slice().sort((a, b) => a.date < b.date ? -1 : 1);
    const races = getRaces(schedule).slice().sort((a, b) => a.raceDate < b.raceDate ? -1 : 1);
    function openAdd(dateKey) {
      const key = dateKey || toLocalISODate(/* @__PURE__ */ new Date());
      const weekday = (/* @__PURE__ */ new Date(key + "T00:00:00")).getDay();
      setEditor({ id: null, form: { ...emptyScheduleForm(), kind: "single", date: key, raceDate: key, startDate: key, daysOfWeek: [weekday] } });
    }
    function openEdit(id, dateKey = null) {
      const entry = schedule.find((s) => s.id === id);
      if (entry) setEditor({ id, dateKey, form: scheduleFormFromEntry(entry) });
    }
    function saveEditor(entry) {
      if (editor.id) {
        const old = schedule.find((s) => s.id === editor.id);
        onUpdate(editor.id, old && old.block && entry.kind === "single" ? { ...entry, block: old.block } : entry);
      } else onAdd(entry);
      setEditor(null);
    }
    function skipOccurrence(entry, dateKey) {
      const { id, ...rest } = entry;
      onUpdate(id, { ...rest, skipDates: Array.from(/* @__PURE__ */ new Set([...entry.skipDates || [], dateKey])).sort() });
    }
    const embedded = !!embedWeekStart;
    const ws = getWeekStart(profile);
    const calendarStart = embedded ? /* @__PURE__ */ new Date(embedWeekStart + "T00:00:00") : daysAgo(((/* @__PURE__ */ new Date()).getDay() - ws + 7) % 7 - (calView === "week" ? weekOffset * 7 : monthOffset * 28));
    const calendarLength = embedded || calView === "week" ? 7 : 28;
    const calendarDays = [];
    for (let i = 0; i < calendarLength; i++) {
      const d = new Date(calendarStart);
      d.setDate(d.getDate() + i);
      const key = toLocalISODate(d);
      const sessions = getScheduledSessionsForDate(schedule, key);
      const raceToday = races.find((r) => r.raceDate === key);
      const carbLoad = getCarbLoadState(schedule, key);
      const ordered = orderDaySessions(sessions);
      const plannedItems = raceToday ? [{ ...raceToday, isRace: true }, ...ordered] : ordered;
      const dayActuals = actualsByDate[key] || [];
      const { pairs, extras } = matchDayActivities(plannedItems, dayActuals, matchOverrides[key]);
      const weightForDay = (_a = weightLog[key]) != null ? _a : parseFloat(profile.weightKg) || null;
      const costs = plannedItems.map((p) => plannedSessionCost(p, p.durationMin, weightForDay, matchedKcalRates, rt));
      const expectedKcal = costs.reduce((sum, c) => sum + c.kcal, 0);
      const expectedPersonal = costs.filter((c) => c.personalized).length;
      const actualKcal = dayActuals.reduce((sum, a) => sum + a.kcal, 0);
      const costByPlanned = new Map(plannedItems.map((p, i2) => [p, costs[i2]]));
      calendarDays.push({
        key,
        date: d,
        sessions,
        race: raceToday,
        carbLoad,
        pairs,
        extras,
        dayActuals,
        expectedKcal,
        actualKcal,
        expectedPersonal,
        expectedCount: costs.length,
        costByPlanned
      });
    }
    const todayKey = toLocalISODate(/* @__PURE__ */ new Date());
    const isWeekView = embedded || calView === "week";
    const weekStats = [];
    for (let w = 0; w * 7 < calendarDays.length; w++) weekStats.push(weekCompletion(calendarDays.slice(w * 7, w * 7 + 7), todayKey));
    const weekRelLabel = weekOffset === 0 ? "This week" : weekOffset === 1 ? "Next week" : weekOffset === -1 ? "Last week" : weekOffset > 0 ? `In ${weekOffset} weeks` : `${-weekOffset} weeks ago`;
    const monthRelLabel = monthOffset === 0 ? "This week + the next 3" : monthOffset === 1 ? "The 4 weeks after" : monthOffset === -1 ? "The 4 weeks before" : monthOffset > 0 ? `${monthOffset * 4} weeks ahead` : `${-monthOffset * 4} weeks back`;
    const fmtDay = (d, year) => d.toLocaleDateString(void 0, { month: "short", day: "numeric", ...year ? { year: "numeric" } : {} });
    const monthRangeLabel = calendarDays.length ? `${fmtDay(calendarDays[0].date, calendarDays[0].date.getFullYear() !== calendarDays[calendarDays.length - 1].date.getFullYear())} \u2013 ${fmtDay(calendarDays[calendarDays.length - 1].date, true)}` : "";
    const rangeLabel = isWeekView ? weekRelLabel : monthOffset === 0 ? "Next 4 weeks" : monthRangeLabel;
    useEffect(() => {
      if (!scrollTodayTick || !isWeekView) return;
      const el = weekListRef.current && weekListRef.current.querySelector('[data-today="true"]');
      if (el) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, [scrollTodayTick]);
    return /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fit, minmax(min(420px, 100%), 1fr))", alignItems: "start", gridAutoFlow: "dense" } }, /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: 22, gridColumn: "1 / -1" } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 15, display: "flex", alignItems: "center", gap: 7, marginRight: "auto" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.calendar, size: 16, color: cyan }), embedded ? `Week of ${calendarDays[0].date.toLocaleDateString(void 0, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}` : "Calendar"), !embedded && /* @__PURE__ */ React.createElement(WeekStartToggle, { weekStart: ws, setProfile }), !embedded && /* @__PURE__ */ React.createElement("div", { role: "tablist", "aria-label": "Calendar view", style: { display: "flex", gap: 4 } }, [["month", "Month"], ["week", "Week"]].map(([id, label]) => /* @__PURE__ */ React.createElement(
      "button",
      {
        key: id,
        role: "tab",
        "aria-selected": calView === id,
        className: `subtab ${calView === id ? "active" : ""}`,
        onClick: () => {
          setCalView(id);
          if (id === "week") {
            setWeekOffset(0);
            setScrollTodayTick((n) => n + 1);
          } else setMonthOffset(0);
        },
        style: { padding: "6px 11px", fontSize: 12 }
      },
      label
    ))), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: () => openAdd(null), style: { padding: "7px 12px", fontSize: 12 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.plus, size: 13, color: ink }), " Add"), !embedded && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setListView(races.length ? "races" : singles.length ? "single" : "recurring"),
        style: { padding: "7px 12px", fontSize: 12, display: "flex", alignItems: "center", gap: 6 }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.database, size: 13, color: cyan }),
      " All sessions & races (",
      schedule.length,
      ")"
    ), !embedded && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setShowCalendarExport(true),
        title: "Export to Google Calendar or another calendar app",
        style: { padding: "7px 12px", fontSize: 12, display: "flex", alignItems: "center", gap: 6 }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.upload, size: 13, color: cyan }),
      " Export to calendar"
    ), !embedded && onScheduleRestored && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setShowHistory(true),
        title: "Every change to the schedule, restorable",
        style: { padding: "7px 12px", fontSize: 12, display: "flex", alignItems: "center", gap: 6 }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.undo, size: 13, color: cyan }),
      " History"
    )), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 16, marginBottom: 10, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" } }, /* @__PURE__ */ React.createElement(
      "input",
      {
        type: "checkbox",
        checked: showActual,
        onChange: (e) => setProfile((p) => ({ ...p, scheduleShowActual: e.target.checked }))
      }
    ), "Show actual/matched workouts"), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" } }, /* @__PURE__ */ React.createElement(
      "input",
      {
        type: "checkbox",
        checked: showCalories,
        onChange: (e) => setProfile((p) => ({ ...p, scheduleShowCalories: e.target.checked }))
      }
    ), "Show expected/actual calories burned")), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 14, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("span", null, embedded ? "Outlined = in the designer selection" : rangeLabel, " \xB7 hover a day for ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, "+"), " to add, a session for ", /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trash, size: 10, color: coral }), " to remove, click a session to edit", showActual && onSetKcalOverride ? ", click a matched workout to set its calories" : ""), /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 4 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.flame, size: 10, color: amber }), " pre-loads the day before"), /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 4 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.flame, size: 10, color: gold }), " carb-loading"), hasDateOverrides && /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 4 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.gauge, size: 10, color: lavender }), " limit override"), /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 4 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trophy, size: 10, color: gold }), " race day"), showActual && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 4 } }, "solid = planned, outline = actual ", /* @__PURE__ */ React.createElement(Icon, { path: ICONS.check, size: 10, color: mint }), " matched"), /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 4 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.pencil, size: 10, color: dim }), " correct a match"), Object.keys(slowTransitionsByDate).length > 0 && /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 4 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.warn, size: 10, color: amber }), " slow brick transition")), showCalories && /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 4 } }, /* @__PURE__ */ React.createElement("span", { style: { color: cyan } }, "expected"), " / ", /* @__PURE__ */ React.createElement("span", { style: { color: amber } }, "actual"), " kcal burned", rt && /* @__PURE__ */ React.createElement(React.Fragment, null, " \xB7 expected uses your personal burn rates where they're accurate"), isWeekView && /* @__PURE__ */ React.createElement(React.Fragment, null, " \xB7 per session: ~ estimated", rt && /* @__PURE__ */ React.createElement(React.Fragment, null, ", * personal rate")))), !isWeekView && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 12 } }, /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setMonthOffset((o) => o - 1),
        "aria-label": "Previous 4 weeks",
        title: "Previous 4 weeks",
        style: { padding: "6px 10px", display: "flex" }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.chevronLeft, size: 16, color: paper })
    ), /* @__PURE__ */ React.createElement("div", { style: { textAlign: "center", minWidth: 190 } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14.5 } }, monthRangeLabel), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: monthOffset === 0 ? cyan : dim } }, monthRelLabel)), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setMonthOffset((o) => o + 1),
        "aria-label": "Next 4 weeks",
        title: "Next 4 weeks",
        style: { padding: "6px 10px", display: "flex" }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.chevronRight, size: 16, color: paper })
    ), monthOffset !== 0 && /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setMonthOffset(0), style: { padding: "6px 10px", fontSize: 12 } }, "Today")), isWeekView && !embedded && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 12 } }, /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setWeekOffset((o) => o - 1),
        "aria-label": "Previous week",
        title: "Previous week",
        style: { padding: "6px 10px", display: "flex" }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.chevronLeft, size: 16, color: paper })
    ), /* @__PURE__ */ React.createElement("div", { style: { textAlign: "center", minWidth: 190 } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14.5 } }, "Week of ", calendarDays[0].date.toLocaleDateString(void 0, { weekday: "short", month: "short", day: "numeric", year: "numeric" })), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: weekOffset === 0 ? cyan : dim } }, weekRelLabel)), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setWeekOffset((o) => o + 1),
        "aria-label": "Next week",
        title: "Next week",
        style: { padding: "6px 10px", display: "flex" }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.chevronRight, size: 16, color: paper })
    ), weekOffset !== 0 && /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => {
      setWeekOffset(0);
      setScrollTodayTick((n) => n + 1);
    }, style: { padding: "6px 10px", fontSize: 12 } }, "Today")), isWeekView && !embedded && /* @__PURE__ */ React.createElement("div", { style: {
      display: "flex",
      alignItems: "center",
      gap: 18,
      flexWrap: "wrap",
      marginBottom: 10,
      background: panel2,
      border: `1px solid ${line}`,
      borderRadius: 5,
      padding: "10px 14px"
    } }, /* @__PURE__ */ React.createElement(WeekCompletionDonut, { stats: weekStats[0] }), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", flexDirection: "column", gap: 6 } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 13 } }, "Planned time ", weekStats[0].upcoming ? "this week" : "completed", !weekStats[0].upcoming && weekOffset === 0 && /* @__PURE__ */ React.createElement("span", { style: { color: dim, fontWeight: 500, fontSize: 11.5 } }, " \xB7 so far, of the whole week")), /* @__PURE__ */ React.createElement(WeekCompletionLegend, { stats: weekStats[0] }))), /* @__PURE__ */ React.createElement(
      "div",
      {
        ref: weekListRef,
        className: isWeekView ? "cal-week" : "cal-month",
        style: isWeekView ? { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gridAutoRows: "1fr", gap: 6 } : { display: "grid", gridTemplateColumns: "auto repeat(7, minmax(0, 1fr))", gap: 6 }
      },
      !isWeekView && /* @__PURE__ */ React.createElement("div", { className: "cal-wk-head", style: { fontSize: 11, color: dim, textAlign: "center", paddingBottom: 2 }, title: "Share of each week's planned time done, by workout type (races not included)" }, "Done"),
      !isWeekView && weekdayOrder(ws).map((n) => WEEKDAY_LABELS[n]).map((label) => /* @__PURE__ */ React.createElement("div", { key: label, style: { fontSize: 11, color: dim, textAlign: "center", paddingBottom: 2 } }, label)),
      calendarDays.map((day, dayIndex) => {
        const weekCell = !isWeekView && dayIndex % 7 === 0 && (() => {
          const stats = weekStats[dayIndex / 7];
          return /* @__PURE__ */ React.createElement("div", { key: `wk-${day.key}`, className: "cal-wk-done", style: {
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            width: 92,
            padding: "6px 5px",
            borderRadius: 5,
            background: panel2,
            border: `1px solid ${line}`
          } }, /* @__PURE__ */ React.createElement(WeekCompletionDonut, { stats, size: 64, compact: true }), /* @__PURE__ */ React.createElement(WeekCompletionLegend, { stats, compact: true }));
        })();
        const isToday = day.key === todayKey;
        const isPast = day.key < todayKey;
        const isFirstOfMonth = day.date.getDate() === 1;
        const showSessionKcal = isWeekView && showCalories;
        function kcalBadge(kcal, estimated, personalized) {
          if (!showSessionKcal || !(kcal > 0)) return null;
          return /* @__PURE__ */ React.createElement(
            "span",
            {
              className: "cal-chip-kcal",
              title: estimated ? `Estimated ${Math.round(kcal)} kcal${personalized ? " (your personal burn rate)" : ""}` : `${Math.round(kcal)} kcal burned`,
              style: { marginLeft: "auto", paddingLeft: 6, fontFamily: mono, fontWeight: 600, whiteSpace: "nowrap", flexShrink: 0, opacity: 0.85 }
            },
            estimated ? "~" : "",
            Math.round(kcal),
            " kcal",
            personalized ? "*" : ""
          );
        }
        function plannedChip(planned, i, isGroup) {
          return /* @__PURE__ */ React.createElement(
            "div",
            {
              key: `p${i}`,
              className: "cal-chip-wrap",
              style: highlightKeys && !planned.isRace && highlightKeys.has(`${planned.id}@${day.key}`) ? { outline: `2px solid ${paper}`, outlineOffset: 1, borderRadius: 3 } : void 0
            },
            plannedChipBody(planned, isGroup),
            /* @__PURE__ */ React.createElement(
              "button",
              {
                type: "button",
                className: "chip-del",
                "aria-label": "Remove from schedule",
                title: planned.isRace ? "Remove this race" : "Remove this session",
                onClick: (e) => {
                  e.stopPropagation();
                  setConfirmDelete({ planned, dateKey: day.key });
                },
                style: { position: "absolute", right: 1, top: "50%", transform: "translateY(-50%)", background: panel, border: `1px solid ${line}`, borderRadius: 3, padding: 2, cursor: "pointer", display: "flex", lineHeight: 0 }
              },
              /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trash, size: 9, color: coral })
            )
          );
        }
        function plannedChipBody(planned, isGroup) {
          const onClick = (e) => {
            e.stopPropagation();
            openEdit(planned.id, day.key);
          };
          if (planned.isRace) {
            return /* @__PURE__ */ React.createElement(
              "div",
              {
                onClick,
                title: `Race: ${planned.notes || planned.activityType}${planned.startTime ? ` \xB7 starts ${fmtStartTime(planned.startTime)}` : ""} \xB7 ${planned.durationMin}min${isGroup ? " \xB7 matched to multiple activities" : ""} \u2014 click to edit`,
                style: {
                  cursor: "pointer",
                  background: gold,
                  color: ink,
                  borderRadius: 3,
                  padding: "2px 5px",
                  fontSize: 10.5,
                  lineHeight: 1.3,
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  gap: 3,
                  overflow: "hidden"
                }
              },
              /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trophy, size: 9, color: ink }),
              /* @__PURE__ */ React.createElement("span", { className: "cal-chip-text" }, planned.startTime && /* @__PURE__ */ React.createElement("span", { className: "cal-chip-time" }, planned.startTime, " "), planned.notes || planned.activityType),
              /* @__PURE__ */ React.createElement("span", { className: "cal-chip-emoji" }, "\u{1F3C6}"),
              isGroup && /* @__PURE__ */ React.createElement(Icon, { path: ICONS.link, size: 8, color: ink }),
              (() => {
                const c = day.costByPlanned.get(planned);
                return c ? kcalBadge(c.kcal, true, c.personalized) : null;
              })()
            );
          }
          return /* @__PURE__ */ React.createElement(
            "div",
            {
              onClick,
              title: `${planned.after ? `Brick: right after ${shortSessionLabel(planned.after)} \xB7 ` : ""}${planned.startTime ? `${fmtStartTime(planned.startTime)} \xB7 ` : ""}${planned.activityType} \xB7 ${ZONES[planned.zone - 1].label.split(" \xB7 ")[1]} \xB7 ${planned.durationMin}min${planned.notes ? ` \xB7 ${planned.notes}` : ""}${isGroup ? " \xB7 matched to multiple activities" : ""} \u2014 click to edit`,
              style: {
                cursor: "pointer",
                background: ACTIVITY_COLORS[planned.activityType] || dim,
                color: ink,
                borderRadius: 3,
                padding: "2px 5px",
                fontSize: 10.5,
                lineHeight: 1.3,
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                gap: 3,
                overflow: "hidden"
              }
            },
            /* @__PURE__ */ React.createElement("span", { className: "cal-chip-text" }, planned.after && /* @__PURE__ */ React.createElement("span", { className: "cal-chip-time" }, "\u21B3 "), planned.startTime && /* @__PURE__ */ React.createElement("span", { className: "cal-chip-time" }, planned.startTime, " "), planned.activityType, " Z", planned.zone, " \xB7 ", planned.durationMin, "m"),
            /* @__PURE__ */ React.createElement("span", { className: "cal-chip-emoji" }, ACTIVITY_EMOJI[planned.activityType] || "\u{1F3AF}"),
            isPreloadWorthy(planned, isRecreationalCarbs(profile)) && /* @__PURE__ */ React.createElement(Icon, { path: ICONS.flame, size: 9, color: ink }),
            planned.stackOnActuals && /* @__PURE__ */ React.createElement("span", { title: "Counted on the dashboard before it syncs, on top of the day's other workouts", style: { display: "flex" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.plus, size: 9, color: ink })),
            isGroup && /* @__PURE__ */ React.createElement(Icon, { path: ICONS.link, size: 8, color: ink }),
            (() => {
              const c = day.costByPlanned.get(planned);
              return c ? kcalBadge(c.kcal, true, c.personalized) : null;
            })()
          );
        }
        function actualChip(actual, matched, i, manual, parts) {
          const color = ACTIVITY_COLORS[actual.activityType] || dim;
          const recordings = parts || [actual];
          const overridden = recordings.some((a) => a.kcalOverridden);
          const editable = matched && !!onSetKcalOverride;
          const status = `${matched ? "matched to the plan" : "not on the schedule"}${manual ? " \xB7 manually corrected" : ""}`;
          const kcalNote = `${overridden ? " \xB7 calories set by you" : ""}${editable ? " \u2014 click to set calories burned" : ""}`;
          const title = parts ? `${actual.activityType} \xB7 ${actual.durationMin}min \xB7 ${Math.round(actual.kcal)} kcal \xB7 ${parts.length} back-to-back sessions \xB7 ${status}${kcalNote}
` + parts.map((a) => `\u2022 ${a.startTime ? `${fmtStartTime(a.startTime)} \xB7 ` : ""}${a.name} \xB7 ${a.durationMin}min \xB7 ${Math.round(a.kcal)} kcal${a.kcalOverridden ? " (yours)" : ""}`).join("\n") : `${actual.name} \xB7 ${actual.activityType} \xB7 ${actual.durationMin}min \xB7 ${Math.round(actual.kcal)} kcal \xB7 ${status}${kcalNote}`;
          return /* @__PURE__ */ React.createElement(
            "div",
            {
              key: `a${i}`,
              title,
              role: editable ? "button" : void 0,
              tabIndex: editable ? 0 : void 0,
              onClick: editable ? (e) => {
                e.stopPropagation();
                setEditingKcalKeys(recordings.map((a) => a.key));
              } : void 0,
              onKeyDown: editable ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setEditingKcalKeys(recordings.map((a) => a.key));
                }
              } : void 0,
              style: {
                cursor: editable ? "pointer" : void 0,
                border: `1px solid ${color}`,
                color,
                borderRadius: 3,
                padding: "2px 5px",
                fontSize: 10.5,
                lineHeight: 1.3,
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                gap: 3,
                overflow: "hidden"
              }
            },
            matched && /* @__PURE__ */ React.createElement(Icon, { path: ICONS.check, size: 9, color }),
            /* @__PURE__ */ React.createElement("span", { className: "cal-chip-text" }, actual.activityType, " \xB7 ", actual.durationMin, "m"),
            /* @__PURE__ */ React.createElement("span", { className: "cal-chip-emoji" }, ACTIVITY_EMOJI[actual.activityType] || "\u{1F3AF}"),
            manual && /* @__PURE__ */ React.createElement(Icon, { path: ICONS.pencil, size: 8, color }),
            overridden && /* @__PURE__ */ React.createElement("span", { style: { display: "flex" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.flame, size: 8, color })),
            kcalBadge(actual.kcal, false, false)
          );
        }
        function actualChipGroup(actuals, i, manual) {
          if (actuals.every((a) => a.activityType === actuals[0].activityType)) {
            const combined = {
              activityType: actuals[0].activityType,
              durationMin: actuals.reduce((sum, a) => sum + a.durationMin, 0),
              kcal: actuals.reduce((sum, a) => sum + a.kcal, 0)
            };
            return actualChip(combined, true, `g${i}`, manual, actuals);
          }
          return /* @__PURE__ */ React.createElement("div", { key: `ag${i}`, style: {
            display: "flex",
            flexDirection: "column",
            gap: 2,
            border: `1px dashed ${dim}`,
            borderRadius: 4,
            padding: 2
          } }, actuals.map((a, j) => actualChip(a, true, `${i}-${j}`, manual)));
        }
        return /* @__PURE__ */ React.createElement(React.Fragment, { key: day.key }, weekCell, /* @__PURE__ */ React.createElement(
          "div",
          {
            className: "cal-day",
            "data-today": isToday ? "true" : void 0,
            style: {
              background: panel2,
              border: isToday ? `2px solid ${cyan}` : day.race ? `1px solid ${gold}` : `1px solid ${line}`,
              borderRadius: 5,
              padding: isWeekView ? "8px 10px" : 6,
              minHeight: isWeekView ? 56 : 76,
              flexShrink: 0,
              display: "flex",
              flexDirection: "column",
              gap: 3,
              opacity: isPast ? 0.5 : 1
            }
          },
          /* @__PURE__ */ React.createElement("div", { style: { fontSize: isWeekView ? 12.5 : 11, color: isToday ? cyan : isWeekView ? paper : dim, fontWeight: isToday ? 700 : 600, display: "flex", alignItems: "center", gap: 4 } }, isWeekView ? /* @__PURE__ */ React.createElement(React.Fragment, null, day.date.toLocaleDateString(void 0, { weekday: "long", month: "short", day: "numeric" }), isToday && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 10.5, color: cyan, marginLeft: 4 } }, "today")) : isFirstOfMonth ? day.date.toLocaleDateString(void 0, { month: "short", day: "numeric" }) : day.date.getDate(), day.carbLoad && /* @__PURE__ */ React.createElement("span", { title: `Carb-loading ahead of ${day.carbLoad.race.notes || day.carbLoad.race.activityType} in ${day.carbLoad.daysToRace}d` }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.flame, size: 9, color: gold })), showActual && slowTransitionsByDate[day.key] && (() => {
            const text = slowTransitionsByDate[day.key].map((t) => `Slow ${t.label} transition: ${fmtTransition(t.sec)}, ${transitionOverPct(t)}% over your ${fmtTransition(t.mean)} mean`).join("\n");
            return /* @__PURE__ */ React.createElement("span", { role: "img", "aria-label": text, title: text, style: { display: "inline-flex", alignItems: "center", gap: 3, flexShrink: 0, color: amber, fontSize: 10.5, fontWeight: 600 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.warn, size: isWeekView ? 12 : 11, color: amber }), isWeekView && slowTransitionsByDate[day.key].map((t) => `${t.label} ${fmtTransition(t.sec)} (+${transitionOverPct(t)}%)`).join(", "));
          })(), dateLimitOverrides[day.key] && (() => {
            const row = dateLimitOverrides[day.key];
            const limText = fmtLimitRow(parseLimitRow(row));
            const note = (row.note || "").trim();
            return /* @__PURE__ */ React.createElement(
              "span",
              {
                title: `Limit override for this date: ${limText}${note ? ` \u2014 ${note}` : ""} (Designer \u2192 Day limits)`,
                style: { display: "inline-flex", alignItems: "center", gap: 3, color: lavender, fontSize: 10.5, fontWeight: 600, minWidth: isWeekView ? 12 : 10, overflow: "hidden", flexShrink: 1 }
              },
              /* @__PURE__ */ React.createElement("span", { style: { display: "flex", flexShrink: 0 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.gauge, size: isWeekView ? 10 : 9, color: lavender })),
              /* @__PURE__ */ React.createElement("span", { className: "cal-limit-text", style: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, limText === "no limit" ? "no limit" : `\u2264 ${limText}`, isWeekView && note ? ` \xB7 ${note}` : "")
            );
          })(), /* @__PURE__ */ React.createElement("span", { style: { marginLeft: "auto", display: "flex", alignItems: "center", gap: 4 } }, showActual && (day.pairs.length > 0 || day.dayActuals.length > 0) && /* @__PURE__ */ React.createElement(
            "button",
            {
              type: "button",
              title: "Correct planned/actual matches for this day",
              onClick: (e) => {
                e.stopPropagation();
                setEditingMatchDay(day.key);
              },
              style: { background: "none", border: "none", color: dim, cursor: "pointer", padding: 0, display: "flex" }
            },
            /* @__PURE__ */ React.createElement(Icon, { path: ICONS.pencil, size: 10, color: dim })
          ), /* @__PURE__ */ React.createElement(
            "button",
            {
              type: "button",
              className: "cal-add",
              title: "Add a session or race on this day",
              "aria-label": "Add a session or race on this day",
              onClick: (e) => {
                e.stopPropagation();
                openAdd(day.key);
              },
              style: { background: "none", border: `1px solid ${line}`, borderRadius: 3, color: cyan, cursor: "pointer", padding: 1, display: "flex" }
            },
            /* @__PURE__ */ React.createElement(Icon, { path: ICONS.plus, size: 10, color: cyan })
          ))),
          showCalories && (day.expectedKcal > 0 || day.actualKcal > 0) && /* @__PURE__ */ React.createElement(
            "div",
            {
              title: `Expected ${Math.round(day.expectedKcal)} kcal${rt && day.expectedCount ? ` (your personal burn rates for ${day.expectedPersonal} of ${day.expectedCount} session${day.expectedCount === 1 ? "" : "s"})` : ""} \xB7 Actual ${Math.round(day.actualKcal)} kcal burned`,
              style: {
                borderBottom: `1px solid ${line}`,
                paddingBottom: 4,
                marginBottom: 1,
                fontSize: isWeekView ? 11 : 10,
                display: "flex",
                justifyContent: isWeekView ? "flex-start" : "space-between",
                gap: isWeekView ? 6 : 4
              }
            },
            /* @__PURE__ */ React.createElement("span", { style: { color: cyan, fontWeight: 600 } }, Math.round(day.expectedKcal)),
            /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, "/"),
            /* @__PURE__ */ React.createElement("span", { style: { color: amber, fontWeight: 600 } }, Math.round(day.actualKcal))
          ),
          /* @__PURE__ */ React.createElement("div", { className: "cal-chips", style: { display: "flex", flexDirection: "column", gap: isWeekView ? 4 : 3, maxWidth: isWeekView ? 640 : void 0 } }, isWeekView && day.pairs.length === 0 && day.extras.length === 0 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim } }, "Rest day"), showActual ? /* @__PURE__ */ React.createElement(React.Fragment, null, day.pairs.map(({ planned, actual, manual }, i) => {
            const isGroup = Array.isArray(actual);
            return /* @__PURE__ */ React.createElement("div", { key: `pair${i}`, className: "cal-pair", style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 3 } }, plannedChip(planned, i, isGroup), isGroup ? actualChipGroup(actual, i, manual) : actual ? actualChip(actual, true, i, manual) : day.key <= todayKey ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 10, color: dim, display: "flex", alignItems: "center" } }, "not logged") : null);
          }), day.extras.map((actual, i) => /* @__PURE__ */ React.createElement("div", { key: `extra${i}`, className: "cal-pair", style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 3 } }, /* @__PURE__ */ React.createElement("div", null), actualChip(actual, false, i)))) : day.pairs.map(({ planned }, i) => plannedChip(planned, i)))
        ));
      })
    )), !embedded && /* @__PURE__ */ React.createElement(BrickTransitionsCard, { data: brickData }), editingMatchDay && (() => {
      const day = calendarDays.find((d) => d.key === editingMatchDay);
      if (!day) return null;
      const dayOverrides = matchOverrides[day.key] || {};
      return /* @__PURE__ */ React.createElement("div", { style: {
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20
      }, onClick: () => setEditingMatchDay(null) }, /* @__PURE__ */ React.createElement("div", { onClick: (e) => e.stopPropagation(), style: {
        background: panel2,
        border: `1px solid ${line}`,
        borderRadius: 8,
        padding: 20,
        width: 420,
        maxWidth: "100%",
        maxHeight: "80vh",
        overflowY: "auto"
      } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 700, fontSize: 14 } }, day.date.toLocaleDateString(void 0, { weekday: "long", month: "short", day: "numeric" })), /* @__PURE__ */ React.createElement(
        "button",
        {
          onClick: () => setEditingMatchDay(null),
          style: { background: "none", border: "none", color: dim, cursor: "pointer", fontSize: 18, lineHeight: 1, padding: 0 }
        },
        "\xD7"
      )), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: dim, marginBottom: 16, lineHeight: 1.5 } }, 'Correct which logged activity matches each planned session, if the automatic guess got it wrong \u2014 or pick more than one to group several activities into one match (e.g. a "Triathlon" race entry that actually shows up on Strava as a separate swim, bike, and run).'), day.pairs.length === 0 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 16 } }, "Nothing scheduled this day."), day.pairs.map(({ planned, actual }, i) => {
        const pk = plannedMatchKey(planned);
        const label = planned.isRace ? `Race: ${planned.notes || planned.activityType}` : `${planned.startTime ? `${fmtStartTime(planned.startTime)} \xB7 ` : ""}${planned.activityType} Z${planned.zone} \xB7 ${planned.durationMin}m${planned.notes ? ` \xB7 ${planned.notes}` : ""}`;
        const hasOverride = Object.prototype.hasOwnProperty.call(dayOverrides, pk);
        const overrideValue = dayOverrides[pk];
        const mode = !hasOverride ? "auto" : overrideValue === null ? "none" : "custom";
        const selectedKeys = mode === "custom" ? Array.isArray(overrideValue) ? overrideValue : [overrideValue] : [];
        const actualNames = actual ? Array.isArray(actual) ? actual.map((a) => a.name) : [actual.name] : [];
        return /* @__PURE__ */ React.createElement("div", { key: i, style: { marginBottom: 16 } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, fontWeight: 600, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 } }, /* @__PURE__ */ React.createElement("span", { style: {
          width: 8,
          height: 8,
          borderRadius: 2,
          background: planned.isRace ? gold : ACTIVITY_COLORS[planned.activityType] || dim,
          display: "inline-block"
        } }), label), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", flexDirection: "column", gap: 4 } }, /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" } }, /* @__PURE__ */ React.createElement(
          "input",
          {
            type: "radio",
            name: `match-mode-${day.key}-${pk}`,
            checked: mode === "auto",
            onChange: () => onSetMatchOverride(day.key, pk, void 0)
          }
        ), "Auto (let the app guess)"), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" } }, /* @__PURE__ */ React.createElement(
          "input",
          {
            type: "radio",
            name: `match-mode-${day.key}-${pk}`,
            checked: mode === "none",
            onChange: () => onSetMatchOverride(day.key, pk, null)
          }
        ), "No match"), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" } }, /* @__PURE__ */ React.createElement(
          "input",
          {
            type: "radio",
            name: `match-mode-${day.key}-${pk}`,
            checked: mode === "custom",
            onChange: () => onSetMatchOverride(day.key, pk, actual ? Array.isArray(actual) ? actual.map((a) => a.key) : [actual.key] : [])
          }
        ), "Choose specific activities"), mode === "custom" && /* @__PURE__ */ React.createElement("div", { style: { marginLeft: 22, display: "flex", flexDirection: "column", gap: 3, marginTop: 2 } }, day.dayActuals.length === 0 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim } }, "No activities synced this day."), day.dayActuals.map((a) => /* @__PURE__ */ React.createElement("label", { key: a.key, style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" } }, /* @__PURE__ */ React.createElement(
          "input",
          {
            type: "checkbox",
            checked: selectedKeys.includes(a.key),
            onChange: () => {
              const next = selectedKeys.includes(a.key) ? selectedKeys.filter((k) => k !== a.key) : [...selectedKeys, a.key];
              onSetMatchOverride(day.key, pk, next);
            }
          }
        ), a.activityType, " \xB7 ", a.durationMin, "m \xB7 ", a.name)))), mode === "auto" && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 10.5, color: dim, marginTop: 4 } }, "Auto-detected", actualNames.length ? ` \u2014 matched to "${actualNames.join('", "')}"` : " \u2014 no match found"));
      }), day.dayActuals.length === 0 && day.pairs.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim } }, "No Strava/intervals.icu activities synced for this day.")));
    })(), editingKcalKeys && (() => {
      const acts = editingKcalKeys.map((k) => activityLibrary.find((a) => a.key === k)).filter(Boolean);
      if (!acts.length) return null;
      return /* @__PURE__ */ React.createElement(
        ActivityKcalOverrideEditor,
        {
          activities: acts,
          onSave: onSetKcalOverride,
          onClose: () => setEditingKcalKeys(null),
          profile,
          weightLog,
          rt
        }
      );
    })(), showCalendarExport && /* @__PURE__ */ React.createElement(Modal, { title: "Export to calendar", onClose: () => setShowCalendarExport(false), icon: ICONS.calendar, maxWidth: 720 }, /* @__PURE__ */ React.createElement(CalendarExportCard, null)), showHistory && /* @__PURE__ */ React.createElement(Modal, { title: "Schedule history", onClose: () => setShowHistory(false), icon: ICONS.undo, maxWidth: 760 }, /* @__PURE__ */ React.createElement(ScheduleHistoryCard, { schedule, onRestored: onScheduleRestored, limit: 30 })), listView && /* @__PURE__ */ React.createElement(
      Modal,
      {
        title: "All sessions & races",
        onClose: () => setListView(null),
        icon: ICONS.calendar,
        scrollKey: listView,
        toolbar: /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap", alignItems: "center" } }, [["races", `Races (${races.length})`], ["single", `Single sessions (${singles.length})`], ["recurring", `Recurring (${recurring.length})`]].map(([id, label]) => /* @__PURE__ */ React.createElement("button", { key: id, className: `subtab ${listView === id ? "active" : ""}`, onClick: () => setListView(id) }, label)), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: () => openAdd(null), style: { padding: "7px 12px", fontSize: 12, marginLeft: "auto" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.plus, size: 13, color: ink }), " Add"))
      },
      /* @__PURE__ */ React.createElement(
        ScheduleEntryList,
        {
          allEntries: schedule,
          entries: listView === "races" ? races : listView === "single" ? singles : recurring,
          empty: listView === "races" ? "No races scheduled." : listView === "single" ? "No single sessions scheduled." : "No recurring sessions.",
          onEdit: (s) => openEdit(s.id),
          onDelete: (s) => setConfirmDelete({ planned: { id: s.id }, dateKey: null })
        }
      )
    ), editor && /* @__PURE__ */ React.createElement(
      Modal,
      {
        title: editor.id ? "Edit schedule entry" : "Add to schedule",
        onClose: () => setEditor(null),
        icon: editor.form.kind === "race" ? ICONS.trophy : ICONS.calendar,
        maxWidth: 720
      },
      /* @__PURE__ */ React.createElement(
        ScheduleEntryEditor,
        {
          initialForm: editor.form,
          isEdit: !!editor.id,
          activityLibrary,
          weekStart: ws,
          rt,
          weightKg: parseFloat(profile.weightKg) || null,
          matchedRates: matchedKcalRates,
          schedule,
          editingId: editor.id,
          onSave: saveEditor,
          onCancel: () => setEditor(null),
          onDelete: editor.id ? () => {
            setConfirmDelete({ planned: { id: editor.id }, dateKey: editor.dateKey });
            setEditor(null);
          } : null
        }
      )
    ), confirmDelete && (() => {
      const { planned, dateKey } = confirmDelete;
      const entry = schedule.find((s) => s.id === planned.id);
      if (!entry) return null;
      const isRecurring = entry.kind !== "race" && entry.kind !== "single";
      const prettyDate = dateKey ? (/* @__PURE__ */ new Date(dateKey + "T00:00:00")).toLocaleDateString(void 0, { weekday: "long", month: "short", day: "numeric" }) : null;
      const close = () => setConfirmDelete(null);
      return /* @__PURE__ */ React.createElement(Modal, { title: entry.kind === "race" ? "Remove race?" : "Remove session?", onClose: close, icon: ICONS.trash, iconColor: coral, maxWidth: 460 }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 13, lineHeight: 1.5, marginBottom: 6 } }, /* @__PURE__ */ React.createElement("b", null, scheduleEntryLabel(entry))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, lineHeight: 1.5 } }, isRecurring ? prettyDate ? /* @__PURE__ */ React.createElement(React.Fragment, null, "This repeats on ", entry.daysOfWeek.map((n) => WEEKDAY_LABELS[n]).join(", "), ". Skip just ", prettyDate, ", or delete every occurrence?") : /* @__PURE__ */ React.createElement(React.Fragment, null, "This repeats on ", entry.daysOfWeek.map((n) => WEEKDAY_LABELS[n]).join(", "), ". Deleting removes every occurrence.") : /* @__PURE__ */ React.createElement(React.Fragment, null, "Scheduled ", entry.kind === "race" ? entry.raceDate : entry.date, ". This can't be undone.")), entry.source && /* @__PURE__ */ React.createElement(Banner, { kind: "warning" }, "Imported from the ", /* @__PURE__ */ React.createElement("code", null, entry.source), " training plan \u2014 it may come back the next time that plan file changes and is re-imported."), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, marginTop: 18, flexWrap: "wrap" } }, isRecurring && dateKey && /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: () => {
        skipOccurrence(entry, dateKey);
        close();
      } }, "Skip this day only"), /* @__PURE__ */ React.createElement(
        "button",
        {
          onClick: () => {
            onDelete(entry.id);
            close();
          },
          style: { padding: "9px 16px", borderRadius: 4, fontWeight: 700, fontSize: 13, cursor: "pointer", border: "none", background: coral, color: ink }
        },
        isRecurring ? "Delete whole series" : entry.kind === "race" ? "Delete race" : "Delete session"
      ), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: close }, "Cancel")));
    })());
  }
  function ScheduleEntryList({ entries, empty, onEdit, onDelete, allEntries = null }) {
    if (!entries.length) return /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, empty);
    const iconBtn = { background: "none", border: "none", cursor: "pointer", padding: 4, color: dim };
    return /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 8 } }, entries.map((s) => /* @__PURE__ */ React.createElement("div", { key: s.id, style: scheduleRowStyle(false) }, /* @__PURE__ */ React.createElement("div", { style: { flex: 1, minWidth: 0 } }, s.kind === "race" ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("b", null, s.notes || s.activityType), " \xB7 ", s.activityType, " \xB7 ", ZONES[s.zone - 1].label.split(" \xB7 ")[1], " \xB7 ", s.durationMin, "min") : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("b", null, s.activityType), " \xB7 ", ZONES[s.zone - 1].label.split(" \xB7 ")[1], " \xB7 ", s.durationMin, "min"), /* @__PURE__ */ React.createElement("div", { style: { color: dim, fontSize: 11, marginTop: 2 } }, s.followsId && /* @__PURE__ */ React.createElement(React.Fragment, null, "right after ", (() => {
      const p = s.kind !== "race" && entries.concat(allEntries || []).find((x) => sessionLinkId(x) === s.followsId);
      return p ? shortSessionLabel(p) : "a session no longer scheduled";
    })(), " \xB7 "), !s.followsId && s.startTime && /* @__PURE__ */ React.createElement(React.Fragment, null, fmtStartTime(s.startTime), " \xB7 "), s.kind === "race" ? /* @__PURE__ */ React.createElement(React.Fragment, null, s.raceDate, " \xB7 ", raceCarbLoadDays(s) > 0 ? `carb-load ${raceCarbLoadDays(s)}d` : "no carb-load") : s.kind === "single" ? /* @__PURE__ */ React.createElement(React.Fragment, null, s.date, s.notes ? ` \xB7 ${s.notes}` : "") : /* @__PURE__ */ React.createElement(React.Fragment, null, s.daysOfWeek.map((n) => WEEKDAY_LABELS[n]).join(", "), " \xB7 from ", s.startDate, s.endDate ? ` to ${s.endDate}` : " (ongoing)", s.notes ? ` \xB7 ${s.notes}` : "", s.skipDates && s.skipDates.length ? ` \xB7 ${s.skipDates.length} day${s.skipDates.length === 1 ? "" : "s"} skipped` : ""), s.sourceActivity && ` \xB7 modeled on ${s.sourceActivity.date} (${s.sourceActivity.name})`, s.source && ` \xB7 from ${s.source}`)), /* @__PURE__ */ React.createElement("button", { title: "Edit", onClick: () => onEdit(s), style: iconBtn }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.pencil, size: 13, color: dim })), /* @__PURE__ */ React.createElement("button", { title: "Delete", onClick: () => onDelete(s), style: iconBtn }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trash, size: 13, color: coral })))));
  }
  const DESIGNER_QUANT_STEPS = [0, 5, 10, 15, 30];
  const DESIGNER_WEEK_COUNTS = [8, 12, 16, 26, 52];
  function fmtWeekKey(key, withYear = false) {
    return (/* @__PURE__ */ new Date(key + "T00:00:00")).toLocaleDateString(void 0, withYear ? { month: "short", day: "numeric", year: "numeric" } : { month: "short", day: "numeric" });
  }
  function fmtHours(min) {
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h ? `${h}h${m ? ` ${String(m).padStart(2, "0")}m` : ""}` : `${m}m`;
  }
  function sumMinutes(list, fn = (o) => o.durationMin) {
    return list.reduce((s, o) => s + fn(o), 0);
  }
  function DesignerTooltip({ active, payload, label }) {
    if (!active || !payload || !payload.length) return null;
    const row = payload[0].payload;
    return /* @__PURE__ */ React.createElement("div", { style: { background: panel2, border: `1px solid ${line}`, borderRadius: 4, padding: "10px 12px", fontFamily: mono, fontSize: 12, color: paper } }, /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginBottom: row.block ? 2 : 6 } }, "Week of ", fmtWeekKey(label, true)), row.block && /* @__PURE__ */ React.createElement("div", { style: { color: lavender, marginBottom: 6 } }, blockName(row.block.n), " \xB7 week ", row.block.pos + 1, " of ", row.block.len), ACTIVITY_TYPES.filter((t) => row[t] > 0).map((t) => /* @__PURE__ */ React.createElement("div", { key: t, style: { display: "flex", alignItems: "center", gap: 8, justifyContent: "space-between" } }, /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 6 } }, /* @__PURE__ */ React.createElement("span", { style: { width: 9, height: 9, borderRadius: 2, background: ACTIVITY_COLORS[t], display: "inline-block" } }), t), /* @__PURE__ */ React.createElement("span", null, fmtHours(row[t] * 60)))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "space-between", gap: 16, marginTop: 4, paddingTop: 4, borderTop: `1px solid ${line}` } }, /* @__PURE__ */ React.createElement("span", null, "Total \xB7 ", row.count, " session", row.count === 1 ? "" : "s"), /* @__PURE__ */ React.createElement("span", null, fmtHours(row.total * 60))), row.races.map((r) => /* @__PURE__ */ React.createElement("div", { key: r.id, style: { display: "flex", alignItems: "center", gap: 6, marginTop: 4, color: paper } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trophy, size: 11, color: gold }), " ", r.notes || r.activityType, " \xB7 ", r.raceDate)), /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginTop: 6, fontSize: 10.5 } }, "click to select \xB7 shift-click: range \xB7 ctrl/\u2318-click: add/drop week"));
  }
  function DesignerWeekTick({ x, y, payload, index, step, raceWeeks, selWeekSet }) {
    const wk = payload.value;
    const inSel = selWeekSet.has(wk);
    const showDate = index % step === 0;
    return /* @__PURE__ */ React.createElement("g", { transform: `translate(${x},${y})` }, showDate && /* @__PURE__ */ React.createElement("text", { dy: 12, textAnchor: "middle", fill: inSel ? paper : dim, fontSize: 11, fontFamily: mono, fontWeight: inSel ? 700 : 400 }, fmtWeekKey(wk)), raceWeeks.has(wk) && /* @__PURE__ */ React.createElement("text", { dy: 26, textAnchor: "middle", fontSize: 11 }, "\u{1F3C6}"));
  }
  function ChipToggle({ on, onClick, children, color, title }) {
    return /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        onClick,
        title,
        "aria-pressed": on,
        style: {
          padding: "5px 9px",
          borderRadius: 4,
          fontSize: 11.5,
          fontWeight: 600,
          cursor: "pointer",
          border: `1px solid ${on ? color || cyan : line}`,
          background: on ? panel2 : "transparent",
          color: on ? paper : dim,
          display: "inline-flex",
          alignItems: "center",
          gap: 5,
          opacity: on ? 1 : 0.7
        }
      },
      children
    );
  }
  function WeekStartToggle({ weekStart, setProfile }) {
    return /* @__PURE__ */ React.createElement("div", { role: "radiogroup", "aria-label": "Week starts on", title: "Week starts on", style: { display: "flex", alignItems: "center", gap: 4 } }, /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11, color: dim, marginRight: 2 } }, "Week starts"), [[0, "Sun"], [1, "Mon"]].map(([v, label]) => /* @__PURE__ */ React.createElement(
      "button",
      {
        key: v,
        role: "radio",
        "aria-checked": weekStart === v,
        className: `subtab ${weekStart === v ? "active" : ""}`,
        onClick: () => setProfile((p) => ({ ...p, weekStart: v })),
        style: { padding: "6px 9px", fontSize: 12 }
      },
      label
    )));
  }
  const defaultSportScale = () => Object.fromEntries(ACTIVITY_TYPES.map((t) => [t, "100"]));
  const defaultSportProgress = () => Object.fromEntries(ACTIVITY_TYPES.map((t) => [t, ""]));
  function parseSportPct(map, fallback) {
    return Object.fromEntries(ACTIVITY_TYPES.map((t) => {
      const v = parseFloat(map[t]);
      return [t, isNaN(v) ? fallback : v];
    }));
  }
  function SportScaleFields({
    scale,
    setScale,
    progress = null,
    setProgress = null,
    overallProgress = "0",
    progressWord = "repeat",
    srcBySport,
    afterBySport,
    lastBySport = null,
    reps = 1,
    lastLabel = null,
    onReset
  }) {
    const inp = { padding: "6px 8px", fontSize: 13 };
    return /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12, paddingLeft: 22 } }, ACTIVITY_TYPES.map((t) => /* @__PURE__ */ React.createElement("div", { key: t, style: { opacity: srcBySport[t] > 0 ? 1 : 0.5 } }, /* @__PURE__ */ React.createElement("span", { className: "fieldlabel", style: { display: "flex", alignItems: "center", gap: 5 } }, /* @__PURE__ */ React.createElement("span", { style: { width: 9, height: 9, borderRadius: 2, background: ACTIVITY_COLORS[t], display: "inline-block" } }), t), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 4 } }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "number",
        min: "0",
        step: "5",
        value: scale[t],
        "aria-label": `${t} scale %`,
        title: "Scale %",
        onChange: (e) => {
          const v = e.target.value;
          setScale((m) => ({ ...m, [t]: v }));
        },
        style: { ...inp, width: 70 }
      }
    ), setProgress && /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "number",
        step: "1",
        value: progress[t],
        "aria-label": `${t} +% per ${progressWord}`,
        title: `+% per ${progressWord} (blank = overall, ${overallProgress || 0}%)`,
        placeholder: `+${overallProgress || 0}`,
        onChange: (e) => {
          const v = e.target.value;
          setProgress((m) => ({ ...m, [t]: v }));
        },
        style: { ...inp, width: 62 }
      }
    )), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 9.5, color: dim, marginTop: 2 } }, setProgress ? `scale % \xB7 +%/${progressWord}` : "scale %"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 10.5, color: dim, fontFamily: mono, marginTop: 2 } }, srcBySport[t] > 0 ? /* @__PURE__ */ React.createElement(React.Fragment, null, fmtHours(srcBySport[t]), " \u2192 ", fmtHours(afterBySport[t]), lastBySport && (lastLabel || reps > 1) ? /* @__PURE__ */ React.createElement(React.Fragment, null, " \u2026 ", lastLabel || `#${reps}`, " ", fmtHours(lastBySport[t])) : null) : "none selected"))), /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn-ghost", onClick: onReset, style: { alignSelf: "center", padding: "6px 10px", fontSize: 12 } }, "Reset"));
  }
  const PHASE_TICK = { lead: "L", build: "B", recovery: "R", peak: "P", taper: "T" };
  const BLOCK_PHASE_LABELS = { build: "build week", recovery: "recovery week", cycle: "base-cycle week", lead: "lead-in" };
  function PlanPreviewTooltip({ active, payload }) {
    if (!active || !payload || !payload.length) return null;
    const row = payload[0].payload;
    return /* @__PURE__ */ React.createElement("div", { style: { background: panel2, border: `1px solid ${line}`, borderRadius: 4, padding: "10px 12px", fontFamily: mono, fontSize: 12, color: paper } }, /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginBottom: 6 } }, row.label, " \xB7 week of ", fmtWeekKey(row.wk, true)), ACTIVITY_TYPES.filter((t) => row[t] > 0).map((t) => /* @__PURE__ */ React.createElement("div", { key: t, style: { display: "flex", alignItems: "center", gap: 8, justifyContent: "space-between" } }, /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 6 } }, /* @__PURE__ */ React.createElement("span", { style: { width: 9, height: 9, borderRadius: 2, background: ACTIVITY_COLORS[t], display: "inline-block" } }), t), /* @__PURE__ */ React.createElement("span", null, fmtHours(row[t] * 60)))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "space-between", gap: 16, marginTop: 4, paddingTop: 4, borderTop: `1px solid ${line}` } }, /* @__PURE__ */ React.createElement("span", null, "Total"), /* @__PURE__ */ React.createElement("span", null, fmtHours(row.total * 60))));
  }
  function PlanPreviewTick({ x, y, payload, rows }) {
    const row = rows.find((r) => r.wk === payload.value);
    if (!row) return null;
    const race = row.phase === "taper" && row.last;
    return /* @__PURE__ */ React.createElement("g", { transform: `translate(${x},${y})` }, /* @__PURE__ */ React.createElement("text", { dy: 12, textAnchor: "middle", fill: row.phase === "peak" ? paper : dim, fontSize: 10.5, fontFamily: mono, fontWeight: row.phase === "peak" ? 700 : 400 }, race ? "\u{1F3C6}" : row.tick || PHASE_TICK[row.phase]));
  }
  function PlanPreviewChart({ rows }) {
    return /* @__PURE__ */ React.createElement("div", { style: { width: "100%", height: 170 } }, /* @__PURE__ */ React.createElement(ResponsiveContainer, { width: "100%", height: "100%" }, /* @__PURE__ */ React.createElement(ComposedChart, { data: rows, margin: { top: 6, right: 4, left: -22, bottom: 0 }, barCategoryGap: "14%" }, /* @__PURE__ */ React.createElement(CartesianGrid, { stroke: line, vertical: false }), /* @__PURE__ */ React.createElement(XAxis, { dataKey: "wk", interval: 0, axisLine: { stroke: line }, tickLine: false, tick: /* @__PURE__ */ React.createElement(PlanPreviewTick, { rows }) }), /* @__PURE__ */ React.createElement(YAxis, { tick: { fill: dim, fontSize: 10.5, fontFamily: mono }, axisLine: false, tickLine: false, unit: "h", allowDecimals: false }), /* @__PURE__ */ React.createElement(Tooltip, { content: floatingTooltip(/* @__PURE__ */ React.createElement(PlanPreviewTooltip, null)), cursor: { fill: "rgba(127,127,127,0.12)" } }), ACTIVITY_TYPES.map((t) => /* @__PURE__ */ React.createElement(Bar, { key: t, dataKey: t, stackId: "vol", fill: ACTIVITY_COLORS[t], stroke: panel, strokeWidth: 1, isAnimationActive: false })))));
  }
  function PlanFinishFields({ quant, setQuant, quantMode, setQuantMode, cap, setCap, dayLimits, replace, setReplace, replaceNote, smallInp }) {
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 14, flexWrap: "wrap", alignItems: "end", marginBottom: 10 } }, /* @__PURE__ */ React.createElement(Field, { label: "Quantize" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: quant, onChange: (e) => setQuant(parseInt(e.target.value)), style: { ...smallInp, width: 95 } }, DESIGNER_QUANT_STEPS.map((q) => /* @__PURE__ */ React.createElement("option", { key: q, value: q }, q ? `${q} min` : "off")))), quant > 0 && /* @__PURE__ */ React.createElement(Field, { label: "Rounding" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: quantMode, onChange: (e) => setQuantMode(e.target.value), style: { ...smallInp, width: 100 } }, /* @__PURE__ */ React.createElement("option", { value: "nearest" }, "nearest"), /* @__PURE__ */ React.createElement("option", { value: "up" }, "up"), /* @__PURE__ */ React.createElement("option", { value: "down" }, "down")))), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: dayLimits ? "pointer" : "default", marginBottom: 8, opacity: dayLimits ? 1 : 0.55 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: cap && !!dayLimits, disabled: !dayLimits, onChange: (e) => setCap(e.target.checked) }), "Cap each day at its day limit", !dayLimits ? " (none set \u2014 see Day limits)" : ""), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer", marginBottom: 10 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: replace, onChange: (e) => setReplace(e.target.checked) }), replaceNote));
  }
  function defaultProgressKeys(occs) {
    const best = {};
    for (const o of occs) {
      const t = normalizeActivityType(o.activityType);
      if (!["Run", "Ride", "Swim"].includes(t)) continue;
      if (!best[t] || o.durationMin > best[t].durationMin) best[t] = o;
    }
    return new Set(Object.values(best).map((o) => o.key));
  }
  function RaceBuildTemplate({ mode, base, baseWeeks, schedule, races, ws, thisWeek, dayLimits, commit, onShowRange, isActual, smallInp }) {
    var _a;
    const isCycle = mode === "cycle";
    const [start, setStart] = useState("");
    const [raceId, setRaceId] = useState("");
    const [up, setUp] = useState("3");
    const [down, setDown] = useState("1");
    const [peakSrcSel, setPeakSrcSel] = useState("");
    const [downSel, setDownSel] = useState(null);
    const [taperN, setTaperN] = useState("3");
    const [buildPct, setBuildPct] = useState("10");
    const [growthPct, setGrowthPct] = useState("5");
    const [downPct, setDownPct] = useState("65");
    const [peakPct, setPeakPct] = useState("100");
    const [raceWeekPct, setRaceWeekPct] = useState("50");
    const [perSport, setPerSport] = useState(false);
    const [sportScale, setSportScale] = useState(defaultSportScale);
    const [sportGrowth, setSportGrowth] = useState(defaultSportProgress);
    const [progressSel, setProgressSel] = useState(null);
    const [quant, setQuant] = useState(5);
    const [quantMode, setQuantMode] = useState("nearest");
    const [cap, setCap] = useState(true);
    const [replace, setReplace] = useState(true);
    const baseSig = base.map((o) => o.key).join("|");
    useEffect(() => {
      setProgressSel(null);
      setPeakSrcSel("");
      setDownSel(null);
    }, [baseSig]);
    const progressKeys = isCycle ? /* @__PURE__ */ new Set() : progressSel || defaultProgressKeys(base);
    const toggleProgress = (key) => setProgressSel(() => {
      const n = new Set(progressKeys);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
    const baseIndex = new Map(baseWeeks.map((wk, i) => [wk, i]));
    const weekOf = (o) => baseIndex.get(weekStartKey(o.date, ws));
    const dayOf = (o) => daysBetweenKeys(weekStartKey(o.date, ws), o.date);
    const baseWeekMin = baseWeeks.map((_, i) => sumMinutes(base.filter((o) => weekOf(o) === i)));
    const maxWeekMin = Math.max(0, ...baseWeekMin);
    const autoDown = new Set(isCycle && baseWeeks.length > 1 ? baseWeekMin.map((m, i) => m < 0.8 * maxWeekMin ? i : -1).filter((i) => i >= 0) : []);
    const downSet = isCycle ? downSel || autoDown : /* @__PURE__ */ new Set();
    const toggleDown = (i) => setDownSel(() => {
      const n = new Set(downSet);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
    const cycleOrder = baseCycleOrder(baseWeeks.length, downSet);
    const buildIdx = baseWeekMin.map((_, i) => i).filter((i) => !downSet.has(i));
    const biggest = (buildIdx.length ? buildIdx : baseWeekMin.map((_, i) => i)).reduce((b, i) => baseWeekMin[i] > baseWeekMin[b] ? i : b, (_a = buildIdx[0]) != null ? _a : 0);
    const peakSrc = peakSrcSel !== "" && parseInt(peakSrcSel) < baseWeeks.length ? parseInt(peakSrcSel) : Math.max(0, biggest);
    const num = (v, d, min = -Infinity, max = Infinity) => {
      const n = parseFloat(v);
      return isNaN(n) ? d : Math.min(max, Math.max(min, n));
    };
    const X = Math.round(num(up, 3, 1, 12)), Y = Math.round(num(down, 1, 0, 4)), N = Math.round(num(taperN, 3, 1, 8));
    const cycleLen = isCycle ? baseWeeks.length : X + Y;
    const nextWeek = shiftDateKey(thisWeek, 7);
    const lastBase = baseWeeks[baseWeeks.length - 1];
    const afterBase = lastBase ? shiftDateKey(lastBase, 7) : nextWeek;
    const startWeek = start ? weekStartKey(start, ws) : afterBase > nextWeek ? afterBase : nextWeek;
    const layoutFor = (raceDate) => isCycle ? baseCycleWeeks({ startWeek, raceDate, weekStart: ws, cycleLen, order: cycleOrder, downSet, peakSrc, taperWeeks: N }) : periodizedWeeks({ startWeek, raceDate, weekStart: ws, up: X, down: Y, taperWeeks: N });
    const upcoming = races.filter((r) => r.raceDate > startWeek).sort((a, b) => a.raceDate < b.raceDate ? -1 : 1);
    const race = upcoming.find((r) => r.id === raceId) || upcoming.find((r) => !!layoutFor(r.raceDate)) || upcoming[0] || null;
    const layout = race ? layoutFor(race.raceDate) : null;
    const dayBeforeRace = race ? shiftDateKey(race.raceDate, -1) : null;
    const overlaps = !!(race && baseWeeks.some((wk) => wk >= startWeek && wk <= race.raceDate));
    const raw = layout && baseWeeks.length ? raceBuildPlan(base, {
      weeks: layout.weeks,
      weekOf,
      dayOf,
      raceDate: race.raceDate,
      progressKeys,
      buildPct: num(buildPct, 10),
      growthPct: num(growthPct, 0),
      downPct: num(downPct, 65, 0),
      peakPct: num(peakPct, 100, 0),
      raceWeekPct: num(raceWeekPct, 50, 0),
      typeScalePct: perSport ? parseSportPct(sportScale, 100) : null,
      typeGrowthPct: perSport ? parseSportPct(sportGrowth, null) : null
    }) : [];
    const plan = finishPlan(raw, { quantStep: quant, quantMode, dayLimits: cap ? dayLimits : null });
    const cappedCount = plan.filter((p) => p.capped).length;
    const rows = layout ? layout.weeks.map((w, i) => {
      const row = { wk: w.wk, label: w.label, phase: w.phase, tick: w.tick, last: i === layout.weeks.length - 1, total: 0 };
      for (const t of ACTIVITY_TYPES) row[t] = 0;
      for (const p of plan) {
        if (p.rep !== i) continue;
        const t = normalizeActivityType(p.occ.activityType);
        row[t] += p.durationMin / 60;
        row.total += p.durationMin / 60;
      }
      for (const t of ACTIVITY_TYPES) row[t] = Math.round(row[t] * 100) / 100;
      return row;
    }) : [];
    const existing = race ? expandPlannedOccurrences(schedule, startWeek, dayBeforeRace) : [];
    const baseMin = sumMinutes(base);
    const peakRow = rows.find((r) => r.phase === "peak");
    const srcBySport = Object.fromEntries(ACTIVITY_TYPES.map((t) => [t, sumMinutes(base.filter((o) => normalizeActivityType(o.activityType) === t))]));
    const firstCycle = rows.filter((r) => r.phase !== "lead").slice(0, isCycle ? cycleLen : 1);
    const afterBySport = Object.fromEntries(ACTIVITY_TYPES.map((t) => [t, firstCycle.reduce((s, r) => s + r[t], 0) * 60]));
    const peakBySport = Object.fromEntries(ACTIVITY_TYPES.map((t) => [t, (peakRow ? peakRow[t] : 0) * 60]));
    const raceName = race ? race.notes || `${race.activityType} race` : "";
    const cycleDesc = isCycle ? `${cycleLen}-week` : `${X}:${Y}`;
    function apply() {
      if (!plan.length || overlaps) return;
      const planId = newBlockPlanId();
      const slotOf = new Map(base.map((o, i) => [o, i]));
      const tagged = plan.map((p) => ({ ...p, block: blockTagFor(layout.weeks[p.rep], planId, slotOf.get(p.occ), quant, cycleLen) }));
      const next = designerCopy(schedule, tagged, startWeek, dayBeforeRace, replace);
      commit(next, `${isCycle ? "Base-cycle" : "Periodized"} build \u2192 ${raceName}: ${layout.weeks.length} weeks (${layout.lead ? `${layout.lead} lead-in, ` : ""}${layout.cycles}\xD7 ${cycleDesc}${isCycle ? " cycle" : ""}${layout.truncate ? " (the last without its recovery)" : ""}, recovery + peak, ${N}-week taper), ${plan.length} sessions${replace && existing.length ? `, replaced ${existing.length}` : ""}${cappedCount ? `, ${cappedCount} capped at day limits` : ""}${isActual ? " \u2014 switch the chart to Planned to see them" : ""}`);
      onShowRange(startWeek, layout.raceWeek);
    }
    if (!races.length) return /* @__PURE__ */ React.createElement(Banner, { kind: "info" }, "Add a race first (Schedule \u2192 + on the race day): this template builds toward it.");
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 14, flexWrap: "wrap", alignItems: "end", marginBottom: 12 } }, /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 150px" } }, /* @__PURE__ */ React.createElement(Field, { label: "Start week of" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "date", value: startWeek, onChange: (e) => setStart(e.target.value) }))), /* @__PURE__ */ React.createElement("div", { style: { flex: "2 1 200px" } }, /* @__PURE__ */ React.createElement(Field, { label: "Build toward" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: race ? race.id : "", onChange: (e) => setRaceId(e.target.value) }, !upcoming.length && /* @__PURE__ */ React.createElement("option", { value: "" }, "No race after the start week"), upcoming.map((r) => /* @__PURE__ */ React.createElement("option", { key: r.id, value: r.id }, "\u{1F3C6} ", r.notes || `${r.activityType} race`, " \xB7 ", r.raceDate)))))), isCycle && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 10, alignItems: "center" } }, /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11, color: dim, marginRight: 4 } }, "Base cycle (click to mark recovery weeks):"), baseWeeks.map((wk, i) => /* @__PURE__ */ React.createElement(
      ChipToggle,
      {
        key: wk,
        on: downSet.has(i),
        color: lavender,
        onClick: () => toggleDown(i),
        title: `Week of ${fmtWeekKey(wk, true)} \u2014 ${downSet.has(i) ? "recovery week (click: build week)" : "build week (click: recovery week)"}${i === peakSrc ? " \xB7 peak is built from this week" : ""}`
      },
      /* @__PURE__ */ React.createElement("span", { style: { fontFamily: mono } }, i + 1, " \xB7 ", fmtWeekKey(wk), " \xB7 ", fmtHours(baseWeekMin[i])),
      /* @__PURE__ */ React.createElement("span", { style: { color: downSet.has(i) ? lavender : dim } }, downSet.has(i) ? "recovery" : "build"),
      i === peakSrc && /* @__PURE__ */ React.createElement("span", { style: { color: cyan } }, "\xB7 peak")
    )), downSel && /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn-ghost", onClick: () => setDownSel(null), style: { padding: "4px 8px", fontSize: 11.5 } }, "Auto"), /* @__PURE__ */ React.createElement("div", { style: { flexBasis: "100%", fontSize: 11.5, color: dim, marginTop: 2 } }, "Runs as ", cycleOrder.map((i) => downSet.has(i) ? "R" : `${i + 1}`).join(" \u2192 "), cycleOrder[0] !== 0 ? " \u2014 rotated so each cycle ends with its recovery" : "", !downSel ? " \xB7 recovery weeks auto-picked (under 80% of the biggest week)" : "", ".")), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end", marginBottom: 12 } }, !isCycle && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(Field, { label: "Build wks" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "1", max: "12", value: up, onChange: (e) => setUp(e.target.value), style: { ...smallInp, width: 62 } })), /* @__PURE__ */ React.createElement(Field, { label: "Recovery wks" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", max: "4", value: down, onChange: (e) => setDown(e.target.value), style: { ...smallInp, width: 62 } })), /* @__PURE__ */ React.createElement(Field, { label: "+% / build wk" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", step: "1", value: buildPct, onChange: (e) => setBuildPct(e.target.value), style: { ...smallInp, width: 70 } }))), /* @__PURE__ */ React.createElement(Field, { label: "+% / cycle" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", step: "1", value: growthPct, onChange: (e) => setGrowthPct(e.target.value), style: { ...smallInp, width: 70 } })), (!isCycle || !downSet.size) && /* @__PURE__ */ React.createElement(Field, { label: "Recovery %" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", step: "5", value: downPct, onChange: (e) => setDownPct(e.target.value), style: { ...smallInp, width: 70 } })), isCycle && /* @__PURE__ */ React.createElement(Field, { label: "Peak from" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: peakSrc, onChange: (e) => setPeakSrcSel(e.target.value), style: { ...smallInp, width: 180 } }, baseWeeks.map((wk, i) => /* @__PURE__ */ React.createElement("option", { key: wk, value: i }, "week ", i + 1, i === biggest ? " (biggest)" : downSet.has(i) ? " (recovery)" : "")))), /* @__PURE__ */ React.createElement(Field, { label: "Peak %" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", step: "5", value: peakPct, onChange: (e) => setPeakPct(e.target.value), style: { ...smallInp, width: 70 } })), /* @__PURE__ */ React.createElement(Field, { label: "Taper wks" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "1", max: "8", value: taperN, onChange: (e) => setTaperN(e.target.value), style: { ...smallInp, width: 62 } })), /* @__PURE__ */ React.createElement(Field, { label: "Race wk %" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", step: "5", value: raceWeekPct, onChange: (e) => setRaceWeekPct(e.target.value), style: { ...smallInp, width: 70 } }))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginBottom: 10, lineHeight: 1.5 } }, isCycle ? /* @__PURE__ */ React.createElement(React.Fragment, null, "The selected weeks are repeated as one cycle, in order (rotated so the recovery weeks come last), with every session growing ", /* @__PURE__ */ React.createElement("b", null, "+% / cycle"), " each time round; recovery weeks keep their designed share. Then a 2-week peak block: a recovery week (", downSet.size ? "the cycle's recovery week at the last cycle's level \u2014 it stands in for the last cycle's own recovery" : /* @__PURE__ */ React.createElement(React.Fragment, null, "base week ", /* @__PURE__ */ React.createElement("b", null, "Peak from"), " at ", /* @__PURE__ */ React.createElement("b", null, "Recovery %"), " of the last cycle's level"), "), then the peak week, base week ", /* @__PURE__ */ React.createElement("b", null, "Peak from"), " at ", /* @__PURE__ */ React.createElement("b", null, "Peak %"), " of the next cycle's level. The taper steps down from the peak to ", /* @__PURE__ */ React.createElement("b", null, "Race wk %"), " in race week (nothing is placed on or after race day). Weeks left over that don't make a whole cycle come first: the cycle's last weeks, unscaled.") : /* @__PURE__ */ React.createElement(React.Fragment, null, "Every session grows ", /* @__PURE__ */ React.createElement("b", null, "+% / cycle"), "; the ticked sessions below also grow ", /* @__PURE__ */ React.createElement("b", null, "+% / build wk"), " within each cycle's build weeks. Recovery weeks run at ", /* @__PURE__ */ React.createElement("b", null, "Recovery %"), " of their cycle's base. Then a 2-week peak block: a recovery week at ", /* @__PURE__ */ React.createElement("b", null, "Recovery %"), " of the last cycle (in place of that cycle's own recovery), then the peak week at ", /* @__PURE__ */ React.createElement("b", null, "Peak %"), " of what the next build would be. The taper steps down from the peak to ", /* @__PURE__ */ React.createElement("b", null, "Race wk %"), " in race week (nothing is placed on or after race day). Weeks left over that don't make a whole cycle come first, at the base week's level.")), !isCycle && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("span", { className: "fieldlabel" }, "Sessions that build within a cycle"), /* @__PURE__ */ React.createElement("div", { style: { border: `1px solid ${line}`, borderRadius: 5, marginBottom: 10 } }, base.map((o) => /* @__PURE__ */ React.createElement("label", { key: o.key, style: { display: "flex", alignItems: "center", gap: 8, padding: "5px 10px", fontSize: 12, borderBottom: `1px solid ${line}`, cursor: "pointer" } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: progressKeys.has(o.key), onChange: () => toggleProgress(o.key) }), /* @__PURE__ */ React.createElement("span", { style: { fontFamily: mono, color: dim, minWidth: 34 } }, WEEKDAY_LABELS[weekdayOfKey(o.date)]), /* @__PURE__ */ React.createElement("span", { style: { width: 9, height: 9, borderRadius: 2, background: ACTIVITY_COLORS[o.activityType] || dim, display: "inline-block", flexShrink: 0 } }), /* @__PURE__ */ React.createElement("span", { style: { fontWeight: 600 } }, o.activityType, " Z", o.zone, " \xB7 ", o.durationMin, "m"), /* @__PURE__ */ React.createElement("span", { style: { color: dim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, minWidth: 0 } }, o.notes))))), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer", marginBottom: 10 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: perSport, onChange: (e) => setPerSport(e.target.checked) }), "Per sport (scale the base ", isCycle ? "cycle" : "week", "; +% / cycle replaces the overall one when filled in)"), perSport && /* @__PURE__ */ React.createElement(
      SportScaleFields,
      {
        scale: sportScale,
        setScale: setSportScale,
        progress: sportGrowth,
        setProgress: setSportGrowth,
        overallProgress: growthPct,
        progressWord: "cycle",
        srcBySport,
        afterBySport,
        lastBySport: peakBySport,
        lastLabel: isCycle ? "peak wk" : "peak",
        onReset: () => {
          setSportScale(defaultSportScale());
          setSportGrowth(defaultSportProgress());
        }
      }
    ), /* @__PURE__ */ React.createElement(
      PlanFinishFields,
      {
        quant,
        setQuant,
        quantMode,
        setQuantMode,
        cap,
        setCap,
        dayLimits,
        replace,
        setReplace,
        smallInp,
        replaceNote: `Replace planned sessions from the start week to the day before the race (${existing.length} there now; races are kept)`
      }
    ), !race ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, "No race after ", fmtWeekKey(startWeek, true), " \u2014 pick an earlier start week.") : !layout ? /* @__PURE__ */ React.createElement(Banner, { kind: "warning" }, raceName, " is too close: the 2-week peak block and a ", N, "-week taper need the start to be on or before ", fmtWeekKey(shiftDateKey(weekStartKey(race.raceDate, ws), -7 * (N + 1)), true), ".") : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: dim, marginBottom: 6, lineHeight: 1.6 } }, fmtWeekKey(startWeek, true), " \u2192 \u{1F3C6} ", raceName, " (", race.raceDate, "): ", layout.weeks.length, " weeks \xB7", " ", layout.lead ? `${layout.lead} lead-in \xB7 ` : "", layout.cycles, " \xD7 ", cycleDesc, " cycle", layout.cycles === 1 ? "" : "s", layout.truncate ? " (the last without its recovery)" : "", " \xB7 recovery + peak \xB7 ", N, "-week taper.", layout.cycles === 0 && /* @__PURE__ */ React.createElement("div", { style: { color: amber } }, "Not enough weeks for a whole cycle before the peak \u2014 start earlier", isCycle ? " or use a shorter base cycle" : "", "."), /* @__PURE__ */ React.createElement("div", { style: { fontFamily: mono, color: paper } }, "base ", fmtHours(isCycle ? baseMin / cycleLen : baseMin), isCycle ? "/wk" : "", " \xB7 peak ", peakRow ? fmtHours(peakRow.total * 60) : "\u2014", " \xB7 race week ", fmtHours(rows[rows.length - 1].total * 60)), cappedCount > 0 && /* @__PURE__ */ React.createElement("div", null, cappedCount, " session", cappedCount === 1 ? "" : "s", " capped at day limits."), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 10.5 } }, isCycle ? `1\u2013${cycleLen} base-cycle build week \xB7 R recovery` : "L lead-in \xB7 B build \xB7 R recovery", " \xB7 P peak \xB7 T taper")), /* @__PURE__ */ React.createElement(PlanPreviewChart, { rows }), overlaps && /* @__PURE__ */ React.createElement(Banner, { kind: "warning" }, "The base ", isCycle ? "cycle is" : "week is", " inside the block being built \u2014 pick a start week after ", fmtWeekKey(lastBase, true), "."), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", disabled: overlaps || !plan.length, onClick: apply, style: { marginTop: 10 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.copy, size: 13, color: ink }), " Build ", plan.length, " session", plan.length === 1 ? "" : "s")));
  }
  const DESIGNER_TEMPLATES = [
    {
      id: "periodized",
      label: "Base week \u2192 build cycles \u2192 recovery + peak \u2192 taper",
      weeks: "one",
      Component: RaceBuildTemplate,
      props: { mode: "week" },
      blurb: "Repeating build/recovery cycles made from one base week (the selected week), growing over time, then a 2-week peak block (a recovery week, then the peak week) and a taper into a race."
    },
    {
      id: "base-cycle",
      label: "Base cycle \u2192 repeat & grow \u2192 recovery + peak \u2192 taper",
      weeks: "many",
      Component: RaceBuildTemplate,
      props: { mode: "cycle" },
      blurb: "Select a whole cycle you've already designed (e.g. 3 build weeks + 1 recovery week). It's repeated up to a race, growing each time round, then a 2-week peak block (a recovery week, then the peak week) and a taper."
    }
  ];
  function TemplatesPanel({ selected, selWeeks, needSel, ...rest }) {
    const [tplId, setTplId] = useState(DESIGNER_TEMPLATES[0].id);
    const tpl = DESIGNER_TEMPLATES.find((t) => t.id === tplId) || DESIGNER_TEMPLATES[0];
    const Tpl = tpl.Component;
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, alignItems: "end", flexWrap: "wrap", marginBottom: 8 } }, /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 220px" } }, /* @__PURE__ */ React.createElement(Field, { label: "Template" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: tpl.id, onChange: (e) => setTplId(e.target.value) }, DESIGNER_TEMPLATES.map((t) => /* @__PURE__ */ React.createElement("option", { key: t.id, value: t.id }, t.label)))))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 12, lineHeight: 1.5 } }, tpl.blurb), needSel ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, needSel) : tpl.weeks === "one" && selWeeks.length !== 1 ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, "Select a single week as the base week (it's ", selWeeks.length, " weeks now).") : /* @__PURE__ */ React.createElement(Tpl, { key: tpl.id, ...tpl.props, base: selected, baseWeeks: selWeeks, ...rest }));
  }
  function TrainingDesignerTab({
    schedule,
    onReplaceSchedule,
    onAdd,
    onUpdate,
    onDelete,
    stravaData,
    intervalsData,
    matchOverrides,
    onSetMatchOverride,
    kcalOverrides,
    onSetKcalOverride,
    profile,
    setProfile,
    weightLog,
    matchedKcalRates,
    rtCal = null
  }) {
    const todayKey = toLocalISODate(/* @__PURE__ */ new Date());
    const ws = getWeekStart(profile);
    const thisWeek = weekStartKey(todayKey, ws);
    const [source, setSource] = useState("planned");
    const [chartWeeks, setChartWeeks] = useState(16);
    const [chartAnchor, setChartFrom] = useState(() => shiftDateKey(todayKey, -7 * 8));
    const chartFrom = weekStartKey(chartAnchor, ws);
    const [sel, setSel] = useState(null);
    const [typeFilter, setTypeFilter] = useState(() => new Set(ACTIVITY_TYPES));
    const [zoneFilter, setZoneFilter] = useState(() => /* @__PURE__ */ new Set([1, 2, 3, 4, 5]));
    const [dayFilter, setDayFilter] = useState(() => /* @__PURE__ */ new Set([0, 1, 2, 3, 4, 5, 6]));
    const [minDur, setMinDur] = useState("");
    const [maxDur, setMaxDur] = useState("");
    const [excluded, setExcluded] = useState(() => /* @__PURE__ */ new Set());
    const [op, setOp] = useState("adjust");
    const [scalePct, setScalePct] = useState("100");
    const [quantStep, setQuantStep] = useState(0);
    const [quantMode, setQuantMode] = useState("nearest");
    const [adjPerSport, setAdjPerSport] = useState(false);
    const [adjSportScale, setAdjSportScale] = useState(defaultSportScale);
    const [adjustCap, setAdjustCap] = useState(true);
    const [capScope, setCapScope] = useState("plan");
    const [copyTarget, setCopyTarget] = useState("");
    const [copyReps, setCopyReps] = useState("1");
    const [copyScale, setCopyScale] = useState("100");
    const [copyPerSport, setCopyPerSport] = useState(false);
    const [copySportScale, setCopySportScale] = useState(defaultSportScale);
    const [copySportProgress, setCopySportProgress] = useState(defaultSportProgress);
    const [copyCap, setCopyCap] = useState(true);
    const [copyProgress, setCopyProgress] = useState("0");
    const [copyQuant, setCopyQuant] = useState(0);
    const [copyQuantMode, setCopyQuantMode] = useState("nearest");
    const [copyReplace, setCopyReplace] = useState(false);
    const [undo, setUndo] = useState(null);
    const [notice, setNotice] = useState(null);
    const [repeatForm, setRepeatForm] = useState(null);
    const [confirmDel, setConfirmDel] = useState(false);
    useEffect(() => {
      setSel(null);
      setExcluded(/* @__PURE__ */ new Set());
    }, [ws]);
    const activityLibrary = useMemo(
      () => getActivityLibrary(stravaData, intervalsData, kcalOverrides),
      [stravaData, intervalsData, kcalOverrides]
    );
    const chartTo = shiftDateKey(chartFrom, chartWeeks * 7 - 1);
    const occsFor = (from, to) => source === "planned" ? expandPlannedOccurrences(schedule, from, to) : actualOccurrences(activityLibrary, from, to);
    const races = useMemo(() => getRaces(schedule), [schedule]);
    const weekBlocks = useMemo(() => blockWeekMap(schedule, ws), [schedule, ws]);
    const weeks = useMemo(() => {
      const rows = [];
      for (let i = 0; i < chartWeeks; i++) {
        const wk = shiftDateKey(chartFrom, i * 7);
        const row = { wk, total: 0, count: 0, races: [] };
        for (const t of ACTIVITY_TYPES) row[t] = 0;
        rows.push(row);
      }
      for (const o of occsFor(chartFrom, chartTo)) {
        const row = rows[Math.floor(daysBetweenKeys(chartFrom, o.date) / 7)];
        if (!row) continue;
        const t = ACTIVITY_TYPES.includes(o.activityType) ? o.activityType : "Other";
        row[t] += o.durationMin / 60;
        row.total += o.durationMin / 60;
        row.count += 1;
      }
      for (const r of races) {
        if (r.raceDate < chartFrom || r.raceDate > chartTo) continue;
        rows[Math.floor(daysBetweenKeys(chartFrom, r.raceDate) / 7)].races.push(r);
      }
      for (const row of rows) {
        for (const t of ACTIVITY_TYPES) row[t] = Math.round(row[t] * 100) / 100;
        if (source === "planned") row.block = weekBlocks.get(row.wk) || null;
      }
      return rows;
    }, [schedule, activityLibrary, source, chartFrom, chartWeeks, weekBlocks]);
    const raceWeeks = useMemo(() => new Set(weeks.filter((w) => w.races.length).map((w) => w.wk)), [weeks]);
    const typeTotals = useMemo(() => {
      const out = {};
      for (const t of ACTIVITY_TYPES) out[t] = weeks.reduce((s, w) => s + w[t], 0);
      return out;
    }, [weeks]);
    const ranges = sel ? sel.ranges : [];
    const selFrom = sel ? ranges[0].from : null;
    const selTo = sel ? ranges[ranges.length - 1].to : null;
    const selWeeks = useMemo(() => {
      const out = [];
      for (const r of ranges) {
        for (let wk = weekStartKey(r.from, ws); wk <= r.to; wk = shiftDateKey(wk, 7)) if (out[out.length - 1] !== wk) out.push(wk);
      }
      return out;
    }, [sel, ws]);
    const selWeekSet = useMemo(() => new Set(selWeeks), [selWeeks]);
    const isMultiRange = ranges.length > 1;
    const rangeOccs = useMemo(() => ranges.flatMap((r) => occsFor(r.from, r.to)), [sel, schedule, activityLibrary, source]);
    const minD = parseFloat(minDur), maxD = parseFloat(maxDur);
    const passesFilter = (o) => typeFilter.has(ACTIVITY_TYPES.includes(o.activityType) ? o.activityType : "Other") && zoneFilter.has(o.zone) && dayFilter.has(weekdayOfKey(o.date)) && (isNaN(minD) || o.durationMin >= minD) && (isNaN(maxD) || o.durationMin <= maxD);
    const selected = rangeOccs.filter((o) => passesFilter(o) && !excluded.has(o.key));
    const selectedKeys = useMemo(() => new Set(selected.map((o) => o.key)), [selected]);
    const selectedMin = sumMinutes(selected);
    const isSingleWeek = !!sel && !isMultiRange && weekStartKey(selFrom, ws) === selFrom && daysBetweenKeys(selFrom, selTo) === 6;
    const filtersActive = typeFilter.size < ACTIVITY_TYPES.length || zoneFilter.size < 5 || dayFilter.size < 7 || !isNaN(minD) || !isNaN(maxD);
    function setSelection(next) {
      setSel(next);
      setExcluded(/* @__PURE__ */ new Set());
      setNotice(null);
    }
    const setRange = (from, to) => setSelection({ ranges: [{ from, to }] });
    function selectWeek(wk, mode) {
      const end = shiftDateKey(wk, 6);
      if (mode === "toggle" && sel) {
        const next = selWeekSet.has(wk) ? selWeeks.filter((w) => w !== wk) : [...selWeeks, wk];
        setSelection(next.length ? { ranges: weeksToRanges(next) } : null);
      } else if (mode === "extend" && sel) {
        setRange(wk < selFrom ? wk : selFrom, end > selTo ? end : selTo);
      } else if (isSingleWeek && selFrom === wk) {
        setSelection(null);
      } else {
        setRange(wk, end);
      }
    }
    function resetFilters() {
      setTypeFilter(new Set(ACTIVITY_TYPES));
      setZoneFilter(/* @__PURE__ */ new Set([1, 2, 3, 4, 5]));
      setDayFilter(/* @__PURE__ */ new Set([0, 1, 2, 3, 4, 5, 6]));
      setMinDur("");
      setMaxDur("");
      setExcluded(/* @__PURE__ */ new Set());
    }
    function changeSource(id) {
      setSource(id);
      setExcluded(/* @__PURE__ */ new Set());
      setNotice(null);
      if (id === "actual") {
        setCopyReplace(true);
        setOp("copy");
      }
    }
    const toggleIn = (setter, v) => setter((prev) => {
      const n = new Set(prev);
      if (n.has(v)) n.delete(v);
      else n.add(v);
      return n;
    });
    function commit(next, label, { track = true } = {}) {
      if (track) noteEdit();
      setUndo({ before: schedule, after: next, label });
      onReplaceSchedule(next);
      setNotice({ kind: "success", text: label });
    }
    const canUndo = !!undo && undo.after === schedule;
    function doUndo() {
      if (!canUndo) return;
      onReplaceSchedule(undo.before);
      setNotice({ kind: "success", text: `Undid: ${undo.label}` });
      setUndo(null);
    }
    const editBase = useRef(null);
    const [blockEdit, setBlockEdit] = useState(null);
    const [blockSync, setBlockSync] = useState(null);
    function noteEdit() {
      editBase.current = schedule;
    }
    const onAddTracked = (e) => {
      noteEdit();
      onAdd(e);
    };
    const onUpdateTracked = (id, e) => {
      noteEdit();
      onUpdate(id, e);
    };
    const onDeleteTracked = (id) => {
      noteEdit();
      onDelete(id);
    };
    useEffect(() => {
      const base = editBase.current;
      editBase.current = null;
      const hit = base ? findBlockEdit(base, schedule, ws) : null;
      setBlockEdit((cur) => {
        if (cur) {
          const again = findBlockEdit(cur.before, schedule, ws);
          if (again && again.plan === cur.plan && again.n === cur.n) return { ...cur, positions: again.positions };
          if (hit && hit.plan === cur.plan && hit.n === cur.n) return null;
        }
        if (!hit) return null;
        return planBlocks(schedule, hit.plan, ws).some((b) => b.n !== hit.n) ? { ...hit, before: base } : null;
      });
    }, [schedule]);
    useEffect(() => {
      setBlockEdit(null);
      setBlockSync(null);
    }, [ws]);
    const editBlocks = blockEdit ? planBlocks(schedule, blockEdit.plan, ws) : [];
    const blockHasWeek = (b, p) => p >= b.span[0] && p <= b.span[1];
    const blockSyncTargets = blockEdit ? editBlocks.filter((b) => b.n !== blockEdit.n && blockEdit.positions.some((p) => blockHasWeek(b, p))) : [];
    const blockIsPast = (b) => blockEdit.positions.every((p) => !blockHasWeek(b, p) || shiftDateKey(b.start, 7 * p) < thisWeek);
    const blockWeeksText = (positions) => `week${positions.length === 1 ? "" : "s"} ${positions.map((p) => p + 1).join(", ")}`;
    function openBlockSync() {
      setBlockSync({ targets: new Set(blockSyncTargets.filter((b) => !blockIsPast(b)).map((b) => b.n)), cap: !!dayLimits });
    }
    function applyBlockSync() {
      const targets = blockSyncTargets.filter((b) => blockSync.targets.has(b.n)).map((b) => b.n);
      if (!targets.length) return;
      const res = propagateBlockEdit(blockEdit.before, schedule, blockEdit, targets, { ws, dayLimits: blockSync.cap ? dayLimits : null });
      const sessions = res.targets.reduce((a, t) => a + t.sessions, 0);
      commit(res.schedule, `Gave ${targets.length} other block${targets.length === 1 ? "" : "s"} the arrangement of ${blockName(blockEdit.n)}'s ${blockWeeksText(blockEdit.positions)} (${sessions} session${sessions === 1 ? "" : "s"})`, { track: false });
      setBlockEdit(null);
      setBlockSync(null);
    }
    const sportMinutes = (list, typeOf, minOf) => {
      const out = Object.fromEntries(ACTIVITY_TYPES.map((t) => [t, 0]));
      for (const x of list) out[normalizeActivityType(typeOf(x))] += minOf(x);
      return out;
    };
    const srcBySport = sportMinutes(selected, (o) => o.activityType, (o) => o.durationMin);
    const dayLimitsRaw = profile && profile.designerDayLimits || {};
    const dayLimits = getDayLimitsMin(profile);
    const setDayLimit = (d, key, v) => setProfile((p) => {
      const all = p && p.designerDayLimits || {};
      return { ...p, designerDayLimits: { ...all, [d]: { ...dayLimitsRawFor(all, d), [key]: v } } };
    });
    const dateLimitsRaw = profile && profile.designerDateLimits || {};
    const overrideDates = Object.keys(dateLimitsRaw).sort();
    const setDateLimits = (fn) => setProfile((p) => ({ ...p, designerDateLimits: fn({ ...p && p.designerDateLimits || {} }) }));
    const setDateLimit = (date, key, v) => setDateLimits((m) => ({ ...m, [date]: { ...m[date] || {}, [key]: v } }));
    const removeDateLimit = (date) => setDateLimits((m) => {
      delete m[date];
      return m;
    });
    const [newOverrideDate, setNewOverrideDate] = useState("");
    function addDateLimit() {
      const date = newOverrideDate;
      if (!date || dateLimitsRaw[date]) return;
      const base = dayLimitsRawFor(dayLimitsRaw, weekdayOfKey(date));
      setDateLimits((m) => ({ ...m, [date]: Object.fromEntries(DAY_LIMIT_KEYS.filter((k) => base[k]).map((k) => [k, base[k]])) }));
      setNewOverrideDate("");
    }
    const capByKey = (list, durOf, step) => {
      const capped = capDayDurations(list.map((o) => ({ date: o.date, durationMin: durOf(o), activityType: o.activityType })), dayLimits, step);
      return new Map(list.map((o, i) => [o.key, capped[i]]));
    };
    const scaleNum = parseFloat(scalePct);
    const adjTypePct = adjPerSport ? parseSportPct(adjSportScale, 100) : null;
    const adjustBaseFn = (d, o) => quantizeMinutes(Math.round(d * ((isNaN(scaleNum) ? 100 : scaleNum) / 100) * (adjTypePct ? adjTypePct[normalizeActivityType(o.activityType)] / 100 : 1)), quantStep, quantMode);
    const adjustCapping = adjustCap && !!dayLimits;
    const adjustByKey = adjustCapping ? capByKey(selected, (o) => adjustBaseFn(o.durationMin, o), quantStep) : null;
    const adjustFn = (d, o) => adjustByKey && adjustByKey.has(o.key) ? adjustByKey.get(o.key) : adjustBaseFn(d, o);
    const adjustAfterMin = sumMinutes(selected, (o) => adjustFn(o.durationMin, o));
    const adjustChanged = selected.filter((o) => adjustFn(o.durationMin, o) !== o.durationMin).length;
    const adjustBySport = sportMinutes(selected, (o) => o.activityType, (o) => adjustFn(o.durationMin, o));
    const adjustCappedCount = adjustByKey ? selected.filter((o) => adjustByKey.get(o.key) !== adjustBaseFn(o.durationMin, o)).length : 0;
    function applyAdjust() {
      const { schedule: next, changed } = designerAdjust(schedule, selected, adjustFn);
      if (!changed) return;
      const parts = [];
      if (!isNaN(scaleNum) && scaleNum !== 100) parts.push(`scaled to ${scaleNum}%`);
      if (adjTypePct) {
        const per = ACTIVITY_TYPES.filter((t) => srcBySport[t] > 0 && adjTypePct[t] !== 100).map((t) => `${t} ${adjTypePct[t]}%`);
        if (per.length) parts.push(`per sport ${per.join(", ")}`);
      }
      if (quantStep) parts.push(`quantized to ${quantStep} min (${quantMode})`);
      if (adjustCappedCount) parts.push(`${adjustCappedCount} capped at day limits`);
      commit(next, `${changed} session${changed === 1 ? "" : "s"} ${parts.join(", ")}`);
    }
    const planTo = useMemo(() => {
      let last = shiftDateKey(todayKey, 7 * 12 - 1);
      for (const s of schedule) {
        const d = s.kind === "single" ? s.date : s.kind === "race" ? null : s.endDate;
        if (d && d > last) last = d;
      }
      return last;
    }, [schedule, todayKey]);
    const planOccs = useMemo(() => expandPlannedOccurrences(schedule, todayKey, planTo), [schedule, todayKey, planTo]);
    const capScopeOccs = capScope === "plan" ? planOccs : source === "actual" ? [] : selected;
    const capScopeMin = sumMinutes(capScopeOccs);
    const capOnlyByKey = dayLimits ? capByKey(capScopeOccs, (o) => o.durationMin, 0) : null;
    const capOnlyChanged = capOnlyByKey ? capScopeOccs.filter((o) => capOnlyByKey.get(o.key) !== o.durationMin) : [];
    const capOnlyAfterMin = capOnlyByKey ? sumMinutes(capScopeOccs, (o) => capOnlyByKey.get(o.key)) : capScopeMin;
    const capOnlyDays = new Set(capOnlyChanged.map((o) => o.date)).size;
    function applyCapOnly() {
      if (!capOnlyChanged.length) return;
      const { schedule: next, changed } = designerAdjust(schedule, capOnlyChanged, (d, o) => capOnlyByKey.get(o.key));
      if (changed) commit(next, `${changed} session${changed === 1 ? "" : "s"} on ${capOnlyDays} day${capOnlyDays === 1 ? "" : "s"} capped at the day limits${capScope === "plan" ? " (whole plan from today)" : ""}`);
    }
    const blockDays = selWeeks.length * 7;
    const lastSelWeek = selWeeks[selWeeks.length - 1];
    const nextWeek = shiftDateKey(thisWeek, 7);
    const afterBlock = sel ? shiftDateKey(lastSelWeek, 7) : nextWeek;
    const defaultTarget = afterBlock > nextWeek ? afterBlock : nextWeek;
    const effTarget = copyTarget ? weekStartKey(copyTarget, ws) : defaultTarget;
    const reps = Math.max(1, Math.min(52, parseInt(copyReps) || 1));
    const targetTo = shiftDateKey(effTarget, reps * blockDays - 1);
    const copyOverlaps = !!sel && selWeeks.some((wk) => wk >= effTarget && wk <= targetTo);
    const weekIndex = new Map(selWeeks.map((wk, i) => [wk, i]));
    const placeOf = (o) => {
      const wk = weekStartKey(o.date, ws);
      return weekIndex.get(wk) * 7 + daysBetweenKeys(wk, o.date);
    };
    const copyPlanRaw = sel ? designerCopyPlan(selected, {
      targetStart: effTarget,
      placeOf,
      blockDays,
      reps,
      scalePct: isNaN(parseFloat(copyScale)) ? 100 : parseFloat(copyScale),
      progressPct: isNaN(parseFloat(copyProgress)) ? 0 : parseFloat(copyProgress),
      typeScalePct: copyPerSport ? parseSportPct(copySportScale, 100) : null,
      typeProgressPct: copyPerSport ? parseSportPct(copySportProgress, null) : null
    }) : [];
    const copyPlan = finishPlan(copyPlanRaw, { quantStep: copyQuant, quantMode: copyQuantMode, dayLimits: copyCap ? dayLimits : null });
    const copyCappedCount = copyPlan.filter((p) => p.capped).length;
    const copyBySport = sportMinutes(copyPlan.filter((p) => p.rep === 0), (p) => p.occ.activityType, (p) => p.durationMin);
    const lastCopyBySport = sportMinutes(copyPlan.filter((p) => p.rep === reps - 1), (p) => p.occ.activityType, (p) => p.durationMin);
    const copyPerRep = Array.from({ length: reps }, (_, r) => sumMinutes(copyPlan.filter((p) => p.rep === r)));
    const targetExisting = sel ? expandPlannedOccurrences(schedule, effTarget, targetTo) : [];
    const targetRaces = races.filter((r) => r.raceDate >= effTarget && r.raceDate <= targetTo);
    function applyCopy() {
      if (!copyPlan.length || copyOverlaps) return;
      const next = designerCopy(schedule, copyPlan, effTarget, targetTo, copyReplace);
      commit(next, `Copied ${selected.length} session${selected.length === 1 ? "" : "s"} \xD7 ${reps} \u2192 ${fmtWeekKey(effTarget, true)}\u2013${fmtWeekKey(targetTo, true)}${copyReplace && targetExisting.length ? ` (replaced ${targetExisting.length})` : ""}${copyCappedCount ? `, ${copyCappedCount} capped at day limits` : ""}${isActual ? " \u2014 switch the chart to Planned to see them" : ""}`);
      if (targetTo > chartTo) setChartFrom(shiftDateKey(targetTo, -(chartWeeks - 1) * 7));
    }
    const shiftVictims = (days) => {
      if (!sel || source === "actual") return [];
      const inSel = (d) => ranges.some((r) => d >= r.from && d <= r.to);
      return ranges.flatMap((r) => expandPlannedOccurrences(schedule, shiftDateKey(r.from, days), shiftDateKey(r.to, days))).filter((o) => !inSel(o.date) && passesFilter(o));
    };
    const shiftBackVictims = shiftVictims(-7);
    const shiftFwdVictims = shiftVictims(7);
    function applyShift(days) {
      const victims = days < 0 ? shiftBackVictims : shiftFwdVictims;
      const next = designerShift(schedule, selected, days, victims);
      commit(next, `Shifted ${selected.length} session${selected.length === 1 ? "" : "s"} a week ${days < 0 ? "earlier" : "later"}${victims.length ? ` (overwrote ${victims.length})` : ""}`);
      setSel({ ranges: ranges.map((r) => ({ from: shiftDateKey(r.from, days), to: shiftDateKey(r.to, days) })) });
    }
    const delFromPlan = selected.filter((o) => !o.actual && o.source && o.date >= todayKey);
    function applyDelete() {
      const next = designerDelete(schedule, selected);
      commit(next, `Deleted ${selected.length} session${selected.length === 1 ? "" : "s"}`);
      setConfirmDel(false);
    }
    function openRepeat() {
      const start = sel ? selFrom : todayKey;
      setRepeatForm({
        ...emptyScheduleForm(),
        kind: "recurring",
        startDate: start,
        endDate: sel ? selTo : shiftDateKey(start, 27),
        ongoing: false,
        daysOfWeek: []
      });
    }
    function saveRepeat(entry) {
      const singles = expandRepeatingToSingles(entry);
      setRepeatForm(null);
      if (!singles.length) {
        setNotice({ kind: "warning", text: "No days in that range fall on the picked weekdays \u2014 nothing added." });
        return;
      }
      commit(schedule.concat(singles), `Added ${singles.length} ${entry.activityType} session${singles.length === 1 ? "" : "s"} (${entry.startDate} \u2192 ${entry.endDate})`);
    }
    const isActual = source === "actual";
    const opTabs = [["adjust", "Scale / quantize"], ["copy", "Copy forward"], ["limits", "Day limits"], ["templates", "Templates"], ["shift", "Shift"], ["repeat", "Add repeating"], ["delete", "Delete"]];
    const smallInp = { width: 90, padding: "6px 8px", fontSize: 13 };
    const needSel = !sel ? "Select a week on the chart (or set a date range) first." : selected.length === 0 ? "Nothing in the selection \u2014 widen the range or relax the filters." : null;
    const blockSyncPreview = blockEdit && blockSync ? propagateBlockEdit(blockEdit.before, schedule, blockEdit, blockSyncTargets.map((b) => b.n), { ws, dayLimits: blockSync.cap ? dayLimits : null }) : null;
    const selBlock = !isActual && isSingleWeek ? weekBlocks.get(selFrom) : null;
    const selBlockInfo = selBlock ? (() => {
      const bs = planBlocks(schedule, selBlock.plan, ws);
      return { ...selBlock, count: bs.filter((b) => b.n >= 0).length, me: bs.find((b) => b.n === selBlock.n) };
    })() : null;
    return /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 20, gridTemplateColumns: "repeat(auto-fit, minmax(min(440px, 100%), 1fr))", alignItems: "start" } }, /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: 22, gridColumn: "1 / -1" } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 15, display: "flex", alignItems: "center", gap: 7, marginRight: "auto" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.barChart, size: 16, color: cyan }), " Training designer \xB7 weekly volume"), /* @__PURE__ */ React.createElement("div", { role: "tablist", "aria-label": "Volume source", style: { display: "flex", gap: 4 } }, [["planned", "Planned"], ["actual", "Actual (synced)"]].map(([id, label]) => /* @__PURE__ */ React.createElement(
      "button",
      {
        key: id,
        role: "tab",
        "aria-selected": source === id,
        className: `subtab ${source === id ? "active" : ""}`,
        onClick: () => changeSource(id),
        style: { padding: "6px 11px", fontSize: 12 }
      },
      label
    ))), /* @__PURE__ */ React.createElement(WeekStartToggle, { weekStart: ws, setProfile }), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        disabled: !canUndo,
        onClick: doUndo,
        title: canUndo ? `Undo: ${undo.label}` : "Nothing to undo",
        style: { padding: "6px 11px", fontSize: 12, display: "flex", alignItems: "center", gap: 6, opacity: canUndo ? 1 : 0.45, cursor: canUndo ? "pointer" : "default" }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.undo, size: 13, color: paper }),
      " Undo"
    )), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 12, lineHeight: 1.5 } }, isActual ? `Hours from synced Strava / intervals.icu activities (last ${ACTIVITY_LIBRARY_DAYS} days of what's been pulled). Read-only \u2014 pick one or more weeks and use Copy forward to create (or replace) planned sessions in the future.` : "Hours of planned sessions per week (stored durations). Races are shown with \u{1F3C6} and are never changed here.", " ", "Click a week to select it; shift-click another to select the range between; ctrl/\u2318-click to add or drop single weeks."), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setChartFrom(shiftDateKey(chartFrom, -28)),
        "aria-label": "Earlier weeks",
        title: "4 weeks earlier",
        style: { padding: "6px 10px", display: "flex" }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.chevronLeft, size: 15, color: paper })
    ), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12.5, fontFamily: mono } }, fmtWeekKey(chartFrom, true), " \u2013 ", fmtWeekKey(chartTo, true)), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setChartFrom(shiftDateKey(chartFrom, 28)),
        "aria-label": "Later weeks",
        title: "4 weeks later",
        style: { padding: "6px 10px", display: "flex" }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.chevronRight, size: 15, color: paper })
    ), /* @__PURE__ */ React.createElement("select", { className: "inp", value: chartWeeks, onChange: (e) => setChartWeeks(parseInt(e.target.value)), style: { width: "auto", padding: "6px 8px", fontSize: 12.5 }, "aria-label": "Weeks shown" }, DESIGNER_WEEK_COUNTS.map((n) => /* @__PURE__ */ React.createElement("option", { key: n, value: n }, n, " weeks"))), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setChartFrom(shiftDateKey(thisWeek, -7 * Math.floor(chartWeeks / 2))), style: { padding: "6px 10px", fontSize: 12 } }, "Center on today")), /* @__PURE__ */ React.createElement("div", { style: { width: "100%", height: 280 } }, /* @__PURE__ */ React.createElement(ResponsiveContainer, { width: "100%", height: "100%" }, /* @__PURE__ */ React.createElement(
      ComposedChart,
      {
        data: weeks,
        margin: { top: 10, right: 8, left: -12, bottom: raceWeeks.size ? 14 : 0 },
        barCategoryGap: "18%",
        onClick: (st, e) => {
          if (st && st.activeLabel) selectWeek(st.activeLabel, e && (e.ctrlKey || e.metaKey) ? "toggle" : e && e.shiftKey ? "extend" : "set");
        },
        style: { cursor: "pointer" }
      },
      /* @__PURE__ */ React.createElement(CartesianGrid, { stroke: line, vertical: false }),
      /* @__PURE__ */ React.createElement(
        XAxis,
        {
          dataKey: "wk",
          interval: 0,
          axisLine: { stroke: line },
          tickLine: false,
          tick: /* @__PURE__ */ React.createElement(DesignerWeekTick, { step: Math.max(1, Math.ceil(chartWeeks / 10)), raceWeeks, selWeekSet })
        }
      ),
      /* @__PURE__ */ React.createElement(YAxis, { tick: { fill: dim, fontSize: 11, fontFamily: mono }, axisLine: false, tickLine: false, unit: "h", allowDecimals: false }),
      /* @__PURE__ */ React.createElement(Tooltip, { content: floatingTooltip(/* @__PURE__ */ React.createElement(DesignerTooltip, null)), cursor: { fill: "rgba(127,127,127,0.12)" } }),
      thisWeek >= chartFrom && thisWeek <= chartTo && /* @__PURE__ */ React.createElement(ReferenceLine, { x: thisWeek, stroke: cyan, strokeDasharray: "3 3" }),
      ACTIVITY_TYPES.map((t) => /* @__PURE__ */ React.createElement(Bar, { key: t, dataKey: t, name: t, stackId: "vol", fill: ACTIVITY_COLORS[t], stroke: panel, strokeWidth: 1.5, isAnimationActive: false }, weeks.map((w) => /* @__PURE__ */ React.createElement(Cell, { key: w.wk, fillOpacity: sel && !selWeekSet.has(w.wk) ? 0.28 : 1 }))))
    ))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10, alignItems: "center" } }, /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11, color: dim, marginRight: 4 } }, "Types (click to include/exclude from the selection):"), ACTIVITY_TYPES.map((t) => /* @__PURE__ */ React.createElement(
      ChipToggle,
      {
        key: t,
        on: typeFilter.has(t),
        color: ACTIVITY_COLORS[t],
        onClick: () => toggleIn(setTypeFilter, t),
        title: `${typeFilter.has(t) ? "Exclude" : "Include"} ${t} sessions`
      },
      /* @__PURE__ */ React.createElement("span", { style: { width: 9, height: 9, borderRadius: 2, background: ACTIVITY_COLORS[t], display: "inline-block" } }),
      t,
      " ",
      /* @__PURE__ */ React.createElement("span", { style: { color: dim, fontFamily: mono } }, fmtHours(typeTotals[t] * 60))
    ))), notice && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 12 } }, /* @__PURE__ */ React.createElement(Banner, { kind: notice.kind }, notice.text))), /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: 22 } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 15, marginBottom: 10, display: "flex", alignItems: "center", gap: 7 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.check, size: 15, color: cyan }), " Selection", sel && /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setSelection(null), style: { marginLeft: "auto", padding: "5px 10px", fontSize: 12 } }, "Clear")), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end", marginBottom: 12 } }, /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 140px" } }, /* @__PURE__ */ React.createElement(Field, { label: "From" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "date",
        value: sel ? selFrom : "",
        onChange: (e) => e.target.value && setRange(e.target.value, sel && selTo >= e.target.value ? selTo : shiftDateKey(e.target.value, 6))
      }
    ))), /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 140px" } }, /* @__PURE__ */ React.createElement(Field, { label: "To" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "date",
        value: sel ? selTo : "",
        onChange: (e) => e.target.value && setRange(sel && selFrom <= e.target.value ? selFrom : shiftDateKey(e.target.value, -6), e.target.value)
      }
    ))), isSingleWeek && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 4 } }, /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setRange(shiftDateKey(selFrom, -7), shiftDateKey(selTo, -7)),
        title: "Previous week",
        "aria-label": "Previous week",
        style: { padding: "8px 10px", display: "flex" }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.chevronLeft, size: 15, color: paper })
    ), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setRange(shiftDateKey(selFrom, 7), shiftDateKey(selTo, 7)),
        title: "Next week",
        "aria-label": "Next week",
        style: { padding: "8px 10px", display: "flex" }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.chevronRight, size: 15, color: paper })
    ))), selBlockInfo && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: dim, marginBottom: 12, lineHeight: 1.5, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("span", { style: { flex: "1 1 240px" } }, /* @__PURE__ */ React.createElement("span", { style: { color: lavender, fontWeight: 600 } }, blockName(selBlockInfo.n), selBlockInfo.n >= 0 ? ` of ${selBlockInfo.count}` : "", " \xB7 week ", selBlockInfo.pos + 1, " of ", selBlockInfo.len), BLOCK_PHASE_LABELS[selBlockInfo.phase] ? ` (${BLOCK_PHASE_LABELS[selBlockInfo.phase]})` : "", " of a template build. Change its sessions (here, or in the week below) and you can then give the same week of the other blocks the same arrangement."), selBlockInfo.me && /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        style: { padding: "5px 10px", fontSize: 12 },
        onClick: () => setRange(shiftDateKey(selBlockInfo.me.start, 7 * selBlockInfo.me.span[0]), shiftDateKey(selBlockInfo.me.start, 7 * selBlockInfo.me.span[1] + 6))
      },
      "Select whole block"
    )), /* @__PURE__ */ React.createElement("span", { className: "fieldlabel" }, "Zones"), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 10 } }, [1, 2, 3, 4, 5].map((z) => /* @__PURE__ */ React.createElement(ChipToggle, { key: z, on: zoneFilter.has(z), onClick: () => toggleIn(setZoneFilter, z) }, "Z", z))), /* @__PURE__ */ React.createElement("span", { className: "fieldlabel" }, "Weekdays"), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 10 } }, weekdayOrder(ws).map((n) => /* @__PURE__ */ React.createElement(ChipToggle, { key: n, on: dayFilter.has(n), onClick: () => toggleIn(setDayFilter, n) }, WEEKDAY_LABELS[n]))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, alignItems: "end", flexWrap: "wrap", marginBottom: 12 } }, /* @__PURE__ */ React.createElement(Field, { label: "Min duration (min)" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", value: minDur, onChange: (e) => setMinDur(e.target.value), style: smallInp })), /* @__PURE__ */ React.createElement(Field, { label: "Max duration (min)" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", value: maxDur, onChange: (e) => setMaxDur(e.target.value), style: smallInp })), (filtersActive || excluded.size > 0) && /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: resetFilters, style: { padding: "7px 10px", fontSize: 12 } }, "Reset filters")), !sel ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, "No selection yet \u2014 click a week on the chart.") : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, marginBottom: 8 } }, /* @__PURE__ */ React.createElement("b", null, selected.length), " of ", rangeOccs.length, " session", rangeOccs.length === 1 ? "" : "s", " selected \xB7 ", /* @__PURE__ */ React.createElement("b", null, fmtHours(selectedMin)), /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, " \xB7 ", isMultiRange ? `${selWeeks.length} weeks: ${ranges.map((r) => `${r.from} \u2192 ${r.to}`).join(", ")}` : `${selFrom} \u2192 ${selTo}`)), /* @__PURE__ */ React.createElement("div", { style: { maxHeight: 320, overflowY: "auto", border: `1px solid ${line}`, borderRadius: 5 } }, rangeOccs.length === 0 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: dim, padding: 10 } }, "No ", isActual ? "synced activities" : "planned sessions", " in this range."), rangeOccs.map((o) => {
      const ok = passesFilter(o);
      const on = ok && !excluded.has(o.key);
      return /* @__PURE__ */ React.createElement("label", { key: o.key, style: { display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", fontSize: 12, borderBottom: `1px solid ${line}`, cursor: ok ? "pointer" : "default", opacity: ok ? 1 : 0.45 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: on, disabled: !ok, onChange: () => toggleIn(setExcluded, o.key) }), /* @__PURE__ */ React.createElement("span", { style: { fontFamily: mono, color: dim, minWidth: 92 } }, WEEKDAY_LABELS[weekdayOfKey(o.date)], " ", o.date.slice(5)), /* @__PURE__ */ React.createElement("span", { style: { width: 9, height: 9, borderRadius: 2, background: ACTIVITY_COLORS[o.activityType] || dim, display: "inline-block", flexShrink: 0 } }), /* @__PURE__ */ React.createElement("span", { style: { fontWeight: 600 } }, o.activityType, " Z", o.zone, " \xB7 ", o.durationMin, "m"), /* @__PURE__ */ React.createElement("span", { style: { color: dim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, minWidth: 0 } }, o.notes, o.recurring ? " \xB7 recurring" : "", o.source ? ` \xB7 plan: ${o.source}` : "", !ok ? " \xB7 filtered out" : ""));
    })))), /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: 22 } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 15, marginBottom: 10, display: "flex", alignItems: "center", gap: 7 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.pencil, size: 15, color: cyan }), " Apply to selection"), /* @__PURE__ */ React.createElement("div", { role: "tablist", style: { display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 14 } }, opTabs.map(([id, label]) => /* @__PURE__ */ React.createElement("button", { key: id, role: "tab", "aria-selected": op === id, className: `subtab ${op === id ? "active" : ""}`, onClick: () => setOp(id), style: { padding: "6px 11px", fontSize: 12 } }, label))), op === "adjust" && (isActual ? /* @__PURE__ */ React.createElement(Banner, { kind: "info" }, "Synced activities are read-only. Switch the chart to ", /* @__PURE__ */ React.createElement("b", null, "Planned"), " to scale or quantize sessions, or use ", /* @__PURE__ */ React.createElement("b", null, "Copy forward"), " to turn these into planned sessions.") : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 14, flexWrap: "wrap", alignItems: "end", marginBottom: 12 } }, /* @__PURE__ */ React.createElement(Field, { label: "Scale durations (%)" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", step: "5", value: scalePct, onChange: (e) => setScalePct(e.target.value), style: smallInp })), /* @__PURE__ */ React.createElement(Field, { label: "Quantize to" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: quantStep, onChange: (e) => setQuantStep(parseInt(e.target.value)), style: { ...smallInp, width: 110 } }, DESIGNER_QUANT_STEPS.map((q) => /* @__PURE__ */ React.createElement("option", { key: q, value: q }, q ? `${q} min` : "off")))), /* @__PURE__ */ React.createElement(Field, { label: "Rounding" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: quantMode, disabled: !quantStep, onChange: (e) => setQuantMode(e.target.value), style: { ...smallInp, width: 110, opacity: quantStep ? 1 : 0.5 } }, /* @__PURE__ */ React.createElement("option", { value: "nearest" }, "nearest"), /* @__PURE__ */ React.createElement("option", { value: "up" }, "up"), /* @__PURE__ */ React.createElement("option", { value: "down" }, "down")))), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer", marginBottom: 10 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: adjPerSport, onChange: (e) => setAdjPerSport(e.target.checked) }), "Scale per sport (on top of the overall scale)"), adjPerSport && /* @__PURE__ */ React.createElement(
      SportScaleFields,
      {
        scale: adjSportScale,
        setScale: setAdjSportScale,
        srcBySport,
        afterBySport: adjustBySport,
        onReset: () => setAdjSportScale(defaultSportScale())
      }
    ), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: dayLimits ? "pointer" : "default", marginBottom: 10, opacity: dayLimits ? 1 : 0.55 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: adjustCap && !!dayLimits, disabled: !dayLimits, onChange: (e) => setAdjustCap(e.target.checked) }), /* @__PURE__ */ React.createElement("span", null, "Then cap each day at its day limit ", dayLimits ? /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, "(", fmtDayLimits(dayLimits, ws), ")") : /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, "(none set \u2014 see ", /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn-ghost", onClick: () => setOp("limits"), style: { padding: "1px 6px", fontSize: 11.5 } }, "Day limits"), ")"))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginBottom: 12, lineHeight: 1.5 } }, "Scaling runs first, then quantizing, then any day still over its limit is scaled down to fit. A changed day of a recurring series becomes its own single session; the rest of the series is left alone. Edited plan-imported sessions stop following their plan file, so a re-import won't undo the edit."), needSel ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, needSel) : /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", disabled: !adjustChanged, onClick: applyAdjust }, "Apply to ", adjustChanged, " session", adjustChanged === 1 ? "" : "s"), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12.5, fontFamily: mono } }, fmtHours(selectedMin), " \u2192 ", /* @__PURE__ */ React.createElement("b", null, fmtHours(adjustAfterMin))), adjustCappedCount > 0 && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12, color: dim } }, adjustCappedCount, " capped at day limits")))), op === "copy" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 14, flexWrap: "wrap", alignItems: "end", marginBottom: 12 } }, /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 150px" } }, /* @__PURE__ */ React.createElement(Field, { label: "Paste starting week of" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "date", value: effTarget, onChange: (e) => setCopyTarget(e.target.value) }))), /* @__PURE__ */ React.createElement(Field, { label: "Times" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "1", max: "52", value: copyReps, onChange: (e) => setCopyReps(e.target.value), style: { ...smallInp, width: 70 } })), /* @__PURE__ */ React.createElement(Field, { label: "Scale (%)" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", min: "0", step: "5", value: copyScale, onChange: (e) => setCopyScale(e.target.value), style: { ...smallInp, width: 80 } })), /* @__PURE__ */ React.createElement(Field, { label: "+% per repeat" }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "number", step: "1", value: copyProgress, onChange: (e) => setCopyProgress(e.target.value), style: { ...smallInp, width: 80 } })), /* @__PURE__ */ React.createElement(Field, { label: "Quantize" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: copyQuant, onChange: (e) => setCopyQuant(parseInt(e.target.value)), style: { ...smallInp, width: 95 } }, DESIGNER_QUANT_STEPS.map((q) => /* @__PURE__ */ React.createElement("option", { key: q, value: q }, q ? `${q} min` : "off")))), copyQuant > 0 && /* @__PURE__ */ React.createElement(Field, { label: "Rounding" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: copyQuantMode, onChange: (e) => setCopyQuantMode(e.target.value), style: { ...smallInp, width: 100 } }, /* @__PURE__ */ React.createElement("option", { value: "nearest" }, "nearest"), /* @__PURE__ */ React.createElement("option", { value: "up" }, "up"), /* @__PURE__ */ React.createElement("option", { value: "down" }, "down")))), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer", marginBottom: 10 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: copyPerSport, onChange: (e) => setCopyPerSport(e.target.checked) }), "Scale per sport (scale % on top of the overall scale; +% per repeat replaces the overall one when filled in)"), copyPerSport && /* @__PURE__ */ React.createElement(
      SportScaleFields,
      {
        scale: copySportScale,
        setScale: setCopySportScale,
        progress: copySportProgress,
        setProgress: setCopySportProgress,
        overallProgress: copyProgress,
        srcBySport,
        afterBySport: copyBySport,
        lastBySport: lastCopyBySport,
        reps,
        onReset: () => {
          setCopySportScale(defaultSportScale());
          setCopySportProgress(defaultSportProgress());
        }
      }
    ), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: dayLimits ? "pointer" : "default", marginBottom: 10, opacity: dayLimits ? 1 : 0.55 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: copyCap && !!dayLimits, disabled: !dayLimits, onChange: (e) => setCopyCap(e.target.checked) }), /* @__PURE__ */ React.createElement("span", null, "Cap each pasted day at its day limit ", dayLimits ? /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, "(", fmtDayLimits(dayLimits, ws), ")") : /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, "(none set \u2014 see ", /* @__PURE__ */ React.createElement("button", { type: "button", className: "btn-ghost", onClick: () => setOp("limits"), style: { padding: "1px 6px", fontSize: 11.5 } }, "Day limits"), ")"))), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer", marginBottom: 10 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: copyReplace, onChange: (e) => setCopyReplace(e.target.checked) }), "Replace planned sessions already in the target weeks (", targetExisting.length, " there now; races are kept)"), needSel ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, needSel) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: dim, marginBottom: 10, lineHeight: 1.6 } }, "Block: ", selWeeks.length, " week", selWeeks.length === 1 ? "" : "s", " (", selWeeks.map((wk) => fmtWeekKey(wk)).join(", "), ")", isMultiRange ? ", pasted back to back" : "", " \xB7 weekdays are kept.", " ", "Target: ", fmtWeekKey(effTarget, true), " \u2013 ", fmtWeekKey(targetTo, true), ".", /* @__PURE__ */ React.createElement("div", { style: { fontFamily: mono, color: paper } }, copyPerRep.map((m, r) => `#${r + 1}: ${fmtHours(m)}`).join(" \xB7 "), " ", /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, "(source ", fmtHours(selectedMin), ")")), copyCappedCount > 0 && /* @__PURE__ */ React.createElement("div", null, copyCappedCount, " pasted session", copyCappedCount === 1 ? "" : "s", " capped at day limits", !copyReplace ? " (sessions already in the target weeks aren't counted)" : "", "."), targetRaces.length > 0 && /* @__PURE__ */ React.createElement("div", null, "\u{1F3C6} ", targetRaces.map((r) => r.notes || r.activityType).join(", "), " falls in the target \u2014 it stays put.")), copyOverlaps && /* @__PURE__ */ React.createElement(Banner, { kind: "warning" }, "The target weeks overlap the weeks being copied \u2014 pick a start week after ", fmtWeekKey(lastSelWeek, true), " (or far enough before them)."), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", disabled: copyOverlaps || !copyPlan.length, onClick: applyCopy }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.copy, size: 13, color: ink }), " Paste ", copyPlan.length, " session", copyPlan.length === 1 ? "" : "s"))), op === "limits" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 12, lineHeight: 1.5 } }, "The most training time you want on each weekday, in total and per workout type (hours; blank = no limit). Saved with your profile. On a day over a limit, each workout type over its own limit is scaled down to fit first, then the whole day to fit its total \u2014 all sessions in a group by the same share. Applied by Scale / quantize, Copy forward and the templates when their cap box is ticked, or to an existing plan with the button below."), /* @__PURE__ */ React.createElement("div", { style: { overflowX: "auto", marginBottom: 12 } }, /* @__PURE__ */ React.createElement("table", { style: { borderCollapse: "collapse", fontSize: 11.5 } }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null), DAY_LIMIT_KEYS.map((k) => /* @__PURE__ */ React.createElement("th", { key: k, style: { padding: "0 3px 4px", fontWeight: 600, color: dim, textAlign: "left", whiteSpace: "nowrap" } }, k === "all" ? "Total" : /* @__PURE__ */ React.createElement("span", { style: { display: "inline-flex", alignItems: "center", gap: 4 } }, /* @__PURE__ */ React.createElement("span", { style: { width: 8, height: 8, borderRadius: 2, background: ACTIVITY_COLORS[k], display: "inline-block" } }), k))))), /* @__PURE__ */ React.createElement("tbody", null, weekdayOrder(ws).map((d) => {
      const day = dayLimitsRawFor(dayLimitsRaw, d);
      return /* @__PURE__ */ React.createElement("tr", { key: d }, /* @__PURE__ */ React.createElement("td", { style: { padding: "2px 8px 2px 0", fontWeight: 600 } }, WEEKDAY_LABELS[d]), DAY_LIMIT_KEYS.map((k) => {
        var _a;
        return /* @__PURE__ */ React.createElement("td", { key: k, style: { padding: 2 } }, /* @__PURE__ */ React.createElement(
          "input",
          {
            className: "inp",
            type: "number",
            min: "0",
            step: "0.25",
            value: (_a = day[k]) != null ? _a : "",
            placeholder: "\u2014",
            "aria-label": `${WEEKDAY_LABELS[d]} ${k === "all" ? "total" : k} max hours`,
            onChange: (e) => setDayLimit(d, k, e.target.value),
            style: { padding: "5px 6px", fontSize: 12.5, width: k === "all" ? 62 : 56, fontWeight: k === "all" ? 700 : 400 }
          }
        ));
      }));
    })))), dayLimits && Object.keys(dayLimits.weekly).length > 0 && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11.5, color: dim } }, fmtDayLimits({ weekly: dayLimits.weekly }, ws)), /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: "btn-ghost",
        onClick: () => setProfile((p) => ({ ...p, designerDayLimits: {} })),
        style: { padding: "5px 10px", fontSize: 12 }
      },
      "Clear weekdays"
    )), /* @__PURE__ */ React.createElement("span", { className: "fieldlabel" }, "Date overrides"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginBottom: 8, lineHeight: 1.5 } }, "A date here uses its own limits instead of its weekday's \u2014 tighter (travel, a work trip) or looser (a big day on a usually short weekday). Leave every box blank for no limits that day. New overrides start from that weekday's limits."), overrideDates.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { overflowX: "auto", marginBottom: 8 } }, /* @__PURE__ */ React.createElement("table", { style: { borderCollapse: "collapse", fontSize: 11.5 } }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null), DAY_LIMIT_KEYS.map((k) => /* @__PURE__ */ React.createElement("th", { key: k, style: { padding: "0 3px 4px", fontWeight: 600, color: dim, textAlign: "left", whiteSpace: "nowrap" } }, k === "all" ? "Total" : k === "Strength" ? "Str." : k)), /* @__PURE__ */ React.createElement("th", { style: { padding: "0 3px 4px", fontWeight: 600, color: dim, textAlign: "left" } }, "Note"))), /* @__PURE__ */ React.createElement("tbody", null, overrideDates.map((date) => {
      var _a;
      const row = dateLimitsRaw[date] || {};
      const past = date < todayKey;
      return /* @__PURE__ */ React.createElement("tr", { key: date, style: { opacity: past ? 0.5 : 1 } }, /* @__PURE__ */ React.createElement("td", { style: { padding: "2px 6px 2px 0", fontWeight: 600, whiteSpace: "nowrap", fontFamily: mono }, title: past ? "In the past" : void 0 }, /* @__PURE__ */ React.createElement("span", { style: { display: "inline-flex", alignItems: "center", gap: 4 } }, /* @__PURE__ */ React.createElement(
        "button",
        {
          type: "button",
          className: "btn-ghost",
          onClick: () => removeDateLimit(date),
          "aria-label": `Remove the ${date} override`,
          title: "Remove",
          style: { padding: "4px 5px", display: "flex" }
        },
        /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trash, size: 11, color: coral })
      ), WEEKDAY_LABELS[weekdayOfKey(date)], " ", fmtWeekKey(date, date.slice(0, 4) !== todayKey.slice(0, 4)))), DAY_LIMIT_KEYS.map((k) => {
        var _a2;
        return /* @__PURE__ */ React.createElement("td", { key: k, style: { padding: 2 } }, /* @__PURE__ */ React.createElement(
          "input",
          {
            className: "inp",
            type: "number",
            min: "0",
            step: "0.25",
            value: (_a2 = row[k]) != null ? _a2 : "",
            placeholder: "\u2014",
            "aria-label": `${date} ${k === "all" ? "total" : k} max hours`,
            onChange: (e) => setDateLimit(date, k, e.target.value),
            style: { padding: "5px 5px", fontSize: 12.5, width: k === "all" ? 54 : 48, fontWeight: k === "all" ? 700 : 400 }
          }
        ));
      }), /* @__PURE__ */ React.createElement("td", { style: { padding: 2 } }, /* @__PURE__ */ React.createElement(
        "input",
        {
          className: "inp",
          value: (_a = row.note) != null ? _a : "",
          placeholder: "note",
          "aria-label": `${date} note`,
          onChange: (e) => setDateLimit(date, "note", e.target.value),
          style: { padding: "5px 6px", fontSize: 12.5, width: 90 }
        }
      )));
    })))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 14 } }, /* @__PURE__ */ React.createElement("input", { className: "inp", type: "date", value: newOverrideDate, onChange: (e) => setNewOverrideDate(e.target.value), "aria-label": "Override date", style: { width: "auto" } }), /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: "btn-ghost",
        disabled: !newOverrideDate || !!dateLimitsRaw[newOverrideDate],
        onClick: addDateLimit,
        style: { padding: "7px 11px", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 6, opacity: newOverrideDate && !dateLimitsRaw[newOverrideDate] ? 1 : 0.5 }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.plus, size: 12, color: paper }),
      " Add override"
    ), newOverrideDate && dateLimitsRaw[newOverrideDate] && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11.5, color: dim } }, "That date already has one."), overrideDates.some((d) => d < todayKey) && /* @__PURE__ */ React.createElement(
      "button",
      {
        type: "button",
        className: "btn-ghost",
        onClick: () => setDateLimits((m) => {
          for (const d of Object.keys(m)) if (d < todayKey) delete m[d];
          return m;
        }),
        style: { padding: "7px 11px", fontSize: 12 }
      },
      "Remove past"
    )), /* @__PURE__ */ React.createElement("div", { role: "radiogroup", "aria-label": "Apply limits to", style: { display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center", marginBottom: 10 } }, /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11.5, color: dim, marginRight: 4 } }, "Apply to:"), [["plan", `Whole plan from today (to ${fmtWeekKey(planTo, true)})`], ["selection", "Selected sessions"]].map(([id, label]) => /* @__PURE__ */ React.createElement(
      "button",
      {
        key: id,
        role: "radio",
        "aria-checked": capScope === id,
        className: `subtab ${capScope === id ? "active" : ""}`,
        onClick: () => setCapScope(id),
        style: { padding: "5px 10px", fontSize: 12 }
      },
      label
    ))), !dayLimits ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, "Set at least one limit.") : capScope === "selection" && isActual ? /* @__PURE__ */ React.createElement(Banner, { kind: "info" }, "Synced activities are read-only. Switch the chart to ", /* @__PURE__ */ React.createElement("b", null, "Planned"), " to cap selected sessions, or apply to the whole plan.") : capScope === "selection" && needSel ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, needSel) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginBottom: 10, lineHeight: 1.5 } }, capScope === "plan" ? `Every planned session from today through ${fmtWeekKey(planTo, true)} (${capScopeOccs.length}), whatever the chart shows or selects. Races are never changed.` : "Only selected sessions count toward a day's totals.", " ", "A changed day of a recurring series becomes its own single session."), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", disabled: !capOnlyChanged.length, onClick: applyCapOnly }, "Cap ", capOnlyChanged.length, " session", capOnlyChanged.length === 1 ? "" : "s", capOnlyDays ? ` on ${capOnlyDays} day${capOnlyDays === 1 ? "" : "s"}` : ""), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12.5, fontFamily: mono } }, fmtHours(capScopeMin), " \u2192 ", /* @__PURE__ */ React.createElement("b", null, fmtHours(capOnlyAfterMin))), !capOnlyChanged.length && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12, color: dim } }, "Every day is within its limits.")))), op === "templates" && /* @__PURE__ */ React.createElement(
      TemplatesPanel,
      {
        selected,
        selWeeks,
        needSel,
        schedule,
        races,
        ws,
        thisWeek,
        dayLimits,
        commit,
        isActual,
        smallInp,
        onShowRange: (from, to) => {
          const span = Math.round(daysBetweenKeys(from, to) / 7) + 1;
          const n = DESIGNER_WEEK_COUNTS.find((c) => c >= span + 1) || DESIGNER_WEEK_COUNTS[DESIGNER_WEEK_COUNTS.length - 1];
          setChartWeeks(n);
          setChartFrom(shiftDateKey(from, -7));
        }
      }
    ), op === "shift" && (isActual ? /* @__PURE__ */ React.createElement(Banner, { kind: "info" }, "Synced activities can't be moved. Switch the chart to ", /* @__PURE__ */ React.createElement("b", null, "Planned"), " to shift planned sessions.") : needSel ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, needSel) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 12, lineHeight: 1.5 } }, "Moves the ", selected.length, " selected session", selected.length === 1 ? "" : "s", " (", fmtHours(selectedMin), ") a week earlier or later as a group, each keeping its weekday. Planned sessions already in the way are overwritten (only those that pass the filters above; races are never moved or removed). The selection moves with them, so click again to keep shifting."), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 } }, [[-7, shiftBackVictims, "A week earlier", ICONS.chevronLeft], [7, shiftFwdVictims, "A week later", ICONS.chevronRight]].map(([days, victims, label, icon]) => /* @__PURE__ */ React.createElement("div", { key: days, style: { display: "flex", flexDirection: "column", gap: 4 } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: () => applyShift(days), style: { display: "inline-flex", alignItems: "center", gap: 6 } }, days < 0 && /* @__PURE__ */ React.createElement(Icon, { path: icon, size: 13, color: ink }), label, days > 0 && /* @__PURE__ */ React.createElement(Icon, { path: icon, size: 13, color: ink })), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11.5, color: victims.length ? coral : dim } }, victims.length ? `overwrites ${victims.length} session${victims.length === 1 ? "" : "s"} (${fmtHours(sumMinutes(victims))})` : "nothing in the way")))), selected.some((o) => o.source && o.date >= todayKey) && /* @__PURE__ */ React.createElement(Banner, { kind: "warning" }, "Some of these come from an imported plan: moved sessions stop following it, but a re-import of that plan may put its own sessions back on the dates they left."))), op === "repeat" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 12, lineHeight: 1.5 } }, "Add the same session on chosen weekdays between two dates \u2014 e.g. a Tuesday/Thursday run block. Each day is added as its own single session, so it can be edited, scaled or removed independently later.", sel ? " The dates start out as the current selection." : ""), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: openRepeat }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.plus, size: 13, color: ink }), " Add repeating sessions\u2026")), op === "delete" && (isActual ? /* @__PURE__ */ React.createElement(Banner, { kind: "info" }, "Synced activities can't be deleted here. Switch the chart to ", /* @__PURE__ */ React.createElement("b", null, "Planned"), " to remove planned sessions.") : needSel ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, needSel) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, marginBottom: 12, lineHeight: 1.5 } }, "Removes the ", selected.length, " selected session", selected.length === 1 ? "" : "s", " (", fmtHours(selectedMin), "). Days of a recurring series are skipped, not the whole series. Races are never removed."), delFromPlan.length > 0 && /* @__PURE__ */ React.createElement(Banner, { kind: "warning" }, delFromPlan.length, " upcoming session", delFromPlan.length === 1 ? " is" : "s are", " from an imported plan and may come back the next time that plan file changes and is re-imported."), /* @__PURE__ */ React.createElement(
      "button",
      {
        onClick: () => setConfirmDel(true),
        style: { padding: "9px 16px", borderRadius: 4, fontWeight: 700, fontSize: 13, cursor: "pointer", border: "none", background: coral, color: ink, display: "inline-flex", alignItems: "center", gap: 6 }
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trash, size: 13, color: ink }),
      " Delete ",
      selected.length,
      " session",
      selected.length === 1 ? "" : "s"
    )))), isSingleWeek && /* @__PURE__ */ React.createElement("div", { style: { gridColumn: "1 / -1" } }, /* @__PURE__ */ React.createElement(
      ScheduleTab,
      {
        schedule,
        onAdd: onAddTracked,
        onUpdate: onUpdateTracked,
        onDelete: onDeleteTracked,
        stravaData,
        intervalsData,
        matchOverrides,
        onSetMatchOverride,
        profile,
        setProfile,
        kcalOverrides,
        onSetKcalOverride,
        weightLog,
        matchedKcalRates,
        rtCal,
        embedWeekStart: selFrom,
        highlightKeys: isActual ? null : selectedKeys
      }
    )), blockEdit && blockSyncTargets.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { gridColumn: "1 / -1", position: "sticky", bottom: 12, zIndex: 5 } }, /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: "12px 16px", border: `1px solid ${lavender}`, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", boxShadow: "0 6px 24px rgba(0,0,0,0.35)" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.copy, size: 15, color: lavender }), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12.5, flex: "1 1 260px", lineHeight: 1.5 } }, "You changed ", /* @__PURE__ */ React.createElement("b", null, blockName(blockEdit.n)), "'s ", blockWeeksText(blockEdit.positions), " of a template build. Update the same ", blockEdit.positions.length === 1 ? "week" : "weeks", " in the other ", blockSyncTargets.length, " block", blockSyncTargets.length === 1 ? "" : "s", " too?"), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: openBlockSync, style: { padding: "7px 12px", fontSize: 12.5 } }, "Update other blocks\u2026"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setBlockEdit(null), style: { padding: "7px 12px", fontSize: 12.5 } }, "Just this block"))), blockEdit && blockSync && /* @__PURE__ */ React.createElement(Modal, { title: "Update the other blocks", onClose: () => setBlockSync(null), icon: ICONS.copy, iconColor: lavender, maxWidth: 620 }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, lineHeight: 1.55, marginBottom: 12 } }, "Each block ticked below gets ", blockName(blockEdit.n), "'s ", blockWeeksText(blockEdit.positions), " as ", blockEdit.positions.length === 1 ? "it is" : "they are", " now \u2014 the same sessions on the same weekdays, with the same sport, zone, notes and start time \u2014 at its own level: a session it already has changes by the same % you changed it here (unchanged here stays as it is there); a new one is sized by that block's volume of the sport. Other sessions in those weeks are left alone."), /* @__PURE__ */ React.createElement("div", { style: { border: `1px solid ${line}`, borderRadius: 5, marginBottom: 12 } }, blockSyncTargets.map((b) => {
      const st = blockSyncPreview && blockSyncPreview.targets.find((t) => t.n === b.n);
      const on = blockSync.targets.has(b.n);
      const past = blockIsPast(b);
      const missing = blockEdit.positions.filter((p) => !blockHasWeek(b, p));
      return /* @__PURE__ */ React.createElement("label", { key: b.n, style: { display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", fontSize: 12.5, borderBottom: `1px solid ${line}`, cursor: "pointer" } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: on, onChange: () => setBlockSync((bs) => {
        const t = new Set(bs.targets);
        if (t.has(b.n)) t.delete(b.n);
        else t.add(b.n);
        return { ...bs, targets: t };
      }) }), /* @__PURE__ */ React.createElement("span", { style: { fontWeight: 600, minWidth: 110 } }, blockName(b.n)), /* @__PURE__ */ React.createElement("span", { style: { color: dim, flex: 1 } }, "from ", fmtWeekKey(shiftDateKey(b.start, 7 * b.span[0]), true), past ? " \xB7 past" : "", missing.length ? ` \xB7 has no ${blockWeeksText(missing)}` : ""), st && /* @__PURE__ */ React.createElement("span", { style: { fontFamily: mono } }, fmtHours(st.beforeMin), " \u2192 ", fmtHours(st.afterMin)));
    })), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 10 } }, /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        style: { padding: "4px 9px", fontSize: 11.5 },
        onClick: () => setBlockSync((bs) => ({ ...bs, targets: new Set(blockSyncTargets.map((b) => b.n)) }))
      },
      "All"
    ), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        style: { padding: "4px 9px", fontSize: 11.5 },
        onClick: () => setBlockSync((bs) => ({ ...bs, targets: new Set(blockSyncTargets.filter((b) => b.n > blockEdit.n).map((b) => b.n)) }))
      },
      "Later blocks only"
    ), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        style: { padding: "4px 9px", fontSize: 11.5 },
        onClick: () => setBlockSync((bs) => ({ ...bs, targets: /* @__PURE__ */ new Set() }))
      },
      "None"
    )), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, cursor: dayLimits ? "pointer" : "default", marginBottom: 14, opacity: dayLimits ? 1 : 0.55 } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: blockSync.cap && !!dayLimits, disabled: !dayLimits, onChange: (e) => setBlockSync((bs) => ({ ...bs, cap: e.target.checked })) }), "Cap each day at its day limit", !dayLimits ? " (none set \u2014 see Day limits)" : ""), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10 } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", disabled: !blockSync.targets.size, onClick: applyBlockSync }, "Update ", blockSync.targets.size, " block", blockSync.targets.size === 1 ? "" : "s"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setBlockSync(null) }, "Cancel")), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 10 } }, "Undo is available afterwards, until the schedule changes again.")), repeatForm && /* @__PURE__ */ React.createElement(Modal, { title: "Add repeating sessions", onClose: () => setRepeatForm(null), icon: ICONS.calendar, maxWidth: 720 }, /* @__PURE__ */ React.createElement(
      ScheduleEntryEditor,
      {
        initialForm: repeatForm,
        isEdit: false,
        activityLibrary,
        schedule,
        rt: rtModel(profile, rtCal),
        weightKg: parseFloat(profile.weightKg) || null,
        matchedRates: matchedKcalRates,
        allowedKinds: ["recurring"],
        requireEndDate: true,
        saveLabel: "Add sessions",
        weekStart: ws,
        onSave: saveRepeat,
        onCancel: () => setRepeatForm(null),
        onDelete: null
      }
    )), confirmDel && /* @__PURE__ */ React.createElement(Modal, { title: "Delete selected sessions?", onClose: () => setConfirmDel(false), icon: ICONS.trash, iconColor: coral, maxWidth: 460 }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 13, lineHeight: 1.5 } }, selected.length, " session", selected.length === 1 ? "" : "s", " (", fmtHours(selectedMin), ") between ", selFrom, " and ", selTo, ". You can undo this from the Undo button until the schedule changes again."), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, marginTop: 18 } }, /* @__PURE__ */ React.createElement(
      "button",
      {
        onClick: applyDelete,
        style: { padding: "9px 16px", borderRadius: 4, fontWeight: 700, fontSize: 13, cursor: "pointer", border: "none", background: coral, color: ink }
      },
      "Delete"
    ), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setConfirmDel(false) }, "Cancel"))));
  }
  function DashboardSyncBar({ onSync, running, finishedAt, sources, onOpenSetup }) {
    const connected = sources.filter((s) => s.connected);
    const missing = sources.filter((s) => !s.connected);
    const errors = connected.filter((s) => s.error);
    const fmtTime = (t) => t ? new Date(t).toLocaleString(void 0, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never";
    return /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: "12px 16px", marginBottom: 20 } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-primary",
        onClick: onSync,
        disabled: running || connected.length === 0,
        title: connected.length ? `Refresh ${connected.map((s) => s.name).join(", ")}` : "Nothing is connected yet"
      },
      /* @__PURE__ */ React.createElement(Icon, { path: ICONS.refresh, size: 13, color: ink }),
      " ",
      running ? "Syncing\u2026" : "Sync now"
    ), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 14, flexWrap: "wrap", fontSize: 11.5, fontFamily: mono, color: dim } }, connected.map((s) => /* @__PURE__ */ React.createElement("span", { key: s.name, style: { display: "flex", alignItems: "center", gap: 5 } }, /* @__PURE__ */ React.createElement(Icon, { path: s.error ? ICONS.warn : ICONS.check, size: 11, color: s.error ? coral : mint }), s.name, " \xB7 ", fmtTime(s.lastSynced)))), !running && finishedAt && errors.length === 0 && connected.length > 0 && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12, color: mint, display: "flex", alignItems: "center", gap: 5 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.check, size: 12, color: mint }), " Synced"), missing.length > 0 && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11.5, color: dim, marginLeft: "auto" } }, "Not connected: ", missing.map((s) => s.name).join(", "), " \xB7", " ", /* @__PURE__ */ React.createElement("button", { onClick: onOpenSetup, style: { background: "none", border: "none", padding: 0, color: cyan, cursor: "pointer", fontSize: 11.5 } }, "Setup"))), errors.map((s) => /* @__PURE__ */ React.createElement(Banner, { key: s.name, kind: "error" }, s.name, ": ", s.error)));
  }
  function DashboardTab({ rows, summary, bmr, fuelingByTier, recreationalCarbs, goalParams, trendCorrection, trendCalibration, proteinGPerKg, weightGoalStatus, targetWeightKg, units, targetWindowDays, rtStatus, rtProjection, rtProjectionError, rtCalibrating, rtCalError, onRtRecalibrate, fitness, recovery, weightLog, view, onViewChange, historyDays, rangeDays }) {
    var _a;
    const wUnit = weightUnitLabel(units);
    const [visibleMacros, setVisibleMacros] = useState({ carbs: false, protein: false, fat: false });
    const [visibleWeightSeries, setVisibleWeightSeries] = useState({ actual: true, rollingAvg: true, target: true });
    const [shownCharts, setShownCharts] = useState(readDashCharts);
    const toggleChart = useCallback((id) => setShownCharts((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      localStorage.setItem("dashboard-charts", JSON.stringify(next));
      return next;
    }), []);
    const [showFuelingRef, setShowFuelingRef] = useState(false);
    const [showInfoPopout, setShowInfoPopout] = useState(false);
    const [viewportW, setViewportW] = useState(0);
    const resizeObs = useRef(null);
    const measureRef = useCallback((el) => {
      if (resizeObs.current) {
        resizeObs.current.disconnect();
        resizeObs.current = null;
      }
      if (!el) return;
      const measure = () => setViewportW(Math.max(0, el.clientWidth - 2 * DASH_CARD_PAD_X - 2));
      resizeObs.current = new ResizeObserver(measure);
      resizeObs.current.observe(el);
      measure();
    }, []);
    const todayKey = toLocalISODate(/* @__PURE__ */ new Date());
    const axisDates = useMemo(() => {
      let first = addDaysKey(todayKey, -(historyDays - 1));
      let last = todayKey;
      if (rows.length && rows[0].date < first) first = rows[0].date;
      if (rows.length && rows[rows.length - 1].date > last) last = rows[rows.length - 1].date;
      return dateKeysBetween(first, last);
    }, [rows, historyDays, todayKey]);
    const scrollEls = useRef([]);
    const anchorRef = useRef(null);
    const suppressAnchorUntil = useRef(0);
    const axisRef = useRef(null);
    const applyAnchor = useCallback((el) => {
      const a = axisRef.current;
      if (!a || !el) return;
      const idx = anchorRef.current === null ? -1 : a.dates.indexOf(anchorRef.current);
      el.scrollLeft = idx < 0 ? el.scrollWidth : a.leftGutter + (idx + 0.5) * a.pxPerDay - el.clientWidth / 2;
    }, []);
    const registerScroll = useCallback((el) => {
      scrollEls.current = scrollEls.current.filter((x) => x.isConnected);
      if (el && !scrollEls.current.includes(el)) {
        scrollEls.current.push(el);
        suppressAnchorUntil.current = performance.now() + 200;
        requestAnimationFrame(() => applyAnchor(el));
      }
    }, [applyAnchor]);
    const onChartScroll = useCallback((e) => {
      const el = e.currentTarget;
      const left = el.scrollLeft;
      scrollEls.current.forEach((x) => {
        if (x !== el && x.isConnected && Math.abs(x.scrollLeft - left) > 0.5) x.scrollLeft = left;
      });
      const a = axisRef.current;
      if (!a || performance.now() < suppressAnchorUntil.current) return;
      if (left + el.clientWidth >= el.scrollWidth - 2) {
        anchorRef.current = null;
        return;
      }
      const idx = Math.min(a.dates.length - 1, Math.max(0, Math.floor((left + el.clientWidth / 2 - a.leftGutter) / a.pxPerDay)));
      anchorRef.current = a.dates[idx];
    }, []);
    const axis = useMemo(() => ({
      ...makeDashAxis(axisDates, view, viewportW),
      register: registerScroll,
      onScroll: onChartScroll
    }), [axisDates, view, viewportW, registerScroll, onChartScroll]);
    axisRef.current = axis;
    useLayoutEffect(() => {
      suppressAnchorUntil.current = performance.now() + 200;
      scrollEls.current = scrollEls.current.filter((x) => x.isConnected);
      scrollEls.current.forEach(applyAnchor);
    }, [axis.width, axis.pxPerDay, axisDates[0], applyAnchor]);
    if (!bmr) return /* @__PURE__ */ React.createElement(EmptyState, { icon: ICONS.settings, text: "Enter your weight, height, age and sex in Setup to calculate a baseline." });
    if (!rows.length || rows.every((r) => r.activityCount === 0 && r.intake === null)) {
      return /* @__PURE__ */ React.createElement(EmptyState, { icon: ICONS.activity, text: "Pull training data from intervals.icu and import a nutrition CSV to see your energy balance." });
    }
    const rowsByDate = {};
    for (const r of rows) rowsByDate[r.date] = r;
    const energyRows = alignToAxis(axis.dates, rowsByDate);
    const todayKeyForRate = todayKey;
    const rateRows = energyRows.map((r) => r.blank ? r : {
      ...r,
      // Future days all share today's window, so the actual rate stops at today
      // (the goal rate carries on through the forward days).
      actualRate: !r.isFutureOrToday || r.date === todayKeyForRate ? r.actualRateKgWk !== null && r.actualRateKgWk !== void 0 ? kgToDisplay(r.actualRateKgWk, units) : null : null,
      goalRate: r.goalRateKgWk !== null && r.goalRateKgWk !== void 0 ? kgToDisplay(r.goalRateKgWk, units) : null
    });
    const weightRows = axis.dates.map((date) => {
      const w = weightLog[date];
      const win = [];
      for (let k = 0; k < 7; k++) {
        const v = weightLog[addDaysKey(date, -k)];
        if (v !== void 0 && v !== null) win.push(v);
      }
      const trend = win.length ? win.reduce((a, b) => a + b, 0) / win.length : null;
      return {
        date,
        label: fmtCalDate(date),
        weight: w !== void 0 && w !== null ? kgToDisplay(w, units) : null,
        weightTrend: trend !== null && date <= todayKey ? kgToDisplay(trend, units) : null,
        targetWeight: targetWeightKg !== null ? kgToDisplay(targetWeightKg, units) : null
      };
    });
    const hasWeight = weightRows.some((r) => r.weight !== null);
    const hasRate = rateRows.some((r) => r.actualRate !== null && r.actualRate !== void 0);
    const rateToday = [...rateRows].reverse().find((r) => r.actualRate !== null && r.actualRate !== void 0) || null;
    const trendToday = [...weightRows].reverse().find((r) => r.weightTrend !== null) || null;
    const gramsAxis = visibleMacros.carbs || visibleMacros.protein || visibleMacros.fat;
    const hasRecovery = !!recovery && (Object.keys(recovery.log || {}).length > 0 || (recovery.intervalsDays || []).some((d) => d.hrv != null || d.restingHR != null));
    const chartAvailability = {
      target: [true],
      gap: [true],
      weight: [hasWeight, "No weigh-ins logged yet (Log \u2192 Log weight)."],
      rate: [hasRate, "Needs a few weigh-ins first."],
      fitness: [!!fitness, "Connect intervals.icu in Setup \u2192 Connected Apps."],
      recovery: [hasRecovery, "No HRV or resting heart rate yet (Log \u2192 Log HRV & resting heart rate)."]
    };
    const chartToggles = DASH_CHARTS.map((c) => ({
      ...c,
      on: shownCharts[c.id],
      available: chartAvailability[c.id][0],
      why: chartAvailability[c.id][1]
    }));
    const show = (id) => shownCharts[id] && chartAvailability[id][0];
    const currentRate = rateToday ? {
      actual: rateToday.actualRate,
      goal: (_a = rateToday.goalRate) != null ? _a : 0,
      pct: trendToday ? rateToday.actualRate / trendToday.weightTrend * 100 : null
    } : null;
    return (
      // gridTemplateColumns is pinned to minmax(0, 1fr) rather than left as the
      // default "auto" — a card containing a chart pinned to a fixed pixel
      // width (days × px per day, easily 1000px+) would otherwise make its grid
      // track (and this whole column, and the page) blow out past the
      // viewport, since "auto" tracks size to their content's min-content
      // width. That silently broke the page's centering only while Dashboard
      // was open, since it's the only tab with fixed-width content this wide.
      /* @__PURE__ */ React.createElement("div", { ref: measureRef, style: { display: "grid", gap: 20, gridTemplateColumns: "minmax(0, 1fr)" } }, (summary.trainingMissingDays > 0 || summary.nutritionMissingDays > 0) && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, background: "rgba(232,163,61,0.1)", border: `1px solid ${amber}`, borderRadius: 6, padding: "12px 16px", fontSize: 12.5, alignItems: "flex-start" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.warn, size: 16, color: amber }), /* @__PURE__ */ React.createElement("div", null, summary.trainingMissingDays > 0 && /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("b", null, summary.trainingMissingDays), " day", summary.trainingMissingDays === 1 ? "" : "s", " with no training data synced yet (demand is a floor, not the full picture)."), summary.nutritionMissingDays > 0 && /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("b", null, summary.nutritionMissingDays), " day", summary.nutritionMissingDays === 1 ? "" : "s", " with no nutrition logged."))), rtStatus && /* @__PURE__ */ React.createElement(RaceTrainingPanel, { status: rtStatus, units, calibrating: rtCalibrating, calError: rtCalError, onRecalibrate: onRtRecalibrate }), (rtProjection || rtProjectionError) && /* @__PURE__ */ React.createElement(RaceTrainingProjection, { projection: rtProjection, error: rtProjectionError }), goalParams.sign !== 0 && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, background: "rgba(79,209,217,0.08)", border: `1px solid ${cyan}`, borderRadius: 6, padding: "12px 16px", fontSize: 12.5, alignItems: "flex-start" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.gauge, size: 16, color: cyan }), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("b", null, goalParams.label), " at ", goalParams.ratePct, "%/week.", trendCalibration && trendCorrection && !trendCorrection.insufficient && /* @__PURE__ */ React.createElement(React.Fragment, null, " Trend calibration is live: ", trendCorrection.correctionKcal >= 0 ? "+" : "", fmt(trendCorrection.correctionKcal), " kcal/day applied based on your actual ", fmt(kgToDisplay(trendCorrection.actualWeeklyRateKg, units), 2), " ", wUnit, "/wk trend."), trendCalibration && trendCorrection && trendCorrection.insufficient && /* @__PURE__ */ React.createElement(React.Fragment, null, " Log weight for ~10+ days to enable trend-based calibration (", trendCorrection.n, " logged so far)."))), weightGoalStatus && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, background: SEVERITY_BG[weightGoalStatus.severity], border: `1px solid ${SEVERITY_COLOR[weightGoalStatus.severity]}`, borderRadius: 6, padding: "12px 16px", fontSize: 12.5, alignItems: "flex-start" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.warn, size: 16, color: SEVERITY_COLOR[weightGoalStatus.severity] }), /* @__PURE__ */ React.createElement("div", null, formatWeightGoalMessage(weightGoalStatus, units))), !summary.noIntake && /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 } }, /* @__PURE__ */ React.createElement(StatCard, { label: "Avg. daily target", value: `${fmt(summary.avgTarget)} kcal`, color: cyan }), /* @__PURE__ */ React.createElement(StatCard, { label: "Avg. daily intake", value: `${fmt(summary.avgIntake)} kcal`, color: paper }), /* @__PURE__ */ React.createElement(StatCard, { label: "Avg. gap", value: `${summary.avgGap >= 0 ? "+" : ""}${fmt(summary.avgGap)} kcal`, color: summary.avgGap < -200 ? coral : summary.avgGap > 200 ? amber : mint }), /* @__PURE__ */ React.createElement(StatCard, { label: "Off-target days", value: `${summary.deficitDays} / ${summary.trackedDays}`, color: summary.deficitDays > summary.trackedDays / 3 ? coral : dim })), /* @__PURE__ */ React.createElement(DashViewBar, { view, onViewChange, rangeDays, charts: chartToggles, onToggleChart: toggleChart }), !DASH_CHARTS.some((c) => show(c.id)) && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, padding: "4px 4px" } }, "All charts are hidden. Turn them on under Charts above."), show("target") && /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: "20px 20px 16px" } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12, padding: "0 4px" } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, position: "relative" } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14 } }, "Target vs. intake"), /* @__PURE__ */ React.createElement(
        "button",
        {
          onClick: () => setShowInfoPopout((v) => !v),
          title: "About these targets",
          style: { width: 17, height: 17, borderRadius: "50%", border: `1px solid ${dim}`, background: "transparent", color: dim, fontSize: 10.5, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0, lineHeight: 1, fontStyle: "italic", fontFamily: "serif" }
        },
        "i"
      ), showInfoPopout && /* @__PURE__ */ React.createElement(FuelingInfoPopout, { proteinGPerKg, recreational: recreationalCarbs, onClose: () => setShowInfoPopout(false) })), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 6, flexWrap: "wrap" } }, [["carbs", "Carbs", mint], ["protein", "Protein", lavender], ["fat", "Fat", gold]].map(([key, label, color]) => /* @__PURE__ */ React.createElement(
        "button",
        {
          key,
          onClick: () => setVisibleMacros((v) => ({ ...v, [key]: !v[key] })),
          style: visibleMacros[key] ? { padding: "5px 11px", borderRadius: 20, fontWeight: 700, fontSize: 11.5, cursor: "pointer", border: "none", background: color, color: ink } : { padding: "5px 11px", borderRadius: 20, fontWeight: 600, fontSize: 11.5, cursor: "pointer", border: `1px solid ${line}`, background: "transparent", color: dim }
        },
        label
      )), /* @__PURE__ */ React.createElement(
        "button",
        {
          onClick: () => setShowFuelingRef((v) => !v),
          style: showFuelingRef ? { padding: "5px 11px", borderRadius: 20, fontWeight: 700, fontSize: 11.5, cursor: "pointer", border: "none", background: amber, color: ink } : { padding: "5px 11px", borderRadius: 20, fontWeight: 600, fontSize: 11.5, cursor: "pointer", border: `1px solid ${line}`, background: "transparent", color: dim }
        },
        "Fueling ref"
      ))), /* @__PURE__ */ React.createElement(DashChartScroll, { axis }, /* @__PURE__ */ React.createElement(ComposedChart, { width: axis.width, height: 280, data: energyRows, margin: dashMargin(gramsAxis) }, /* @__PURE__ */ React.createElement(CartesianGrid, { stroke: line, vertical: false }), dashXAxis(axis), dashYAxis({ yAxisId: "kcal" }), gramsAxis && /* @__PURE__ */ React.createElement(YAxis, { yAxisId: "grams", orientation: "right", width: DASH_RIGHT_W, tick: { fill: dim, fontSize: 11, fontFamily: mono }, axisLine: false, tickLine: false, label: { value: "grams", angle: 90, position: "insideRight", fill: dim, fontSize: 10 } }), /* @__PURE__ */ React.createElement(Tooltip, { content: floatingTooltip(/* @__PURE__ */ React.createElement(TargetStackTooltip, null), axis.pxPerDay / 2) }), /* @__PURE__ */ React.createElement(Bar, { isAnimationActive: false, yAxisId: "kcal", dataKey: "demand", name: "Modeled TDEE (kcal)", fill: panel2, stroke: line, strokeWidth: 1, radius: [2, 2, 0, 0] }), /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, yAxisId: "kcal", type: "monotone", dataKey: "target", name: "Target (kcal)", stroke: cyan, strokeWidth: 2, dot: false, strokeDasharray: goalParams.sign !== 0 ? "5 3" : void 0, connectNulls: true }), /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, yAxisId: "kcal", type: "monotone", dataKey: "intake", name: "Intake (kcal)", stroke: amber, strokeWidth: 2.2, dot: { r: 2.5, fill: amber }, connectNulls: true }), visibleMacros.carbs && /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, yAxisId: "grams", type: "monotone", dataKey: "carbs", name: "Carbs actual (g)", stroke: mint, strokeWidth: 2, dot: { r: 2, fill: mint }, connectNulls: true }), visibleMacros.carbs && /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, yAxisId: "grams", type: "monotone", dataKey: "carbTargetG", name: "Carbs target (g)", stroke: mint, strokeWidth: 1.5, strokeDasharray: "4 3", dot: false, connectNulls: true }), visibleMacros.protein && /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, yAxisId: "grams", type: "monotone", dataKey: "protein", name: "Protein actual (g)", stroke: lavender, strokeWidth: 2, dot: { r: 2, fill: lavender }, connectNulls: true }), visibleMacros.protein && /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, yAxisId: "grams", type: "monotone", dataKey: "proteinTargetG", name: "Protein target (g)", stroke: lavender, strokeWidth: 1.5, strokeDasharray: "4 3", dot: false, connectNulls: true }), visibleMacros.fat && /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, yAxisId: "grams", type: "monotone", dataKey: "fat", name: "Fat actual (g)", stroke: gold, strokeWidth: 2, dot: { r: 2, fill: gold }, connectNulls: true }), visibleMacros.fat && /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, yAxisId: "grams", type: "monotone", dataKey: "fatTargetG", name: "Fat target (g)", stroke: gold, strokeWidth: 1.5, strokeDasharray: "4 3", dot: false, connectNulls: true }))), showFuelingRef && /* @__PURE__ */ React.createElement(FuelingReferencePanel, { fuelingByTier, recreational: recreationalCarbs })), show("gap") && /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: "20px 20px 8px" } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14, marginBottom: 12, padding: "0 4px" } }, "Daily gap (intake \u2212 target)"), /* @__PURE__ */ React.createElement(DashChartScroll, { axis }, /* @__PURE__ */ React.createElement(ComposedChart, { width: axis.width, height: 200, data: energyRows, margin: dashMargin() }, /* @__PURE__ */ React.createElement(CartesianGrid, { stroke: line, vertical: false }), dashXAxis(axis), dashYAxis(), /* @__PURE__ */ React.createElement(ReferenceLine, { y: 0, stroke: dim }), /* @__PURE__ */ React.createElement(Tooltip, { content: floatingTooltip(/* @__PURE__ */ React.createElement(CustomTooltip, null), axis.pxPerDay / 2) }), /* @__PURE__ */ React.createElement(Bar, { isAnimationActive: false, dataKey: "gap", name: "Gap (kcal)", radius: [2, 2, 2, 2] }, energyRows.map((r, i) => /* @__PURE__ */ React.createElement(Cell, { key: i, fill: r.gap == null ? line : r.gap < -200 ? coral : r.gap > 200 ? amber : mint })))))), show("weight") && /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: "20px 20px 8px" } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12, padding: "0 4px" } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14 } }, "Body weight"), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 6, flexWrap: "wrap" } }, [["actual", "Actual", dim], ["rollingAvg", "7-day avg", cyan], ...targetWeightKg !== null ? [["target", "Target", gold]] : []].map(([key, label, color]) => /* @__PURE__ */ React.createElement(
        "button",
        {
          key,
          onClick: () => setVisibleWeightSeries((v) => ({ ...v, [key]: !v[key] })),
          style: visibleWeightSeries[key] ? { padding: "5px 11px", borderRadius: 20, fontWeight: 700, fontSize: 11.5, cursor: "pointer", border: "none", background: color, color: ink } : { padding: "5px 11px", borderRadius: 20, fontWeight: 600, fontSize: 11.5, cursor: "pointer", border: `1px solid ${line}`, background: "transparent", color: dim }
        },
        label
      )))), /* @__PURE__ */ React.createElement(DashChartScroll, { axis }, /* @__PURE__ */ React.createElement(ComposedChart, { width: axis.width, height: 200, data: weightRows, margin: dashMargin() }, /* @__PURE__ */ React.createElement(CartesianGrid, { stroke: line, vertical: false }), dashXAxis(axis), dashYAxis({ domain: [(lo) => Math.floor(lo - 1), (hi) => Math.ceil(hi + 1)] }), dashBandAnchor(), /* @__PURE__ */ React.createElement(Tooltip, { content: floatingTooltip(/* @__PURE__ */ React.createElement(CustomTooltip, null), axis.pxPerDay / 2) }), visibleWeightSeries.actual && /* @__PURE__ */ React.createElement(Line, { type: "monotone", dataKey: "weight", name: `Weight (${wUnit})`, stroke: dim, strokeWidth: 1, dot: { r: axis.pxPerDay < 5 ? 1.5 : 2.5, fill: dim }, connectNulls: false, isAnimationActive: false }), visibleWeightSeries.rollingAvg && /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, type: "monotone", dataKey: "weightTrend", name: `7-day avg (${wUnit})`, stroke: cyan, strokeWidth: 2.2, dot: false, connectNulls: true }), visibleWeightSeries.target && targetWeightKg !== null && /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, type: "monotone", dataKey: "targetWeight", name: `Target (${wUnit})`, stroke: gold, strokeWidth: 2, strokeDasharray: "6 3", dot: false, connectNulls: true })))), show("rate") && /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: "20px 20px 8px" } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12, padding: "0 4px" } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14 } }, "Weight-change rate"), currentRate && /* @__PURE__ */ React.createElement("div", { style: { fontFamily: mono, fontSize: 12, color: dim } }, "now ", /* @__PURE__ */ React.createElement("b", { style: { color: currentRate.actual >= 0 ? mint : coral } }, currentRate.actual >= 0 ? "+" : "", fmt(currentRate.actual, 2), " ", wUnit, "/wk"), currentRate.pct !== null ? ` (${currentRate.pct >= 0 ? "+" : ""}${fmt(currentRate.pct, 2)}%/wk)` : "", " ", "vs goal ", currentRate.goal >= 0 ? "+" : "", fmt(currentRate.goal, 2), " ", wUnit, "/wk")), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, margin: "0 4px 10px", lineHeight: 1.5 } }, "Linear fit over each day's ", targetWindowDays, "-day weigh-in window (the same one trend calibration uses)."), /* @__PURE__ */ React.createElement(DashChartScroll, { axis }, /* @__PURE__ */ React.createElement(ComposedChart, { width: axis.width, height: 180, data: rateRows, margin: dashMargin() }, /* @__PURE__ */ React.createElement(CartesianGrid, { stroke: line, vertical: false }), dashXAxis(axis), dashYAxis({ tickFormatter: (v) => fmt(v, 2) }), dashBandAnchor(), /* @__PURE__ */ React.createElement(Tooltip, { content: floatingTooltip(/* @__PURE__ */ React.createElement(CustomTooltip, null), axis.pxPerDay / 2) }), /* @__PURE__ */ React.createElement(ReferenceLine, { y: 0, stroke: dim }), /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, type: "monotone", dataKey: "actualRate", name: `Actual (${wUnit}/wk)`, stroke: cyan, strokeWidth: 2.2, dot: false, connectNulls: true }), /* @__PURE__ */ React.createElement(Line, { isAnimationActive: false, type: "stepAfter", dataKey: "goalRate", name: `Goal (${wUnit}/wk)`, stroke: gold, strokeWidth: 2, strokeDasharray: "6 3", dot: false, connectNulls: true })))), show("fitness") && /* @__PURE__ */ React.createElement(FitnessFatigueCard, { ...fitness, axis }), show("recovery") && /* @__PURE__ */ React.createElement(RecoveryCard, { ...recovery, axis, viewDays: view }), /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: 20 } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14, marginBottom: 12 } }, "Daily breakdown"), /* @__PURE__ */ React.createElement("div", { style: { maxHeight: 480, overflow: "auto" } }, /* @__PURE__ */ React.createElement("table", { className: "data" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Date"), /* @__PURE__ */ React.createElement("th", null, "Data"), /* @__PURE__ */ React.createElement("th", null, "Weight"), /* @__PURE__ */ React.createElement("th", null, "BMR"), /* @__PURE__ */ React.createElement("th", null, "Baseline"), /* @__PURE__ */ React.createElement("th", null, "Training"), /* @__PURE__ */ React.createElement("th", null, "EPOC"), /* @__PURE__ */ React.createElement("th", null, "Fatigue+"), /* @__PURE__ */ React.createElement("th", null, "Demand"), /* @__PURE__ */ React.createElement("th", null, "Target"), /* @__PURE__ */ React.createElement("th", null, "Intake"), /* @__PURE__ */ React.createElement("th", null, "Gap"), /* @__PURE__ */ React.createElement("th", null, "TSB"), /* @__PURE__ */ React.createElement("th", null, "Carbs (g)"), /* @__PURE__ */ React.createElement("th", null, "Protein (g)"), /* @__PURE__ */ React.createElement("th", null, "Fat (g)"))), /* @__PURE__ */ React.createElement("tbody", null, rows.slice().reverse().map((r) => {
        var _a2, _b, _c;
        return /* @__PURE__ */ React.createElement("tr", { key: r.date }, /* @__PURE__ */ React.createElement("td", null, r.label), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left" } }, /* @__PURE__ */ React.createElement("span", { style: { display: "inline-flex", gap: 5 } }, /* @__PURE__ */ React.createElement(
          "span",
          {
            title: r.trainingMissing ? "No training data synced for this day" : r.stackedKcal > 0 ? `Training data from ${r.source === "intervals" ? "intervals.icu" : "Strava"}, plus ${r.stackedSessions.map((x) => `${x.activityType} ${x.durationMin}m`).join(", ")} still planned (~${fmt(r.stackedKcal)} kcal) \u2014 replaced automatically once synced` : r.source === "strava" ? "Training data from Strava" : r.source === "intervals" ? "Training data from intervals.icu (fallback)" : r.source === "planned" ? "Estimated from your training schedule \u2014 replaced automatically once synced" : "No training expected",
            style: {
              width: 7,
              height: 7,
              borderRadius: "50%",
              background: r.trainingMissing ? coral : r.source === "planned" ? cyan : r.source ? mint : line,
              display: "inline-block",
              ...r.stackedKcal > 0 ? { boxShadow: `0 0 0 2px ${cyan}` } : null
            }
          }
        ), /* @__PURE__ */ React.createElement(
          "span",
          {
            title: r.nutritionMissing ? "No nutrition logged for this day" : r.nutritionSource === "macrosfirst" ? "Nutrition from MacrosFirst" : "Nutrition entered manually",
            style: { width: 7, height: 7, borderRadius: "50%", background: r.nutritionMissing ? coral : r.intake !== null ? r.nutritionSource === "macrosfirst" ? amber : mint : line, display: "inline-block" }
          }
        ), /* @__PURE__ */ React.createElement(
          "span",
          {
            title: r.weightMissing ? "No weight logged for this day (using Setup default)" : "Weight logged",
            style: { width: 7, height: 7, borderRadius: "50%", background: r.weightMissing ? line : mint, display: "inline-block" }
          }
        ), r.preloading && !r.raceLoading && /* @__PURE__ */ React.createElement("span", { title: `Pre-loading carbs for tomorrow's ${((_a2 = r.preloadSession) == null ? void 0 : _a2.activityType) || "session"}${r.borrowedKcal > 5 ? ` \u2014 borrowing ${fmt(r.borrowedKcal)} kcal from tomorrow's target` : ""}` }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.flame, size: 10, color: amber })), r.repaidKcal > 5 && /* @__PURE__ */ React.createElement("span", { title: `Repaying ${fmt(r.repaidKcal)} kcal borrowed by yesterday's pre-load` }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.gauge, size: 10, color: dim })), r.raceLoading && /* @__PURE__ */ React.createElement("span", { title: `Carb-loading ahead of ${((_b = r.race) == null ? void 0 : _b.notes) || ((_c = r.race) == null ? void 0 : _c.activityType) + " race"} in ${r.race ? daysBetween(r.date, r.race.raceDate) : "?"}d` }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.flame, size: 10, color: gold })))), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, r.weight !== null ? `${fmt(kgToDisplay(r.weight, units), 1)}${wUnit}` : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, fmt(r.bmr)), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, fmt(r.baseline)), /* @__PURE__ */ React.createElement("td", null, r.exerciseKcal ? fmt(r.exerciseKcal) : r.trainingMissing ? /* @__PURE__ */ React.createElement("span", { style: { color: coral } }, "?") : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, r.epocKcal ? fmt(r.epocKcal) : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, r.fatigueBuffer ? fmt(r.fatigueBuffer) : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, fmt(r.demand)), /* @__PURE__ */ React.createElement("td", { style: { color: cyan, fontWeight: 600 } }, fmt(r.target)), /* @__PURE__ */ React.createElement("td", { style: { color: amber } }, r.intake !== null ? fmt(r.intake) : r.nutritionMissing ? /* @__PURE__ */ React.createElement("span", { style: { color: coral } }, "?") : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { color: r.gap === null ? dim : r.gap < -200 ? coral : r.gap > 200 ? amber : mint, fontWeight: 600 } }, r.gap !== null ? `${r.gap >= 0 ? "+" : ""}${fmt(r.gap)}` : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, r.tsb !== null ? fmt(r.tsb, 1) : "\u2014"), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement(MacroCell, { actual: r.carbs, target: r.carbTargetG })), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement(MacroCell, { actual: r.protein, target: r.proteinTargetG })), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement(MacroCell, { actual: r.fat, target: r.fatTargetG })));
      }))))))
    );
  }
  function rtZoneList(zones) {
    const z = [...zones].sort((a, b) => a - b);
    const parts = [];
    for (let i = 0; i < z.length; i++) {
      let j = i;
      while (j + 1 < z.length && z[j + 1] === z[j] + 1) j++;
      parts.push(j > i ? `Z${z[i]}\u2013Z${z[j]}` : `Z${z[i]}`);
      i = j;
    }
    return parts.join(", ");
  }
  function RtReadiness({ cal, compact }) {
    const eb = cal.energyBalance || {};
    const r = eb.readiness || { requirements: [], progress: 0 };
    const sc = cal.sessionCost || {};
    const readyTypes = ACTIVITY_TYPES.filter((t) => sc[t] && sc[t].readyZones && sc[t].readyZones.length);
    const learningTypes = ACTIVITY_TYPES.filter((t) => sc[t] && sc[t].n > 0 && !(sc[t].readyZones || []).length);
    const pct = Math.round((r.progress || 0) * 100);
    return /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, lineHeight: 1.6 } }, !(cal.status && cal.status.active) && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, marginBottom: 6 } }, /* @__PURE__ */ React.createElement("span", { style: { flexShrink: 0 } }, "NEAT / EPOC model"), /* @__PURE__ */ React.createElement("div", { style: { flex: 1, height: 6, background: panel2, border: `1px solid ${line}`, borderRadius: 3, overflow: "hidden", minWidth: 80 } }, /* @__PURE__ */ React.createElement("div", { style: { width: `${pct}%`, height: "100%", background: pct >= 100 ? mint : amber } })), /* @__PURE__ */ React.createElement("span", { style: { fontFamily: mono, color: dim } }, pct, "%")), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 2, marginBottom: 8 } }, r.requirements.map((q) => /* @__PURE__ */ React.createElement("div", { key: q.key, style: { display: "flex", gap: 8, color: q.ok ? dim : paper, fontSize: 12 } }, /* @__PURE__ */ React.createElement("span", { style: { color: q.ok ? mint : amber, width: 12 } }, q.ok ? "\u2713" : "\u25CB"), /* @__PURE__ */ React.createElement("span", null, q.key === "precision" ? /* @__PURE__ */ React.createElement(React.Fragment, null, "Daily expenditure pinned to \xB1", q.have !== null && q.have !== void 0 ? fmt(q.have) : "\u2014", " kcal (needs \xB1", fmt(q.need), " or better)") : q.key === "logging" ? /* @__PURE__ */ React.createElement(React.Fragment, null, fmt(q.have), "% of days food-logged (needs ", q.need, "%)") : /* @__PURE__ */ React.createElement(React.Fragment, null, fmt(q.have), " ", q.label, " (needs ", q.need, ")")))))), /* @__PURE__ */ React.createElement("div", { style: { color: dim, fontSize: 12 } }, "Personal session costs in use:", " ", readyTypes.length ? readyTypes.map((t) => /* @__PURE__ */ React.createElement("span", { key: t, style: { color: paper } }, t, " ", rtZoneList(sc[t].readyZones))).reduce((acc, el, i) => i ? [...acc, " \xB7 ", el] : [el], []) : /* @__PURE__ */ React.createElement("span", null, "none yet"), !compact && learningTypes.length > 0 && /* @__PURE__ */ React.createElement(React.Fragment, null, " \xB7 still learning ", learningTypes.map((t) => `${t} (${sc[t].n} session${sc[t].n === 1 ? "" : "s"}${sc[t].nWithHr < sc[t].n ? `, ${sc[t].nWithHr} with HR` : ""})`).join(", ")), ". Other sessions use the standard estimate."));
  }
  function RtBurnRatesToggle({ cal }) {
    const [open, setOpen] = useState(() => localStorage.getItem("rt-burn-rates-open") === "1");
    const toggle = () => setOpen((v) => {
      localStorage.setItem("rt-burn-rates-open", v ? "0" : "1");
      return !v;
    });
    const sc = cal.sessionCost || {};
    const inUse = ACTIVITY_TYPES.reduce((n, t) => n + (sc[t] && sc[t].readyZones || []).length, 0);
    return /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14 } }, /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: toggle, style: { padding: "4px 10px", fontSize: 11.5 } }, open ? "Hide" : "Show", " your burn rates by sport and heart-rate zone (", inUse, " of ", ACTIVITY_TYPES.length * 5, " in use)"), open && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 8 } }, /* @__PURE__ */ React.createElement(RtBurnRateTable, { cal })));
  }
  const COACH_STANCES = ["conservative", "balanced", "aggressive"];
  const COACH_VERDICT = {
    push: { label: "PUSH", color: mint },
    on_track: { label: "ON TRACK", color: cyan },
    hold: { label: "HOLD", color: amber },
    back_off: { label: "BACK OFF", color: coral }
  };
  const COACH_SEVERITY = { warn: coral, watch: amber, info: cyan, good: mint };
  const COACH_FEASIBILITY = {
    realistic: { label: "realistic", color: mint },
    stretch: { label: "stretch", color: cyan },
    ambitious: { label: "ambitious", color: amber },
    unlikely: { label: "unlikely", color: coral },
    insufficient_data: { label: "not enough data", color: dim },
    no_goal: { label: "no goal yet", color: dim }
  };
  const COACH_ASSESSMENT = {
    on_track: { label: "training on course", color: mint },
    at_risk: { label: "at risk", color: amber },
    off_track: { label: "off course", color: coral },
    too_early: { label: "too early to tell", color: dim }
  };
  const COACH_HORIZON = { today: "Today", this_week: "This week", this_block: "This block" };
  const COACH_PHASE = { base: "base", build: "build", peak: "peak", taper: "taper", race_week: "race week" };
  const COACH_POLL_MS = 2e3;
  function parseGoalTime(text) {
    const t = String(text || "").trim();
    const m = t.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
    if (!m) return null;
    const h = +m[1], mi = +m[2], s = +(m[3] || 0);
    if (mi >= 60 || s >= 60) return null;
    return h * 3600 + mi * 60 + s || null;
  }
  function fmtGoalTime(sec) {
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = Math.round(sec % 60);
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  function readCoachDismissed() {
    try {
      return JSON.parse(localStorage.getItem("coach-dismissed") || "{}") || {};
    } catch {
      return {};
    }
  }
  function coachSuggestionKey(s) {
    return `${s.kind}:${s.raceId || ""}:${s.key}:${s.value}`;
  }
  function fmtSettingValue(v, unit, step) {
    if (typeof v === "boolean") return v ? "on" : "off";
    const n = typeof v === "number" ? v : parseFloat(v);
    if (typeof v === "string" && isNaN(n)) return v;
    if (isNaN(n)) return String(v);
    const decimals = step && step < 1 ? (String(step).split(".")[1] || "").length : 0;
    const u = unit === "days" && n === 1 ? "day" : unit;
    return `${fmt(n, decimals)}${u ? ` ${u}` : ""}`;
  }
  function CoachChip({ color, children, title }) {
    return /* @__PURE__ */ React.createElement("span", { title, style: {
      fontFamily: mono,
      fontSize: 10.5,
      fontWeight: 600,
      padding: "2px 7px",
      borderRadius: 3,
      border: `1px solid ${color}`,
      color,
      whiteSpace: "nowrap"
    } }, children);
  }
  function RaceGoalFields({ form, setForm, compact = false }) {
    const bad = (form.goalTime || "").trim() && !parseGoalTime(form.goalTime);
    return /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 100%", display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end", marginTop: compact ? 0 : 4 } }, /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 120px" } }, /* @__PURE__ */ React.createElement(Field, { label: "Goal finish time" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        value: form.goalTime || "",
        placeholder: "h:mm:ss",
        onChange: (e) => setForm((f) => ({ ...f, goalTime: e.target.value })),
        style: bad ? { borderColor: coral } : null
      }
    ))), /* @__PURE__ */ React.createElement("div", { style: { flex: "0 1 110px" } }, /* @__PURE__ */ React.createElement(Field, { label: "Priority" }, /* @__PURE__ */ React.createElement("select", { className: "inp", value: form.goalPriority || "", onChange: (e) => setForm((f) => ({ ...f, goalPriority: e.target.value })) }, /* @__PURE__ */ React.createElement("option", { value: "" }, "\u2014"), /* @__PURE__ */ React.createElement("option", { value: "A" }, "A (target race)"), /* @__PURE__ */ React.createElement("option", { value: "B" }, "B"), /* @__PURE__ */ React.createElement("option", { value: "C" }, "C (training race)")))), !compact && /* @__PURE__ */ React.createElement("div", { style: { flex: "0 1 120px" } }, /* @__PURE__ */ React.createElement(Field, { label: "Distance (km, optional)" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        type: "number",
        min: "0",
        step: "0.1",
        value: form.raceDistanceKm || "",
        placeholder: "from name",
        onChange: (e) => setForm((f) => ({ ...f, raceDistanceKm: e.target.value }))
      }
    ))), /* @__PURE__ */ React.createElement("div", { style: { flex: "2 1 220px" } }, /* @__PURE__ */ React.createElement(Field, { label: "Course & goal notes (optional)" }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        value: form.goalNotes || "",
        placeholder: "e.g. hilly bike, hot; last year 5:52",
        onChange: (e) => setForm((f) => ({ ...f, goalNotes: e.target.value }))
      }
    ))), bad && /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 100%", fontSize: 11, color: coral } }, "Use hours and minutes, like 5:30 or 3:05:30."));
  }
  function CoachGoalQuestion({ q, race, onSaveRace }) {
    const [form, setForm] = useState({ goalTime: "", goalPriority: (race == null ? void 0 : race.goalPriority) || "", goalNotes: (race == null ? void 0 : race.goalNotes) || "" });
    const ok = !!parseGoalTime(form.goalTime);
    if (!race) return null;
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, fontWeight: 600 } }, q.question), q.why && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 2 } }, q.why), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, alignItems: "end", flexWrap: "wrap", marginTop: 4 } }, /* @__PURE__ */ React.createElement(RaceGoalFields, { form, setForm, compact: true }), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-primary",
        disabled: !ok,
        style: { marginBottom: 10 },
        onClick: () => onSaveRace(race, {
          goalTime: fmtGoalTime(parseGoalTime(form.goalTime)),
          goalPriority: form.goalPriority || void 0,
          goalNotes: form.goalNotes.trim() || void 0
        })
      },
      "Save goal"
    )));
  }
  function CoachTextQuestion({ q, onAnswer }) {
    const [text, setText] = useState("");
    const [busy, setBusy] = useState(false);
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, fontWeight: 600 } }, q.question), q.why && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 2 } }, q.why), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, marginTop: 6 } }, /* @__PURE__ */ React.createElement(
      "input",
      {
        className: "inp",
        value: text,
        onChange: (e) => setText(e.target.value),
        style: { flex: 1 },
        placeholder: "Your answer (used in the next AI review)"
      }
    ), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        disabled: !text.trim() || busy,
        onClick: async () => {
          setBusy(true);
          try {
            await onAnswer(q, text.trim());
            setText("");
          } finally {
            setBusy(false);
          }
        }
      },
      "Answer"
    )));
  }
  function CoachRaceRow({ o, race, onEditGoal }) {
    const feas = COACH_FEASIBILITY[o.goalFeasibility] || COACH_FEASIBILITY.no_goal;
    const asm = COACH_ASSESSMENT[o.assessment];
    const pred = o.predicted;
    return /* @__PURE__ */ React.createElement("div", { style: { padding: "10px 12px", border: `1px solid ${line}`, borderRadius: 5, background: panel2 } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.trophy, size: 13, color: gold }), /* @__PURE__ */ React.createElement("b", { style: { fontSize: 13 } }, o.name), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11.5, color: dim } }, o.date, " \xB7 ", o.daysOut, " days \xB7 ", COACH_PHASE[o.phase] || o.phase), (race == null ? void 0 : race.goalPriority) && /* @__PURE__ */ React.createElement(CoachChip, { color: lavender }, race.goalPriority, "-RACE"), /* @__PURE__ */ React.createElement("span", { style: { flex: 1 } }), asm && /* @__PURE__ */ React.createElement(CoachChip, { color: asm.color }, asm.label.toUpperCase()), /* @__PURE__ */ React.createElement(CoachChip, { color: feas.color, title: "Goal feasibility" }, o.goalTime ? `GOAL ${o.goalTime} \xB7 ${feas.label.toUpperCase()}` : feas.label.toUpperCase()), race && /* @__PURE__ */ React.createElement("button", { className: "btn-link", onClick: () => onEditGoal(race), style: { fontSize: 11.5 } }, o.goalTime ? "Edit goal" : "Set goal")), pred && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 6 } }, "Rough estimate from training: ", /* @__PURE__ */ React.createElement("b", { style: { color: "inherit" } }, pred.time), pred.splits && ` (swim ${pred.splits.swim}, bike ${pred.splits.bike}, run ${pred.splits.run}, T ${pred.splits.transitions})`, " ", "\xB7 ", pred.basis), o.reasoning && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, marginTop: 6, lineHeight: 1.5 } }, o.reasoning), (race == null ? void 0 : race.goalNotes) && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginTop: 4 } }, "Notes: ", race.goalNotes));
  }
  function CoachSuggestion({ s, current, onApply, onDismiss }) {
    return /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 12px", border: `1px solid ${line}`, borderRadius: 5, background: panel2 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.settings, size: 14, color: cyan }), /* @__PURE__ */ React.createElement("div", { style: { flex: 1, fontSize: 12.5 } }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("b", null, s.label), s.kind === "race" && /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, " \xB7 ", s.raceName), ":", " ", fmtSettingValue(current, s.unit, s.step), " \u2192 ", /* @__PURE__ */ React.createElement("b", { style: { color: cyan } }, fmtSettingValue(s.value, s.unit, s.step)), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 10.5, color: dim, marginLeft: 6 } }, s.source === "coach" ? "AI coach" : "rule")), s.reason && /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginTop: 3, lineHeight: 1.45 } }, s.reason)), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: () => onApply(s), style: { padding: "4px 10px", fontSize: 12 } }, "Apply"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => onDismiss(s), style: { padding: "4px 10px", fontSize: 12 } }, "Dismiss"));
  }
  const HISTORY_SOURCE = {
    manual: { label: "You", color: cyan },
    coach: { label: "Coach", color: lavender },
    "plan import": { label: "Plan import", color: gold },
    restore: { label: "Restore", color: mint },
    existing: { label: "Before history", color: dim }
  };
  function fmtHistoryWhen(sec) {
    return new Date(sec * 1e3).toLocaleString(void 0, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function ScheduleHistoryCard({ schedule, onRestored, limit = 12 }) {
    const [versions, setVersions] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(null);
    const [all, setAll] = useState(false);
    const load = useCallback(async () => {
      try {
        const res = await fetch("/api/schedule/history");
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `History unavailable (${res.status}).`);
        setVersions(data.versions || []);
        setError(null);
      } catch (e) {
        setError(e.message);
      }
    }, []);
    useEffect(() => {
      const t = setTimeout(load, versions ? 1200 : 0);
      return () => clearTimeout(t);
    }, [schedule]);
    const restore = async (v) => {
      const what = v.pinned ? "your plan from before the coach's changes" : `the version from ${fmtHistoryWhen(v.at)}`;
      if (!confirm(`Put back ${what}?

The current schedule is kept in this history, so you can switch back.`)) return;
      setBusy(v.id);
      setError(null);
      try {
        const res = await fetch("/api/schedule/history/restore", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: v.id })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Restore failed (${res.status}).`);
        onRestored(data.schedule);
        await load();
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(null);
      }
    };
    const pinned = (versions || []).find((v) => v.pinned && !v.current);
    const shown = (versions || []).slice(0, all ? void 0 : limit);
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: dim, lineHeight: 1.5 } }, "Every change to your schedule is kept here: your own edits (a burst of edits counts as one), the coach's, plan imports and restores. Restoring keeps the current schedule in the history too."), error && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, error), pinned && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, marginTop: 12, padding: "10px 12px", border: `1px solid ${lavender}`, borderRadius: 5 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.undo, size: 14, color: lavender }), /* @__PURE__ */ React.createElement("span", { style: { flex: 1, fontSize: 12.5 } }, /* @__PURE__ */ React.createElement("b", null, "Your plan before the coach's changes"), " ", /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, "\xB7 ", fmtHistoryWhen(pinned.at))), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", disabled: busy === pinned.id, onClick: () => restore(pinned), style: { padding: "4px 10px", fontSize: 12 } }, "Revert to it")), versions && !versions.length && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginTop: 10 } }, "No changes recorded yet."), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 6, marginTop: 12 } }, shown.map((v) => {
      const src = HISTORY_SOURCE[v.source] || HISTORY_SOURCE.manual;
      const sm = v.summary || {};
      const delta = [sm.added ? `+${sm.added}` : null, sm.removed ? `\u2212${sm.removed}` : null, sm.changed ? `~${sm.changed}` : null].filter(Boolean).join(" ");
      return /* @__PURE__ */ React.createElement("div", { key: v.id, style: {
        display: "flex",
        alignItems: "center",
        gap: 8,
        fontSize: 12.5,
        padding: "6px 10px",
        borderRadius: 4,
        background: v.current ? panel2 : "transparent",
        border: `1px solid ${v.current ? line : "transparent"}`
      } }, /* @__PURE__ */ React.createElement("span", { style: { minWidth: 112, color: dim, fontSize: 11.5 } }, fmtHistoryWhen(v.at)), /* @__PURE__ */ React.createElement(CoachChip, { color: src.color }, src.label.toUpperCase()), /* @__PURE__ */ React.createElement("span", { style: { flex: 1 } }, v.note || (v.edits > 1 ? `${v.edits} edits` : "Edit"), delta && /* @__PURE__ */ React.createElement("span", { style: { fontFamily: mono, fontSize: 11, color: dim, marginLeft: 8 }, title: "entries added / removed / changed" }, delta), v.pinned && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 10.5, color: lavender, marginLeft: 8 } }, "before the coach")), v.current ? /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11, color: mint } }, "current") : /* @__PURE__ */ React.createElement("button", { className: "btn-link", disabled: busy === v.id, onClick: () => restore(v), style: { fontSize: 12 } }, "Restore"));
    })), versions && versions.length > limit && /* @__PURE__ */ React.createElement("button", { className: "btn-link", onClick: () => setAll((a) => !a), style: { fontSize: 12, marginTop: 6 } }, all ? "Show fewer" : `Show all ${versions.length}`));
  }
  function coachChangeOccurrence(schedule, ch) {
    if (!ch.ref) return null;
    const occ = expandPlannedOccurrences(schedule, ch.date, ch.date).find((o) => o.key === ch.ref);
    if (!occ || !ch.before) return null;
    const b = ch.before;
    const same = normalizeActivityType(occ.activityType) === b.sport && (parseInt(occ.zone, 10) || 2) === b.zone && Math.round(occ.durationMin) === b.minutes && (occ.notes || "") === (b.notes || "");
    return same ? occ : null;
  }
  function coachChangeApplicable(schedule, ch) {
    return ch.op === "add" || !!coachChangeOccurrence(schedule, ch);
  }
  function applyCoachScheduleChange(schedule, ch) {
    const a = ch.after;
    if (ch.op === "add") {
      return [...schedule, {
        id: newScheduleId(),
        kind: "single",
        activityType: a.sport,
        zone: a.zone,
        durationMin: a.minutes,
        date: ch.date,
        notes: a.notes || ""
      }];
    }
    const occ = coachChangeOccurrence(schedule, ch);
    if (!occ) return null;
    if (ch.op === "remove") return designerDelete(schedule, [occ]);
    if (ch.op === "move") return designerShift(schedule, [occ], daysBetweenKeys(occ.date, ch.toDate));
    if (occ.recurring) {
      const single = { ...singleFromOccurrence(occ, occ.date, a.minutes), activityType: a.sport, zone: a.zone, notes: a.notes || "" };
      return schedule.map((s) => s.id === occ.id ? addSkipDates(s, [occ.date]) : s).concat(single);
    }
    return schedule.map((s) => s.id === occ.id ? { ...detachFromSource(s), activityType: a.sport, zone: a.zone, durationMin: a.minutes, notes: a.notes || "" } : s);
  }
  function applyCoachScheduleChanges(schedule, changes, profile = null) {
    let cur = schedule;
    const applied = [];
    let skipped = 0;
    for (const ch of changes) {
      const next = ch.weeks ? applyCoachBlockChange(cur, ch, profile) : applyCoachScheduleChange(cur, ch);
      if (next) {
        cur = next;
        applied.push(ch.key);
      } else skipped += 1;
    }
    return { schedule: cur, applied, skipped };
  }
  function fmtCoachDay(key) {
    return (/* @__PURE__ */ new Date(`${key}T12:00:00`)).toLocaleDateString(void 0, { weekday: "short", month: "short", day: "numeric" });
  }
  function fmtCoachSession(v) {
    return `${v.sport} Z${v.zone} \xB7 ${fmtHours(v.minutes)}${v.notes ? ` \xB7 ${v.notes}` : ""}`;
  }
  const COACH_OP = {
    modify: { label: "Change", color: cyan },
    move: { label: "Move", color: lavender },
    remove: { label: "Drop", color: coral },
    add: { label: "Add", color: mint }
  };
  function CoachScheduleChange({ ch, onApply, onDismiss }) {
    const op = COACH_OP[ch.op] || COACH_OP.modify;
    let what;
    if (ch.op === "add") what = /* @__PURE__ */ React.createElement(React.Fragment, null, fmtCoachDay(ch.date), ": ", /* @__PURE__ */ React.createElement("b", null, fmtCoachSession(ch.after)));
    else if (ch.op === "remove") what = /* @__PURE__ */ React.createElement(React.Fragment, null, fmtCoachDay(ch.date), ": ", /* @__PURE__ */ React.createElement("s", null, fmtCoachSession(ch.before)));
    else if (ch.op === "move") what = /* @__PURE__ */ React.createElement(React.Fragment, null, fmtCoachSession(ch.before), ": ", fmtCoachDay(ch.date), " \u2192 ", /* @__PURE__ */ React.createElement("b", null, fmtCoachDay(ch.toDate)));
    else what = /* @__PURE__ */ React.createElement(React.Fragment, null, fmtCoachDay(ch.date), ": ", fmtCoachSession(ch.before), " \u2192 ", /* @__PURE__ */ React.createElement("b", { style: { color: cyan } }, fmtCoachSession(ch.after)));
    return /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 12px", border: `1px solid ${line}`, borderRadius: 5, background: panel2 } }, /* @__PURE__ */ React.createElement(CoachChip, { color: op.color }, op.label.toUpperCase()), /* @__PURE__ */ React.createElement("div", { style: { flex: 1, fontSize: 12.5 } }, /* @__PURE__ */ React.createElement("div", null, what, ch.keySession && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 10.5, color: amber, marginLeft: 6 } }, "key session"), ch.recurring && ch.op !== "add" && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 10.5, color: dim, marginLeft: 6 } }, "this date only"), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 10.5, color: dim, marginLeft: 6 } }, ch.source === "coach" ? "AI coach" : "rule")), ch.reason && /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginTop: 3, lineHeight: 1.45 } }, ch.reason)), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: () => onApply([ch]), style: { padding: "4px 10px", fontSize: 12 } }, "Apply"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => onDismiss(ch), style: { padding: "4px 10px", fontSize: 12 } }, "Dismiss"));
  }
  function coachWeekOccs(schedule, weekStart, todayKey) {
    const from = weekStart > todayKey ? weekStart : todayKey;
    return expandPlannedOccurrences(schedule, from, shiftDateKey(weekStart, 6)).filter((o) => o.durationMin > 0);
  }
  function coachWeekLiveMin(schedule, weekStart, todayKey) {
    return coachWeekOccs(schedule, weekStart, todayKey).reduce((t, o) => t + Math.round(o.durationMin), 0);
  }
  function coachBlockApplicable(schedule, ch) {
    const today = toLocalISODate(/* @__PURE__ */ new Date());
    return (ch.weeks || []).every((w) => Math.abs(coachWeekLiveMin(schedule, w.weekStart, today) - w.beforeLiveMin) <= 2);
  }
  function adjustOccurrences(schedule, occs, patchFn) {
    var _a, _b;
    const singles = /* @__PURE__ */ new Map(), skips = /* @__PURE__ */ new Map(), added = [];
    for (const o of occs) {
      const p = patchFn(o);
      if (!p) continue;
      const d = (_a = p.durationMin) != null ? _a : o.durationMin, z = (_b = p.zone) != null ? _b : o.zone;
      if (d === o.durationMin && Number(z) === Number(o.zone)) continue;
      if (o.recurring) {
        (skips.get(o.id) || skips.set(o.id, []).get(o.id)).push(o.date);
        added.push({ ...singleFromOccurrence(o, o.date, d), zone: z });
      } else singles.set(o.id, { durationMin: d, zone: z });
    }
    const out = schedule.map((s) => {
      if (s.kind === "race") return s;
      if (singles.has(s.id)) return { ...detachFromSource(s), ...singles.get(s.id) };
      if (skips.has(s.id)) return addSkipDates(s, skips.get(s.id));
      return s;
    });
    return out.concat(added);
  }
  function applyCoachBlockChange(schedule, ch, profile) {
    if (!coachBlockApplicable(schedule, ch)) return null;
    const today = toLocalISODate(/* @__PURE__ */ new Date());
    if (ch.op === "add_weekly") {
      return [...schedule, { id: newScheduleId(), kind: "recurring", ...ch.entry }];
    }
    const match = (o) => (!ch.sports || ch.sports.includes(normalizeActivityType(o.activityType))) && (!ch.zones || ch.zones.includes(parseInt(o.zone, 10) || 2));
    const limits = getDayLimitsMin(profile || {});
    let cur = schedule;
    for (const w of ch.weeks) {
      const occs = coachWeekOccs(cur, w.weekStart, today);
      if (w.zoneTo) {
        const hit = occs.filter((o) => match(o) && (parseInt(o.zone, 10) || 2) === w.zoneFrom);
        cur = adjustOccurrences(cur, hit, () => ({ zone: w.zoneTo }));
        continue;
      }
      const next = new Map(occs.map((o) => [o.key, match(o) ? quantizeMinutes(o.durationMin * w.factor, 5) : o.durationMin]));
      if (w.factor > 1) {
        const items = occs.map((o) => ({ date: o.date, activityType: o.activityType, durationMin: next.get(o.key) }));
        capDayDurations(items, limits, 5).forEach((d, i) => next.set(occs[i].key, Math.min(d, next.get(occs[i].key))));
      }
      cur = adjustOccurrences(cur, occs, (o) => ({ durationMin: next.get(o.key) }));
    }
    return cur;
  }
  const COACH_PHASE_LABEL = {
    this_week: "this week",
    build: "build",
    recovery: "recovery",
    peak: "PEAK",
    taper: "taper",
    race_week: "RACE WEEK",
    empty: "nothing planned"
  };
  const BLOCK_OP = {
    scale_weeks: "Scale",
    cap_ramp: "Ramp",
    recovery_weeks: "Recovery",
    taper: "Taper",
    shift_zone: "Intensity",
    add_weekly: "Weekly"
  };
  function CoachBlockView({ block, raceName }) {
    if (!block || !(block.weeks || []).length) return null;
    const max = Math.max(...block.weeks.map((w) => w.plannedMin), block.recentWeeklyMin || 0, 1);
    const recentPct = block.recentWeeklyMin ? 100 * block.recentWeeklyMin / max : null;
    return /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: dim, lineHeight: 1.5 } }, "Recent training ~", /* @__PURE__ */ React.createElement("b", { style: { color: "inherit" } }, fmtHours(block.recentWeeklyMin || 0)), "/week", block.peakWeek && /* @__PURE__ */ React.createElement(React.Fragment, null, " \xB7 peak ", fmtHours(block.peakMin), " the week of ", fmtCoachDay(block.peakWeek), block.impliedRampPctPerWeek != null && (block.impliedRampPctPerWeek >= 0 ? ` (+${block.impliedRampPctPerWeek}%/week to get there)` : " (below your recent training)")), raceName && block.peakWeeksToRace != null && /* @__PURE__ */ React.createElement(React.Fragment, null, " \xB7 ", block.peakWeeksToRace, " week(s) before ", raceName), block.liveThrough && /* @__PURE__ */ React.createElement(React.Fragment, null, " \xB7 schedule runs to ", fmtCoachDay(block.liveThrough))), /* @__PURE__ */ React.createElement("table", { style: { width: "100%", borderCollapse: "collapse", fontSize: 12, marginTop: 8 } }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", { style: { color: dim, textAlign: "left", fontSize: 11 } }, /* @__PURE__ */ React.createElement("th", { style: { padding: "4px 6px", fontWeight: 500 } }, "Week of"), /* @__PURE__ */ React.createElement("th", { style: { padding: "4px 6px", fontWeight: 500 } }, "To race"), /* @__PURE__ */ React.createElement("th", { style: { padding: "4px 6px", fontWeight: 500 } }, "Phase"), /* @__PURE__ */ React.createElement("th", { style: { padding: "4px 6px", fontWeight: 500, width: "34%" } }, "Planned"), /* @__PURE__ */ React.createElement("th", { style: { padding: "4px 6px", fontWeight: 500 } }, "Split"), /* @__PURE__ */ React.createElement("th", { style: { padding: "4px 6px", fontWeight: 500 } }, "Z4+"))), /* @__PURE__ */ React.createElement("tbody", null, block.weeks.map((w) => {
      const pct = 100 * w.plannedMin / max;
      const split = Object.entries(w.bySportMin || {}).map(([sp, m]) => `${sp} ${fmtHours(m)}`).join(" \xB7 ");
      const strong = w.phase === "peak" || w.phase === "race_week";
      return /* @__PURE__ */ React.createElement(
        "tr",
        {
          key: w.weekStart,
          style: { borderTop: `1px solid ${line}` },
          title: `${fmtHours(w.plannedMin)} planned${w.doneMin ? ` (${fmtHours(w.doneMin)} done so far)` : ""}${w.pctOfPeak != null ? ` \xB7 ${Math.round(w.pctOfPeak * 100)}% of peak` : ""} \xB7 longest day ${fmtHours(w.longestDayMin || 0)}${w.keySessions ? ` \xB7 ${w.keySessions} key` : ""}`
        },
        /* @__PURE__ */ React.createElement("td", { style: { padding: "4px 6px", whiteSpace: "nowrap" } }, fmtCoachDay(w.weekStart)),
        /* @__PURE__ */ React.createElement("td", { style: { padding: "4px 6px", color: dim } }, w.weeksToRace != null ? w.isRaceWeek ? "race" : `${w.weeksToRace} wk` : ""),
        /* @__PURE__ */ React.createElement("td", { style: { padding: "4px 6px", fontWeight: strong ? 700 : 400, color: strong ? "inherit" : dim, whiteSpace: "nowrap" } }, COACH_PHASE_LABEL[w.phase] || w.phase),
        /* @__PURE__ */ React.createElement("td", { style: { padding: "4px 6px" } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8 } }, /* @__PURE__ */ React.createElement("div", { style: { position: "relative", flex: 1, height: 10 } }, /* @__PURE__ */ React.createElement("div", { style: {
          position: "absolute",
          left: 0,
          top: 1,
          height: 8,
          width: `${pct}%`,
          background: cyan,
          borderRadius: "0 4px 4px 0",
          opacity: w.source === "plan file" ? 0.45 : 1
        } }), recentPct != null && /* @__PURE__ */ React.createElement("div", { title: "recent weekly average", style: { position: "absolute", left: `${recentPct}%`, top: -2, bottom: -2, width: 1, background: dim } })), /* @__PURE__ */ React.createElement("span", { style: { minWidth: 52, textAlign: "right", fontFamily: mono, fontSize: 11 } }, fmtHours(w.plannedMin)))),
        /* @__PURE__ */ React.createElement("td", { style: { padding: "4px 6px", color: dim, fontSize: 11 } }, split, w.source === "plan file" ? " \xB7 plan file" : w.source === "mixed" ? " \xB7 partly plan file" : ""),
        /* @__PURE__ */ React.createElement("td", { style: { padding: "4px 6px", color: dim, fontFamily: mono, fontSize: 11 } }, w.hardMin ? fmtHours(w.hardMin) : "\u2013")
      );
    }))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Bars: planned hours per week (this week: done so far + still planned); faded = only in a plan file, not yet on the schedule; the thin line is your recent weekly average."));
  }
  function CoachBlockChange({ ch, onApply, onDismiss }) {
    const [open, setOpen] = useState(false);
    const moved = ch.weeks.filter((w) => w.afterLiveMin !== w.beforeLiveMin || w.zoneTo);
    return /* @__PURE__ */ React.createElement("div", { style: { padding: "10px 12px", border: `1px solid ${line}`, borderRadius: 5, background: panel2 } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 10, alignItems: "flex-start" } }, /* @__PURE__ */ React.createElement(CoachChip, { color: lavender }, (BLOCK_OP[ch.op] || ch.op).toUpperCase()), /* @__PURE__ */ React.createElement("div", { style: { flex: 1, fontSize: 12.5 } }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("b", null, ch.label), " ", /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, "\xB7 ", fmtCoachDay(ch.fromWeek), " \u2192 week of ", fmtCoachDay(ch.toWeek), " ", "\xB7 ", ch.weeks.length, " week", ch.weeks.length === 1 ? "" : "s"), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 10.5, color: dim, marginLeft: 6 } }, ch.source === "coach" ? "AI coach" : "rule")), ch.reason && /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginTop: 3, lineHeight: 1.45 } }, ch.reason), (ch.planFileWeeks || []).length > 0 && /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginTop: 3, fontSize: 11.5 } }, ch.planFileWeeks.length, " week(s) in this range are only in a plan file and aren't changed until they're on the schedule."), /* @__PURE__ */ React.createElement("button", { className: "btn-link", onClick: () => setOpen((o) => !o), style: { fontSize: 11.5, marginTop: 4 } }, open ? "Hide weeks" : "Show weeks"), open && /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 2, marginTop: 4, fontFamily: mono, fontSize: 11 } }, moved.map((w) => /* @__PURE__ */ React.createElement("div", { key: w.weekStart }, fmtCoachDay(w.weekStart), ": ", w.zoneTo ? `${w.sessions} session(s) Z${w.zoneFrom} \u2192 Z${w.zoneTo}` : `${fmtHours(w.beforeLiveMin)} \u2192 ${fmtHours(w.afterLiveMin)}`)))), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: () => onApply([ch]), style: { padding: "4px 10px", fontSize: 12 } }, "Apply"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => onDismiss(ch), style: { padding: "4px 10px", fontSize: 12 } }, "Dismiss")));
  }
  const COACH_EXPORT_DAYS = [14, 28, 42];
  function CoachExportModal({ request, onClose }) {
    const [days, setDays] = useState(28);
    const [out, setOut] = useState(null);
    const [error, setError] = useState(null);
    const [copied, setCopied] = useState(false);
    const textRef = useRef(null);
    useEffect(() => {
      let stale = false;
      setOut(null);
      setError(null);
      setCopied(false);
      (async () => {
        try {
          const res = await fetch("/api/coach/export", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...request, days })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `Export failed (${res.status}).`);
          if (!stale) setOut(data);
        } catch (e) {
          if (!stale) setError(e.message || "Export failed.");
        }
      })();
      return () => {
        stale = true;
      };
    }, [request, days]);
    const copy = async () => {
      let ok = false;
      try {
        await navigator.clipboard.writeText(out.text);
        ok = true;
      } catch {
        const el = textRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(0, el.value.length);
          try {
            ok = document.execCommand("copy");
          } catch {
          }
        }
      }
      setCopied(ok);
      setError(ok ? null : "Couldn't copy. Select the text and copy it by hand, or download the file.");
    };
    const download = () => {
      const url = URL.createObjectURL(new Blob([out.text], { type: "text/markdown;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = out.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
    };
    return /* @__PURE__ */ React.createElement(Modal, { title: "Export a coaching prompt", icon: ICONS.user, iconColor: lavender, onClose, maxWidth: 820 }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, lineHeight: 1.5 } }, "Paste this into any AI agent for coaching feedback without using your API key. It holds your training, heart rate, recovery, food log, weight, races and planned sessions, and asks for specific changes to your plan."), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 14 } }, /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12, color: dim } }, "Daily detail for the last"), COACH_EXPORT_DAYS.map((n) => /* @__PURE__ */ React.createElement(ChipToggle, { key: n, on: days === n, onClick: () => setDays(n) }, n, " days")), /* @__PURE__ */ React.createElement("span", { style: { flex: 1 } }), out && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11.5, color: dim, fontFamily: mono } }, "about ", out.approxTokens.toLocaleString(), " tokens")), error && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, error), /* @__PURE__ */ React.createElement(
      "textarea",
      {
        ref: textRef,
        readOnly: true,
        value: out ? out.text : error ? "" : "Preparing\u2026",
        "aria-label": "Coaching prompt",
        spellCheck: false,
        style: {
          width: "100%",
          boxSizing: "border-box",
          height: "45vh",
          marginTop: 10,
          resize: "vertical",
          fontFamily: mono,
          fontSize: 11.5,
          lineHeight: 1.5,
          color: "inherit",
          background: panel,
          border: `1px solid ${line}`,
          borderRadius: 4,
          padding: 10
        }
      }
    ), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, marginTop: 12 } }, /* @__PURE__ */ React.createElement("button", { className: "btn-primary", disabled: !out, onClick: copy }, copied ? "Copied" : "Copy prompt"), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", disabled: !out, onClick: download }, "Download .md")));
  }
  function CoachPanel({ profile, setProfile, schedule, onUpdateRace, onReplaceSchedule, onScheduleRestored, rows, onOpenSetup }) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const [ov, setOv] = useState(null);
    const [error, setError] = useState(null);
    const [view, setView] = useState(null);
    const [shown, setShown] = useState(null);
    const [dismissed, setDismissed] = useState(readCoachDismissed);
    const [goalEditor, setGoalEditor] = useState(null);
    const [exporting, setExporting] = useState(null);
    const [schedUndo, setSchedUndo] = useState(null);
    const [appliedLocal, setAppliedLocal] = useState(() => /* @__PURE__ */ new Set());
    const autoTried = useRef(/* @__PURE__ */ new Set());
    const stance = COACH_STANCES.includes(profile.coachStance) ? profile.coachStance : "balanced";
    const pollRef = useRef(null);
    const load = useCallback(async () => {
      try {
        const res = await fetch(`/api/coach?stance=${stance}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Coach unavailable (${res.status}).`);
        setOv(data);
        setError(null);
        return data;
      } catch (e) {
        setError(e.message || "Coach unavailable.");
        return null;
      }
    }, [stance]);
    useEffect(() => {
      const t = setTimeout(load, ov ? 1200 : 0);
      return () => clearTimeout(t);
    }, [load, schedule, profile]);
    useEffect(() => {
      var _a2;
      clearTimeout(pollRef.current);
      if (((_a2 = ov == null ? void 0 : ov.job) == null ? void 0 : _a2.state) === "running") pollRef.current = setTimeout(load, COACH_POLL_MS);
      return () => clearTimeout(pollRef.current);
    }, [ov, load]);
    const coachRequest = () => {
      const todayKey = toLocalISODate(/* @__PURE__ */ new Date());
      const targets = (rows || []).filter((r) => !r.blank && r.date < todayKey && r.target != null).map((r) => ({
        date: r.date,
        target: Math.round(r.target),
        carbTargetG: r.carbTargetG != null ? Math.round(r.carbTargetG) : null,
        proteinTargetG: r.proteinTargetG != null ? Math.round(r.proteinTargetG) : null,
        demand: r.demand != null ? Math.round(r.demand) : null
      }));
      return { stance, targets, tzOffsetMin: -(/* @__PURE__ */ new Date()).getTimezoneOffset() };
    };
    const runReview = async (ai) => {
      setError(null);
      try {
        const res = await fetch("/api/coach/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...coachRequest(), ai })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok && res.status !== 409) throw new Error(data.error || `Request failed (${res.status}).`);
        setShown(null);
        setView(ai ? "review" : null);
        await load();
      } catch (e) {
        setError(e.message);
      }
    };
    const answer = async (q, text) => {
      const res = await fetch("/api/coach/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q.question, answer: text, raceId: q.raceId || null })
      });
      if (!res.ok) {
        setError("Couldn't save the answer.");
        return;
      }
      await load();
    };
    const saveRaceGoal = (race, fields) => {
      const next = { ...race };
      for (const [k, v] of Object.entries(fields)) {
        if (v === void 0 || v === "") delete next[k];
        else next[k] = v;
      }
      onUpdateRace(race.id, next);
      setGoalEditor(null);
    };
    const currentOf = (s) => {
      var _a2, _b2, _c2, _d2, _e2, _f2, _g2;
      if (s.kind === "race") {
        const race = schedule.find((e) => e.id === s.raceId);
        return race ? (_d2 = race[s.key]) != null ? _d2 : (_c2 = (_b2 = (_a2 = ov == null ? void 0 : ov.settings) == null ? void 0 : _a2.race) == null ? void 0 : _b2[s.key]) == null ? void 0 : _c2.default : void 0;
      }
      const spec = (_f2 = (_e2 = ov == null ? void 0 : ov.settings) == null ? void 0 : _e2.profile) == null ? void 0 : _f2[s.key];
      const v = profile[s.key];
      if (!spec) return v;
      if (spec.type === "number") {
        const n = parseFloat(v);
        return isNaN(n) ? spec.default : n;
      }
      if (spec.type === "bool") return v === void 0 || v === null ? spec.default : !!v;
      return ((_g2 = spec.values) == null ? void 0 : _g2.includes(v)) ? v : spec.default;
    };
    const isApplied = (s) => {
      const cur = currentOf(s);
      return typeof s.value === "number" ? Math.abs(parseFloat(cur) - s.value) < 1e-9 : cur === s.value;
    };
    const apply = (s) => {
      if (s.kind === "race") {
        const race = schedule.find((e) => e.id === s.raceId);
        if (race) onUpdateRace(race.id, { ...race, [s.key]: s.value });
        return;
      }
      const value = s.goalHistory ? String(s.value) : s.value;
      setProfile((p) => s.goalHistory ? recordGoalHistory(p, { [s.key]: value }) : { ...p, [s.key]: value });
    };
    const dismiss = (s) => setDismissed((d) => {
      const next = { ...d, [coachSuggestionKey(s)]: Date.now() };
      try {
        localStorage.setItem("coach-dismissed", JSON.stringify(next));
      } catch {
      }
      return next;
    });
    const dismissChange = (ch) => setDismissed((d) => {
      const next = { ...d, [ch.key]: Date.now() };
      try {
        localStorage.setItem("coach-dismissed", JSON.stringify(next));
      } catch {
      }
      return next;
    });
    const markApplied = async (keys, reviewId, undo = false) => {
      setAppliedLocal((cur) => {
        const next = new Set(cur);
        keys.forEach((k) => undo ? next.delete(k) : next.add(k));
        return next;
      });
      try {
        await fetch("/api/coach/schedule-applied", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ keys, reviewId, undo })
        });
      } catch {
      }
    };
    const applyChanges = (changes2, reviewId, auto = false) => {
      const res = applyCoachScheduleChanges(schedule, changes2, profile);
      if (!res.applied.length) {
        if (!auto) setError("Those sessions have changed since the review; nothing was applied.");
        return;
      }
      const n = res.applied.length;
      const blocks = changes2.filter((c) => c.weeks && res.applied.includes(c.key));
      onReplaceSchedule(res.schedule, {
        source: "coach",
        note: blocks.length === 1 && n === 1 ? `Block change from the coach: ${blocks[0].label}` : `${n} change${n === 1 ? "" : "s"} from the coach${auto ? " (applied automatically)" : ""}`
      });
      setSchedUndo({ before: schedule, after: res.schedule, keys: res.applied, auto, skipped: res.skipped, reviewId });
      markApplied(res.applied, reviewId);
    };
    const undoSchedule = () => {
      if (!schedUndo || schedule !== schedUndo.after) return;
      onReplaceSchedule(schedUndo.before, { source: "manual", note: "Undid the coach's changes" });
      markApplied(schedUndo.keys, schedUndo.reviewId, true);
      setSchedUndo(null);
    };
    const scheduleAuto = profile.coachScheduleMode === "auto";
    const setScheduleAuto = (on) => setProfile((p) => ({
      ...p,
      coachScheduleMode: on ? "auto" : "propose",
      coachScheduleAutoSince: on ? (/* @__PURE__ */ new Date()).toISOString() : p.coachScheduleAutoSince
    }));
    const job = (ov == null ? void 0 : ov.job) || {};
    const running = job.state === "running";
    const latest = ov == null ? void 0 : ov.latest;
    const recentAi = latest && latest.mode === "agent" && Date.now() - Date.parse(latest.createdAt) < 7 * 864e5;
    const mode = view || (recentAi ? "review" : "live");
    const review = shown || (mode === "review" ? latest : ov == null ? void 0 : ov.live);
    const answeredQs = new Set(((ov == null ? void 0 : ov.answers) || []).map((a) => a.question));
    const races = new Map(schedule.filter((e) => e.kind === "race").map((e) => [e.id, e]));
    const questions = ((review == null ? void 0 : review.questions) || []).filter((q) => q.kind === "goal_time" ? races.get(q.raceId) && !races.get(q.raceId).goalTime : !answeredQs.has(q.question));
    const suggestions = ((review == null ? void 0 : review.settingSuggestions) || []).filter((s) => !dismissed[coachSuggestionKey(s)] && !isApplied(s));
    const appliedKeys = /* @__PURE__ */ new Set([...(ov == null ? void 0 : ov.scheduleApplied) || [], ...appliedLocal]);
    const pendingChanges = (rev) => ((rev == null ? void 0 : rev.scheduleChanges) || []).filter((c) => !appliedKeys.has(c.key) && !dismissed[c.key] && coachChangeApplicable(schedule, c));
    const changes = pendingChanges(review);
    const blockChanges = ((review == null ? void 0 : review.blockChanges) || []).filter((c) => !appliedKeys.has(c.key) && !dismissed[c.key] && coachBlockApplicable(schedule, c));
    const targetRace = ((_a = review == null ? void 0 : review.block) == null ? void 0 : _a.raceId) ? races.get(review.block.raceId) : null;
    const undoable = schedUndo && schedule === schedUndo.after;
    useEffect(() => {
      const rev = ov == null ? void 0 : ov.latest;
      if (!scheduleAuto || !rev || rev.mode !== "agent" || autoTried.current.has(rev.id)) return;
      if (!profile.coachScheduleAutoSince || Date.parse(rev.createdAt) < Date.parse(profile.coachScheduleAutoSince)) return;
      autoTried.current.add(rev.id);
      const todo = pendingChanges(rev);
      if (todo.length) applyChanges(todo, rev.id, true);
    }, [ov, scheduleAuto]);
    const verdict = review && (COACH_VERDICT[(_b = review.verdict) == null ? void 0 : _b.status] || COACH_VERDICT.on_track);
    return /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: 20, borderColor: verdict && review.verdict.status === "back_off" ? coral : line } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("span", { style: { display: "flex", alignItems: "center", gap: 7 } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.user, size: 15, color: lavender }), " Coach"), verdict && /* @__PURE__ */ React.createElement(CoachChip, { color: verdict.color }, verdict.label), review && /* @__PURE__ */ React.createElement(CoachChip, { color: review.mode === "agent" ? lavender : dim }, review.mode === "agent" ? "AI REVIEW" : "RULE-BASED CHECKS"), /* @__PURE__ */ React.createElement("span", { style: { flex: 1 } }), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 4 }, title: "How hard the coach pushes and how early it pulls you back" }, COACH_STANCES.map((id) => {
      var _a2, _b2;
      return /* @__PURE__ */ React.createElement(
        ChipToggle,
        {
          key: id,
          on: stance === id,
          color: id === "aggressive" ? coral : id === "conservative" ? mint : cyan,
          onClick: () => setProfile((p) => ({ ...p, coachStance: id }))
        },
        ((_b2 = (_a2 = ov == null ? void 0 : ov.stances) == null ? void 0 : _a2[id]) == null ? void 0 : _b2.label) || id
      );
    }))), /* @__PURE__ */ React.createElement("div", { style: { marginTop: 12 } }, ((_c = ov == null ? void 0 : ov.stances) == null ? void 0 : _c[stance]) && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim } }, ov.stances[stance].blurb), error && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, error), (ov == null ? void 0 : ov.liveError) && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, ov.liveError), job.state === "error" && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, job.error), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 12 } }, ((_d = ov == null ? void 0 : ov.agent) == null ? void 0 : _d.connected) ? /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: () => runReview(true), disabled: running }, running && job.useAgent ? "Coach is reviewing\u2026" : "Ask the coach") : /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12, color: dim } }, "For an AI review, connect Claude in", " ", /* @__PURE__ */ React.createElement("button", { className: "btn-link", onClick: onOpenSetup, style: { fontSize: 12 } }, "Setup \u2192 Connected apps"), "."), /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-ghost",
        onClick: () => setExporting(coachRequest()),
        title: "Your recent training as a prompt to paste into any AI agent. Uses no API tokens."
      },
      "Export prompt"
    ), latest && latest.mode === "agent" && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 4 } }, /* @__PURE__ */ React.createElement(ChipToggle, { on: mode === "review" && !shown, onClick: () => {
      setShown(null);
      setView("review");
    } }, "Last AI review"), /* @__PURE__ */ React.createElement(ChipToggle, { on: mode === "live" && !shown, onClick: () => {
      setShown(null);
      setView("live");
    } }, "Live checks")), ((ov == null ? void 0 : ov.history) || []).length > 1 && /* @__PURE__ */ React.createElement(
      "select",
      {
        className: "inp",
        value: (shown == null ? void 0 : shown.id) || "",
        style: { width: "auto", fontSize: 12, padding: "4px 8px" },
        onChange: async (e) => {
          if (!e.target.value) {
            setShown(null);
            return;
          }
          const res = await fetch(`/api/coach/review?id=${encodeURIComponent(e.target.value)}`);
          if (res.ok) setShown(await res.json());
        }
      },
      /* @__PURE__ */ React.createElement("option", { value: "" }, "Earlier reviews\u2026"),
      ov.history.slice(1).map((h) => /* @__PURE__ */ React.createElement("option", { key: h.id, value: h.id }, new Date(h.createdAt).toLocaleDateString(), " \xB7 ", h.mode === "agent" ? "AI" : "rules", " \xB7 ", (COACH_VERDICT[h.status] || {}).label || h.status))
    ), running && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12, color: dim } }, job.stage || "working", "\u2026")), !ov && !error && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginTop: 12 } }, "Looking at your training\u2026"), review && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14, fontSize: 13.5, fontWeight: 600 } }, (_e = review.verdict) == null ? void 0 : _e.headline), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, marginTop: 6, lineHeight: 1.55 } }, review.summary), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, review.mode === "agent" ? `AI review \xB7 ${new Date(review.createdAt).toLocaleString()} \xB7 ${review.model || ""} \xB7 ${(((_f = ov == null ? void 0 : ov.stances) == null ? void 0 : _f[review.stance]) || {}).label || review.stance}` : `Live checks \xB7 ${(((_g = ov == null ? void 0 : ov.stances) == null ? void 0 : _g[review.stance]) || {}).label || review.stance} stance`), questions.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 12, marginTop: 14, padding: "12px 14px", border: `1px solid ${lavender}`, borderRadius: 5 } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, fontFamily: mono, color: lavender, fontWeight: 600 } }, "THE COACH ASKS"), questions.map((q) => q.kind === "goal_time" ? /* @__PURE__ */ React.createElement(CoachGoalQuestion, { key: q.id || q.question, q, race: races.get(q.raceId), onSaveRace: saveRaceGoal }) : /* @__PURE__ */ React.createElement(CoachTextQuestion, { key: q.id || q.question, q, onAnswer: answer }))), (review.raceOutlook || []).length > 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 16 } }, /* @__PURE__ */ React.createElement("div", { className: "fieldlabel" }, "Races & goals"), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 8 } }, review.raceOutlook.map((o) => /* @__PURE__ */ React.createElement(
      CoachRaceRow,
      {
        key: o.raceId,
        o,
        race: races.get(o.raceId),
        onEditGoal: (race) => setGoalEditor({ race, form: {
          goalTime: race.goalTime || "",
          goalPriority: race.goalPriority || "",
          goalNotes: race.goalNotes || "",
          raceDistanceKm: race.raceDistanceKm ? String(race.raceDistanceKm) : ""
        } })
      }
    )))), (review.recommendations || []).length > 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 16 } }, /* @__PURE__ */ React.createElement("div", { className: "fieldlabel" }, "What to do"), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 6 } }, review.recommendations.map((r, i) => /* @__PURE__ */ React.createElement("div", { key: i, style: { fontSize: 12.5, display: "flex", gap: 8 } }, /* @__PURE__ */ React.createElement("span", { style: { fontFamily: mono, fontSize: 10.5, color: r.priority === 1 ? amber : dim, minWidth: 72 } }, COACH_HORIZON[r.horizon] || r.horizon), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, r.title), r.detail ? ` \u2014 ${r.detail}` : ""))))), review.block && (review.block.weeks || []).length > 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 16 } }, /* @__PURE__ */ React.createElement("div", { className: "fieldlabel" }, targetRace ? `The block to ${targetRace.notes || "your race"}` : "The next weeks"), /* @__PURE__ */ React.createElement(CoachBlockView, { block: review.block, raceName: targetRace == null ? void 0 : targetRace.notes }), blockChanges.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 12 } }, /* @__PURE__ */ React.createElement("div", { className: "fieldlabel" }, "Proposed block changes"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginBottom: 6 } }, "Structural changes over ranges of weeks. Never applied automatically; every change is kept in the schedule history."), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 8 } }, blockChanges.map((ch) => /* @__PURE__ */ React.createElement(CoachBlockChange, { key: ch.key, ch, onApply: (list) => applyChanges(list, review.id), onDismiss: dismissChange }))))), (changes.length > 0 || undoable) && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 16 } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("div", { className: "fieldlabel", style: { margin: 0 } }, "Proposed schedule changes"), /* @__PURE__ */ React.createElement("span", { style: { flex: 1 } }), changes.length > 1 && /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => applyChanges(changes, review.id), style: { padding: "4px 10px", fontSize: 12 } }, "Apply all ", changes.length)), undoable && /* @__PURE__ */ React.createElement(Banner, { kind: "success" }, schedUndo.auto ? "The coach updated your schedule" : "Schedule updated", ": ", schedUndo.keys.length, " change", schedUndo.keys.length === 1 ? "" : "s", schedUndo.skipped ? ` (${schedUndo.skipped} skipped: those sessions had changed)` : "", ".", " ", /* @__PURE__ */ React.createElement("button", { className: "btn-link", onClick: undoSchedule }, "Undo")), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 8, marginTop: 8 } }, changes.map((ch) => /* @__PURE__ */ React.createElement(CoachScheduleChange, { key: ch.key, ch, onApply: (list) => applyChanges(list, review.id), onDismiss: dismissChange })))), /* @__PURE__ */ React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: 12, color: dim, cursor: "pointer" } }, /* @__PURE__ */ React.createElement("input", { type: "checkbox", checked: scheduleAuto, onChange: (e) => setScheduleAuto(e.target.checked) }), "Let the coach update my schedule automatically after each AI review (next 4 weeks only, races never; every change is kept in the schedule history below)"), suggestions.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 16 } }, /* @__PURE__ */ React.createElement("div", { className: "fieldlabel" }, "Suggested app settings"), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 8 } }, suggestions.map((s) => /* @__PURE__ */ React.createElement(CoachSuggestion, { key: coachSuggestionKey(s), s, current: currentOf(s), onApply: apply, onDismiss: dismiss })))), (review.findings || []).length > 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 16 } }, /* @__PURE__ */ React.createElement("div", { className: "fieldlabel" }, "What the coach sees"), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 6 } }, review.findings.map((f, i) => /* @__PURE__ */ React.createElement("div", { key: i, style: { display: "flex", gap: 8, fontSize: 12.5, alignItems: "baseline" } }, /* @__PURE__ */ React.createElement("span", { style: { width: 8, height: 8, borderRadius: 4, background: COACH_SEVERITY[f.severity] || dim, flex: "none", transform: "translateY(-1px)" } }), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", null, f.title), f.detail ? /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, " \u2014 ", f.detail) : null)))))), /* @__PURE__ */ React.createElement("details", { style: { marginTop: 18 } }, /* @__PURE__ */ React.createElement("summary", { style: { cursor: "pointer", fontSize: 12.5, fontWeight: 600 } }, "Schedule history"), /* @__PURE__ */ React.createElement("div", { style: { marginTop: 10 } }, /* @__PURE__ */ React.createElement(ScheduleHistoryCard, { schedule, onRestored: onScheduleRestored }))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 16, lineHeight: 1.5 } }, "Live checks run on this server. ", /* @__PURE__ */ React.createElement("b", null, "Ask the coach"), " sends a summary of your training, heart rate, HRV / resting HR, food log, weight and race goals to the Anthropic API (billed to the connected key)", ((_h = ov == null ? void 0 : ov.agent) == null ? void 0 : _h.connected) ? `; model ${ov.agent.model}` : "", ".", " ", /* @__PURE__ */ React.createElement("b", null, "Export prompt"), " sends nothing: you choose where to paste it. Coaching, not medical advice.")), exporting && /* @__PURE__ */ React.createElement(CoachExportModal, { request: exporting, onClose: () => setExporting(null) }), goalEditor && /* @__PURE__ */ React.createElement(Modal, { title: `Goal for ${goalEditor.race.notes || "race"}`, icon: ICONS.trophy, iconColor: gold, onClose: () => setGoalEditor(null), maxWidth: 620 }, /* @__PURE__ */ React.createElement(RaceGoalFields, { form: goalEditor.form, setForm: (fn) => setGoalEditor((g) => ({ ...g, form: fn(g.form) })) }), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, marginTop: 14 } }, /* @__PURE__ */ React.createElement(
      "button",
      {
        className: "btn-primary",
        disabled: (goalEditor.form.goalTime || "").trim() !== "" && !parseGoalTime(goalEditor.form.goalTime),
        onClick: () => {
          const f = goalEditor.form, sec = parseGoalTime(f.goalTime);
          saveRaceGoal(goalEditor.race, {
            goalTime: sec ? fmtGoalTime(sec) : void 0,
            goalPriority: f.goalPriority || void 0,
            goalNotes: (f.goalNotes || "").trim() || void 0,
            raceDistanceKm: parseFloat(f.raceDistanceKm) > 0 ? parseFloat(f.raceDistanceKm) : void 0
          });
        }
      },
      "Save"
    ), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: () => setGoalEditor(null) }, "Cancel"))));
  }
  function RaceTrainingPanel({ status, units, calibrating, calError, onRecalibrate }) {
    const { today, trend, weightKg, cal, active } = status;
    const wUnit = weightUnitLabel(units);
    const efforts = status.upcoming.flatMap((r) => (r.rtFueling || []).map((e, i) => ({ ...e, day: r, i })));
    const recover = status.recentKey;
    const behind = status.remainingKcal;
    const eb = cal && cal.energyBalance;
    const signed = (v) => `${v >= 0 ? "+" : "\u2212"}${fmt(Math.abs(v))}`;
    return /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: 20, borderColor: status.underfueled || status.weightFalling ? coral : line } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14, marginBottom: 12, display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.flame, size: 15, color: gold }), " Race Training Mode", /* @__PURE__ */ React.createElement("span", { style: { fontFamily: mono, fontSize: 10.5, fontWeight: 600, padding: "2px 7px", borderRadius: 3, border: `1px solid ${active ? mint : amber}`, color: active ? mint : amber } }, active ? "PERSONALIZED" : cal ? "LEARNING \xB7 STANDARD MODEL" : "FITTING\u2026"), /* @__PURE__ */ React.createElement("span", { style: { flex: 1 } }), /* @__PURE__ */ React.createElement("button", { className: "btn-ghost", onClick: onRecalibrate, disabled: calibrating, style: { padding: "4px 10px", fontSize: 11.5, fontFamily: "inherit", fontWeight: 500 } }, calibrating ? "Re-fitting\u2026" : "Re-fit now")), calError && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, calError), !cal && !calError && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim } }, "Fitting your personal models from your logged training, food and weigh-ins\u2026"), cal && !active && /* @__PURE__ */ React.createElement("div", { style: { marginBottom: 14 } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, marginBottom: 10 } }, "Targets use the app's standard model until your personal NEAT / EPOC model is accurate enough; it switches over by itself the first time it is. Keep logging food and weighing in."), /* @__PURE__ */ React.createElement(RtReadiness, { cal })), active && (status.underfueled || status.weightFalling) && /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 8, marginBottom: 14 } }, status.underfueled && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, /* @__PURE__ */ React.createElement("b", null, "Under-fueling:"), " last ", status.nDays, " days averaged ", fmt(status.avgIntake), " kcal vs ", fmt(status.avgDemand), " personalized demand \u2014 ", /* @__PURE__ */ React.createElement("b", null, fmt(-status.rollingGap), " kcal/day short"), ". Sustained, this is what costs sleep and recovery; close the gap before adding training."), status.weightFalling && /* @__PURE__ */ React.createElement(Banner, { kind: "error" }, /* @__PURE__ */ React.createElement("b", null, "Weight trending down"), " ", fmt(Math.abs(status.trend.pctPerWeek), 2), "%/wk (", fmt(kgToDisplay(status.trend.slopeKgPerWeek, units), 2), " ", wUnit, "/wk, smoothed) \u2014 faster than the ", RT_WEIGHT_DROP_PCT_PER_WEEK, "%/wk guard during a build.")), active && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 } }, /* @__PURE__ */ React.createElement(StatCard, { label: "Still to eat today", value: behind !== null ? `${fmt(Math.max(0, behind))} kcal` : "\u2014", color: behind !== null && behind > 0 ? amber : mint }), /* @__PURE__ */ React.createElement(StatCard, { label: "Carbs / protein left", value: status.remainingCarbG !== null ? `${fmt(Math.max(0, status.remainingCarbG))} / ${fmt(Math.max(0, status.remainingProteinG || 0))} g` : "\u2014", color: mint }), /* @__PURE__ */ React.createElement(StatCard, { label: "7-day vs demand", value: status.rollingGap !== null ? `${status.rollingGap >= 0 ? "+" : ""}${fmt(status.rollingGap)} kcal/d` : "\u2014", color: status.underfueled ? coral : status.rollingGap !== null && status.rollingGap < 0 ? amber : mint }), /* @__PURE__ */ React.createElement(StatCard, { label: "Weight trend", value: trend ? `${trend.slopeKgPerWeek >= 0 ? "+" : ""}${fmt(kgToDisplay(trend.slopeKgPerWeek, units), 2)} ${wUnit}/wk` : "\u2014", color: status.weightFalling ? coral : dim })), /* @__PURE__ */ React.createElement("div", { style: { marginTop: 10, fontSize: 11.5, color: dim, fontFamily: mono, lineHeight: 1.6 } }, eb && /* @__PURE__ */ React.createElement("div", null, "Personal since ", cal.status.activeSince || "\u2014", ": NEAT ", fmt(eb.neat, 2), "\xD7 BMR (", signed(eb.neatKcalPerDay || 0), " kcal/day) \xB7 EPOC ", fmt(eb.epocPct, 1), "% of session kcal \xB7 maintenance ", fmt(eb.meanDailyExpenditure), " \xB1 ", fmt(eb.meanDailyExpenditureSd), " kcal/day"), today && /* @__PURE__ */ React.createElement("div", null, "Today: target ", fmt(today.target), " kcal \xB7 carbs ", fmt(today.carbTargetG), " g (", fmt(today.rtCarbGPerKg, 1), " g/kg day-load)", today.rtFloorApplied ? ` \xB7 training-day floor applied (goal ${today.rtGoalKcal >= 0 ? "+" : "\u2212"}${fmt(Math.abs(today.rtGoalKcal))} + trend ${today.rtTrendKcal >= 0 ? "+" : "\u2212"}${fmt(Math.abs(today.rtTrendKcal))} kcal would land below demand, so the goal doesn't change today${today.rtLightTrainingDay && today.rtTrendKcal < 0 ? "; light day, so the trend's deficit still applies" : ""})` : "")), /* @__PURE__ */ React.createElement("div", { style: { marginTop: 10 } }, /* @__PURE__ */ React.createElement(RtReadiness, { cal, compact: true }))), cal && /* @__PURE__ */ React.createElement(RtBurnRatesToggle, { cal }), recover.length > 0 && weightKg && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14, fontSize: 12.5, lineHeight: 1.6 } }, /* @__PURE__ */ React.createElement("b", null, "Recovery"), " after ", recover.map((r) => r.rtKeySessions.map((s) => s.notes || s.activityType).join(", ")).join("; "), ": within ~1h aim for ", /* @__PURE__ */ React.createElement("b", null, fmt(weightKg * 1), "\u2013", fmt(weightKg * 1.2), " g carb"), " + ", /* @__PURE__ */ React.createElement("b", null, "~", fmt(weightKg * 0.3), " g protein"), " (1.0\u20131.2 g/kg + 0.3 g/kg)."), efforts.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14 } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, fontWeight: 600, marginBottom: 6 } }, "Session fueling minimums"), /* @__PURE__ */ React.createElement("div", { style: { overflowX: "auto" } }, /* @__PURE__ */ React.createElement("table", { className: "data" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Day"), /* @__PURE__ */ React.createElement("th", null, "Session"), /* @__PURE__ */ React.createElement("th", null, "Shape"), /* @__PURE__ */ React.createElement("th", null, "Cost"), /* @__PURE__ */ React.createElement("th", null, "Carb burn"), /* @__PURE__ */ React.createElement("th", null, "Before"), /* @__PURE__ */ React.createElement("th", null, "During"), /* @__PURE__ */ React.createElement("th", null, "After"))), /* @__PURE__ */ React.createElement("tbody", null, efforts.map((e) => /* @__PURE__ */ React.createElement("tr", { key: `${e.day.date}-${e.i}` }, /* @__PURE__ */ React.createElement("td", null, e.day.label), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left" } }, e.legs.map((l, j) => /* @__PURE__ */ React.createElement("div", { key: j }, j > 0 ? "\u21B3 " : "", l.session.activityType, " ", fmt(l.session.durationMin), "\u2032 Z", l.session.zone, l.session.notes ? ` \u2014 ${l.session.notes}` : ""))), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left" }, title: e.note }, e.brick ? "Brick \xB7 " : "", e.label), /* @__PURE__ */ React.createElement("td", { title: e.personalized ? "Your personal kcal/h for this sport and HR zone" : "Standard estimate (personal model for this sport/zone not accurate yet)" }, fmt(e.kcal), e.personalized ? "" : "*"), /* @__PURE__ */ React.createElement("td", null, e.carbBurnGPerH > 0 ? `~${fmt(e.carbBurnGPerH)} g/h` : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left" } }, e.preCarbG ? `${fmt(e.preCarbG[0])}\u2013${fmt(e.preCarbG[1])} g carb, 1\u20134 h before` : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left" } }, e.legs.some((l) => l.fuel) ? e.legs.filter((l) => l.fuel).map((l, j) => /* @__PURE__ */ React.createElement("div", { key: j }, e.brick ? `${l.session.activityType}: ` : "", "\u2265", fmt(l.fuel.carbGPerH), " g/h carb \xB7 ", fmt(l.fuel.fluidMlPerH), " ml \xB7 ", fmt(l.fuel.sodiumMgPerH), " mg Na", l.fuel.fromPlan ? " (plan)" : "")) : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { textAlign: "left" } }, e.postCarbG ? `${fmt(e.postCarbG)} g carb + ${fmt(e.postProteinG)} g protein within 1 h` : "\u2014")))))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 4 } }, "Minimums for the session's effort shape (bricks count as one continuous effort); long-session carbs rise to your gut ceiling in Setup \u2192 Goal. * standard cost estimate \u2014 your personal model for that sport and zone isn't accurate yet. Carb burn: session kcal/h \xD7 the zone's typical carbohydrate share. Fluid/sodium: adjust to heat and sweat rate.")));
  }
  function RaceTrainingProjection({ projection, error }) {
    const [open, setOpen] = useState(() => localStorage.getItem("rt-projection-open") !== "0");
    const toggle = () => setOpen((v) => {
      localStorage.setItem("rt-projection-open", v ? "0" : "1");
      return !v;
    });
    const weeks = projection && projection.weeks || [];
    const head = (title, summary) => /* @__PURE__ */ React.createElement("button", { className: "panel-head", onClick: toggle, "aria-expanded": open, style: { padding: "14px 20px" } }, /* @__PURE__ */ React.createElement("span", { style: { display: "flex", transform: open ? "rotate(90deg)" : "none", transition: "transform 0.15s" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.chevronRight, size: 14, color: dim })), /* @__PURE__ */ React.createElement("span", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14 } }, title), summary && /* @__PURE__ */ React.createElement("span", { className: "panel-summary" }, summary));
    if (!weeks.length) {
      return /* @__PURE__ */ React.createElement("div", { className: "card" }, head("Plan projection"), open && /* @__PURE__ */ React.createElement("div", { style: { padding: "0 24px 18px", fontSize: 12.5, color: dim } }, error || "No scheduled sessions or plan weeks to project."));
    }
    const data = weeks.map((w) => ({ ...w, label: w.weekStart.slice(5) }));
    const width = Math.max(data.length * 34, 600);
    const raceSet = new Set((projection.races || []).map((r) => r.date));
    const fallback = projection.fallbackSources || [];
    const isFallback = (w) => w.source && w.source !== "schedule";
    return /* @__PURE__ */ React.createElement("div", { className: "card" }, head(
      `Plan projection \u2014 ${projection.active ? "personalized" : "standard model"} demand per week`,
      `${weeks.length} week${weeks.length === 1 ? "" : "s"}`
    ), open && /* @__PURE__ */ React.createElement("div", { style: { padding: "0 20px 12px" } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, marginBottom: 12, padding: "0 4px" } }, "Mean kcal/day (bars) and carbs g/kg/day (line) for each week of your training schedule", projection.liveThrough ? ` (through the week of ${projection.liveThrough})` : " (nothing scheduled yet)", fallback.length > 0 && /* @__PURE__ */ React.createElement(React.Fragment, null, "; later weeks come from the plan file", fallback.length > 1 ? "s" : "", " ", fallback.join(", "), " and are shown dimmed"), ".", projection.active ? " Uses your personal NEAT / EPOC, and personal session costs wherever they're accurate (the Personal column)." : " Your personal NEAT / EPOC model is still learning, so this uses the standard model, with personal session costs where they're already accurate.", " ", "Race days and the days of this week already gone are left out of the averages. Weekly figures use today's weight (", fmt(projection.weightKg, 1), " kg)."), /* @__PURE__ */ React.createElement("div", { style: { overflowX: "auto", overflowY: "hidden", maxWidth: "100%" } }, /* @__PURE__ */ React.createElement(ComposedChart, { width, height: 240, data, margin: { top: 4, right: 12, left: -6, bottom: 0 } }, /* @__PURE__ */ React.createElement(CartesianGrid, { stroke: line, vertical: false }), /* @__PURE__ */ React.createElement(XAxis, { dataKey: "label", tick: { fill: dim, fontSize: 10, fontFamily: mono }, axisLine: { stroke: line }, tickLine: false, interval: 1 }), /* @__PURE__ */ React.createElement(YAxis, { yAxisId: "kcal", tick: { fill: dim, fontSize: 11, fontFamily: mono }, axisLine: false, tickLine: false }), /* @__PURE__ */ React.createElement(YAxis, { yAxisId: "gkg", orientation: "right", domain: [0, 12], tick: { fill: dim, fontSize: 11, fontFamily: mono }, axisLine: false, tickLine: false }), /* @__PURE__ */ React.createElement(Tooltip, { content: floatingTooltip(/* @__PURE__ */ React.createElement(CustomTooltip, null)) }), /* @__PURE__ */ React.createElement(Bar, { yAxisId: "kcal", dataKey: "targetKcalPerDay", name: "Target kcal/day", fill: panel2, stroke: cyan, strokeWidth: 1, radius: [2, 2, 0, 0] }, data.map((w) => /* @__PURE__ */ React.createElement(Cell, { key: w.weekStart, fillOpacity: isFallback(w) ? 0.35 : 1, strokeOpacity: isFallback(w) ? 0.35 : 1, strokeDasharray: isFallback(w) ? "3 2" : void 0 }))), /* @__PURE__ */ React.createElement(Line, { yAxisId: "gkg", type: "monotone", dataKey: "carbGPerKg", name: "Carbs g/kg/day", stroke: mint, strokeWidth: 2, dot: false }), /* @__PURE__ */ React.createElement(ReferenceLine, { yAxisId: "kcal", y: 6500, stroke: coral, strokeDasharray: "4 3" }))), /* @__PURE__ */ React.createElement("div", { style: { maxHeight: 320, overflow: "auto", marginTop: 12 } }, /* @__PURE__ */ React.createElement("table", { className: "data" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", null, "Week"), /* @__PURE__ */ React.createElement("th", null, "Phase"), /* @__PURE__ */ React.createElement("th", null, "From"), /* @__PURE__ */ React.createElement("th", null, "Hours"), /* @__PURE__ */ React.createElement("th", null, "Personal"), /* @__PURE__ */ React.createElement("th", null, "Demand kcal/d"), /* @__PURE__ */ React.createElement("th", null, "Target kcal/d"), /* @__PURE__ */ React.createElement("th", null, "Peak day"), /* @__PURE__ */ React.createElement("th", null, "Carbs g/d"), /* @__PURE__ */ React.createElement("th", null, "g/kg"), /* @__PURE__ */ React.createElement("th", null, "Fat g/d"))), /* @__PURE__ */ React.createElement("tbody", null, weeks.map((w) => /* @__PURE__ */ React.createElement("tr", { key: w.weekStart, style: isFallback(w) ? { opacity: 0.55 } : void 0 }, /* @__PURE__ */ React.createElement("td", null, w.weekStart, w.raceDays && w.raceDays.length ? ` \u{1F3C1}` : ""), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, w.phase), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, isFallback(w) ? w.source : "schedule"), /* @__PURE__ */ React.createElement("td", null, fmt(w.plannedHours, 1)), /* @__PURE__ */ React.createElement("td", { style: { color: dim }, title: "Share of planned minutes costed with your personal kcal/h" }, w.personalizedSessionShare !== null && w.personalizedSessionShare !== void 0 ? `${fmt(w.personalizedSessionShare * 100)}%` : "\u2014"), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, fmt(w.demandKcalPerDay)), /* @__PURE__ */ React.createElement("td", { style: { color: cyan, fontWeight: 600 } }, fmt(w.targetKcalPerDay)), /* @__PURE__ */ React.createElement("td", { style: { color: w.peakDayDemandKcal > 6500 ? coral : dim } }, fmt(w.peakDayDemandKcal)), /* @__PURE__ */ React.createElement("td", null, fmt(w.carbGPerDay)), /* @__PURE__ */ React.createElement("td", null, fmt(w.carbGPerKg, 1)), /* @__PURE__ */ React.createElement("td", { style: { color: dim } }, fmt(w.fatGPerDay))))))), raceSet.size > 0 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginTop: 6 } }, "Races: ", (projection.races || []).map((r) => `${r.name} (${r.date})`).join(" \xB7 "))));
  }
  function MacroCell({ actual, target }) {
    if (target === null) return /* @__PURE__ */ React.createElement("span", { style: { color: dim } }, "\u2014");
    const pct = actual !== null ? actual / target : null;
    const color = pct === null ? dim : pct < 0.7 ? coral : pct > 1.3 ? amber : mint;
    return /* @__PURE__ */ React.createElement("span", { style: { color, fontWeight: 600 } }, actual !== null ? fmt(actual) : "?", /* @__PURE__ */ React.createElement("span", { style: { color: dim, fontWeight: 400 } }, " / ", fmt(target)));
  }
  function FuelingInfoPopout({ proteinGPerKg, recreational, onClose }) {
    return /* @__PURE__ */ React.createElement("div", { style: { position: "absolute", top: 26, left: 0, zIndex: 20, width: 340, maxWidth: "80vw", background: panel2, border: `1px solid ${line}`, borderRadius: 6, padding: 16, boxShadow: "0 10px 28px rgba(0,0,0,0.45)" } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 700, fontSize: 12.5 } }, "About these targets"), /* @__PURE__ */ React.createElement("button", { onClick: onClose, style: { background: "none", border: "none", color: dim, cursor: "pointer", fontSize: 16, lineHeight: 1, padding: 0 } }, "\xD7")), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: dim, lineHeight: 1.6 } }, recreational ? /* @__PURE__ */ React.createElement(React.Fragment, null, "Carbs use ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, "recreational"), " targets (Setup \u2014 Model tuning): they rise smoothly with the day's training minutes, weighted by intensity, from 3 g/kg on a rest day through ~4.5 g/kg for an hour at Zone 2 to 10 g/kg on very long days. On an ordinary day carbs fit inside the calorie Target, trimmed down to no less than 3 g/kg, rather than raising it. Today's carbs only pre-load before a session of 90 min or more tomorrow.") : /* @__PURE__ */ React.createElement(React.Fragment, null, "Carbs follow the IOC/Burke carbohydrate-periodization framework (3\u20135 g/kg on light days up to 8\u201312 g/kg on 3h+ high-volume days), blending toward the top of the range the harder the day's training was \u2014 and if tomorrow has a demanding session scheduled (90min+ or Zone 4+), today's target pre-loads toward that higher tier too, per GSSI guidance to scale carbs to the demands of the ", /* @__PURE__ */ React.createElement("i", null, "upcoming"), " session."), " Protein is a flat ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, proteinGPerKg, " g/kg/day"), " (adjustable in Setup \u2014 Model tuning). Fat fills whatever's left of the day's calorie Target after carbs and protein, with a floor of 20% of Target \u2014 sports-nutrition consensus treats fat below ~20% of total energy as a performance/health risk. These are general guidelines, not individualized advice."), /* @__PURE__ */ React.createElement("div", { style: { marginTop: 14, paddingTop: 12, borderTop: `1px solid ${line}`, fontSize: 11.5, color: dim, lineHeight: 1.6 } }, /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, "In-session (\u226560 min):"), " 30\u201360 g carb/hour, up to ~90 g/hour beyond ~2.5h using multiple carb sources \u2014 practice this in training, don't debut it on race day.", /* @__PURE__ */ React.createElement("br", null), /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, "Recovery window:"), " if under ~8h until your next session, aim for ~1.0\u20131.2 g/kg carb plus 20\u201340 g protein within the first couple hours post-workout."));
  }
  function FuelingReferencePanel({ fuelingByTier, recreational }) {
    return /* @__PURE__ */ React.createElement("div", { style: { marginTop: 16, paddingTop: 16, borderTop: `1px solid ${line}` } }, /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10, marginBottom: fuelingByTier.length ? 18 : 0 } }, (recreational ? RECREATIONAL_TIERS : FUEL_TIERS).map((t) => /* @__PURE__ */ React.createElement("div", { key: t.tier, style: { background: panel2, border: `1px solid ${line}`, borderRadius: 5, padding: "10px 12px" } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, marginBottom: 4 } }, t.label), /* @__PURE__ */ React.createElement("div", { style: { fontFamily: mono, fontSize: 12.5 } }, t.carbLo, "\u2013", t.carbHi, " g/kg carb")))), fuelingByTier.length > 0 && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, fontWeight: 600, marginBottom: 10 } }, "Your averages by tier, this window"), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gap: 8 } }, fuelingByTier.map((g) => /* @__PURE__ */ React.createElement("div", { key: g.tier, style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, fontSize: 12.5 } }, /* @__PURE__ */ React.createElement("div", { style: { width: 130, color: dim, flexShrink: 0 } }, g.label, " ", /* @__PURE__ */ React.createElement("span", { style: { fontFamily: mono } }, "(", g.n, "d)")), /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 100px" } }, "Carb: ", /* @__PURE__ */ React.createElement(MacroCell, { actual: g.avgCarb, target: g.avgCarbTarget }), " g"), /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 100px" } }, "Protein: ", /* @__PURE__ */ React.createElement(MacroCell, { actual: g.avgProtein, target: g.avgProteinTarget }), " g"), /* @__PURE__ */ React.createElement("div", { style: { flex: "1 1 100px" } }, "Fat: ", /* @__PURE__ */ React.createElement(MacroCell, { actual: g.avgFat, target: g.avgFatTarget }), " g"))))));
  }
  function FloatingTooltip({ children, clearance = 0, ...props }) {
    const anchorRef = useRef(null);
    const boxRef = useRef(null);
    const show = !!(props.active && props.payload && props.payload.length);
    useLayoutEffect(() => {
      const box = boxRef.current, anchor = anchorRef.current;
      if (!box || !anchor) return;
      const chart = anchor.closest(".recharts-wrapper");
      if (!chart) return;
      const r = chart.getBoundingClientRect();
      const c = props.coordinate || { x: 0, y: 0 };
      const px = r.left + (c.x || 0), py = r.top + (c.y || 0);
      const w = box.offsetWidth, h = box.offsetHeight, gap = 14 + clearance, edge = 8;
      const vw = document.documentElement.clientWidth, vh = window.innerHeight;
      let left = px + gap;
      if (left + w > vw - edge) left = px - gap - w;
      left = Math.max(edge, Math.min(left, vw - w - edge));
      const top = Math.max(edge, Math.min(py - h / 2, vh - h - edge));
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
    });
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("span", { ref: anchorRef, style: { display: "block", width: 0, height: 0 } }), show && ReactDOM.createPortal(
      /* @__PURE__ */ React.createElement("div", { ref: boxRef, style: { position: "fixed", left: 0, top: 0, zIndex: 1e3, pointerEvents: "none" } }, React.cloneElement(children, props)),
      document.body
    ));
  }
  const floatingTooltip = (el, clearance = 0) => /* @__PURE__ */ React.createElement(FloatingTooltip, { clearance }, el);
  const DASH_VIEWS = [
    { days: 7, label: "1 wk" },
    { days: 30, label: "1 mo" },
    { days: 182, label: "6 mo" },
    { days: 365, label: "1 yr" }
  ];
  const DASH_Y_AXIS_W = 46;
  const DASH_RIGHT_W = 44;
  const DASH_MARGIN_R = 8;
  const DASH_CARD_PAD_X = 20;
  function dashMargin(hasRightAxis = false, top = 4) {
    return { top, left: 0, bottom: 0, right: DASH_MARGIN_R + (hasRightAxis ? 0 : DASH_RIGHT_W) };
  }
  function addDaysKey(key, n) {
    const [y, m, d] = key.split("-").map(Number);
    return toLocalISODate(new Date(y, m - 1, d + n));
  }
  function dateKeysBetween(first, last) {
    const out = [];
    for (let k = first; k <= last; k = addDaysKey(k, 1)) out.push(k);
    return out;
  }
  function makeDashAxis(dates, viewDays, viewportW) {
    const vw = viewportW > 0 ? viewportW : 490;
    const gutter = DASH_Y_AXIS_W + DASH_RIGHT_W + DASH_MARGIN_R;
    const n = Math.max(1, dates.length);
    const width = Math.max(vw, Math.round(n * Math.max(1, (vw - gutter) / viewDays) + gutter));
    const pxPerDay = (width - gutter) / n;
    return { dates, width, pxPerDay, tickInterval: Math.max(0, Math.ceil(64 / pxPerDay) - 1), leftGutter: DASH_Y_AXIS_W };
  }
  function alignToAxis(dates, rowsByDate) {
    return dates.map((date) => rowsByDate[date] || { date, label: fmtCalDate(date), blank: true });
  }
  function dashXAxis(axis) {
    return /* @__PURE__ */ React.createElement(
      XAxis,
      {
        dataKey: "date",
        tickFormatter: fmtCalDate,
        interval: axis.tickInterval,
        tick: { fill: dim, fontSize: 11, fontFamily: mono },
        axisLine: { stroke: line },
        tickLine: false
      }
    );
  }
  function dashBandAnchor() {
    return /* @__PURE__ */ React.createElement(Bar, { dataKey: "__dashBand", fill: "transparent", tooltipType: "none", legendType: "none", isAnimationActive: false });
  }
  function dashYAxis(props = {}) {
    return /* @__PURE__ */ React.createElement(YAxis, { width: DASH_Y_AXIS_W, tick: { fill: dim, fontSize: 11, fontFamily: mono }, axisLine: false, tickLine: false, ...props });
  }
  const DASH_CHARTS = [
    { id: "target", label: "Target vs. intake", on: true },
    { id: "gap", label: "Daily gap", on: false },
    { id: "weight", label: "Body weight", on: true },
    { id: "rate", label: "Weight-change rate", on: false },
    { id: "fitness", label: "Fitness & fatigue", on: false },
    { id: "recovery", label: "HRV & resting HR", on: false }
  ];
  function readDashCharts() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem("dashboard-charts") || "{}") || {};
    } catch (e) {
      saved = {};
    }
    const out = {};
    for (const c of DASH_CHARTS) out[c.id] = typeof saved[c.id] === "boolean" ? saved[c.id] : c.on;
    return out;
  }
  function DashViewBar({ view, onViewChange, rangeDays, charts, onToggleChart }) {
    const chip = (on) => on ? { padding: "5px 12px", borderRadius: 20, fontWeight: 700, fontSize: 11.5, cursor: "pointer", border: "none", background: cyan, color: ink } : { padding: "5px 12px", borderRadius: 20, fontWeight: 600, fontSize: 11.5, cursor: "pointer", border: `1px solid ${line}`, background: "transparent", color: dim };
    return /* @__PURE__ */ React.createElement("div", { style: { position: "sticky", top: 0, zIndex: 5, background: ink, margin: "-10px 0", padding: "10px 0" } }, /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: "10px 16px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.06em", color: dim, fontWeight: 600 } }, "View"), /* @__PURE__ */ React.createElement("div", { role: "group", "aria-label": "Days shown across the dashboard charts", style: { display: "flex", gap: 6, flexWrap: "wrap" } }, DASH_VIEWS.map((w) => /* @__PURE__ */ React.createElement("button", { key: w.days, "aria-pressed": view === w.days, onClick: () => onViewChange(w.days), style: chip(view === w.days) }, w.label))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, flex: "1 1 260px", lineHeight: 1.45 } }, "Every chart shares this timeline and scrolls together.", view > rangeDays && /* @__PURE__ */ React.createElement(React.Fragment, null, " Target, gap and weight-change rate cover the last ", rangeDays, " days of training data (Setup \u2192 Training data).")), /* @__PURE__ */ React.createElement("div", { style: { flexBasis: "100%", height: 0 } }), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.06em", color: dim, fontWeight: 600 } }, "Charts"), /* @__PURE__ */ React.createElement("div", { role: "group", "aria-label": "Dashboard charts shown", style: { display: "flex", gap: 6, flexWrap: "wrap" } }, charts.map((c) => {
      const on = c.on && c.available;
      return /* @__PURE__ */ React.createElement(
        "button",
        {
          key: c.id,
          "aria-pressed": on,
          disabled: !c.available,
          onClick: () => onToggleChart(c.id),
          title: !c.available ? c.why : on ? `Hide ${c.label}` : `Show ${c.label}`,
          style: { ...chip(on), ...c.available ? null : { opacity: 0.45, cursor: "not-allowed" } }
        },
        c.label
      );
    }))));
  }
  function DashChartScroll({ axis, children }) {
    return /* @__PURE__ */ React.createElement("div", { ref: axis.register, onScroll: axis.onScroll, style: { overflowX: "auto", overflowY: "hidden", maxWidth: "100%" } }, /* @__PURE__ */ React.createElement("div", { style: { width: axis.width } }, children));
  }
  const FORM_ZONES = [
    { min: 25, label: "Transition", color: amber, blurb: "very fresh: fitness is fading" },
    { min: 5, label: "Fresh", color: cyan, blurb: "rested, ready to race" },
    { min: -10, label: "Grey zone", color: dim, blurb: "maintaining" },
    { min: -30, label: "Optimal", color: mint, blurb: "productive training" },
    { min: -Infinity, label: "High risk", color: coral, blurb: "deep fatigue: overreaching" }
  ];
  function formZone(form) {
    if (form === null || form === void 0) return null;
    return FORM_ZONES.find((z) => form >= z.min);
  }
  function FitnessTooltip({ active, payload, bare }) {
    var _a;
    if (!active || !payload || !payload.length) return null;
    const r = (_a = payload[0]) == null ? void 0 : _a.payload;
    if (!r || r.blank) return null;
    const zone = formZone(r.form);
    const row = (label, value, color, digits = 1) => /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "space-between", gap: 16 } }, /* @__PURE__ */ React.createElement("span", { style: { display: "inline-flex", alignItems: "center", gap: 6 } }, color && /* @__PURE__ */ React.createElement("span", { style: { width: 8, height: 8, borderRadius: 2, background: color, display: "inline-block" } }), label), /* @__PURE__ */ React.createElement("span", null, value === null || value === void 0 ? "\u2014" : fmt(value, digits)));
    return /* @__PURE__ */ React.createElement("div", { style: bare ? { padding: "10px 12px 8px", fontFamily: mono, fontSize: 12, color: paper } : { background: panel2, border: `1px solid ${line}`, borderRadius: 4, padding: "10px 12px", fontFamily: mono, fontSize: 12, color: paper } }, /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginBottom: 6 } }, fmtCalDate(r.date)), row("Fitness (CTL)", r.ctl, cyan), row("Fatigue (ATL)", r.atl, lavender), row("Form (TSB)", r.form, zone && zone.color), zone && /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginTop: 2, textAlign: "right" } }, zone.label), r.rampRate !== null && r.rampRate !== void 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 4, paddingTop: 4, borderTop: `1px solid ${line}`, color: dim } }, row("Ramp rate", r.rampRate, null)));
  }
  function FitnessFatigueCard({ days, fetching, error, axis }) {
    const points = useMemo(() => days.filter((d) => d.ctl !== null && d.ctl !== void 0 && d.atl !== null && d.atl !== void 0), [days]);
    const data = useMemo(() => {
      const byDate = {};
      for (const d of points) byDate[d.date] = { ...d, label: fmtCalDate(d.date) };
      return alignToAxis(axis.dates, byDate);
    }, [points, axis.dates]);
    const latest = points.length ? points[points.length - 1] : null;
    const latestZone = latest ? formZone(latest.form) : null;
    const legendSwatch = (color, thin) => /* @__PURE__ */ React.createElement("span", { style: { width: 14, height: 0, borderTop: `${thin ? 2 : 3}px solid ${color}`, display: "inline-block" } });
    return /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: "20px 20px 12px" } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "baseline", gap: 8, marginBottom: 6, padding: "0 4px" } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14 } }, "Fitness & fatigue"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim } }, "from intervals.icu", fetching ? " \xB7 updating\u2026" : "")), latest && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 18, flexWrap: "wrap", fontFamily: mono, fontSize: 12, color: dim, margin: "0 4px 12px" } }, /* @__PURE__ */ React.createElement("span", null, legendSwatch(cyan), " Fitness ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, fmt(latest.ctl, 0))), /* @__PURE__ */ React.createElement("span", null, legendSwatch(lavender, true), " Fatigue ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, fmt(latest.atl, 0))), /* @__PURE__ */ React.createElement("span", null, "Form ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, latest.form !== null ? `${latest.form >= 0 ? "+" : ""}${fmt(latest.form, 0)}` : "\u2014"), latestZone && /* @__PURE__ */ React.createElement(React.Fragment, null, " \xB7 ", /* @__PURE__ */ React.createElement("span", { style: { color: latestZone.color } }, "\u25A0"), " ", latestZone.label)), latest.date !== toLocalISODate(/* @__PURE__ */ new Date()) && /* @__PURE__ */ React.createElement("span", null, "as of ", fmtCalDate(latest.date))), error && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12, color: coral, margin: "0 4px 10px" } }, /* @__PURE__ */ React.createElement(Icon, { path: ICONS.warn, size: 14, color: coral }), " ", /* @__PURE__ */ React.createElement("span", null, error)), !points.length ? /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, padding: "24px 4px" } }, fetching ? "Importing fitness and fatigue from intervals.icu\u2026" : error ? null : "intervals.icu has no fitness data for this period yet.") : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(DashChartScroll, { axis }, /* @__PURE__ */ React.createElement(ComposedChart, { width: axis.width, height: 220, data, margin: dashMargin() }, /* @__PURE__ */ React.createElement(CartesianGrid, { stroke: line, vertical: false }), dashXAxis(axis), dashYAxis({ allowDecimals: false }), dashBandAnchor(), /* @__PURE__ */ React.createElement(Tooltip, { content: floatingTooltip(/* @__PURE__ */ React.createElement(FitnessTooltip, null), axis.pxPerDay / 2), cursor: { stroke: dim, strokeWidth: 1 } }), /* @__PURE__ */ React.createElement(Line, { type: "monotone", dataKey: "ctl", name: "Fitness (CTL)", stroke: cyan, strokeWidth: 2.5, dot: false, activeDot: { r: 4, stroke: panel, strokeWidth: 2 }, isAnimationActive: false }), /* @__PURE__ */ React.createElement(Line, { type: "monotone", dataKey: "atl", name: "Fatigue (ATL)", stroke: lavender, strokeWidth: 1.5, dot: false, activeDot: { r: 4, stroke: panel, strokeWidth: 2 }, isAnimationActive: false }))), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: dim, margin: "10px 4px 4px" } }, "Form (fitness \u2212 fatigue)"), /* @__PURE__ */ React.createElement(DashChartScroll, { axis }, /* @__PURE__ */ React.createElement(ComposedChart, { width: axis.width, height: 110, data, margin: dashMargin(), barCategoryGap: axis.pxPerDay < 6 ? 0 : "12%" }, /* @__PURE__ */ React.createElement(CartesianGrid, { stroke: line, vertical: false }), dashXAxis(axis), dashYAxis({ allowDecimals: false }), /* @__PURE__ */ React.createElement(Tooltip, { content: floatingTooltip(/* @__PURE__ */ React.createElement(FitnessTooltip, null), axis.pxPerDay / 2), cursor: { fill: line, opacity: 0.4 } }), /* @__PURE__ */ React.createElement(ReferenceLine, { y: 0, stroke: dim }), /* @__PURE__ */ React.createElement(Bar, { dataKey: "form", name: "Form (TSB)", radius: [2, 2, 2, 2], isAnimationActive: false }, data.map((r, i) => /* @__PURE__ */ React.createElement(Cell, { key: i, fill: (formZone(r.form) || {}).color || line }))))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 14, flexWrap: "wrap", fontSize: 11, color: dim, margin: "8px 4px 0" } }, FORM_ZONES.map((z) => /* @__PURE__ */ React.createElement("span", { key: z.label, title: z.blurb, style: { display: "inline-flex", alignItems: "center", gap: 5 } }, /* @__PURE__ */ React.createElement("span", { style: { width: 9, height: 9, borderRadius: 2, background: z.color, display: "inline-block" } }), z.label, " ", /* @__PURE__ */ React.createElement("span", { style: { opacity: 0.75 } }, z.min === -Infinity ? "< \u221230" : z.min === 25 ? "> 25" : `${z.min} to ${FORM_ZONES[FORM_ZONES.indexOf(z) - 1].min}`))))));
  }
  const RECOVERY_SERIES = [
    {
      key: "hrv",
      label: "HRV",
      unit: "ms",
      color: mint,
      logKey: "hrv",
      intervalsKey: "hrv",
      note: "higher than your usual = better recovered"
    },
    {
      key: "rhr",
      label: "Resting heart rate",
      unit: "bpm",
      color: gold,
      logKey: "restingHr",
      intervalsKey: "restingHR",
      note: "lower than your usual = better recovered"
    }
  ];
  function buildRecoveryRows(log, intervalsDays, dates) {
    const byDate = {};
    for (const d of intervalsDays || []) byDate[d.date] = d;
    const rows = dates.map((date) => {
      const row = { date, label: fmtCalDate(date) };
      for (const s of RECOVERY_SERIES) {
        const manual = log[date] && log[date][s.logKey];
        const fromIntervals = byDate[date] && byDate[date][s.intervalsKey];
        const v = manual !== void 0 && manual !== null ? manual : fromIntervals !== void 0 && fromIntervals !== null ? fromIntervals : null;
        row[s.key] = v;
        row[`${s.key}Src`] = v === null ? null : manual !== void 0 && manual !== null ? "manual" : "intervals";
      }
      return row;
    });
    rows.forEach((r, i) => {
      for (const s of RECOVERY_SERIES) {
        const vals = rows.slice(Math.max(0, i - 6), i + 1).map((x) => x[s.key]).filter((v) => v !== null);
        r[`${s.key}Avg`] = vals.length >= 2 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      }
    });
    return rows;
  }
  function RecoveryTooltip({ active, payload, bare, series }) {
    var _a;
    if (!active || !payload || !payload.length) return null;
    const r = (_a = payload[0]) == null ? void 0 : _a.payload;
    if (!r) return null;
    const v = r[series.key], avg = r[`${series.key}Avg`];
    if (v === null && avg === null) return null;
    return /* @__PURE__ */ React.createElement("div", { style: bare ? { padding: "10px 12px 8px", fontFamily: mono, fontSize: 12, color: paper } : { background: panel2, border: `1px solid ${line}`, borderRadius: 4, padding: "10px 12px", fontFamily: mono, fontSize: 12, color: paper } }, /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginBottom: 6 } }, fmtCalDate(r.date)), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "space-between", gap: 16 } }, /* @__PURE__ */ React.createElement("span", null, series.label), /* @__PURE__ */ React.createElement("span", null, v === null ? "\u2014" : `${fmt(v, 0)} ${series.unit}`)), v !== null && /* @__PURE__ */ React.createElement("div", { style: { color: dim, textAlign: "right" } }, r[`${series.key}Src`] === "manual" ? "logged here" : "from intervals.icu"), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "space-between", gap: 16, marginTop: 4, paddingTop: 4, borderTop: `1px solid ${line}`, color: dim } }, /* @__PURE__ */ React.createElement("span", null, "7-day avg"), /* @__PURE__ */ React.createElement("span", null, avg === null ? "\u2014" : `${fmt(avg, 0)} ${series.unit}`)));
  }
  function RecoveryCard({ log, intervalsDays, axis, viewDays }) {
    const rows = useMemo(() => buildRecoveryRows(log, intervalsDays, axis.dates), [log, intervalsDays, axis.dates]);
    const anyEver = Object.keys(log).length > 0 || (intervalsDays || []).some((d) => d.hrv != null || d.restingHR != null);
    if (!anyEver) return null;
    const todayKey = toLocalISODate(/* @__PURE__ */ new Date());
    const viewLabel = (DASH_VIEWS.find((w) => w.days === viewDays) || {}).label || `${viewDays} d`;
    const viewStart = addDaysKey(todayKey, -(viewDays - 1));
    const present = RECOVERY_SERIES.filter((s) => rows.some((r) => r[s.key] !== null));
    const anyIntervals = rows.some((r) => r.hrvSrc === "intervals" || r.rhrSrc === "intervals");
    const dotFor = (s) => (props) => {
      const { cx, cy, payload, index } = props;
      if (cx == null || cy == null || payload[s.key] === null) return /* @__PURE__ */ React.createElement("g", { key: index });
      const manual = payload[`${s.key}Src`] === "manual";
      const r = axis.pxPerDay < 5 ? 2 : 3.5;
      return /* @__PURE__ */ React.createElement("circle", { key: index, cx, cy, r, fill: manual ? s.color : panel, stroke: s.color, strokeWidth: 1.5 });
    };
    return /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: "20px 20px 12px" } }, /* @__PURE__ */ React.createElement("div", { style: { fontFamily: grotesk, fontWeight: 600, fontSize: 14, marginBottom: 12, padding: "0 4px" } }, "HRV & resting heart rate"), !present.length && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12.5, color: dim, padding: "16px 4px" } }, "No HRV or resting heart rate in this period. Log a reading in Log \u2192 Log HRV & resting heart rate."), present.map((s) => {
      const recent = rows.filter((r) => r.date >= viewStart && r.date <= todayKey && r[s.key] !== null).map((r) => r[s.key]);
      const latestAvg = [...rows].reverse().find((r) => r.date <= todayKey && r[`${s.key}Avg`] !== null);
      const mean = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : null;
      return /* @__PURE__ */ React.createElement("div", { key: s.key, style: { marginBottom: 14 } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8, margin: "0 4px 6px" } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: paper, fontWeight: 600 } }, s.label, " ", /* @__PURE__ */ React.createElement("span", { style: { color: dim, fontWeight: 400 } }, "(", s.unit, ") \xB7 ", s.note)), /* @__PURE__ */ React.createElement("div", { style: { fontFamily: mono, fontSize: 12, color: dim } }, latestAvg && /* @__PURE__ */ React.createElement(React.Fragment, null, "7-day avg ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, fmt(latestAvg[`${s.key}Avg`], 0)), " \xB7 "), "last ", viewLabel, " avg ", /* @__PURE__ */ React.createElement("b", { style: { color: paper } }, fmt(mean, 0)), " ", /* @__PURE__ */ React.createElement("span", null, "(", recent.length, " reading", recent.length === 1 ? "" : "s", ")"))), /* @__PURE__ */ React.createElement(DashChartScroll, { axis }, /* @__PURE__ */ React.createElement(ComposedChart, { width: axis.width, height: 150, data: rows, margin: dashMargin(false, 6) }, /* @__PURE__ */ React.createElement(CartesianGrid, { stroke: line, vertical: false }), dashXAxis(axis), dashYAxis({ allowDecimals: false, domain: [(lo) => Math.floor(lo - 3), (hi) => Math.ceil(hi + 3)] }), dashBandAnchor(), /* @__PURE__ */ React.createElement(Tooltip, { content: floatingTooltip(/* @__PURE__ */ React.createElement(RecoveryTooltip, { series: s }), axis.pxPerDay / 2), cursor: { stroke: dim, strokeWidth: 1 } }), /* @__PURE__ */ React.createElement(Line, { dataKey: `${s.key}Avg`, name: "7-day avg", type: "monotone", stroke: s.color, strokeWidth: 2, dot: false, activeDot: false, connectNulls: true, isAnimationActive: false }), /* @__PURE__ */ React.createElement(Line, { dataKey: s.key, name: s.label, stroke: "transparent", strokeWidth: 0, dot: dotFor(s), activeDot: { r: 5, fill: s.color, stroke: panel, strokeWidth: 2 }, connectNulls: false, isAnimationActive: false }))));
    }), present.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 14, flexWrap: "wrap", fontSize: 11, color: dim, margin: "0 4px" } }, /* @__PURE__ */ React.createElement("span", { style: { display: "inline-flex", alignItems: "center", gap: 5 } }, /* @__PURE__ */ React.createElement("svg", { width: "10", height: "10" }, /* @__PURE__ */ React.createElement("circle", { cx: "5", cy: "5", r: "3.5", fill: dim, stroke: dim, strokeWidth: "1.5" })), " logged here"), anyIntervals && /* @__PURE__ */ React.createElement("span", { style: { display: "inline-flex", alignItems: "center", gap: 5 } }, /* @__PURE__ */ React.createElement("svg", { width: "10", height: "10" }, /* @__PURE__ */ React.createElement("circle", { cx: "5", cy: "5", r: "3.5", fill: "none", stroke: dim, strokeWidth: "1.5" })), " from intervals.icu"), /* @__PURE__ */ React.createElement("span", { style: { display: "inline-flex", alignItems: "center", gap: 5 } }, /* @__PURE__ */ React.createElement("span", { style: { width: 14, borderTop: `2px solid ${dim}`, display: "inline-block" } }), " 7-day average")));
  }
  const RATE_SERIES_KEYS = /* @__PURE__ */ new Set(["actualRate", "goalRate"]);
  function CustomTooltip({ active, payload, label, bare }) {
    var _a;
    if (!active || !payload || !payload.length) return null;
    const row = (_a = payload[0]) == null ? void 0 : _a.payload;
    if (row && row.blank) return null;
    const hasGapSeries = payload.some((p) => p.dataKey === "gap");
    return /* @__PURE__ */ React.createElement("div", { style: bare ? { padding: "10px 12px 8px" } : { background: panel2, border: `1px solid ${line}`, borderRadius: 4, padding: "10px 12px", fontFamily: mono, fontSize: 12 } }, /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginBottom: 6 } }, row && row.label ? row.label : label), payload.map((p, i) => (
      // A series filled with panel2 (the Modeled TDEE bar) would be
      // invisible on the tooltip's own panel2 background — fall back to dim.
      /* @__PURE__ */ React.createElement("div", { key: i, style: { color: p.color === panel2 ? dim : p.color, display: "flex", justifyContent: "space-between", gap: 16 } }, /* @__PURE__ */ React.createElement("span", null, p.name), /* @__PURE__ */ React.createElement("span", null, fmt(p.value, RATE_SERIES_KEYS.has(p.dataKey) ? 2 : 0)))
    )), !hasGapSeries && row && row.gap !== null && row.gap !== void 0 && /* @__PURE__ */ React.createElement("div", { style: {
      color: row.gap < -200 ? coral : row.gap > 200 ? amber : mint,
      display: "flex",
      justifyContent: "space-between",
      gap: 16,
      marginTop: 4,
      paddingTop: 4,
      borderTop: `1px solid ${line}`
    } }, /* @__PURE__ */ React.createElement("span", null, "Gap (kcal)"), /* @__PURE__ */ React.createElement("span", null, row.gap >= 0 ? "+" : "", fmt(row.gap))));
  }
  function macroFloorReason(floorKcal, carbDrivenTarget, carbG, proteinG, fatG, weightKg, raceLoading, preloading, minFatG) {
    if (!(floorKcal >= 0.5)) return null;
    const carbKcal = (carbG || 0) * 4, proteinKcal = (proteinG || 0) * 4, fatKcal = (fatG || 0) * 9;
    let reason;
    if (carbKcal + proteinKcal > carbDrivenTarget) reason = "carbs + protein exceed target";
    else if (raceLoading) reason = "fat minimum (carb-load %)";
    else if (preloading && minFatG * 9 >= carbDrivenTarget * 0.2) reason = `fat minimum ${fmt(minFatG)} g (pre-load)`;
    else reason = "fat minimum 20% of target";
    return {
      reason,
      carbG,
      proteinG,
      fatG,
      carbKcal,
      proteinKcal,
      fatKcal,
      carbGPerKg: weightKg ? (carbG || 0) / weightKg : null,
      before: carbDrivenTarget
    };
  }
  function TargetStackTooltip(props) {
    var _a, _b;
    const { active, payload } = props;
    if (!active || !payload || !payload.length) return null;
    const s = (_b = (_a = payload[0]) == null ? void 0 : _a.payload) == null ? void 0 : _b.targetStack;
    if (!s) return /* @__PURE__ */ React.createElement(CustomTooltip, { ...props });
    const signed = (v) => `${v >= 0 ? "+" : "\u2212"}${fmt(Math.abs(v))}`;
    const nonZero = (v) => Math.abs(v || 0) >= 0.5;
    const demandParts = [
      ["BMR", s.bmr, true],
      [s.rt ? "NEAT (personal)" : "NEAT", s.neat, false],
      ["Training", s.exercise, false],
      ["Planned, not synced yet", s.stacked, false],
      [s.rt ? "EPOC (personal)" : "EPOC", s.epoc, false],
      ["Fatigue buffer", s.fatigue, false]
    ];
    const targetParts = [
      ["Goal adjustment", s.goal],
      ["Trend calibration", s.calibration],
      ["Pre-load repayment", s.repaid],
      ["Pre-load borrow", s.borrowed],
      ["Under-fueling floor", s.rtFloor],
      ["Macro floor", s.macroFloor]
    ];
    const rowStyle = { display: "flex", justifyContent: "space-between", gap: 16 };
    const subtotalStyle = { ...rowStyle, marginTop: 3, paddingTop: 3, borderTop: `1px solid ${line}`, fontWeight: 600 };
    return /* @__PURE__ */ React.createElement("div", { style: { background: panel2, border: `1px solid ${line}`, borderRadius: 4, fontFamily: mono, fontSize: 12 } }, /* @__PURE__ */ React.createElement(CustomTooltip, { ...props, bare: true }), /* @__PURE__ */ React.createElement("div", { style: { padding: "8px 12px 10px", borderTop: `1px solid ${line}` } }, /* @__PURE__ */ React.createElement("div", { style: { color: dim, marginBottom: 4, fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.06em" } }, "Target stack-up (kcal)"), demandParts.filter(([, v, always]) => always || nonZero(v)).map(([name, v], i) => /* @__PURE__ */ React.createElement("div", { key: name, style: { ...rowStyle, color: dim } }, /* @__PURE__ */ React.createElement("span", null, name), /* @__PURE__ */ React.createElement("span", null, i === 0 ? fmt(v) : signed(v)))), /* @__PURE__ */ React.createElement("div", { style: { ...subtotalStyle, color: paper } }, /* @__PURE__ */ React.createElement("span", null, "Demand"), /* @__PURE__ */ React.createElement("span", null, fmt(s.demand))), targetParts.filter(([, v]) => nonZero(v)).map(([name, v]) => /* @__PURE__ */ React.createElement(React.Fragment, { key: name }, /* @__PURE__ */ React.createElement("div", { style: { ...rowStyle, color: dim } }, /* @__PURE__ */ React.createElement("span", null, name), /* @__PURE__ */ React.createElement("span", null, signed(v))), name === "Macro floor" && s.macroFloorWhy && /* @__PURE__ */ React.createElement("div", { style: { color: amber, fontSize: 10.5, paddingLeft: 10, lineHeight: 1.45, maxWidth: 260 } }, /* @__PURE__ */ React.createElement("div", null, "\u21B3 ", s.macroFloorWhy.reason), /* @__PURE__ */ React.createElement("div", { style: { color: dim } }, "carbs ", fmt(s.macroFloorWhy.carbG), " g", s.macroFloorWhy.carbGPerKg !== null ? ` (${fmt(s.macroFloorWhy.carbGPerKg, 1)} g/kg)` : "", " = ", fmt(s.macroFloorWhy.carbKcal), " \xB7 ", "protein ", fmt(s.macroFloorWhy.proteinG), " g = ", fmt(s.macroFloorWhy.proteinKcal), " \xB7 ", "fat ", fmt(s.macroFloorWhy.fatG), " g = ", fmt(s.macroFloorWhy.fatKcal), " ", "\u2192 ", fmt(s.macroFloorWhy.carbKcal + s.macroFloorWhy.proteinKcal + s.macroFloorWhy.fatKcal), " vs ", fmt(s.macroFloorWhy.before), " before the floor")))), /* @__PURE__ */ React.createElement("div", { style: { ...subtotalStyle, color: cyan } }, /* @__PURE__ */ React.createElement("span", null, "Target"), /* @__PURE__ */ React.createElement("span", null, fmt(s.target)))));
  }
  function StatCard({ label, value, color }) {
    return /* @__PURE__ */ React.createElement("div", { className: "card", style: { padding: "16px 18px" } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.06em", color: dim, fontWeight: 600, marginBottom: 8 } }, label), /* @__PURE__ */ React.createElement("div", { style: { fontFamily: mono, fontSize: 22, fontWeight: 600, color } }, value));
  }
  function EmptyState({ icon, text }) {
    return /* @__PURE__ */ React.createElement("div", { style: { padding: "80px 20px", textAlign: "center", color: dim } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "center", marginBottom: 14, opacity: 0.6 } }, /* @__PURE__ */ React.createElement(Icon, { path: icon, size: 28, color: dim })), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 14, maxWidth: 380, margin: "0 auto", lineHeight: 1.6 } }, text));
  }
  const root = ReactDOM.createRoot(document.getElementById("root"));
  root.render(/* @__PURE__ */ React.createElement(App, null));
})();
