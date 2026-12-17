"""Checking for a newer version of the app, and fetching it (stdlib only).

Two kinds of install can check (server.py runs the check daily and on demand):

- Windows (EB_UPDATE_MODE=windows): compares the installed version with the
  latest GitHub release (the vYYYY.MM.DD.N tags the release workflow makes).
  windows/launcher.py `update` then downloads that release's
  FourthDiscipline-Setup.exe, checks it against the release's .sha256, and
  runs it silently: the installer stops the server, replaces the app, keeps
  the data and starts the server again.
- A git checkout (EB_UPDATE_MODE=local: Docker via install.sh, or server.py
  run directly): compares the checkout's commit with the repo's main branch.
  Updating stays the existing Update button (update.sh on the host).

Only GitHub's public API is asked, with no login and nothing from the app.
EB_UPDATE_API / EB_UPDATE_DOWNLOAD_PREFIX point both at a test server.
"""

import hashlib
import json
import os
import re
import urllib.error
import urllib.request

DEFAULT_REPO = "briancairl/forth-discipline"
INSTALLER_ASSET = "FourthDiscipline-Setup.exe"
CHECKSUM_ASSET = INSTALLER_ASSET + ".sha256"
MAX_INSTALLER_BYTES = 200 * 1024 * 1024


class UpdateError(Exception):
    pass


def api_base():
    return (os.environ.get("EB_UPDATE_API") or "https://api.github.com").rstrip("/")


def download_prefix(repo):
    """Where an installer may come from. The URL is read from GitHub's API
    answer, so it's checked against this before anything is downloaded."""
    return os.environ.get("EB_UPDATE_DOWNLOAD_PREFIX") or f"https://github.com/{repo}/releases/download/"


def parse_version(text):
    """'v2026.12.16.9' -> (2026, 12, 16, 9). Only the leading dotted numbers
    count, so a dev build '0.0.1-dev.abc1234' is (0, 0, 1), older than any
    release. None if there's no number at all."""
    parts = []
    for token in re.split(r"[.\-+]", (text or "").strip().lstrip("vV")):
        if not token.isdigit():
            break
        parts.append(int(token))
    return tuple(parts) or None


def is_newer(candidate, current):
    c, cur = parse_version(candidate), parse_version(current)
    if c is None:
        return False
    return cur is None or c > cur


def _get_json(url, headers=None, timeout=20):
    req = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json",
                                               "User-Agent": "FourthDiscipline-update-check", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raise UpdateError(f"GitHub answered {e.code} for {url}") from None
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise UpdateError(f"Couldn't reach GitHub: {getattr(e, 'reason', e)}") from None


def latest_release(repo=DEFAULT_REPO):
    """{"tag", "version", "url", "notes", "published", "installer", "checksum"}
    for the repo's latest release; installer/checksum are asset URLs or None."""
    rel = _get_json(f"{api_base()}/repos/{repo}/releases/latest")
    assets = {a.get("name"): a for a in rel.get("assets") or []}
    tag = rel.get("tag_name") or ""
    return {
        "tag": tag,
        "version": tag.lstrip("vV"),
        "url": rel.get("html_url"),
        "notes": (rel.get("body") or "")[:4000],
        "published": rel.get("published_at"),
        "installer": (assets.get(INSTALLER_ASSET) or {}).get("browser_download_url"),
        "installerSize": (assets.get(INSTALLER_ASSET) or {}).get("size"),
        "checksum": (assets.get(CHECKSUM_ASSET) or {}).get("browser_download_url"),
    }


def check_release(current_version, repo=DEFAULT_REPO):
    """The Windows app's check: is there a newer release with an installer?"""
    rel = latest_release(repo)
    available = bool(rel["installer"] and rel["checksum"] and is_newer(rel["version"], current_version))
    return {"kind": "release", "current": current_version, "latest": rel["version"], "available": available,
            "url": rel["url"], "notes": rel["notes"], "published": rel["published"]}


