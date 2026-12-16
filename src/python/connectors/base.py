"""Shared plumbing for connected apps: the Connector interface, where
credentials live, a small HTTP client, and OAuth sign-in state.

Stdlib only, like the rest of the backend. Nothing here knows about the HTTP
server: server.py builds one ConnectorContext and hands it to every call, so
a later multi-user server can build one context per user (their own
credential file, the shared app config) without touching the connectors.
"""

import base64
import json
import os
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request


class ConnectorError(Exception):
    """A failure to show the user as is ("intervals.icu didn't accept that
    API key"). `status` is the HTTP status the server answers with."""

    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


class HttpError(Exception):
    """A non-2xx answer from a provider, with its body already read."""

    def __init__(self, code, body=""):
        super().__init__(f"HTTP {code}: {body[:300]}")
        self.code = code
        self.body = body


class Http:
    """JSON over HTTPS with the server's outbound headers. Raises HttpError
    for an error status and ConnectorError (502) when the host can't be
    reached, so connectors only ever deal with those two."""

    def __init__(self, headers=None, timeout=20):
        self.headers = dict(headers or {})
        self.timeout = timeout

    def request_json(self, method, url, headers=None, form=None):
        data = urllib.parse.urlencode(form).encode() if form is not None else None
        req = urllib.request.Request(url, data=data, method=method,
                                     headers={**self.headers, **(headers or {})})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read().decode()
        except urllib.error.HTTPError as e:
            raise HttpError(e.code, e.read().decode(errors="replace")) from None
        except (urllib.error.URLError, OSError) as e:
            host = urllib.parse.urlparse(url).hostname
            raise ConnectorError(f"Couldn't reach {host}: {getattr(e, 'reason', e)}", 502) from None
        return json.loads(raw) if raw.strip() else {}

    def get_json(self, url, headers=None):
        return self.request_json("GET", url, headers=headers)

    def post_form(self, url, fields, headers=None):
        return self.request_json("POST", url, headers=headers, form=fields)


def basic_auth(username, password):
    return "Basic " + base64.b64encode(f"{username}:{password}".encode()).decode()


def write_json_atomic(path, data, mode=0o600):
    """Temp file + os.replace, so a crash mid-write never leaves a torn
    file. Credential files are created owner-only."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.tmp-{os.getpid()}-{threading.get_ident()}"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(fd, "w") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp, path)


def read_json(path, default=None):
    """Reads a JSON file; a corrupt one is set aside (<name>.corrupt-<ts>)
    and treated as missing, so one bad write can't take the server down."""
    if not os.path.exists(path):
        return default
    try:
        with open(path) as f:
            return json.load(f)
    except json.JSONDecodeError:
        os.replace(path, f"{path}.corrupt-{int(time.time())}")
        return default


class CredentialStore:
    """Every connection's credentials, in one owner-only JSON file
    (secrets/connections.json):

        {"version": 1,
         "connections": {"strava": {record}, ...},
         "imported": ["strava", ...]}   # legacy credentials already imported

    A record is {"method", "account", "connectedAt", "secret", ...}. Only
    "secret" holds keys and tokens; status answers are built from the rest.
    """

    def __init__(self, path):
        self.path = path
        self._lock = threading.RLock()

    def _load(self):
        data = read_json(self.path, None)
        if not isinstance(data, dict):
            data = {}
        data.setdefault("version", 1)
        data.setdefault("connections", {})
        data.setdefault("imported", [])
        return data

    def get(self, cid):
        with self._lock:
            rec = self._load()["connections"].get(cid)
            return json.loads(json.dumps(rec)) if rec is not None else None

    def update(self, cid, fn):
        """fn(record or None) -> new record, or None to remove it. Runs under
        the lock, so a token refresh can't interleave with a disconnect."""
        with self._lock:
            data = self._load()
            new = fn(data["connections"].get(cid))
            if new is None:
                data["connections"].pop(cid, None)
            else:
                data["connections"][cid] = new
            write_json_atomic(self.path, data)
            return new

    def put(self, cid, record):
        return self.update(cid, lambda _old: record)

    def delete(self, cid):
        self.update(cid, lambda _old: None)

    def was_imported(self, cid):
        with self._lock:
            return cid in self._load()["imported"]

    def import_once(self, cid, fn):
        """Runs fn() -> record or None once per connector, ever. A record is
        stored only if the connector has none yet."""
        with self._lock:
            data = self._load()
            if cid in data["imported"]:
                return False
            rec = fn()
            stored = False
            if rec is not None and cid not in data["connections"]:
                data["connections"][cid] = rec
                stored = True
            data["imported"].append(cid)
            write_json_atomic(self.path, data)
            return stored


