"""Tests for updates.py and the Windows launcher's `update`, against a fake
GitHub on localhost (synthetic data only, no network)."""

import hashlib
import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)

import updates  # noqa: E402

INSTALLER = b"MZ fake installer bytes " * 1000


class FakeGitHub:
    """Serves /repos/<repo>/releases/latest, /repos/<repo>/compare/<a>...main
    and the release's files under /dl/."""

    def __init__(self):
        self.release = None
        self.compare = {}
        self.files = {}
        fake = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                if self.path.endswith("/releases/latest") and fake.release is not None:
                    return self._send(json.dumps(fake.release).encode(), "application/json")
                if "/compare/" in self.path:
                    base = self.path.split("/compare/")[1].split("...")[0]
                    if base in fake.compare:
                        return self._send(json.dumps(fake.compare[base]).encode(), "application/json")
                if self.path in fake.files:
                    return self._send(fake.files[self.path], "application/octet-stream")
                self.send_response(404)
                self.end_headers()

            def _send(self, body, ctype):
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        self.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def publish(self, tag, installer=INSTALLER, checksum=None):
        self.files = {"/dl/FourthDiscipline-Setup.exe": installer,
                      "/dl/FourthDiscipline-Setup.exe.sha256":
                          f"{checksum or hashlib.sha256(installer).hexdigest()}  FourthDiscipline-Setup.exe".encode()}
        self.release = {"tag_name": tag, "html_url": f"https://example/releases/{tag}", "body": "What's new",
                        "published_at": "2026-12-17T00:00:00Z", "assets": [
                            {"name": "FourthDiscipline-Setup.exe", "size": len(installer),
                             "browser_download_url": f"{self.base}/dl/FourthDiscipline-Setup.exe"},
                            {"name": "FourthDiscipline-Setup.exe.sha256",
                             "browser_download_url": f"{self.base}/dl/FourthDiscipline-Setup.exe.sha256"}]}

    def stop(self):
        self.httpd.shutdown()
        self.httpd.server_close()


class UpdatesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.gh = FakeGitHub()

    @classmethod
    def tearDownClass(cls):
        cls.gh.stop()

    def setUp(self):
        self.env = {k: os.environ.get(k) for k in ("EB_UPDATE_API", "EB_UPDATE_DOWNLOAD_PREFIX")}
        os.environ["EB_UPDATE_API"] = self.gh.base
        os.environ["EB_UPDATE_DOWNLOAD_PREFIX"] = f"{self.gh.base}/dl/"
        self.tmp = tempfile.mkdtemp()

    def tearDown(self):
        for k, v in self.env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        shutil.rmtree(self.tmp)

    def test_versions(self):
        self.assertEqual(updates.parse_version("v2026.12.16.9"), (2026, 12, 16, 9))
        self.assertEqual(updates.parse_version("0.0.1-dev.abc1234"), (0, 0, 1))
        self.assertIsNone(updates.parse_version("latest"))
        self.assertTrue(updates.is_newer("2026.12.17.1", "2026.12.16.9"))
        self.assertTrue(updates.is_newer("2026.12.16.10", "2026.12.16.9"))  # numeric, not text
        self.assertFalse(updates.is_newer("2026.12.16.9", "2026.12.16.9"))
        self.assertFalse(updates.is_newer("2026.12.15.1", "2026.12.16.9"))
        self.assertTrue(updates.is_newer("2026.1.1.1", "0.0.1-dev.abc1234"))
        self.assertFalse(updates.is_newer("nonsense", "1.0"))

    def test_check_release(self):
        self.gh.publish("v2026.12.17.1")
        r = updates.check_release("2026.12.16.9")
        self.assertTrue(r["available"])
        self.assertEqual((r["latest"], r["notes"]), ("2026.12.17.1", "What's new"))
        self.assertFalse(updates.check_release("2026.12.17.1")["available"])

    def test_release_without_installer_is_not_offered(self):
        self.gh.publish("v2026.12.17.1")
        self.gh.release["assets"] = []
        self.assertFalse(updates.check_release("2026.12.16.9")["available"])

    def test_unreachable(self):
        os.environ["EB_UPDATE_API"] = "http://127.0.0.1:9"
        with self.assertRaises(updates.UpdateError):
            updates.check_release("1.0")

    def test_download_verified(self):
        self.gh.publish("v2026.12.17.1")
        open(os.path.join(self.tmp, "FourthDiscipline-Setup-v2026.12.16.9.exe"), "wb").close()
        path = updates.download_installer(updates.latest_release(), self.tmp)
        with open(path, "rb") as f:
            self.assertEqual(f.read(), INSTALLER)
        self.assertEqual(os.listdir(self.tmp), [os.path.basename(path)])  # the older download is gone

    def test_checksum_mismatch_is_refused(self):
        self.gh.publish("v2026.12.17.1", checksum="0" * 64)
        with self.assertRaisesRegex(updates.UpdateError, "doesn't match"):
            updates.download_installer(updates.latest_release(), self.tmp)
        self.assertEqual(os.listdir(self.tmp), [])

    def test_installer_from_elsewhere_is_refused(self):
        self.gh.publish("v2026.12.17.1")
        os.environ.pop("EB_UPDATE_DOWNLOAD_PREFIX")  # back to github.com/<repo>/releases/download/
        with self.assertRaisesRegex(updates.UpdateError, "Refusing"):
            updates.download_installer(updates.latest_release(), self.tmp)

    def make_git(self, packed=False):
        git = os.path.join(self.tmp, ".git")
        os.makedirs(os.path.join(git, "refs", "heads"))
        with open(os.path.join(git, "HEAD"), "w") as f:
            f.write("ref: refs/heads/main\n")
        sha = "a" * 40
        if packed:
            with open(os.path.join(git, "packed-refs"), "w") as f:
                f.write(f"# pack-refs with: peeled\n{sha} refs/heads/main\n")
        else:
            with open(os.path.join(git, "refs", "heads", "main"), "w") as f:
                f.write(sha + "\n")
        return sha

    def test_git_head(self):
        self.assertIsNone(updates.git_head(self.tmp))
        sha = self.make_git(packed=True)
        self.assertEqual(updates.git_head(self.tmp), sha)

    def test_check_git(self):
        sha = self.make_git()
        self.gh.compare[sha] = {"status": "ahead", "ahead_by": 3, "commits": [{"sha": "b" * 40}]}
        r = updates.check_git(self.tmp)
        self.assertEqual((r["available"], r["behindBy"], r["latest"]), (True, 3, "bbbbbbb"))
        self.gh.compare[sha] = {"status": "identical", "ahead_by": 0, "commits": []}
        self.assertFalse(updates.check_git(self.tmp)["available"])
        del self.gh.compare[sha]  # an unpushed commit: GitHub doesn't know it
        r = updates.check_git(self.tmp)
        self.assertFalse(r["available"])
        self.assertIn("404", r["error"])


