"""New versions without a new installer.

An update is a small zip with the program alone. It comes from the releases on GitHub, or from a file the person has.
Nothing is asked from the internet before a button is pressed or the weekly look is switched on. Before the change the
new version is started once beside the old one; if that fails, or a file cannot be written, the old one stays.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

from . import ENGINE, __version__

REPO = "jabnoun4070/flowcraft"
LATEST = f"https://api.github.com/repos/{REPO}/releases/latest"
PAGE = f"https://github.com/{REPO}/releases"
ASSET = re.compile(r"FlowCraft-Update-(\d+\.\d+\.\d+)-parts(\d+)\.zip")
PART = re.compile(r"[\w .()+-]{1,120}")
MOST, OPEN = 60_000_000, 200_000_000
HERE = Path(__file__).resolve().parent


def number(v) -> tuple:
    return tuple(int(x) for x in v.split(".")) if re.fullmatch(r"\d{1,4}(\.\d{1,4}){1,3}", str(v)) else ()


def web(url: str, head: dict, wait: int):
    """Open an address. Python knows only the certificates that Windows has already fetched; when it cannot get through, the curl of Windows asks, which fetches missing ones and knows the proxy."""
    try:
        return urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=wait)
    except urllib.error.HTTPError:
        raise
    except OSError as e:
        curl = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "curl.exe"
        if sys.platform != "win32" or not curl.is_file():
            raise
        more = [x for k, v in head.items() for x in ("-H", f"{k}: {v}")]
        try:
            r = subprocess.run([str(curl), "-q", "-sSfL", "--proto", "=https", "--proto-redir", "=https", "--connect-timeout", str(wait), "--max-time", "900", "--max-filesize", str(MOST), *more, url], capture_output=True, timeout=930, creationflags=0x08000000)
        except (OSError, subprocess.SubprocessError):
            raise e from None
        if r.returncode:
            raise e from None
        return io.BytesIO(r.stdout)


def reason(e: Exception) -> str:
    """Why nothing came, in words the reader can act on."""
    t = str(getattr(e, "reason", e))
    if "CERTIFICATE" in t.upper():
        return "GitHub could not be reached safely: this computer does not know its certificate. Open github.com/jabnoun4070/flowcraft/releases in your browser instead."
    if "10013" in t or "10061" in t:
        return "Something on this computer, such as a firewall, keeps the program from the internet. Open github.com/jabnoun4070/flowcraft/releases in your browser instead."
    return "GitHub could not be reached. Is the computer online? If it is, open github.com/jabnoun4070/flowcraft/releases in your browser."



def pack(folder: Path, to: Path) -> Path:
    """Make an update from a folder of the program (tools/installer.py)."""
    files = {}
    with zipfile.ZipFile(to, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for p in sorted(Path(folder).rglob("*")):
            if p.is_file() and "__pycache__" not in p.parts:
                rel = "flowcraft/" + p.relative_to(folder).as_posix()
                files[rel] = hashlib.sha256(p.read_bytes()).hexdigest()
                z.write(p, rel)
        z.writestr("update.json", json.dumps({"app": "flowcraft", "version": __version__, "engine": ENGINE, "files": files}, indent=0))
    return to


def look(data: bytes) -> dict:
    """What an update holds. ValueError when it is not one, is damaged, or does not fit."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            infos = z.infolist()
            if sum(i.file_size for i in infos) > OPEN or len(infos) > 3000:
                raise ValueError("This file is too large for an update.")
            about = json.loads(z.read("update.json"))
            if about.get("app") != "flowcraft" or not number(about.get("version")) or not isinstance(about.get("files"), dict):
                raise KeyError
            names = [i.filename for i in infos if i.filename != "update.json"]
            if len(names) != len({n.lower() for n in names}) or set(names) != set(about["files"]):
                raise ValueError("This update is damaged. Get it again.")
            for n in names:
                parts = PurePosixPath(n).parts
                if parts[0] != "flowcraft" or len(parts) < 2 or "\\" in n or any(not PART.fullmatch(x) or x.strip(". ") != x for x in parts):
                    raise KeyError
                if hashlib.sha256(z.read(n)).hexdigest() != about["files"][n]:
                    raise ValueError("This update is damaged. Get it again.")
            m = re.search(rb'__version__ = "([\d.]+)"', z.read("flowcraft/__init__.py"))
            if "flowcraft/app.py" not in names or not m or m[1].decode() != about["version"]:
                raise KeyError
    except (zipfile.BadZipFile, KeyError, TypeError, AttributeError, UnicodeDecodeError, json.JSONDecodeError, NotImplementedError, RuntimeError, OSError):
        raise ValueError("This file is not an update of FlowCraft. Its name begins with FlowCraft-Update.") from None
    if number(about["version"]) <= number(__version__):
        raise ValueError(f"This file holds version {about['version']}. You already have {__version__}.")
    if about.get("engine") != ENGINE:
        raise ValueError(f"Version {about['version']} needs the full installer, FlowCraft-Setup.exe. Your projects stay as they are.")
    return {"version": about["version"], "size": len(data)}


