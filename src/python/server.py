#!/usr/bin/env python3
"""
Fourth Discipline (formerly Energy Balance) — local backend.

Handles the Strava OAuth flow and calorie lookups server-side, because:
  1. Strava's token exchange endpoint has no CORS support, specifically so that
     apps can't do it from browser JS and leak their client_secret.
  2. Strava only puts `calories` on the per-activity DETAIL endpoint, not the
     summary list, so we have to make one authenticated call per activity.

Fetched activity data is cached to disk (strava_cache.json), keyed by date,
so a given historical date is only ever pulled from Strava once — including
across server restarts. Only "today" is always re-checked live, since new
activities can still land on it. Force a re-check of already-cached dates
with ?refresh=true, or wipe the whole cache via GET /api/strava/cache/clear.

Profile, nutrition log, weight log, and the intervals.icu cache are also
stored server-side now (app_store.json), not in the browser — so every
device pointed at this server (desktop, phone, tablet, on the same network)
sees and edits the same data, instead of each browser having its own copy.

A sign-in is always required since this server is reachable from your whole
network, not just localhost. It's the app's own sign-in page (auth.py), not a
browser pop-up. On first run there's no account yet: you create it in the
app. At http://localhost on this computer that needs nothing more; from
another device it needs the one-time setup code the terminal prints. Forgot
the password: python3 src/python/server.py --reset-login, then create it
again (your data is kept).
    GET  /signin                               sign-in / create-account page
    GET  /api/auth/state                       {mode: "setup"|"signin", signedIn[, codeRequired]}
    POST /api/auth/setup   {code, username, password}   (no code needed on this computer)
    POST /api/auth/signin  {username, password}
    GET  /api/auth/account                     username + signed-in devices
    POST /api/auth/signout, /api/auth/signout-others
    POST /api/auth/revoke  {id}                sign out one other device
    POST /api/auth/password {current, new}     signs out every other device

Optional real HTTPS via Tailscale: if you're on a tailnet, this server can get
a genuine, browser-trusted certificate (via Tailscale's built-in Let's Encrypt
integration) and serve HTTPS on a second port alongside the existing plain-HTTP
one — no self-signed-cert warnings, no browser settings to toggle. This is what
lets phones with "Always use secure connections" enabled (increasingly Chrome's
default) connect cleanly instead of erroring on a plain-HTTP server. See the
"HTTPS via Tailscale" section below.

This uses only the Python standard library — nothing to pip install.

Race Training Mode (optional, profile.raceTrainingMode — Setup -> Goal;
replaced IronMan mode):
  race_training.py learns the athlete's own session costs (kcal/h per
  activity type and heart-rate zone, from Strava / intervals.icu calories
  with activity-kcal-overrides applied) and their NEAT and EPOC (Kalman
  filter over the weigh-ins, regularized toward the current profile), with
  an accuracy flag on each. Saved in the `race-training-calibration` store
  key. While the mode is on, race_training_auto_loop re-fits on its own
  whenever the logged data changes (checked every few minutes) and once a
  day; the app falls back to its standard model wherever a piece isn't
  accurate yet. Strava heart rate for activities cached before it was
  stored is backfilled from the activity list (cheap: 100 per request).
    POST /api/race-training/calibrate   re-fit now and save (via update_store)
    GET  /api/race-training/projection  weekly kcal/carb demand per week of
                                  the live training-schedule, falling back
                                  to configs/schedule_sources/ plan files past
                                  its last session (read-only;
                                  ?from=&to= week-start bounds)
  CLI: python3 src/python/race_training.py --store secrets/app_store.json
       [--plan configs/schedule_sources/<plan>.json] [--out out.json]
  Tests: python3 -m unittest discover -s src/python -p 'test_*.py'

Coach (the Coach tab, coach.py): rule-based checks of load, recovery
  (HRV / resting HR), weight, fueling, intensity, plan and race goals, tuned
  by a stance (conservative / balanced / aggressive), with suggested app
  settings (fueling first). Optionally an AI review by Claude: connect an
  Anthropic API key in Setup -> Connected apps; a review sends a summary of
  the data to the Anthropic API (config.json coach_model / coach_effort).
    GET  /api/coach                     panel state: latest review, history,
                                        running job, live rule checks
    GET  /api/coach/review?id=          one saved review
    POST /api/coach/review              {stance, ai, targets, tzOffsetMin,
                                        feedback?, reviseOf?}: run a review in
                                        the background (feedback = revise one)
    POST /api/coach/answer[/delete]     answers to the coach's questions
    POST /api/coach/feedback[/delete|/parse], /api/coach/protect[/delete]
                                        the athlete's instructions and
                                        keep-as-planned rules (enforced)
    POST /api/coach/schedule-applied    {keys, reviewId[, undo]}: schedule
                                        changes the browser applied (or undid)
  Schedule history (schedule_history.py): every training-schedule write
  (yours, the coach's, plan imports, restores) as a restorable version in
  secrets/schedule_history.json.
    GET  /api/schedule/history          versions, newest first
    GET  /api/schedule/history/version?id=
    POST /api/schedule/history/restore  {id}

Expenditure audit (Setup -> Model tuning -> "Estimate from my data"):
  expenditure_audit.py measures non-exercise expenditure (BMR + NEAT + EPOC +
  TEF) as logged intake minus the smoothed weight change minus device workout
  kcal, and suggests the neatFactor / neatOffset that matches it.
    GET  /api/expenditure/audit?days=56   (read-only)
  CLI: python3 src/python/expenditure_audit.py --store secrets/app_store.json [--days 56] [--json]

Setup:
  1. Run (from the project root):  python3 src/python/server.py
     It prints a setup code (first run only) and two URLs: one for this
     machine, one for other devices on your network. Open the first and
     create your account (no code needed there), or the second and use the
     setup code. (config.json is
     created for you; configs/config.example.json lists every field.)
  2. Open the app, then Setup -> Connected Apps:
     - Strava: a one-time app setup (create an API application at
       strava.com/settings/api; the card shows the two values to enter and
       takes the Client ID/Secret), then "Sign in with Strava". Works from
       http://localhost on this machine with any callback domain, or from
       another address once the app's Authorization Callback Domain is that
       address's host.
     - intervals.icu: paste the API key from Settings -> Developer Settings;
       it's checked and the athlete is filled in. Or "Sign in with
       intervals.icu" if config.json has an intervals_client_id/secret.
     - MacrosFirst: paste a personal access token (mf_live_...); it's
       checked before it's saved.
     Credentials live in secrets/connections.json (connectors/ package).
  3. On other devices (phone, tablet, another computer), open the LAN URL
     printed on startup, and log in with the same credentials. They share
     the same server-side data and connections.
    GET  /api/connectors                    every connected app + its status
    GET  /connect/<id>/start, /connect/<id>/callback   OAuth sign-in
    POST /api/connectors/<id>/connect  {method, fields}  paste a key/token
    POST /api/connectors/<id>/disconnect
    POST /api/connectors/<id>/app      {fields}  app-level OAuth client setup

HTTPS via Tailscale (optional):
  1. In the Tailscale admin console, DNS page: enable MagicDNS, then under
     "HTTPS Certificates" select Enable HTTPS. One-time, account-level.
     Details: https://tailscale.com/docs/how-to/set-up-https-certificates
  2. Make sure the `tailscale` CLI is installed and on PATH on this machine
     (it already is if you installed the Tailscale app).
  3. In config.json, set "tls_enabled": true. Leave "tls_hostname" blank to
     auto-detect this machine's MagicDNS name, or set it explicitly. Leave
     "tls_port" blank to default to port + 1 (e.g. 8082 if port is 8081).
  4. Restart the server. It obtains a real certificate automatically (via
     `tailscale cert`) and serves HTTPS on the new port, alongside the
     existing plain-HTTP server — nothing about the HTTP setup above changes.
     The certificate renews itself automatically in the background.
  5. Use https://<your-tailscale-hostname>:<tls_port>/ from any device on
     your tailnet. Signing in to Strava from there needs the Strava app's
     Authorization Callback Domain set to that host name.

MacrosFirst (optional):
  Nutrition is pulled directly from https://my.macrosfirst.com/v1/days.
  1. Setup -> Connected Apps -> MacrosFirst: create a personal access token
     (the card links to the page) and paste it.
  2. Click "Sync now" there, or wait for the nightly automatic sync
     (macrosfirst_sync_time in config.json, default 04:00).
  3. Optional: tick "Push my daily targets to MacrosFirst on every sync"
     in that same card (or set macrosfirst_push_targets: true in
     config.json) to write this app's targets into your MacrosFirst
     Nutritional Plan on every Sync and nightly auto-sync. This switches an
     Autopilot/Copilot plan to Manual.
Calendar export (optional, Setup -> Calendar export):
  Planned sessions and races go to Google Calendar through its API (a
  dedicated "Training (Fourth Discipline)" calendar by default), or to any
  calendar app as an .ics download / subscription feed. Sessions with a
  start time become timed events; ones without (the default) all-day events.
  Google: create an OAuth client ("Web application", redirect URI
  http://localhost:<port>/gcal/callback, Google Calendar API enabled), set
  google_client_id / google_client_secret in config.json, restart, and click
  "Connect Google Calendar" from localhost. See google_calendar.py.
    GET  /gcal/login, /gcal/callback           OAuth (localhost only)
    GET  /api/gcal/status, /api/gcal/calendars
    POST /api/gcal/settings, /api/gcal/sync, /api/gcal/remove, /api/gcal/disconnect
    GET  /api/calendar/export.ics?from=&to=    download (login required)
    POST /api/calendar/feed  {enabled}         create/rotate/disable the feed
    GET  /calendar/feed/<token>.ics            subscription feed (token only,
                                               no login: calendar apps can't
                                               send one)
"""

import ipaddress
import json
import os
import re
import secrets
import socket
import ssl
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta
import urllib.parse
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import schedule_history
import schedule_sync
import race_training
import intervals_fitness
import expenditure_audit
import macrosfirst_targets
import calendar_export
import coach
import google_calendar
import connectors
import auth
import updates

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
ASSETS_DIR = os.path.join(ROOT, "assets")
CONFIGS_DIR = os.path.join(ROOT, "configs")
JS_DIR = os.path.join(ROOT, "src", "js")

# Where the per-install data lives: config.json, schedule_sources/, the TLS
# cert/key, secrets/ and caches/. Defaults to the project dir itself (the
# bind-mounted checkout docker-compose.yml uses). EB_DATA_DIR moves all of it
# under one separate directory with the same layout — deploy/deploy.sh sets
# it to /data, a named Docker volume, so the image only carries code and an
# image update never touches the data. Shipped files (configs/manifest.json,
# configs/config.example.json) always come from the project dir.
DATA_DIR = os.environ.get("EB_DATA_DIR") or ROOT
DATA_CONFIGS_DIR = os.path.join(DATA_DIR, "configs")
CACHES_DIR = os.path.join(DATA_DIR, "caches")
SECRETS_DIR = os.path.join(DATA_DIR, "secrets")
# "remote" when the image was pushed by deploy/deploy.sh from another
# machine: there's no git checkout or update watcher on this host, so the
# in-app Update button is replaced by a note to run deploy.sh instead.
UPDATE_MODE = os.environ.get("EB_UPDATE_MODE") or "local"
# Set by the Windows launcher (windows/launcher.py) to the installed release.
APP_VERSION = os.environ.get("EB_APP_VERSION") or None
UPDATE_REPO = os.environ.get("EB_UPDATE_REPO") or updates.DEFAULT_REPO
RELEASES_URL = f"https://github.com/{UPDATE_REPO}/releases/latest"

CONFIG_PATH = os.path.join(DATA_CONFIGS_DIR, "config.json")
TOKENS_PATH = os.path.join(SECRETS_DIR, "tokens.json")
CACHE_PATH = os.path.join(CACHES_DIR, "strava_cache.json")
INTERVALS_CACHE_PATH = os.path.join(CACHES_DIR, "intervals_cache.json")
STORE_PATH = os.path.join(SECRETS_DIR, "app_store.json")
GOOGLE_TOKENS_PATH = os.path.join(SECRETS_DIR, "google_tokens.json")
# Version history of training-schedule (schedule_history.py): every write, by
# whom, restorable. Own file: whole-schedule snapshots would bloat the store.
SCHEDULE_HISTORY = schedule_history.ScheduleHistory(os.path.join(SECRETS_DIR, "schedule_history.json"))
SCHEDULE_SOURCES_DIR = os.path.join(DATA_CONFIGS_DIR, "schedule_sources")
TLS_CERT_PATH = os.path.join(DATA_CONFIGS_DIR, "tailscale.crt")
TLS_KEY_PATH = os.path.join(DATA_CONFIGS_DIR, "tailscale.key")
# Update check (updates.py; Windows: GitHub releases, a git checkout: main):
#   GET  /api/update/status   mode, version, check (last result), autoCheck, progress
#   POST /api/update/check    check now (at most every UPDATE_CHECK_MIN_GAP s)
#   POST /api/update/settings {autoCheck}  the daily check (config: update_check)
# On Windows, POST /api/update runs windows/launcher.py update (one-click).
# In-app updates: POST /api/update drops UPDATE_REQUEST_PATH; on the host,
# energy-balance-update.path (installed by install.sh) sees it and runs
# update.sh, which pulls origin/main and re-runs docker compose if main moved,
# reporting progress in UPDATE_STATUS_PATH. The server can't do the rebuild
# itself — it runs inside the container being rebuilt.
UPDATE_REQUEST_PATH = os.path.join(CACHES_DIR, "update_request.json")
UPDATE_STATUS_PATH = os.path.join(CACHES_DIR, "update_status.json")
# Update check (updates.py): the last result, and the Windows one-click
# update's progress (written by windows/launcher.py `update`).
UPDATE_CHECK_PATH = os.path.join(CACHES_DIR, "update_check.json")
UPDATE_PROGRESS_PATH = os.path.join(CACHES_DIR, "update_progress.json")
UPDATE_CHECK_INTERVAL = 24 * 3600
UPDATE_CHECK_MIN_GAP = 30          # seconds between "Check now"s
UPDATE_INSTALL_TIMEOUT = 15 * 60   # an install still "installing" after this failed

STRAVA_API = "https://www.strava.com/api/v3"
INTERVALS_API = "https://intervals.icu/api/v1"

# A device (watch, bike computer) can take a while to sync a finished
# activity up to Strava/intervals.icu — well past midnight into the next
# day, in practice. Treating only literal "today" as live meant a session
# recorded late on a day that had already rolled over to "not today" could
# get cached-as-final without it, and (since only "today" is ever rechecked)
# would then never be picked up at all short of a manual ?refresh=true. Keep
# today AND yesterday live so a late-arriving activity still gets picked up
# on the next normal poll.
LIVE_REFETCH_DAYS = 1
MACROSFIRST_API = "https://my.macrosfirst.com"
MACROSFIRST_SYNC_LOOKBACK_DAYS = 35

# Python's urllib sends "Python-urllib/3.x" by default, which Cloudflare's
# Browser Integrity Check (and similar bot-detection on other APIs) flags
# and blocks outright — surfaces as a 403 "error code: 1010". A normal-looking
# browser User-Agent on our outbound requests avoids that.
OUTBOUND_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
}

# Icon/manifest assets served as static files — see logo-master.svg for the source.
AUTH_PATH = os.path.join(SECRETS_DIR, "auth.json")
SIGNIN_PAGE = os.path.join(ROOT, "signin.html")

STATIC_ASSETS = {
    "/favicon.ico": (ASSETS_DIR, "favicon.ico", "image/x-icon"),
    "/favicon-16x16.png": (ASSETS_DIR, "favicon-16x16.png", "image/png"),
    "/favicon-32x32.png": (ASSETS_DIR, "favicon-32x32.png", "image/png"),
    "/apple-touch-icon.png": (ASSETS_DIR, "apple-touch-icon.png", "image/png"),
    "/icon-192.png": (ASSETS_DIR, "icon-192.png", "image/png"),
    "/icon-512.png": (ASSETS_DIR, "icon-512.png", "image/png"),
    "/icon-192-maskable.png": (ASSETS_DIR, "icon-192-maskable.png", "image/png"),
    "/icon-512-maskable.png": (ASSETS_DIR, "icon-512-maskable.png", "image/png"),
    "/logo-header.png": (ASSETS_DIR, "logo-header.png", "image/png"),
    "/manifest.json": (CONFIGS_DIR, "manifest.json", "application/manifest+json"),
}


# Guards every JSON file's read-modify-write cycle. One global lock is simpler
# than per-file locks and these writes are infrequent/small enough that it
# costs nothing in practice — the goal is just to stop two nearly-simultaneous
# requests from truncating/writing the same file at the same time, which is
# exactly what corrupts it (interleaved partial writes -> invalid JSON).
_json_lock = threading.Lock()


