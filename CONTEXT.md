# Fourth Discipline (formerly Energy Balance) — Project Context

For picking this project back up in a future session (with Claude or otherwise) without
re-deriving everything from scratch. Written August 2026.

## What this is

A local-first web app for endurance athletes: compares modeled training energy demand
against actual nutrition intake, sets goal-adjusted calorie and macro targets, projects a
few days ahead from a training schedule, and pre-loads fueling before hard sessions. Runs
as a small Python server + a React frontend, self-hosted on the athlete's own machine
(desktop, optionally reachable from phone/other devices over LAN or Tailscale).

## Files

The tree is grouped by kind rather than flat:

```
assets/       Icons, logo, PWA manifest image
configs/      config.json, schedule_sources/, Tailscale cert/key
caches/       Strava/intervals.icu response caches
secrets/      app_store.json, connections.json — gitignored, never committed
src/js/       Frontend source + compiled output
src/python/   Backend
index.html    Served as-is from the project root
```

| File | What it is |
|---|---|
| `src/python/server.py` | Python 3, **stdlib only** (no pip installs). HTTP server, OAuth brokers, API proxies, all data storage. |
| `src/js/app-source.jsx` | **The real frontend source** (React/JSX). Edit this, not `app.js`. |
| `src/js/app.js` | Compiled output of `app-source.jsx` (esbuild, IIFE, unminified). Never hand-edit — see Build Process. |
| `index.html` | Thin shell: loads React/ReactDOM/Recharts/PapaParse from CDN as globals, then `/app.js`. |
| `signin.html` | Sign-in / create-account page, served at `/signin` without a session. Plain HTML + JS (no app.js, no CDN React); colors copied from `index.html`'s theme variables. |
| `configs/config.json` | Secrets and settings. **Not delivered/committed** — copy from `configs/config.example.json`. |
| `configs/config.example.json` | Template with every recognized config field. |
| `src/python/expenditure_audit.py` | Measures non-exercise expenditure from intake + weight trend and suggests NEAT settings (Model tuning). CLI + imported by `server.py`. |
| `src/python/race_training.py` | Race Training Mode models (stdlib only; replaced `ironman_calibrate.py`): per activity type × heart-rate zone session-cost fit, NEAT/EPOC energy-balance fit, accuracy gates, empirical intake-vs-load relation, whole-plan projection. CLI + imported by `server.py`. |
| `src/python/test_*.py` | Unit tests (synthetic fixtures only): `python3 -m unittest discover -s src/python -p 'test_*.py'`. |
| `src/python/coach.py` | The Coach tab: data digest, rule-based checks, race-goal feasibility, settings suggestions, and the optional Claude tool-use loop (raw HTTP). CLI (rules only) + imported by `server.py`. See Coach below. Tests: `test_coach.py` (fake Claude), `test_coach_api.py` (real Handler). |
| `src/python/coach_export.py` | The coach's digest as a prompt to paste into an AI agent outside the app (no API call). CLI + imported by `server.py`. See Coach below. Tests: `test_coach_export.py`. |
| `src/python/schedule_history.py` | Version history of `training-schedule` (every write, by whom, restorable), in `secrets/schedule_history.json`. See Schedule history below. Tests: `test_schedule_history.py`. |
| `src/python/calendar_export.py` | Calendar export logic (stdlib, no I/O): schedule → events, `.ics` text, Google event bodies and the replace diff. |
| `src/python/google_calendar.py` | Google Calendar API client + OAuth helpers used by `server.py`. |
| `src/python/auth.py` | The app's own sign-in: one account (hashed password), cookie sessions, setup code, rate limiting. See Auth below. Tests: `test_auth.py` (unit + the real Handler on a throwaway data dir). |
| `src/python/connectors/` | Connected apps: one `Connector` per provider (`strava.py`, `intervals.py`, `macrosfirst.py`) on a shared `base.py` (credential store, app config, HTTP client, OAuth state). See Connected apps below. `anthropic.py` holds the coach's Claude API key. Tests: `test_connectors.py`. |
| `src/python/intervals_fitness.py` | Fitness / fatigue / form import + per-date cache for the dashboard chart (pure logic; tests `test_intervals_fitness.py`). See intervals.icu below. |
| `src/python/repair_store.py` | One-off recovery tool for a corrupted `secrets/app_store.json` (see Concurrency below). Keep around. |
| `assets/favicon.ico`, `assets/icon-*.png`, `assets/apple-touch-icon.png`, `assets/logo-header.png`, `configs/manifest.json`, `assets/logo-master.svg` | App icon set + PWA manifest. `logo-master.svg` (rounded icon), `logo-maskable.svg` (full-bleed, mark inside the safe zone) and `logo-small.svg` (favicon: heavier bars) are the editable sources. The mark is four bars leaning forward: three teal (swim, bike, run) and the fourth in amber (fuel). Re-render every PNG with `node assets/render_icons.js` (uses the preinstalled Playwright/Chromium), then rebuild the .ico with `convert assets/favicon-16x16.png assets/favicon-32x32.png assets/favicon.ico`. |

Data files server.py creates/manages at runtime (gitignore-worthy, contain personal data and
secrets — never share these):
`secrets/app_store.json` (main data store), `secrets/connections.json` (connected-app credentials),
`secrets/schedule_history.json` (training-schedule versions),
`caches/strava_cache.json`, `caches/intervals_cache.json`, `configs/tailscale.crt` / `configs/tailscale.key`.

All of those (plus `configs/config.json` and `configs/schedule_sources/`) live under
`DATA_DIR` in `server.py`: the project root by default, or `$EB_DATA_DIR` with the same
`configs/` / `secrets/` / `caches/` layout. Shipped files (`configs/manifest.json`,
`config.example.json`) always come from the project root. Any new runtime data file must be
built from `DATA_CONFIGS_DIR` / `SECRETS_DIR` / `CACHES_DIR`, never `ROOT` / `CONFIGS_DIR`, or
it won't persist on remote deploys.

## Remote deploy (`deploy/`)

`deploy/deploy.sh user@host` pushes the app from this machine to another Docker host over ssh
(no registry): `docker save | gzip | ssh … docker load`. The `Dockerfile` has stages `app`
(code only — `.dockerignore` keeps data out), `seed` (`app` + one layer: this machine's data
at `/seed`, from the `seeddata` named build context deploy.sh stages) and a final default
stage equal to `app`. On the remote, data lives in the external volume `energy-balance-data`
at `/data` (`EB_DATA_DIR=/data`, `EB_UPDATE_MODE=remote`, see
`deploy/docker-compose.remote.yml`). The seed image is shipped only when the volume is
empty or with `--force-data`; `deploy/seed-data.sh` copies `/seed` in, writes
`/data/.eb-seeded`, refuses (exit 3) to touch existing data without `--force`, and with it
tars the old data into `/data/.backups/` first. The seed image is deleted on both ends
afterwards. Not seeded: `caches/update_*.json` and the Tailscale cert/key (host-specific).
In remote mode `/api/update` returns 409 and the Update card says to use deploy.sh.
A pinned `tls_hostname` is blanked in the seed copy (a Tailscale cert is only issued for
the node's own name). After start/restart, deploy.sh reads the server's startup log
(`PYTHONUNBUFFERED=1` in the image makes it show up) and reports whether HTTPS came up.
`--config-set KEY=VALUE` edits the volume's config.json via `deploy/config_set.py`.

**Named instances** (`--instance NAME`, for a second user on the same host): every name that could
collide is derived from NAME. Compose project `energy-balance-NAME`, volume `energy-balance-NAME-data`,
images `energy-balance:NAME-app` / `NAME-previous` / `NAME-deploy-*`, remote dir `~/energy-balance-NAME`.
`docker-compose.remote.yml` reads them from `.env` (`EB_PROJECT`, `EB_VOLUME`, `EB_IMAGE`) and defaults
to the original names, so existing installs upgrade in place. A new instance is seeded with a **fresh**
config only (`--port P`: port P, tls_port P+1, tls_enabled, username NAME, random password printed
once), never this machine's data; `--force-data` is refused with `--instance`. Before a new instance
starts, `deploy.sh` refuses ports already published by another compose project or listening (`ss`).
Host `local` runs everything on this machine without ssh (no image transfer). Tested end to end against
a real Docker daemon and over ssh to it: default install, upgrading an old-format remote, two instances
side by side, status/backup/config-set/rollback per instance, data and login isolation.
`deploy/tailscale-policy.example.hujson`: the tailnet rules that limit shared users
(`autogroup:shared`) to one instance's ports on the host, replacing the default allow-all.

## Windows setup wizard (`windows/`)

For running the app natively on Windows, no Docker. Released as `FourthDiscipline-Setup.exe` on GitHub
Releases (stable link: `releases/latest/download/FourthDiscipline-Setup.exe`).
`.github/workflows/windows-installer.yml` builds it on `windows-latest` for pushes and PRs touching the app
or `windows/`, smoke-tests it, and only then publishes (job `release`, the only one with `contents: write`):
every push to `main` → a new release `vYYYY.MM.DD.<run number>`; a `v*` tag → that release; Run workflow on
main with `publish` → a new release. Notes carry install steps, the SHA-256 and GitHub's generated notes.
Releases are created with the workflow token, which doesn't trigger another run.

- `windows/stage.py`: stages what the installer packs. Python **3.14.x** for Windows from the official
  `python` NuGet package (pip, tests, Tk, headers stripped), `tzdata` from PyPI into `app/vendor/`
  (Windows has no tz database; zoneinfo needs it), and the app's shipped files. Every download is pinned by
  version and SHA-256; to bump Python, change `PYTHON_VERSION` and the hash.
- `windows/installer/FourthDiscipline.iss` (Inno Setup 6.3+, needs `ExecAndCaptureOutput` and
  `x64compatible`): per-user install, no admin (`PrivilegesRequired=lowest`). App in
  `%LOCALAPPDATA%\Programs\FourthDiscipline` (replaced wholesale on update via `[InstallDelete]`), data in
  `%LOCALAPPDATA%\FourthDiscipline\data` (`EB_DATA_DIR`, never touched by an update). Wizard pages for a new
  install only: who can connect (`bind_address` 127.0.0.1 or 0.0.0.0) and port. `launcher.py
  init-config` writes config.json only: **no account**. The browser opens on "Create your account",
  which needs no setup code on this computer (see Auth; pythonw has no terminal to show one). Start
  menu "Reset Fourth Discipline password" runs `launcher.py reset-password`
  (`auth.Auth.set_password_locally`: new generated password, every device signed out, shown in a
  dialog; with no account it says to create one in the app). Updates stop the running server first
  (`PrepareToInstall`) and restart it if it was running. Silent install takes `/PORT= /NETWORK=`.
  Uninstall asks before deleting data (a silent uninstall keeps it). Keep the file ASCII-only (no BOM).
- `windows/launcher.py` (stdlib; also runs on Linux for testing): `open` / `start` / `stop` / `status` /
  `serve` / `init-config` / `reset-password` / `update`. `serve` sets `EB_DATA_DIR`, `EB_UPDATE_MODE=windows`, `EB_APP_VERSION`, logs to
  `data/logs/server.log` (pythonw has no console) and writes `server.pid`; `start` spawns it detached with
  `pythonw.exe` and waits for the port; `stop` kills the pid only after checking it's this install's
  pythonw (a stale pid can't kill another program). Dialogs only under pythonw, never under python.exe.
- Server bits for it: `bind_address` in config.json (`get_bind_address()`), and `EB_UPDATE_MODE=windows`
  (`/api/update/status` has `version`; `/api/update` is the one-click update below).
- **Update check + one-click update** (`src/python/updates.py`, tests `test_updates.py` against a fake
  GitHub). `update_check_loop` checks a minute after start, then daily while `update_check` (config, default
  on) is true; "Check now" is `POST /api/update/check` (30 s apart at most). Windows compares
  `EB_APP_VERSION` with the latest release's tag (`parse_version`: leading dotted numbers, so the
  `vYYYY.MM.DD.N` tags compare numerically and a `0.0.1-dev.*` build is older than any release); a git
  checkout (`local` mode with a `.git`) compares its HEAD, read from `.git` directly (no git in the Docker
  image), with main via the compare API. `remote` (deploy.sh) installs don't check. The result is kept in
  `caches/update_check.json`; on Windows one made by another version is ignored.
  "Update now" (Windows) = `POST /api/update` → re-checks, then runs `launcher.py update` detached
  (`EB_LAUNCHER`, set by `serve`): it downloads the release's `FourthDiscipline-Setup.exe` (only from
  `https://github.com/<repo>/releases/download/`), checks it against the release's `.sha256`, starts it with
  `/VERYSILENT` and **exits** (the installer replaces this very Python). The installer stops the server,
  updates, and restarts it (`WasRunning`). Progress: `caches/update_progress.json`
  (checking → downloading → installing; the new server marks `updated`, or `failed` after 15 min); installer
  log `logs/update-install.log`. The page polls `/api/update/status` and reloads when `version` changes.
  UI: `useAppUpdate()` in `App`, shared by `UpdateBanner` (all tabs; "Later" per version in localStorage)
  and `UpdateCard`/`UpdateCheckSection`. `EB_UPDATE_REPO` / `EB_UPDATE_API` / `EB_UPDATE_DOWNLOAD_PREFIX`
  point it at a test server. Trust: the installer is unsigned; the checksum proves an intact download, not
  who made it, so whoever can publish a release can update installs. That's why nothing installs without
  the click.
