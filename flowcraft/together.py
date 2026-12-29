"""Papershelf, the library beside this program. The agreement between the two is docs/TOGETHER.md.

FlowCraft leaves a card where Papershelf finds it, and may ask one thing: that the folder of projects stands on the shelves.
Exports for the shelves are written into the folder of projects, so Papershelf finds them there. Nothing goes over the internet.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import struct
import subprocess
import sys
import time
import uuid
import zlib
from pathlib import Path

from . import __version__
from .store import safe, write

NUMBER = 2
SITE = "https://github.com/jabnoun4070/papershelf"
SHELF = "On my shelves"                         # the folder of the exports, inside the folder of projects
KINDS = {"pdf": b"%PDF", "png": b"\x89PNG", "pptx": b"PK\x03\x04", "svg": b"<"}
HERE = Path(__file__).resolve().parent
WIN = sys.platform == "win32"


def _read(p: Path) -> dict:
    try:
        d = json.loads(p.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _theirs() -> Path:
    b = os.environ.get("PAPERSHELF_MODELS") or (Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "Papershelf" if WIN else Path.home() / ".papershelf")
    return Path(b) / "together.json"


def show_card(home: Path, projects: Path) -> None:
    """Our own card, written at every start."""
    exe = Path(sys.executable)
    quiet = exe.with_name("pythonw.exe")
    start = HERE.parent / "FlowCraft.pyw"
    cmd = [str(quiet if WIN and quiet.is_file() else exe), *([str(start)] if start.is_file() else ["-m", "flowcraft"])]
    try:
        write(Path(home) / "together.json", json.dumps({"program": "flowcraft", "version": __version__, "together": NUMBER, "does": ["figure", "code", "page", "exam"], "maker": str(HERE / "web" / "flowcraft-exam.js"), "start": cmd, "projects": str(Path(projects).resolve()), "plugin": str(HERE / "papershelf_plugin.py")}, ensure_ascii=False, indent=1))
    except OSError:
        pass                                    # Papershelf then does not see us, and that is all


def partner(named="") -> dict | None:
    """Papershelf's library, from its card, or in its usual place when it is a version without a card."""
    c = _read(_theirs())
    lib = c.get("library") if c.get("program") == "papershelf" else None
    start = c.get("start") if isinstance(c.get("start"), list) and all(isinstance(x, str) for x in c["start"]) and c["start"] else []
    if start and not all(Path(x).is_file() for x in start if os.path.isabs(x)):
        start, lib = [], None                   # it was removed
    for p, new in ((lib, True), (named, False), (Path.home() / "Papershelf", False)):
        if p and _read(Path(p) / "source.json").get("folder"):
            return {"library": Path(p), "version": str(c.get("version") or "")[:20] if new else "", "asks": new and isinstance(c.get("together"), int), "start": start if new else []}
    return None


def logos(documents: Path) -> Path | None:
    """The folder "Logos and brands": as Papershelf's card names it, or in Documents."""
    c = _read(_theirs())
    own = c.get("logos") if c.get("program") == "papershelf" else None
    for p in (own, documents / "Logos and brands"):
        if isinstance(p, (str, Path)) and p and Path(p).name == "Logos and brands" and Path(p).is_dir():
            return Path(p)
    return None


def _seen(p: dict, projects: Path) -> bool:
    here = os.path.normcase(os.path.realpath(projects))
    more = _read(p["library"] / "folders.json").get("more")
    for f in [_read(p["library"] / "source.json").get("folder"), *(more if isinstance(more, list) else [])]:
        if isinstance(f, str) and (here == (top := os.path.normcase(os.path.realpath(f))) or here.startswith(top.rstrip("\\/") + os.sep)):
            return True
    return False


def state(projects: Path, named="") -> dict:
    p = partner(named)
    if not p:
        return {"found": False, "site": SITE}
    plug = p["library"] / "plugins" / "flowcraft.py"
    return {"found": True, "site": SITE, "version": p["version"], "library": str(p["library"]), "projects": str(projects), "asks": p["asks"], "opens": bool(p["start"]), "on": plug.is_file() and _seen(p, projects)}


