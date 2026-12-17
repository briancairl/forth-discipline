"""Starts, stops and opens Fourth Discipline on Windows (installed by the
setup wizard, windows/installer/FourthDiscipline.iss).

Installed layout ({app} = %LOCALAPPDATA%\\Programs\\FourthDiscipline):

    {app}\\python\\       bundled Python (pythonw.exe runs without a console)
    {app}\\app\\          the app: index.html, assets\\, configs\\, src\\, vendor\\ (tzdata)
    {app}\\launcher.py    this file
    {app}\\version.txt    the installed release

Data lives apart from the app, so reinstalling (updating) never touches it:
%LOCALAPPDATA%\\FourthDiscipline\\data (EB_DATA_DIR), with logs\\server.log.

    launcher.py open          start the server if needed, then open the browser
    launcher.py start         start the server in the background if needed
    launcher.py stop          stop it
    launcher.py status        print whether it's running
    launcher.py serve         run the server in this process (what `start` spawns)
    launcher.py init-config --port P [--network]
                              new install: write config.json. An update keeps
                              it. The account is created in the app on first
                              open (on this computer, no setup code needed).
    launcher.py reset-password
                              set a new generated password (signs out every
                              device) and show it
    launcher.py update        install the latest release, if newer: download
                              its installer, check its SHA-256, run it silently
                              (it stops the server, replaces the app, keeps the
                              data and starts the server again). The app's
                              "Update now" runs this; progress goes to
                              caches\\update_progress.json.

Stdlib only, and also runs on Linux/macOS so it can be tested anywhere.
"""

import argparse
import json
import os
import secrets
import socket
import subprocess
import sys
import time
import webbrowser

HERE = os.path.dirname(os.path.abspath(__file__))
APP_DIR = os.path.join(HERE, "app")
WINDOWS = os.name == "nt"
START_TIMEOUT = 30  # seconds for a fresh server to start listening
LOG_MAX_BYTES = 2 * 1024 * 1024


def data_dir():
    if os.environ.get("EB_DATA_DIR"):
        return os.environ["EB_DATA_DIR"]
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(base, "FourthDiscipline", "data")


def config_path():
    return os.path.join(data_dir(), "configs", "config.json")


def pid_path():
    return os.path.join(data_dir(), "server.pid")


def log_path():
    return os.path.join(data_dir(), "logs", "server.log")


def auth_path():
    return os.path.join(data_dir(), "secrets", "auth.json")


def progress_path():
    return os.path.join(data_dir(), "caches", "update_progress.json")


