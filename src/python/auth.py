"""The app's own sign-in: one account, cookie sessions, and a setup code.

Replaced HTTP Basic Auth, whose browser pop-up couldn't be styled, offered no
"sign out", and was handled badly by home-screen (PWA) apps. Stdlib only.

- secrets/auth.json holds the account (username + salted password hash) and
  the signed-in devices. A session is a random token in an HttpOnly cookie;
  only the token's SHA-256 is stored, so a copy of auth.json can't be used to
  sign in.
- With no account yet, anyone who can reach the server could create one, so
  creating it from another device needs a setup code that only the server's
  terminal/log shows. The code lives in memory: a restart prints a new one;
  creating the account ends setup mode. The person at the server's own
  computer (a loopback request to localhost, not via a proxy) needs no code:
  they can already read the data, and a terminal may not be at hand (the
  Windows app has none).
- Failed sign-ins and setup-code guesses are rate limited per client address.
- Forgot the password: `python3 src/python/server.py --reset-login` (or delete
  secrets/auth.json). The running server notices, prints a new setup code,
  and the account is created again from the app. App data is not touched.
"""

import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time

SESSION_COOKIE = "fd_session"
SESSION_LIFETIME = 365 * 24 * 3600
LAST_SEEN_WRITE_INTERVAL = 10 * 60
MIN_PASSWORD_LENGTH = 8
MAX_USERNAME_LENGTH = 64
SETUP_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I
FAIL_WINDOW = 15 * 60
MAX_FAILS = 10


class AuthError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


# ---------- passwords ----------

def hash_password(password):
    """scrypt where this Python's OpenSSL has it (almost always), else
    PBKDF2-SHA256. The algorithm and its parameters are part of the stored
    string, so either verifies later."""
    salt = secrets.token_bytes(16)
    pw = password.encode()
    if hasattr(hashlib, "scrypt"):
        n, r, p = 2 ** 14, 8, 1
        dk = hashlib.scrypt(pw, salt=salt, n=n, r=r, p=p, maxmem=64 * 1024 * 1024, dklen=32)
        return f"scrypt${n}${r}${p}${salt.hex()}${dk.hex()}"
    iterations = 600_000
    dk = hashlib.pbkdf2_hmac("sha256", pw, salt, iterations)
    return f"pbkdf2_sha256${iterations}${salt.hex()}${dk.hex()}"