- `windows/ci/smoke-test.ps1`: silent install, files/config/shortcuts, no account yet, signed out →
  redirect to /signin and 401 on the API, account created via `/api/auth/setup` with no code (and the code
  still required with a proxy header), reset-password + cookie sign-in (hash only, no plain text anywhere),
  loopback only, **one-click update** from an older build (`0.0.0-ci`, built by the workflow) to this one via a
  local stand-in for GitHub (`python -m http.server`), reinstall keeps data and account (and the session)
  and restarts the server, stop, uninstall
  keeps data.

## Build process

Frontend source is `src/js/app-source.jsx`. After editing it, recompile with (from the project root):

```
esbuild src/js/app-source.jsx --jsx-factory=React.createElement --jsx-fragment=React.Fragment \
  --format=iife --target=es2019 --outfile=src/js/app.js
```

No bundler config, no `node_modules` needed for the app itself — React, ReactDOM, Recharts,
and PapaParse are loaded as browser globals from CDN in `index.html`, not bundled in. The
JSX is compiled to plain `React.createElement(...)` calls specifically so the browser never
needs an in-page JSX transformer (an earlier attempt to use `@babel/standalone` in-browser
broke — see conversation history for why — precompiling sidesteps that entirely).

Validate before shipping: a brace-balance check + `tsc --noEmit --jsx react-jsx` (used as a
JSX/syntax linter, not real TypeScript) catches most mistakes before compiling. `node -c
src/js/app.js` confirms the compiled output is valid JS.

## Integrations

### Connected apps (`src/python/connectors/`)
- Every provider credential lives in **`secrets/connections.json`** (owner-only, written atomically):
  `{"connections": {id: {method, account, connectedAt, secret, ...}}, "imported": [ids]}`. Only `secret`
  holds keys/tokens; `/api/connectors` and the status endpoints are built from the rest and never return it.
  App-level settings (a provider's OAuth client: Strava `client_id`/`client_secret`,
  `intervals_client_id`/`intervals_client_secret`) stay in `config.json` (`AppConfig`, under `_json_lock`).
- A connector (`base.Connector`) describes itself (name, category, auth methods, optional one-time app setup)
  and implements whichever of `authorize_url`/`complete_oauth` (sign-in) or `connect_fields` (pasted key,
  checked against the provider before saving) it supports, plus `disconnect`. Server routes are generic:
  `GET /api/connectors`, `GET /connect/<id>/start|callback` (random single-use `state`, `OAuthStates`, 15 min),
  `POST /api/connectors/<id>/connect|disconnect|app`. The callback redirects to
  `/?connector=<id>&result=connected|error&message=…`, which the frontend turns into a banner on Setup.
- Redirect URIs are built from the address the browser used (`Handler._origin()`: Host header, https on the
  TLS listener; `public_base_url` in config.json overrides). No more localhost-only Strava connect.
- Setup → **Connected Apps** is one panel of generic `ConnectorCard`s driven by `/api/connectors`; per-app
  extras (Strava/intervals last-synced, MacrosFirst Sync now + push targets) go in by connector id. A new
  connector needs only a module listed in `connectors.default_connectors()`. After a connect, the app runs a
  first pull for that source (`pendingFirstSync` in `App`).
- **Upgrade path**: on startup `import_legacy_credentials` copies the pre-connector credentials
  (`secrets/tokens.json`, `intervals_api_key`/`intervals_athlete_id`, `macrosfirst_api_token` in config.json)
  into connections.json once per connector. The originals are left in place and no longer read; Disconnect
  deletes both. Rolling back to pre-connector code works for intervals/MacrosFirst, but Strava will likely
  need a fresh connect (Strava rotates refresh tokens, so the old tokens.json goes stale).
- To add a connector: subclass `Connector`, list it in `default_connectors()`, add tests with
  `test_connectors.FakeHttp`. The sync code still lives in server.py and asks the connector only for
  credentials (`STRAVA.access()`, `INTERVALS.api_access()`, `MACROSFIRST.token()`).


### Strava
- OAuth2 via `connectors/strava.py`. One-time app setup in the Strava card (Client ID/Secret →
  `client_id`/`client_secret` in config.json), then "Sign in with Strava" (`/connect/strava/start`; the
  old `/login` and `/callback` redirect there). Tokens in connections.json; `STRAVA.access()` refreshes
  them under a lock (Strava rotates the refresh token) and flags `problem` if Strava refuses the refresh.
  Disconnect also calls Strava's `/oauth/deauthorize`.
- Strava checks only the redirect URI's host against the app's "Authorization Callback Domain", and always
  allows localhost/127.0.0.1. So signing in works at `http://localhost` with any callback domain, and from
  another address once the callback domain is that host (the card says which).
- Activities cached per-date in `strava_cache.json`; only "today" is ever re-fetched live —
  a historical date is fetched from Strava at most once, ever. `/api/strava/activities`
  accepts either `?days=N` (full window, used for the initial bootstrap) or `?dates=csv`
  (surgical, used for incremental syncs triggered by new nutrition/training data).
- Per-activity `calories` only exists on the *detail* endpoint, not the summary list — the
  server makes one extra call per activity, but only for dates not already cached. Average/max heart
  rate come from the summary (stored since Race Training Mode; older cache entries are backfilled, see there).
- Outbound requests send a real browser User-Agent (`OUTBOUND_HEADERS`) — Strava/Cloudflare
  fronting can otherwise 403 on Python's default `Python-urllib/3.x` UA (this bit
  intervals.icu in practice; applied everywhere defensively).

### intervals.icu
- Server-side proxy mirroring Strava's exact caching pattern, in `intervals_cache.json`.
- `connectors/intervals.py`. API key pasted in the card, checked with `GET /api/v1/athlete/0` (0 = the key's
  owner), which also fills in the athlete id and name. Basic auth: username is the literal `"API_KEY"`.
- "Sign in with intervals.icu" (OAuth, `https://intervals.icu/oauth/authorize` →
  `POST /api/oauth/token` with client_id/client_secret/code; the API then takes `Authorization: Bearer`)
  is offered when config.json has `intervals_client_id`/`intervals_client_secret` (intervals.icu issues these
  on request; scope `intervals_oauth_scope`, default `ACTIVITY:READ,WELLNESS:READ`). Untested against a real
  client: none was available. `INTERVALS.api_access()` gives the right headers either way.
- Used for CTL/ATL/TSB (recovery/fatigue buffer) and as an activity-data fallback on dates
  Strava has nothing for.
- **Fitness & fatigue chart** (Dashboard, `FitnessFatigueCard`): fitness (CTL), fatigue (ATL) and form
  (TSB = CTL − ATL, bars colored by intervals.icu's form zones: < −30 high risk, −30…−10 optimal, −10…5
  grey, 5…25 fresh, > 25 transition) exactly as intervals.icu reports them on its wellness records; the
  app never recomputes them. `GET /api/intervals/fitness?days=N[&live=false][&refresh=true]&today=` →
  `intervals_fitness.sync_fitness`, cached per date in `intervals_cache.json` → `fitness_by_date`
  (`{ctl, atl, rampRate, ctlLoad, atlLoad}`, or `null` = asked, nothing there). Unlike an activity, a past
  day's CTL/ATL changes when a workout syncs late, so a live call re-fetches the last
  `FITNESS_LIVE_DAYS` (7) days; older days are fetched once. Page load and window changes use
  `live=false` (only never-imported days); Dashboard "Sync now" and the first sync after connecting use
  live. Every gap is fetched in one `wellness.json` request. The activity pull's wellness response also
  feeds `fitness_by_date`. Fetched for the dashboard's whole axis (`max(view, rangeDays)` days, see
  Dashboard timeline). Hidden while intervals.icu isn't connected.
  The cached points also keep the wellness record's `hrv` / `restingHR` (for the HRV card below), so a
  record with only those is cached too. `FITNESS_CACHE_VERSION` (2): a cache written by another version
  is dropped and re-imported on the next fitness sync.
- `intervals_cache.json` writes go through `update_intervals_cache(fn)` (reload-merge-save under
  `_intervals_cache_lock`; network fetches stay outside it): Sync runs the activity and fitness pulls
  side by side, and a bare load/save pair would drop one of them.

### MacrosFirst (nutrition) via its personal API
- MacrosFirst now has its own personal API (`https://my.macrosfirst.com`, OpenAPI spec at
  `/openapi.json`) — no more Google Sheets Importer add-on or column-mapping step. Auth is a
  static bearer token (a "personal access token", created at
  `https://app.macrosfirst.com/personal-access-tokens`, looks like `mf_live_...`) — not OAuth,
  so there's no refresh flow, no `/callback`, no localhost-only constraint.
- `connectors/macrosfirst.py`: token pasted in the card, checked with `GET /v1/users/` (shows the account
  email). Settings stay in config.json: `macrosfirst_sync_time` (default `"04:00"`), `macrosfirst_push_targets`.
  The nightly loop always runs and re-reads the connection each time, so connecting later needs no restart.
