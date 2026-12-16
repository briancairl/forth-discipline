#!/usr/bin/env bash
# Deploys energy-balance from THIS machine to a remote Docker host over ssh.
#
#   deploy/deploy.sh user@host               install, or update the app
#   deploy/deploy.sh --force-data user@host  also REPLACE the remote's data
#                                            with this machine's (asks first;
#                                            the remote's data is backed up)
#   deploy/deploy.sh --status user@host      show what's deployed there
#   deploy/deploy.sh --backup user@host      download the remote's data to
#                                            ./backups/ (never overwrites)
#   deploy/deploy.sh --rollback user@host    swap back to the previous app
#   deploy/deploy.sh --config-set tls_enabled=true user@host
#                                            change the remote's config.json
#                                            (repeatable; VALUE is JSON, else
#                                            a string) and restart the app
#
# Options: --yes (skip the --force-data prompt), --remote-dir DIR (where the
# compose file goes on the remote; default ~/energy-balance), --platform
# linux/arm64 etc. (default: detected from the remote's `uname -m`).
#
# A second, separate copy of the app on the same host (e.g. for a friend):
#
#   deploy/deploy.sh --instance NAME --port 8083 user@host   first install
#   deploy/deploy.sh --instance NAME user@host               update it
#   (and --status / --backup / --rollback / --config-set with --instance NAME)
#
#   Each instance has its own compose project, data volume, image tags and
#   ports, so it can never touch the default install's data, or another
#   instance's. A new instance starts EMPTY (its own login, no connections):
#   this machine's data is never copied into it, and --force-data is refused.
#   --port P publishes HTTP on P and HTTPS on P+1 (first install only).
#   Use `local` as the host to deploy onto this machine itself, without ssh.
#
# How the data is handled:
#   * The app image (`app` stage of the Dockerfile) is code only.
#   * The remote keeps config.json, schedule_sources/, secrets/ and caches/
#     in the Docker volume `energy-balance-data`, mounted at /data.
#   * First install (the volume holds no data yet): this machine's data is
#     staged into the `seed` image, which is the app image plus ONE extra
#     layer holding /seed. It's shipped with the app, copied into the volume
#     once by deploy/seed-data.sh, then deleted on both ends.
#   * Every later run ships only the app image, so the remote's data (which
#     the remote app keeps updating) is never touched.
#   * --force-data is the only way to overwrite it again. It stops the app,
#     tars the current volume into /data/.backups/ (newest 10 kept), and
#     re-seeds from this machine.
#
# Remote requirements: Docker with the compose plugin, and an ssh user that
# can run `docker` (in the docker group, or passwordless sudo). Use
# ~/.ssh/config for ports, keys and jump hosts.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

log()  { printf '==> %s\n' "$*"; }
warn() { printf 'warning: %s\n' "$*" >&2; }
die()  { printf 'error: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '2,/^# How the data is handled/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'; }

ACTION=deploy
FORCE_DATA=0
YES=0
REMOTE_DIR=""
PLATFORM=""
HOST=""
INSTANCE=""
PORT=""
CONFIG_SET=()
while [ $# -gt 0 ]; do
  case "$1" in
    --force-data) FORCE_DATA=1 ;;
    --yes|-y)     YES=1 ;;
    --status)     ACTION=status ;;
    --backup)     ACTION=backup ;;
    --rollback)   ACTION=rollback ;;
    --config-set) shift; ACTION=config; CONFIG_SET+=("${1:?--config-set needs KEY=VALUE}") ;;
    --remote-dir) shift; REMOTE_DIR="${1:?--remote-dir needs a value}" ;;
    --platform)   shift; PLATFORM="${1:?--platform needs a value}" ;;
    --instance)   shift; INSTANCE="${1:?--instance needs a name}" ;;
    --port)       shift; PORT="${1:?--port needs a number}" ;;
    -h|--help)    usage; exit 0 ;;
    -*)           usage >&2; die "unknown option: $1" ;;
    *)            [ -z "$HOST" ] || die "only one host, got '$HOST' and '$1'"; HOST="$1" ;;
  esac
  shift
