"""intervals.icu: fitness/fatigue (CTL/ATL/TSB), wellness, and activities as a
fallback on days Strava has none.

Two ways in:
- API key (always offered): the user copies the key from intervals.icu →
  Settings → Developer Settings and pastes it. It's checked against
  GET /api/v1/athlete/0 (0 = whoever owns the key), which also fills in the
  athlete ID and name, so nobody has to look those up.
- "Sign in with intervals.icu" (OAuth), offered once the app has an OAuth
  client from intervals.icu (config.json: intervals_client_id /
  intervals_client_secret; intervals.icu issues these on request). That's
  the route for a hosted, multi-user app. The API takes the resulting token
  as a Bearer token.
"""

import urllib.parse

from .base import Connector, ConnectorError, HttpError, basic_auth, field, is_placeholder

API = "https://intervals.icu/api/v1"
AUTHORIZE_URL = "https://intervals.icu/oauth/authorize"
TOKEN_URL = "https://intervals.icu/api/oauth/token"
SETTINGS_URL = "https://intervals.icu/settings"
DEFAULT_SCOPE = "ACTIVITY:READ,WELLNESS:READ"


class IntervalsConnector(Connector):
    id = "intervals"
    name = "intervals.icu"
    category = "fitness"
    description = ("Fitness, fatigue and form (CTL/ATL/TSB) for the recovery buffer, and activity "
                   "calories on days Strava has nothing. Optional.")
    provides = ("fitness & fatigue", "wellness", "activities (fallback)")
    home_url = "https://intervals.icu"

    def _oauth_client(self, ctx):
        cid = ctx.app_config.get("intervals_client_id")
        secret = ctx.app_config.get("intervals_client_secret")
        if is_placeholder(cid) or is_placeholder(secret):
            return None
        return str(cid), str(secret)

    def auth_methods(self, ctx):
        methods = []
        if self._oauth_client(ctx):
            methods.append({"type": "oauth", "label": "Sign in with intervals.icu", "ready": True,
                            "startUrl": f"/connect/{self.id}/start"})
        methods.append({
            "type": "api_key", "label": "Connect with an API key",
            "steps": [
                "Open intervals.icu → Settings and scroll to Developer Settings.",
                "Click to show your API key (generate one if there's none) and copy it.",
                "Paste it below. The athlete ID is filled in for you.",
            ],
            "helpUrl": SETTINGS_URL, "helpLabel": "Open intervals.icu settings",
            "fields": [{"name": "api_key", "label": "API key", "secret": True}],
        })
        return methods

    def _verify(self, ctx, headers):
        try:
            athlete = ctx.http.get_json(f"{API}/athlete/0", headers=headers)
        except HttpError as e:
            if e.code in (401, 403):
                raise ConnectorError("intervals.icu didn't accept that API key. Copy it again from "
                                     "Settings → Developer Settings.") from None
            raise ConnectorError(f"intervals.icu answered with an error ({e.code}).", 502) from None
        if not athlete.get("id"):
            raise ConnectorError("intervals.icu didn't say whose key that is.", 502)
        return {"id": str(athlete["id"]), "name": athlete.get("name")}

    def connect_fields(self, ctx, method, fields):
        if method != "api_key":
            raise ConnectorError(f"Unknown method {method!r}.")
        key = field(fields, "api_key", "API key")
        account = self._verify(ctx, {"Authorization": basic_auth("API_KEY", key)})
        self._save(ctx, "api_key", account, {"api_key": key})
        return account

    def authorize_url(self, ctx, redirect_uri, state):
        client = self._oauth_client(ctx)
        if not client:
            raise ConnectorError("Sign-in with intervals.icu isn't set up on this server; use an API key.", 409)
        scope = ctx.app_config.get("intervals_oauth_scope") or DEFAULT_SCOPE
        return AUTHORIZE_URL + "?" + urllib.parse.urlencode({
            "client_id": client[0], "redirect_uri": redirect_uri, "scope": scope,
            "response_type": "code", "state": state,
        })

    def complete_oauth(self, ctx, code, redirect_uri, params):
        client = self._oauth_client(ctx)
        if not client:
            raise ConnectorError("Sign-in with intervals.icu isn't set up on this server.", 409)
        try:
            res = ctx.http.post_form(TOKEN_URL, {"client_id": client[0], "client_secret": client[1],
                                                 "code": code})
        except HttpError as e:
            raise ConnectorError(f"intervals.icu refused the sign-in ({e.code}).", 502) from None
        token = res.get("access_token")
        if not token:
            raise ConnectorError("intervals.icu didn't return an access token.", 502)
        athlete = res.get("athlete") or {}
        if athlete.get("id"):
            account = {"id": str(athlete["id"]), "name": athlete.get("name")}
        else:
            account = self._verify(ctx, {"Authorization": f"Bearer {token}"})
        self._save(ctx, "oauth", account, {"access_token": token}, scope=res.get("scope"))
        return account

    # --- for the sync code ------------------------------------------------
    def api_access(self, ctx):
        """{"athlete_id", "headers"} for calls to the intervals.icu API, or
        None when not connected."""
        rec = ctx.credentials.get(self.id)
        if not rec:
            return None
        sec = rec.get("secret") or {}
        if sec.get("access_token"):
            headers = {"Authorization": f"Bearer {sec['access_token']}"}
        elif sec.get("api_key"):
            headers = {"Authorization": basic_auth("API_KEY", sec["api_key"])}
        else:
            return None
        return {"athlete_id": (rec.get("account") or {}).get("id") or "0", "headers": headers}

    # --- pre-connector config.json fields ---------------------------------
    def import_legacy(self, ctx):
        key = ctx.app_config.get("intervals_api_key")
        if is_placeholder(key):
            return None
        athlete_id = str(ctx.app_config.get("intervals_athlete_id") or "0")
        return {"method": "api_key", "account": {"id": athlete_id, "name": None},
                "connectedAt": None, "importedFrom": "configs/config.json",
                "secret": {"api_key": key}}

    def scrub_legacy(self, ctx):
        ctx.app_config.update({"intervals_api_key": None, "intervals_athlete_id": None})
