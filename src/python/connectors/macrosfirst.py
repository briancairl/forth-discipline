"""MacrosFirst: the daily food log (and, opt-in, where targets are pushed).

MacrosFirst's API has no OAuth: it takes a personal access token (mf_live_…)
as a Bearer token. Connecting is: open the token page, create one, paste it.
The token is checked against GET /v1/users/ before it's saved, which also
gives the account's email to show.

The sync time and the push-targets switch stay in config.json
(macrosfirst_sync_time, macrosfirst_push_targets): they're settings, not
credentials.
"""

from .base import Connector, ConnectorError, HttpError, field, is_placeholder

API = "https://my.macrosfirst.com"
TOKENS_URL = "https://app.macrosfirst.com/personal-access-tokens"


class MacrosFirstConnector(Connector):
    id = "macrosfirst"
    name = "MacrosFirst"
    category = "nutrition"
    description = ("Your daily food log: calories, protein, carbs and fat, synced every night. "
                   "Can also receive this app's daily targets.")
    provides = ("food log", "targets (optional)")
    home_url = "https://macrosfirst.com"

    def auth_methods(self, ctx):
        return [{
            "type": "token", "label": "Connect with a personal access token",
            "steps": [
                "Open MacrosFirst's personal access tokens page and sign in.",
                "Create a token (any name, e.g. \"Fourth Discipline\") and copy it. It starts with mf_live_.",
                "Paste it below.",
            ],
            "helpUrl": TOKENS_URL, "helpLabel": "Open MacrosFirst tokens",
            "fields": [{"name": "token", "label": "Personal access token", "secret": True,
                        "placeholder": "mf_live_…"}],
        }]

    def connect_fields(self, ctx, method, fields):
        if method != "token":
            raise ConnectorError(f"Unknown method {method!r}.")
        token = field(fields, "token", "Personal access token")
        if token.lower().startswith("bearer "):
            token = token[7:].strip()
        try:
            user = ctx.http.get_json(f"{API}/v1/users/", headers={"Authorization": f"Bearer {token}"})
        except HttpError as e:
            if e.code in (401, 403):
                raise ConnectorError("MacrosFirst didn't accept that token. Check it was copied whole, "
                                     "or create a new one.") from None
            raise ConnectorError(f"MacrosFirst answered with an error ({e.code}).", 502) from None
        account = {"id": user.get("eid"), "name": user.get("email"),
                   "hasNutritionalPlan": bool(user.get("has_nutritional_plan"))}
        self._save(ctx, "token", account, {"token": token})
        return account

    def token(self, ctx):
        rec = ctx.credentials.get(self.id)
        return ((rec or {}).get("secret") or {}).get("token")

    def import_legacy(self, ctx):
        token = ctx.app_config.get("macrosfirst_api_token")
        if is_placeholder(token):
            return None
        return {"method": "token", "account": {"id": None, "name": None}, "connectedAt": None,
                "importedFrom": "configs/config.json", "secret": {"token": token}}

    def scrub_legacy(self, ctx):
        ctx.app_config.update({"macrosfirst_api_token": None})