def load_json(path, default=None):
    if not os.path.exists(path):
        return default
    try:
        with open(path, "r") as f:
            return json.load(f)
    except json.JSONDecodeError as e:
        # Don't let one corrupted file permanently break every request that
        # touches it — back it up for manual recovery and start fresh.
        backup_path = f"{path}.corrupt-{int(time.time())}"
        try:
            os.replace(path, backup_path)
            print(f"⚠️  {path} was corrupted ({e}); backed up to {backup_path} and starting fresh.")
        except OSError as backup_err:
            print(f"⚠️  {path} was corrupted ({e}); could not back it up: {backup_err}")
        return default


def save_json(path, data):
    """Writes to a temp file and atomically renames it into place, so a
    reader never sees a partially-written file, and a crash mid-write can't
    corrupt the original. Combined with _json_lock, this is what actually
    fixes the race — atomicity alone isn't enough if two writers still
    interleave their read-modify-write cycles."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp_path = f"{path}.tmp-{os.getpid()}-{threading.get_ident()}"
    with open(tmp_path, "w") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp_path, path)


def load_store():
    """Generic key -> JSON value store, replacing what used to be per-browser
    localStorage. Keys used by the frontend: 'profile', 'nutrition-log',
    'weight-log', 'intervals-cache'."""
    with _json_lock:
        return load_json(STORE_PATH, {})


def save_store(store):
    with _json_lock:
        save_json(STORE_PATH, store)


def update_store(mutate_fn):
    """Atomic read-modify-write for the store: loads it, calls mutate_fn(store)
    to modify it in place (or return a replacement), and saves — all under one
    lock acquisition, so no other request's read-modify-write can interleave
    in between the read and the write. This is the piece that was missing:
    load_store()+save_store() called separately (as two lock acquisitions)
    still leaves a window for another thread to read stale data in between."""
    with _json_lock:
        store = load_json(STORE_PATH, {})
        result = mutate_fn(store)
        save_json(STORE_PATH, result if result is not None else store)
        return result if result is not None else store


def record_schedule_write(before, after, source, note=None):
    """Adds a training-schedule write to its version history; a failure here
    must never fail the write itself."""
    try:
        SCHEDULE_HISTORY.record(before, after, source, note)
    except Exception as e:
        print(f"[schedule-history] couldn't record a version: {e}")


def get_bind_address():
    """Address the listeners bind to: config.json's bind_address, else every
    interface (0.0.0.0, reachable from the LAN/Tailscale). The Windows
    installer sets 127.0.0.1 for "only this computer"."""
    return str((load_json(CONFIG_PATH, {}) or {}).get("bind_address") or "0.0.0.0")


def is_loopback(address):
    return address in ("127.0.0.1", "localhost", "::1")


def get_lan_ip():
    """Best-effort local network IP (doesn't actually send anything to 8.8.8.8,
    just uses a UDP socket to ask the OS which interface would be used)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except Exception:
        return None
    finally:
        s.close()


def get_tls_config():
    """TLS is opt-in via config.json ('tls_enabled': true). Hostname can be
    set explicitly ('tls_hostname') or auto-detected from `tailscale status`.
    Requires MagicDNS + "Enable HTTPS" turned on once in the Tailscale admin
    console (DNS page) — tailscale.com/docs/how-to/set-up-https-certificates."""
    cfg = load_json(CONFIG_PATH, {})
    if not cfg.get("tls_enabled"):
        return None
    pinned = bool(cfg.get("tls_hostname"))
    hostname = cfg.get("tls_hostname") or get_tailscale_hostname()
    if not hostname:
        print("⚠️  tls_enabled is true but no tls_hostname is set and none could be")
        print("     auto-detected from `tailscale status`. Set tls_hostname in config.json,")
        print("     or make sure the tailscale CLI is on PATH and you're logged in.")
        return None
    tls_port = cfg.get("tls_port") or (cfg.get("port", 8081) + 1)
    return {"hostname": hostname, "port": tls_port, "pinned": pinned}


def get_tailscale_hostname():
    """Reads this machine's MagicDNS name from `tailscale status --json`."""
    try:
        result = subprocess.run(
            ["tailscale", "status", "--json"],
            capture_output=True, text=True, timeout=10,
        )
        if result.returncode != 0:
            return None
        data = json.loads(result.stdout)
        dns_name = (data.get("Self", {}) or {}).get("DNSName", "")
        return dns_name.rstrip(".") or None
    except Exception:
        return None


# A machine's FIRST `tailscale cert` has to go through Let's Encrypt's DNS
# challenge, which regularly takes over a minute; after that tailscaled
# answers from its cache instantly. A short timeout kills that first request
# every time, so it could never succeed.
TLS_CERT_TIMEOUT = 300
# If getting a cert fails, try again this often (instead of staying on HTTP
# until someone restarts the server).
TLS_RETRY_SECONDS = 5 * 60


def ensure_tls_cert(hostname, cert_path, key_path):
    """Obtains (or renews) a real, trusted certificate for this hostname via
    Tailscale's built-in Let's Encrypt integration. Safe to call repeatedly —
    Tailscale just hands back the existing cert if it's still valid, so this
    can run on every startup and periodically thereafter without any cost."""
    try:
        result = subprocess.run(
            ["tailscale", "cert", "--cert-file", cert_path, "--key-file", key_path, hostname],
            capture_output=True, text=True, timeout=TLS_CERT_TIMEOUT,
        )
        if result.returncode != 0:
            print(f"  `tailscale cert` failed: {result.stderr.strip()}")
            return False
        return True
    except FileNotFoundError:
        print("  `tailscale` CLI not found on PATH — install Tailscale and make sure it's on PATH.")
        return False
    except Exception as e:
        print(f"  `tailscale cert` error: {e}")
        return False


def run_https_server(port, cert_path, key_path, ready_box):
    """Runs a second, HTTPS listener alongside the main HTTP one — same
    Handler, same data, different transport. Kept separate from the primary
    HTTP server (rather than replacing it) specifically so the Strava OAuth
    callback — which is hardcoded to plain http://localhost by Strava's own
    Authorization Callback Domain rules — keeps working unmodified."""
    https_server = ThreadingHTTPServer((get_bind_address(), port), Handler)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert_path, key_path)
    https_server.socket = context.wrap_socket(https_server.socket, server_side=True)
    ready_box["server"] = https_server
    ready_box["context"] = context
    ready_box["event"].set()
    https_server.serve_forever()


def https_setup_loop(tls_cfg):
    """Gets a cert and starts the HTTPS listener, retrying every
    TLS_RETRY_SECONDS until it works; then hands off to tls_renewal_loop."""
    hostname, port = tls_cfg["hostname"], tls_cfg["port"]
    while True:
        if ensure_tls_cert(hostname, TLS_CERT_PATH, TLS_KEY_PATH):
            ready_box = {"event": threading.Event()}
            threading.Thread(
                target=run_https_server,
                args=(port, TLS_CERT_PATH, TLS_KEY_PATH, ready_box),
                daemon=True,
            ).start()
            ready_box["event"].wait(timeout=10)
            if "context" in ready_box:
                print(f"  HTTPS (real, trusted cert): https://{hostname}:{port}/")
                tls_renewal_loop(hostname, TLS_CERT_PATH, TLS_KEY_PATH, ready_box["context"])
                return
            print("  ⚠️  HTTPS listener failed to start — staying on HTTP only.")
            return
        print("  ⚠️  Could not obtain a TLS certificate — on HTTP only for now.")
        print("     Make sure MagicDNS + \"Enable HTTPS\" are turned on for your tailnet:")
        print("     https://tailscale.com/docs/how-to/set-up-https-certificates")
        print(f"     Retrying in {TLS_RETRY_SECONDS // 60} minutes.")
        time.sleep(TLS_RETRY_SECONDS)


def tls_renewal_loop(hostname, cert_path, key_path, ssl_context):
    """Re-runs `tailscale cert` roughly daily. Reloading the context in place
    (rather than restarting the server) means already-open connections are
    unaffected and new ones just start picking up the renewed cert."""
    while True:
        time.sleep(20 * 60 * 60)
        if ensure_tls_cert(hostname, cert_path, key_path):
            try:
                ssl_context.load_cert_chain(cert_path, key_path)
                print("[tls] Certificate renewed.")
            except Exception as e:
                print(f"[tls] Renewed cert failed to load: {e}")


def load_cache():
    """Persistent on-disk cache of Strava activities, keyed by ISO date.
    An empty list for a date means "confirmed no activities that day" — a
    known rest day, not a gap. This survives server restarts, so a date is
    only ever fetched from Strava once (except today, always re-checked)."""
    return load_json(CACHE_PATH, {"by_date": {}})


def save_cache(cache):
    save_json(CACHE_PATH, cache)


def load_intervals_cache():
    """Same idea as the Strava cache, but for intervals.icu: activities and
    wellness entries, both keyed by ISO date. Fetched server-side now, so
    the data is available to every device without any browser having to
    have made the request first."""
    return load_json(INTERVALS_CACHE_PATH, {"activities_by_date": {}, "wellness_by_date": {}})


def save_intervals_cache(cache):
    save_json(INTERVALS_CACHE_PATH, cache)


# Two requests can write intervals_cache.json at once (the dashboard's Sync
# runs the activity pull and the fitness pull side by side). save_json is
# atomic, so the file can't be corrupted, but a bare load/save pair would
# drop the other request's update. Network fetches happen outside the lock;
# only the reload-merge-save is held.
_intervals_cache_lock = threading.Lock()


def update_intervals_cache(mutate_fn):
    with _intervals_cache_lock:
        cache = load_intervals_cache()
        mutate_fn(cache)
        save_intervals_cache(cache)
        return cache


# Connected apps (connectors/): every provider credential lives in
# secrets/connections.json; app-level settings (a provider's OAuth client)
# stay in config.json. One context for now: a multi-user server would build
# one per user.
CONNECTIONS_PATH = os.path.join(SECRETS_DIR, "connections.json")
CONNECTOR_CTX = connectors.ConnectorContext(
    credentials=connectors.CredentialStore(CONNECTIONS_PATH),
    app_config=connectors.AppConfig(CONFIG_PATH, _json_lock),
    http=connectors.Http(OUTBOUND_HEADERS),
    legacy={"strava_tokens": TOKENS_PATH},
)
CONNECTORS = connectors.Registry(connectors.default_connectors())
STRAVA = CONNECTORS["strava"]
INTERVALS = CONNECTORS["intervals"]
MACROSFIRST = CONNECTORS["macrosfirst"]
ANTHROPIC = CONNECTORS["anthropic"]
_oauth_states = connectors.OAuthStates()


def get_intervals_config():
    """{"athlete_id", "headers"} for the intervals.icu API (API key or OAuth
    token, whichever the connection uses), or None when not connected."""
    return INTERVALS.api_access(CONNECTOR_CTX)


# Plausible bounds for a manual recovery entry: HRV (rMSSD, ms) and resting
# heart rate (bpm). Outside them is almost certainly a typo.
RECOVERY_LIMITS = {"hrv": (1, 300, "HRV", "ms"), "restingHr": (20, 150, "Resting HR", "bpm")}


def clean_recovery_entry(body):
    """(entry, error) for a /api/recovery/day body. entry holds only the
    fields given as numbers ({} = nothing left, delete the day)."""
    entry = {}
    for key, (lo, hi, label, unit) in RECOVERY_LIMITS.items():
        v = body.get(key)
        if v is None:
            continue
        if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v:
            return None, f"{label} must be a number"
        if not lo <= v <= hi:
            return None, f"{label} must be between {lo} and {hi} {unit}"
        entry[key] = round(float(v), 1)
    return entry, None


def http_get_json_headers(url, headers):
    req = urllib.request.Request(url, headers={**OUTBOUND_HEADERS, **headers})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode())


def date_range(start_date, end_date):
    d0 = time.mktime(time.strptime(start_date, "%Y-%m-%d"))
    d1 = time.mktime(time.strptime(end_date, "%Y-%m-%d"))
    dates = []
    cur = d0
    while cur <= d1:
        dates.append(time.strftime("%Y-%m-%d", time.localtime(cur)))
        cur += 86400
    return dates


def get_macrosfirst_config():
    token = MACROSFIRST.token(CONNECTOR_CTX)
    if not token:
        return None
    cfg = load_json(CONFIG_PATH, {})
    return {"token": token, "sync_time": cfg.get("macrosfirst_sync_time") or "04:00",
            "push_targets": cfg.get("macrosfirst_push_targets") is True}


def set_macrosfirst_push_targets(enabled):
    """Persists the push-targets flag into config.json (the same file the
    server writes for other settings), so the UI toggle
    and a hand edit of config.json are the same setting."""
    with _json_lock:
        cfg = load_json(CONFIG_PATH, {})
        cfg["macrosfirst_push_targets"] = bool(enabled)
        save_json(CONFIG_PATH, cfg)


# Nutrient-map keys (USDA codes, per the MacrosFirst API's DayResponse.nutrients)
# for the four macros the app tracks. Preferred over the same-named top-level
# fields on DayResponse, which the API marks deprecated.
MACROSFIRST_NUTRIENT_KEYS = {"calories": "208", "protein": "203", "carbs": "205", "fat": "204"}


def macrosfirst_day_macros(day):
    """Returns None when the day has no nutrient data at all (e.g. a future
    date that hasn't been logged yet), so callers can omit it rather than
    writing a false all-zero entry that the chart would then plot as a real
    (and wrong) intake value."""
    nutrients = day.get("nutrients") or {}
    result = {}
    has_data = False
    for field, nutrient_key in MACROSFIRST_NUTRIENT_KEYS.items():
        value = nutrients.get(nutrient_key)
        if value is None:
            value = day.get(field)  # fall back to the deprecated top-level field
        if value is not None:
            has_data = True
        result[field] = value or 0
    return result if has_data else None


def fetch_macrosfirst_days(token, from_date, to_date):
    """GET /v1/days, which returns full day detail (including the nutrients
    map) for every day in the range — max 62 days per the API's own limit,
    well above MACROSFIRST_SYNC_LOOKBACK_DAYS."""
    url = f"{MACROSFIRST_API}/v1/days?from_date={from_date}&to_date={to_date}"
    return http_get_json(url, token)


