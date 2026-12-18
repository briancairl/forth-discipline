"""Unit tests for connectors/ (no network: a fake HTTP client answers)."""

import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.parse

sys.path.insert(0, os.path.dirname(__file__))
import connectors  # noqa: E402
from connectors.base import ConnectorError, HttpError, basic_auth  # noqa: E402


class FakeHttp:
    """Answers by (method, url without query) from `routes`; each value is a
    dict, an HttpError to raise, or a function(headers, form) -> either."""

    def __init__(self, routes=None):
        self.routes = dict(routes or {})
        self.calls = []

    def request_json(self, method, url, headers=None, form=None):
        self.calls.append((method, url, headers or {}, form))
        key = (method, url.split("?")[0])
        if key not in self.routes:
            raise AssertionError(f"unexpected request {key}")
        res = self.routes[key]
        if callable(res):
            res = res(headers or {}, form)
        if isinstance(res, Exception):
            raise res
        return res

    def get_json(self, url, headers=None):
        return self.request_json("GET", url, headers=headers)

    def post_form(self, url, fields, headers=None):
        return self.request_json("POST", url, headers=headers, form=fields)


class Env:
    def __init__(self, config=None, tokens=None, routes=None):
        self.dir = tempfile.mkdtemp()
        self.config_path = os.path.join(self.dir, "config.json")
        self.tokens_path = os.path.join(self.dir, "tokens.json")
        self.conn_path = os.path.join(self.dir, "connections.json")
        with open(self.config_path, "w") as f:
            json.dump(config or {}, f)
        if tokens is not None:
            with open(self.tokens_path, "w") as f:
                json.dump(tokens, f)
        self.http = FakeHttp(routes)
        self.ctx = connectors.ConnectorContext(
            credentials=connectors.CredentialStore(self.conn_path),
            app_config=connectors.AppConfig(self.config_path, threading.Lock()),
            http=self.http,
            legacy={"strava_tokens": self.tokens_path})
        self.reg = connectors.Registry(connectors.default_connectors())

    def config(self):
        with open(self.config_path) as f:
            return json.load(f)

    def connections(self):
        with open(self.conn_path) as f:
            return json.load(f)


LEGACY_CONFIG = {"client_id": "12345", "client_secret": "a" * 40, "port": 8081,
                 "access_password": "pw", "intervals_api_key": "ikey", "intervals_athlete_id": "i99",
                 "macrosfirst_api_token": "mf_live_x", "macrosfirst_push_targets": True}
LEGACY_TOKENS = {"access_token": "tok_access_1", "refresh_token": "tok_refresh_1", "expires_at": 4102444800,
                 "athlete": {"id": 7, "firstname": "Ann", "lastname": "Lee"}}


class LegacyImportTests(unittest.TestCase):
    def test_imports_once_and_leaves_originals(self):
        env = Env(LEGACY_CONFIG, LEGACY_TOKENS)
        done = connectors.import_legacy_credentials(env.ctx, env.reg)
        self.assertEqual(sorted(done), ["intervals", "macrosfirst", "strava"])
        conns = env.connections()["connections"]
        self.assertEqual(conns["strava"]["secret"]["refresh_token"], "tok_refresh_1")
        self.assertEqual(conns["strava"]["account"]["name"], "Ann Lee")
        self.assertEqual(conns["intervals"]["account"]["id"], "i99")
        self.assertEqual(conns["macrosfirst"]["secret"]["token"], "mf_live_x")
        # Nothing deleted on upgrade.
        self.assertEqual(env.config()["intervals_api_key"], "ikey")
        self.assertTrue(os.path.exists(env.tokens_path))
        # Owner-only file.
        self.assertEqual(os.stat(env.conn_path).st_mode & 0o777, 0o600)
        # Second run: nothing more, even after a disconnect.
        env.ctx.credentials.delete("macrosfirst")
        self.assertEqual(connectors.import_legacy_credentials(env.ctx, env.reg), [])
        self.assertIsNone(env.ctx.credentials.get("macrosfirst"))

    def test_placeholders_are_not_imported(self):
        env = Env({"client_id": "YOUR_STRAVA_CLIENT_ID", "intervals_api_key": "YOUR_INTERVALS_ICU_API_KEY",
                   "macrosfirst_api_token": ""})
        self.assertEqual(connectors.import_legacy_credentials(env.ctx, env.reg), [])
        self.assertFalse(env.reg["strava"].status(env.ctx)["appConfigured"])

    def test_existing_connection_wins_over_legacy(self):
        env = Env(LEGACY_CONFIG)
        env.ctx.credentials.put("intervals", {"method": "api_key", "account": {"id": "i1"},
                                              "secret": {"api_key": "new"}})
        connectors.import_legacy_credentials(env.ctx, env.reg)
        self.assertEqual(env.ctx.credentials.get("intervals")["secret"]["api_key"], "new")