done
[ -n "$HOST" ] || { usage >&2; die "missing user@host"; }

# --- which install: the default one, or a named instance ---------------------
# Everything that could collide between two installs on one host is derived
# from the instance name: compose project, data volume, image tags, and the
# remote directory. The default install keeps its original names.
if [ -n "$INSTANCE" ]; then
  [[ "$INSTANCE" =~ ^[a-z0-9][a-z0-9-]{0,30}$ ]] || die "--instance: use lowercase letters, digits and dashes (e.g. friend)"
  [ "$INSTANCE" != default ] || die "--instance default is the install without --instance; leave the option out"
  PROJECT="energy-balance-$INSTANCE"
  TAG_PREFIX="$INSTANCE-"
else
  PROJECT="energy-balance"
  TAG_PREFIX=""
fi
VOLUME="$PROJECT-data"
IMG_APP="energy-balance:${TAG_PREFIX}app"            # what the remote runs
IMG_PREV="energy-balance:${TAG_PREFIX}previous"      # what it ran before (for --rollback)
IMG_TMP="energy-balance:${TAG_PREFIX}rollback-tmp"
IMG_SHIP_APP="energy-balance:${TAG_PREFIX}deploy-app"
IMG_SHIP_SEED="energy-balance:${TAG_PREFIX}deploy-seed"
[ -n "$REMOTE_DIR" ] || REMOTE_DIR="~/$PROJECT"
case "$REMOTE_DIR" in *[[:space:]\'\"\;\&\|\$\`]*) die "--remote-dir must be a plain path" ;; esac

if [ -n "$PORT" ]; then
  [ -n "$INSTANCE" ] || die "--port is for a new --instance (the default install takes its ports from your config.json)"
  [[ "$PORT" =~ ^[0-9]+$ ]] && [ "$PORT" -ge 1024 ] && [ "$PORT" -le 65534 ] || die "--port must be a number from 1024 to 65534"
fi
if [ -n "$INSTANCE" ] && [ "$FORCE_DATA" -eq 1 ]; then
  die "--force-data copies THIS machine's data and secrets; it's refused with --instance (an instance starts empty)"
fi

LOCAL=0
[ "$HOST" = local ] && LOCAL=1
TARGET="$HOST"; [ "$LOCAL" -eq 1 ] && TARGET="this machine"
INSTANCE_ARG="${INSTANCE:+--instance $INSTANCE }"   # for the hints this script prints
[ -n "$INSTANCE" ] && TARGET="$TARGET (instance $INSTANCE)"

# --- ssh: one multiplexed connection for every remote step -------------------
WORK="$(mktemp -d)"
chmod 700 "$WORK"
SSH=(ssh -o ControlMaster=auto -o "ControlPath=$WORK/ssh-%C" -o ControlPersist=120)
SEED_BUILT=0
cleanup() {
  # The seed image holds this machine's secrets — never leave it lying around
  # (on either end; the remote copy is removed right after seeding).
  if [ "$SEED_BUILT" -eq 1 ]; then docker rmi "$IMG_SHIP_SEED" >/dev/null 2>&1 || true; fi
  [ "$LOCAL" -eq 1 ] || "${SSH[@]}" -O exit "$HOST" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

# Runs a command on the target: over ssh, or here for `local`.
if [ "$LOCAL" -eq 1 ]; then
  rsh() { bash -c "$*"; }
  log "Using this machine (no ssh)"
else
  rsh() { "${SSH[@]}" "$HOST" "$@"; }
  log "Connecting to $HOST"
  rsh true || die "cannot ssh to $HOST"
fi

if rsh 'docker info >/dev/null 2>&1'; then
  RD="docker"
elif rsh 'sudo -n docker info >/dev/null 2>&1'; then
  RD="sudo -n docker"
else
  die "$HOST: can't run docker (install it, and add your user to the docker group or allow passwordless sudo)"
fi
rsh "$RD compose version >/dev/null 2>&1" || die "$HOST: the docker compose plugin isn't installed"
RCOMPOSE="cd $REMOTE_DIR && $RD compose"

remote_has_image() { rsh "$RD image inspect $1 >/dev/null 2>&1"; }
remote_has_volume() { rsh "$RD volume inspect $VOLUME >/dev/null 2>&1"; }
# Prints the seed marker and returns 0 if the volume holds data, 1 if not, 2
# if that can't be determined yet (volume exists but no image to look with).
remote_data_state() {
  remote_has_volume || return 1
  remote_has_image "$IMG_APP" || return 2
  rsh "$RD run --rm -v $VOLUME:/data --entrypoint bash $IMG_APP /app/deploy/seed-data.sh --check"
}

# The log of the server's most recent startup (from `since` if given, an
# RFC3339 time on the remote's clock, else whatever the container has).
startup_log() {
  local since_arg=""
  [ -n "${1:-}" ] && since_arg="--since $1"
  { rsh "$RCOMPOSE logs --no-log-prefix --no-color $since_arg energy-balance 2>/dev/null" || true; } \
    | awk '/(Fourth Discipline|Energy Balance) server running/ { buf = "" } { buf = buf $0 "\n" } END { printf "%s", buf }'
}

# Waits (up to ~60s — `tailscale cert` can take a while) for the server to
# finish starting after `since`, then says whether HTTPS came up, and if not,
# why. Sets HTTPS_URL on success, and SETUP_CODE when the server has no
# account yet (it prints a one-time code for creating it in the app).
HTTPS_URL=""
SETUP_CODE=""
report_https() {
  local since="${1:-}" logs="" i waited=0
  # Done = HTTPS up, a definite failure, or startup finished without TLS.
  # The server gets its cert in the background, and a machine's first one
  # can take minutes, so allow up to ~6 minutes.
  local done_re='HTTPS \(real, trusted cert\)|Could not obtain a TLS|HTTPS listener failed|no tls_hostname is set'
  for i in $(seq 1 180); do
    logs="$(startup_log "$since")"
    [ -z "$since" ] && break
    if printf '%s' "$logs" | grep -qE 'Login required|Generated login'; then
      printf '%s' "$logs" | grep -qE "$done_re" && break
      printf '%s' "$logs" | grep -q 'Setting up HTTPS' || break
      if [ "$waited" -eq 0 ]; then
        log "Waiting for $TARGET's HTTPS certificate (a machine's first one can take a few minutes)…"
        waited=1
      fi
    fi
    sleep 2
  done
  SETUP_CODE="$(printf '%s' "$logs" | sed -n 's/.*setup code: //p' | tail -1)"
  if [ -z "$logs" ]; then
    if [ "$LOCAL" -eq 1 ]; then
      warn "no startup output from the server yet — check: cd $REMOTE_DIR && docker compose logs"
    else
      warn "no startup output from the server yet — check: ssh $HOST 'cd $REMOTE_DIR && docker compose logs'"
    fi
    return
  fi
  if printf '%s' "$logs" | grep -q 'HTTPS (real, trusted cert)'; then
    HTTPS_URL="$(printf '%s' "$logs" | sed -n 's/.*HTTPS (real, trusted cert): //p' | tail -1)"
    log "HTTPS is up: $HTTPS_URL"
    return
  fi
  if ! printf '%s' "$logs" | grep -qE 'Setting up HTTPS|tls_enabled is true'; then
    warn "HTTPS is OFF on $TARGET (tls_enabled is false in its config.json), so it's plain HTTP only."
    warn "  Browsers will say 'not secure' and phones set to HTTPS-only won't load it. Turn it on with:"
    warn "    deploy/deploy.sh $INSTANCE_ARG--config-set tls_enabled=true $HOST"
    return
  fi
  if ! printf '%s' "$logs" | grep -qE "$done_re"; then
    warn "HTTPS isn't up on $TARGET yet — still waiting for its certificate (HTTP works meanwhile)."
    warn "  Check again in a few minutes with: deploy/deploy.sh $INSTANCE_ARG--status $HOST"
    return
  fi
  warn "HTTPS failed to start on $TARGET, so it's plain HTTP only (the server retries every 5 minutes). It said:"
  printf '%s\n' "$logs" | { grep -E 'tailscale|tls_hostname|HTTPS|TLS|certificate|Retrying' || true; } | sed 's/^/      /' >&2
  if ! rsh 'test -S /var/run/tailscale/tailscaled.sock'; then
    warn "  $TARGET has no Tailscale daemon socket at /var/run/tailscale/tailscaled.sock."
    warn "  Install Tailscale there (https://tailscale.com/download/linux), run 'sudo tailscale up',"
    warn "  then: deploy/deploy.sh $INSTANCE_ARG--config-set tls_enabled=true $HOST   (restarts the app)"
  fi
  local pinned
  pinned="$(printf '%s' "$logs" | sed -n 's/.*Setting up HTTPS for \(.*\) (from tls_hostname in config.json).*/\1/p' | tail -1)"
  if [ -n "$pinned" ]; then
    warn "  config.json pins tls_hostname='$pinned'. Tailscale only issues a cert for the machine's own"
    warn "  name, so if that's another machine's, let it auto-detect with:"
    warn "    deploy/deploy.sh $INSTANCE_ARG--config-set tls_hostname= $HOST"
  else
    local name
    name="$(printf '%s' "$logs" | sed -n 's/.*Setting up HTTPS for \(.*\) (auto-detected).*/\1/p' | tail -1)"
    warn "  To see what Tailscale itself says, run this ON $TARGET (it can take a minute or two):"
    warn "    sudo tailscale cert --cert-file /tmp/eb.crt --key-file /tmp/eb.key ${name:-<its-name>.ts.net}"
  fi
}

# --- --status / --backup / --rollback / --config-set ------------------------
if [ "$ACTION" = status ]; then
  if remote_has_image "$IMG_APP"; then
    rsh "$RD image inspect $IMG_APP --format 'app image:  {{index .Config.Labels \"org.energy-balance.revision\"}} (built {{index .Config.Labels \"org.energy-balance.built\"}} on {{index .Config.Labels \"org.energy-balance.built-on\"}})'"
  else
    echo "app image:  not deployed"
  fi
  remote_has_image "$IMG_PREV" && rsh "$RD image inspect $IMG_PREV --format 'previous:   {{index .Config.Labels \"org.energy-balance.revision\"}}'"
  rsh "$RD ps -a --filter label=com.docker.compose.project=$PROJECT --format 'container:  {{.Names}} {{.Status}}'" || true
  set +e; marker="$(remote_data_state)"; rc=$?; set -e
  case $rc in
    0) echo "data:       initialized — $marker" ;;
    1) echo "data:       not initialized (next deploy seeds it from this machine)" ;;
    *) echo "data:       volume exists, state unknown" ;;
  esac
  report_https
  exit 0
