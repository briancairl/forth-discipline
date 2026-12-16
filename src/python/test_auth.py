"""Tests for the in-app sign-in (auth.py) and its routes in server.py.
Run: python3 -m unittest discover -s src/python -p 'test_*.py'"""

import http.client
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import auth  # noqa: E402


class Clock:
    def __init__(self, t=1_800_000_000):
        self.t = t

    def __call__(self):
        return self.t


class AuthTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.path = os.path.join(self.dir, "secrets", "auth.json")
        self.announced = []
        self.clock = Clock()
        self.auth = auth.Auth(self.path, announce=self.announced.append, clock=self.clock)

    def tearDown(self):
        shutil.rmtree(self.dir)

    def create(self, user="athlete", pw="correct horse", addr="10.0.0.2"):
        return self.auth.create_account(self.auth.setup_code(), user, pw, "Mozilla/5.0 (iPhone) Safari/605", addr)

    def test_password_hash_round_trip(self):
        h = auth.hash_password("s3cret-pass")
        self.assertTrue(auth.verify_password("s3cret-pass", h))
        self.assertFalse(auth.verify_password("s3cret-pasS", h))
        self.assertNotIn("s3cret", h)
        self.assertFalse(auth.verify_password("x", "garbage"))

    def test_setup_code_is_announced_once_and_required(self):
        code = self.auth.setup_code()
        self.assertEqual(self.auth.setup_code(), code)
        self.assertEqual(self.announced, [code])
        with self.assertRaises(auth.AuthError) as e:
            self.auth.create_account("AAAA-AAAA", "athlete", "correct horse")
        self.assertEqual(e.exception.status, 403)
        self.assertFalse(self.auth.has_account())
        # Lowercase and without the dash is accepted.
        token = self.auth.create_account(code.lower().replace("-", ""), " athlete ", "correct horse")
        self.assertTrue(self.auth.has_account())
        self.assertEqual(self.auth.username(), "athlete")
        self.assertIsNotNone(self.auth.session(token))
        self.assertIsNone(self.auth.setup_code())

    def test_account_file_has_no_plain_password_or_token(self):
        token = self.create()
        with open(self.path) as f:
            raw = f.read()
        self.assertNotIn("correct horse", raw)
        self.assertNotIn(token, raw)
        self.assertEqual(os.stat(self.path).st_mode & 0o777, 0o600)

    def test_second_account_refused(self):
        self.create()
        with self.assertRaises(auth.AuthError) as e:
            self.auth.create_account("whatever", "other", "another password")
        self.assertEqual(e.exception.status, 409)

    def test_password_rules(self):
        with self.assertRaises(auth.AuthError):
            self.auth.create_account(self.auth.setup_code(), "athlete", "short")
        with self.assertRaises(auth.AuthError):
            self.auth.create_account(self.auth.setup_code(), "  ", "long enough pw")

    def test_sign_in_and_out(self):
        self.create()
        with self.assertRaises(auth.AuthError) as e:
            self.auth.sign_in("athlete", "wrong password")
        self.assertEqual(e.exception.status, 401)
        with self.assertRaises(auth.AuthError):
            self.auth.sign_in("someone", "correct horse")
        token = self.auth.sign_in("athlete", "correct horse", "Mozilla/5.0 (Macintosh; Mac OS X) Chrome/120 Safari/537")
        sess = self.auth.session(token)
        self.assertEqual(sess["device"], "Chrome on Mac")
        self.auth.sign_out(token)
        self.assertIsNone(self.auth.session(token))
        self.assertIsNone(self.auth.session("not-a-token"))
        self.assertIsNone(self.auth.session(None))

    def test_sessions_expire(self):
        token = self.create()
        self.clock.t += auth.SESSION_LIFETIME + 1
        self.assertIsNone(self.auth.session(token))

    def test_rate_limit(self):
        self.create()
        for _ in range(auth.MAX_FAILS):
            with self.assertRaises(auth.AuthError):
                self.auth.sign_in("athlete", "nope", address="1.2.3.4")
        with self.assertRaises(auth.AuthError) as e:
            self.auth.sign_in("athlete", "correct horse", address="1.2.3.4")
        self.assertEqual(e.exception.status, 429)
        # Another address isn't affected; the window passes.
        self.auth.sign_in("athlete", "correct horse", address="5.6.7.8")
        self.clock.t += auth.FAIL_WINDOW + 1
        self.auth.sign_in("athlete", "correct horse", address="1.2.3.4")

    def test_setup_code_guesses_rate_limited(self):
        self.auth.setup_code()
        for _ in range(auth.MAX_FAILS):
            with self.assertRaises(auth.AuthError):
                self.auth.create_account("ZZZZ-ZZZZ", "athlete", "correct horse", address="9.9.9.9")
        with self.assertRaises(auth.AuthError) as e:
            self.auth.create_account(self.auth.setup_code(), "athlete", "correct horse", address="9.9.9.9")
        self.assertEqual(e.exception.status, 429)

    def test_change_password_signs_out_others(self):
        mine = self.create()
        other = self.auth.sign_in("athlete", "correct horse")
        with self.assertRaises(auth.AuthError):
            self.auth.change_password(mine, "wrong", "brand new pw")
        self.auth.change_password(mine, "correct horse", "brand new pw")
        self.assertIsNotNone(self.auth.session(mine))
        self.assertIsNone(self.auth.session(other))
        self.auth.sign_in("athlete", "brand new pw")
        with self.assertRaises(auth.AuthError):
            self.auth.sign_in("athlete", "correct horse")

    def test_list_revoke_and_sign_out_others(self):
        mine = self.create()
        a = self.auth.sign_in("athlete", "correct horse")
        self.auth.sign_in("athlete", "correct horse")
        sessions = self.auth.list_sessions(mine)
        self.assertEqual(len(sessions), 3)
        self.assertTrue(sessions[0]["current"])
        a_id = self.auth.session(a)["id"]
        with self.assertRaises(auth.AuthError):
            self.auth.revoke(mine, sessions[0]["id"])  # not this device
        self.auth.revoke(mine, a_id)
        self.assertIsNone(self.auth.session(a))
        self.assertEqual(self.auth.sign_out_others(mine), 1)
        self.assertEqual(len(self.auth.list_sessions(mine)), 1)

    def test_reset_and_external_delete(self):
        token = self.create()
        os.remove(self.path)  # e.g. --reset-login from another process
        self.assertIsNone(self.auth.session(token))
        self.assertFalse(self.auth.has_account())
        self.assertIsNotNone(self.auth.setup_code())
        self.assertEqual(len(self.announced), 2)

    def test_import_legacy(self):
        self.auth.setup_code()
        self.assertTrue(self.auth.import_legacy("athlete", "old-basic-pw"))
        self.assertIsNone(self.auth.setup_code())
        self.auth.sign_in("athlete", "old-basic-pw")
        self.assertFalse(self.auth.import_legacy("x", "y"))

    def test_set_password_locally(self):
        # No account: creates one, no setup code needed, setup mode ends.
        self.assertEqual(self.auth.set_password_locally("first-pass-1", "kim"), "kim")
        self.assertTrue(self.auth.has_account())
        self.assertIsNone(self.auth.setup_code())
        token = self.auth.sign_in("kim", "first-pass-1")
        # Existing account: keeps the username, replaces the password, signs everyone out.
        self.assertEqual(self.auth.set_password_locally("second-pass-2", "ignored"), "kim")
        self.assertIsNone(self.auth.session(token))
        with self.assertRaises(auth.AuthError):
            self.auth.sign_in("kim", "first-pass-1")
        self.assertTrue(self.auth.sign_in("kim", "second-pass-2"))
        with self.assertRaises(auth.AuthError):
            self.auth.set_password_locally("short")
        with open(self.path) as f:
            self.assertNotIn("second-pass-2", f.read())

    def test_helpers(self):
        self.assertEqual(auth.read_cookie("a=1; fd_session=abc; b=2"), "abc")
        self.assertIsNone(auth.read_cookie("a=1"))
        self.assertIn("HttpOnly", auth.session_cookie("t", False))
        self.assertIn("SameSite=Lax", auth.session_cookie("t", False))
        self.assertIn("Secure", auth.session_cookie("t", True))
        self.assertNotIn("Secure", auth.session_cookie("t", False))
        for bad in ("https://evil.example", "//evil.example", "/\\evil", "javascript:x", ""):
            self.assertEqual(auth.safe_next(bad), "/")
        self.assertEqual(auth.safe_next("/connect/strava/callback?code=1"), "/connect/strava/callback?code=1")