- `GET /v1/days?from_date=&to_date=` returns full day detail (max 62 days/request) including a
  `nutrients` map keyed by USDA nutrient code — `macrosfirst_day_macros()` reads calories/
  protein/carbs/fat from there (keys `208`/`203`/`205`/`204`), falling back to the same-named
  top-level fields only if a nutrient key is missing (those top-level fields are marked
  deprecated in the API's own schema).
- Manual flow: Setup → Connected Apps → MacrosFirst → "Sync now" (`/api/macrosfirst/sync`, POST) — fetches the last
  `MACROSFIRST_SYNC_LOOKBACK_DAYS` (35) days and merges directly into `nutrition-log`'s
  `macrosfirst` slot per date. No column mapping, no preview step — the API already returns
  structured macros.
- **Automatic daily sync**: `macrosfirst_auto_sync_loop` (background thread) wakes at
  `macrosfirst_sync_time` every day and calls the same `sync_macrosfirst()` the manual endpoint
  uses. Re-fetching already-synced dates is intentional (cheap, and picks up corrections made
  in MacrosFirst after the fact) rather than something to "optimize" into an incremental sync.
  Last-run timestamp recorded at store key `macrosfirst-last-auto-sync`.
- **Push targets to MacrosFirst** (opt-in, `macrosfirst_push_targets`; toggle in Setup → Nutrition
  logging connection, which writes config.json via `POST /api/macrosfirst/settings`). The API's
  `POST /v1/nutritional-plan/` takes a Mon..Sun template (all 7 days, all 4 fields), not per-date
  targets, so each push writes a rolling window: today's weekday and the next six get the targets
  for those exact dates; weekdays the app has no target for (beyond `FORWARD_DAYS`) keep MacrosFirst's
  current values. Targets are computed client-side (`dailyRows`), so after a Sync (dashboard
  `syncAll()` or Setup "Sync now") the browser bumps `macrosfirstPushRequest`; an effect then sends
  today..today+`FORWARD_DAYS` to `POST /api/macrosfirst/push-targets`. The server saves them at store key
  `macrosfirst-target-plan` (so the nightly auto-sync re-pushes them once the day rolls over), merges
  with `GET /v1/nutritional-plan/`, skips the POST if nothing changed, and records a summary at
  `macrosfirst-target-push`. Writing switches an Autopilot/Copilot plan to Manual (MacrosFirst's
  documented behaviour), hence opt-in plus a confirm dialog. Accounts without a Nutritional Plan
  (`has_nutritional_plan: false`, still on the deprecated `/v1/goals/`) get an error, not a write.
  Pure logic in `macrosfirst_targets.py` (tests: `test_macrosfirst_targets.py`).
  **"Today" comes from the browser, not the server clock**: the Docker image has no timezone, so
  `datetime.now()` is UTC, which is already tomorrow by the afternoon/evening in the Americas, and the
  window used to skip today entirely. The push request carries `tzOffsetMin`, saved at
  `macrosfirst-target-tz-offset` for the nightly re-push (`macrosfirst_local_today()`). After writing,
  the server reads `GET /v1/days/{today}` back and reports `todayCheck`; a mismatch (MacrosFirst
  keeping an already-started day's target) shows as a push error in Setup and the dashboard Sync bar.

### Calendar export (Google Calendar first, `.ics` for everything else)
- **Start times**: any schedule entry (single, recurring, race) may carry `startTime: "HH:MM"` (local wall clock).
  Absent/null = "not specified", which is the default for new entries and what every older entry has. Set in
  `ScheduleEntryEditor` (time input + "Clear"); carried by `expandRepeatingToSingles`, designer copies/splits
  (`singleFromOccurrence`; copying *Actual* weeks takes the synced activity's start time) and plan imports
  (`startTime` / `time` on a plan session, `schedule_sync.py`). Calendar chips show it and sort timed sessions first,
  by time. The model ignores it.
- **Brick sessions**: a non-race entry may carry `followsId` instead of a start time: it starts the moment that
  session ends, on the same date (chained, e.g. swim → bike → run). `followsId` is the predecessor's *link id*
  (`linkId || id`); designer splits/copies set `linkId` to the original entry's link id and keep `followsId`, so a
  copied brick week stays linked on its new dates and a recurring follower still finds a split-out occurrence.
  Resolved per date by `orderDaySessions` (JS) / `resolve_bricks` (Python): predecessor start + duration; untimed
  predecessor → untimed; predecessor not on that date → the entry's own `startTime` (normally none); past midnight →
  untimed; cycles don't hang. The editor's "Right after another session (brick)" lists sessions on that date
  (single) or sharing a weekday (recurring), minus anything that already follows this one. Chips show `↳`; the
  calendar export gets the resolved time and a "Brick: starts right after …" line.
- **Brick transition times** (`buildBrickTransitions` + `BrickTransitionsCard`, below the Schedule calendar): for logged
  bricks, the gap from the end of one sport to the start of the next. The plan designates the brick (a `followsId` chain,
  or one session hand-matched to several sports; races excluded); the recordings matched to it (same `matchDayActivities`
  + overrides as the calendar) give the times and the type (Bike → Run, Swim → Bike…). Consecutive recordings of one
  sport are one leg, including an unmatched recording of a brick sport inside the brick, so 2 rides + a run is timed from
  the end of the 2nd ride. Ends use `elapsed_time`; older Strava cache entries without it fall back to moving time and are
  marked `~`. Listed as "not counted", with the reason: gaps over 2 h (`TRANSITION_MAX_SEC`), overlapping recordings, a
  planned leg in between that isn't logged. Over 1.25 × its own type's mean = slow: amber in the histogram, a warning list,
  and a warning icon on that calendar day. With no timed bricks the card shows placeholder text instead of the graph.
- **Events** (`calendar_export.py`): timed event of `durationMin` if a start time is set, otherwise an all-day event
  marked free. Summary like `Run Z2 · 45 min · notes`; races `🏆 <name>`. Window: `pastDays` (7) before local today
  to `weeksAhead` (12) after. "Today" uses the browser's IANA time zone (`zoneinfo`) or, without tzdata in the image,
  the saved UTC offset — same reason as `macrosfirst_local_today`.
- **Google**: OAuth via `/gcal/login` → `/gcal/callback`, localhost-only like Strava (Google allows plain-http redirect
  URIs only on localhost). Scope `calendar`. Tokens in `secrets/google_tokens.json`. By default a dedicated calendar
  "Training (Fourth Discipline)" is created on first export; any writable calendar can be picked instead. **Export =
  replace within the window**: events tagged with private extended property `ebApp=energy-balance` are listed and
  diffed by `ebKey` (`<entry id>@<date>`) / `ebHash` → insert / update in place / delete; untagged events are never
  touched, and tagged ones outside the window are left alone (history). Optional auto-sync (`autoSync`): debounced
  20 s after any `training-schedule` write or plan import, plus daily at 04:30. Store keys: `calendar-export`
  (settings), `calendar-export-last` (outcome shown in the card).
- **Other apps**: `GET /api/calendar/export.ics` (download; UIDs = `ebKey`, so re-importing updates in Apple Calendar /
  Outlook) and a subscription feed `GET /calendar/feed/<token>.ics` — the only route that skips Basic Auth (calendar
  apps can't log in); token in store key `calendar-feed`, rotatable / disable-able from the card. Google Calendar's
  "From URL" can't reach a LAN server, hence the API path.
- UI: `CalendarExportCard` (self-contained), in Setup → Calendar export and the Schedule tab's "Export to calendar" pop-up.

## UI layout (Setup / Log)

**Landing tab:** the app opens on the Dashboard when it's fully configured (athlete profile complete, i.e.
BMR computable, and Strava connected + MacrosFirst configured; intervals.icu is optional for now), otherwise
on Setup.
`tab` starts as `null` ("Loading…") until the store and all three status checks have answered (8 s fallback
to Setup); it's decided once and never overrides a tab the user already opened.

**Dashboard timeline (one date axis for every daily chart).** Target vs. intake, Daily gap, Body weight,
Weight-change rate, Fitness & fatigue (+ form) and HRV / resting HR all plot the same dates
(`makeDashAxis`): from `max(view, rangeDays)` days back (or the first `dailyRows` row) through the last forward
row, at the same px/day, with the same gutters (`DASH_Y_AXIS_W` left axis, `DASH_RIGHT_W` right axis or blank
gutter, `dashMargin()`), and Recharts' band x-scale in every chart: a line-only chart gets an empty, invisible
`dashBandAnchor()` Bar, since Recharts gives a ComposedChart without a Bar a point scale (half a day off the bar
charts). **Not** `scale="band"` on the XAxis: Recharts then offsets ticks, the hover cursor and the tooltip anchor by
2px instead of half a day, so they sit on the boundary between days while bars and dots stay centred. So a day is at
the same x in every chart; their scroll boxes
(`DashChartScroll`) scroll together. The view (`DashViewBar`, sticky at the top of the dashboard: 1 wk / 1 mo /
6 mo / 1 yr, `DASH_VIEWS`, `localStorage` `dashboard-view`, default 1 wk) is how many days fill the visible width
(min 1 px/day). Changing it or resizing keeps the date at the centre (`anchorRef`; null = pinned to the newest
day). Model-row charts (Target, gap, rate) only have `rangeDays` (+ forward) of data, padded with `blank` rows the
tooltips skip, and the view bar says so when the view is longer; Body weight reads `weightLog` directly, so it
covers the whole axis. Series animation is off on these charts (a re-layout would slide them across). Any new
daily dashboard chart: `DashChartScroll` + `dashXAxis(axis)` + `dashYAxis()` + `dashMargin()` (+ `dashBandAnchor()`
if it has no Bar) + `floatingTooltip(<X />, axis.pxPerDay / 2)`, so the tooltip stays clear of the whole hovered day. The weekly Plan
projection is not on this axis. **Chart visibility**: the View bar's "Charts" chips show/hide each daily chart
(`DASH_CHARTS`; default on: Target vs. intake and Body weight), saved per browser in `localStorage`
`dashboard-charts` (`{id: bool}`; a chart missing from it uses its default, so a new chart only needs an entry in
`DASH_CHARTS` + `chartAvailability`). A chart with no data yet (no weigh-ins, intervals.icu not connected, no
HRV) has a disabled chip that says why. Order: Race Training panel, Plan projection (collapsible,
`localStorage` `rt-projection-open`), banners, stat cards, view bar, Target, gap, Body weight, rate, Fitness,
HRV, Daily breakdown.

**Dashboard "Sync now"** (`DashboardSyncBar`, rendered by `App` above `DashboardTab` so it shows even when the
dashboard is empty): `syncAll()` runs `fetchIntervals()`, `fetchStrava()` and `syncMacrosFirst()` concurrently
(full `rangeDays` window for training). Each source is skipped when not connected and reports its own error;
the bar shows each connected source's last-sync time, and lists unconnected ones with a link to Setup.

Setup and Log are each a vertical list of collapsible panels (`PanelList` in `app-source.jsx`) with a
text filter on top that matches panel titles, per-panel `keywords`, and the panel body's full text
(bodies stay mounted while collapsed, so drafts survive and search can see them). Open/closed state is a
per-browser preference in `localStorage` (`panels:setup`, `panels:log`), not the server store.
- Setup: Athlete profile, Training data (the "days of training data to pull" `rangeDays` selector +
  manual "Pull training data" button; `rangeDays` is saved in the server store under `training-range-days`,
  one of `TRAINING_RANGE_OPTIONS`, default `DEFAULT_TRAINING_RANGE_DAYS` 21, and loaded with the other store
  keys before `loaded` flips, so no startup pull runs with the default first), Import schedule (the `.json` plan drop zone that writes into
  `schedule_sources/`), Connected Apps (Strava, intervals.icu, MacrosFirst cards: connect, disconnect,
  last sync, MacrosFirst "Sync now" + push targets), Model tuning, Goal, App update.
- Log: manual macros, weight, CSV import. The stored nutrition / training / weight
  logs live behind the "Stored data…" button (a modal with one tab each). The training tab is
  read-only: every cached Strava + intervals.icu activity, with intervals.icu rows on Strava days dimmed
  (the model ignores them there). A kcal with `*` is a manual override (set from the Schedule calendar).
- Schedule: the calendar has two views (per-browser `localStorage` key `schedule-view`): **Month** (default;
  4-week grid from the start of this week; ‹ › page by whole grids, 4 weeks at a time (`monthOffset`), with the
  date range, how far it is from now, and a Today button; reopening Month returns to this week) and **Week** (one Sunday–Saturday week as a column of day rows, all as tall as
  the week's busiest day; sessions stack vertically with the matched actual beside each, like the grid; the list
  scrolls with the page; ‹ "Week of …" › navigation and a Today button; `weekOffset` is relative to this week).
  Both share the same day/chip rendering. With "Show expected/actual calories burned" on, Week view also puts
  each session's calories on its chip: `~N kcal` on a planned chip (the same `plannedSessionCost` the day's
  expected total sums, held per day in `costByPlanned`; `*` = personal Race Training rate) and `N kcal` on an
  actual chip. Month cells are too narrow, so they keep only the day total.
  The calendar is the editor. Hovering a day shows **+** (add a session or race there, in a
  pop-up `ScheduleEntryEditor`); hovering a planned chip shows a trash icon (confirm dialog); clicking a chip
  opens it for editing (the pop-up also has Delete, which is how phones delete — the chip trash is hidden
  under 700px, except in Week view). The full Races / Single / Recurring lists live behind "All sessions & races".
  The calendar's Add offers only Single session and Race: repeating sessions are added from the Designer
  (existing recurring entries can still be edited/deleted here).
  Clicking a **matched** actual chip (one paired with a planned session, auto or by hand; not an extra)
  opens `ActivityKcalOverrideEditor`: the workout's calories burned, one field per recording for a multi-part
  match, the device's figure, and up to two estimates, each with "Use this":
  - **Personal** (`rtActivityKcalEstimate`, Race Training Mode on with a calibration, ≥6 sessions of the type):
    the type's HR line (`sessionCost[type].fit`: intercept + slopePerHrPct · HR%) at the workout's own average
    HR ÷ that sport's max HR, when inside the fitted HR range ± 4%; ± from `fit.pred` (prediction SE of the
    line, so the typical cost at that HR, not the single workout); "still learning" above 10% relative SE.
    Outside the range or with no line: the rate of the zone the HR falls in. Strength: its single rate.
  - **Generic** (`hrKcalEstimate`, Keytel et al. 2005: avg HR, moving time, sex, age, weight logged that day).
  Time in zone / HR streams would not help: on a straight line, pricing every second sums to pricing the
  average. They'd only matter if the cost model became non-linear in HR.
  Feedback: an override taken from the personal line goes back into the next fit as a point on that line,
  which slightly overstates its precision; with dozens of sessions per type the effect is small.
  See "Manual calories per activity" below.
- Designer (`TrainingDesignerTab`): bulk editing of planned sessions. A stacked bar chart of weekly volume
  (hours per activity type, `ACTIVITY_COLORS`, Sun–Sat weeks, stored durations) over 8–52 weeks,
  source switchable between Planned and Actual (synced activities, read-only, from `getActivityLibrary`).
  Click a week to select it, shift-click to extend to a range, ctrl/⌘-click to add/drop single weeks (the
  selection is a list of date ranges, `sel.ranges`), or type From/To dates; refine by type
  (legend chips), zone, weekday, min/max duration and per-session checkboxes. Operations: scale + quantize
  durations (optional per-sport scale % on top of the overall one, shared `SportScaleFields` UI), copy the block forward (selected weeks pasted back to back, gaps closed; default start is the week
  after the block or next week, whichever is later; N times, scale %, +% per repeat, quantize, optionally
  replacing planned sessions in the target weeks — on by default when copying Actual; optional per-sport
  scale % on top of the overall scale, `typeScalePct`, and per-sport +% per repeat that replaces the overall one
  when filled in, `typeProgressPct`; weekdays kept), day limits (max hours per weekday, in total and per workout type, saved on the profile as
  `profile.designerDayLimits` = { weekday: { all: "1.5", Run: "1", ... } } — hours as typed; an older plain string per
  weekday is that day's total, read by `dayLimitsRawFor` / `getDayLimitsMin`; summarized by `fmtDayLimits`. Per-date
  overrides live in `profile.designerDateLimits` = { "YYYY-MM-DD": { all, Run, ..., note } }: a date listed there uses
  its own limits instead of its weekday's (all blank = no limits that day); new ones start from that weekday's limits.
  The Schedule calendar marks override days in the day header (lavender gauge icon + "≤ 30m" / "no limit", plus the
  note in Week view; tooltip has the full text; text hidden in narrow month cells; "limit override" in the legend
  only when any exist).
  `getDayLimitsMin` returns `{ weekly: { weekday: lim }, dates: { date: lim } }` (minutes) for `capDayDurations`. On a day
  over a limit, `capDayDurations` first scales each workout type over its own limit down to fit, then the whole day
  to fit its total, all sessions in a group by the same factor, rounded down — to the quantize step when that leaves
  something; only the sessions passed in count toward a day. Applied by Scale / quantize, Copy forward and the
  templates when their "cap" box is ticked (on by default, after scaling and quantizing), or from the Day limits tab
  to either the whole plan from today (every planned occurrence from today through the last dated session, at least
  12 weeks out, whatever the chart shows or selects — so limits can be applied after a plan is made) or the selected
  sessions), templates (below), shift (the selected sessions a week earlier/later as a group, `designerShift`: planned
  sessions in the destination dates outside the selection that pass the filters are overwritten; recurring
  occurrences split out as singles; moved singles are detached from their plan; the selection moves with them),
  add repeating sessions between two dates (expanded into single
  sessions — `expandRepeatingToSingles`), delete. One-level Undo, only while the schedule is still exactly the
  result of that operation. A single-week selection renders `ScheduleTab` embedded (`embedWeekStart`,
  `highlightKeys`) below. Pure helpers (`expandPlannedOccurrences`, `designerAdjust` — its fn gets `(durationMin, occ)`, `designerDelete`,
  `designerCopyPlan`, `designerCopy`, `designerShift`, `capDayDurations`, `finishPlan`, `periodizedWeeks`,
  `baseCycleOrder`, `baseCycleWeeks`, `raceBuildPlan`) sit next to
  `getRaces`. Copy forward and templates share one pipeline: a generator builds a dated plan
  (`[{ occ, date, durationMin, rep, phase }]`), `finishPlan` quantizes it and caps it at the day limits (flagging
  `capped`), and `designerCopy` pastes it (optionally replacing planned sessions in the range).
  Templates tab (`TemplatesPanel`, registry `DESIGNER_TEMPLATES`: `{ id, label, blurb, weeks: "one" | "many",
  Component, props }`; each Component gets `base` = the selected occurrences and `baseWeeks` = the selected weeks
  in order, plus schedule/races/ws/dayLimits/commit, and shares `PlanFinishFields` and `PlanPreviewChart`). Both
  current templates are `RaceBuildTemplate` (`mode`), building from a start week to a chosen race: lead-in weeks
  (whatever doesn't fill a whole cycle), the cycles, a 2-week **peak block** (a recovery week, then the peak week),
  then an N-week taper (default 3, the last being race week; nothing placed on or after race day). The peak block
  breaks the N-week sequence: the last cycle stops after its build weeks (its trailing recovery weeks — `tail` /
  `frame.truncate` in `raceBuildFrame` — are dropped, and its block `span` is shorter), so the peak always follows
  exactly one recovery week, never two. The peak-block weeks are flagged `peakBlock` and are not in any block. Layouts come from `periodizedWeeks` / `baseCycleWeeks`
  (shared frame `raceBuildFrame`; each laid-out week names its base week, `src`), durations from `raceBuildPlan`.
  Every session grows +%/cycle (per-sport override available); the taper steps linearly from the peak to a
  race-week %. Default quantize 5 min.
  - `mode: "week"` ("Base week → build cycles → peak → taper", one base week): X:Y cycles (default 3 build :
    1 recovery); the ticked "builds within a cycle" sessions (default: the longest Run, Ride and Swim) also grow
    +%/build week; recovery weeks are a % of their cycle's level; the peak block's recovery week is Recovery % of
    the last cycle's level; the peak is a % of what the next build would be; lead-in weeks are the base week unscaled.
  - `mode: "cycle"` ("Base cycle → repeat & grow → peak → taper", any number of weeks): the selected weeks are a
    hand-designed cycle, repeated and grown each time round (its own build/recovery shape is kept). Its recovery
    weeks are marked by clicking the base-week chips (auto: any week under 80% of the biggest); `baseCycleOrder`
    rotates the selected order so the cycle ends on a recovery week (R B B B runs B B B R), so the last full cycle
    before the peak ends with its recovery. Lead-in weeks are the cycle's last weeks in that order, unscaled. The
    peak block's recovery week is the cycle's last recovery week at the last cycle's level (no recovery week marked:
    the "Peak from" week at Recovery %, a field shown only then); the peak and taper are built from one base week
    ("Peak from", default the biggest build week) at Peak % of the next cycle's level.
  **Template blocks** (the N-week blocks as semantic groups). Every session a race-build template writes carries
  `block: { plan, phase, slot, q }` (`blockTagFor`): `plan` = one id per build, `slot` = the base session it was built
  from (the same slot in every week built from it), `q` = the build's quantize step; sessions in the repeating blocks
  also get `n` (block number; -1 = the partial lead-in block of a base-cycle build), `pos` (week within the block),
  `len` (N) and `span` ([first, last] pos that block has). Week-mode lead-in weeks, the peak and the taper have no `n`.
  The tag survives designer operations and calendar edits (`ScheduleTab.saveEditor` keeps it); Copy forward copies
  don't get one. `blockWeekMap` (week → block week, by majority of its tagged sessions) drives the chart tooltip
  ("Block 2 · week 3 of 4") and, for a single-week selection, a line in the Selection card with "Select whole block".
  **Pushing an edit to the other blocks**: every designer edit (operations via `commit`, and the embedded week's
  add/edit/delete) notes the schedule it started from; an effect runs `findBlockEdit(before, now)` and, when the change
  lands in the weeks of one block of a plan, a sticky bar offers "Update other blocks…" (further edits to the same
  block keep the first starting point; editing it back, undo, or an edit in another block clears it). The dialog lists
  the plan's other blocks that have those weeks (past ones unticked; All / Later blocks only / None), each with its
  hours before → after, and a cap-at-day-limits box. `propagateBlockEdit` then, per touched week, replaces the target
  block's tagged sessions in that week with a copy of the edited week (same weekdays, sport, zone, notes, start time,
  brick links, fueling) at the target's level: a session whose slot the target has gets the target's duration × the
  change made here (unchanged stays exactly as it was, and keeps its id); a new one is scaled by the target's / source's
  minutes of that sport in that week before (else the week's, else the block's), quantized to `q`; then the day cap.
  Untagged sessions in target weeks are left alone. New sessions in the edited block get a fresh slot. One commit,
  undoable.
  Rules: races are never selected, edited, copied
  or deleted; a changed day of a recurring series is split out as a single (series gets a `skipDates` entry);
  an edited plan-imported single loses `source` (kept as `editedFrom`) so a re-import doesn't undo it — the
  importer then skips that date via `covered_by_existing`.