fi

if [ "$ACTION" = backup ]; then
  remote_has_volume && remote_has_image "$IMG_APP" || die "$TARGET has no deployed data to back up"
  mkdir -p "$APP_DIR/backups"
  out="$APP_DIR/backups/$(printf '%s' "$HOST${INSTANCE:+-$INSTANCE}" | tr -c 'A-Za-z0-9._-' '_')-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
  log "Downloading $TARGET's data volume"
  ( umask 077; rsh "$RD run --rm -v $VOLUME:/data:ro --entrypoint tar $IMG_APP -czf - -C /data --exclude=./.backups ." > "$out" )
  log "Saved $out ($(du -h "$out" | cut -f1)) — contains secrets, keep it private"
  exit 0
fi

if [ "$ACTION" = rollback ]; then
  remote_has_image "$IMG_PREV" || die "$TARGET has no previous app image to roll back to"
  log "Swapping the current and previous app images"
  rsh "$RD tag $IMG_APP $IMG_TMP && $RD tag $IMG_PREV $IMG_APP && $RD tag $IMG_TMP $IMG_PREV && $RD rmi $IMG_TMP >/dev/null"
  since="$(rsh 'date -u +%Y-%m-%dT%H:%M:%SZ')"
  rsh "$RCOMPOSE up -d --remove-orphans"
  log "Rolled back (run --rollback again to undo). Data was not touched."
  report_https "$since"
  exit 0
