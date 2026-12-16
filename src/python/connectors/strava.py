"""Strava: "Sign in with Strava" (OAuth 2).

Strava only signs users in to a registered API application, so there are two
steps: a one-time app setup (the user creates an app at
strava.com/settings/api and pastes its Client ID and Secret here; they go in
config.json as client_id / client_secret), then the sign-in itself, which
stores the athlete's tokens in connections.json.

The redirect URI is built from the address the app was opened at. Strava
checks only its host against the app's "Authorization Callback Domain";
localhost and 127.0.0.1 are always accepted, so signing in from the machine
running the server works with any callback domain, and signing in from
another device works once the callback domain is set to that address's host.
"""

import os
import threading
import time
import urllib.parse

from .base import Connector, ConnectorError, HttpError, field, is_placeholder

AUTHORIZE_URL = "https://www.strava.com/oauth/authorize"
TOKEN_URL = "https://www.strava.com/oauth/token"
DEAUTHORIZE_URL = "https://www.strava.com/oauth/deauthorize"
SETTINGS_URL = "https://www.strava.com/settings/api"
SCOPE = "activity:read_all,profile:read_all"
REFRESH_MARGIN = 60  # seconds before expiry that a token counts as expired


def _athlete_account(athlete):
    athlete = athlete or {}
    name = " ".join(x for x in (athlete.get("firstname"), athlete.get("lastname")) if x).strip()
    return {"id": athlete.get("id"), "name": name or None,
            "firstname": athlete.get("firstname"), "lastname": athlete.get("lastname")}