class StravaTests(unittest.TestCase):
    def setUp(self):
        self.s = connectors.StravaConnector()

    def test_needs_app_setup_before_sign_in(self):
        env = Env({})
        self.assertFalse(self.s.auth_methods(env.ctx)[0]["ready"])
        with self.assertRaises(ConnectorError):
            self.s.authorize_url(env.ctx, "http://localhost:8081/connect/strava/callback", "st")
        setup = self.s.app_setup(env.ctx, "https://box.ts.net:8082")
        self.assertEqual(setup["values"][1]["value"], "box.ts.net")
        self.assertIn("box.ts.net", setup["note"])
        self.assertIsNone(self.s.app_setup(env.ctx, "http://localhost:8081")["note"])

    def test_save_app_setup_validates_and_writes_config(self):
        env = Env({"port": 9000})
        with self.assertRaises(ConnectorError):
            self.s.save_app_setup(env.ctx, {"client_id": "abc", "client_secret": "b" * 40})
        with self.assertRaises(ConnectorError):
            self.s.save_app_setup(env.ctx, {"client_id": "123", "client_secret": "short"})
        self.s.save_app_setup(env.ctx, {"client_id": " 123 ", "client_secret": "b" * 40})
        self.assertEqual(env.config(), {"port": 9000, "client_id": "123", "client_secret": "b" * 40})

    def test_changing_app_signs_out(self):
        env = Env(LEGACY_CONFIG, LEGACY_TOKENS)
        connectors.import_legacy_credentials(env.ctx, env.reg)
        self.assertFalse(self.s.save_app_setup(env.ctx, {"client_id": "12345", "client_secret": "c" * 40})["signedOut"])
        self.assertTrue(self.s.save_app_setup(env.ctx, {"client_id": "999", "client_secret": "c" * 40})["signedOut"])
        self.assertIsNone(env.ctx.credentials.get("strava"))

    def test_oauth_round_trip(self):
        env = Env(LEGACY_CONFIG, routes={("POST", "https://www.strava.com/oauth/token"): {
            "access_token": "A", "refresh_token": "R", "expires_at": 4102444800,
            "athlete": {"id": 1, "firstname": "Bo", "lastname": None}}})
        url = self.s.authorize_url(env.ctx, "http://h:1/connect/strava/callback", "STATE")
        q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
        self.assertEqual(q["client_id"], ["12345"])
        self.assertEqual(q["state"], ["STATE"])
        self.assertEqual(q["redirect_uri"], ["http://h:1/connect/strava/callback"])
        acct = self.s.complete_oauth(env.ctx, "CODE", "http://h:1/x", {"scope": "read,activity:read_all"})
        self.assertEqual(acct["name"], "Bo")
        self.assertEqual(env.http.calls[0][3]["code"], "CODE")
        st = self.s.status(env.ctx)
        self.assertTrue(st["connected"])
        self.assertNotIn("secret", json.dumps(st))

    def test_oauth_without_activity_scope_is_refused(self):
        env = Env(LEGACY_CONFIG)
        with self.assertRaises(ConnectorError):
            self.s.complete_oauth(env.ctx, "CODE", "http://h/x", {"scope": "read"})
        self.assertEqual(env.http.calls, [])

    def test_refresh_saves_rotated_token(self):
        expired = dict(LEGACY_TOKENS, expires_at=int(time.time()) - 10)
        env = Env(LEGACY_CONFIG, expired, routes={("POST", "https://www.strava.com/oauth/token"): {
            "access_token": "A2", "refresh_token": "R2", "expires_at": 4102444800}})
        connectors.import_legacy_credentials(env.ctx, env.reg)
        self.assertEqual(self.s.access(env.ctx)["access_token"], "A2")
        self.assertEqual(env.http.calls[0][3]["refresh_token"], "tok_refresh_1")
        self.assertEqual(env.ctx.credentials.get("strava")["secret"]["refresh_token"], "R2")
        # Fresh now: no second refresh.
        self.assertEqual(self.s.access(env.ctx)["athlete"]["firstname"], "Ann")
        self.assertEqual(len(env.http.calls), 1)

    def test_refused_refresh_flags_problem(self):
        expired = dict(LEGACY_TOKENS, expires_at=0)
        env = Env(LEGACY_CONFIG, expired, routes={
            ("POST", "https://www.strava.com/oauth/token"): HttpError(400, '{"message":"Bad Request"}')})
        connectors.import_legacy_credentials(env.ctx, env.reg)
        self.assertIsNone(self.s.access(env.ctx))
        st = self.s.status(env.ctx)
        self.assertFalse(st["connected"])
        self.assertIn("Sign in again", st["problem"])

    def test_disconnect_revokes_and_scrubs(self):
        env = Env(LEGACY_CONFIG, LEGACY_TOKENS, routes={
            ("POST", "https://www.strava.com/oauth/deauthorize"): HttpError(500, "down")})
        connectors.import_legacy_credentials(env.ctx, env.reg)
        self.s.disconnect(env.ctx)  # revoke failing doesn't block the disconnect
        self.assertEqual(env.http.calls[0][3], {"access_token": "tok_access_1"})
        self.assertIsNone(env.ctx.credentials.get("strava"))
        self.assertFalse(os.path.exists(env.tokens_path))
        self.assertEqual(env.config()["client_id"], "12345")  # the app setup stays