fi

if [ "$ACTION" = config ]; then
  remote_has_volume && remote_has_image "$IMG_APP" || die "$TARGET has nothing deployed yet"
  rsh "$RD run --rm --entrypoint test $IMG_APP -f /app/deploy/config_set.py" \
    || die "$TARGET's app image predates --config-set; deploy once (deploy/deploy.sh $INSTANCE_ARG$HOST), then retry"
  changes="$(python3 - "${CONFIG_SET[@]}" <<'PY'
import json, sys
out = {}
for arg in sys.argv[1:]:
    key, sep, raw = arg.partition("=")
    if not sep or not key:
        sys.exit(f"error: --config-set wants KEY=VALUE, got {arg!r}")
    try:
        out[key] = json.loads(raw)
    except ValueError:
        out[key] = raw  # not JSON: a plain string (KEY= gives "")
print(json.dumps(out))
PY
)"
  log "Updating config.json on $TARGET (previous copy kept as config.json.bak-*)"
  rsh "$RCOMPOSE stop >/dev/null 2>&1 || true"
  printf '%s' "$changes" | rsh "$RD run --rm -i -v $VOLUME:/data --entrypoint python3 $IMG_APP /app/deploy/config_set.py" \
    || { rsh "$RCOMPOSE up -d >/dev/null 2>&1"; die "could not update config.json (app restarted unchanged)"; }
  since="$(rsh 'date -u +%Y-%m-%dT%H:%M:%SZ')"
  log "Restarting the app"
  rsh "$RCOMPOSE up -d --remove-orphans"
  report_https "$since"
  exit 0