class StravaConnector(Connector):
    id = "strava"
    name = "Strava"
    category = "activities"
    description = ("Your activities, with the calories and heart rate the model costs them with. "
                   "The main training-data source.")
    provides = ("activities", "calories", "heart rate")
    home_url = "https://www.strava.com"

    def __init__(self):
        # Strava rotates the refresh token on every refresh and the old one
        # stops working, so two refreshes must never run at once.
        self._refresh_lock = threading.Lock()

    # --- app registration --------------------------------------------------
    def app_credentials(self, ctx):
        cid = ctx.app_config.get("client_id")
        secret = ctx.app_config.get("client_secret")
        if is_placeholder(cid) or is_placeholder(secret):
            return None
        return str(cid), str(secret)

    def app_setup(self, ctx, origin):
        host = urllib.parse.urlparse(origin).hostname or "localhost"
        app = self.app_credentials(ctx)
        local = host in ("localhost", "127.0.0.1")
        return {
            "required": True,
            "configured": bool(app),
            "summary": f"Strava API application {app[0]}" if app else None,
            "consoleUrl": SETTINGS_URL,
            "consoleLabel": "Open strava.com/settings/api",
            "steps": [
                "Open your Strava API settings and create an application (any name and category).",
                "Fill in the two values below for Website and Authorization Callback Domain.",
                "Copy the application's Client ID and Client Secret into the fields here.",
            ],
            "values": [
                {"label": "Website", "value": origin},
                {"label": "Authorization Callback Domain", "value": host},
            ],
            "note": (None if local else
                     f"Signing in from this address needs the Authorization Callback Domain to be "
                     f"{host}. Signing in at http://localhost on the server itself always works."),
            "fields": [
                {"name": "client_id", "label": "Client ID", "placeholder": "e.g. 123456"},
                {"name": "client_secret", "label": "Client Secret", "secret": True},
            ],
        }

    def save_app_setup(self, ctx, fields):
        cid = field(fields, "client_id", "Client ID")
        secret = field(fields, "client_secret", "Client Secret")
        if not cid.isdigit():
            raise ConnectorError("The Client ID is a number, shown at the top of your Strava API application.")
        if len(secret) < 20 or not secret.isalnum():
            raise ConnectorError("That doesn't look like a Client Secret: it's a long string of letters and "
                                 "digits, under \"Client Secret\" (click Show).")
        old = self.app_credentials(ctx)
        ctx.app_config.update({"client_id": cid, "client_secret": secret})
        # Tokens belong to the app that issued them: a different app means
        # signing in again.
        if old and old[0] != cid and ctx.credentials.get(self.id):
            ctx.credentials.delete(self.id)
            return {"signedOut": True}
        return {"signedOut": False}

    # --- sign-in ----------------------------------------------------------
    def auth_methods(self, ctx):
        return [{"type": "oauth", "label": "Sign in with Strava", "ready": bool(self.app_credentials(ctx)),
                 "startUrl": f"/connect/{self.id}/start"}]

    def authorize_url(self, ctx, redirect_uri, state):
        app = self.app_credentials(ctx)
        if not app:
            raise ConnectorError("Set up your Strava API application first (Setup → Connected Apps → Strava).", 409)
        return AUTHORIZE_URL + "?" + urllib.parse.urlencode({
            "client_id": app[0], "redirect_uri": redirect_uri, "response_type": "code",
            "approval_prompt": "auto", "scope": SCOPE, "state": state,
        })

    def complete_oauth(self, ctx, code, redirect_uri, params):
        app = self.app_credentials(ctx)
        if not app:
            raise ConnectorError("Set up your Strava API application first.", 409)
        granted = set((params.get("scope") or "").split(","))
        if not granted & {"activity:read", "activity:read_all"}:
            raise ConnectorError("Strava didn't share your activities. Sign in again and leave "
                                 "\"View data about your activities\" ticked.")
        try:
            res = ctx.http.post_form(TOKEN_URL, {"client_id": app[0], "client_secret": app[1],
                                                 "code": code, "grant_type": "authorization_code"})
        except HttpError as e:
            raise ConnectorError(f"Strava refused the sign-in ({e.code}). Check the Client Secret in the "
                                 f"app setup and try again.", 502) from None
        rec = self._save(ctx, "oauth", _athlete_account(res.get("athlete")),
                         {"access_token": res["access_token"], "refresh_token": res["refresh_token"],
                          "expires_at": res["expires_at"]},
                         scope=sorted(granted))
        return rec["account"]

    def status(self, ctx):
        out = super().status(ctx)
        out["appConfigured"] = bool(self.app_credentials(ctx))
        return out

    # --- for the sync code ------------------------------------------------
    def access(self, ctx):
        """{"access_token", "athlete": {firstname, lastname}} with a token
        good for at least a minute, refreshing (and saving the rotated
        refresh token) if needed. None when not connected, or when Strava
        refuses the saved sign-in (then status shows the problem). Raises
        ConnectorError (502) if Strava can't be reached."""
        with self._refresh_lock:
            rec = ctx.credentials.get(self.id)
            if not rec or rec.get("problem"):
                return None
            sec = rec["secret"]
            if sec.get("expires_at", 0) <= time.time() + REFRESH_MARGIN:
                app = self.app_credentials(ctx)
                if not app:
                    return None
                try:
                    res = ctx.http.post_form(TOKEN_URL, {"client_id": app[0], "client_secret": app[1],
                                                         "grant_type": "refresh_token",
                                                         "refresh_token": sec["refresh_token"]})
                except HttpError as e:
                    if e.code in (400, 401, 403):
                        def flag(r):
                            if r:
                                r["problem"] = "Strava no longer accepts the saved sign-in. Sign in again."
                            return r
                        ctx.credentials.update(self.id, flag)
                    print(f"[strava] token refresh failed: {e}")
                    return None
                sec = {"access_token": res["access_token"], "refresh_token": res["refresh_token"],
                       "expires_at": res["expires_at"]}

                def save(r):
                    if r:  # not if a disconnect landed meanwhile
                        r["secret"] = sec
                    return r
                ctx.credentials.update(self.id, save)
            acct = rec.get("account") or {}
            return {"access_token": sec["access_token"],
                    "athlete": {"firstname": acct.get("firstname"), "lastname": acct.get("lastname")}}

    def disconnect(self, ctx):
        """Also revokes the app's access at Strava (best effort), so nothing
        is left authorized after a disconnect."""
        rec = ctx.credentials.get(self.id)
        token = ((rec or {}).get("secret") or {}).get("access_token")
        if token:
            try:
                ctx.http.post_form(DEAUTHORIZE_URL, {"access_token": token})
            except (HttpError, ConnectorError) as e:
                print(f"[strava] deauthorize failed (ignored): {e}")
        super().disconnect(ctx)

    # --- pre-connector secrets/tokens.json --------------------------------
    def import_legacy(self, ctx):
        from .base import read_json
        path = ctx.legacy.get("strava_tokens")
        tokens = read_json(path, None) if path else None
        if not tokens or not tokens.get("refresh_token"):
            return None
        return {"method": "oauth", "account": _athlete_account(tokens.get("athlete")),
                "connectedAt": int(os.path.getmtime(path)), "importedFrom": "secrets/tokens.json",
                "secret": {"access_token": tokens.get("access_token"),
                           "refresh_token": tokens["refresh_token"],
                           "expires_at": tokens.get("expires_at", 0)}}

    def scrub_legacy(self, ctx):
        path = ctx.legacy.get("strava_tokens")
        if path and os.path.exists(path):
            os.remove(path)
