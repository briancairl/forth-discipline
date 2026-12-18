"""Claude (the Anthropic API): powers the AI coach (coach.py).

No OAuth: the athlete pastes an API key from the Claude Console. The key is
checked with GET /v1/models before it's saved (free: lists models, runs
nothing), and only its last four characters are ever shown back.

What the coach sends to the API (a summary of training, recovery, food and
weight, plus answers to drill-down questions) is described on the Coach
panel; nothing is sent until the athlete asks for a review.
"""

from .base import Connector, ConnectorError, HttpError, field

API = "https://api.anthropic.com"
API_VERSION = "2026-10-21"
KEYS_URL = "https://platform.claude.com/settings/keys"


def api_headers(key):
    return {"x-api-key": key, "anthropic-version": API_VERSION}


class AnthropicConnector(Connector):
    id = "anthropic"
    name = "Claude (Anthropic API)"
    category = "coach"
    description = ("Powers the AI coach: reviews your training, recovery, fueling and race goals and "
                   "suggests changes. Optional; the coach's rule-based checks work without it. "
                   "Billed to your Anthropic account per review.")
    provides = ("AI coach",)
    home_url = "https://platform.claude.com"

    def auth_methods(self, ctx):
        return [{
            "type": "api_key", "label": "Connect with an API key",
            "steps": [
                "Open the Claude Console's API keys page and sign in (or create an account).",
                "Create a key (any name, e.g. \"Fourth Discipline coach\") and copy it. It starts with sk-ant-.",
                "Paste it below. Each coach review is billed to that account.",
            ],
            "helpUrl": KEYS_URL, "helpLabel": "Open Claude Console keys",
            "fields": [{"name": "api_key", "label": "API key", "secret": True, "placeholder": "sk-ant-…"}],
        }]

    def connect_fields(self, ctx, method, fields):
        if method != "api_key":
            raise ConnectorError(f"Unknown method {method!r}.")
        key = field(fields, "api_key", "API key")
        try:
            ctx.http.get_json(f"{API}/v1/models?limit=1", headers=api_headers(key))
        except HttpError as e:
            if e.code in (401, 403):
                raise ConnectorError("The Anthropic API didn't accept that key. Check it was copied whole, "
                                     "or create a new one.") from None
            raise ConnectorError(f"The Anthropic API answered with an error ({e.code}).", 502) from None
        account = {"id": None, "name": f"key ending …{key[-4:]}"}
        self._save(ctx, "api_key", account, {"api_key": key})
        return account

    def api_key(self, ctx):
        rec = ctx.credentials.get(self.id)
        return ((rec or {}).get("secret") or {}).get("api_key")