- Sports (`ACTIVITY_TYPES`): Run, Ride, Swim, Strength, Other. Rowing was removed: synced rowing maps to Other,
  and stored entries with an unknown type (old "Row") are read as Other (`normalizeActivityType`; rewritten on
  the next schedule save).
- Week start: `profile.weekStart` (0 = Sunday, default; 1 = Monday), toggled in the Schedule calendar header
  and the Designer header (`WeekStartToggle`). `weekStartKey(key, ws)` / `weekdayOrder(ws)`; drives the month
  grid, Week view, designer weeks and the weekday button order. Changing it clears the designer selection.
- Chart tooltips go through `floatingTooltip(<X />)` (`FloatingTooltip`): rendered in a portal on
  `document.body`, fixed-positioned beside the hovered point and kept inside the viewport, so the charts'
  horizontal scroll boxes (`overflowY: hidden`) and cards never clip them (the Target stack-up is taller
  than its chart). Wrap any new `<Tooltip content>` the same way. Optional second argument `clearance` (px):
  extra room kept on each side of the hovered point (the dashboard passes half a day's width).
- Pop-outs (`Modal`) are capped at the viewport height: title and sub-tabs (`toolbar` prop) stay fixed and
  only the body scrolls (table headers are sticky inside it).
  Deleting one occurrence of a recurring session ("Skip this day only") adds the date to the entry's
  `skipDates`, honoured by `getScheduledSessionsForDate` and by `schedule_sync.covered_by_existing`.

## Data model — things that aren't obvious from a schema alone

### Manual calories per activity (`activity-kcal-overrides`)
`{ "strava-123": 640, "intervals-i456": 410 }`, written only through `POST /api/activity/kcal-override`
(`{activityKey, kcal}`; `kcal: null` clears) from the Schedule calendar's matched chips. An override replaces
the device's figure **everywhere**, in both models: `getActivityLibrary` (calendar, learned matched rates,
`stackOnActuals` pairing, designer), `dailyRows` (`effectiveActivityKcal`, Strava and intervals.icu),
Race Training's fit (`race_training._record`, `fit_empirical_relation`) and the expenditure audit. Saving a
field blank or equal to the device's figure clears it. An overridden activity stays in the library even at
0 kcal so it can be reset. Loaded at startup with the other store keys.