def http_post_json(url, token, payload):
    req = urllib.request.Request(
        url, data=json.dumps(payload).encode(), method="POST",
        headers={**OUTBOUND_HEADERS, "Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode())


def macrosfirst_local_today(tz_offset_min):
    """The athlete's calendar date. The server can't use its own clock: the
    Docker image has no timezone configured, so datetime.now() is UTC, which
    is already "tomorrow" by afternoon/evening in the Americas. That made
    the push window start a day late and skip today entirely. The browser
    sends its UTC offset with each push; it's saved so the nightly re-push
    (no browser involved) uses the same local date."""
    if isinstance(tz_offset_min, (int, float)) and not isinstance(tz_offset_min, bool) and abs(tz_offset_min) <= 14 * 60:
        return (datetime.utcnow() + timedelta(minutes=tz_offset_min)).date()
    return datetime.now().date()


def push_macrosfirst_targets(mcfg, target_plan=None, tz_offset_min=None):
    """Writes the app's macro targets for today..today+6 into the user's
    MacrosFirst Nutritional Plan (see macrosfirst_targets for why it's a
    rolling weekday window). `target_plan` ({date: targets}) is what the
    browser just computed; it's saved to the store first so the nightly
    auto-sync can re-push it once the day rolls over. With no plan given,
    the saved one is used. Returns a summary dict; the same summary is kept
    at store key macrosfirst-target-push. Skips the POST when MacrosFirst
    already holds these exact targets."""
    if target_plan is not None:
        def save_plan(s):
            s["macrosfirst-target-plan"] = target_plan
            if tz_offset_min is not None:
                s["macrosfirst-target-tz-offset"] = tz_offset_min
            return s
        update_store(save_plan)
    else:
        target_plan = load_store().get("macrosfirst-target-plan") or {}
    if tz_offset_min is None:
        tz_offset_min = load_store().get("macrosfirst-target-tz-offset")

    today = macrosfirst_local_today(tz_offset_min)
    if not any(macrosfirst_targets.clean_targets(target_plan.get((today + timedelta(days=i)).isoformat()))
               for i in range(macrosfirst_targets.PUSH_WINDOW_DAYS)):
        raise ValueError("No targets for the coming week yet — open the dashboard and Sync once.")

    user = http_get_json(f"{MACROSFIRST_API}/v1/users/", mcfg["token"])
    if not user.get("has_nutritional_plan"):
        raise ValueError("This MacrosFirst account has no Nutritional Plan yet (it still uses the older "
                         "scheduled goals, which this app doesn't write). Set up a plan in the MacrosFirst app first.")
    plan = http_get_json(f"{MACROSFIRST_API}/v1/nutritional-plan/", mcfg["token"])
    current = plan.get("schedule") or {}
    schedule, pushed = macrosfirst_targets.build_week_schedule(current, target_plan, today)
    previous_mode = plan.get("mode")
    changed = not macrosfirst_targets.schedules_equal(current, schedule) or previous_mode != 2
    if changed:
        http_post_json(f"{MACROSFIRST_API}/v1/nutritional-plan/", mcfg["token"], {"schedule": schedule})
    # Read today back, so the UI can say so if MacrosFirst keeps an older
    # target for a day that's already started instead of taking the new one.
    today_key = today.isoformat()
    want = schedule[macrosfirst_targets.WEEKDAYS[today.weekday()]]
    today_goal = None
    try:
        today_goal = (http_get_json(f"{MACROSFIRST_API}/v1/days/{today_key}", mcfg["token"]) or {}).get("goal")
    except (urllib.error.URLError, OSError, ValueError) as e:
        print(f"[macrosfirst-push] couldn't read back {today_key}: {e}")
    today_check = None
    if today_goal is not None:
        got = {f: today_goal.get(f) for f in macrosfirst_targets.FIELDS}
        today_check = {
            "date": today_key, "sent": want, "macrosfirst": got,
            "matches": all(got[f] is not None and abs(float(got[f]) - float(want[f])) <= 1 for f in macrosfirst_targets.FIELDS),
        }
    summary = {
        "at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "changed": changed,
        "previousMode": macrosfirst_targets.PLAN_MODES.get(previous_mode, previous_mode),
        "today": today_key,
        "todayCheck": today_check,
        "pushed": {d: {"weekday": wd, **schedule[wd]} for d, wd in pushed.items()},
    }

    def save_summary(s):
        s["macrosfirst-target-push"] = summary
        return s
    update_store(save_summary)
    return summary


def normalize_nutrition_entry(raw):
    """Python mirror of the frontend's normalizeNutritionEntry — keeps manual
    and macrosfirst entries separate so one never silently clobbers the other."""
    if not raw:
        return {"manual": None, "macrosfirst": None}
    if "manual" in raw or "macrosfirst" in raw:
        return {"manual": raw.get("manual"), "macrosfirst": raw.get("macrosfirst")}
    return {"manual": raw, "macrosfirst": None}  # legacy flat shape


def merge_macrosfirst_into_nutrition(nutrition, updates):
    """Merges {date: {calories,protein,carbs,fat}} into nutrition-log's
    macrosfirst slot per date, preserving each date's manual entry (never
    touching it). Mutates and returns `nutrition`. Shared by the MacrosFirst
    auto-sync background job and the client-triggered CSV/MacrosFirst bulk
    import, so the two merge rules can't drift apart."""
    for date_key, macros in updates.items():
        existing = normalize_nutrition_entry(nutrition.get(date_key))
        existing["macrosfirst"] = macros
        nutrition[date_key] = existing
    return nutrition


def sync_macrosfirst(mcfg, days_back=MACROSFIRST_SYNC_LOOKBACK_DAYS):
    """Fetches the last `days_back` days from the MacrosFirst API and writes
    them straight into nutrition-log's macrosfirst slot for each date.
    Re-fetching already-synced dates is intentional and harmless (the merge
    is a per-date overwrite of just the macrosfirst slot) — it's how a
    correction made in MacrosFirst after the fact still reaches this app.
    Shared by the manual /api/macrosfirst/sync endpoint and the nightly
    auto-sync job, so the two can't drift apart."""
    today = time.strftime("%Y-%m-%d", time.localtime())
    from_date = time.strftime("%Y-%m-%d", time.localtime(time.time() - days_back * 86400))
    days = fetch_macrosfirst_days(mcfg["token"], from_date, today)  # network call — kept outside the lock below
    updates = {day["day"]: macrosfirst_day_macros(day) for day in days}
    updates = {date_key: macros for date_key, macros in updates.items() if macros is not None}  # skip days with no logged data (e.g. not-yet-happened)

    # Only this part touches the shared file, and it's a fast in-memory merge —
    # re-reads nutrition-log fresh under the lock so a concurrent write to some
    # other date (e.g. a manual entry from the browser) can't get clobbered.
    def mutate(s):
        nutrition = s.get("nutrition-log") or {}
        merge_macrosfirst_into_nutrition(nutrition, updates)
        s["nutrition-log"] = nutrition
        s["macrosfirst-last-auto-sync"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        return s
    update_store(mutate)
    return updates


def seconds_until_next(hh, mm):
    now = datetime.now()
    target = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if target <= now:
        target += timedelta(days=1)
    return (target - now).total_seconds()


def macrosfirst_auto_sync_loop():
    while True:
        mcfg = get_macrosfirst_config()
        time_str = (mcfg or {}).get("sync_time") or "04:00"
        try:
            hh, mm = (int(x) for x in time_str.split(":"))
        except Exception:
            hh, mm = 4, 0
        wait = seconds_until_next(hh, mm)
        print(f"[macrosfirst-sync] next automatic sync at {hh:02d}:{mm:02d} (in {wait / 3600:.1f}h)")
        time.sleep(wait)
        mcfg = get_macrosfirst_config()  # connected or disconnected while asleep
        if not mcfg:
            continue
        try:
            updates = sync_macrosfirst(mcfg)
            print(f"[macrosfirst-sync] imported {len(updates)} day(s)")
            if mcfg.get("push_targets"):
                summary = push_macrosfirst_targets(mcfg)
                print(f"[macrosfirst-sync] targets pushed for {len(summary['pushed'])} day(s)"
                      f"{'' if summary['changed'] else ' (already up to date)'}")
        except urllib.error.HTTPError as e:
            print(f"[macrosfirst-sync] failed: MacrosFirst API error {e.code}: {e.read().decode()}")
        except Exception as e:
            print(f"[macrosfirst-sync] failed: {e}")


def schedule_sources_sync_loop(poll_seconds=30):
    """Watches every schedule_sources/*.json file and re-imports one the
    moment its content changes — detected by sha256, not mtime, so a touch
    or a checkout that doesn't actually change the plan can't trigger a
    pointless re-import. Hashes are kept in the store itself
    (schedule-source-hashes) so a server restart doesn't re-import every
    file from scratch. A file that fails to parse is logged and its bad
    hash is still recorded, so it's only retried once its content changes
    again (e.g. once you fix it) rather than every poll."""
    while True:
        time.sleep(poll_seconds)
        try:
            sources = schedule_sync.discover_schedule_sources(SCHEDULE_SOURCES_DIR)
        except OSError as e:
            print(f"[schedule-sync] failed to list {SCHEDULE_SOURCES_DIR}: {e}")
            continue

        for path, source_tag in sources:
            try:
                new_hash = schedule_sync.file_sha256(path)
            except OSError as e:
                print(f"[schedule-sync] {source_tag}: could not read {path}: {e}")
                continue

            store = load_store()
            old_hash = (store.get("schedule-source-hashes") or {}).get(source_tag)
            if old_hash == new_hash:
                continue

            try:
                with open(path) as f:
                    plan = json.load(f)
            except (OSError, json.JSONDecodeError) as e:
                print(f"[schedule-sync] {source_tag}: invalid JSON in {path}: {e}")

                def mark_bad(s, tag=source_tag, h=new_hash):
                    hashes = s.setdefault("schedule-source-hashes", {})
                    hashes[tag] = h
                    return s
                update_store(mark_bad)
                continue

            try:
                before_box = []

                def mutate(s, plan=plan, tag=source_tag, h=new_hash):
                    before_box.append(s.get("training-schedule") or [])
                    new_schedule, lines = schedule_sync.sync_source_into_store(s, plan, tag)
                    s["training-schedule"] = new_schedule
                    hashes = s.setdefault("schedule-source-hashes", {})
                    hashes[tag] = h
                    for line in lines:
                        print(f"[schedule-sync] {line}")
                    return s
                synced = update_store(mutate)
                record_schedule_write(before_box[0], synced.get("training-schedule") or [], "plan import",
                                      f"Plan file {source_tag}")
                schedule_gcal_autosync("plan file changed")
            except Exception as e:
                # A syntactically-valid-JSON-but-wrong-shape file (missing keys
                # a plan/entries file is expected to have) must not take the
                # whole background thread down with it — every other source
                # file would silently stop auto-importing too. Log it and mark
                # the hash bad, same as the JSON-parse-failure case above, so
                # it's only retried once the file's content actually changes.
                print(f"[schedule-sync] {source_tag}: import failed: {e}")

                def mark_bad(s, tag=source_tag, h=new_hash):
                    hashes = s.setdefault("schedule-source-hashes", {})
                    hashes[tag] = h
                    return s
                update_store(mark_bad)


def load_schedule_source_plans():
    """Every schedule_sources/*.json file in "plan" shape ({meta, weeks}),
    oldest-modified first, so race_training.project_plan lets the newest
    file win for any week two files both cover. "entries"-shape files carry
    no week structure and are skipped. Read-only — never touches the store."""
    plans = []
    for path, tag in schedule_sync.discover_schedule_sources(SCHEDULE_SOURCES_DIR):
        try:
            with open(path) as f:
                data = json.load(f)
            mtime = os.path.getmtime(path)
        except (OSError, json.JSONDecodeError) as e:
            print(f"[race-training] skipping {path}: {e}")
            continue
        if isinstance(data, dict) and isinstance(data.get("weeks"), list):
            plans.append((mtime, tag, data))
    plans.sort(key=lambda t: t[0])
    return [(tag, data) for _, tag, data in plans]


RACE_TRAINING_KEY = "race-training-calibration"
RACE_TRAINING_TZ_KEY = "race-training-tz-offset"
RACE_TRAINING_POLL_SECONDS = 5 * 60
STRAVA_HR_FIELDS = ("average_heartrate", "max_heartrate")
# Coach (coach.py): paces, speeds, power. Stored on new fetches; older cache
# entries are backfilled the same way as heart rate.
STRAVA_PERF_FIELDS = ("distance", "average_speed", "total_elevation_gain", "average_watts",
                      "weighted_average_watts", "device_watts")
_race_training_lock = threading.Lock()


def strava_hr_from_disk_cache(fields=STRAVA_HR_FIELDS):
    """{activity id: {field: value}} from the server's own Strava cache, for
    activities whose `fields` (default: heart rate) have been fetched."""
    out = {}
    for acts in (load_cache().get("by_date") or {}).values():
        for a in acts or []:
            if any(k in a for k in fields):
                out[str(a.get("id"))] = {k: a.get(k) for k in fields}
    return out


def merge_strava_hr(activities, hr_by_id, fields=STRAVA_HR_FIELDS):
    """Adds cached heart rate (or other `fields`) to store-side Strava
    activities that lack it. Returns how many changed. (The browser writes
    the store's strava-cache from its own in-memory copy, which may predate
    a backfill.)"""
    n = 0
    for a in activities or []:
        hr = hr_by_id.get(str(a.get("id")))
        if hr and any(a.get(k) is None and hr.get(k) is not None for k in fields):
            for k in fields:
                if a.get(k) is None:
                    a[k] = hr.get(k)
            n += 1
    return n


def backfill_strava_heart_rate(max_pages=30, fields=STRAVA_HR_FIELDS):
    """Strava activities cached before heart rate was stored have no HR
    fields. Their date range is re-listed from /athlete/activities (the
    summary carries average/max HR, 100 activities a request — no detail
    calls), and the fields are merged into the disk cache; an activity
    Strava reports without HR gets None, so it isn't asked about again.
    The coach uses the same path for STRAVA_PERF_FIELDS.
    Returns {"updated": n, "pending": n} or {"error": ...}."""
    tokens = strava_tokens()
    if not tokens:
        return {"error": "Strava not connected"}
    cache = load_cache()
    by_date = cache.get("by_date") or {}
    missing_dates = sorted(d for d, acts in by_date.items()
                           if any(not any(k in a for k in fields) for a in acts or []))
    if not missing_dates:
        return {"updated": 0, "pending": 0}
    after_ts = int(time.mktime(time.strptime(missing_dates[0], "%Y-%m-%d")))
    before_ts = int(time.mktime(time.strptime(missing_dates[-1], "%Y-%m-%d"))) + 86400
    summaries = {}
    try:
        for page in range(1, max_pages + 1):
            url = f"{STRAVA_API}/athlete/activities?after={after_ts}&before={before_ts}&per_page=100&page={page}"
            batch = http_get_json(url, tokens["access_token"])
            for x in batch or []:
                summaries[str(x.get("id"))] = x
            if not batch or len(batch) < 100:
                break
    except urllib.error.HTTPError as e:
        return {"error": f"Strava API error {e.code}"}
    except Exception as e:
        return {"error": str(e)}
    updated = pending = 0

    def apply(c):
        nonlocal updated, pending
        updated = pending = 0
        for d in missing_dates:
            for a in (c.get("by_date") or {}).get(d) or []:
                if any(k in a for k in fields):
                    continue
                x = summaries.get(str(a.get("id")))
                if x is None:
                    pending += 1
                    continue
                for k in fields:
                    a[k] = x.get(k)
                updated += 1
        return c
    cache = apply(load_cache())
    save_cache(cache)
    return {"updated": updated, "pending": pending}


def race_training_today(store):
    """The athlete's calendar date (see macrosfirst_local_today): the offset
    the browser sent with its last calibrate request, else MacrosFirst's."""
    off = store.get(RACE_TRAINING_TZ_KEY)
    if off is None:
        off = store.get("macrosfirst-target-tz-offset")
    return macrosfirst_local_today(off)


def race_training_snapshot():
    """The store as the calibration should see it: store-side Strava
    activities topped up with heart rate from the server's disk cache."""
    snapshot = load_store()
    sc = snapshot.get("strava-cache")
    if isinstance(sc, dict):
        merge_strava_hr(sc.get("activities"), strava_hr_from_disk_cache())
    return snapshot


def run_race_training_calibration(backfill=True):
    """Re-fits the Race Training models and saves them under
    `race-training-calibration` (dropping the old `ironman-calibration`).
    The fit (~1-2 s) runs on a snapshot OUTSIDE the store lock; only the
    final single-key write goes through update_store, so a concurrent
    nutrition/weight save is never blocked on it or clobbered by it. The
    heart-rate merge is written back to the store's strava-cache too, so
    the browser sees it on its next load."""
    with _race_training_lock:
        backfill_result = backfill_strava_heart_rate() if backfill else None
        snapshot = race_training_snapshot()
        plans = [p for _, p in load_schedule_source_plans()]
        calibration = race_training.run_calibration(
            snapshot, plans, race_training_today(snapshot), prev=snapshot.get(RACE_TRAINING_KEY))
        if backfill_result and backfill_result.get("error") and backfill_result["error"] != "Strava not connected":
            calibration["notes"].append(f"Heart-rate backfill from Strava skipped: {backfill_result['error']}.")
        hr_by_id = strava_hr_from_disk_cache()

        def mutate(s):
            s[RACE_TRAINING_KEY] = calibration
            s.pop("ironman-calibration", None)
            sc = s.get("strava-cache")
            if isinstance(sc, dict):
                merge_strava_hr(sc.get("activities"), hr_by_id)
            return s
        update_store(mutate)
        return calibration


def race_training_refit_due(store):
    """Why a re-fit is due (a short string), or None. Only while the mode is
    on: no calibration yet / an IronMan-era one, a new day (recency weights
    and the window move), or any input changed since the last fit."""
    if not race_training.mode_enabled(store.get("profile")):
        return None
    cal = store.get(RACE_TRAINING_KEY)
    if not isinstance(cal, dict) or cal.get("version") != race_training.CALIBRATION_VERSION:
        return "no calibration yet"
    if cal.get("fittedOn") != race_training.d2s(race_training_today(store)):
        return "new day"
    if cal.get("inputHash") != race_training.input_fingerprint(store):
        return "new data"
    return None


def race_training_auto_loop(poll_seconds=RACE_TRAINING_POLL_SECONDS):
    """Keeps the Race Training models current without anyone pressing a
    button: new activities, weigh-ins or food logs (from any device, or the
    nightly MacrosFirst sync) trigger a re-fit within a few minutes."""
    time.sleep(20)
    while True:
        try:
            snapshot = race_training_snapshot()
            why = race_training_refit_due(snapshot)
            if why:
                cal = run_race_training_calibration()
                st = cal.get("status") or {}
                print(f"[race-training] re-fit ({why}): {'active' if st.get('active') else 'learning'}, "
                      f"{st.get('costCellsReady')}/{st.get('costCellsTotal')} cost cells ready")
        except Exception as e:
            print(f"[race-training] auto re-fit failed: {e}")
        time.sleep(poll_seconds)


# ---------- coach (coach.py) ----------
# Rule-based checks always; the AI coach (Claude, via the `anthropic`
# connector's API key) when asked. A review runs in a background thread (an
# AI review takes a minute or two) and is saved at `coach-reviews` (newest
# first); the browser polls GET /api/coach for the job's stage. Answers to the
# coach's questions are at `coach-answers`; race goal times live on the race
# entries in `training-schedule` (goalTime / goalPriority / goalNotes).
COACH_MAX_TARGET_DAYS = 120
_coach_lock = threading.Lock()
_coach_job = {"state": "idle"}


def coach_config():
    """Model and effort for the AI coach (config.json coach_model /
    coach_effort, defaults in coach.py)."""
    model = CONNECTOR_CTX.app_config.get("coach_model") or coach.DEFAULT_MODEL
    effort = CONNECTOR_CTX.app_config.get("coach_effort") or coach.DEFAULT_EFFORT
    if effort not in ("low", "medium", "high", "xhigh", "max"):
        effort = coach.DEFAULT_EFFORT
    return str(model), effort


def coach_snapshot(backfill=False):
    """The store as the coach should see it: store-side Strava activities
    topped up with heart rate and distance/speed/power from the server's disk
    cache (backfilled from Strava's activity list first when asked), plus the
    intervals.icu fitness cache (CTL/ATL/HRV/resting HR)."""
    fields = STRAVA_HR_FIELDS + STRAVA_PERF_FIELDS
    if backfill:
        with _race_training_lock:
            for f in (STRAVA_HR_FIELDS, STRAVA_PERF_FIELDS):
                res = backfill_strava_heart_rate(fields=f)
                if res.get("error") and res["error"] != "Strava not connected":
                    print(f"[coach] Strava backfill skipped: {res['error']}")
    snapshot = load_store()
    sc = snapshot.get("strava-cache")
    if isinstance(sc, dict):
        merge_strava_hr(sc.get("activities"), strava_hr_from_disk_cache(fields), fields)
    fitness = (load_intervals_cache() or {}).get("fitness_by_date") or {}
    return snapshot, fitness


def coach_job_status():
    with _coach_lock:
        return dict(_coach_job)


def _coach_job_update(**kw):
    with _coach_lock:
        _coach_job.update(kw)


def start_coach_review(stance, use_agent, targets, revision=None):
    """Starts a review in the background; False if one is already running.
    revision = {"feedback", "previousId"}: an AI review revised on the
    athlete's feedback about an earlier one."""
    with _coach_lock:
        if _coach_job.get("state") == "running":
            return False
        _coach_job.clear()
        _coach_job.update(state="running", stage="reading your data", startedAt=int(time.time()),
                          useAgent=use_agent, stance=stance)
    threading.Thread(target=_run_coach_review, args=(stance, use_agent, targets, revision), daemon=True).start()
    return True


def _run_coach_review(stance, use_agent, targets, revision=None):
    try:
        key = ANTHROPIC.api_key(CONNECTOR_CTX) if use_agent else None
        if use_agent and not key:
            raise coach.CoachError("Claude isn't connected: add an API key in Setup → Connected apps.")
        snapshot, fitness = coach_snapshot(backfill=True)
        digest = coach.build_digest(snapshot, race_training_today(snapshot), fitness, targets,
                                    snapshot.get(coach.ANSWERS_KEY), plans=load_schedule_source_plans())
        review = coach.rules_review(digest, stance, snapshot)
        if use_agent:
            model, effort = coach_config()
            _coach_job_update(stage="asking the coach")
            rev = None
            if revision and revision.get("feedback"):
                prev = next((r for r in snapshot.get(coach.REVIEWS_KEY) or []
                             if isinstance(r, dict) and r.get("id") == revision.get("previousId")), None)
                rev = {"feedback": revision["feedback"], "previous": prev}
            review = coach.run_agent(digest, review, snapshot, stance, key, model=model, effort=effort,
                                     progress=lambda m: _coach_job_update(stage=m), revision=rev)
        update_store(lambda s: coach.add_review(s, review))
        _coach_job_update(state="done", stage=None, finishedAt=int(time.time()), reviewId=review["id"])
        print(f"[coach] {review['mode']} review saved: {review['verdict']['status']}")
    except coach.CoachError as e:
        _coach_job_update(state="error", stage=None, error=str(e), finishedAt=int(time.time()))
    except Exception as e:
        print(f"[coach] review failed: {e!r}")
        _coach_job_update(state="error", stage=None, error=f"Review failed: {e}", finishedAt=int(time.time()))


def coach_overview(stance=None):
    """GET /api/coach[?stance=]: settings, the latest review and history,
    the job, and a live rule-based check (cheap, no network) with the given
    stance, else the saved one (profile.coachStance)."""
    snapshot, fitness = coach_snapshot()
    profile = snapshot.get("profile") or {}
    stance = coach.normalize_stance(stance or profile.get("coachStance"))
    live, live_error = None, None
    try:
        digest = coach.build_digest(snapshot, race_training_today(snapshot), fitness, None,
                                    snapshot.get(coach.ANSWERS_KEY), plans=load_schedule_source_plans())
        live = coach.rules_review(digest, stance, snapshot)
    except Exception as e:
        live_error = f"Couldn't run the checks: {e}"
    reviews = [r for r in (snapshot.get(coach.REVIEWS_KEY) or []) if isinstance(r, dict)]
    model, effort = coach_config()
    return {
        "stance": stance,
        "stances": {k: {"label": v["label"], "blurb": v["blurb"]} for k, v in coach.STANCE_PARAMS.items()},
        "settings": coach.settings_spec(),
        "agent": {"connected": bool(ANTHROPIC.api_key(CONNECTOR_CTX)), "model": model, "effort": effort},
        "job": coach_job_status(),
        "latest": reviews[0] if reviews else None,
        "history": [{"id": r.get("id"), "createdAt": r.get("createdAt"), "mode": r.get("mode"),
                     "stance": r.get("stance"), "status": (r.get("verdict") or {}).get("status")} for r in reviews],
        "live": live, "liveError": live_error,
        "answers": [a for a in (snapshot.get(coach.ANSWERS_KEY) or []) if isinstance(a, dict)][-20:],
        "scheduleApplied": sorted((snapshot.get(coach.APPLIED_KEY) or {}).keys()),
        "feedback": [f for f in (snapshot.get(coach.FEEDBACK_KEY) or []) if isinstance(f, dict)],
        "protected": [r for r in (snapshot.get(coach.PROTECTED_KEY) or []) if isinstance(r, dict)],
        "scheduleHorizonDays": coach.SCHEDULE_HORIZON_DAYS,
    }


# ---------- calendar export (Google Calendar + .ics) ----------
# Settings live in the store (`calendar-export`): target Google calendar,
# how far ahead to export, auto-sync, and the browser's time zone (the
# Docker image has none, see macrosfirst_local_today). The last Google sync's
# outcome is at `calendar-export-last`; the subscription feed token at
# `calendar-feed`. Google OAuth tokens are a secrets file like Strava's.
CALENDAR_SETTINGS_KEY = "calendar-export"
CALENDAR_LAST_KEY = "calendar-export-last"
CALENDAR_FEED_KEY = "calendar-feed"
CALENDAR_DEFAULTS = {"calendarId": None, "calendarSummary": None, "weeksAhead": 12, "pastDays": 7,
                     "autoSync": False, "timeZone": None, "tzOffsetMin": None}
GCAL_AUTOSYNC_DELAY = 20  # seconds: batches a burst of schedule edits into one sync
_gcal_lock = threading.Lock()
_gcal_timer = None
_gcal_timer_lock = threading.Lock()
_gcal_oauth_states = {}  # state -> issued-at, for the OAuth round trip


def get_google_config():
    cfg = load_json(CONFIG_PATH, {}) or {}
    cid, secret = cfg.get("google_client_id"), cfg.get("google_client_secret")
    if not cid or not secret or cid.startswith("YOUR_"):
        return None
    return {"client_id": cid, "client_secret": secret, "port": cfg.get("port") or 8081}


def gcal_redirect_uri(gcfg):
    return f"http://localhost:{gcfg['port']}/gcal/callback"


def get_calendar_settings(store=None):
    store = store if store is not None else load_store()
    return {**CALENDAR_DEFAULTS, **(store.get(CALENDAR_SETTINGS_KEY) or {})}


def calendar_local_today(settings):
    tz = settings.get("timeZone")
    if tz:
        try:
            from zoneinfo import ZoneInfo
            return datetime.now(ZoneInfo(tz)).date()
        except Exception:
            pass  # no tzdata in the image: fall back to the saved UTC offset
    return macrosfirst_local_today(settings.get("tzOffsetMin"))


def calendar_window(settings, from_date=None, to_date=None):
    today = calendar_local_today(settings)
    weeks = max(1, min(104, int(settings.get("weeksAhead") or 12)))
    past = max(0, min(365, int(settings.get("pastDays") if settings.get("pastDays") is not None else 7)))
    lo = from_date if from_date and DATE_RE.match(from_date) else (today - timedelta(days=past)).isoformat()
    hi = to_date if to_date and DATE_RE.match(to_date) else (today + timedelta(weeks=weeks)).isoformat()
    return lo, hi


def google_access_token():
    """A valid access token, refreshing it if it's about to expire; None if
    not connected (or the refresh token was revoked)."""
    gcfg = get_google_config()
    tokens = load_json(GOOGLE_TOKENS_PATH)
    if not gcfg or not tokens or not tokens.get("refresh_token"):
        return None
    if tokens.get("expires_at", 0) > time.time() + 60:
        return tokens["access_token"]
    try:
        res = google_calendar.refresh(gcfg["client_id"], gcfg["client_secret"], tokens["refresh_token"], OUTBOUND_HEADERS)
    except google_calendar.GoogleApiError as e:
        print(f"[gcal] token refresh failed: {e}")
        return None
    tokens["access_token"] = res["access_token"]
    tokens["expires_at"] = time.time() + int(res.get("expires_in", 3600))
    if res.get("refresh_token"):
        tokens["refresh_token"] = res["refresh_token"]
    with _json_lock:
        save_json(GOOGLE_TOKENS_PATH, tokens)
    return tokens["access_token"]


def gcal_client():
    token = google_access_token()
    return google_calendar.Client(token, OUTBOUND_HEADERS) if token else None


def run_gcal_sync(trigger, from_date=None, to_date=None, overrides=None):
    """Exports the schedule to the configured Google calendar over the
    window, creating the dedicated calendar first if none is picked yet.
    Records the outcome at calendar-export-last and returns it."""
    with _gcal_lock:
        client = gcal_client()
        if not client:
            raise RuntimeError("Google Calendar is not connected.")
        store = load_store()
        settings = {**get_calendar_settings(store), **(overrides or {})}
        if not settings.get("calendarId"):
            cal = client.create_calendar(google_calendar.DEFAULT_CALENDAR_NAME, settings.get("timeZone"))
            settings["calendarId"], settings["calendarSummary"] = cal["id"], cal.get("summary")
        lo, hi = calendar_window(settings, from_date, to_date)
        try:
            result = google_calendar.sync_range(client, settings["calendarId"], store.get("training-schedule") or [],
                                                lo, hi, settings.get("timeZone"))
        except google_calendar.GoogleApiError as e:
            if e.status == 404:  # calendar deleted on Google's side: forget it
                def forget(s):
                    s[CALENDAR_SETTINGS_KEY] = {**get_calendar_settings(s), "calendarId": None, "calendarSummary": None}
                    return s
                update_store(forget)
                raise RuntimeError("The selected Google calendar no longer exists. Pick another one (or let the app create one) and export again.")
            raise
        last = {**result, "from": lo, "to": hi, "calendarId": settings["calendarId"],
                "calendarSummary": settings.get("calendarSummary"), "trigger": trigger,
                "time": datetime.utcnow().isoformat(timespec="seconds") + "Z", "ok": not result.get("failed")}

        def save(s):
            s[CALENDAR_SETTINGS_KEY] = {**get_calendar_settings(s), **(overrides or {}),
                                        "calendarId": settings["calendarId"], "calendarSummary": settings.get("calendarSummary")}
            s[CALENDAR_LAST_KEY] = last
            return s
        update_store(save)
        return last


def record_gcal_error(trigger, err):
    def save(s):
        s[CALENDAR_LAST_KEY] = {"ok": False, "error": str(err), "trigger": trigger,
                                "time": datetime.utcnow().isoformat(timespec="seconds") + "Z"}
        return s
    update_store(save)


def _gcal_autosync_now(trigger):
    try:
        last = run_gcal_sync(trigger)
        print(f"[gcal] {trigger}: +{last['inserted']} ~{last['updated']} -{last['deleted']} "
              f"({last['unchanged']} unchanged) {last['from']}..{last['to']}")
    except Exception as e:
        print(f"[gcal] {trigger}: sync failed: {e}")
        record_gcal_error(trigger, e)


def schedule_gcal_autosync(trigger="schedule changed"):
    """Debounced: called after every schedule write; syncs once things go
    quiet, and only if auto-sync is on and Google is connected."""
    global _gcal_timer
    if not get_calendar_settings().get("autoSync") or not get_google_config() or not os.path.exists(GOOGLE_TOKENS_PATH):
        return
    with _gcal_timer_lock:
        if _gcal_timer:
            _gcal_timer.cancel()
        _gcal_timer = threading.Timer(GCAL_AUTOSYNC_DELAY, _gcal_autosync_now, args=(trigger,))
        _gcal_timer.daemon = True
        _gcal_timer.start()


def gcal_daily_sync_loop():
    """Rolls the exported window forward once a day (auto-sync only)."""
    while True:
        time.sleep(seconds_until_next(4, 30))
        if get_calendar_settings().get("autoSync") and get_google_config() and os.path.exists(GOOGLE_TOKENS_PATH):
            _gcal_autosync_now("daily")


def calendar_ics_for(settings, from_date=None, to_date=None):
    lo, hi = calendar_window(settings, from_date, to_date)
    events = calendar_export.build_events(load_store().get("training-schedule") or [], lo, hi)
    return calendar_export.to_ics(events), lo, hi


def update_check_supported():
    """Windows installs check GitHub releases; a git checkout (Docker via
    install.sh, or server.py run directly) checks the repo's main. A remote
    deploy is updated from the machine that deployed it."""
    return UPDATE_MODE == "windows" or (UPDATE_MODE == "local" and updates.git_head(ROOT) is not None)


def update_check_enabled():
    return update_check_supported() and (load_json(CONFIG_PATH, {}) or {}).get("update_check") is not False


_update_check_lock = threading.Lock()
_update_check_last = 0.0


def run_update_check():
    """Asks GitHub whether there's something newer; saves and returns the
    result. A failed check keeps the last good answer and adds the error."""
    global _update_check_last
    with _update_check_lock:
        _update_check_last = time.time()
        now = datetime.now().astimezone().isoformat(timespec="seconds")
        try:
            if UPDATE_MODE == "windows":
                result = updates.check_release(APP_VERSION or "0", UPDATE_REPO)
            else:
                result = updates.check_git(ROOT, UPDATE_REPO)
            result["checkedAt"] = now
        except updates.UpdateError as e:
            result = {**(load_json(UPDATE_CHECK_PATH) or {}), "error": str(e), "errorAt": now}
        save_json(UPDATE_CHECK_PATH, result)
        if result.get("available"):
            print(f"[update-check] a newer version is available: {result.get('latest')}")
        return result


def update_check_loop():
    """Checks a minute after startup, then once a day while enabled."""
    time.sleep(60)
    while True:
        if update_check_enabled():
            last = load_json(UPDATE_CHECK_PATH) or {}
            try:
                age = time.time() - datetime.fromisoformat(last["checkedAt"]).timestamp()
            except (KeyError, TypeError, ValueError):
                age = None
            # A Windows check is only valid for the version that made it.
            stale = UPDATE_MODE == "windows" and last.get("current") != (APP_VERSION or "0")
            if age is None or age >= UPDATE_CHECK_INTERVAL or stale:
                run_update_check()
        time.sleep(3600)


def update_progress():
    """The Windows one-click update's progress, settled once the server is
    back: the new version running means it worked, and an install that never
    came back failed."""
    prog = load_json(UPDATE_PROGRESS_PATH) if os.path.exists(UPDATE_PROGRESS_PATH) else None
    if not prog or prog.get("state") != "installing":
        return prog
    if APP_VERSION and not updates.is_newer(prog.get("version"), APP_VERSION):
        prog = {**prog, "state": "updated"}
        save_json(UPDATE_PROGRESS_PATH, prog)
        try:  # the check that offered it is answered now
            os.remove(UPDATE_CHECK_PATH)
        except OSError:
            pass
    elif time.time() - int(prog.get("started") or 0) > UPDATE_INSTALL_TIMEOUT:
        prog = {**prog, "state": "failed",
                "error": "The installer didn't finish. Details: logs\\update-install.log in the data folder."}
        save_json(UPDATE_PROGRESS_PATH, prog)
    return prog


def start_windows_update():
    """Runs windows/launcher.py `update` detached: it downloads and checks the
    installer and runs it silently; the installer stops this server and
    starts the new version."""
    launcher = os.environ.get("EB_LAUNCHER")
    if not launcher or not os.path.exists(launcher):
        raise RuntimeError("This install has no launcher to update it; run the latest installer instead.")
    kwargs = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL,
              "close_fds": True, "cwd": os.path.dirname(launcher)}
    if os.name == "nt":
        kwargs["creationflags"] = (subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
                                   | subprocess.CREATE_NO_WINDOW)
    else:
        kwargs["start_new_session"] = True
    subprocess.Popen([sys.executable, launcher, "update"], **kwargs)


def announce_setup_code(code):
    # deploy.sh reads the code from the "setup code: " line.
    print("  🔑 Login required — no account yet. Create it in the app: on this computer")
    print("     (http://localhost) no code is needed; from another device use the")
    print(f"     setup code: {code}")
    print("     (shown only here; a restart makes a new one)")


AUTH = auth.Auth(AUTH_PATH, announce=announce_setup_code)


def migrate_legacy_login():
    """Before the in-app sign-in, the login was HTTP Basic Auth with a
    plain-text access_username/access_password in config.json. With no
    account yet, that login becomes the account (hashed), so it keeps
    working; either way the plain-text copy is removed from config.json.
    Returns a message to print, or None."""
    with _json_lock:
        cfg = load_json(CONFIG_PATH, {}) or {}
        if "access_password" not in cfg and "access_username" not in cfg:
            return None
        imported = AUTH.import_legacy(cfg.get("access_username"), cfg.get("access_password"))
        cfg.pop("access_username", None)
        cfg.pop("access_password", None)
        save_json(CONFIG_PATH, cfg)
    if imported:
        return ("Moved your existing login into the app's sign-in (password now stored hashed in "
                f"{AUTH_PATH}); removed it from config.json.")
    return ("Removed access_username/access_password from config.json: they're no longer used. "
            "To reset the login, run server.py --reset-login.")


def http_get_json(url, token):
    req = urllib.request.Request(url, headers={**OUTBOUND_HEADERS, "Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode())


def strava_tokens():
    """{"access_token", "athlete"} with a fresh Strava token, or None when
    Strava isn't connected, refused the saved sign-in, or can't be reached."""
    try:
        return STRAVA.access(CONNECTOR_CTX)
    except connectors.ConnectorError as e:
        print(f"[strava] {e}")
        return None


DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print("[server]", fmt % args)

    def _session_token(self):
        return auth.read_cookie(self.headers.get("Cookie"))

    def _client_address(self):
        return self.client_address[0] if self.client_address else ""

    def _is_local_request(self):
        """True for the person at this computer: connected over loopback, to
        a localhost address (not a DNS name pointing here, which a web page
        could use to reach this server: DNS rebinding), and not through a
        proxy (whose requests also arrive over loopback). Creating the
        account needs no setup code then."""
        try:
            peer = ipaddress.ip_address(self._client_address())
        except ValueError:
            return False
        if getattr(peer, "ipv4_mapped", None):
            peer = peer.ipv4_mapped
        hostname = urllib.parse.urlsplit("//" + (self.headers.get("Host") or "")).hostname or ""
        proxied = self.headers.get("X-Forwarded-For") or self.headers.get("Forwarded") or self.headers.get("X-Real-IP")
        return peer.is_loopback and hostname in ("localhost", "127.0.0.1", "::1") and not proxied

    def _secure_cookie(self):
        return self._origin().startswith("https://")

    def _check_auth(self, path, query=""):
        """The app's own sign-in (auth.py), always required — this server is
        reachable from every device on your network, not just localhost.
        Without a valid session cookie, API calls get a 401 (no
        WWW-Authenticate header, so the browser shows no pop-up; the app
        sends you to /signin) and page loads are redirected to /signin."""
        if AUTH.session(self._session_token()):
            return True
        if path.startswith("/api/"):
            self._send_json({"error": "Sign in required.", "signin": True}, 401)
        else:
            target = path + (f"?{query}" if query else "")
            self._redirect("/signin" + ("" if target == "/" else "?" + urllib.parse.urlencode({"next": target})))
        return False

    def _same_origin(self):
        """Refuses cross-site POSTs (CSRF). Browsers send Origin on every
        POST; a request without one (curl, scripts) isn't from a web page."""
        origin = self.headers.get("Origin")
        if not origin or origin == "null":
            return origin is None
        got = urllib.parse.urlparse(origin).netloc.lower()
        allowed = {(self.headers.get("Host") or "").lower(), urllib.parse.urlparse(self._origin()).netloc.lower()}
        return got in allowed

    def _auth_post(self, path):
        """POST /api/auth/*: setup and signin need no session; the rest do."""
        try:
            body = self._read_json_body() or {}
        except json.JSONDecodeError:
            return self._send_json({"error": "invalid JSON body"}, 400)
        if not isinstance(body, dict):
            return self._send_json({"error": "expected a JSON object"}, 400)
        ua, addr = self.headers.get("User-Agent", ""), self._client_address()
        secure = self._secure_cookie()
        try:
            if path in ("/api/auth/setup", "/api/auth/signin"):
                if path == "/api/auth/setup":
                    local = self._is_local_request()
                    token = AUTH.create_account(body.get("code"), body.get("username"), body.get("password"),
                                                ua, addr, require_code=not local)
                    print(f"[auth] Account created ({AUTH.username()}) from {addr}"
                          + (" on this computer (no setup code needed)" if local else ""))
                else:
                    token = AUTH.sign_in(body.get("username"), body.get("password"), ua, addr)
                    print(f"[auth] Signed in from {addr} ({auth.describe_user_agent(ua)})")
                return self._send_json({"ok": True}, headers={"Set-Cookie": auth.session_cookie(token, secure)})
            token = self._session_token()
            if not AUTH.session(token):
                return self._send_json({"error": "Sign in required.", "signin": True}, 401)
            if path == "/api/auth/signout":
                AUTH.sign_out(token)
                return self._send_json({"ok": True}, headers={"Set-Cookie": auth.clear_cookie(secure)})
            if path == "/api/auth/signout-others":
                return self._send_json({"ok": True, "signedOut": AUTH.sign_out_others(token)})
            if path == "/api/auth/revoke":
                AUTH.revoke(token, str(body.get("id") or ""))
                return self._send_json({"ok": True})
            if path == "/api/auth/password":
                AUTH.change_password(token, body.get("current"), body.get("new"), addr)
                print(f"[auth] Password changed from {addr}; other devices signed out")
                return self._send_json({"ok": True})
        except auth.AuthError as e:
            return self._send_json({"error": str(e)}, e.status)
        self.send_response(404)
        self.end_headers()

    def _send_json(self, obj, status=200, headers=None):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _send_html(self, html, status=200):
        body = html.encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, path, content_type, no_cache=False):
        """no_cache forces the browser to revalidate on every load — without it,
        mobile browsers (and home-screen PWAs especially) can keep running a
        stale app.js for days after a deploy, silently computing targets with
        old logic against the same server-side data."""
        if not os.path.exists(path):
            self.send_response(404)
            self.end_headers()
            return
        with open(path, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        if no_cache:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self):
        """Raises json.JSONDecodeError on bad input — callers turn that into
        a 400, same convention everywhere this is used."""
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length) if length else b"null"
        return json.loads(raw.decode())

    def _redirect(self, location):
        self.send_response(302)
        self.send_header("Location", location)
        self.end_headers()

    def _origin(self):
        """Where the browser reached this server (http://localhost:8081,
        https://box.tailnet.ts.net:8082, …). OAuth redirect URIs are built
        from it, so signing in works from whatever address the app is open
        at, as far as the provider allows. config.json's public_base_url
        overrides it, e.g. behind a reverse proxy."""
        base = (load_json(CONFIG_PATH, {}) or {}).get("public_base_url")
        if base:
            return str(base).rstrip("/")
        scheme = "https" if isinstance(self.connection, ssl.SSLSocket) else "http"
        host = self.headers.get("Host") or ""
        if not re.match(r"^([A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(:\d+)?$", host):
            host = f"localhost:{self.server.server_address[1]}"
        return f"{scheme}://{host}"

    def _connect_oauth(self, cid, step, qs):
        """/connect/<id>/start sends the browser to the provider's sign-in
        page; /connect/<id>/callback is where it comes back. Either way the
        browser ends up at /?connector=<id>&result=connected|error[&message=],
        which the Setup tab shows."""
        c = CONNECTORS.get(cid)
        if not c:
            return self._send_html("<h2>Unknown app</h2><p><a href='/'>Back to the app</a></p>", 404)
        if step == "start":
            redirect_uri = f"{self._origin()}/connect/{cid}/callback"
            try:
                url = c.authorize_url(CONNECTOR_CTX, redirect_uri, _oauth_states.create(cid, redirect_uri))
            except connectors.ConnectorError as e:
                return self._connect_done(cid, str(e))
            return self._redirect(url)
        params = {k: v[0] for k, v in qs.items()}
        pending = _oauth_states.consume(cid, params.get("state"))
        if params.get("error"):
            return self._connect_done(cid, "Sign-in was cancelled." if params["error"] == "access_denied"
                                      else f"{c.name} sign-in failed: {params['error']}")
        if not pending:
            return self._connect_done(cid, "That sign-in expired or was already used. Start it again.")
        if not params.get("code"):
            return self._connect_done(cid, f"{c.name} didn't send an authorization code.")
        try:
            c.complete_oauth(CONNECTOR_CTX, params["code"], pending["redirect_uri"], params)
        except connectors.ConnectorError as e:
            return self._connect_done(cid, str(e))
        print(f"[connectors] {c.name} connected")
        return self._connect_done(cid, None)

    def _connect_done(self, cid, error):
        q = {"connector": cid, "result": "error" if error else "connected"}
        if error:
            q["message"] = error
        return self._redirect("/?" + urllib.parse.urlencode(q))

    def _connector_post(self, cid, action):
        c = CONNECTORS.get(cid)
        if not c:
            return self._send_json({"error": "unknown app"}, 404)
        try:
            body = self._read_json_body() or {}
        except json.JSONDecodeError:
            return self._send_json({"error": "invalid JSON body"}, 400)
        fields = body.get("fields") if isinstance(body, dict) else None
        if not isinstance(body, dict) or not isinstance(fields or {}, dict):
            return self._send_json({"error": "expected {\"method\", \"fields\": {...}}"}, 400)
        try:
            if action == "connect":
                extra = {"account": c.connect_fields(CONNECTOR_CTX, body.get("method"), fields or {})}
                print(f"[connectors] {c.name} connected")
            elif action == "disconnect":
                c.disconnect(CONNECTOR_CTX)
                extra = {}
                print(f"[connectors] {c.name} disconnected")
            else:
                extra = c.save_app_setup(CONNECTOR_CTX, fields or {}) or {}
        except connectors.ConnectorError as e:
            return self._send_json({"error": str(e)}, e.status)
        return self._send_json({"ok": True, **extra, "connector": c.describe(CONNECTOR_CTX, self._origin())})

    def _send_ics(self, text, filename=None):
        body = text.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/calendar; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(body)

    def _serve_calendar_feed(self, path):
        """Calendar apps subscribing to a URL can't do the login prompt, so
        the feed is authorized by its unguessable token alone (rotatable /
        disable-able from Setup). It exposes only the training schedule."""
        token = path[len("/calendar/feed/"):]
        if token.endswith(".ics"):
            token = token[:-4]
        feed = load_store().get(CALENDAR_FEED_KEY) or {}
        expected = feed.get("token") or ""
        if not expected or not secrets.compare_digest(token.encode(), expected.encode()):
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        text, _, _ = calendar_ics_for(get_calendar_settings())
        return self._send_ics(text)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)
        # Open without a session: the calendar feed (its own token), icons and
        # the manifest (the sign-in page and home-screen install use them),
        # and the sign-in page itself.
        if path.startswith("/calendar/feed/"):
            return self._serve_calendar_feed(path)
        if path in STATIC_ASSETS:
            fdir, fname, ctype = STATIC_ASSETS[path]
            return self._send_file(os.path.join(fdir, fname), ctype)
        if path == "/signin":
            if AUTH.session(self._session_token()):
                return self._redirect(auth.safe_next(qs.get("next", ["/"])[0]))
            return self._send_file(SIGNIN_PAGE, "text/html; charset=utf-8", no_cache=True)
        if path == "/api/auth/state":
            state = {"mode": "signin" if AUTH.has_account() else "setup",
                     "signedIn": bool(AUTH.session(self._session_token()))}
            if state["mode"] == "setup":
                # On this computer the account is created without the code.
                state["codeRequired"] = not self._is_local_request()
                if state["codeRequired"]:
                    AUTH.setup_code()  # make (and print) the code now
            return self._send_json(state)
        if not self._check_auth(path, parsed.query):
            return

        if path == "/":
            return self._send_file(os.path.join(ROOT, "index.html"), "text/html; charset=utf-8", no_cache=True)
        if path == "/app.js":
            return self._send_file(os.path.join(JS_DIR, "app.js"), "application/javascript", no_cache=True)
        if path == "/api/auth/account":
            token = self._session_token()
            return self._send_json({"username": AUTH.username(), "sessions": AUTH.list_sessions(token),
                                    "minPasswordLength": auth.MIN_PASSWORD_LENGTH})

        # Pre-connector Strava routes, kept so old bookmarks still work.
        if path == "/login":
            return self._redirect("/connect/strava/start")
        if path == "/callback":
            return self._redirect("/connect/strava/callback?" + parsed.query)

        if path == "/api/connectors":
            origin = self._origin()
            return self._send_json({"origin": origin,
                                    "connectors": [c.describe(CONNECTOR_CTX, origin) for c in CONNECTORS.all()]})

        m = re.match(r"^/connect/([a-z0-9_-]+)/(start|callback)$", path)
        if m:
            return self._connect_oauth(m.group(1), m.group(2), qs)

        # Google Calendar OAuth. Localhost only: Google accepts plain-http
        # redirect URIs only for localhost.
        if path == "/gcal/login":
            gcfg = get_google_config()
            if not gcfg:
                return self._send_html(MISSING_GOOGLE_CONFIG_HTML, 500)
            host = (self.headers.get("Host") or "").split(":")[0]
            if host not in ("localhost", "127.0.0.1"):
                return self._send_html(WRONG_HOST_LOGIN_HTML.format(port=gcfg["port"]), 400)
            state = secrets.token_urlsafe(24)
            now = time.time()
            for k in [k for k, t in _gcal_oauth_states.items() if now - t > 900]:
                _gcal_oauth_states.pop(k, None)
            _gcal_oauth_states[state] = now
            self.send_response(302)
            self.send_header("Location", google_calendar.authorize_url(gcfg["client_id"], gcal_redirect_uri(gcfg), state))
            self.end_headers()
            return

        if path == "/gcal/callback":
            gcfg = get_google_config()
            if not gcfg:
                return self._send_html(MISSING_GOOGLE_CONFIG_HTML, 500)
            error = qs.get("error", [None])[0]
            if error:
                return self._send_html(f"<h2>Google authorization failed</h2><p>{html_escape(error)}</p><p><a href='/'>Back to the app</a></p>", 400)
            state = qs.get("state", [""])[0]
            if not state or _gcal_oauth_states.pop(state, None) is None:
                return self._send_html("<h2>Authorization expired</h2><p>Start again from Setup → Calendar export.</p><p><a href='/'>Back to the app</a></p>", 400)
            code = qs.get("code", [None])[0]
            if not code:
                return self._send_html("<h2>Missing authorization code</h2>", 400)
            try:
                res = google_calendar.exchange_code(gcfg["client_id"], gcfg["client_secret"], code,
                                                    gcal_redirect_uri(gcfg), OUTBOUND_HEADERS)
            except google_calendar.GoogleApiError as e:
                return self._send_html(f"<h2>Token exchange failed</h2><pre>{html_escape(str(e))}</pre>", 500)
            old = load_json(GOOGLE_TOKENS_PATH) or {}
            tokens = {
                "access_token": res["access_token"],
                # Google only re-sends a refresh token on a fresh consent.
                "refresh_token": res.get("refresh_token") or old.get("refresh_token"),
                "expires_at": time.time() + int(res.get("expires_in", 3600)),
                "email": google_calendar.email_from_id_token(res.get("id_token", "")) or old.get("email"),
            }
            with _json_lock:
                save_json(GOOGLE_TOKENS_PATH, tokens)
            self.send_response(302)
            self.send_header("Location", "/")
            self.end_headers()
            return

        if path == "/api/gcal/status":
            gcfg = get_google_config()
            store = load_store()
            tokens = load_json(GOOGLE_TOKENS_PATH) if gcfg else None
            feed = store.get(CALENDAR_FEED_KEY) or {}
            return self._send_json({
                "configured": bool(gcfg),
                "connected": bool(tokens and tokens.get("refresh_token")),
                "email": (tokens or {}).get("email"),
                "redirectUri": gcal_redirect_uri(gcfg) if gcfg else None,
                "settings": get_calendar_settings(store),
                "last": store.get(CALENDAR_LAST_KEY),
                "feedPath": f"/calendar/feed/{feed['token']}.ics" if feed.get("token") else None,
            })

        if path == "/api/gcal/calendars":
            try:
                client = gcal_client()
                if not client:
                    return self._send_json({"error": "Google Calendar is not connected."}, 409)
                cals = client.list_calendars()
            except google_calendar.GoogleApiError as e:
                return self._send_json({"error": str(e)}, 502)
            except urllib.error.URLError as e:
                return self._send_json({"error": f"Could not reach Google: {e.reason}"}, 502)
            return self._send_json({"calendars": [
                {"id": c["id"], "summary": c.get("summaryOverride") or c.get("summary") or c["id"],
                 "primary": bool(c.get("primary")), "accessRole": c.get("accessRole"),
                 "color": c.get("backgroundColor")}
                for c in cals]})

        if path == "/api/calendar/export.ics":
            settings = get_calendar_settings()
            tz = qs.get("tz", [None])[0]
            if tz:
                settings["timeZone"] = tz
            text, lo, hi = calendar_ics_for(settings, qs.get("from", [None])[0], qs.get("to", [None])[0])
            return self._send_ics(text, filename=f"training-{lo}-to-{hi}.ics")

        if path == "/api/macrosfirst/status":
            mcfg = get_macrosfirst_config()
            if not mcfg:
                return self._send_json({"connected": False, "configError": True})
            store = load_store()
            return self._send_json({"connected": True, "pushTargets": mcfg["push_targets"],
                                    "lastTargetPush": store.get("macrosfirst-target-push")})

        # From the saved connection alone: no token refresh or network call.
        if path == "/api/strava/status":
            st = STRAVA.status(CONNECTOR_CTX)
            acct = st.get("account") or {}
            out = {"connected": bool(st["connected"]), "configError": not st["appConfigured"],
                   "athlete": {"firstname": acct.get("firstname"), "lastname": acct.get("lastname")}}
            if st.get("problem"):
                out["problem"] = st["problem"]
            return self._send_json(out)

        if path == "/api/update/status":
            request = load_json(UPDATE_REQUEST_PATH) if os.path.exists(UPDATE_REQUEST_PATH) else None
            # Progress first: a finished update clears the check that offered it.
            progress = update_progress() if UPDATE_MODE == "windows" else None
            check = load_json(UPDATE_CHECK_PATH) if os.path.exists(UPDATE_CHECK_PATH) else None
            if check and UPDATE_MODE == "windows" and check.get("current") != (APP_VERSION or "0"):
                check = None  # made by another version (e.g. updated with the installer by hand)
            return self._send_json({
                "mode": UPDATE_MODE,
                "version": APP_VERSION,
                "releasesUrl": RELEASES_URL,
                "pending": request is not None,
                "requested_at": (request or {}).get("requested_at"),
                "status": load_json(UPDATE_STATUS_PATH),
                "checkSupported": update_check_supported(),
                "autoCheck": update_check_enabled(),
                "check": check,
                "progress": progress,
            })

        if path == "/api/strava/cache/status":
            cache = load_cache()
            dates = list(cache.get("by_date", {}).keys())
            return self._send_json({"cachedDates": len(dates), "oldest": min(dates) if dates else None, "newest": max(dates) if dates else None})

        if path == "/api/strava/cache/clear":
            if os.path.exists(CACHE_PATH):
                os.remove(CACHE_PATH)
            return self._send_json({"ok": True})

        if path == "/api/store":
            key = qs.get("key", [None])[0]
            if not key:
                return self._send_json({"error": "missing key"}, 400)
            store = load_store()
            return self._send_json({"key": key, "value": store.get(key)})

        # Race Training Mode's whole-plan forward projection. Follows the live
        # `training-schedule` (what the Schedule tab / Training designer
        # edit) week by week, and falls back to the plan files in
        # schedule_sources/ only for weeks past the last scheduled session
        # (schedule_sync imports just ~8 weeks of a plan, far short of a full
        # build). Read-only: uses the saved `race-training-calibration` if
        # there is one, else fits on the fly without saving it. Each week uses
        # personalized numbers only where they're accurate enough (see
        # race_training.project_plan), the standard model elsewhere.
        #   ?from=YYYY-MM-DD&to=YYYY-MM-DD  (week-start bounds; default: this
        #   week's Monday .. end of schedule/plan)
        if path == "/api/race-training/projection":
            store = load_store()
            plans = load_schedule_source_plans()
            schedule = store.get("training-schedule") or []
            if not plans and not schedule:
                return self._send_json({"weeks": [], "sources": [], "error": "no training schedule or plan files in schedule_sources/"})
            plan_dicts = [p for _, p in plans]
            calibration = store.get(RACE_TRAINING_KEY)
            if not isinstance(calibration, dict) or calibration.get("version") != race_training.CALIBRATION_VERSION:
                calibration = None
            saved = bool(calibration)
            today = race_training_today(store)
            if not calibration:
                calibration = race_training.run_calibration(store, plan_dicts, today)
            start = qs.get("from", [None])[0] or (today - timedelta(days=today.weekday())).isoformat()
            end = qs.get("to", [None])[0]
            if (start and not DATE_RE.match(start)) or (end and not DATE_RE.match(end)):
                return self._send_json({"error": "from/to must be YYYY-MM-DD"}, 400)
            live_weeks, info = race_training.live_plan_weeks(schedule, plans, start, end)
            athlete = race_training.athlete_inputs(store, plan_dicts)
            weeks = race_training.project_plan([{"weeks": live_weeks}], calibration, athlete, start, end, today=today)
            # Races: the live schedule's race entries first (they're what
            # carb-load uses), then any plan-file race the schedule
            # doesn't already have, by date or by name (schedule_sync moves
            # a renamed-date race rather than duplicating it, so a stale
            # plan date for the same race must not reappear here).
            live_races = [e for e in schedule if isinstance(e, dict) and e.get("kind") == "race" and e.get("raceDate")]
            seen_dates = {e["raceDate"] for e in live_races}
            seen_names = {(e.get("notes") or "").strip().lower() for e in live_races} - {""}
            races = [{"date": e["raceDate"], "name": e.get("notes") or "Race", "id": e.get("id")}
                     for e in live_races if e["raceDate"] >= start]
            for _, p in plans:
                for r in (p.get("meta") or {}).get("races", []):
                    name = (r.get("name") or "").strip().lower()
                    if not r.get("date") or r["date"] < start or r["date"] in seen_dates or name in seen_names:
                        continue
                    races.append({"date": r["date"], "name": r.get("name"), "id": r.get("id")})
                    seen_dates.add(r["date"])
            return self._send_json({
                "weeks": weeks,
                "races": sorted(races, key=lambda r: r["date"]),
                "sources": (["training schedule"] if info["liveThrough"] else []) + info["fallbackSources"],
                "liveThrough": info["liveThrough"],
                "fallbackSources": info["fallbackSources"],
                "calibrationSaved": saved,
                "calibrationFittedAt": calibration.get("fittedAt"),
                "active": bool((calibration.get("status") or {}).get("active")),
                "weightKg": athlete["weightKg"],
            })

        # Measured non-exercise expenditure (BMR + NEAT + EPOC + TEF) from
        # logged intake vs the smoothed weight trend, compared with the app's
        # current NEAT/EPOC settings (Setup -> Model tuning). Read-only.
        #   ?days=N  recommendation window ending at the last weigh-in (default 56)
        if path == "/api/expenditure/audit":
            try:
                days = int(qs.get("days", ["56"])[0])
            except ValueError:
                return self._send_json({"error": "days must be an integer"}, 400)
            days = max(14, min(365, days))
            try:
                result = expenditure_audit.run_audit(load_store(), days=days)
            except Exception as e:
                return self._send_json({"error": f"audit failed: {e}"}, 500)
            return self._send_json(result)

        # Schedule version history (schedule_history.py): the list (newest
        # first, without schedules), and one version with its schedule.
        if path == "/api/schedule/history":
            return self._send_json({"versions": SCHEDULE_HISTORY.list()})
        if path == "/api/schedule/history/version":
            v = SCHEDULE_HISTORY.get(qs.get("id", [None])[0])
            return self._send_json(v) if v else self._send_json({"error": "no such version"}, 404)

        # Coach (the Coach tab): GET /api/coach is the tab's state;
        # GET /api/coach/review?id= one saved review.
        if path == "/api/coach":
            try:
                return self._send_json(coach_overview(qs.get("stance", [None])[0]))
            except Exception as e:
                return self._send_json({"error": f"coach unavailable: {e}"}, 500)
        if path == "/api/coach/review":
            rid = qs.get("id", [None])[0]
            for r in load_store().get(coach.REVIEWS_KEY) or []:
                if isinstance(r, dict) and r.get("id") == rid:
                    return self._send_json(r)
            return self._send_json({"error": "no such review"}, 404)

        if path == "/api/intervals/status":
            cfg = get_intervals_config()
            acct = INTERVALS.status(CONNECTOR_CTX).get("account") or {}
            return self._send_json({"configured": cfg is not None, "athleteId": cfg["athlete_id"] if cfg else None,
                                    "athleteName": acct.get("name") if cfg else None})

        if path == "/api/intervals/activities":
            cfg = get_intervals_config()
            if not cfg:
                return self._send_json({"error": "intervals.icu isn't connected. Connect it in Setup → Connected Apps."}, 409)

            dates_param = qs.get("dates", [None])[0]
            force_refresh = qs.get("refresh", ["false"])[0].lower() == "true"
            today = time.strftime("%Y-%m-%d", time.localtime())
            live_cutoff = time.strftime("%Y-%m-%d", time.localtime(time.time() - LIVE_REFETCH_DAYS * 86400))

            if dates_param:
                requested_dates = sorted(set(d for d in dates_param.split(",") if d))
            else:
                days = int(qs.get("days", ["21"])[0])
                oldest = time.strftime("%Y-%m-%d", time.localtime(time.time() - days * 86400))
                requested_dates = date_range(oldest, today)

            cache = load_intervals_cache()
            acts_by_date = cache.setdefault("activities_by_date", {})
            wellness_by_date = cache.setdefault("wellness_by_date", {})

            # Same idea as the Strava cache: skip intervals.icu entirely for
            # any date we've already fetched, except the still-live window
            # (today and the last LIVE_REFETCH_DAYS day(s), to catch
            # activities a device synced up late).
            dates_to_fetch = [d for d in requested_dates if force_refresh or d >= live_cutoff or d not in acts_by_date]

            if dates_to_fetch:
                oldest_f, newest_f = min(dates_to_fetch), max(dates_to_fetch)
                try:
                    act_url = f"{INTERVALS_API}/athlete/{cfg['athlete_id']}/activities?oldest={oldest_f}&newest={newest_f}"
                    act_data = http_get_json_headers(act_url, cfg["headers"])

                    well_url = f"{INTERVALS_API}/athlete/{cfg['athlete_id']}/wellness.json?oldest={oldest_f}&newest={newest_f}"
                    try:
                        well_data = http_get_json_headers(well_url, cfg["headers"])
                    except urllib.error.HTTPError:
                        well_data = []

                    fetched_acts_by_date = {d: [] for d in dates_to_fetch}
                    for a in act_data:
                        d = (a.get("start_date_local") or a.get("start_date") or "")[:10]
                        if d in fetched_acts_by_date:
                            fetched_acts_by_date[d].append(a)
                        elif d:
                            fetched_acts_by_date.setdefault(d, []).append(a)

                    fetched_wellness_by_date = {}
                    for w in well_data:
                        d = w.get("id") or w.get("date")
                        if d:
                            fetched_wellness_by_date[d] = w

                    fetched_span = date_range(oldest_f, newest_f)

                    def _merge(c):
                        c_acts = c.setdefault("activities_by_date", {})
                        c_well = c.setdefault("wellness_by_date", {})
                        for d in dates_to_fetch:
                            c_acts[d] = fetched_acts_by_date.get(d, [])
                            c_well[d] = fetched_wellness_by_date.get(d)  # may be None — cached as such
                        # The same wellness records carry fitness/fatigue
                        # (CTL/ATL): keep the fitness chart's cache current too.
                        intervals_fitness.merge_wellness(c, well_data, fetched_span)

                    cache = update_intervals_cache(_merge)
                    acts_by_date = cache["activities_by_date"]
                    wellness_by_date = cache["wellness_by_date"]
                except urllib.error.HTTPError as e:
                    body = e.read().decode()
                    return self._send_json({"error": f"intervals.icu API error {e.code}: {body}"}, 502)

            activities = []
            wellness = []
            for d in requested_dates:
                activities.extend(acts_by_date.get(d, []))
                w = wellness_by_date.get(d)
                if w:
                    wellness.append(w)

            return self._send_json({
                "activities": activities,
                "wellness": wellness,
                "syncedDates": requested_dates,
                "fromCache": len(requested_dates) - len(dates_to_fetch),
                "fetchedFromIntervals": len(dates_to_fetch),
            })

        # Fitness (CTL) / fatigue (ATL) / form (TSB) per day as intervals.icu
        # computes them, for the dashboard chart. Cached per date in
        # intervals_cache.json ("fitness_by_date", intervals_fitness.py).
        #   ?days=N         window ending today (default 90, max 730)
        #   ?live=false     only fetch dates never fetched (page load); the
        #                   default also re-fetches the last 7 days, which
        #                   intervals.icu recomputes when a workout syncs late
        #   ?refresh=true   re-fetch the whole window
        if path == "/api/intervals/fitness":
            cfg = get_intervals_config()
            if not cfg:
                return self._send_json({"error": "intervals.icu isn't connected. Connect it in Setup → Connected Apps."}, 409)
            try:
                days = int(qs.get("days", ["90"])[0])
            except ValueError:
                return self._send_json({"error": "days must be an integer"}, 400)
            live = qs.get("live", ["true"])[0].lower() != "false"
            force_refresh = qs.get("refresh", ["false"])[0].lower() == "true"
            # The browser's date, like the other "today"s (the Docker image's
            # clock is UTC); the server's local date otherwise.
            today = qs.get("today", [""])[0]
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", today or ""):
                today = time.strftime("%Y-%m-%d", time.localtime())

            def fetch(oldest, newest):
                url = (f"{INTERVALS_API}/athlete/{cfg['athlete_id']}/wellness.json"
                       f"?oldest={oldest}&newest={newest}")
                return http_get_json_headers(url, cfg["headers"]) or []

            try:
                series, fetched = intervals_fitness.sync_fitness(
                    load_intervals_cache, update_intervals_cache, fetch, today, days,
                    live=live, refresh=force_refresh)
            except urllib.error.HTTPError as e:
                body = e.read().decode(errors="replace")
                return self._send_json({"error": f"intervals.icu API error {e.code}: {body}"}, 502)
            except (urllib.error.URLError, OSError) as e:
                return self._send_json({"error": f"Couldn't reach intervals.icu: {e}"}, 502)
            return self._send_json({"days": series, "today": today, "fetchedDays": fetched})

        if path == "/api/strava/activities":
            tokens = strava_tokens()
            if not tokens:
                st = STRAVA.status(CONNECTOR_CTX)
                msg = st.get("problem") or "Strava isn't connected. Connect it in Setup → Connected Apps."
                return self._send_json({"error": msg}, 401)

            dates_param = qs.get("dates", [None])[0]
            force_refresh = qs.get("refresh", ["false"])[0].lower() == "true"
            today = time.strftime("%Y-%m-%d", time.localtime())
            live_cutoff = time.strftime("%Y-%m-%d", time.localtime(time.time() - LIVE_REFETCH_DAYS * 86400))

            if dates_param:
                requested_dates = sorted(set(d for d in dates_param.split(",") if d))
            else:
                # Full-range mode: used for the initial bootstrap sync.
                days = int(qs.get("days", ["21"])[0])
                oldest = time.strftime("%Y-%m-%d", time.localtime(time.time() - days * 86400))
                requested_dates = date_range(oldest, today)

            cache = load_cache()
            by_date = cache.setdefault("by_date", {})

            # Skip Strava entirely for any date already on disk — except the
            # still-live window (today and the last LIVE_REFETCH_DAYS day(s)),
            # which stays "live" since more activities can still land on it
            # (including a late device sync of a session from that day).
            dates_to_fetch = [d for d in requested_dates if force_refresh or d >= live_cutoff or d not in by_date]

            if dates_to_fetch:
                oldest_f, newest_f = min(dates_to_fetch), max(dates_to_fetch)
                after_ts = int(time.mktime(time.strptime(oldest_f, "%Y-%m-%d")))
                before_ts = int(time.mktime(time.strptime(newest_f, "%Y-%m-%d"))) + 86400
                try:
                    summaries = []
                    page = 1
                    while True:
                        url = f"{STRAVA_API}/athlete/activities?after={after_ts}&before={before_ts}&per_page=100&page={page}"
                        batch = http_get_json(url, tokens["access_token"])
                        if not batch:
                            break
                        summaries.extend(batch)
                        if len(batch) < 100:
                            break
                        page += 1
                        if page > 5:  # safety cap: 500 activities
                            break

                    wanted = set(dates_to_fetch)
                    summaries = [s for s in summaries if (s.get("start_date_local") or "")[:10] in wanted]

                    fetched_by_date = {d: [] for d in dates_to_fetch}
                    for s in summaries:
                        d = (s.get("start_date_local") or "")[:10]
                        act_id = s["id"]
                        try:
                            detail = http_get_json(f"{STRAVA_API}/activities/{act_id}", tokens["access_token"])
                        except urllib.error.HTTPError:
                            detail = {}
                        fetched_by_date.setdefault(d, []).append({
                            "id": act_id,
                            "name": s.get("name"),
                            "type": s.get("type"),
                            "start_date_local": s.get("start_date_local"),
                            "moving_time": s.get("moving_time"),
                            "elapsed_time": s.get("elapsed_time"),
                            "kilojoules": s.get("kilojoules"),
                            "calories": detail.get("calories"),
                            "suffer_score": detail.get("suffer_score") or s.get("suffer_score"),
                            # Race Training Mode's heart-rate zone models.
                            "average_heartrate": s.get("average_heartrate") or detail.get("average_heartrate"),
                            "max_heartrate": s.get("max_heartrate") or detail.get("max_heartrate"),
                            # The coach's paces / speeds / power (summary fields, no extra calls).
                            **{k: s.get(k) for k in STRAVA_PERF_FIELDS},
                        })

                    for d, acts in fetched_by_date.items():
                        by_date[d] = acts  # empty list = confirmed rest day, cached as such
                    save_cache(cache)
                except urllib.error.HTTPError as e:
                    body = e.read().decode()
                    return self._send_json({"error": f"Strava API error {e.code}: {body}"}, 502)

            results = []
            for d in requested_dates:
                results.extend(by_date.get(d, []))

            return self._send_json({
                "activities": results,
                "syncedDates": requested_dates,
                "fromCache": len(requested_dates) - len(dates_to_fetch),
                "fetchedFromStrava": len(dates_to_fetch),
            })

        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if not self._same_origin():
            return self._send_json({"error": "Cross-site request refused."}, 403)
        if path.startswith("/api/auth/"):
            return self._auth_post(path)
        if not self._check_auth(path, parsed.query):
            return
        qs = urllib.parse.parse_qs(parsed.query)

        m = re.match(r"^/api/connectors/([a-z0-9_-]+)/(connect|disconnect|app)$", path)
        if m:
            return self._connector_post(m.group(1), m.group(2))

        if path == "/api/store":
            key = qs.get("key", [None])[0]
            if not key:
                return self._send_json({"error": "missing key"}, 400)
            try:
                value = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)

            before_box = []

            def mutate(s):
                before_box.append(s.get(key))
                s[key] = value
                return s
            update_store(mutate)
            if key == "training-schedule":
                # ?source=coach&note=… when the Coach tab applies changes; else the athlete's own edit.
                src = qs.get("source", ["manual"])[0]
                record_schedule_write(before_box[0] or [], value, src if src in ("manual", "coach") else "manual",
                                      (qs.get("note", [None])[0] or None))
                schedule_gcal_autosync()
            return self._send_json({"ok": True, "key": key})

        if path == "/api/update/check":
            if not update_check_supported():
                return self._send_json({"error": "This install can't check for updates (it's updated with deploy.sh)."}, 409)
            if time.time() - _update_check_last < UPDATE_CHECK_MIN_GAP:
                return self._send_json({"check": load_json(UPDATE_CHECK_PATH), "throttled": True})
            return self._send_json({"check": run_update_check()})

        if path == "/api/update/settings":
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            if not isinstance(body, dict) or not isinstance(body.get("autoCheck"), bool):
                return self._send_json({"error": "'autoCheck' must be true or false"}, 400)
            CONNECTOR_CTX.app_config.update({"update_check": body["autoCheck"]})
            return self._send_json({"ok": True, "autoCheck": update_check_enabled()})

        if path == "/api/update":
            if UPDATE_MODE == "remote":
                return self._send_json({"error": "This install is deployed from another machine — run deploy/deploy.sh there to update it."}, 409)
            if UPDATE_MODE == "windows":
                prog = update_progress() or {}
                if prog.get("state") in ("checking", "downloading", "installing"):
                    age = time.time() - datetime.fromisoformat(prog["time"].replace("Z", "+00:00")).timestamp()
                    if age < UPDATE_INSTALL_TIMEOUT:
                        return self._send_json({"error": "An update is already running."}, 409)
                check = run_update_check()
                if not check.get("available"):
                    msg = check.get("error") or f"You already have the latest version ({APP_VERSION})."
                    return self._send_json({"error": msg, "check": check}, 409)
                try:
                    start_windows_update()
                except (RuntimeError, OSError) as e:
                    return self._send_json({"error": str(e)}, 500)
                print(f"[update] updating {APP_VERSION} -> {check.get('latest')}")
                return self._send_json({"ok": True, "started": True, "version": check.get("latest")})
            requested_at = datetime.now().astimezone().isoformat(timespec="seconds")
            save_json(UPDATE_REQUEST_PATH, {"requested_at": requested_at})
            return self._send_json({"ok": True, "requested_at": requested_at})

        # ---- Per-date merge endpoints for nutrition-log / weight-log ----
        # Unlike the generic /api/store above (which trusts the client's whole
        # object wholesale — fine for keys only ever edited from one place at
        # a time), these re-read the store fresh under update_store's lock and
        # merge just the one date touched, the same pattern already proven in
        # sync_macrosfirst. This is what actually stops a stale client (a
        # second device, or a browser tab left open across the nightly
        # MacrosFirst auto-sync) from wholesale-overwriting every other
        # date's data with its own out-of-date in-memory copy.
        if path == "/api/nutrition/day":
            date = qs.get("date", [None])[0]
            if not date or not DATE_RE.match(date):
                return self._send_json({"error": "missing or invalid date (expected YYYY-MM-DD)"}, 400)
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            manual = body.get("manual") if isinstance(body, dict) else None

            def mutate(s):
                nutrition = s.get("nutrition-log") or {}
                existing = normalize_nutrition_entry(nutrition.get(date))
                existing["manual"] = manual
                nutrition[date] = existing
                s["nutrition-log"] = nutrition
                return s
            result = update_store(mutate)
            return self._send_json({"ok": True, "date": date, "entry": result["nutrition-log"][date]})

        if path == "/api/nutrition/day/delete":
            date = qs.get("date", [None])[0]
            if not date:
                return self._send_json({"error": "missing date"}, 400)

            def mutate(s):
                nutrition = s.get("nutrition-log") or {}
                nutrition.pop(date, None)
                s["nutrition-log"] = nutrition
                return s
            update_store(mutate)
            return self._send_json({"ok": True, "date": date})

        # Manual correction for the Schedule tab's auto-matched planned-vs-
        # actual pairing (which is only ever a same-activity-type-plus-
        # closest-duration guess). Per-date merge, same reasoning as the
        # nutrition/weight endpoints above: two devices/tabs correcting
        # different days at once must not clobber each other.
        #   {"plannedKey": "...", "actualKey": "<key>"}      -> force that match
        #   {"plannedKey": "...", "actualKey": null}         -> force "no match"
        #   {"plannedKey": "..."}  (no actualKey field at all) -> clear the
        #     override for that plannedKey, reverting to the auto-guess
        if path == "/api/schedule/match-override":
            date = qs.get("date", [None])[0]
            if not date or not DATE_RE.match(date):
                return self._send_json({"error": "missing or invalid date (expected YYYY-MM-DD)"}, 400)
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            planned_key = body.get("plannedKey") if isinstance(body, dict) else None
            if not planned_key:
                return self._send_json({"error": "missing plannedKey"}, 400)
            clear = not (isinstance(body, dict) and "actualKey" in body)
            actual_key = None if clear else body.get("actualKey")

            def mutate(s):
                overrides = s.get("schedule-match-overrides") or {}
                day = dict(overrides.get(date) or {})
                if clear:
                    day.pop(planned_key, None)
                else:
                    day[planned_key] = actual_key
                if day:
                    overrides[date] = day
                else:
                    overrides.pop(date, None)
                s["schedule-match-overrides"] = overrides
                return s
            result = update_store(mutate)
            return self._send_json({
                "ok": True,
                "date": date,
                "overrides": result.get("schedule-match-overrides", {}).get(date, {}),
            })

        # Manual override for a fetched activity's calories-burned figure
        # (Strava/intervals.icu estimates are sometimes way off for a given
        # workout). Keyed directly by activity key rather than by date, since
        # each activity is only ever edited from one place (its own chip) so
        # there's no cross-device/tab race to guard against like nutrition
        # and weight logs have.
        #   {"activityKey": "strava-12345", "kcal": 812}  -> set override
        #   {"activityKey": "strava-12345", "kcal": null}  -> clear override
        if path == "/api/activity/kcal-override":
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            activity_key = body.get("activityKey") if isinstance(body, dict) else None
            if not activity_key:
                return self._send_json({"error": "missing activityKey"}, 400)
            kcal = body.get("kcal") if isinstance(body, dict) else None
            if kcal is not None and not isinstance(kcal, (int, float)):
                return self._send_json({"error": "'kcal' must be a number or null"}, 400)

            def mutate(s):
                overrides = s.get("activity-kcal-overrides") or {}
                if kcal is None:
                    overrides.pop(activity_key, None)
                else:
                    overrides[activity_key] = kcal
                s["activity-kcal-overrides"] = overrides
                return s
            result = update_store(mutate)
            return self._send_json({
                "ok": True,
                "activityKey": activity_key,
                "kcal": result.get("activity-kcal-overrides", {}).get(activity_key),
            })

        if path == "/api/nutrition/bulk":
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            days = body.get("days") if isinstance(body, dict) else None
            if not isinstance(days, dict):
                return self._send_json({"error": "missing 'days' object"}, 400)

            def mutate(s):
                nutrition = s.get("nutrition-log") or {}
                merge_macrosfirst_into_nutrition(nutrition, days)
                s["nutrition-log"] = nutrition
                return s
            update_store(mutate)
            return self._send_json({"ok": True, "count": len(days)})

        if path == "/api/macrosfirst/sync":
            mcfg = get_macrosfirst_config()
            if not mcfg:
                return self._send_json({"error": "MacrosFirst isn't connected. Connect it in Setup → Connected Apps."}, 500)
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            days_back = (body or {}).get("days") if isinstance(body, dict) else None
            if days_back is None:
                days_back = MACROSFIRST_SYNC_LOOKBACK_DAYS
            elif not isinstance(days_back, int) or isinstance(days_back, bool) or days_back <= 0:
                return self._send_json({"error": "'days' must be a positive integer"}, 400)
            try:
                updates = sync_macrosfirst(mcfg, days_back=days_back)
            except urllib.error.HTTPError as e:
                return self._send_json({"error": f"MacrosFirst API error {e.code}: {e.read().decode()}"}, 502)
            except (urllib.error.URLError, OSError) as e:
                # Network-level failure (DNS, proxy, timeout): answer with a
                # readable error instead of dropping the connection.
                reason = getattr(e, "reason", e)
                return self._send_json({"error": f"Couldn't reach MacrosFirst: {reason}"}, 502)
            return self._send_json({"ok": True, "count": len(updates), "days": updates})

        if path == "/api/macrosfirst/settings":
            if not get_macrosfirst_config():
                return self._send_json({"error": "MacrosFirst isn't connected. Connect it in Setup → Connected Apps."}, 500)
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            if not isinstance(body, dict) or not isinstance(body.get("pushTargets"), bool):
                return self._send_json({"error": "'pushTargets' must be true or false"}, 400)
            set_macrosfirst_push_targets(body["pushTargets"])
            return self._send_json({"ok": True, "pushTargets": body["pushTargets"]})

        # Body: {"targets": {"YYYY-MM-DD": {calories, protein, carbs, fat}}},
        # the browser's own per-date targets (they're computed client-side in
        # dailyRows). Refused while the config flag is off, so nothing reaches
        # MacrosFirst unless the user opted in.
        if path == "/api/macrosfirst/push-targets":
            mcfg = get_macrosfirst_config()
            if not mcfg:
                return self._send_json({"error": "MacrosFirst isn't connected. Connect it in Setup → Connected Apps."}, 500)
            if not mcfg["push_targets"]:
                return self._send_json({"error": "Pushing targets to MacrosFirst is turned off (macrosfirst_push_targets)."}, 409)
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            target_plan = macrosfirst_targets.clean_target_plan((body or {}).get("targets") if isinstance(body, dict) else None)
            if not target_plan:
                return self._send_json({"error": "'targets' must map dates to {calories, protein, carbs, fat}"}, 400)
            # Optional: a page loaded before this field existed (a tab or
            # installed app left open across an update) doesn't send it.
            # Missing or bad -> None, and push_macrosfirst_targets falls back
            # to the last offset a browser sent, then the server clock.
            tz_offset_min = body.get("tzOffsetMin")
            if isinstance(tz_offset_min, bool) or not isinstance(tz_offset_min, (int, float)) or abs(tz_offset_min) > 14 * 60:
                tz_offset_min = None
            try:
                summary = push_macrosfirst_targets(mcfg, target_plan, tz_offset_min)
            except ValueError as e:
                return self._send_json({"error": str(e)}, 409)
            except urllib.error.HTTPError as e:
                return self._send_json({"error": f"MacrosFirst API error {e.code}: {e.read().decode()}"}, 502)
            except (urllib.error.URLError, OSError) as e:
                reason = getattr(e, "reason", e)
                return self._send_json({"error": f"Couldn't reach MacrosFirst: {reason}"}, 502)
            return self._send_json({"ok": True, **summary})

        # Lets the browser's own file picker/drop zone (ScheduleTab) trigger
        # the same import schedule_sources_sync_loop does automatically in
        # the background — but immediately, with a real success/error result
        # to show in the UI, instead of waiting up to poll_seconds for the
        # next poll. The uploaded file is also saved into schedule_sources/
        # so it's a first-class watched source from then on: editing it later
        # and dropping it in again (or just leaving the original file there,
        # if this was uploaded from that same directory) keeps working through
        # the normal hash-based auto-reimport, no re-upload required.
        if path == "/api/schedule/import":
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            if not isinstance(body, dict):
                return self._send_json({"error": "expected a JSON object with 'filename' and 'data'"}, 400)
            data = body.get("data")
            if data is None:
                return self._send_json({"error": "missing 'data'"}, 400)
            safe_name = schedule_sync.sanitize_source_filename(body.get("filename"))
            if not safe_name:
                return self._send_json(
                    {"error": "filename must contain at least one letter, digit, '.', '_' or '-'"}, 400)
            source_tag = safe_name[:-len(".json")]

            os.makedirs(SCHEDULE_SOURCES_DIR, exist_ok=True)
            dest_path = os.path.join(SCHEDULE_SOURCES_DIR, safe_name)
            save_json(dest_path, data)
            new_hash = schedule_sync.file_sha256(dest_path)

            summary = []
            before_box = []
            try:
                def mutate(s):
                    before_box.append(s.get("training-schedule") or [])
                    new_schedule, lines = schedule_sync.sync_source_into_store(s, data, source_tag)
                    s["training-schedule"] = new_schedule
                    hashes = s.setdefault("schedule-source-hashes", {})
                    hashes[source_tag] = new_hash
                    summary.extend(lines)
                    return s
                result = update_store(mutate)
            except Exception as e:
                # The file is left in place either way — a broken upload is
                # still visible/fixable in schedule_sources/ rather than
                # vanishing — but the hash is intentionally NOT recorded here,
                # so a later fix to the same filename (different content, thus
                # a different hash) is picked up on the very next poll rather
                # than needing another manual upload.
                return self._send_json({"error": f"could not import {safe_name}: {e}"}, 400)

            for line in summary:
                print(f"[schedule-import] {line}")
            record_schedule_write(before_box[0], result.get("training-schedule") or [], "plan import",
                                  f"Imported {safe_name}")
            schedule_gcal_autosync("plan imported")
            return self._send_json({
                "ok": True,
                "source": source_tag,
                "filename": safe_name,
                "summary": summary,
                "schedule": result["training-schedule"],
            })

        # Calendar export settings: target calendar, window, auto-sync and
        # the browser's time zone (sent with every settings save and sync).
        if path in ("/api/gcal/settings", "/api/gcal/sync"):
            try:
                body = self._read_json_body() or {}
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            if not isinstance(body, dict):
                return self._send_json({"error": "expected a JSON object"}, 400)
            patch = {}
            if "calendarId" in body:
                cid = body.get("calendarId")
                patch["calendarId"] = cid if isinstance(cid, str) and cid else None
                summary = body.get("calendarSummary")
                patch["calendarSummary"] = summary if isinstance(summary, str) and patch["calendarId"] else None
            for k, lo_, hi_ in (("weeksAhead", 1, 104), ("pastDays", 0, 365)):
                if k in body:
                    try:
                        patch[k] = max(lo_, min(hi_, int(body[k])))
                    except (TypeError, ValueError):
                        return self._send_json({"error": f"{k} must be a number"}, 400)
            if "autoSync" in body:
                patch["autoSync"] = body["autoSync"] is True
            if isinstance(body.get("timeZone"), str) and len(body["timeZone"]) < 64:
                patch["timeZone"] = body["timeZone"]
            off = body.get("tzOffsetMin")
            if isinstance(off, (int, float)) and not isinstance(off, bool) and abs(off) <= 14 * 60:
                patch["tzOffsetMin"] = off

            def save(s):
                s[CALENDAR_SETTINGS_KEY] = {**get_calendar_settings(s), **patch}
                return s
            store = update_store(save)
            if path == "/api/gcal/settings":
                if patch.get("autoSync"):
                    schedule_gcal_autosync("auto-sync turned on")
                return self._send_json({"ok": True, "settings": get_calendar_settings(store)})
            try:
                last = run_gcal_sync("manual", body.get("from"), body.get("to"))
            except (RuntimeError, google_calendar.GoogleApiError) as e:
                record_gcal_error("manual", e)
                return self._send_json({"error": str(e)}, 502)
            except urllib.error.URLError as e:
                record_gcal_error("manual", e)
                return self._send_json({"error": f"Could not reach Google: {e.reason}"}, 502)
            return self._send_json({"ok": True, "last": last, "settings": get_calendar_settings()})

        # Deletes every event this app created in the selected calendar.
        if path == "/api/gcal/remove":
            settings = get_calendar_settings()
            client = gcal_client()
            if not client:
                return self._send_json({"error": "Google Calendar is not connected."}, 409)
            if not settings.get("calendarId"):
                return self._send_json({"ok": True, "deleted": 0})
            try:
                with _gcal_lock:
                    n = google_calendar.remove_all(client, settings["calendarId"])
            except google_calendar.GoogleApiError as e:
                return self._send_json({"error": str(e)}, 502)

            def save(s):
                s[CALENDAR_LAST_KEY] = {"ok": True, "removed": n, "trigger": "remove",
                                        "calendarSummary": settings.get("calendarSummary"),
                                        "time": datetime.utcnow().isoformat(timespec="seconds") + "Z"}
                s[CALENDAR_SETTINGS_KEY] = {**get_calendar_settings(s), "autoSync": False}
                return s
            update_store(save)
            return self._send_json({"ok": True, "deleted": n})

        if path == "/api/gcal/disconnect":
            tokens = load_json(GOOGLE_TOKENS_PATH) or {}
            if tokens.get("refresh_token"):
                google_calendar.revoke(tokens["refresh_token"], OUTBOUND_HEADERS)
            if os.path.exists(GOOGLE_TOKENS_PATH):
                os.remove(GOOGLE_TOKENS_PATH)
            return self._send_json({"ok": True})

        # {"enabled": true} creates (or rotates) the subscription feed's
        # token; {"enabled": false} turns the feed off.
        if path == "/api/calendar/feed":
            try:
                body = self._read_json_body() or {}
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            enabled = isinstance(body, dict) and body.get("enabled") is True
            token = secrets.token_urlsafe(32) if enabled else None

            def save(s):
                if token:
                    s[CALENDAR_FEED_KEY] = {"token": token, "created": datetime.utcnow().isoformat(timespec="seconds") + "Z"}
                else:
                    s.pop(CALENDAR_FEED_KEY, None)
                return s
            update_store(save)
            return self._send_json({"ok": True, "feedPath": f"/calendar/feed/{token}.ics" if token else None})

        # Starts a coach review in the background. Body {stance, ai: bool,
        # targets: [{date, target, carbTargetG, proteinTargetG, demand}] (the
        # app's own daily targets, computed in the browser), tzOffsetMin}.
        # 202 when started, 409 when one is already running.
        if path == "/api/coach/review":
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            if not isinstance(body, dict):
                return self._send_json({"error": "expected a JSON object"}, 400)
            stance = coach.normalize_stance(body.get("stance"))
            targets = body.get("targets") if isinstance(body.get("targets"), list) else []
            targets = [t for t in targets if isinstance(t, dict) and DATE_RE.match(str(t.get("date") or ""))]
            off = body.get("tzOffsetMin")
            if isinstance(off, (int, float)) and not isinstance(off, bool) and abs(off) <= 14 * 60:
                def save_off(st, o=off):
                    st[RACE_TRAINING_TZ_KEY] = o
                    return st
                update_store(save_off)
            fb = str(body.get("feedback") or "").strip()[:1500]
            revision = {"feedback": fb, "previousId": body.get("reviseOf")} if fb and body.get("ai") else None
            if not start_coach_review(stance, bool(body.get("ai")), targets[-COACH_MAX_TARGET_DAYS:], revision):
                return self._send_json({"error": "a review is already running", "job": coach_job_status()}, 409)
            return self._send_json({"ok": True, "job": coach_job_status()}, 202)

        # Puts a version from the schedule history back as the live schedule
        # (recorded as a "restore" version itself, so it can be undone the
        # same way). Body {id}. Returns the schedule for the browser to show.
        if path == "/api/schedule/history/restore":
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            v = SCHEDULE_HISTORY.get((body or {}).get("id") if isinstance(body, dict) else None)
            if not v:
                return self._send_json({"error": "no such version"}, 404)
            before_box = []

            def put_back(st, sched=v["schedule"]):
                before_box.append(st.get("training-schedule") or [])
                st["training-schedule"] = sched
                return st
            update_store(put_back)
            when = datetime.fromtimestamp(v["at"]).strftime("%Y-%m-%d %H:%M")
            whose = {"manual": "your", "coach": "the coach's", "plan import": "the imported",
                     "restore": "a restored", "existing": "the original"}.get(v.get("source"), "a")
            record_schedule_write(before_box[0], v["schedule"], "restore",
                                  f"Restored {whose} version from {when}")
            schedule_gcal_autosync("schedule restored")
            return self._send_json({"ok": True, "schedule": v["schedule"]})

        # Schedule changes the browser applied from a review (it edits the
        # training-schedule itself, like the Designer): {keys, reviewId}, or
        # {keys, undo: true} after an Undo. Keeps every device from applying
        # or offering them again.
        if path == "/api/coach/schedule-applied":
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            if not isinstance(body, dict) or not isinstance(body.get("keys"), list):
                return self._send_json({"error": "expected {keys: [...]}"}, 400)
            keys = [k for k in body["keys"] if isinstance(k, str)][:100]
            store = update_store(lambda st: coach.mark_applied(st, keys, body.get("reviewId"), bool(body.get("undo"))))
            return self._send_json({"ok": True, "scheduleApplied": sorted((store.get(coach.APPLIED_KEY) or {}).keys())})

        # The athlete's instructions to the coach and keep-as-planned rules:
        #   /api/coach/feedback {text, protect: [{entryId} | {sport?, weekday?}]}
        #   /api/coach/feedback/parse {text} -> keep-as-planned rules the text asks for
        #   /api/coach/protect {entryId} | {sport?, weekday?}
        #   /api/coach/feedback/delete, /api/coach/protect/delete {id}
        if path in ("/api/coach/feedback", "/api/coach/feedback/parse", "/api/coach/protect",
                    "/api/coach/feedback/delete", "/api/coach/protect/delete"):
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            if not isinstance(body, dict):
                return self._send_json({"error": "expected a JSON object"}, 400)
            if path == "/api/coach/feedback/parse":
                return self._send_json({"protect": coach.parse_feedback(body.get("text"))})
            schedule = load_store().get("training-schedule") or []
            try:
                if path == "/api/coach/feedback":
                    rules = [coach.clean_protection(r, schedule) for r in (body.get("protect") or [])
                             if isinstance(r, dict)]
                    text = str(body.get("text") or "").strip()
                    if not text and not rules:
                        raise ValueError("write an instruction first")

                    def save_fb(st):
                        if text:
                            coach.add_feedback(st, text)
                        for r in rules:
                            coach.add_protection(st, r)
                        return st
                    store = update_store(save_fb)
                elif path == "/api/coach/protect":
                    rule = coach.clean_protection(body, schedule)
                    store = update_store(lambda st: coach.add_protection(st, rule))
                else:
                    key = coach.FEEDBACK_KEY if path == "/api/coach/feedback/delete" else coach.PROTECTED_KEY
                    store = update_store(lambda st: coach.drop_by_id(st, key, body.get("id")))
            except ValueError as e:
                return self._send_json({"error": str(e)}, 400)
            return self._send_json({"ok": True, "feedback": store.get(coach.FEEDBACK_KEY) or [],
                                    "protected": store.get(coach.PROTECTED_KEY) or []})

        # Answers to the coach's questions: {question, answer, raceId?}, and
        # /api/coach/answer/delete {id}.
        if path in ("/api/coach/answer", "/api/coach/answer/delete"):
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            if path == "/api/coach/answer":
                try:
                    ans = coach.clean_answer(body)
                except ValueError as e:
                    return self._send_json({"error": str(e)}, 400)
                store = update_store(lambda st: coach.add_answer(st, ans))
            else:
                aid = (body or {}).get("id") if isinstance(body, dict) else None

                def drop(st):
                    st[coach.ANSWERS_KEY] = [a for a in (st.get(coach.ANSWERS_KEY) or [])
                                             if isinstance(a, dict) and a.get("id") != aid]
                    return st
                store = update_store(drop)
            return self._send_json({"ok": True, "answers": (store.get(coach.ANSWERS_KEY) or [])[-20:]})

        # Re-fits the Race Training models now (Setup -> Goal -> "Re-fit
        # now", the toggle, and after a dashboard Sync). Optional body
        # {tzOffsetMin} so "today" is the athlete's date, not the server's.
        if path == "/api/race-training/calibrate":
            try:
                body = self._read_json_body() if int(self.headers.get("Content-Length") or 0) else {}
            except json.JSONDecodeError:
                body = {}
            off = body.get("tzOffsetMin") if isinstance(body, dict) else None
            if isinstance(off, (int, float)) and not isinstance(off, bool) and abs(off) <= 14 * 60:
                def save_off(s, o=off):
                    s[RACE_TRAINING_TZ_KEY] = o
                    return s
                update_store(save_off)
            try:
                calibration = run_race_training_calibration()
            except Exception as e:
                return self._send_json({"error": f"calibration failed: {e}"}, 500)
            return self._send_json({"ok": True, "calibration": calibration})

        if path == "/api/weight/day":
            date = qs.get("date", [None])[0]
            if not date or not DATE_RE.match(date):
                return self._send_json({"error": "missing or invalid date (expected YYYY-MM-DD)"}, 400)
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            kg = body.get("kg") if isinstance(body, dict) else None
            if not isinstance(kg, (int, float)):
                return self._send_json({"error": "missing numeric 'kg'"}, 400)

            def mutate(s):
                weight = s.get("weight-log") or {}
                weight[date] = kg
                s["weight-log"] = weight
                return s
            update_store(mutate)
            return self._send_json({"ok": True, "date": date, "kg": kg})

        # Manual recovery log (store key "recovery-log"):
        # {date: {"hrv": ms | absent, "restingHr": bpm | absent}}. Body
        # {hrv, restingHr}: a number sets that field, null clears it; a day
        # left with neither is removed.
        if path == "/api/recovery/day":
            date = qs.get("date", [None])[0]
            if not date or not DATE_RE.match(date):
                return self._send_json({"error": "missing or invalid date (expected YYYY-MM-DD)"}, 400)
            try:
                body = self._read_json_body()
            except json.JSONDecodeError:
                return self._send_json({"error": "invalid JSON body"}, 400)
            if not isinstance(body, dict):
                return self._send_json({"error": "expected a JSON object"}, 400)
            entry, err = clean_recovery_entry(body)
            if err:
                return self._send_json({"error": err}, 400)

            def mutate(s):
                log = s.get("recovery-log") or {}
                if entry:
                    log[date] = entry
                else:
                    log.pop(date, None)
                s["recovery-log"] = log
                return s
            update_store(mutate)
            return self._send_json({"ok": True, "date": date, "entry": entry or None})

        if path == "/api/recovery/day/delete":
            date = qs.get("date", [None])[0]
            if not date:
                return self._send_json({"error": "missing date"}, 400)

            def mutate(s):
                log = s.get("recovery-log") or {}
                log.pop(date, None)
                s["recovery-log"] = log
                return s
            update_store(mutate)
            return self._send_json({"ok": True, "date": date})

        if path == "/api/weight/day/delete":
            date = qs.get("date", [None])[0]
            if not date:
                return self._send_json({"error": "missing date"}, 400)

            def mutate(s):
                weight = s.get("weight-log") or {}
                weight.pop(date, None)
                s["weight-log"] = weight
                return s
            update_store(mutate)
            return self._send_json({"ok": True, "date": date})

        self.send_response(404)
        self.end_headers()


