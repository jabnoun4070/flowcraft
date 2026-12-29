"""FlowCraft as a program: a small server that answers only on this computer, and a window without tabs.

Nothing has to be installed beside Python. The window is the browser that is already there (Edge, Chrome or Brave).
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from . import __version__, code, together
from .fonts import Fonts
from .mind import Mind
from .models import Models
from .store import END, TOOLS, Conflict, Store
from .update import MOST as MOST_UPDATE, Updates

WIN = sys.platform == "win32"
HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
PORT = 8790
MOST = 400 << 20                                # the largest project, in bytes
CODE = {".py", ".ipynb", ".java", ".c", ".h", ".cpp", ".cc", ".cxx", ".hpp", ".cs", ".js", ".mjs", ".jsx", ".ts", ".tsx", ".sql", ".json"}
QUIET = 25                                      # seconds without a window before the program closes
HOME = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".local" / "share") / "FlowCraftApp"


# ---------------------------------------------------------------- settings

def settings() -> dict:
    try:
        return json.loads((HOME / "settings.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def remember(**new) -> None:
    from .store import write
    write(HOME / "settings.json", json.dumps({**settings(), **new}, ensure_ascii=False, indent=1))


def documents() -> Path:
    """The Documents folder of Windows, also when OneDrive has moved it."""
    if WIN:
        import ctypes
        from ctypes import wintypes
        b = ctypes.create_unicode_buffer(260)
        if ctypes.windll.shell32.SHGetFolderPathW(wintypes.HWND(), 5, None, 0, b) == 0 and b.value:
            return Path(b.value)
    return Path.home() / "Documents"


def folder() -> Path:
    return Path(settings().get("folder") or documents() / "FlowCraft")


# ---------------------------------------------------------------- the few questions the pages ask

def _fits(row: dict, where: list) -> bool:
    for col, op, val in where:
        v = row.get(col)
        if op == "eq" and v != val or op == "is" and v is not val or op == "not" and v is val:
            return False
    return True


def table(store: Store, q: dict):
    """The pages were written for an online database. This answers the same questions from the files of the folder."""
    name, do, where, row = q.get("table"), q.get("do"), [tuple(w) for w in q.get("where") or []], q.get("row") or {}
    of = {c: v for c, o, v in where if o == "eq"}
    if name == "projects":
        if do == "insert":
            return [store.new(row.get("tool"), row.get("title"), row.get("data"))]
        if do == "update":
            if "deleted_at" in row:
                (store.throw if row["deleted_at"] else store.back)(of["id"])
                return [{"id": of["id"]}]
            m = store.save(of["id"], row, of.get("updated_at"))
            return [m] if m else []
        if do == "delete":
            store.throw(of["id"])
            return []
        rows = store.trash() if any(c == "deleted_at" and o == "not" for c, o, _ in where) else store.look()
        rows = [r for r in ({**r, "owner": "local", "is_public": False, "deleted_at": r.get("deleted_at")} for r in rows) if _fits(r, where)]
    elif name == "project_versions":
        if do == "insert":
            return [store.keep(row.get("project_id"), row)]
        rows = [v] if of.get("id") and (v := store.version(of["id"])) else store.versions(of["project_id"]) if of.get("project_id") else []
    elif name == "project_comments":
        import uuid

        from .store import now
        if do == "insert":
            i = row.get("project_id")
            c = {"id": str(uuid.uuid4()), "project_id": i, "body": str(row.get("body") or "")[:8000], "anchor": row.get("anchor"), "author": "local", "author_name": "Me", "resolved": False, "created_at": now()}
            store.put_comments(i, [*store.comments(i), c])
            return [c]
        if do in ("update", "delete"):
            c = next((c for c in store.all_comments() if c["id"] == of.get("id")), None)
            if c:
                keep = [x for x in store.comments(c["project_id"]) if x["id"] != c["id"]]
                store.put_comments(c["project_id"], keep if do == "delete" else sorted([*keep, {**c, "resolved": bool(row.get("resolved"))}], key=lambda x: x["created_at"]))
            return []
        rows = [r for r in (store.comments(of["project_id"]) if of.get("project_id") else store.all_comments()) if _fits(r, where)]
    else:
        return []
    if o := q.get("order"):
        rows.sort(key=lambda r: str(r.get(o[0]) or ""), reverse=not o[1])
    rows = rows[:q["limit"]] if isinstance(q.get("limit"), int) else rows
    cols = [c.strip() for c in str(q.get("cols") or "*").split(",")]
    if name == "projects" and ("*" in cols or "data" in cols):
        rows = [{**r, "data": d["data"]} for r in rows if (d := store.read(r["id"]))]
    return rows if "*" in cols else [{c: r.get(c) for c in cols} for r in rows]


def reveal(p: Path) -> None:
    if WIN:
        subprocess.Popen(f'explorer /select,"{p}"' if p.is_file() else f'explorer "{p}"')
    else:
        subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(p if p.is_dir() else p.parent)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


LOGO = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml"}


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".html": "text/html; charset=utf-8"}      # Windows sometimes calls .js plain text

    # the folder of logos, which Papershelf fills and the reader owns: it is only read
    def _logos(self) -> dict:
        d = together.logos(documents())
        rows = []
        for f in sorted(d.iterdir(), key=lambda f: f.name.casefold()) if d else ():
            if f.suffix.lower() in LOGO and not f.name.startswith(".") and f.is_file():
                rows.append({"name": f.stem, "file": f.name, "at": int(f.stat().st_mtime)})
        return {"folder": str(d) if d else "", "rows": rows[:3000]}

    def _logo(self, name: str):
        d = together.logos(documents())
        if not d or name not in {f.name for f in d.iterdir()} or Path(name).suffix.lower() not in LOGO or (d / name).stat().st_size > 40_000_000:
            return self.send_error(404)
        b = (d / name).read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", LOGO[Path(name).suffix.lower()])
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")        # an SVG may be opened by itself
        self.end_headers()
        self.wfile.write(b)

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(WEB), **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        # with these two a page may use all the processor's cores; pictures from other sites still load, without cookies
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        super().end_headers()

    def _own(self) -> bool:
        """Only our own pages may ask: the name must be this computer's, and another website cannot send our header."""
        port = self.server.server_address[1]
        good = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in good and (not origin or origin.split("://")[-1] in good) and self.headers.get("Sec-Fetch-Site", "same-origin") in ("same-origin", "none")

    def _json(self, x, code=200):
        b = json.dumps(x, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        path = urllib.parse.urlsplit(self.path).path
        if not self._own() and path.startswith(("/api/", "/preview/", "/models/", "/logo/")):
            return self._json({"error": "This page may not ask."}, 403)
        if path == "/api/where":
            return self._json({"flowcraft": __version__, "folder": str(self.server.store.folder)})
        if m := re.fullmatch(r"/api/take/([0-9a-f]{32})(/data)?", path):
            return self._take(m[1], bool(m[2]))
        if path == "/api/alive":
            return self._alive()
        if path == "/api/shelf":
            return self._json(together.state(self.server.store.folder, settings().get("papershelf") or ""))
        if path == "/api/about":
            import platform
            return self._json({**self.server.updates.about(), "folder": str(self.server.store.folder), "program": str(HERE.parent), "python": platform.python_version(), "system": f"{platform.system()} {platform.release()} {platform.machine()}", "cores": os.cpu_count()})
        if m := re.fullmatch(r"/api/model/(\w+)", path):
            return self._try(lambda: self.server.models.state(m[1]))
        if path == "/api/mind":
            return self._json(self.server.mind.about())
        if path == "/api/logos":
            return self._json(self._logos())
        if path.startswith("/logo/"):
            return self._logo(urllib.parse.unquote(path[6:]))
        if path == "/api/fonts":
            return self._json({"families": self.server.fonts.families()})
        if path == "/api/font":
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query); one = lambda k, d: q.get(k, [d])[0]
            f = self.server.fonts.find(one("family", "")[:200], int(float(one("weight", "400") or 400)), one("italic", "0") == "1")
            if not f or os.path.getsize(f["path"]) > 60_000_000:
                return self._json({"error": "This font is not on the computer."}, 404)
            data = Path(f["path"]).read_bytes(); self.send_response(200)
            for k, v in (("Content-Type", "application/octet-stream"), ("Content-Length", str(len(data))), ("X-Font-Index", str(f["index"])), ("X-Font-Soft", str(int(f["soft"]))), ("Cache-Control", "no-store")):
                self.send_header(k, v)
            self.end_headers()
            return self.wfile.write(data)
        if m := re.fullmatch(r"/models/(\w+)-(\w+)\.onnx", path):
            data = self.server.models.part(m[1], m[2])
            if data is None:
                return self.send_error(404)
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            return self.wfile.write(data)
        if m := re.fullmatch(r"/models/(\w+)\.onnx", path):
            p = self.server.models.path(m[1])
            if not p:
                return self.send_error(404)
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(p.stat().st_size))
            self.end_headers()
            with open(p, "rb") as f:
                return shutil.copyfileobj(f, self.wfile, 1 << 20)
        if m := re.fullmatch(r"/preview/([0-9a-f-]{36})\.png", path):
            b = base64.b64decode(self.server.store.preview(m[1]) or "")
            if not b:
                return self.send_error(404)
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            return self.wfile.write(b)
        if path.startswith("/api/"):
            return self._json({"error": "Unknown"}, 404)
        super().do_GET()

    def _try(self, do):
        try:
            return self._json(do())
        except ValueError as e:
            return self._json({"error": str(e)}, 400)

    def _take(self, token, data):
        """A file that was given to us with its page and border: first what it is, then the file itself, once."""
        t = self.server.given.get(token)
        if not t or time.monotonic() - t["at"] > 900:
            return self._json({"error": "This piece was taken already. Send it again."}, 404)
        if not data:
            return self._json({k: v for k, v in t.items() if k not in ("path", "at")})
        self.server.given.pop(token, None)
        try:
            b = Path(t["path"]).read_bytes()
        except OSError:
            return self._json({"error": "The file is no longer there."}, 404)
        self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _alive(self):
        """A window keeps this open. When the last one closes, the program can end."""
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        with self.server.count:
            self.server.open += 1
        try:
            while not self.server.ended:
                self.wfile.write(b": here\n\n")
                self.wfile.flush()
                time.sleep(3)
        except OSError:
            pass
        finally:
            with self.server.count:
                self.server.open -= 1
                self.server.last = time.monotonic()

    def _draw(self, q):
        """The words of the model as they come. When the page stops listening, the model stops too."""
        it = self.server.mind.draw(str(q.get("words") or ""), str(q.get("kind") or "auto"), str(q.get("now") or ""), q.get("rule") if isinstance(q.get("rule"), dict) else None)
        first = next(it)                          # what cannot begin is answered as an error
        more = next(it, None)
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.end_headers()
        try:
            self.wfile.write(json.dumps(first).encode() + b"\n")
            while more is not None:
                self.wfile.write(more.encode())
                self.wfile.flush()
                more = next(it, None)
        except ValueError as e:
            self.wfile.write(b"\x00" + json.dumps({"error": str(e)}).encode())
        except OSError:
            pass
        finally:
            it.close()

    def do_POST(self):
        if not self._own() or self.headers.get("X-FlowCraft") != "1":
            return self._json({"error": "This page may not ask."}, 403)
        n = int(self.headers.get("Content-Length") or 0)
        if n > MOST:
            return self._json({"error": f"This project is larger than {MOST >> 20} MB."}, 413)
        st, up = self.server.store, self.server.updates
        try:
            if self.path == "/api/update/file":
                if n > MOST_UPDATE:
                    raise ValueError("This file is too large for an update.")
                return self._json(up.take(self.rfile.read(n)))
            if m := re.fullmatch(r"/api/shelf/(pdf|png|pptx|svg)/([0-9a-f-]{36})", self.path):
                return self._json({"file": together.put(st, m[2], m[1], self.rfile.read(n))})
            if m := re.fullmatch(r"/api/figure/([0-9a-f-]{36})/([0-9.]{1,12})", self.path):
                together.figure(st, m[1], self.rfile.read(n), float(m[2]))
                return self._json({"ok": True})
            q = json.loads(self.rfile.read(n))
            path = self.path
            if path == "/api/table":
                return self._json({"rows": table(st, q)})
            if path == "/api/preview":
                png = str(q.get("png") or "")
                if base64.b64decode(png[:16]).startswith(b"\x89PNG") and len(png) < 4 << 20:
                    if q.get("w"):
                        png = base64.b64encode(together.sized(base64.b64decode(png), float(q["w"]))).decode()
                    st.save(q["id"], {"preview": png})
                return self._json({"ok": True, "sharp": together.wanted(str(q.get("id")), settings().get("papershelf") or "")})
            if path == "/api/pdf":
                b = pdf(str(q["svg"]), q["w"], q["h"])
                self.send_response(200)
                self.send_header("Content-Type", "application/pdf")
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                self.wfile.write(b)
                return None
            if path == "/api/reveal":
                p = st.path(str(q.get("id"))) if q.get("id") else None
                reveal(p or st.folder)
                return self._json({"ok": True})
            if path == "/api/model":
                do = {"get": "fetch", "stop": "stop", "remove": "remove"}[q["do"]]
                return self._json(getattr(self.server.models, do)(str(q["name"])))
            if path == "/api/code":
                return self._json(code.read(list(q["files"]), q.get("want"), str(q.get("say") or "en")))
            if path == "/api/mind":
                m, k = self.server.mind, lambda n: str(q.get(n) or "")
                do = {"get": lambda: m.fetch(k("name")), "stop": m.stop, "remove": lambda: m.remove(k("name")), "use": lambda: m.use(k("name")), "key": lambda: m.connect(k("place"), k("key"), k("url")),
                      "pick": lambda: m.pick(k("place"), k("model")), "drop": lambda: m.drop(k("place")), "sleep": lambda: (m.sleep(), m.about())[1]}[q["do"]]
                return self._json(do())
            if path == "/api/draw":
                return self._draw(q)
            if path == "/api/shelf":
                lib = settings().get("papershelf") or ""
                return self._json({"ok": True, **(together.open_library(lib) or {})} if q.get("do") == "open" else together.ask(st.folder, lib))
            if path == "/api/open" and not str(q.get("file")).lower().endswith(END):
                return self._json({"page": f"flowcraft-pro.html?new=1&take={self.server.give(q)}"})
            if path == "/api/open":
                i = st.bring(Path(q["file"]))
                return self._json({"page": f"flowcraft-{st.read(i)['tool']}.html?id={i}"})
            if path == "/api/update":
                do = {"look": up.ask, "fetch": up.fetch, "seen": up.seen, "weekly": lambda: up.weekly(bool(q.get("on"))), "apply": lambda: up.apply(self.server.server_port, self.server.stop)}[q["do"]]
                return self._json(do())
            if path == "/api/quit":
                self._json({"ok": True})
                self.server.stop()
                return None
            return self._json({"error": "Unknown"}, 404)
        except Conflict:
            return self._json({"error": "CONFLICT"}, 409)
        except (ValueError, KeyError, TypeError) as e:
            return self._json({"error": str(e) or "This request was not understood."}, 400)
        except OSError as e:
            return self._json({"error": f"The file could not be written: {e.strerror or e}"}, 500)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 128                    # a page asks for sixty files at once: with the usual 5, Windows refuses some of them and the page stays half dead

    def __init__(self, port, store):
        super().__init__(("127.0.0.1", port), Handler)
        self.gone = threading.Event()
        self.mind = Mind(HOME / "mind")
        self.models, self.updates, self.fonts = Models(HOME / "models"), Updates(settings, remember), Fonts()
        self.given = {}                                                 # pieces on their way to a window
        self.store, self.open, self.last, self.ended, self.count = store, 0, time.monotonic() + 30, False, threading.Lock()

    def give(self, q: dict) -> str:
        """A PDF page, a picture or a program that another program wants to have drawn. Nothing is copied before the window asks for it."""
        p = Path(str(q["file"]))
        if not p.is_file():
            raise ValueError("This file was not found.")
        size = p.stat().st_size
        if size > MOST:
            raise ValueError(f"This file is larger than {MOST >> 20} MB.")
        with open(p, "rb") as f:
            head = f.read(1024)
        end = p.suffix.lower()
        kind = "pdf" if b"%PDF" in head else "picture" if head.startswith((b"\x89PNG", b"\xff\xd8\xff")) or head[:4] == b"RIFF" and head[8:12] == b"WEBP" else "svg" if end == ".svg" and b"<svg" in head + p.read_bytes()[:200_000] else m[1].decode() if end == ".json" and (m := re.match(rb'\s*\{\s*"papershelf"\s*:\s*"(page|exam)"', head)) else "code" if end in CODE and b"\0" not in head else ""
        if not kind:
            raise ValueError("FlowCraft cannot draw this kind of file.")
        box = [float(x) for x in q.get("box") or []]
        if box and (len(box) != 4 or not all(-1e5 < x < 1e5 for x in box) or box[2] - box[0] < 1 or box[3] - box[1] < 1):
            raise ValueError("The border of the piece was not understood.")
        src = q.get("source") if isinstance(q.get("source"), dict) else {}
        token = uuid.uuid4().hex
        self.given = {k: v for k, v in self.given.items() if time.monotonic() - v["at"] < 900}
        self.given[token] = {"path": str(p), "at": time.monotonic(), "kind": kind, "name": p.name, "page": max(1, int(q.get("page") or 1)), "box": box, "title": " ".join(str(q.get("title") or "").split())[:120],
                             "source": {k: src[k] if k == "page" and isinstance(src[k], int) else str(src[k])[:300] for k in ("file", "title", "page") if k in src}}
        return token

    def stop(self):
        self.ended = True
        threading.Thread(target=self._close, daemon=True).start()

    def _close(self):
        self.mind.sleep()
        self.shutdown()
        self.server_close()                                             # the address is free for the next one
        self.gone.set()

    def handle_error(self, request, address):
        if not isinstance(sys.exc_info()[1], OSError):
            super().handle_error(request, address)

    def rest(self):
        """End a while after the last window has closed."""
        while not self.ended and (self.open or time.monotonic() - self.last < QUIET):
            time.sleep(1)
        self.stop()
        self.gone.wait(5)