def verify_password(password, stored):
    try:
        parts = stored.split("$")
        pw = password.encode()
        if parts[0] == "scrypt":
            n, r, p, salt, want = int(parts[1]), int(parts[2]), int(parts[3]), parts[4], parts[5]
            got = hashlib.scrypt(pw, salt=bytes.fromhex(salt), n=n, r=r, p=p,
                                 maxmem=64 * 1024 * 1024, dklen=len(want) // 2)
        elif parts[0] == "pbkdf2_sha256":
            iterations, salt, want = int(parts[1]), parts[2], parts[3]
            got = hashlib.pbkdf2_hmac("sha256", pw, bytes.fromhex(salt), iterations)
        else:
            return False
        return hmac.compare_digest(got.hex(), want)
    except (ValueError, IndexError, AttributeError):
        return False


# Checked against when the username is wrong, so a wrong username takes as
# long as a wrong password.
_DUMMY_HASH = None


def _dummy_hash():
    global _DUMMY_HASH
    if _DUMMY_HASH is None:
        _DUMMY_HASH = hash_password(secrets.token_urlsafe(16))
    return _DUMMY_HASH


def check_new_password(password):
    if not isinstance(password, str) or len(password) < MIN_PASSWORD_LENGTH:
        raise AuthError(f"Use at least {MIN_PASSWORD_LENGTH} characters for the password.")
    if len(password) > 1024:
        raise AuthError("That password is too long.")


def clean_username(username):
    name = (username or "").strip() if isinstance(username, str) else ""
    if not name:
        raise AuthError("Enter a username.")
    if len(name) > MAX_USERNAME_LENGTH or any(ord(ch) < 32 for ch in name):
        raise AuthError(f"Use a username of at most {MAX_USERNAME_LENGTH} ordinary characters.")
    return name


def new_setup_code():
    raw = "".join(secrets.choice(SETUP_CODE_ALPHABET) for _ in range(8))
    return f"{raw[:4]}-{raw[4:]}"


def normalize_setup_code(code):
    return re.sub(r"[^A-Z0-9]", "", str(code or "").upper())


def token_id(token):
    return hashlib.sha256(token.encode()).hexdigest()


def describe_user_agent(ua):
    """'Safari on iPhone' and the like, for the signed-in devices list."""
    ua = ua or ""
    if "iPhone" in ua:
        os_name = "iPhone"
    elif "iPad" in ua:
        os_name = "iPad"
    elif "Android" in ua:
        os_name = "Android"
    elif "Mac OS X" in ua or "Macintosh" in ua:
        os_name = "Mac"
    elif "Windows" in ua:
        os_name = "Windows"
    elif "CrOS" in ua:
        os_name = "ChromeOS"
    elif "Linux" in ua:
        os_name = "Linux"
    else:
        os_name = None
    if "Edg/" in ua:
        browser = "Edge"
    elif "Firefox/" in ua or "FxiOS" in ua:
        browser = "Firefox"
    elif "Chrome/" in ua or "CriOS" in ua:
        browser = "Chrome"
    elif "Safari/" in ua:
        browser = "Safari"
    else:
        browser = None
    if browser and os_name:
        return f"{browser} on {os_name}"
    return browser or os_name or "Unknown device"


# ---------- rate limiting ----------

class FailureLimiter:
    """Allows MAX_FAILS failed attempts per client address in FAIL_WINDOW."""

    def __init__(self, max_fails=MAX_FAILS, window=FAIL_WINDOW, clock=time.time):
        self.max_fails = max_fails
        self.window = window
        self.clock = clock
        self._fails = {}
        self._lock = threading.Lock()

    def _recent(self, key, now):
        recent = [t for t in self._fails.get(key, []) if now - t < self.window]
        if recent:
            self._fails[key] = recent
        else:
            self._fails.pop(key, None)
        return recent

    def check(self, key):
        with self._lock:
            now = self.clock()
            recent = self._recent(key, now)
            if len(recent) >= self.max_fails:
                minutes = max(1, int((recent[0] + self.window - now) // 60) + 1)
                raise AuthError(f"Too many attempts. Try again in {minutes} minute{'s' if minutes != 1 else ''}.", 429)

    def fail(self, key):
        with self._lock:
            now = self.clock()
            self._recent(key, now)
            self._fails.setdefault(key, []).append(now)

    def clear(self, key):
        with self._lock:
            self._fails.pop(key, None)


# ---------- the account and its sessions ----------

class Auth:
    def __init__(self, path, announce=None, clock=time.time):
        self.path = path
        self.announce = announce or (lambda code: None)
        self.clock = clock
        self.limiter = FailureLimiter(clock=clock)
        self._lock = threading.RLock()
        self._cache = None
        self._cache_mtime = None
        self._setup_code = None

    # -- storage. Re-read when the file changes on disk, so --reset-login (or
    # deleting the file) takes effect in a running server.
    def _load(self):
        try:
            mtime = os.stat(self.path).st_mtime_ns
        except FileNotFoundError:
            self._cache, self._cache_mtime = {}, None
            return self._cache
        if self._cache is not None and mtime == self._cache_mtime:
            return self._cache
        try:
            with open(self.path) as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError):
            data = {}
        self._cache = data if isinstance(data, dict) else {}
        self._cache_mtime = mtime
        return self._cache

    def _save(self, data):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        tmp = f"{self.path}.tmp-{os.getpid()}-{threading.get_ident()}"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(data, f, indent=2)
        os.replace(tmp, self.path)
        self._cache = data
        self._cache_mtime = os.stat(self.path).st_mtime_ns

    def _account(self):
        acct = self._load().get("account")
        return acct if isinstance(acct, dict) and acct.get("password_hash") else None

    def has_account(self):
        with self._lock:
            return self._account() is not None

    def username(self):
        with self._lock:
            acct = self._account()
            return acct["username"] if acct else None

    def setup_code(self):
        """The current setup code, or None once an account exists. A new code
        is made (and announced) the first time it's needed."""
        with self._lock:
            if self._account():
                self._setup_code = None
                return None
            if not self._setup_code:
                self._setup_code = new_setup_code()
                self.announce(self._setup_code)
            return self._setup_code

    def _new_session(self, data, user_agent, address):
        token = secrets.token_urlsafe(32)
        now = int(self.clock())
        data.setdefault("sessions", {})[token_id(token)] = {
            "created_at": now, "last_seen": now, "expires_at": now + SESSION_LIFETIME,
            "device": describe_user_agent(user_agent), "address": address or "",
        }
        return token

    # -- public operations; each returns a new session token where one starts.
    def create_account(self, code, username, password, user_agent="", address="", require_code=True):
        """require_code=False only for a request from the server's own
        computer (see the module docstring); the server decides that."""
        self.limiter.check(address)
        with self._lock:
            if self._account():
                raise AuthError("An account already exists. Sign in instead.", 409)
            expected = self.setup_code()
            if require_code and not hmac.compare_digest(normalize_setup_code(code), normalize_setup_code(expected)):
                self.limiter.fail(address)
                raise AuthError("That setup code isn't right. Use the code shown in the server's terminal or log.", 403)
            name = clean_username(username)
            check_new_password(password)
            now = int(self.clock())
            data = {"account": {"username": name, "password_hash": hash_password(password),
                                "created_at": now, "password_changed_at": now},
                    "sessions": {}}
            token = self._new_session(data, user_agent, address)
            self._save(data)
            self._setup_code = None
        self.limiter.clear(address)
        return token

    def sign_in(self, username, password, user_agent="", address=""):
        self.limiter.check(address)
        with self._lock:
            acct = self._account()
            if not acct:
                raise AuthError("No account has been created yet.", 409)
            name_ok = hmac.compare_digest((username or "").strip().encode(), acct["username"].encode())
            pw_ok = verify_password(password or "", acct["password_hash"] if name_ok else _dummy_hash())
            if not (name_ok and pw_ok):
                self.limiter.fail(address)
                raise AuthError("Wrong username or password.", 401)
            data = self._load()
            self._prune(data)
            token = self._new_session(data, user_agent, address)
            self._save(data)
        self.limiter.clear(address)
        return token

    def _prune(self, data):
        now = self.clock()
        sessions = data.get("sessions") or {}
        for sid in [s for s, v in sessions.items() if v.get("expires_at", 0) <= now]:
            del sessions[sid]
        data["sessions"] = sessions

    def session(self, token):
        """The session for a cookie token, or None. Refreshes last_seen at
        most every LAST_SEEN_WRITE_INTERVAL to keep writes rare."""
        if not token or len(token) > 200:
            return None
        sid = token_id(token)
        with self._lock:
            if not self._account():
                return None
            data = self._load()
            sess = (data.get("sessions") or {}).get(sid)
            now = int(self.clock())
            if not sess or sess.get("expires_at", 0) <= now:
                return None
            if now - sess.get("last_seen", 0) >= LAST_SEEN_WRITE_INTERVAL:
                sess["last_seen"] = now
                self._save(data)
            return {"id": sid[:16], **sess}

    def sign_out(self, token):
        with self._lock:
            data = self._load()
            if (data.get("sessions") or {}).pop(token_id(token or ""), None) is not None:
                self._save(data)

    def sign_out_others(self, token):
        with self._lock:
            data = self._load()
            keep = token_id(token or "")
            sessions = data.get("sessions") or {}
            removed = len([s for s in sessions if s != keep])
            data["sessions"] = {s: v for s, v in sessions.items() if s == keep}
            self._save(data)
            return removed

    def revoke(self, token, short_id):
        """Signs out one other device by the id list_sessions gives."""
        with self._lock:
            data = self._load()
            sessions = data.get("sessions") or {}
            matches = [s for s in sessions if s.startswith(short_id or "\0") and s != token_id(token or "")]
            if len(matches) != 1:
                raise AuthError("That device isn't signed in.", 404)
            del sessions[matches[0]]
            self._save(data)

    def list_sessions(self, token):
        with self._lock:
            data = self._load()
            self._prune(data)
            current = token_id(token or "")
            out = [{"id": sid[:16], "current": sid == current, "device": v.get("device"),
                    "address": v.get("address"), "created_at": v.get("created_at"),
                    "last_seen": v.get("last_seen")}
                   for sid, v in (data.get("sessions") or {}).items()]
            out.sort(key=lambda s: (not s["current"], -(s["last_seen"] or 0)))
            return out

    def change_password(self, token, current, new, address=""):
        """Keeps this device signed in and signs out every other one."""
        self.limiter.check(address)
        with self._lock:
            acct = self._account()
            if not acct:
                raise AuthError("No account has been created yet.", 409)
            if not verify_password(current or "", acct["password_hash"]):
                self.limiter.fail(address)
                raise AuthError("The current password isn't right.", 403)
            check_new_password(new)
            data = self._load()
            data["account"]["password_hash"] = hash_password(new)
            data["account"]["password_changed_at"] = int(self.clock())
            keep = token_id(token or "")
            data["sessions"] = {s: v for s, v in (data.get("sessions") or {}).items() if s == keep}
            self._save(data)
        self.limiter.clear(address)

    def set_password_locally(self, password, username=None):
        """Sets the password from the machine itself, with no current password
        or setup code: for an installer creating the account, or a "reset
        password" run by the person at that computer (anyone who can run
        this can already read the data). Creates the account if there's none
        (username, default "athlete"); otherwise keeps its username. Signs
        out every device."""
        check_new_password(password)
        with self._lock:
            acct = self._account()
            now = int(self.clock())
            if acct:
                data = self._load()
                data["account"]["password_hash"] = hash_password(password)
                data["account"]["password_changed_at"] = now
            else:
                data = {"account": {"username": clean_username(username or "athlete"),
                                    "password_hash": hash_password(password),
                                    "created_at": now, "password_changed_at": now}}
            data["sessions"] = {}
            self._save(data)
            self._setup_code = None
            return data["account"]["username"]

    def import_legacy(self, username, password):
        """Moves a pre-existing Basic Auth login (config.json's plain-text
        access_username/access_password) into the hashed account, once."""
        with self._lock:
            if self._account() or not password:
                return False
            now = int(self.clock())
            self._save({"account": {"username": clean_username(username or "athlete"),
                                    "password_hash": hash_password(password),
                                    "created_at": now, "password_changed_at": now,
                                    "imported_from_config": True},
                        "sessions": {}})
            self._setup_code = None
            return True

    def reset(self):
        """Removes the account and every session; the next request starts
        setup mode with a new code."""
        with self._lock:
            try:
                os.remove(self.path)
            except FileNotFoundError:
                pass
            self._cache, self._cache_mtime, self._setup_code = None, None, None


def read_cookie(header, name=SESSION_COOKIE):
    for part in (header or "").split(";"):
        k, _, v = part.strip().partition("=")
        if k == name:
            return v.strip().strip('"') or None
    return None


def session_cookie(token, secure):
    attrs = f"{SESSION_COOKIE}={token}; Path=/; Max-Age={SESSION_LIFETIME}; HttpOnly; SameSite=Lax"
    return attrs + ("; Secure" if secure else "")


def clear_cookie(secure):
    attrs = f"{SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax"
    return attrs + ("; Secure" if secure else "")


def safe_next(target):
    """Only a path on this server: never another site to send the browser to
    after signing in."""
    target = target or "/"
    if not target.startswith("/") or target.startswith("//") or target.startswith("/\\") or any(c in target for c in "\r\n"):
        return "/"
    return target