class Updates:
    def __init__(self, load, save):
        self.load, self.save, self.lock, self.data, self.ready, self.got = load, save, threading.Lock(), None, None, 0

    @staticmethod
    def can() -> bool:
        """Only a copy that was installed changes itself, never a folder of the source."""
        return HERE.parent.name == "app" and (HERE.parent / "FlowCraft.pyw").is_file()

    def about(self) -> dict:
        s = self.load()
        f = s.get("found") or {}
        return {"version": __version__, "can": self.can(), "weekly": bool(s.get("weekly")), "looked": s.get("looked"), "page": PAGE, "ready": self.ready, "got": self.got,
                "found": f if number(f.get("version")) > number(__version__) else None, "news": s.get("news") if s.get("news") == __version__ else None}

    def weekly(self, on: bool) -> dict:
        self.save(weekly=on)
        return self.about()

    def seen(self) -> dict:
        self.save(news=None)
        return self.about()

    def ask(self) -> dict:
        """The newest version on GitHub. Only the request for this public page leaves the computer."""
        try:
            with web(LATEST, {"Accept": "application/vnd.github+json", "User-Agent": "FlowCraft"}, 15) as r:
                d = json.loads(r.read(3_000_000))
        except urllib.error.HTTPError as e:
            raise ValueError("No version is published on GitHub yet." if e.code == 404 else f"GitHub answered with error {e.code}. Try again later.") from None
        except (OSError, ValueError) as e:
            raise ValueError(reason(e)) from None
        v = str(d.get("tag_name") or "").lstrip("v")
        if not number(v):
            raise ValueError("No version is published on GitHub yet.")
        found = {"version": v, "notes": str(d.get("body") or "")[:3000], "small": None}
        for a in d.get("assets") or []:
            m, sha = ASSET.fullmatch(str(a.get("name"))), re.fullmatch(r"sha256:([0-9a-f]{64})", str(a.get("digest") or ""))
            if m and m[1] == v and int(m[2]) == ENGINE and sha and str(a.get("browser_download_url", "")).startswith(f"https://github.com/{REPO}/releases/download/") and 0 < int(a.get("size") or 0) < MOST:
                found["small"] = {"url": a["browser_download_url"], "sha": sha[1], "size": a["size"]}
        self.save(looked=int(time.time()), found=found if number(v) > number(__version__) else None)
        return self.about()

    def now_and_then(self) -> None:
        s = self.load()
        if s.get("weekly") and self.can() and time.time() - (s.get("looked") or 0) > 7 * 86400:
            def go():
                try:
                    self.ask()
                except ValueError:
                    pass
            threading.Thread(target=go, daemon=True).start()

    def fetch(self) -> dict:
        small = (self.load().get("found") or {}).get("small")
        if not small:
            raise ValueError("Look for a new version first.")
        b, self.got = bytearray(), 0
        try:
            with web(small["url"], {"User-Agent": "FlowCraft"}, 30) as r:
                while x := r.read(1 << 18):
                    b += x
                    self.got = len(b)
                    if len(b) > MOST:
                        raise ValueError("This file is too large for an update.")
        except OSError:
            raise ValueError("The download stopped. Try again.") from None
        if hashlib.sha256(b).hexdigest() != small["sha"]:
            raise ValueError("The file that arrived is not the one that was published, so it was thrown away.")
        return self.take(bytes(b))

    def take(self, data: bytes) -> dict:
        self.ready, self.data = look(data), data
        return self.about()

    def apply(self, port: int, quit, start=None) -> dict:
        if not self.can():
            raise ValueError("This copy was not installed, so it does not change itself. Start the new version instead.")
        with self.lock:
            if not self.data:
                raise ValueError("Choose the update first.")
            to, app = look(self.data)["version"], HERE.parent
            box, old = app / "next", app / "before"
            for p in (box, old):
                shutil.rmtree(p, ignore_errors=True)
            try:
                with zipfile.ZipFile(io.BytesIO(self.data)) as z:
                    for n in z.namelist():
                        if n != "update.json":
                            t = box / Path(*PurePosixPath(n).parts)
                            t.parent.mkdir(parents=True, exist_ok=True)
                            t.write_bytes(z.read(n))
                flags = {"creationflags": 0x08000000} if sys.platform == "win32" else {}
                r = subprocess.run([sys.executable, "-B", "-c", "import sys;sys.path.insert(0,sys.argv[1]);import flowcraft.app as a;sys.exit(a.__version__!=sys.argv[2])", str(box), to], cwd=str(box), timeout=60, stdin=subprocess.DEVNULL, capture_output=True, **flags)
                if r.returncode:
                    raise ValueError("The new version does not start on this computer. Nothing was changed.")
                HERE.rename(old)
                try:
                    (box / "flowcraft").rename(HERE)
                except OSError:
                    old.rename(HERE)
                    raise
            except (OSError, subprocess.SubprocessError) as e:
                raise ValueError(f"The new files could not be put in place ({getattr(e, 'strerror', None) or e}). The old version stays. Close other FlowCraft windows and try again.") from None
            finally:
                shutil.rmtree(box, ignore_errors=True)
            self.data = self.ready = None
            self.save(news=to, found=None)
        from .app import _pythonw
        flags = {"creationflags": 0x08000000 | 0x00000200} if sys.platform == "win32" else {"start_new_session": True}
        subprocess.Popen(start or [_pythonw(), str(app / "FlowCraft.pyw"), "behind", "--port", str(port)], cwd=str(Path.home()), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True, **flags)
        threading.Timer(.6, quit).start()
        return {"to": to}