fi

# --- deploy: decide whether data gets seeded ---------------------------------
set +e; marker="$(remote_data_state)"; DATA_STATE=$?; set -e
SEED=0
if [ "$FORCE_DATA" -eq 1 ]; then
  SEED=1
  if [ "$DATA_STATE" -ne 1 ]; then
    echo
    echo "  --force-data will REPLACE all energy-balance data on $HOST"
    echo "  (config, Strava/intervals tokens, logs, caches) with this machine's."
    [ "$DATA_STATE" -eq 0 ] && echo "  Current remote data: $marker"
    echo "  The remote's current data is backed up inside the volume first."
    echo
    if [ "$YES" -ne 1 ]; then
      [ -t 0 ] || die "refusing --force-data without a terminal; pass --yes to confirm"
      read -r -p "  Type the host name ($HOST) to confirm: " answer
      [ "$answer" = "$HOST" ] || die "not confirmed — nothing was changed"
    fi
  fi
elif [ "$DATA_STATE" -eq 0 ]; then
  log "Remote data is initialized — shipping the app only, data stays as is"
  [ -z "$PORT" ] || warn "--port only applies to a new instance; to change its ports use --config-set port=N tls_port=N+1"
elif [ -n "$INSTANCE" ]; then
  # A new instance starts empty: only a fresh config.json (its own ports and
  # login) is seeded. Never this machine's data.
  [ -n "$PORT" ] || die "new instance '$INSTANCE': pass --port (e.g. --port 8083 for HTTP 8083, HTTPS 8084)"
  log "Instance '$INSTANCE' has no data yet — it will start empty (ports $PORT and $((PORT + 1)))"
  SEED=1
elif [ "$DATA_STATE" -eq 1 ]; then
  log "Remote has no data yet — it will be initialized from this machine"
  SEED=1
else
  # seed-data.sh (without --force) refuses if it finds data, so this is safe.
  log "Can't tell whether the remote volume holds data — shipping seed data; it's only used if the volume is empty"
  SEED=1
fi

# A new instance's ports must not be published by any other container there
# (e.g. the default install's 8081/8082).
if [ -n "$INSTANCE" ] && [ -n "$PORT" ] && [ "$DATA_STATE" -ne 0 ]; then
  published="$(rsh "$RD ps --format '{{.Label \"com.docker.compose.project\"}}|{{.Ports}}'" || true)"
  listening="$(rsh "ss -ltnH 2>/dev/null" || true)"   # e.g. server.py run directly (if `ss` exists)
  taken="$(python3 - "$PROJECT" "$published" "$listening" <<'PY'