### Nutrition is dual-source, not a flat value
Each date in the `nutrition-log` store key is `{ manual: {...} | null, macrosfirst: {...} | null }`.
**`macrosfirst` always wins** when both exist for the same date — manual entries are a
fallback that's preserved, never silently overwritten. Legacy flat-shaped entries (from
before this existed) are treated as `manual` on read. Helpers: `effectiveNutritionEntry()` /
`normalizeNutritionEntry()` in JS, `normalize_nutrition_entry()` mirrored in Python for the
auto-sync job. If you touch nutrition data anywhere, go through these — don't read/write the
date's value directly as if it were flat.

### Training-data source priority, per day
Strava (actual) → intervals.icu (actual, fallback) → scheduled/planned session (estimate,
only if neither actual source has anything) → confirmed rest day (a real zero, not a gap).
Exception: planned sessions flagged `stackOnActuals` (below) are added on top of synced ones until matched.
A day is only flagged "missing" if genuinely none of these apply.

### Planned sessions stacked on synced ones (`stackOnActuals`)
A non-race schedule entry may carry `stackOnActuals: true` (editor checkbox "Count it before it's synced, on top of
the day's other workouts", off by default; kept by designer copies/splits and `expandRepeatingToSingles`). On a day
whose training source is Strava/intervals.icu, today or later, `dailyRows` pairs the day's planned items with its
synced activities using the calendar's own `matchDayActivities` (same manual match overrides, activities from
`getActivityLibrary`), and every flagged session left unmatched adds its estimate (`plannedSessionCost`, so personal
Race Training rates where accurate) plus EPOC, duration and intensity to the day. Past days never stack (an unmatched
session there just didn't happen); once the activity syncs or is matched by hand, the real one replaces the estimate.
Rows carry `stackedKcal` / `stackedSessions`; the Target stack-up tooltip shows it as "Planned, not synced yet"
(`targetStack.stacked`, with `exercise` = synced only), the dashboard's training-source dot gets a cyan ring and says
what's still planned, the Race Training fueling table includes those sessions, and calendar chips show a small +.

### HRV & resting heart rate (`recovery-log`)
`{ "YYYY-MM-DD": { hrv?: ms, restingHr?: bpm } }`, entered in Log → "Log HRV & resting heart rate"
(`RecoveryEntryCard`) and edited in Stored data → "HRV & resting HR" (`RecoveryLogTable`). Written only through
`POST /api/recovery/day?date=` (`{hrv, restingHr}`: a number sets the field, null clears it, a day left with neither
is removed; `clean_recovery_entry` checks HRV 1–300 ms, resting HR 20–150 bpm) and `/api/recovery/day/delete`.
Dashboard `RecoveryCard` (shown once any reading exists): one chart each for HRV and resting HR, daily readings
as dots (filled = logged here, hollow = intervals.icu's `hrv` / `restingHR`, used only on days with no manual
value for that field) plus a trailing 7-calendar-day average (≥ 2 readings). On the dashboard's shared timeline.
Not used by the energy model. Tests: `test_recovery_log.py` (real Handler, throwaway data dir).

### Weight auto-populates from history
`weightLog` is keyed by date. On every app load, `profile.weightKg` is overwritten with the
*most recent* `weightLog` entry if one exists (this is intentional — Setup's weight field is
meant to always reflect "current," not a stale one-time value). Height and age have no such
history and just persist as entered.

## Core model (all computed in the `dailyRows` `useMemo` — the heart of the app)

- **BMR**: Mifflin-St Jeor, using *that day's* weight (from `weightLog`, falling back to
  `profile.weightKg`).
- **Demand** = BMR × NEAT factor (`profile.neatFactor`, default 1.15) + exercise kcal + EPOC
  (afterburn, 5–12% of session kcal scaled by intensity) + fatigue buffer (+5% BMR if
  TSB < −10 and `profile.fatigueBuffer` enabled).
- **Target** = Demand + goal adjustment + trend-calibration correction + pre-load
  borrow/repay (all below).
- **Goal**: maintain / build / lose (`profile.goal`), adjustable rate
  (`profile.buildRatePct` default 0.25%/wk, `profile.loseRatePct` default 0.5%/wk), converted
  to kcal via the ~7700 kcal/kg tissue approximation.
- **Trend calibration** (`profile.trendCalibration`, default on): linear regression over
  `weightLog` vs. the goal's target rate; the gap becomes a daily kcal correction, clamped
  asymmetrically: up to +400 kcal when behind the goal's rate, but only −`profile.trendMaxDeficitKcal`
  (default 100, 0–400, Setup → Goal) when gaining faster than it (a slow pull back down, not a hard cut), applied once ≥8 data points spanning ≥10 days exist. `computeTrendCorrection()`.