def git_head(repo_root):
    """The checkout's commit, read straight from .git (the Docker image has
    no git binary). None if it isn't a git checkout."""
    git = os.path.join(repo_root, ".git")
    try:
        with open(os.path.join(git, "HEAD")) as f:
            head = f.read().strip()
    except OSError:
        return None
    if not head.startswith("ref: "):
        return head if re.fullmatch(r"[0-9a-f]{40}", head) else None
    ref = head[5:]
    try:
        with open(os.path.join(git, *ref.split("/"))) as f:
            return f.read().strip()
    except OSError:
        pass
    try:
        with open(os.path.join(git, "packed-refs")) as f:
            for line in f:
                parts = line.split()
                if len(parts) == 2 and parts[1] == ref:
                    return parts[0]
    except OSError:
        pass
    return None


def check_git(repo_root, repo=DEFAULT_REPO, branch="main"):
    """A checkout's check: how many commits is the repo's main ahead of us?"""
    sha = git_head(repo_root)
    if not sha:
        return {"kind": "git", "available": False, "error": "Not a git checkout, so there's nothing to compare."}
    try:
        cmp = _get_json(f"{api_base()}/repos/{repo}/compare/{sha}...{branch}")
    except UpdateError as e:
        # 404: this commit isn't on GitHub (local, unpushed changes).
        return {"kind": "git", "current": sha[:7], "available": False, "error": str(e)}
    ahead = int(cmp.get("ahead_by") or 0)
    return {"kind": "git", "current": sha[:7], "latest": ((cmp.get("commits") or [{}])[-1].get("sha") or "")[:7] or None,
            "available": ahead > 0 and cmp.get("status") in ("ahead", "diverged"), "behindBy": ahead,
            "url": f"https://github.com/{repo}/commits/{branch}"}


def download_installer(release, dest_dir, repo=DEFAULT_REPO):
    """Downloads release's installer into dest_dir and checks its SHA-256
    against the release's .sha256. Returns the file's path."""
    prefix = download_prefix(repo)
    for key in ("installer", "checksum"):
        url = release.get(key) or ""
        if not url.startswith(prefix):
            raise UpdateError(f"Refusing to download {url or '(no ' + key + ')'}: not from {prefix}")
    req = urllib.request.Request(release["checksum"], headers={"User-Agent": "FourthDiscipline-updater"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            want = r.read(4096).decode().split()[0].lower()
    except (urllib.error.URLError, OSError, IndexError, UnicodeDecodeError) as e:
        raise UpdateError(f"Couldn't get the installer's checksum: {getattr(e, 'reason', e)}") from None
    if not re.fullmatch(r"[0-9a-f]{64}", want):
        raise UpdateError("The release's checksum file isn't a SHA-256.")

    os.makedirs(dest_dir, exist_ok=True)
    tag = re.sub(r"[^0-9A-Za-z.+-]", "_", release.get("tag") or "latest")
    path = os.path.join(dest_dir, f"FourthDiscipline-Setup-{tag}.exe")
    part = path + ".part"
    digest = hashlib.sha256()
    size = 0
    req = urllib.request.Request(release["installer"], headers={"User-Agent": "FourthDiscipline-updater"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r, open(part, "wb") as f:
            while True:
                chunk = r.read(1024 * 256)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_INSTALLER_BYTES:
                    raise UpdateError("The installer download is far larger than expected.")
                digest.update(chunk)
                f.write(chunk)
    except (urllib.error.URLError, OSError) as e:
        if os.path.exists(part):
            os.remove(part)
        raise UpdateError(f"Couldn't download the installer: {getattr(e, 'reason', e)}") from None
    except UpdateError:
        os.remove(part)
        raise
    if digest.hexdigest() != want:
        os.remove(part)
        raise UpdateError("The downloaded installer doesn't match the release's checksum; not installing it.")
    os.replace(part, path)
    # Older downloads aren't needed any more.
    for name in os.listdir(dest_dir):
        if name.startswith("FourthDiscipline-Setup-") and os.path.join(dest_dir, name) != path:
            try:
                os.remove(os.path.join(dest_dir, name))
            except OSError:
                pass
    return path
