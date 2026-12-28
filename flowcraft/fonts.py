"""The fonts of this computer: which there are, and the file of one of them.

Letters can be turned into shapes exactly only with the font itself. The window cannot read
font files, so this reads their small tables of names (never the letters) and hands over the
one file that is asked for by name. Nothing leaves the computer."""
import os, struct, sys, threading
from pathlib import Path

KINDS = {".ttf", ".otf", ".ttc", ".otc"}


def folders():
    out = []
    if os.name == "nt":
        out += [Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts", Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft/Windows/Fonts"]
    elif sys.platform == "darwin":
        out += [Path("/System/Library/Fonts"), Path("/Library/Fonts"), Path.home() / "Library/Fonts"]
    else:
        out += [Path("/usr/share/fonts"), Path("/usr/local/share/fonts"), Path.home() / ".fonts", Path.home() / ".local/share/fonts"]
    return [p for p in out if p.is_dir()]


def _names(f, base):
    """Family names, weight, slant and whether the weight can change, of the font that begins at base."""
    f.seek(base); head = f.read(12)
    if len(head) < 12 or head[:4] not in (b"\0\1\0\0", b"OTTO", b"true"):
        return None
    n = struct.unpack(">H", head[4:6])[0]; tables = {}
    for _ in range(min(n, 64)):
        t = f.read(16)
        if len(t) < 16:
            return None
        tables[t[:4]] = struct.unpack(">II", t[8:16])
    if b"name" not in tables:
        return None
    off, size = tables[b"name"]; f.seek(off); d = f.read(min(size, 400_000))
    _, count, start = struct.unpack(">HHH", d[:6]); fam = {}
    for i in range(min(count, 2000)):
        r = d[6 + i * 12:18 + i * 12]
        if len(r) < 12:
            break
        plat, enc, lang, kind, ln, o = struct.unpack(">6H", r)
        if kind not in (1, 16) or plat not in (0, 1, 3):
            continue
        raw = d[start + o:start + o + ln]
        try:
            v = raw.decode("mac-roman" if plat == 1 else "utf-16-be").strip("\0 ")
        except UnicodeError:
            continue
        if v:
            fam.setdefault(kind, {}).setdefault(v, plat == 3 and lang == 0x409)
    names = [v for k in (16, 1) for v, en in sorted(fam.get(k, {}).items(), key=lambda q: not q[1])]
    if not names:
        return None
    weight, italic = 400, False
    if b"OS/2" in tables:
        f.seek(tables[b"OS/2"][0]); o = f.read(64)
        if len(o) >= 64:
            weight = struct.unpack(">H", o[4:6])[0] or 400; italic = bool(struct.unpack(">H", o[62:64])[0] & 0x201)
    return {"names": list(dict.fromkeys(names)), "weight": weight * 100 if weight < 10 else weight, "italic": italic, "soft": b"fvar" in tables}


def read(path):
    out = []
    try:
        with open(path, "rb") as f:
            top = f.read(12)
            if top[:4] == b"ttcf":
                k = min(struct.unpack(">I", top[8:12])[0], 64); at = struct.unpack(f">{k}I", f.read(4 * k))
            else:
                at = (0,)
            for i, b in enumerate(at):
                n = _names(f, b)
                if n:
                    out.append({**n, "path": str(path), "index": i})
    except (OSError, struct.error):
        pass
    return out


class Fonts:
    def __init__(self):
        self._all = None; self._lock = threading.Lock()

    def all(self):
        with self._lock:
            if self._all is None:
                self._all = []
                for d in folders():
                    for root, _, files in os.walk(d):
                        for n in files:
                            if os.path.splitext(n)[1].lower() in KINDS:
                                self._all += read(Path(root) / n)
            return self._all

    def families(self):
        """Every family once, by the name a page has to use."""
        seen = {}
        for f in self.all():
            n = f["names"][0]
            if not n.startswith((".", "@")):
                seen.setdefault(n.lower(), n)
        return sorted(seen.values(), key=str.lower)

    def find(self, family, weight=400, italic=False):
        q = family.strip().strip("\"'").lower(); best = None
        for f in self.all():
            if q not in (n.lower() for n in f["names"]):
                continue
            miss = (f["italic"] != italic) * 1000 + (0 if f["soft"] else abs(f["weight"] - weight)) + (q != f["names"][0].lower()) * 5
            if best is None or miss < best[0]:
                best = (miss, f)
        return best and best[1]
