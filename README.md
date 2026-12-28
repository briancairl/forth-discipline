# Fourth Discipline
Small locally hosted app for endurance training: plan and schedule sessions,
estimate what they cost, and set the nutrition targets to fuel them. Swim, bike,
run, and the fourth discipline: fuel.

The app was previously called *Energy Balance*. The repository, Docker
image/compose/volume names (`energy-balance`, `energy-balance-data`) and the
systemd units (`energy-balance.service`, `energy-balance-update.*`) keep the old
name on purpose, so existing installs and their data carry over untouched.

## Windows: setup wizard

No Docker, Python or admin rights needed. Download
[**`FourthDiscipline-Setup.exe`**](https://github.com/briancairl/forth-discipline/releases/latest/download/FourthDiscipline-Setup.exe)
(always the newest; also on the
[latest release](https://github.com/briancairl/forth-discipline/releases/latest)
page) and run it.

- Windows may say "Windows protected your PC" (the installer isn't
  code-signed): click **More info**, then **Run anyway**. Each release also
  has a `.sha256` file to check the download against.
- The wizard asks who can open the app (**only this computer**, the default,
  or also your phone on the same network) and the port. When the app first
  opens, it asks you to create your account: choose a username and password.
  On this computer that needs no setup code. Change the password in Setup →
  Account; forgot it? Start menu → **Reset Fourth Discipline password** sets
  a new one and shows it.
- It installs to `%LOCALAPPDATA%\Programs\FourthDiscipline`, with your data
  kept separately in `%LOCALAPPDATA%\FourthDiscipline\data`. It adds Start
  menu shortcuts (open, stop, data folder) and, if you leave it ticked,
  starts the app when you sign in. The app opens in your browser at
  `http://localhost:8081/`.
- Connect Strava, intervals.icu and MacrosFirst in Setup → Connected Apps.
  For Strava, create your own API application with **localhost** as its
  Authorization Callback Domain.
- **Updating**: the app checks GitHub once a day and shows a banner when a
  newer version is out. **Update now** downloads it, checks it against the
  release's SHA-256, and installs it silently; the app restarts and the
  page reloads on its own. Nothing installs without that click. The check
  can be turned off, or run any time, in Setup → App update. Running a newer
  `FourthDiscipline-Setup.exe` by hand works too. Either way the app is
  replaced and your data, sign-in and connections are kept.
- **Uninstalling** (Settings → Apps) asks whether to delete your data too;
  the default keeps it.
- Logs: `%LOCALAPPDATA%\FourthDiscipline\data\logs\server.log`.

The installer bundles Python from python.org's official Windows build, so it
doesn't touch any Python you have installed. It's built and tested on a real
Windows machine by `.github/workflows/windows-installer.yml`: install, sign
in, run, update and uninstall.

**Publishing** is automatic: every push to `main` that changes the app (or
the installer) builds and tests it, then publishes a new GitHub release
tagged `vYYYY.MM.DD.N`, with the installer and its `.sha256`. Only a build
that passed is published. Pushing a tag like `v1.0.0` publishes a release
under that name, and Actions → Windows installer → **Run workflow** (with
"publish" ticked) publishes from `main` on demand. Branches and pull
requests only build and test; their installer is a downloadable artifact of
the run.

## Running with Docker

Works the same on Windows or Linux:

```bash
docker compose up -d --build
```

This builds the image and runs it with the project directory mounted in, so
`configs/config.json`, `secrets/connections.json`, the `caches/`, and
`secrets/app_store.json` are read/written straight from your checkout and
persist across restarts — same as running `python3 src/python/server.py`
directly. Copy `configs/config.example.json` to `configs/config.json` first
if you haven't already. The app is then at `http://localhost:8081/`.

### Signing in

The first time you open the app it asks you to create an account. On the
computer running the server, at `http://localhost:<port>/`, that's all: choose a
username and password. From any other device (or through a proxy), creating it
also takes a one-time **setup code** that only the server shows, so nobody else
on your network can claim the server first. Find it in the server's output:

```bash
docker compose logs energy-balance | grep "setup code"
```

(Running `python3 src/python/server.py` directly prints it in the terminal.
With Docker, even `localhost` reaches the server from outside its container, so
it asks for the code there too.)
After that, every device signs in with that username and password and stays
signed in. **Setup → Account** lists the signed-in devices, signs them out, and
changes the password. If you forget the password, reset the login and create
the account again with the new setup code. Your data is kept:

```bash
docker compose exec energy-balance python3 src/python/server.py --reset-login
```

An install from before the in-app sign-in keeps its old username and password:
on first start they move from `config.json` into the hashed account.

### Installing as a service (Linux)

```bash
./install.sh            # build the image, start it, and start it on every boot
./install.sh --pull     # update: git pull + refresh base image, rebuild, restart
./install.sh --uninstall
```

`install.sh` runs the Docker build, starts the container, and on systemd hosts
installs `/etc/systemd/system/energy-balance.service`, which runs
`docker compose up -d` from this checkout once Docker is up at boot (it uses
`sudo` for the systemd steps). Re-running it rebuilds the image from the
current checkout and recreates the container only if the image changed; your
`configs/`, `secrets/` and `caches/` are untouched. Without systemd it falls
back to the compose file's `restart: unless-stopped` policy.

### Updating from the app

The app also checks once a day whether `main` has commits this checkout
doesn't, and shows a banner ("N new updates on main") that leads to the
button below. Setup → **App update** shows the result, has **Check now**, and
turns the daily check off. It only asks GitHub's public API; nothing from the
app is sent.

Setup → **App update** → **Update** pulls the latest `origin/main` and re-runs
`docker compose up -d --build`, but only if `main` has moved since the last
update (the checkout must be on `main`). The server can't rebuild the
container it runs in, so the button just drops `caches/update_request.json`;
on systemd hosts `install.sh` also installs `energy-balance-update.path`,
which watches for that file and runs `./update.sh` on the host. Progress and
the result show up in the card (from `caches/update_status.json`); logs are in
`journalctl -u energy-balance-update`. Without systemd, run `./update.sh` on
the host yourself (`--force` rebuilds even if main hasn't moved).

## Deploying to another machine over ssh

`deploy/deploy.sh` builds the image here and pushes it to a remote Docker host
over ssh (no registry needed), then starts it there:

```bash
deploy/deploy.sh user@host                # first install, or update the app
deploy/deploy.sh --status user@host       # what's deployed, data state
deploy/deploy.sh --backup user@host       # download the remote's data to ./backups/
deploy/deploy.sh --rollback user@host     # swap back to the previous app image
deploy/deploy.sh --force-data user@host   # REPLACE the remote's data with this machine's
deploy/deploy.sh --config-set tls_enabled=true user@host   # edit the remote's config.json + restart
```

The remote needs Docker with the compose plugin, and the ssh user must be able
to run `docker` (docker group or passwordless sudo). Ports, keys and jump hosts
come from `~/.ssh/config`. The image is built for the remote's CPU
(detected with `uname -m`, or pass `--platform`).

**How your data is handled:**

- The app image contains code only. On the remote, `config.json`,
  `schedule_sources/`, `secrets/` and the caches live in the Docker volume
  `energy-balance-data`. Updating the app never touches that volume.
- **First install** (the volume is empty): your data from this checkout is
  packed into a separate *seed* image, which is the app image plus one extra
  layer with the data. It is copied into the volume once, then the seed image
  is deleted on both machines. Your Strava connection comes along, so you don't
  need to redo OAuth on the remote.
- **Every later run** ships only the app. The remote keeps its own data, which
  it keeps updating as you use it.
- **`--force-data`** is the only way to overwrite the remote's data again. It
  asks you to type the host name (or pass `--yes`), stops the app, saves the
  current data to `/data/.backups/` inside the volume (newest 10 kept), and then
  copies in this machine's data.
- Not copied: the Tailscale cert/key (the remote gets its own) and the in-app
  update state. A pinned `tls_hostname` is cleared in the remote's copy, since
  Tailscale only issues a cert for a machine's own name.

**HTTPS on the remote.** Browsers flag plain `http://` as "not secure", and
phones set to HTTPS-only won't load it. For HTTPS the remote needs Tailscale
installed and logged in (`sudo tailscale up`), and `tls_enabled: true` in its
config. Then open `https://<remote>.<tailnet>.ts.net:8082/`, not the plain
`http://…:8081` address. After every deploy, restart and `--status`, the script
reports whether HTTPS came up, and why not if it didn't.

On the remote, the compose file is in `~/energy-balance` (`--remote-dir` changes
this). From there you can run `docker compose logs -f`, `restart` and so on. The
container restarts on boot as long as the Docker daemon is enabled at boot. The
in-app Update button is turned off on a remote install; update it with
`deploy.sh` from here.

## A second instance for someone else

To let a friend use the app without sharing anything with you, run a
separate copy of it on the same host:

```bash
deploy/deploy.sh --instance friend --port 8083 local      # on the host itself
deploy/deploy.sh --instance friend --port 8083 user@host  # or over ssh
```

- It gets its own compose project, data volume (`energy-balance-friend-data`),
  image tags and ports (HTTP 8083, HTTPS 8084), so it can't touch your data,
  and updating or rolling back one doesn't affect the other.
- It starts **empty**: a fresh login (printed once at the end) and no
  connected apps. None of your data or secrets is copied into it, and
  `--force-data` is refused with `--instance`.
- Your friend connects their own apps in Setup → Connected Apps, including
  their own Strava API application with your host's `*.ts.net` name as its
  callback domain (which also avoids Strava's limit on athletes per app).
- Manage it with the same commands plus `--instance friend`: update
  (`deploy/deploy.sh --instance friend local`), `--status`, `--backup`,
  `--rollback`, `--config-set`. `--port` is only needed the first time; the
  script refuses ports already in use on the host.
- `local` deploys onto the machine you run the script on, without ssh. It
  works for the default install too.

**Share only that instance over Tailscale.** Share the host from the
Tailscale admin console (Machines → ⋯ → Share), then limit people you share
with to the friend's ports with the rules in
[`deploy/tailscale-policy.example.hujson`](deploy/tailscale-policy.example.hujson).
Without them, Tailscale's default policy lets them reach every port on the
host, including your own instance.

You run the host, so you can still read your friend's data; tell them.

## Connected Apps

Setup → **Connected Apps** connects Strava, intervals.icu and MacrosFirst from
the app, with no config.json editing or restart:

- **Strava**: a one-time setup of your own Strava API application (the card
  links to strava.com/settings/api, shows the Website and Authorization
  Callback Domain to enter, and takes the Client ID and Secret), then
  **Sign in with Strava**. Signing in from `http://localhost` on the server
  always works. From another address (LAN, Tailscale), set the app's
  callback domain to that host first; the card tells you which.
- **intervals.icu**: paste the API key from Settings → Developer Settings.
  It's checked, and the athlete is filled in for you.
- **MacrosFirst**: create a personal access token (the card links to the
  page) and paste it. It's checked before it's saved.

Credentials are kept in `secrets/connections.json`, never sent to the
browser. **Disconnect** removes them (and revokes Strava's access). Each
app gets a first sync right after it connects.

Upgrading from an older version: on first start, the existing Strava
sign-in (`secrets/tokens.json`) and the intervals.icu/MacrosFirst keys in
`config.json` are copied into `connections.json`. The originals are left in
place, no longer read; Disconnect deletes them too.

## Race Training Mode

Setup → Goal → **Race Training Mode** (it replaces the old IronMan mode, and
turns itself on for anyone who had that enabled). From your logged
activities, food and weigh-ins it learns:

- what an hour of each sport costs you in each heart-rate zone (Strava or
  intervals.icu calories and average heart rate; set your max heart rate in
  the same card, or let it be estimated);
- how much you burn outside training (NEAT) and after it (EPOC).

It re-fits on its own whenever new data arrives. Planned sessions are then
costed with your own numbers, a training day's target never drops below
your personal demand, carbs follow the day's load, and each planned session
gets fueling minimums for its effort shape (before, during and after;
bricks count as one effort). Each model is only used once it's accurate:
until then the app's standard model fills in, and the card shows what's
still missing. Race Training Mode switches over by itself as soon as it can.

## Coaching from your own AI agent

Coach → **Export prompt** turns your recent training into one prompt you can
copy or download and paste into any AI agent, so you get coaching feedback
without paying for API tokens. It covers the last 14, 28 or 42 days session
by session, 12 weeks of totals, recovery, food, weight, races and the coming
plan, and asks the agent for specific changes to your sessions. The app
doesn't send it anywhere; it's personal data, so mind where you paste it.

## Calendar export

Planned sessions and races can go to **Google Calendar** (Setup → Calendar
export, or Schedule → Export to calendar). Each export replaces the app's own
events in the window (a week back to N weeks ahead) with the current
schedule, and can keep running automatically after every schedule change.
Sessions with a start time become timed events; ones without (start time
"not specified", the default) become all-day events. A session can also be
set to start right after another one (a brick); its time follows along when
the first session moves or changes length. Once bricks are logged, the
Schedule tab charts how long each transition took (bike to run, swim to
bike, …) and warns about days more than 25% slower than your mean.

One-time Google setup: in the Google Cloud console create a project, enable
the Google Calendar API, set up the OAuth consent screen (External, add
yourself as a test user) and create an OAuth client ID of type *Web
application* with the redirect URI `http://localhost:8081/gcal/callback` (your
port). Put the ID and secret in `configs/config.json` as `google_client_id` /
`google_client_secret`, restart, and click **Connect Google Calendar** from
`http://localhost:<port>/` on the machine running the server.

Other calendar apps (Apple Calendar, Outlook, Thunderbird…) get an `.ics`
download or a subscription link from the same card.

## Project layout

```
assets/       Icons, logo, PWA manifest image
configs/      config.json, manifest.json, schedule_sources/, Tailscale cert/key
caches/       Strava/intervals.icu response caches
secrets/      app_store.json (data store), connections.json, google_tokens.json — gitignored, never committed
src/js/       Frontend source (app-source.jsx) and compiled output (app.js)
src/python/   Backend: server.py and its helper scripts
deploy/       deploy.sh (push to a remote over ssh) and its helpers
windows/      Windows setup wizard: launcher.py, stage.py, installer/ (Inno Setup), ci/
```