class LauncherUpdateTests(unittest.TestCase):
    """windows/launcher.py update, on a staged layout (no installer runs off
    Windows: it stops after the verified download)."""

    @classmethod
    def setUpClass(cls):
        cls.gh = FakeGitHub()

    @classmethod
    def tearDownClass(cls):
        cls.gh.stop()

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        stage = os.path.join(self.tmp, "app")
        os.makedirs(os.path.join(stage, "app", "src"))
        shutil.copy(os.path.join(REPO_ROOT, "windows", "launcher.py"), stage)
        shutil.copytree(HERE, os.path.join(stage, "app", "src", "python"),
                        ignore=shutil.ignore_patterns("__pycache__", "test_*.py"))
        with open(os.path.join(stage, "version.txt"), "w") as f:
            f.write("2026.12.16.9")
        self.launcher = os.path.join(stage, "launcher.py")
        self.data = os.path.join(self.tmp, "data")

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def run_update(self):
        env = {**os.environ, "EB_DATA_DIR": self.data, "EB_UPDATE_API": self.gh.base,
               "EB_UPDATE_DOWNLOAD_PREFIX": f"{self.gh.base}/dl/"}
        p = subprocess.run([sys.executable, self.launcher, "update"], env=env, capture_output=True, text=True, timeout=60)
        with open(os.path.join(self.data, "caches", "update_progress.json")) as f:
            return p.returncode, json.loads(p.stdout), json.load(f)

    def test_newer_release_downloaded_and_verified(self):
        self.gh.publish("v2026.12.17.1")
        code, out, prog = self.run_update()
        self.assertEqual(code, 0)
        self.assertEqual((prog["state"], prog["version"]), ("downloaded", "2026.12.17.1"))
        with open(out["downloaded"], "rb") as f:
            self.assertEqual(f.read(), INSTALLER)

    def test_up_to_date(self):
        self.gh.publish("v2026.12.16.9")
        code, out, prog = self.run_update()
        self.assertEqual((code, out["updated"], prog["state"]), (0, False, "up-to-date"))

    def test_bad_checksum_fails_without_installing(self):
        self.gh.publish("v2026.12.17.1", checksum="f" * 64)
        code, out, prog = self.run_update()
        self.assertEqual((code, prog["state"]), (1, "failed"))
        self.assertIn("doesn't match", prog["error"])
        self.assertEqual(os.listdir(os.path.join(self.data, "updates")), [])