class AppConfig:
    """configs/config.json: app-level settings (port, a provider's OAuth
    client ID/secret) shared by every user. Takes the server's own lock,
    because the server writes this file too."""

    def __init__(self, path, lock):
        self.path = path
        self.lock = lock

    def all(self):
        with self.lock:
            return read_json(self.path, {}) or {}

    def get(self, key, default=None):
        value = self.all().get(key)
        return default if value in (None, "") else value

    def update(self, changes):
        """Sets each key; a value of None removes the key."""
        with self.lock:
            cfg = read_json(self.path, {}) or {}
            for k, v in changes.items():
                if v is None:
                    cfg.pop(k, None)
                else:
                    cfg[k] = v
            write_json_atomic(self.path, cfg, mode=0o600)


def is_placeholder(value):
    """config.example.json ships "YOUR_STRAVA_CLIENT_ID" and friends."""
    return not value or str(value).startswith("YOUR_")


class ConnectorContext:
    """What a connector works against: one user's credentials, the shared
    app config, the HTTP client, and paths of pre-connector files (legacy)
    to import from once."""

    def __init__(self, credentials, app_config, http, legacy=None):
        self.credentials = credentials
        self.app_config = app_config
        self.http = http
        self.legacy = legacy or {}


class OAuthStates:
    """Pending OAuth sign-ins: the random `state` sent to the provider maps
    back to which connector started it and the exact redirect URI used.
    In memory; a sign-in has 15 minutes to come back."""

    TTL = 15 * 60

    def __init__(self):
        self._lock = threading.Lock()
        self._pending = {}

    def create(self, connector_id, redirect_uri):
        state = secrets.token_urlsafe(24)
        now = time.time()
        with self._lock:
            for k in [k for k, v in self._pending.items() if now - v["at"] > self.TTL]:
                del self._pending[k]
            self._pending[state] = {"connector": connector_id, "redirect_uri": redirect_uri, "at": now}
        return state

    def consume(self, connector_id, state):
        """The pending sign-in for this state, removed so it can't be
        replayed; None if unknown, expired or started by another connector."""
        with self._lock:
            entry = self._pending.pop(state or "", None)
        if not entry or entry["connector"] != connector_id or time.time() - entry["at"] > self.TTL:
            return None
        return entry


class Connector:
    """One connected app. Subclasses set the class attributes and override
    what their sign-in supports:

    - OAuth ("Sign in with ..."): authorize_url() + complete_oauth(), and
      app_setup()/save_app_setup() when the app needs its own client
      registered with the provider first.
    - Key or token pasted by the user: connect_fields(), which checks it
      against the provider before saving.

    import_legacy()/scrub_legacy() bridge from where this app kept the
    credential before connectors existed.
    """

    id = ""
    name = ""
    category = ""          # "activities" | "fitness" | "nutrition"
    description = ""
    provides = ()
    home_url = ""

    # --- what the Setup card shows -------------------------------------
    def auth_methods(self, ctx):
        return []

    def app_setup(self, ctx, origin):
        return None

    def status(self, ctx):
        rec = ctx.credentials.get(self.id)
        if not rec:
            return {"connected": False}
        out = {"connected": not rec.get("problem"), "method": rec.get("method"),
               "account": rec.get("account") or {}, "connectedAt": rec.get("connectedAt")}
        if rec.get("problem"):
            out["problem"] = rec["problem"]
        return out

    def describe(self, ctx, origin):
        return {
            "id": self.id, "name": self.name, "category": self.category,
            "description": self.description, "provides": list(self.provides),
            "homeUrl": self.home_url,
            "status": self.status(ctx),
            "authMethods": self.auth_methods(ctx),
            "appSetup": self.app_setup(ctx, origin),
        }

    # --- connecting ----------------------------------------------------
    def authorize_url(self, ctx, redirect_uri, state):
        raise ConnectorError(f"{self.name} has no sign-in page; connect it with a key instead.")

    def complete_oauth(self, ctx, code, redirect_uri, params):
        raise ConnectorError(f"{self.name} has no sign-in page.")

    def connect_fields(self, ctx, method, fields):
        raise ConnectorError(f"{self.name} doesn't take a pasted key.")

    def save_app_setup(self, ctx, fields):
        raise ConnectorError(f"{self.name} needs no app setup.")

    def disconnect(self, ctx):
        ctx.credentials.delete(self.id)
        self.scrub_legacy(ctx)

    # --- pre-connector credentials ---------------------------------------
    def import_legacy(self, ctx):
        return None

    def scrub_legacy(self, ctx):
        pass

    # --- helpers ---------------------------------------------------------
    def _save(self, ctx, method, account, secret, **extra):
        rec = {"method": method, "account": account, "connectedAt": int(time.time()),
               "secret": secret, **extra}
        ctx.credentials.put(self.id, rec)
        return rec


def field(fields, name, label):
    value = str((fields or {}).get(name) or "").strip()
    if not value:
        raise ConnectorError(f"{label} is required.")
    return value