class IntervalsTests(unittest.TestCase):
    def setUp(self):
        self.c = connectors.IntervalsConnector()

    def athlete_route(self, good_key):
        def answer(headers, _form):
            if headers.get("Authorization") == basic_auth("API_KEY", good_key):
                return {"id": "i42", "name": "Cy"}
            return HttpError(401, "{}")
        return {("GET", "https://intervals.icu/api/v1/athlete/0"): answer}

    def test_api_key_connect_fills_in_athlete(self):
        env = Env({}, routes=self.athlete_route("K"))
        self.assertEqual([m["type"] for m in self.c.auth_methods(env.ctx)], ["api_key"])
        with self.assertRaises(ConnectorError):
            self.c.connect_fields(env.ctx, "api_key", {"api_key": "wrong"})
        self.assertIsNone(env.ctx.credentials.get("intervals"))
        self.assertEqual(self.c.connect_fields(env.ctx, "api_key", {"api_key": " K "}), {"id": "i42", "name": "Cy"})
        access = self.c.api_access(env.ctx)
        self.assertEqual(access["athlete_id"], "i42")
        self.assertEqual(access["headers"]["Authorization"], basic_auth("API_KEY", "K"))

    def test_oauth_offered_only_with_client(self):
        env = Env({"intervals_client_id": "55", "intervals_client_secret": "s"},
                  routes={("POST", "https://intervals.icu/api/oauth/token"):
                          {"access_token": "T", "scope": "ACTIVITY:READ", "athlete": {"id": "i7", "name": "Di"}}})
        self.assertEqual([m["type"] for m in self.c.auth_methods(env.ctx)], ["oauth", "api_key"])
        url = self.c.authorize_url(env.ctx, "http://h/cb", "S")
        self.assertTrue(url.startswith("https://intervals.icu/oauth/authorize?"))
        self.c.complete_oauth(env.ctx, "C", "http://h/cb", {})
        self.assertEqual(env.http.calls[0][3], {"client_id": "55", "client_secret": "s", "code": "C"})
        self.assertEqual(self.c.api_access(env.ctx),
                         {"athlete_id": "i7", "headers": {"Authorization": "Bearer T"}})

    def test_disconnect_scrubs_legacy_config(self):
        env = Env(LEGACY_CONFIG)
        connectors.import_legacy_credentials(env.ctx, env.reg)
        self.c.disconnect(env.ctx)
        cfg = env.config()
        self.assertNotIn("intervals_api_key", cfg)
        self.assertNotIn("intervals_athlete_id", cfg)
        self.assertEqual(cfg["macrosfirst_api_token"], "mf_live_x")
        self.assertIsNone(self.c.api_access(env.ctx))