# ---------------------------------------------------------------- window, shortcut, file type

def browser() -> str | None:
    if not WIN:
        return next((p for n in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge", "brave-browser") if (p := shutil.which(n))), None)
    own = ""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice") as k:
            own = winreg.QueryValueEx(k, "ProgId")[0].lower()
    except OSError:
        pass
    tails = [r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe", r"BraveSoftware\Brave-Browser\Application\brave.exe"]
    tails.sort(key=lambda t: not ("chrome" in own and "chrome.exe" in t or "brave" in own and "brave" in t))
    for t in tails:
        for r in (os.environ.get(k) for k in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA")):
            if r and (p := Path(r) / t).is_file():
                return str(p)
    return None


def pdf(svg: str, w: float, h: float) -> bytes:
    """A drawing as a real PDF: lines stay lines and text can be selected. The browser that is already here does it, without a window."""
    b = browser()
    if not b or not re.match(r"\s*(<\?xml[^>]*>\s*)?<svg[\s>]", svg):
        raise ValueError("No PDF can be made here.")
    w, h = float(w), float(h)
    if not (1 <= w <= 19000 and 1 <= h <= 19000):                                  # 5 metres, the largest sheet a PDF may have
        raise ValueError("This drawing is too large for one sheet.")
    mm = 25.4 / 96
    svg = re.sub(r"^\s*<[?]xml[^>]*>", "", svg)
    # nothing of the drawing may run or load anything
    page = f"""<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'">
<style>@page{{size:{w * mm:.3f}mm {h * mm:.3f}mm;margin:0}}html,body{{margin:0;padding:0;overflow:hidden;height:{h - 0.6:.2f}px;-webkit-print-color-adjust:exact;print-color-adjust:exact}}body>svg{{display:block;width:{w:.2f}px;height:{h:.2f}px}}</style>{svg}"""
    with tempfile.TemporaryDirectory(prefix="flowcraft-", ignore_cleanup_errors=True) as t:
        src, out = Path(t) / "page.html", Path(t) / "page.pdf"
        src.write_text(page, "utf-8")
        cmd = [b, "--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", f"--user-data-dir={Path(t) / 'p'}", "--no-pdf-header-footer", "--print-to-pdf-no-header", f"--print-to-pdf={out}"]
        if not WIN and os.geteuid() == 0:
            cmd.append("--no-sandbox")
        try:
            subprocess.run([*cmd, src.as_uri()], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, timeout=60, creationflags=0x08000000 if WIN else 0)
        except (OSError, subprocess.TimeoutExpired):
            raise ValueError("The PDF could not be made.") from None
        end = time.monotonic() + 15                                               # Edge can hand the work on and come back early
        while True:
            data = out.read_bytes() if out.is_file() else b""
            if data.startswith(b"%PDF") and b"%%EOF" in data[-1024:]:
                return data
            if time.monotonic() > end:
                raise ValueError("The PDF could not be made.")
            time.sleep(0.2)


def window(url: str) -> None:
    if b := browser():
        try:
            subprocess.Popen([b, f"--app={url}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, close_fds=True)
            return
        except OSError:
            pass
    import webbrowser
    webbrowser.open(url)


def tell(text: str) -> None:
    if WIN:
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, text, "FlowCraft", 0x40)
    else:
        print(text)


def _pythonw() -> str:
    p = Path(sys.executable).with_name("pythonw.exe")
    return str(p if WIN and p.is_file() else sys.executable)


def _powershell(script: str) -> bool:
    try:
        return subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], capture_output=True, timeout=60, creationflags=0x08000000).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


START = 'import sys\nfrom pathlib import Path\nsys.path.insert(0, str(Path(__file__).resolve().parent))\nfrom flowcraft.app import main\nmain()\n'
TYPE = "FlowCraft.Project"


def install() -> Path:
    """Copy the program to its own place, so the unzipped folder can be deleted. Nothing is fetched from the internet."""
    app = HOME / "app"
    new = HOME / "app.new"
    if HERE.parent != app:
        shutil.rmtree(new, ignore_errors=True)
        shutil.copytree(HERE, new / "flowcraft", ignore=shutil.ignore_patterns("__pycache__"))
        (new / "FlowCraft.pyw").write_text(START, encoding="utf-8")
        shutil.rmtree(app, ignore_errors=True)
        if app.exists():
            raise OSError("FlowCraft is still open. Close its windows, wait half a minute, then start again.")
        new.rename(app)
    start, icon = app / "FlowCraft.pyw", app / "flowcraft" / "web" / "icon.ico"
    if WIN:
        import winreg
        for key, value in ((rf"Software\Classes\{END}", TYPE), (rf"Software\Classes\{TYPE}", "FlowCraft project"), (rf"Software\Classes\{TYPE}\DefaultIcon", f'"{icon}",0'),
                           (rf"Software\Classes\{TYPE}\shell\open\command", f'"{_pythonw()}" "{start}" "%1"')):
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as k:
                winreg.SetValueEx(k, None, 0, winreg.REG_SZ, value)
        q = lambda s: "'" + str(s).replace("'", "''") + "'"
        _powershell("$s=New-Object -ComObject WScript.Shell;" + "".join(
            f"$l=$s.CreateShortcut((Join-Path ([Environment]::GetFolderPath('{w}')) 'FlowCraft.lnk'));$l.TargetPath={q(_pythonw())};$l.Arguments={q(chr(34) + str(start) + chr(34))};$l.IconLocation={q(str(icon) + ',0')};$l.WorkingDirectory={q(Path.home())};$l.Save();"
            for w in ("Desktop", "Programs")))
    return start


def end(port: int, wait: float = 12) -> None:
    """Close a FlowCraft that is open, and wait until it is."""
    for p in range(port, port + 10):
        until = time.monotonic() + wait
        while time.monotonic() < until:
            try:
                if not _ask(p, "/api/where").get("flowcraft"):
                    break
                _ask(p, "/api/quit", {})
            except (OSError, ValueError):
                break
            time.sleep(.4)


def uninstall() -> None:
    """The program goes. The projects stay."""
    if WIN:
        import winreg
        for key in (rf"{TYPE}\shell\open\command", rf"{TYPE}\shell\open", rf"{TYPE}\shell", rf"{TYPE}\DefaultIcon", TYPE, END):
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, rf"Software\Classes\{key}")
            except OSError:
                pass
        _powershell("foreach($w in 'Desktop','Programs'){Remove-Item (Join-Path ([Environment]::GetFolderPath($w)) 'FlowCraft.lnk') -ErrorAction SilentlyContinue}")
    where = folder()
    shutil.rmtree(HOME / "app", ignore_errors=True)
    shutil.rmtree(HOME / "models", ignore_errors=True)
    print(f"FlowCraft was removed. Your projects are still in {where}")


# ---------------------------------------------------------------- start

def _ask(port: int, path: str, body=None):
    r = urllib.request.Request(f"http://127.0.0.1:{port}{path}", None if body is None else json.dumps(body).encode(), {"X-FlowCraft": "1", "Content-Type": "application/json"})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r, timeout=5) as a:
        return json.load(a)


def _server(port: int, store: Store) -> tuple[Server | None, int]:
    """Our server, or the port of the one that is already open. Always the same port if possible: the browser keeps fonts and habits by address."""
    for p in range(port, port + 10):
        try:
            if _ask(p, "/api/where").get("flowcraft"):
                return None, p
        except (OSError, ValueError):
            pass
        try:
            return Server(p, store), p
        except OSError:
            continue
    raise OSError("FlowCraft could not find a free port.")


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(prog="flowcraft", description="Diagrams, posters, prototypes, schemas and data on your own computer.")
    ap.add_argument("file", nargs="?", help="a .flowcraft project to open; a PDF, a picture or a program to draw; or: install, uninstall, serve, quit")
    ap.add_argument("--page", type=int, default=1, help="with a PDF: the page")
    ap.add_argument("--box", help="with a page or a picture: only this part, x0,y0,x1,y1 in points from the top left (pixels in a picture)")
    ap.add_argument("--title", default="", help="the name of the new project")
    ap.add_argument("--source", default="", help="where it comes from, as JSON: file, title, page")
    ap.add_argument("--folder", type=Path, help="keep the projects in this folder from now on")
    ap.add_argument("--port", type=int, default=PORT)
    ap.add_argument("--version", action="version", version=__version__)
    a = ap.parse_args(argv)
    if sys.stdout is None or sys.stderr is None:                        # no console on Windows
        HOME.mkdir(parents=True, exist_ok=True)
        sys.stdout = sys.stderr = open(HOME / "flowcraft.log", "w", encoding="utf-8", buffering=1)
    try:
        if a.file == "uninstall":
            return uninstall()
        if a.file == "quit":
            return end(a.port)
        behind = a.file == "behind"                                     # after an update: the window is there and waits for us
        if behind:
            a.file = None
            until = time.monotonic() + 20
            while time.monotonic() < until:
                try:
                    _ask(a.port, "/api/where")
                    time.sleep(.3)
                except (OSError, ValueError):
                    break
        if a.file == "install":
            end(a.port)                                                 # an earlier version that is still open ends first
            print("Installed at", install())
            a.file = None
            if WIN:
                subprocess.Popen([_pythonw(), str(HOME / "app" / "FlowCraft.pyw")], close_fds=True)
                return None
        if a.folder:
            remember(folder=str(a.folder.expanduser().resolve()))
        store = Store(folder())
        srv, port = _server(a.port, store)
        stay = a.file == "serve"
        page = ""
        if srv:
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            together.show_card(HOME, store.folder)
            together.renew(settings().get("papershelf") or "")
            srv.updates.now_and_then()
            shutil.rmtree(HERE.parent / "before", ignore_errors=True) if Updates.can() else None
        if a.file and not stay:
            more = {} if a.file.lower().endswith(END) else {"page": a.page, "title": a.title, "box": [float(x) for x in a.box.split(",")] if a.box else [], "source": json.loads(a.source) if a.source else {}}
            page = _ask(port, "/api/open", {"file": str(Path(a.file).resolve()), **more})["page"]
        url = f"http://127.0.0.1:{port}/{page or 'flowcraft-hub.html'}"
        print(f"FlowCraft {__version__} is open at {url}\nYour projects: {store.folder}", flush=True)
        if not stay and not behind:
            window(url)
        if srv:
            srv.gone.wait() if stay else srv.rest()
    except KeyboardInterrupt:
        pass
    except Exception as e:
        import traceback
        traceback.print_exc()
        why = str(e)
        if isinstance(e, urllib.error.HTTPError):
            try:
                why = json.load(e)["error"]
            except (ValueError, KeyError):
                pass
        tell(f"FlowCraft could not open: {why}")
        sys.exit(1)