import re, sys
me, published, listening = sys.argv[1:4]
ports = set()
for line in published.splitlines():
    project, _, mappings = line.partition("|")
    if project == me:
        continue
    # "0.0.0.0:8081-8082->8081-8082/tcp, [::]:8083->8083/tcp": host side is before "->"
    for lo, hi in re.findall(r":(\d+)(?:-(\d+))?->", mappings):
        ports.update(range(int(lo), int(hi or lo) + 1))
for line in listening.splitlines():
    fields = line.split()
    if len(fields) >= 4 and re.search(r":(\d+)$", fields[3]):
        ports.add(int(re.search(r":(\d+)$", fields[3]).group(1)))
print("\n".join(map(str, sorted(ports))))
PY
)"
  for p in "$PORT" "$((PORT + 1))"; do
    printf '%s\n' "$taken" | grep -qx "$p" && die "port $p is already in use on ${TARGET% (instance*} (by another container or program); pick another --port"
  done
fi

# --- build --------------------------------------------------------------------
if [ -z "$PLATFORM" ]; then
  case "$(rsh uname -m)" in
    x86_64|amd64)  PLATFORM=linux/amd64 ;;
    aarch64|arm64) PLATFORM=linux/arm64 ;;
    armv7l|armv7*) PLATFORM=linux/arm/v7 ;;
    *) die "unknown remote architecture; pass --platform" ;;
  esac
fi

docker info >/dev/null 2>&1 || die "can't talk to the local Docker daemon"
if docker buildx version >/dev/null 2>&1; then BUILD=(docker buildx build --load); else BUILD=(docker build); fi

REVISION="unknown"
if git -C "$APP_DIR" rev-parse HEAD >/dev/null 2>&1; then
  REVISION="$(git -C "$APP_DIR" rev-parse --short HEAD)"
  if [ -n "$(git -C "$APP_DIR" status --porcelain --untracked-files=no)" ]; then
    REVISION="$REVISION-dirty"
    warn "deploying uncommitted changes from your working tree"
  fi
fi
LABELS=(--label "org.energy-balance.revision=$REVISION"
        --label "org.energy-balance.built=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
        --label "org.energy-balance.built-on=$(hostname)")

log "Building the app image for $PLATFORM ($REVISION)"
"${BUILD[@]}" --platform "$PLATFORM" --target app "${LABELS[@]}" -t "$IMG_SHIP_APP" "$APP_DIR"
SHIP=("$IMG_SHIP_APP")

NEW_LOGIN=""
if [ "$SEED" -eq 1 ] && [ -n "$INSTANCE" ]; then
  STAGE="$WORK/seed"
  mkdir -p "$STAGE/configs" "$STAGE/caches" "$STAGE/secrets"
  log "Staging a fresh, empty config for instance '$INSTANCE' (none of this machine's data)"
  NEW_LOGIN="$(python3 - "$STAGE" "$INSTANCE" "$PORT" "$(hostname)" "$REVISION" <<'PY'
import json, os, secrets, sys
from datetime import datetime, timezone
stage, name, port, host, rev = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4], sys.argv[5]
password = secrets.token_urlsafe(12)
cfg = {"port": port, "tls_port": port + 1, "tls_enabled": True, "tls_hostname": "",
       "access_username": name, "access_password": password}
path = os.path.join(stage, "configs", "config.json")
fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w") as f:
    json.dump(cfg, f, indent=2)
with open(os.path.join(stage, ".eb-seed-info"), "w") as f:
    json.dump({"instance": name, "fresh": True, "created_from": host, "revision": rev,
               "seeded_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
               "files": ["configs/config.json"]}, f)
print(f"{name} {password}")
PY
)"
  log "Building the seed image (app + a fresh config)"
  SEED_BUILT=1
  "${BUILD[@]}" --platform "$PLATFORM" --target seed --build-context "seeddata=$STAGE" \
    "${LABELS[@]}" -t "$IMG_SHIP_SEED" "$APP_DIR"
  rm -rf "$STAGE"
  SHIP+=("$IMG_SHIP_SEED")