class MacrosFirstTests(unittest.TestCase):
    def setUp(self):
        self.c = connectors.MacrosFirstConnector()

    def test_token_connect_checks_users_endpoint(self):
        def answer(headers, _form):
            if headers.get("Authorization") == "Bearer mf_live_ok":
                return {"eid": "u1", "email": "e@x", "has_nutritional_plan": True}
            return HttpError(401, "{}")
        env = Env({}, routes={("GET", "https://my.macrosfirst.com/v1/users/"): answer})
        with self.assertRaises(ConnectorError):
            self.c.connect_fields(env.ctx, "token", {"token": "mf_live_bad"})
        with self.assertRaises(ConnectorError):
            self.c.connect_fields(env.ctx, "token", {"token": "  "})
        acct = self.c.connect_fields(env.ctx, "token", {"token": "Bearer mf_live_ok"})
        self.assertEqual(acct["name"], "e@x")
        self.assertEqual(self.c.token(env.ctx), "mf_live_ok")

    def test_disconnect_keeps_settings(self):
        env = Env(LEGACY_CONFIG)
        connectors.import_legacy_credentials(env.ctx, env.reg)
        self.c.disconnect(env.ctx)
        cfg = env.config()
        self.assertNotIn("macrosfirst_api_token", cfg)
        self.assertTrue(cfg["macrosfirst_push_targets"])
        self.assertIsNone(self.c.token(env.ctx))


class AnthropicTests(unittest.TestCase):
    URL = "https://api.anthropic.com/v1/models"

    def setUp(self):
        self.c = connectors.AnthropicConnector()

    def test_key_checked_against_models_endpoint(self):
        def answer(headers, _form):
            if headers.get("x-api-key") == "sk-ant-good-1234" and headers.get("anthropic-version"):
                return {"data": [{"id": "claude-opus-5-5"}]}
            return HttpError(401, '{"error":{"message":"invalid x-api-key"}}')
        env = Env({}, routes={("GET", self.URL): answer})
        with self.assertRaises(ConnectorError):
            self.c.connect_fields(env.ctx, "api_key", {"api_key": "sk-ant-bad"})
        with self.assertRaises(ConnectorError):
            self.c.connect_fields(env.ctx, "api_key", {"api_key": " "})
        acct = self.c.connect_fields(env.ctx, "api_key", {"api_key": " sk-ant-good-1234 "})
        self.assertEqual(acct["name"], "key ending …1234")
        self.assertEqual(self.c.api_key(env.ctx), "sk-ant-good-1234")
        blob = json.dumps(self.c.describe(env.ctx, "http://localhost:8081"))
        self.assertNotIn("sk-ant-good", blob)
        self.assertTrue(self.c.status(env.ctx)["connected"])

    def test_server_error_is_502_and_disconnect_forgets(self):
        env = Env({}, routes={("GET", self.URL): HttpError(500, "")})
        with self.assertRaises(ConnectorError) as cm:
            self.c.connect_fields(env.ctx, "api_key", {"api_key": "sk-ant-x"})
        self.assertEqual(cm.exception.status, 502)
        env.ctx.credentials.put("anthropic", {"method": "api_key", "secret": {"api_key": "k"}})
        self.c.disconnect(env.ctx)
        self.assertIsNone(self.c.api_key(env.ctx))


class OAuthStateTests(unittest.TestCase):
    def test_single_use_and_bound_to_connector(self):
        states = connectors.OAuthStates()
        s = states.create("strava", "http://h/cb")
        self.assertIsNone(states.consume("intervals", s))
        s = states.create("strava", "http://h/cb")
        self.assertEqual(states.consume("strava", s)["redirect_uri"], "http://h/cb")
        self.assertIsNone(states.consume("strava", s))
        self.assertIsNone(states.consume("strava", None))


class DescribeTests(unittest.TestCase):
    def test_describe_never_includes_secrets(self):
        env = Env(LEGACY_CONFIG, LEGACY_TOKENS)
        connectors.import_legacy_credentials(env.ctx, env.reg)
        blob = json.dumps([c.describe(env.ctx, "http://localhost:8081") for c in env.reg.all()])
        for secret in ("tok_refresh_1", "tok_access_1", "ikey", "mf_live_x", "a" * 40):
            self.assertNotIn(secret, blob)


if __name__ == "__main__":
    unittest.main()