class ServerAuthTests(unittest.TestCase):
    """Runs the real Handler on a free port with a throwaway data dir."""

    @classmethod
    def setUpClass(cls):
        cls.data = tempfile.mkdtemp()
        os.makedirs(os.path.join(cls.data, "configs"))
        with open(os.path.join(cls.data, "configs", "config.json"), "w") as f:
            json.dump({"access_username": "athlete", "access_password": "legacy-pw"}, f)
        os.environ["EB_DATA_DIR"] = cls.data
        sys.modules.pop("server", None)
        import server
        cls.server_mod = server
        server.AUTH.announce = lambda code: None
        cls.msg = server.migrate_legacy_login()
        cls.httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        os.environ.pop("EB_DATA_DIR", None)
        shutil.rmtree(cls.data)

    def req(self, method, path, body=None, cookie=None, origin=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {}
        if body is not None:
            headers["Content-Type"] = "application/json"
        if cookie:
            headers["Cookie"] = f"fd_session={cookie}"
        if origin:
            headers["Origin"] = origin
        conn.request(method, path, body=json.dumps(body) if body is not None else None, headers=headers)
        res = conn.getresponse()
        data = res.read()
        conn.close()
        return res, data

    def sign_in(self):
        res, _ = self.req("POST", "/api/auth/signin", {"username": "athlete", "password": "legacy-pw"})
        self.assertEqual(res.status, 200)
        return auth.read_cookie(res.getheader("Set-Cookie"))

    def test_legacy_login_moved_out_of_config(self):
        self.assertIn("Moved your existing login", self.msg)
        with open(os.path.join(self.data, "configs", "config.json")) as f:
            cfg = json.load(f)
        self.assertNotIn("access_password", cfg)
        self.assertNotIn("access_username", cfg)

    def test_no_basic_auth_popup(self):
        res, body = self.req("GET", "/api/store?key=profile")
        self.assertEqual(res.status, 401)
        self.assertIsNone(res.getheader("WWW-Authenticate"))
        self.assertTrue(json.loads(body)["signin"])

    def test_pages_redirect_to_signin(self):
        res, _ = self.req("GET", "/")
        self.assertEqual(res.status, 302)
        self.assertEqual(res.getheader("Location"), "/signin")
        res, _ = self.req("GET", "/connect/strava/callback?code=abc&state=x")
        self.assertEqual(res.getheader("Location"),
                         "/signin?next=%2Fconnect%2Fstrava%2Fcallback%3Fcode%3Dabc%26state%3Dx")

    def test_open_routes(self):
        res, body = self.req("GET", "/signin")
        self.assertEqual(res.status, 200)
        self.assertIn(b"Create your account", body)
        res, body = self.req("GET", "/api/auth/state")
        self.assertEqual(json.loads(body), {"mode": "signin", "signedIn": False})
        res, _ = self.req("GET", "/manifest.json")
        self.assertEqual(res.status, 200)

    def test_cookie_session(self):
        token = self.sign_in()
        res, _ = self.req("GET", "/", cookie=token)
        self.assertEqual(res.status, 200)
        res, body = self.req("GET", "/api/auth/account", cookie=token)
        self.assertEqual(json.loads(body)["username"], "athlete")
        res, _ = self.req("GET", "/signin?next=/%3Ftab%3Dsetup", cookie=token)
        self.assertEqual((res.status, res.getheader("Location")), (302, "/?tab=setup"))
        res, _ = self.req("POST", "/api/auth/signout", {}, cookie=token)
        self.assertIn("Max-Age=0", res.getheader("Set-Cookie"))
        res, _ = self.req("GET", "/api/auth/account", cookie=token)
        self.assertEqual(res.status, 401)

    def test_wrong_password(self):
        res, body = self.req("POST", "/api/auth/signin", {"username": "athlete", "password": "nope"})
        self.assertEqual(res.status, 401)
        self.assertIsNone(res.getheader("Set-Cookie"))

    def test_cross_site_post_refused(self):
        token = self.sign_in()
        res, _ = self.req("POST", "/api/auth/signout-others", {}, cookie=token, origin="https://evil.example")
        self.assertEqual(res.status, 403)
        res, _ = self.req("POST", "/api/auth/signout-others", {}, cookie=token, origin=f"http://127.0.0.1:{self.port}")
        self.assertEqual(res.status, 200)


class LocalSetupTests(unittest.TestCase):
    """No account yet: the person at this computer creates it without the
    setup code; anything else still needs it."""

    @classmethod
    def setUpClass(cls):
        cls.data = tempfile.mkdtemp()
        os.makedirs(os.path.join(cls.data, "configs"))
        with open(os.path.join(cls.data, "configs", "config.json"), "w") as f:
            json.dump({"port": 8081}, f)
        os.environ["EB_DATA_DIR"] = cls.data
        sys.modules.pop("server", None)
        import server
        cls.server_mod = server
        server.AUTH.announce = lambda code: None
        cls.httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        os.environ.pop("EB_DATA_DIR", None)
        shutil.rmtree(cls.data)

    def setUp(self):
        self.server_mod.AUTH.reset()
        self.server_mod.AUTH.limiter = auth.FailureLimiter()

    def req(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = dict(headers or {})
        if body is not None:
            h["Content-Type"] = "application/json"
        conn.request(method, path, body=json.dumps(body) if body is not None else None, headers=h)
        res = conn.getresponse()
        data = res.read()
        conn.close()
        return res, (json.loads(data) if data and res.getheader("Content-Type", "").startswith("application/json") else data)

    def setup_body(self, code=None):
        return {"code": code, "username": "kim", "password": "a-long-password"}

    def test_state_from_this_computer_needs_no_code(self):
        for host in (f"127.0.0.1:{self.port}", f"localhost:{self.port}"):
            res, data = self.req("GET", "/api/auth/state", headers={"Host": host})
            self.assertEqual((data["mode"], data["codeRequired"]), ("setup", False), host)

    def test_create_account_on_this_computer_without_code(self):
        res, data = self.req("POST", "/api/auth/setup", self.setup_body(), headers={"Host": f"localhost:{self.port}"})
        self.assertEqual(res.status, 200, data)
        self.assertIn("fd_session=", res.getheader("Set-Cookie"))
        self.assertEqual(self.server_mod.AUTH.username(), "kim")
        res, data = self.req("GET", "/api/auth/state")
        self.assertEqual(data["mode"], "signin")
        # Only one account, ever.
        res, _ = self.req("POST", "/api/auth/setup", self.setup_body())
        self.assertEqual(res.status, 409)

    def test_proxied_request_still_needs_the_code(self):
        for header in ({"X-Forwarded-For": "203.0.113.9"}, {"Forwarded": "for=203.0.113.9"}, {"X-Real-IP": "203.0.113.9"}):
            res, data = self.req("GET", "/api/auth/state", headers=header)
            self.assertTrue(data["codeRequired"], header)
            res, _ = self.req("POST", "/api/auth/setup", self.setup_body(), headers=header)
            self.assertEqual(res.status, 403, header)
        self.assertFalse(self.server_mod.AUTH.has_account())

    def test_other_host_name_still_needs_the_code(self):
        # A web page can make a browser reach this server under its own domain
        # name (DNS rebinding): only localhost names count as this computer.
        res, data = self.req("GET", "/api/auth/state", headers={"Host": "evil.example"})
        self.assertTrue(data["codeRequired"])
        res, _ = self.req("POST", "/api/auth/setup", self.setup_body(), headers={"Host": "evil.example"})
        self.assertEqual(res.status, 403)
        # ...but the right setup code works from anywhere, as before.
        code = self.server_mod.AUTH.setup_code()
        res, _ = self.req("POST", "/api/auth/setup", self.setup_body(code), headers={"Host": "evil.example"})
        self.assertEqual(res.status, 200)

    def test_cross_site_post_refused(self):
        res, _ = self.req("POST", "/api/auth/setup", self.setup_body(),
                          headers={"Host": f"localhost:{self.port}", "Origin": "https://evil.example"})
        self.assertEqual(res.status, 403)
        self.assertFalse(self.server_mod.AUTH.has_account())


if __name__ == "__main__":
    unittest.main()