elif [ "$SEED" -eq 1 ]; then
  [ -f "$APP_DIR/configs/config.json" ] || die "configs/config.json is missing here — nothing to initialize the remote with"
  STAGE="$WORK/seed"
  mkdir -p "$STAGE/configs" "$STAGE/caches"
  log "Staging this machine's data"
  cp -p "$APP_DIR/configs/config.json" "$STAGE/configs/"
  [ -d "$APP_DIR/configs/schedule_sources" ] && cp -rp "$APP_DIR/configs/schedule_sources" "$STAGE/configs/"
  [ -d "$APP_DIR/secrets" ] && cp -rp "$APP_DIR/secrets" "$STAGE/"
  # Response caches only — not update_*.json (this host's in-app update state),
  # temp files or corrupt-file backups. The Tailscale cert/key are skipped too:
  # they're for this machine's hostname, and the remote fetches its own.
  find "$APP_DIR/caches" -maxdepth 1 -type f -name '*cache.json' -exec cp -p {} "$STAGE/caches/" \; 2>/dev/null || true
  find "$STAGE" \( -name '*.tmp-*' -o -name '*.corrupt-*' \) -exec rm -f {} +
  [ -f "$STAGE/secrets/app_store.json" ] || warn "secrets/app_store.json not found — the remote starts with no logged data"

  python3 - "$STAGE" "$(hostname)" "$REVISION" <<'PY'
import json, os, sys
from datetime import datetime, timezone
stage, host, rev = sys.argv[1:4]
files = sorted(os.path.relpath(os.path.join(d, f), stage)
               for d, _, fs in os.walk(stage) for f in fs)
with open(os.path.join(stage, ".eb-seed-info"), "w") as f:
    json.dump({"seeded_from": host, "revision": rev,
               "seeded_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
               "files": files}, f)
cfg_path = os.path.join(stage, "configs", "config.json")
cfg = json.load(open(cfg_path))
# Tailscale only issues a cert for a machine's OWN name, so a pinned
# tls_hostname from this machine can never work on the remote. Blank it in
# the copy so the remote auto-detects its own (your local config is untouched).
if cfg.get("tls_hostname"):
    print(f"    (tls_hostname={cfg['tls_hostname']!r} is this machine's; "
          "the remote's copy auto-detects its own name instead)")
    cfg["tls_hostname"] = ""
    with open(cfg_path, "w") as f:
        json.dump(cfg, f, indent=2)
if not cfg.get("tls_enabled"):
    print("warning: tls_enabled is false — the remote will serve plain HTTP only "
          "(enable later with --config-set tls_enabled=true)", file=sys.stderr)
PY
  (cd "$STAGE" && find . -type f ! -name .eb-seed-info | sed 's|^\./|    |' | sort)

  log "Building the seed image (app + one data layer)"
  SEED_BUILT=1
  "${BUILD[@]}" --platform "$PLATFORM" --target seed --build-context "seeddata=$STAGE" \
    "${LABELS[@]}" -t "$IMG_SHIP_SEED" "$APP_DIR"
  rm -rf "$STAGE"
  SHIP+=("$IMG_SHIP_SEED")
fi

# --- ship ---------------------------------------------------------------------
if [ "$LOCAL" -eq 1 ]; then
  :  # built straight into this machine's Docker; nothing to send
else
  log "Sending ${SHIP[*]} to $HOST"
  # Saved together, the seed image's shared app layers only travel once.
  if command -v pv >/dev/null 2>&1; then
    docker save "${SHIP[@]}" | gzip -1 | pv | rsh "gunzip | $RD load -q"
  else
    docker save "${SHIP[@]}" | gzip -1 | rsh "gunzip | $RD load -q"
  fi
fi

# --- install on the remote ---------------------------------------------------
log "Setting up $REMOTE_DIR on $TARGET"
rsh "mkdir -p $REMOTE_DIR && cat > $REMOTE_DIR/docker-compose.yml" < "$APP_DIR/deploy/docker-compose.remote.yml"
rsh "$RD volume create $VOLUME >/dev/null"