- **Weight-change rate plot** (Dashboard, under Body weight): each row's `actualRateKgWk` (the same
  window regression as the trend correction, computed even when trend calibration is off) vs `goalRateKgWk`
  (that day's goal rate). The actual line stops at today; the goal line runs through the forward days.
- **Fixed per-day target window** (`profile.targetWindowDays`, default 21, 14–60, tunable in
  the Goal card): each day's target only looks at the weigh-ins in the N days *before* that
  day (`targetAnchorKey()` — future days anchor at tomorrow, i.e. everything logged through
  today), never "the last N days from now". That window drives the day's trend correction
  (using that day's own goal) and, for maintain, the BMR weight (window average). Days with
  no weigh-in use the last weigh-in on or before them, not `profile.weightKg`. The pre-load
  carry-forward loop starts N days before the first visible row (warm-up rows are dropped),
  so the oldest visible day still gets its repayment. Net effect: a past day's target never
  moves as new data arrives or as the visible range (`rangeDays`) scrolls forward.
- **Fueling targets**:
  - Carbs: IOC/Burke tier (rest/moderate/endurance/extreme, by session duration), blended
    within the tier's g/kg range by today's training intensity.
  - Protein: flat, adjustable g/kg/day (`profile.proteinGPerKg`, default 1.0) — **not**
    tier-scaled (this was deliberately simplified from an earlier ISSN-tier-based version).
  - Fat: whatever's left of Target after carb+protein calories, floored at 20% of Target so
    it can't get squeezed toward zero. On race carb-loading days that floor drops to
    `profile.carbLoadFatFloorPct` (default 10%) and the flat `minFatG` doesn't apply — carbs
    are meant to displace fat there, not stack on top of it.
  - **Recreational carb targets** (`profile.carbProfile: "recreational"`, Setup → Model tuning →
    Carb targets; default `"athlete"` = everything above; ignored while Race Training Mode is on,
    `isRecreationalCarbs`). For lighter trainers, where the athlete tiers inflate Target. Carbs come
    from `RECREATIONAL_CARB_ANCHORS`, a piecewise-linear g/kg on intensity-weighted minutes
    (`recreationalLoadMin`: minutes × IF / 0.65, so Zone 2 = 1×), stepping 0.25–0.5 g/kg per 15 min
    at the low end: 3.0 rest, 3.5 at 30 min, 4.5 at 60, 5.5 at 90, up to 10 at 6 h. On an ordinary
    day carbs are trimmed to the room protein and the 20% fat floor leave inside `carbDrivenTarget`,
    never below `RECREATIONAL_MIN_CARB_G_PER_KG` (3); only below that does the macro floor lift
    Target. Pre-load only before ≥90 min sessions (`isPreloadWorthy(s, true)`), to the session's own
    curve value, and with just the 20% fat floor (no `minFatG`). Race carb-loading is unchanged.
    Rows' `fuelTier` and the fueling reference panel use `RECREATIONAL_TIERS` (display bands only).
    Switching the setting reprices past days too (it isn't dated like `goalHistory`).
- **Pre-loading**: if *tomorrow* has a scheduled session ≥90 min or Zone 4+, today's carb
  target escalates to tomorrow's (higher) tier. The resulting extra carb calories get funded
  per `profile.preloadBorrowRatio` (default 1.0 = fully borrowed): 0% shrinks today's fat to
  make room (Target unchanged); 100% actually raises today's Target and debits the identical
  amount from tomorrow's Target (net zero across the two days — verified by test, not just
  reasoned about). Implemented as a single chronological pass through the day list with a
  carry-forward "amount owed to the next day" variable — don't refactor this into computing
  days independently/out of order, the carry-forward is load-bearing.
- **Training schedule**: recurring entries (`activityType`, 1–5 intensity zone → MET lookup
  table, `durationMin`, `daysOfWeek`, date range). Used to (a) estimate kcal for
  future/unsynced days (MET × weight × hours) and (b) drive pre-loading. Dashboard projects
  `FORWARD_DAYS` (4) days beyond today.
- **Single (non-recurring) sessions**: a third `schedule` entry kind (`kind: "single"` — one
  `date` instead of `daysOfWeek`/`startDate`/`endDate`), for a one-off session that doesn't
  repeat. Feeds the same `getScheduledSessionsForDate` lookup as recurring entries (matches on
  exact date instead of weekday), but is kept in its own "Single sessions" list in
  `ScheduleTab` — it deliberately never appears under "Recurring sessions", which used to be
  faked by giving a recurring entry `startDate === endDate` (the `road_to_placid` sync script
  did exactly that before it was switched to emit real `kind: "single"` entries).
- **Races**: races are a third `schedule` entry kind (`kind: "race"` — a single
  `raceDate` instead of a weekly recurrence) rather than a separate store key, so
  carb-load math can look at the same array as recurring sessions. There is **no automatic taper**
  (an earlier auto-taper scaled sessions in a `taperDays` window at read time; it was removed — a taper is
  planned explicitly as shorter sessions, e.g. by the Designer's periodized template, so what's stored is what's
  shown and costed). Old race entries may still carry `taperDays`; it's ignored. The final `carbLoadDays` (per race, 0 = off; `CARB_LOAD_DAYS` = 3 if unset) before a race
  ≥`CARB_LOAD_MIN_DURATION` (90 min) pin carb targets to the top tier's top end regardless of
  that day's own (usually tapered) training, and — unlike ordinary pre-loading — that surplus is *not*
  funded by debiting a later day; it's a deliberate short-term glycogen-loading overshoot, not
  a swap. See `getCarbLoadState` in
  `app-source.jsx`.

## Expenditure audit (Setup → Model tuning → "Estimate NEAT + EPOC from my data")

`src/python/expenditure_audit.py` (stdlib, CLI + `GET /api/expenditure/audit?days=56`, read-only) measures
what the athlete burns outside logged workouts instead of assuming it:
observed TDEE = mean logged intake − 7700 × (RTS-smoothed trend-weight change) / days; non-exercise =
TDEE − device workout kcal (counted exactly like the standard (non-Race-Training) `dailyRows` path: manual
override → Strava `calories` → kJ fallback, else intervals.icu). That non-exercise figure (BMR + TEF + NEAT + EPOC + logging bias) is compared
with the app's `baseline + EPOC + fatigue buffer`, and the suggested `neatFactor` / `neatOffset` is the one
that closes the gap with EPOC sensitivity and the fatigue buffer left as they are. Uncertainty = smoother level
SD at both ends + a ±0.25 kg water/glycogen floor + 600 kcal per unlogged day. Also reports rolling 14-day
windows, a load-response slope (non-exercise kcal per +100 kcal/day of training, across non-overlapping
windows; tests EPOC vs NEAT compensation) and a wide-prior Kalman split (`race_training.fit_energy_balance`).
All numbers are *effective* (absorb under-logging and device bias), deliberately. The NEAT slider now goes to 1.8×,
since measured values above 1.4× are common for athletes once food thermogenesis is counted.

## Race Training Mode (`profile.raceTrainingMode`, Setup → Goal)

Replaced IronMan mode (December 2026). A layer on top of the core model that *learns* the athlete's
own numbers from logged activities, food and weigh-ins, and uses each one only once it's accurate.
**Off = byte-for-byte the standard behavior.** Verified by rendering Dashboard / Schedule / Log against
`main`'s compiled app.js with the same store: identical text and identical API requests. Everything is
gated on `rtModel(profile, rtCal)` (null with the mode off), and the calibration is only
fetched while the mode is on. (Manual activity calories are not part of the mode: they apply with it off too.)

**Migration from IronMan mode.** `migrateIronmanProfile()` maps `ironmanMode` → `raceTrainingMode`,
`imGutCarbGPerH` → `rtGutCarbGPerH`, `imLightDayMaxKcal` → `rtLightDayMaxKcal` on load (old keys dropped
on the next profile save); the server's `race_training.mode_enabled()` also honors the old flag. The
old `ironman-calibration` key is ignored and deleted on the first new fit (calibration `version` 2).
Endpoints moved to `/api/race-training/*`; `ironman_calibrate.py` became `race_training.py`.

**The models** (`race_training.py` → store key `race-training-calibration`, written via `update_store`;
the fit runs on a snapshot *outside* the lock, only the single-key write is locked):
- *Session cost per activity type × HR zone*: kcal per moving hour for Run, Ride, Swim, Strength, Other
  (the app's `ACTIVITY_TYPES`, `map_activity_type` mirrors `mapToActivityType`). Activities: Strava cache
  (`activity-kcal-overrides` win; ride calories off by >20–25% from `kilojoules` × the athlete's median
  ratio are re-derived from kJ), intervals.icu for dates Strava has nothing for, and a Strava activity
  without HR borrows it from the matching intervals.icu session (same sport, moving time within 10%).
  Intensity = average HR ÷ that sport's max HR; zones are the 5-zone %HRmax model (<60, 60–70, 70–80,
  80–90, 90+; the schedule editor's `ZONES` labels now say the same). Max HR per sport
  (`estimate_max_hr`): `profile.hrMaxBpm` (Setup → Goal) > intervals.icu `athlete_max_hr` > 95th
  percentile of the sport's session peaks (≥5, last year) > another sport scaled by `SPORT_HR_FACTOR` >
  208 − 0.7·age. Per type: recency-weighted (half-life 120 d, × hours) linear fit kcal/h = a + b·HR%,
  evaluated at each zone's reference HR (55/65/75/85/93%) and combined inverse-variance with the mean of
  sessions whose average HR fell in that zone; never cheaper at a higher zone. Strength: one rate.
  Every cell has an SE and **`ready`** = ≥6 sessions of that type, not an extrapolation (≥3 sessions in
  the zone, or the reference HR within the observed range ± 4%), relative SE ≤ 10% (≤ 14% to *stay*
  ready — hysteresis against the previous calibration). No HR data → no zone model → not ready.
- *Energy balance (NEAT + EPOC)*: 1-D Kalman filter on tissue weight over the last 120 days of weigh-ins,
  `w += (intake − E)/7700`, `E = neat·BMR(w) + k·sessionKcal`, weigh-ins as measurements (variance inflated
  the morning after a >2,000 kcal day or a big carb swing). `neat`, `k` from a grid posterior with a Gaussian
  prior on the current profile (neatFactor (+0.05 if the fatigue buffer is on), 1 + 0.08·epocSensitivity).
  Reported as burns too: `neatKcalPerDay`, `epocPct` (= k − 1, net of device bias), each ± SD. The total is
  well identified; the split leans on the prior unless training load varies (`shrinkage`, `corrNeatScale`).
  **Ready** (`energy_balance_readiness`): ≥10 weigh-ins spanning ≥21 days, ≥80% of days food-logged, and the
  daily expenditure SD ≤ 150 kcal (≤ 200 to stay). `status.active` = that; `activeSince`, `changedOn`.
- *Empirical*: weekly intake, corrected by the smoothed weight slope, vs hours / device kcal / CTL (OLS).
- `history`: one entry per fit date (maintenance, NEAT, EPOC %, per-type zone rates, ready cells), last 90.
- `inputHash` (`input_fingerprint`): hash of everything the fit reads (profile fields, weights, intake,
  activity ids/kcal/HR, overrides).

**Staying current.** `race_training_auto_loop` (server thread) checks every 5 min while the mode is on and
re-fits when there's no v2 calibration, the athlete's date changed (recency weights and the window move),
or `inputHash` changed (any device, the nightly MacrosFirst sync). The dashboard's Sync and the Setup /
dashboard "Re-fit now" buttons re-fit immediately; turning the mode on with no calibration fits at once.
"Today" is the browser's date (`tzOffsetMin` in the POST body, saved at `race-training-tz-offset`).

**Heart rate from Strava.** New Strava fetches store `average_heartrate` / `max_heartrate` (from the summary,
no extra calls). Activities cached before that are backfilled by `backfill_strava_heart_rate()` at each
fit: their date range is re-listed from `/athlete/activities` (100 a request) and merged into the disk
cache; activities Strava returns without HR get `None` so they aren't asked about again. Because the
browser writes the store's `strava-cache` from its in-memory copy, the fit tops the snapshot up from the
disk cache (`merge_strava_hr`) and writes the merge back, and the browser copies HR into its in-memory
activities by id after each re-fit (never replacing them).

**In `dailyRows`:**
- Planned sessions (and race-day estimates) use the personal kcal/h of their type + zone when that cell is
  `ready` (`rtPlannedSessionKcal`); otherwise the standard `estimatePlannedKcal`. A `sourceActivity` still wins.
  `plannedSessionCost(session, min, kg, matchedRates, rt)` is the one entry point for this, used by `dailyRows`,
  the fueling table and the Schedule calendar's daily "expected" kcal (ScheduleTab / the Designer's embedded week
  get `rtCal`; the day tooltip says how many sessions used personal rates). With the mode on, the session editor's
  zone picker shows kcal/h per zone for the chosen sport as planned sessions are costed (`zoneBurnRates`; bold =
  personal, `*` = standard) and the session's estimate.
- While `rtActive` (= `status.active`): demand =
  `neat·BMR + k·sessionKcal` (the EPOC column shows `(k−1)·sessionKcal`, fatigue buffer 0, both inside the
  fit); the **training-day floor** — on any day with session kcal, `carbDrivenTarget = max(…, demand)`, except
  a light training day (≤ `profile.rtLightDayMaxKcal`, default 500, never a pre-/race-loading day;
  `rtLightTrainingDay`) where it's `demand + min(0, trendCorrection)`. The rolloverCapped bookkeeping sees the
  same floor. `rtGoalFloorSummary` (`rtStatus.goalFloor`) explains a masked goal in the Goal card
  (`RtGoalFloorNote`) and on the panel's "Today:" line. **Carbs** = max(IOC/Burke tier, day-load
  periodization `RT_CARB_LOAD_ANCHORS`); on pre-load/race-load days that's the floor under the bump.
- Whenever the mode is on (learning or active): `rtFueling` — **fueling minimums by effort shape**.
  `rtDayEfforts` groups a planned day's sessions into efforts (a brick chain via `followsId` is one effort);
  `rtEffortShape` → recovery / steady / long / intensity / raceSpecific / strength from total duration,
  duration-weighted zone and sport. Each shape (`RT_EFFORT_SHAPES`) has a pre-session carb range (g/kg,
  1–4 h before), in-session carbs (`rtInSessionFuel`: 30 → 60 → 75 g/h by duration, up to the gut ceiling
  `profile.rtGutCarbGPerH` (default 90) for long/race-specific ≥3 h; runs ≤ 75 g/h; none for swims/strength
  or < 60 min) with fluid/sodium, and post-session carb + protein (g/kg). A plan session's `fuel` wins field
  by field. Each effort also shows its kcal (personal or standard, `*`) and estimated carb burn (kcal/h ×
  `RT_CARB_SHARE_BY_ZONE`). `rtKeySessions` (`key`, Z4+, ≥120 min) drive the recovery prompt.
- Rows: `rtMode`, `rtCarbGPerKg`, `rtFloorKcal`, `rtFloorApplied`, `rtGoalKcal`/`rtTrendKcal` (active only);
  `rtFueling`, `rtPlannedPersonal`/`rtPlannedTotal`, `rtKeySessions` (mode on).
- `rtStatus` memo → `RaceTrainingPanel` (Dashboard): badge PERSONALIZED / LEARNING · STANDARD MODEL; while
  learning, `RtReadiness` (requirements checklist + progress, which cost cells are in use); while active,
  7-day intake vs personal demand (warn below −300 kcal/d), forward Kalman weight trend (`rtWeightTrend`,
  warn when falling faster than 0.3%/wk), remaining kcal/carbs/protein today; both: the fueling table.
- `RtBurnRateTable` (type × zone kcal/h; not-ready cells show the learned value with `*`) appears in Setup → Goal
  and behind a "Show your burn rates" toggle on the Dashboard panel (`RtBurnRatesToggle`, open state in
  `localStorage` `rt-burn-rates-open`).
- Setup → Goal → `RaceTrainingSettings`: toggle, status, readiness, NEAT/EPOC/maintenance ± SD, the
  type × zone kcal/h table (bold = in use, `*` = learning, hover for the reason), max HR per sport and its
  source, recent re-fits, notes, max HR override, gut ceiling, light-day threshold. Model tuning's
  "Apply" for the expenditure audit is hidden only while the mode is *active*.

**Whole-plan projection**: `GET /api/race-training/projection` follows the live `training-schedule`
store key (what the Schedule tab and Training designer edit), not the plan files.
`race_training.live_plan_weeks()` expands it into Monday-start plan-shaped weeks, mirroring
`getScheduledSessionsForDate` (singles, recurring `daysOfWeek`/date range/`skipDates`), durations as
stored; race entries drop their day from the averages; "Other" sessions are
costed like any other type. Every week from the start through the last week holding a live session comes
from the schedule (an empty week in that span is a rest week, not a gap). Weeks after that fall back to the
plan-shaped `configs/schedule_sources/*.json` files (newest by mtime wins a week), tagged `source: <file>` and
dimmed in the UI; with no plan week either, the week is left out. This fallback exists because
schedule_sync only imports ~8 weeks of a plan. The current week averages only today onward. `project_plan`
uses personal NEAT/EPOC, the training-day floor and day-load carbs only when `status.active` (else profile
NEAT, ~8% EPOC, IOC carbs), and a personal session cost only where that cell is ready (else the MET table);
each week reports `model` and `personalizedSessionShare`. The endpoint returns per-week mean
demand/target/carbs/fat and the peak day, plus `active`, `liveThrough` and `fallbackSources`. It is
read-only and fits on the fly if no calibration is saved yet. Rendered by `RaceTrainingProjection`.

**Plan import additions** (`schedule_sync.py`): a session's own `zone` (int 1–5) wins over
`classify_zone`. An optional `fuel` ({carbGPerH, fluidMlPerH, sodiumMgPerH}) and `key: true` are carried
onto the single-session entry. Plan races are reconciled with existing race entries: a race whose name
matches an existing entry's `notes` (case-insensitive) on a different date *moves* that entry (id,
carbLoadDays and anything else hand-tuned kept) instead of adding a duplicate. An entry already sitting on another of
the plan's race dates is never moved.

