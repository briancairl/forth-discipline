"""Stages the files the Windows setup wizard packs (windows/installer/FourthDiscipline.iss):

    <out>/python/       Python for Windows (x64), from the official NuGet package
    <out>/app/          index.html, assets/, configs/ (shipped files only), src/, vendor/tzdata
    <out>/launcher.py

Every download is pinned and its SHA-256 checked. Run from anywhere:

    python windows/stage.py --out build/windows [--cache downloads/]

To move to a newer Python: change PYTHON_VERSION, run once with a wrong hash
to see the real one in the error, check it's from api.nuget.org, and paste it in.
"""

import argparse
import hashlib
import os
import shutil
import sys
import urllib.request
import zipfile

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# python.org's own Windows build, published by the Python core team as the
# "python" NuGet package. Has python.exe/pythonw.exe and the VC++ runtime.
PYTHON_VERSION = "3.14.11"
PYTHON_URL = f"https://api.nuget.org/v3-flatcontainer/python/{PYTHON_VERSION}/python.{PYTHON_VERSION}.nupkg"
PYTHON_SHA256 = "8a4fa1ea5416120d30b6488ac4757cd0ccca3f132e3b7da22d696ccad30090ae"

# Windows has no time-zone database; zoneinfo (calendar export) reads this one.
TZDATA_URL = ("https://files.pythonhosted.org/packages/0a/66/"
              "9a06c2227fedfd4919f0eaaa8b94377d9730882a7e4f95823c9a331ab5e1/tzdata-2026.6-py2.py3-none-any.whl")
TZDATA_SHA256 = "0a10eec6e13ef16b627fabed9a5f2ba61a62b1c67f327305f4e7e412a70b4aec"

# Parts of the Python package the app never uses: pip, the test suite, IDLE,
# Tk, the bundled pip installer, and C headers/import libraries (for building
# extensions). Keeps the setup file small.
PYTHON_SKIP = ("tools/Lib/site-packages/", "tools/Lib/test/", "tools/Lib/idlelib/",
               "tools/Lib/tkinter/", "tools/Lib/turtledemo/", "tools/Lib/ensurepip/",
               "tools/tcl/", "tools/DLLs/_tkinter.pyd", "tools/DLLs/tcl", "tools/DLLs/tk",
               "tools/include/", "tools/libs/")

# What the server serves or runs (see STATIC_ASSETS / ROOT in server.py).
APP_FILES = ["index.html", "signin.html", "configs/manifest.json", "configs/config.example.json"]
APP_DIRS = ["assets", "src/js", "src/python"]


def fetch(url, sha256, cache):
    name = url.rsplit("/", 1)[1]
    path = os.path.join(cache, name)
    if not os.path.exists(path):
        os.makedirs(cache, exist_ok=True)
        print(f"downloading {url}")
        with urllib.request.urlopen(url, timeout=120) as r, open(path + ".part", "wb") as f:
            shutil.copyfileobj(r, f)
        os.replace(path + ".part", path)
    digest = hashlib.sha256(open(path, "rb").read()).hexdigest()
    if digest != sha256:
        os.remove(path)
        sys.exit(f"error: {name} has SHA-256 {digest}, expected {sha256}")
    return path


def extract(zip_path, prefix, dest, skip=()):
    """Extracts the members under `prefix` into dest (prefix stripped)."""
    n = 0
    with zipfile.ZipFile(zip_path) as z:
        for m in z.infolist():
            if not m.filename.startswith(prefix) or m.is_dir() or m.filename.startswith(skip):
                continue
            rel = m.filename[len(prefix):]
            target = os.path.normpath(os.path.join(dest, rel))
            if not target.startswith(os.path.normpath(dest) + os.sep):
                sys.exit(f"error: unsafe path in {zip_path}: {m.filename}")
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with z.open(m) as src, open(target, "wb") as out:
                shutil.copyfileobj(src, out)
            n += 1
    return n


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", required=True)
    ap.add_argument("--cache", default=os.path.join(REPO, "build", "downloads"))
    args = ap.parse_args()
    out = os.path.abspath(args.out)
    if os.path.exists(out):
        shutil.rmtree(out)

    py = fetch(PYTHON_URL, PYTHON_SHA256, args.cache)
    n = extract(py, "tools/", os.path.join(out, "python"),
                skip=PYTHON_SKIP)
    for exe in ("python.exe", "pythonw.exe"):
        if not os.path.exists(os.path.join(out, "python", exe)):
            sys.exit(f"error: {exe} missing from the Python package")
    print(f"python {PYTHON_VERSION}: {n} files")

    app = os.path.join(out, "app")
    for rel in APP_FILES:
        os.makedirs(os.path.dirname(os.path.join(app, rel)), exist_ok=True)
        shutil.copy2(os.path.join(REPO, rel), os.path.join(app, rel))
    ignore = shutil.ignore_patterns("__pycache__", "*.pyc", "test_*.py", "app-source.jsx")
    for rel in APP_DIRS:
        shutil.copytree(os.path.join(REPO, rel), os.path.join(app, rel), ignore=ignore)
    tz = fetch(TZDATA_URL, TZDATA_SHA256, args.cache)
    n = extract(tz, "tzdata/", os.path.join(app, "vendor", "tzdata"))
    print(f"tzdata: {n} files")

    shutil.copy2(os.path.join(REPO, "windows", "launcher.py"), os.path.join(out, "launcher.py"))

    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(out) for f in fs)
    print(f"staged {out} ({size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