if [ "$SEED" -eq 1 ]; then
  SEED_ARGS=""
  if [ "$FORCE_DATA" -eq 1 ]; then
    SEED_ARGS="--force"
    log "Stopping the app before replacing its data"
    rsh "[ -f $REMOTE_DIR/docker-compose.yml ] && $RCOMPOSE stop >/dev/null 2>&1 || true"
  fi
  log "Seeding the data volume"
  set +e
  rsh "$RD run --rm -v $VOLUME:/data --entrypoint bash $IMG_SHIP_SEED /app/deploy/seed-data.sh $SEED_ARGS"
  rc=$?
  set -e
  rsh "$RD rmi $IMG_SHIP_SEED >/dev/null 2>&1 || true"   # the seed layer held secrets; it's in the volume now
  [ "$LOCAL" -eq 1 ] && SEED_BUILT=0                          # (locally, that was the same image)
  case $rc in
    0) ;;
    3) log "Kept the remote's existing data" ;;
    *) die "seeding failed (exit $rc) — the app was not updated" ;;
  esac
fi

# Keep the old image as :previous for --rollback, then promote the new one.
rsh "if $RD image inspect $IMG_APP >/dev/null 2>&1; then $RD tag $IMG_APP $IMG_PREV; fi; $RD tag $IMG_SHIP_APP $IMG_APP && $RD rmi $IMG_SHIP_APP >/dev/null"

# Publish the ports the remote's own config.json asks for.
rsh "$RD run --rm -v $VOLUME:/data:ro --entrypoint python3 $IMG_APP -c '
import json
try: c = json.load(open(\"/data/configs/config.json\"))
except Exception: c = {}
p = int(c.get(\"port\") or 8081)
t = int(c.get(\"tls_port\") or p + 1)
print(\"EB_PORT=%d\" % p)
print(\"EB_TLS_PORT=%d\" % t)
' > $REMOTE_DIR/.env"
# Which project, volume and image this directory's compose file runs.
rsh "printf 'EB_PROJECT=%s\nEB_VOLUME=%s\nEB_IMAGE=%s\n' $PROJECT $VOLUME $IMG_APP >> $REMOTE_DIR/.env"

since="$(rsh 'date -u +%Y-%m-%dT%H:%M:%SZ')"
log "Starting the app"
rsh "$RCOMPOSE up -d --remove-orphans"
rsh "$RD image prune -f >/dev/null 2>&1 || true"
# Docker's own restart policy brings it back after a reboot, as long as the
# Docker daemon itself starts at boot.
rsh "systemctl is-enabled docker >/dev/null 2>&1" \
  || warn "docker doesn't look enabled at boot on $HOST — run: sudo systemctl enable docker"

report_https "$since"
port="$(rsh "sed -n 's/^EB_PORT=//p' $REMOTE_DIR/.env")"
if [ "$LOCAL" -eq 1 ]; then web_host=localhost; else web_host="${HOST#*@}"; fi
if [ -n "$HTTPS_URL" ]; then
  log "Done — $REVISION is running on $TARGET. Open $HTTPS_URL (plain HTTP is also on port ${port:-8081})"
else
  log "Done — $REVISION is running on $TARGET at http://$web_host:${port:-8081}/ (HTTP only, see above)"
fi
if [ -n "$NEW_LOGIN" ]; then
  echo
  echo "  Sign-in for instance '$INSTANCE' (shown once; the app keeps only a hash of the password, and"
  echo "  they can change it in Setup → Account):"
  echo "    username: ${NEW_LOGIN% *}"
  echo "    password: ${NEW_LOGIN#* }"
  echo "  It starts with no data and no connected apps: they set those up in Setup → Connected Apps."
fi
if [ -n "$SETUP_CODE" ]; then
  log "No account on $HOST yet: open the app and create one with setup code $SETUP_CODE"
  log "  (valid until the server restarts; a restart prints a new one in its log)"
fi