def write_progress(**fields):
    """What `update` is doing, for the app to show (the server reads it)."""
    os.makedirs(os.path.dirname(progress_path()), exist_ok=True)
    tmp = progress_path() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({**fields, "time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}, f)
    os.replace(tmp, progress_path())


def app_modules():
    """Makes the app's own modules (server, auth) and vendored tzdata importable."""
    for p in (os.path.join(APP_DIR, "vendor"), os.path.join(APP_DIR, "src", "python")):
        if p not in sys.path:
            sys.path.insert(0, p)


def new_password():
    # 16 characters from letters, digits, - and _ (about 96 bits).
    return secrets.token_urlsafe(12)


def read_config():
    try:
        with open(config_path(), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def port():
    return int(read_config().get("port") or 8081)


def app_version():
    try:
        with open(os.path.join(HERE, "version.txt"), encoding="utf-8") as f:
            return f.read().strip() or None
    except OSError:
        return None


def listening(p, timeout=0.5):
    try:
        with socket.create_connection(("127.0.0.1", p), timeout=timeout):
            return True
    except OSError:
        return False


def message(text, error=False):
    """A dialog when running windowless (pythonw.exe, as the shortcuts do:
    there's nowhere else to show it), else stderr. Never a dialog under
    python.exe, so a scripted or CI run can't hang on one."""
    if WINDOWS and sys.stdout is None:
        import ctypes
        flags = 0x10 if error else 0x40  # MB_ICONERROR / MB_ICONINFORMATION
        ctypes.windll.user32.MessageBoxW(None, text, "Fourth Discipline", flags)
    else:
        print(text, file=sys.stderr)


# --- the server process ------------------------------------------------------

def pythonw():
    """The interpreter `start` launches the server with: pythonw.exe next to
    this Python on Windows (no console window), else this interpreter."""
    if WINDOWS:
        candidate = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
        if os.path.exists(candidate):
            return candidate
    return sys.executable


def process_is_ours(pid):
    """True if pid is alive and is this install's server, so a stale pid
    file can never make `stop` kill an unrelated process that reused it."""
    if WINDOWS:
        import ctypes
        from ctypes import wintypes
        k32 = ctypes.windll.kernel32
        handle = k32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return False
        try:
            code = wintypes.DWORD()
            if not k32.GetExitCodeProcess(handle, ctypes.byref(code)) or code.value != 259:  # STILL_ACTIVE
                return False
            buf = ctypes.create_unicode_buffer(32768)
            size = wintypes.DWORD(len(buf))
            if not k32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
                return False
            exe = os.path.normcase(os.path.abspath(buf.value))
            ours = {os.path.normcase(os.path.abspath(p)) for p in (pythonw(), sys.executable)}
            return exe in ours
        finally:
            k32.CloseHandle(handle)
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as f:
            args = f.read().split(b"\0")
        return any(a.endswith(b"launcher.py") for a in args) and b"serve" in args
    except OSError:
        try:
            os.kill(pid, 0)  # no /proc (macOS): alive is the best we can check
            return True
        except OSError:
            return False


def read_pid():
    try:
        with open(pid_path(), encoding="utf-8") as f:
            return int(f.read().strip())
    except (OSError, ValueError):
        return None


def cmd_serve(_args):
    os.makedirs(os.path.dirname(log_path()), exist_ok=True)
    if os.path.exists(log_path()) and os.path.getsize(log_path()) > LOG_MAX_BYTES:
        os.replace(log_path(), log_path() + ".1")
    log = open(log_path(), "a", encoding="utf-8", buffering=1)
    sys.stdout = sys.stderr = log  # pythonw has no console; keep the output
    print(f"\n--- {time.strftime('%Y-%m-%d %H:%M:%S')} starting (pid {os.getpid()}) ---")

    os.environ["EB_DATA_DIR"] = data_dir()
    os.environ.setdefault("EB_UPDATE_MODE", "windows")
    os.environ["EB_LAUNCHER"] = os.path.abspath(__file__)  # the server runs `update` through it
    if app_version():
        os.environ["EB_APP_VERSION"] = app_version()
    app_modules()

    with open(pid_path(), "w", encoding="utf-8") as f:
        f.write(str(os.getpid()))
    try:
        import server  # reads EB_DATA_DIR at import time
        server.main()
    finally:
        if read_pid() == os.getpid():
            os.remove(pid_path())


def cmd_start(_args, quiet=False):
    p = port()
    if listening(p):
        return 0
    os.makedirs(data_dir(), exist_ok=True)
    kwargs = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL,
              "stderr": subprocess.DEVNULL, "close_fds": True, "cwd": HERE}
    if WINDOWS:
        kwargs["creationflags"] = (subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
                                   | subprocess.CREATE_NO_WINDOW)
    else:
        kwargs["start_new_session"] = True
    proc = subprocess.Popen([pythonw(), os.path.abspath(__file__), "serve"], **kwargs)
    deadline = time.time() + START_TIMEOUT
    while time.time() < deadline:
        if listening(p):
            return 0
        if proc.poll() is not None:
            break
        time.sleep(0.25)
    if not quiet:
        message(f"Fourth Discipline didn't start on port {p}.\n\n"
                f"Details are in its log:\n{log_path()}\n\n"
                f"If another program uses port {p}, change \"port\" in\n{config_path()}", error=True)
    return 1


def cmd_open(args):
    if cmd_start(args) != 0:
        return 1
    webbrowser.open(f"http://localhost:{port()}/")
    return 0


def cmd_stop(_args):
    pid = read_pid()
    if pid and process_is_ours(pid):
        if WINDOWS:
            import ctypes
            k32 = ctypes.windll.kernel32
            handle = k32.OpenProcess(0x0001 | 0x00100000, False, pid)  # PROCESS_TERMINATE | SYNCHRONIZE
            if handle:
                k32.TerminateProcess(handle, 0)
                k32.WaitForSingleObject(handle, 10000)
                k32.CloseHandle(handle)
        else:
            import signal
            os.kill(pid, signal.SIGTERM)
            for _ in range(40):
                if not process_is_ours(pid):
                    break
                time.sleep(0.25)
    if read_pid() == pid and os.path.exists(pid_path()):
        os.remove(pid_path())
    return 0


def cmd_status(_args):
    p = port()
    running = listening(p)
    print(f"{'running' if running else 'stopped'} (port {p}, data {data_dir()})")
    return 0 if running else 3


def cmd_init_config(args):
    """New install: writes config.json and prints {"created": true, ...}. An
    update keeps the existing config ("created": false). There's no account
    yet on a new install: the app asks to create one the first time it's
    opened, and needs no setup code on this computer."""
    app_modules()
    import auth
    path = config_path()
    created = False
    if not os.path.exists(path):
        if not 1024 <= args.port <= 65535:
            print(json.dumps({"error": "port must be from 1024 to 65535"}))
            return 2
        cfg = {
            "port": args.port,
            "bind_address": "0.0.0.0" if args.network else "127.0.0.1",
            "tls_enabled": False,
            "macrosfirst_sync_time": "04:00",
        }
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2)
        os.replace(tmp, path)
        created = True
    a = auth.Auth(auth_path())
    print(json.dumps({"created": created, "hasAccount": a.has_account(),
                      "username": a.username(), "port": port()}))
    return 0


def cmd_reset_password(_args):
    """Forgot the password: sets a new generated one and shows it. Every
    signed-in device has to sign in again with it."""
    app_modules()
    import auth
    a = auth.Auth(auth_path())
    if not a.has_account():
        text = (f"There's no account yet. Open Fourth Discipline (http://localhost:{port()}/) "
                "and create one there: choose your username and password.")
        if WINDOWS and sys.stdout is None:
            message(text)
        else:
            print(json.dumps({"error": text}))
        return 1
    password = new_password()
    username = a.set_password_locally(password)
    if WINDOWS and sys.stdout is None:
        message(f"Your new Fourth Discipline password:\n\n    Username:  {username}\n    Password:  {password}\n\n"
                "Every device was signed out: sign in again with it. (Ctrl+C copies this message.)\n"
                "Change it any time in Setup > Account.")
    else:
        print(json.dumps({"username": username, "password": password}))
    return 0


def cmd_update(args):
    """One-click update. Exits as soon as the installer is started: the
    installer replaces this very Python, which Windows can't do while it runs."""
    app_modules()
    import updates
    repo = os.environ.get("EB_UPDATE_REPO") or updates.DEFAULT_REPO
    current = app_version() or "0"
    write_progress(state="checking", current=current)
    try:
        release = updates.latest_release(repo)
        if not updates.is_newer(release["version"], current):
            write_progress(state="up-to-date", current=current, version=release["version"])
            print(json.dumps({"updated": False, "current": current, "latest": release["version"]}))
            return 0
        write_progress(state="downloading", current=current, version=release["version"])
        path = updates.download_installer(release, os.path.join(data_dir(), "updates"), repo)
    except updates.UpdateError as e:
        write_progress(state="failed", current=current, error=str(e))
        print(json.dumps({"error": str(e)}))
        return 1
    if not WINDOWS or args.no_install:
        write_progress(state="downloaded", current=current, version=release["version"], installer=path)
        print(json.dumps({"downloaded": path, "version": release["version"]}))
        return 0
    write_progress(state="installing", current=current, version=release["version"], started=int(time.time()))
    log = os.path.join(data_dir(), "logs", "update-install.log")
    os.makedirs(os.path.dirname(log), exist_ok=True)
    subprocess.Popen([path, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", f"/LOG={log}"],
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     close_fds=True, cwd=data_dir(),
                     creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP)
    print(json.dumps({"installing": release["version"], "installer": path}))
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(prog="launcher.py", description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("open", "start", "stop", "status", "serve", "reset-password"):
        sub.add_parser(name)
    up = sub.add_parser("update")
    up.add_argument("--no-install", action="store_true", help="download and check it, but don't run it")
    ic = sub.add_parser("init-config")
    ic.add_argument("--port", type=int, default=8081)
    ic.add_argument("--network", action="store_true", help="let other devices on the network connect")
    args = ap.parse_args(argv)
    handler = {"open": cmd_open, "start": cmd_start, "stop": cmd_stop, "status": cmd_status,
               "serve": cmd_serve, "init-config": cmd_init_config,
               "reset-password": cmd_reset_password, "update": cmd_update}[args.cmd]
    return handler(args) or 0


if __name__ == "__main__":
    sys.exit(main())
