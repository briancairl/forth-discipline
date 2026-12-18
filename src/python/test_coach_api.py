"""Coach endpoints on the real Handler with a throwaway data dir (no
network: no Strava connection, no Claude key, so reviews are rule-based)."""

import http.client
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import auth  # noqa: E402
import test_coach  # noqa: E402


class CoachApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = tempfile.mkdtemp()
        os.makedirs(os.path.join(cls.data, "configs"))
        os.makedirs(os.path.join(cls.data, "secrets"))
        with open(os.path.join(cls.data, "configs", "config.json"), "w") as f:
            json.dump({"access_username": "athlete", "access_password": "pw-for-tests"}, f)
        store = test_coach.make_store(goal_time=None)
        store["profile"]["coachStance"] = "conservative"
        with open(os.path.join(cls.data, "secrets", "app_store.json"), "w") as f:
            json.dump(store, f)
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
        conn = http.client.HTTPConnection("127.0.0.1", cls.port, timeout=20)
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

    def wait_job(self):
        for _ in range(100):
            st, ov = self.call("GET", "/api/coach")
            if ov["job"].get("state") != "running":
                return ov
            time.sleep(0.1)
        self.fail("review never finished")

    def test_overview_has_live_rules_and_stance(self):
        st, ov = self.call("GET", "/api/coach")
        self.assertEqual(st, 200)
        self.assertEqual(ov["stance"], "conservative")
        self.assertFalse(ov["agent"]["connected"])
        self.assertEqual(ov["live"]["mode"], "rules")
        self.assertIn("proteinGPerKg", ov["settings"]["profile"])
        self.assertTrue(any(q["kind"] == "goal_time" for q in ov["live"]["questions"]))

    def test_rules_review_saved_and_ai_needs_key(self):
        st, out = self.call("POST", "/api/coach/review", {"stance": "aggressive", "ai": False, "tzOffsetMin": 300,
                                                          "targets": [{"date": "2026-12-10", "target": 3000}, {"date": "x"}]})
        self.assertEqual(st, 202)
        ov = self.wait_job()
        self.assertEqual(ov["job"]["state"], "done")
        self.assertEqual(ov["latest"]["stance"], "aggressive")
        st, one = self.call("GET", f"/api/coach/review?id={ov['latest']['id']}")
        self.assertEqual((st, one["id"]), (200, ov["latest"]["id"]))
        st, _ = self.call("POST", "/api/coach/review", {"ai": True})
        self.assertEqual(st, 202)
        ov = self.wait_job()
        self.assertEqual(ov["job"]["state"], "error")
        self.assertIn("Connected apps", ov["job"]["error"])
        self.assertEqual(self.call("GET", "/api/coach/review?id=nope")[0], 404)

    def test_schedule_applied(self):
        st, out = self.call("POST", "/api/coach/schedule-applied", {"keys": ["cabc", "cdef"], "reviewId": "r1"})
        self.assertEqual((st, out["scheduleApplied"]), (200, ["cabc", "cdef"]))
        st, out = self.call("POST", "/api/coach/schedule-applied", {"keys": ["cabc"], "undo": True})
        self.assertEqual(out["scheduleApplied"], ["cdef"])
        self.assertEqual(self.call("GET", "/api/coach")[1]["scheduleApplied"], ["cdef"])
        self.assertEqual(self.call("POST", "/api/coach/schedule-applied", {"keys": "x"})[0], 400)

    def test_schedule_history_and_restore(self):
        _, cur = self.call("GET", "/api/store?key=training-schedule")
        mine = cur["value"]
        coached = [dict(e, durationMin=30) if e.get("id") == "rec1" else e for e in mine]
        res, _ = self.req(self.cookie, "POST", "/api/store?key=training-schedule&source=coach&note=from%20review", coached)
        self.assertEqual(res.status, 200)
        st, h = self.call("GET", "/api/schedule/history")
        before = next(v for v in h["versions"] if v.get("pinned"))
        self.assertEqual(h["versions"][0]["source"], "coach")
        self.assertEqual(h["versions"][0]["note"], "from review")
        st, out = self.call("POST", "/api/schedule/history/restore", {"id": before["id"]})
        self.assertEqual((st, out["schedule"]), (200, mine))
        self.assertEqual(self.call("GET", "/api/store?key=training-schedule")[1]["value"], mine)
        st, h = self.call("GET", "/api/schedule/history")
        self.assertEqual(h["versions"][0]["source"], "restore")
        self.assertEqual(self.call("GET", f"/api/schedule/history/version?id={before['id']}")[1]["schedule"], mine)
        self.assertEqual(self.call("POST", "/api/schedule/history/restore", {"id": "nope"})[0], 404)

    def test_feedback_and_protect(self):
        st, out = self.call("POST", "/api/coach/feedback/parse", {"text": "at least keep the swim on Monday"})
        self.assertEqual((out["protect"][0]["sport"], out["protect"][0]["weekday"]), ("Swim", 1))
        st, out = self.call("POST", "/api/coach/feedback", {"text": "at least keep the swim on Monday",
                                                             "protect": [{"sport": "Swim", "weekday": 1}]})
        self.assertEqual(st, 200)
        self.assertEqual(out["feedback"][-1]["text"], "at least keep the swim on Monday")
        self.assertEqual(out["protected"][-1]["sport"], "Swim")
        st, out = self.call("POST", "/api/coach/protect", {"entryId": "rec1"})
        self.assertEqual(out["protected"][-1]["entryId"], "rec1")
        self.assertEqual(self.call("POST", "/api/coach/protect", {"entryId": "race1"})[0], 400)
        self.assertEqual(self.call("POST", "/api/coach/feedback", {"text": " "})[0], 400)
        ov = self.call("GET", "/api/coach")[1]
        self.assertEqual(len(ov["protected"]), 2)
        st, out = self.call("POST", "/api/coach/protect/delete", {"id": ov["protected"][0]["id"]})
        self.assertEqual(len(out["protected"]), 1)
        st, out = self.call("POST", "/api/coach/feedback/delete", {"id": ov["feedback"][0]["id"]})
        self.assertEqual(out["feedback"], [])

    def test_answers(self):
        st, out = self.call("POST", "/api/coach/answer", {"question": "Hilly course?", "answer": "Yes, 1200 m"})
        self.assertEqual(st, 200)
        aid = out["answers"][-1]["id"]
        self.assertEqual(self.call("POST", "/api/coach/answer", {"question": "Q", "answer": ""})[0], 400)
        st, out = self.call("POST", "/api/coach/answer/delete", {"id": aid})
        self.assertFalse(any(a["id"] == aid for a in out["answers"]))


if __name__ == "__main__":
    unittest.main()