## Coach (top tab "Coach", `coach.py`)

Looks at training history and makes coach-like calls, tuned by a **stance** (`profile.coachStance`:
conservative / balanced / aggressive, chips at the top of the tab; `STANCE_PARAMS` holds every threshold per
stance). Two layers over one digest (`build_digest`):

- **Digest**: sessions from `rt.extract_activities` (same Strava-first / intervals.icu-fallback selection as the
  energy model) with HR zone (avg HR ÷ the sport's max HR, `rt.estimate_max_hr`), minutes per zone
  (intervals.icu's `icu_hr_zone_times` when the session has a twin there, else all minutes in the avg-HR zone),
  load = minutes × zone (Edwards TRIMP; no HR = Zone 2), distance / speed / power. 12 Monday weeks; CTL/ATL/TSB
  and HRV / resting HR (manual `recovery-log` wins per field) from `fitness_by_date` + the store's wellness;
  HRV / RHR 7-day mean vs days 8–60 (mean, SD, z); smoothed weight rate (`rt.weight_trend`) vs the goal rate;
  nutrition over 14/28 days (g/kg, long-day carbs, estimated energy availability with lean mass assumed from
  sex, and intake vs the app's own targets, which the browser sends with each review because they're computed
  client-side in `dailyRows`); plan compliance (21 days) and the planned ramp; upcoming races; per-sport
  performance evidence; past answers.
- **Rules** (`rules_review`, free, live on every load of the tab): ramp, form, acute:chronic, monotony, HRV/RHR,
  weight vs goal, protein / long-day carbs / energy availability, grey-zone intensity, compliance, planned ramp,
  long-day specificity and missing disciplines for the target race, taper, goal feasibility. Verdict
  push / on_track / hold / back_off. Asks for a goal time for each upcoming race without one.
- **AI coach** (`run_agent`, optional): Messages API manual tool loop, **raw HTTP via urllib** (the app is
  stdlib-only, so no SDK). Model `claude-opus-5-5`, adaptive thinking, effort `high` (config.json
  `coach_model` / `coach_effort`), top-level `cache_control` (the loop re-sends the same prefix),
  `fallbacks: "default"` + beta `server-side-fallback-2026-07-01` (a refusal re-runs on a fallback model). Gets
  the digest + the rule findings; read-only tools `get_weekly_summary`, `get_activities`, `get_daily_series`,
  `get_planned_sessions`; finishes by calling `submit_review` (validated; an invalid one goes back as an
  `is_error` result; refusals / max_tokens / no submission → `CoachError`). Assistant content (thinking blocks
  included) is appended unchanged. Key: the `anthropic` connector (pasted key, checked with `GET /v1/models`).
  A review sends a summary of personal data to the Anthropic API; the tab says so; nothing is sent unasked.
- **Prompt export** (`coach_export.py`, "Export prompt" on the tab, `POST /api/coach/export` `{stance, days, targets,
  tzOffsetMin}` → `{text, filename, days, approxTokens}`): the digest and rule findings as one Markdown prompt for an
  agent outside the app, for coaching without API tokens. The app sends it nowhere and saves nothing. That agent has
  no tools and no `submit_review` schema, so the prompt lists the last 14 / 28 / 42 days session by session and day by
  day plus 28 days of planned sessions, gives the HR zones in bpm, and spells out how specific each adjustment must
  be (structure, targets, fueling, reason, day-of fallback). Pipe tables with empty columns dropped, not JSON, to
  keep it short. A new digest field meant for coaching has to be added to a section there too. CLI:
  `python3 src/python/coach_export.py --store app_store.json [--days 14]`.
- **Setting suggestions**: rules and Claude both go through `validate_suggestion`: whitelisted keys only
  (`coach.SETTINGS`: protein, carb profile, gut ceiling, pre-load, fat floors, NEAT/EPOC, fatigue buffer, goal
  rates, trend pull-down, Race Training Mode; `RACE_SETTINGS`: a race's `carbLoadDays`), clamped to the Setup
  slider's range and step, dropped if unchanged. The goal itself (maintain/build/lose) is never suggested as a
  setting. Applied only by clicking Apply (goal rates via `recordGoalHistory`); Dismiss is per browser
  (`localStorage` `coach-dismissed`).
- **Schedule changes** (`scheduleChanges` on a review): concrete edits to planned sessions from today through
  `SCHEDULE_HORIZON_DAYS` (28): `modify` (duration / zone / sport / notes), `move`, `remove`, `add`. A session is
  named by `ref` = `<entry id>@<date>` (the browser's `plannedOccurrence` key; in the digest's `plan.next14d` and
  `get_planned_sessions`). Rules propose some (back off → next 3 days' Z4+ sessions become Z2, 30% shorter; the
  coming week ramping past the stance's limit → the longest sessions trimmed, ≤ 30% each; a target-race
  discipline missing for 3 weeks in build/peak → one 45-min Z2 session on the coming week's lightest day); Claude
  proposes its own. Both go through `validate_schedule_change` (window, the session must exist, never a race or
  onto a race day, durations 10–600 min in 5-min steps, zone 1–5, a real change; one change per session, at most
  12), which stores the session `before` and `after`. The browser applies them with the Designer's helpers
  (`applyCoachScheduleChange`: a recurring date is split out as a single, plan singles are detached) only if the
  session still matches `before`; Apply / Apply all / Dismiss (`coach-dismissed`) and one-level Undo while the
  schedule is still what the apply left. Coach writes are tagged `source=coach` in the schedule history (below),
  so the plan before them can always be restored. **Auto mode** (`profile.coachScheduleMode: "auto"`, checkbox on the tab,
  `coachScheduleAutoSince`): a new AI review made after it was switched on is applied as it arrives, once per
  review per browser, with the same Undo. Applied keys go to `coach-schedule-applied`
  (`POST /api/coach/schedule-applied {keys, reviewId[, undo]}`), so no device applies or offers them again. Day
  limits (`designerDayLimits`) are not enforced on coach changes.
- **The block** (`block_view`, digest `block`; the tab's "The block to <race>" table): every week (the athlete's
  `profile.weekStart`, like every coach week) from this one to the target race's week (12 weeks without a race, 40
  max): planned minutes (`liveMin` = what's on the schedule from today on; this week adds `doneMin` from the
  activities), sport split, Z4+ minutes, longest day, key sessions, and where the week comes from. Past the
  schedule's last session, plan-file weeks fill in (`plans` = `load_schedule_source_plans()`, newest file wins a
  week; `source: "plan file"`, drawn faded, never edited). Shape: peak week (biggest before race week), recovery
  weeks (< 80% of the bigger neighbour), taper (weeks after the peak within 4 weeks of the race; the peak is picked from
  the weeks ahead, not this partly-done one), the recent 4-week average,
  the per-week ramp it implies to reach the peak, and the longest build streak. `block_findings` (per stance:
  `block_ramp_pct`, `max_build_weeks`, taper length by race duration `taper_weeks_wanted`, `taper_first_pct`,
  `race_week_pct`) flags a steep climb, too many build weeks in a row, a peak too close to the race or far too early (a
  plan that doesn't build toward race day), a missing or shallow taper and empty weeks, and proposes block changes.
- **Block changes** (`blockChanges`, proposed only, never auto-applied): high-level, repeatable changes over ranges
  of weeks: `scale_weeks` (pct, optional sports/zones), `cap_ramp` (each week ≤ recent × (1 + rate)^n),
  `recovery_weeks` (every Nth week to pct of the weeks before it), `taper` (start week → race week, linear from
  firstPct to raceWeekPct of the peak), `shift_zone`, `add_weekly` (a recurring session over the block, race days
  skipped). `validate_block_change` turns each into per-week actions on the live schedule (factor / zone change /
  added minutes) with `beforeLiveMin` / `afterLiveMin`; the browser applies them only while every week still has
  `beforeLiveMin` (`coachBlockApplicable`), with `adjustOccurrences` (the Designer's split rules, for duration and
  zone), quantized to 5 min and capped at the day limits when a week grows; `add_weekly` adds one recurring entry.
  Same Apply / Dismiss / Undo / applied-key bookkeeping and schedule-history tagging as session changes.
- **Race goals**: on the race entry (`goalTime` "H:MM:SS", `goalPriority` A/B/C, `goalNotes`, optional
  `raceDistanceKm` for names that don't say the distance), set from the coach's question, "Set goal" on a race
  row, or the race editor (`RaceGoalFields`; `scheduleEntryFromForm` carries them). `race_profile` reads the
  distance from the name (Ironman, 70.3, Olympic, sprint, marathon, half, 10k, 5k, century…);
  `predict_race_time` is a rough estimate from training (Riegel from the best qualifying run, best long-ride
  speed, swim pace, a run fade and transitions for triathlon), leaning slow because training isn't all-out.
  Feasibility = the goal's gap to that estimate vs per-stance bands. Claude's own judgement replaces it, except
  that it can't call a race with a goal "no_goal" (or the reverse).
- **Storage / endpoints**: `coach-reviews` (newest first, max 20), `coach-answers` (max 50), `coach-schedule-applied` (max 300). `GET /api/coach[?stance=]`
  (tab state + live rule review), `POST /api/coach/review` `{stance, ai, targets, tzOffsetMin}` → background
  thread (`_coach_job`, the tab polls), `GET /api/coach/review?id=`, `POST /api/coach/answer[/delete]`.
- **Strava distance/power**: new fetches keep `STRAVA_PERF_FIELDS` (distance, average_speed, elevation,
  watts) from the summary; older cache entries are backfilled at each review through the same list-based path
  as heart rate (`backfill_strava_heart_rate(fields=…)`).

## Schedule history (`schedule_history.py`)

Every write of `training-schedule` becomes a version (the whole schedule after the write) in
`secrets/schedule_history.json`, its own file because snapshots would bloat the store every request reads.
Sources: `manual` (`POST /api/store?key=training-schedule`, the default), `coach` (the same write with
`&source=coach&note=…`, sent by the Coach tab's `saveSchedule(next, {source, note})`), `plan import` (the
schedule_sources poll and `/api/schedule/import`), `restore`, and `existing` (the schedule as it was when the
history began, recorded with the first write). Manual writes within 10 min of a manual version collapse into it
(`edits` counts them), so Designer clicks don't flood it. The version just before a coach write is **pinned**
("your plan before the coach's changes"); the 100-version trim keeps up to 10 pinned ones.
`GET /api/schedule/history` (newest first, no schedules; the newest is `current`), `GET
/api/schedule/history/version?id=`, `POST /api/schedule/history/restore {id}` (writes it back, recorded as a
`restore` version, calendar auto-sync kicked). UI: `ScheduleHistoryCard` in the Coach tab ("Schedule history",
with "Revert to it" for the pinned pre-coach plan) and the Schedule tab's History button. Writes that bypass
these paths (none today) wouldn't be recorded: route any new schedule write through `record_schedule_write`.

## Server concurrency (fixed after a real corruption incident — don't regress this)

`app_store.json` writes MUST go through `update_store(mutate_fn)`, which holds a single lock
(`_json_lock`) for the entire read-modify-write, and `save_json` writes to a temp file then
atomically `os.replace`s it into place. The bug this fixes: two nearly-simultaneous requests
(e.g. saving a column mapping right after saving imported nutrition data) each doing a bare
`store = load_store(); store[k] = v; save_store(store)` will race and corrupt the file —
reproduced and confirmed fixed with a concurrent-write stress test during development. If
you add a new code path that reads-modifies-writes the store, use `update_store`, not
`load_store()`/`save_store()` called separately.

`load_json` also now catches `JSONDecodeError`, backs up the bad file
(`<name>.corrupt-<timestamp>`), and returns the default instead of crashing every subsequent
request. `repair_store.py` does best-effort recovery of a corrupted file (walks backward
looking for the longest valid-JSON prefix) — keep it around.

## Auth / multi-device / networking

- A sign-in is **always** required, with no "off" mode, since the server is LAN-reachable. It's
  the app's own sign-in page (`auth.py`, `signin.html`). It replaced HTTP Basic Auth in December 2026
  because the browser pop-up couldn't be styled, had no sign-out, and home-screen PWAs (iOS above
  all) kept re-prompting.
- One account in `secrets/auth.json` (mode 600): username + scrypt hash (PBKDF2 where this
  Python's OpenSSL lacks scrypt), plus sessions keyed by the SHA-256 of the cookie token. A copy
  of the file can't be used to sign in. Cookie `fd_session`: HttpOnly, `SameSite=Lax`, `Secure` when
  the origin is https, 1 year. **Must stay Lax**: provider sign-ins come back to
  `/connect/<id>/callback` as cross-site navigations, and a Strict cookie would be dropped there.
- No account yet = setup mode: `/signin` shows "Create your account". From another device it
  needs the setup code printed in the server's log (held in memory; a restart makes a new one),
  which stops anyone else on the network from claiming the server first. `deploy.sh` repeats
  the code when a deploy finishes with no account.
- **This computer needs no code** (`Handler._is_local_request`): the peer is loopback, the `Host`
  is `localhost`/`127.0.0.1`/`::1` (not a DNS name, so a DNS-rebinding page can't qualify), and
  there's no `X-Forwarded-For`/`Forwarded`/`X-Real-IP` (a reverse proxy's requests also arrive
  over loopback). `/api/auth/state` then answers `codeRequired: false` (only in setup mode) and
  `signin.html` hides the code field; `create_account(require_code=False)`. The cross-site POST
  check still applies. In Docker, requests come from the bridge, not loopback, so the code is
  still asked for. The Windows app relies on this: its installer creates no account.
- Without a session: `/api/*` gets 401 `{"signin": true}` with **no** `WWW-Authenticate`
  (which would bring the pop-up back), and page loads 302 to `/signin?next=<path>`
  (`auth.safe_next` keeps `next` on this server). A `window.fetch` wrapper at the top of
  `app-source.jsx` sends the page to `/signin` on that 401. Open without a session: `/signin`,
  `/api/auth/state`, `POST /api/auth/setup|signin`, `STATIC_ASSETS`, `/calendar/feed/<token>`.
- Every POST with a cross-site `Origin` gets a 403 (`_same_origin`; a POST without Origin, such
  as from curl, is allowed). Failed sign-ins and setup-code guesses: 10 per 15 min per client address.
- Setup → Account (`AccountCard`): the signed-in devices (sign out one or all others) and
  changing the password, which signs out every other device.
- Forgot the password: `server.py --reset-login` deletes `auth.json`. A running server notices
  (it re-reads the file when its mtime changes), prints a new setup code on the next request, and
  the account is created again. App data is untouched.
- Migration: an install with `access_username`/`access_password` in `config.json` (the Basic Auth
  login) gets them imported as the account on first start (`migrate_legacy_login`). The plain-text
  keys are then removed from `config.json`; they're also removed, unused, when an account already exists.
- Server binds `0.0.0.0` (LAN/Tailscale-reachable). Connected-app sign-ins use the browser's own
  address as the redirect (see Connected apps); Google Calendar's is still localhost-only.
- Optional real HTTPS via Tailscale: `tls_enabled` / `tls_hostname` (auto-detected from
  `tailscale status --json` if blank) / `tls_port` (default `port + 1`). Runs as a **second**
  listener alongside the plain-HTTP one (doesn't replace it — this is what keeps local OAuth
  working). Cert obtained via `tailscale cert` on startup, renewed daily in a background
  thread, reloaded into the running `SSLContext` in place (no restart needed). Setup runs in a
  background thread (`https_setup_loop`) so HTTP serves immediately; `tailscale cert` gets a
  generous timeout (`TLS_CERT_TIMEOUT`, a node's first cert can take minutes) and failures are
  retried every `TLS_RETRY_SECONDS`. Requires
  MagicDNS + "Enable HTTPS" turned on once in the Tailscale admin console.

## `configs/config.json` field reference

| Field | Default if omitted | Purpose |
|---|---|---|
| `client_id` / `client_secret` | — | Strava API application (set from the Strava card's app setup) |
| `intervals_client_id` / `intervals_client_secret` / `intervals_oauth_scope` | — / — / `ACTIVITY:READ,WELLNESS:READ` | Optional intervals.icu OAuth client: enables "Sign in with intervals.icu" |
| `public_base_url` | from the request | Base URL for OAuth redirect URIs (behind a reverse proxy) |
| `port` | 8081 | Main HTTP port |
| `bind_address` | `0.0.0.0` | Address the listeners bind to; `127.0.0.1` = only this computer (Windows wizard default) |
| `update_check` | `true` | Check daily for a newer version (Windows: GitHub releases; a git checkout: main). Toggle in Setup → App update |
| `access_username` / `access_password` | — | Pre-in-app-sign-in Basic Auth login; imported into `secrets/auth.json` once, then removed |
| `intervals_api_key` / `intervals_athlete_id` | — | Pre-connector; imported into connections.json once, then ignored |
| `tls_enabled` / `tls_hostname` / `tls_port` | false / auto-detect / `port+1` | Tailscale HTTPS |
| `macrosfirst_api_token` | — | Pre-connector; imported into connections.json once, then ignored |
| `macrosfirst_sync_time` | `"04:00"` | Daily auto-sync time (24h, local time) |
| `macrosfirst_push_targets` | `false` | Push the app's daily targets into MacrosFirst's Nutritional Plan on Sync (toggle in Setup) |
| `google_client_id` / `google_client_secret` | — | Google OAuth client ("Web application") for calendar export |
| `coach_model` / `coach_effort` | `claude-opus-5-5` / `high` | Model and effort for the AI coach (Coach tab); the API key is the `anthropic` connector |

## Known limitations / deliberately not built

- No native mobile app — PWA "Add to Home Screen" is the mobile story, by design (see
  conversation for the cost/benefit reasoning).
- COROS integration: investigated and declined — their API is partner-gated for individuals,
  and "Active Calories" doesn't cleanly separate from workout calories anyway, so it wouldn't
  give a clean NEAT signal even with access. Recommended manual NEAT-factor calibration
  against COROS's own numbers instead (see Setup's Model Tuning slider).
- Terra API (third-party health-data aggregator) investigated for MacrosFirst/COROS access —
  ruled out, business pricing ($399+/mo), not viable for personal use.
- Only a small committed test suite (`src/python/test_*.py`: calibration math on synthetic
  fixtures, schedule_sync zone/fuel/race reconciliation). The frontend has none.
- Previously: no committed automated test suite. Testing during development was thorough but ad hoc:
  pure-function unit tests, a real concurrency stress test, and Playwright browser tests
  (including one against a dependency-free standalone harness, since this sandbox has no
  outbound network access to load Recharts/React from CDN for a full render test) — all run
  in-conversation, not saved as a runnable suite. Worth setting one up if this keeps growing.

## Training-plan import (schedule_sources/)

Any periodized training plan export — e.g. `schedule_sources/road_to_placid.json`, a static
export of the plan built in the "Road to Placid" artifact (Sept 2026 → IRONMAN Lake Placid,
July 2027 — see the published Claude artifact for the human-facing checklist/notes version) —
can be dropped as a `*.json` file into `schedule_sources/`. **The running server watches that
directory and imports automatically**: `schedule_sources_sync_loop()` in `server.py` polls
every ~30s, hashes (sha256, not mtime — a touch with no content change must not trigger a
re-import) each file, and re-imports any file whose hash has changed since last time. Hashes
are kept in the store itself (`schedule-source-hashes`), so nothing gets re-imported from
scratch on a server restart, and editing a plan file (e.g. regenerating it after a re-published
version of the source artifact) takes effect on its own within about 30 seconds — no restart,
no manual step. Each file's source tag is its filename minus `.json`, so several plans can be
dropped in side by side (a base plan plus a separate race-specific block, say) without their
entries colliding.

The actual plan → schedule-entry conversion (shared by the background importer and the manual
CLI below) lives in `schedule_sync.py`, `sync_plan_into_store()`. For each file it writes into
`training-schedule`:

- **Race entries** (`kind: "race"`) for every race in the plan — added once, covering the
  whole calendar (e.g. out to Lake Placid and the Long Island 70.3), since carb-load math
  looks at the nearest upcoming race regardless of distance. Skipped if a race entry with the
  same `raceDate` already exists (so it never clobbers a race added by hand — e.g. the Olympic
  tri entry was hand-entered before this ever existed and is left alone). Once added, a source's
  own race entries are never removed or rebuilt on a later sync — only regenerated if genuinely
  missing — since races are meant to persist even as the file's near-term sessions keep churning.
- **Single-session entries** (`kind: "single"`), one per planned session, but only for the next
  `--weeks-ahead` weeks (default 8) — the app only ever consults the schedule for
  `FORWARD_DAYS` (4) days of lookahead, so encoding a full year of
  sessions up front would be pure clutter. These are genuinely non-recurring (a `date`, not a
  weekly pattern), so they show up under "Single sessions" in the app, not "Recurring sessions".
  Every sync fully regenerates a source's own single-session entries against the current window
  (that's the piece that has to re-run as the plan progresses/today's date moves forward).

Every entry a source creates is tagged `"source": "<filename-without-.json>"`, so re-syncing one
file only replaces that file's own previously-synced single-session entries — anything added by
hand in the app's UI, or by another source file, is left untouched, with one exception: your own
open-ended (`endDate: null`) recurring entries that overlap the sync window get their `endDate`
capped to the day before the window starts (printed every time it happens), since otherwise
they'd keep firing forever and double-count against what the sync adds. It also skips generating
a session for any date already covered by an entry from outside that source, so a hand-entered
override (or another plan file's entry) is never double-booked.

**Manual/offline use** (previewing a change before saving it, or forcing an immediate re-import
without waiting ~30s for the background poll): `python3 src/python/sync_schedule_from_plan.py
[--weeks-ahead 8] [--dry-run] [--file some_plan.json]`. With no `--file`, it syncs every
`configs/schedule_sources/*.json` file in one pass. This script is *not* required for the
automatic import to work — it's a convenience for testing/forcing, not the primary mechanism
anymore.

## Branch naming

Branches are named `feat/<feature-dependent-name>`: lowercase kebab-case describing the
change (`feat/designer-day-limits`). The `Branch name` workflow
(`.github/workflows/branch-name.yml`) fails pull requests from any other branch name;
`scripts/check_branch_name.sh [branch]` runs the same check locally. Branches created
before this rule (`claude/<random-words>`) are not renamed retroactively.

## If you're picking this up cold

1. Read `src/js/app-source.jsx` — it's commented at the point of most decisions above.
2. `dailyRows` (search for it) is the single most important function in the app — nearly
   every number on the dashboard traces back to that one `useMemo`.
3. Check `src/python/server.py`'s module docstring — it has the full setup walkthrough for
   Strava, intervals.icu, Tailscale HTTPS, and MacrosFirst, kept up to date as features were added.
4. Anything touching `secrets/app_store.json` server-side: use `update_store`, not
   `load_store`/`save_store` separately.