class ServerUpdateTests(unittest.TestCase):
    """The real server in Windows mode: status, Check now, the setting, and
    Update now starting the launcher (which, off Windows, stops after the
    verified download)."""

    @classmethod
    def setUpClass(cls):
        cls.gh = FakeGitHub()
        cls.tmp = tempfile.mkdtemp()
        stage = os.path.join(cls.tmp, "app")
        os.makedirs(os.path.join(stage, "app", "src"))
        shutil.copy(os.path.join(REPO_ROOT, "windows", "launcher.py"), stage)
        shutil.copytree(HERE, os.path.join(stage, "app", "src", "python"),
                        ignore=shutil.ignore_patterns("__pycache__", "test_*.py"))
        cls.data = os.path.join(cls.tmp, "data")
        os.makedirs(os.path.join(cls.data, "configs"))
        with open(os.path.join(cls.data, "configs", "config.json"), "w") as f:
            json.dump({"port": 8081}, f)
        cls.saved_env = dict(os.environ)
        os.environ.update({"EB_DATA_DIR": cls.data, "EB_UPDATE_MODE": "windows", "EB_APP_VERSION": "2026.12.16.9",
                           "EB_LAUNCHER": os.path.join(stage, "launcher.py"), "EB_UPDATE_API": cls.gh.base,
                           "EB_UPDATE_DOWNLOAD_PREFIX": f"{cls.gh.base}/dl/"})
        sys.modules.pop("server", None)
        import server
        cls.server = server
        server.AUTH.set_password_locally("a-long-password", "kim")
        cls.httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.cookie = None
        res, _ = cls.req(cls, "POST", "/api/auth/signin", {"username": "kim", "password": "a-long-password"})
        cls.cookie = res.getheader("Set-Cookie").split(";")[0]

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.gh.stop()
        os.environ.clear()
        os.environ.update(cls.saved_env)
        shutil.rmtree(cls.tmp)

    def setUp(self):
        self.server._update_check_last = 0.0
        for p in (self.server.UPDATE_CHECK_PATH, self.server.UPDATE_PROGRESS_PATH):
            if os.path.exists(p):
                os.remove(p)

    def req(self, method, path, body=None):
        import http.client
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        headers = {"Content-Type": "application/json"} if body is not None else {}
        if getattr(self, "cookie", None):
            headers["Cookie"] = self.cookie
        conn.request(method, path, body=json.dumps(body) if body is not None else None, headers=headers)
        res = conn.getresponse()
        data = res.read()
        conn.close()
        return res, (json.loads(data) if data else None)

    def test_status_and_check_now(self):
        self.gh.publish("v2026.12.17.1")
        _, st = self.req("GET", "/api/update/status")
        self.assertEqual((st["mode"], st["checkSupported"], st["autoCheck"], st["check"]), ("windows", True, True, None))
        _, out = self.req("POST", "/api/update/check", {})
        self.assertTrue(out["check"]["available"])
        self.assertEqual(out["check"]["latest"], "2026.12.17.1")
        _, again = self.req("POST", "/api/update/check", {})
        self.assertTrue(again.get("throttled"))  # "Check now" twice in a row asks GitHub once
        _, st = self.req("GET", "/api/update/status")
        self.assertEqual(st["check"]["latest"], "2026.12.17.1")

    def test_setting(self):
        res, out = self.req("POST", "/api/update/settings", {"autoCheck": False})
        self.assertEqual((res.status, out["autoCheck"]), (200, False))
        with open(os.path.join(self.data, "configs", "config.json")) as f:
            self.assertIs(json.load(f)["update_check"], False)
        self.req("POST", "/api/update/settings", {"autoCheck": True})
        res, _ = self.req("POST", "/api/update/settings", {"autoCheck": "yes"})
        self.assertEqual(res.status, 400)

    def test_update_now_runs_the_launcher(self):
        self.gh.publish("v2026.12.17.1")
        res, out = self.req("POST", "/api/update", {})
        self.assertEqual((res.status, out["version"]), (200, "2026.12.17.1"))
        import time
        for _ in range(100):  # the detached launcher downloads and checks it
            _, st = self.req("GET", "/api/update/status")
            if (st["progress"] or {}).get("state") in ("downloaded", "failed"):
                break
            time.sleep(0.1)
        self.assertEqual(st["progress"]["state"], "downloaded", st["progress"])
        self.assertEqual(st["progress"]["version"], "2026.12.17.1")

    def test_update_now_when_up_to_date(self):
        self.gh.publish("v2026.12.16.9")
        res, out = self.req("POST", "/api/update", {})
        self.assertEqual(res.status, 409)
        self.assertIn("latest version", out["error"])

    def test_signed_out_refused(self):
        cookie, self.cookie = self.cookie, None
        try:
            res, _ = self.req("POST", "/api/update", {})
            self.assertEqual(res.status, 401)
        finally:
            self.cookie = cookie


if __name__ == "__main__":
    unittest.main()