def ask(projects: Path, named="", wait=9.0) -> dict:
    """Ask that the folder of projects stands on the shelves. {ok, say, later}: later when Papershelf is closed and answers at its next start."""
    p = partner(named)
    if not p:
        raise ValueError("Papershelf was not found on this computer. Open it once, then try again.")
    if not p["asks"]:                           # before Papershelf 2.4: the plugin is given, the folder must be added there by hand
        d = p["library"] / "plugins"
        d.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(HERE / "papershelf_plugin.py", d / "flowcraft.py")
        return {"ok": True, "later": False, "hand": not _seen(p, projects), "projects": str(projects)}
    d, name = p["library"] / "together", uuid.uuid4().hex[:12]
    q, a = d / f"ask-{name}.json", d / f"answer-{name}.json"
    for old in d.glob("ask-*.json") if d.is_dir() else ():      # one question is enough
        if _read(old).get("from") == "flowcraft":
            old.unlink(missing_ok=True)
    write(q, json.dumps({"together": NUMBER, "from": "flowcraft", "do": "shelf"}))
    end = time.monotonic() + wait
    while time.monotonic() < end:
        if a.is_file():
            got = _read(a)
            a.unlink(missing_ok=True)
            return {"ok": bool(got.get("ok")), "say": str(got.get("say") or "")[:300], "later": False}
        time.sleep(.2)
    return {"ok": True, "say": "", "later": True}


def renew(named="") -> None:
    """A Papershelf without a card gets a newer plugin from us, once the person has connected the two."""
    p, own = partner(named), HERE / "papershelf_plugin.py"
    try:
        if p and not p["asks"] and (to := p["library"] / "plugins" / "flowcraft.py").is_file() and to.read_bytes() != own.read_bytes():
            shutil.copyfile(own, to)
    except OSError:
        pass


def open_library(named="") -> None:
    p = partner(named)
    if not p or not p["start"]:
        raise ValueError("Open Papershelf from its icon.")
    subprocess.Popen(p["start"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, close_fds=True)


# ---------- a drawing inside a text of Papershelf ----------
def _chunk(kind: bytes, b: bytes) -> bytes:
    return struct.pack(">I", len(b)) + kind + b + struct.pack(">I", zlib.crc32(kind + b))


def sized(png: bytes, w: float, at="") -> bytes:
    """The picture with its true size written into it (w: its width in the drawing, 96 to the inch), and the state of the project it shows."""
    if png[:8] != b"\x89PNG\r\n\x1a\n" or png[12:16] != b"IHDR" or not 0 < w < 1e6:
        raise ValueError("This picture was not understood.")
    k = round(struct.unpack(">I", png[16:20])[0] / w * 96 / .0254)
    return png[:33] + _chunk(b"pHYs", struct.pack(">IIB", k, k, 1)) + (_chunk(b"tEXt", b"flowcraft\0" + at.encode("latin-1", "replace")) if at else b"") + png[33:]


def wanted(i: str, named="") -> bool:
    """Does a text or an exercise sheet of Papershelf show this project? Then it gets a sharp picture after each change."""
    p = partner(named)
    ids = _read(p["library"] / "together" / "uses.json").get("projects") if p else None
    return isinstance(ids, list) and i in ids


def figure(store, i: str, png: bytes, w: float) -> None:
    m = next((r for r in store.look() if r["id"] == i), None)
    if not m:
        raise ValueError("Save the project first.")
    d = store.side / "figures"
    d.mkdir(parents=True, exist_ok=True)
    t = d / f".{i}.part"
    t.write_bytes(sized(png, w, str(m["updated_at"])))
    os.replace(t, d / f"{i}.png")


def put(store, i: str, kind: str, data: bytes) -> str:
    """An export of a project for the shelves. The same project writes over its own earlier export, also when its name has changed."""
    if kind not in KINDS or not data.lstrip().startswith(KINDS[kind]):
        raise ValueError("This export was not understood.")
    m = next((r for r in store.look() if r["id"] == i), None)
    if not m:
        raise ValueError("Save the project first.")
    with store.lock:
        f = store.side / "shelf.json"
        book, d = _read(f), store.folder / SHELF
        d.mkdir(exist_ok=True)
        mine = book.setdefault(i, {}) if isinstance(book.get(i, {}), dict) else {}
        was = str(mine.get(kind) or "")
        used = {str(v) for k, x in book.items() if k != i and isinstance(x, dict) for v in x.values()}
        base, n = safe(m["title"]), 2
        name = f"{base}.{kind}"
        while name in used or name != was and (d / name).exists():
            name, n = f"{base} ({n}).{kind}", n + 1
            if name == was:
                break
        t = d / f".{uuid.uuid4().hex[:8]}.part"
        try:
            t.write_bytes(data)
            if was and was != name and re.fullmatch(r"[^/\\]+", was) and (d / was).is_file():
                os.replace(d / was, d / name)       # the renamed file first, so that the library knows it again
            os.replace(t, d / name)
        finally:
            t.unlink(missing_ok=True)
        mine[kind] = name
        book[i] = mine
        write(f, json.dumps(book, ensure_ascii=False))
        return f"{SHELF}/{name}"
