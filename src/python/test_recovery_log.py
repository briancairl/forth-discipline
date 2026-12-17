"""Manual recovery log (HRV / resting HR): input check and the real
/api/recovery/day endpoints on a throwaway data dir."""

import http.client
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import auth  # noqa: E402


class RecoveryLogTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = tempfile.mkdtemp()
        os.makedirs(os.path.join(cls.data, "configs"))
        with open(os.path.join(cls.data, "configs", "config.json"), "w") as f:
            json.dump({"access_username": "athlete", "access_password": "pw-for-tests"}, f)
        os.environ["EB_DATA_DIR"] = cls.data
        sys.modules.pop("server", None)
        import server
        cls.server = server
        server.AUTH.announce = lambda code: None
        server.migrate_legacy_login()
        cls.httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        res, _ = cls.req(None, "POST", "/api/auth/signin", {"username": "athlete", "password": "pw-for-tests"})
        cls.cookie = auth.read_cookie(res.getheader("Set-Cookie"))

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        os.environ.pop("EB_DATA_DIR", None)
        sys.modules.pop("server", None)
        shutil.rmtree(cls.data)

    @classmethod
    def req(cls, cookie, method, path, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", cls.port, timeout=10)
        headers = {"Content-Type": "application/json"} if body is not None else {}
        if cookie:
            headers["Cookie"] = f"fd_session={cookie}"
        conn.request(method, path, body=json.dumps(body) if body is not None else None, headers=headers)
        res = conn.getresponse()
        data = res.read()
        conn.close()
        return res, data

    def call(self, method, path, body=None):
        res, data = self.req(self.cookie, method, path, body)
        return res.status, json.loads(data or b"null")

    def log(self):
        return self.call("GET", "/api/store?key=recovery-log")[1]["value"] or {}

    # ---- clean_recovery_entry ----
    def test_numbers_kept_and_rounded(self):
        self.assertEqual(self.server.clean_recovery_entry({"hrv": 61.27, "restingHr": 47}),
                         ({"hrv": 61.3, "restingHr": 47.0}, None))

    def test_null_or_missing_field_left_out(self):
        self.assertEqual(self.server.clean_recovery_entry({"hrv": None, "restingHr": 50}), ({"restingHr": 50.0}, None))
        self.assertEqual(self.server.clean_recovery_entry({}), ({}, None))

    def test_rejects_non_numbers_and_implausible_values(self):
        for body in ({"hrv": "60"}, {"hrv": True}, {"restingHr": float("nan")}, {"hrv": 0},
                     {"hrv": 400}, {"restingHr": 10}, {"restingHr": 200}):
            entry, err = self.server.clean_recovery_entry(body)
            self.assertIsNone(entry, body)
            self.assertTrue(err, body)

    # ---- endpoints ----
    def test_save_merge_clear_delete(self):
        status, body = self.call("POST", "/api/recovery/day?date=2026-12-01", {"hrv": 58, "restingHr": 49})
        self.assertEqual((status, body["entry"]), (200, {"hrv": 58.0, "restingHr": 49.0}))
        self.call("POST", "/api/recovery/day?date=2026-12-02", {"hrv": 64})
        self.assertEqual(self.log(), {"2026-12-01": {"hrv": 58.0, "restingHr": 49.0}, "2026-12-02": {"hrv": 64.0}})
        # Clearing one field keeps the other; clearing both drops the day.
        self.call("POST", "/api/recovery/day?date=2026-12-01", {"hrv": None, "restingHr": 49})
        self.assertEqual(self.log()["2026-12-01"], {"restingHr": 49.0})
        self.call("POST", "/api/recovery/day?date=2026-12-01", {"hrv": None, "restingHr": None})
        self.assertNotIn("2026-12-01", self.log())
        self.call("POST", "/api/recovery/day/delete?date=2026-12-02")
        self.assertEqual(self.log(), {})

    def test_bad_requests(self):
        self.assertEqual(self.call("POST", "/api/recovery/day?date=12/01/2026", {"hrv": 50})[0], 400)
        status, body = self.call("POST", "/api/recovery/day?date=2026-12-03", {"restingHr": 300})
        self.assertEqual(status, 400)
        self.assertIn("Resting HR", body["error"])
        self.assertNotIn("2026-12-03", self.log())


if __name__ == "__main__":
    unittest.main()