MISSING_GOOGLE_CONFIG_HTML = """
<h2>Google Calendar isn't configured</h2>
<p>Create an OAuth client ID (type <b>Web application</b>) in the
<a href="https://console.cloud.google.com/apis/credentials">Google Cloud console</a>,
enable the Google Calendar API for that project, and add the authorized redirect URI
<code>http://localhost:&lt;port&gt;/gcal/callback</code>. Then set
<code>google_client_id</code> and <code>google_client_secret</code> in
<code>configs/config.json</code> and restart the server.</p>
"""


def html_escape(text):
    return (str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;").replace("'", "&#39;"))


WRONG_HOST_LOGIN_HTML = """
<h2>Connect from this machine, not over the network</h2>
<p>This OAuth callback is tied to the domain registered with the provider
(<code>localhost</code>), so the one-time "Connect" step only works when opened
as <code>http://localhost:{port}/</code> directly on the computer running <code>server.py</code>.</p>
<p>Once you've connected it there, every other device on your network (phone, tablet, etc.)
automatically shares that same connection — they never need to do this step themselves.</p>
"""


def main():
    if "--reset-login" in sys.argv[1:]:
        AUTH.reset()
        print(f"Removed the login and signed out every device ({AUTH_PATH}).")
        print("A running server prints a new setup code on the next visit; create the account again in the app.")
        return
    port = int((load_json(CONFIG_PATH, {}) or {}).get("port") or 8081)
    migrated = migrate_legacy_login()

    # One-time move of pre-connector credentials (secrets/tokens.json, the
    # intervals/MacrosFirst keys in config.json) into connections.json.
    # The originals are left where they were.
    for cid in connectors.import_legacy_credentials(CONNECTOR_CTX, CONNECTORS):
        print(f"  Moved your existing {CONNECTORS[cid].name} connection into {CONNECTIONS_PATH} "
              f"(the old copy is left in place, no longer read).")
    lan_ip = get_lan_ip()

    bind = get_bind_address()
    server = ThreadingHTTPServer((bind, port), Handler)
    print("Fourth Discipline server running." + (f" (version {APP_VERSION})" if APP_VERSION else ""))
    print(f"  This machine: http://localhost:{port}/")
    if is_loopback(bind):
        print(f"  Only this computer can connect (bind_address is {bind} in config.json).")
    elif lan_ip:
        print(f"  Other devices on your network: http://{lan_ip}:{port}/")
    else:
        print("  Could not detect a LAN IP — check your network connection if you need other devices to connect.")

    tls_cfg = get_tls_config()
    if tls_cfg:
        source = "from tls_hostname in config.json" if tls_cfg["pinned"] else "auto-detected"
        print(f"  Setting up HTTPS for {tls_cfg['hostname']} ({source}) …")
        # In the background: plain HTTP serves right away while the (possibly
        # slow, first-ever) cert request runs, and failures are retried.
        threading.Thread(target=https_setup_loop, args=(tls_cfg,), daemon=True).start()

    # Always running: MacrosFirst can be connected from Setup at any time.
    threading.Thread(target=macrosfirst_auto_sync_loop, daemon=True).start()
    states = [f"{c.name} {'connected' if c.status(CONNECTOR_CTX)['connected'] else 'not connected'}"
              for c in CONNECTORS.all()]
    print(f"  Connected apps: {', '.join(states)} (Setup → Connected Apps).")

    threading.Thread(target=schedule_sources_sync_loop, daemon=True).start()
    threading.Thread(target=gcal_daily_sync_loop, daemon=True).start()
    threading.Thread(target=race_training_auto_loop, daemon=True).start()
    threading.Thread(target=update_check_loop, daemon=True).start()
    if get_google_config():
        print("  Google Calendar export configured (Setup → Calendar export).")
    n_sources = len(schedule_sync.discover_schedule_sources(SCHEDULE_SOURCES_DIR))
    print(f"  Watching schedule_sources/ for training-plan changes ({n_sources} file(s) found).")

    if migrated:
        print(f"  {migrated}")
    if AUTH.has_account():
        print(f"  🔑 Login required — sign in as {AUTH.username()} "
              "(change the password in Setup → Account; forgot it: server.py --reset-login)")
    else:
        AUTH.setup_code()  # prints it
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")


if __name__ == "__main__":
    main()
