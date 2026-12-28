"""The projects as ordinary files. One project is one file, "Name.flowcraft", in a folder the user can see, copy and send.

A file is JSON. Its first line holds the name, the tool and the dates, so a list of hundreds of projects reads only first lines.
Versions, comments and the trash are in ".flowcraft-more" inside the same folder. Every file is written beside its place first and then
put there in one step: a crash or a full disk never leaves half a project.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import shutil
import threading
import uuid
from pathlib import Path

END = ".flowcraft"
TOOLS = ("pro", "poster", "proto", "schema", "data", "photo")
META = ("id", "tool", "title", "created_at", "updated_at", "tags", "source", "deleted_at")
KEEP = 30                                       # versions without a name, for each project
ID = re.compile(r"[0-9a-f-]{36}")


def now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="microseconds")


def safe(title: str) -> str:
    """A title as a file name that Windows accepts too."""
    t = re.sub(r'[\x00-\x1f<>:"/\\|?*]+', " ", str(title or ""))
    t = re.sub(r"\s+", " ", t).strip(" .")[:100].strip(" .") or "Untitled"
    return f"{t}_" if re.fullmatch(r"(?i)(con|prn|aux|nul|com\d|lpt\d)(\..*)?", t) else t


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(f".{uuid.uuid4().hex[:8]}.part")
    try:
        with open(part, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(part, path)
    finally:
        part.unlink(missing_ok=True)


def pack(meta: dict, data, preview="") -> str:
    j = lambda x: json.dumps(x, ensure_ascii=False, separators=(",", ":"))
    return f'{{"flowcraft":1,"meta":{j(meta)},\n"preview":{j(preview or "")},\n"data":{j(data)}}}\n'


def unpack(path: Path) -> dict:
    d = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(d, dict) or not isinstance(d.get("meta"), dict) or "data" not in d or d["meta"].get("tool") not in TOOLS:
        raise ValueError("This is not a FlowCraft project.")
    return d


class Conflict(Exception):
    pass


class Store:
    def __init__(self, folder: Path):
        self.folder, self.side = Path(folder), Path(folder) / ".flowcraft-more"
        self.lock, self.seen, self.where = threading.RLock(), {}, {}
        self.more: list[Path] = []              # projects opened from elsewhere: they stay where they are
        self.folder.mkdir(parents=True, exist_ok=True)
        self.side.mkdir(exist_ok=True)
        if os.name == "nt":
            import ctypes
            ctypes.windll.kernel32.SetFileAttributesW(str(self.side), 2)

    # ---------- what there is

    def _head(self, p: Path) -> dict | None:
        """The first line of a project. Read again only when the file has changed."""
        try:
            s = p.stat()
            key = (s.st_mtime_ns, s.st_size)
            if self.seen.get(p, (None,))[0] != key:
                meta = None
                try:
                    with open(p, encoding="utf-8") as f:
                        line = f.readline(1 << 20).rstrip()
                    meta = json.loads(line[:-1] + "}")["meta"] if line.endswith(",") else unpack(p)["meta"]
                    if meta.get("tool") not in TOOLS or not ID.fullmatch(str(meta.get("id"))):
                        meta = None
                except (ValueError, KeyError, TypeError, AttributeError):
                    pass
                self.seen[p] = (key, meta)
            meta = self.seen[p][1]
            return dict(meta) if meta else None
        except OSError:
            return None

    def look(self) -> list[dict]:
        """Every project, also those that were copied, renamed or added with the file explorer."""
        with self.lock:
            files = sorted(p for p in self.folder.rglob(f"*{END}") if p.is_file() and not any(x.startswith(".") for x in p.relative_to(self.folder).parts))
            files += [p for p in self.more if p.is_file()]
            fits = lambda p, m: re.fullmatch(re.escape(safe(m["title"])) + r"( \(\d+\))?", p.stem)
            was, self.where, rows = self.where, {}, []
            known = [(p, m) for p in files if (m := self._head(p))]
            known.sort(key=lambda x: (was.get(x[1]["id"]) != x[0], not fits(*x)))      # of two files with one number, the first one we knew, or the one with its own name, is the original
            for p, m in known:
                if m["id"] in self.where:
                    if p in self.where.values():
                        continue
                    m = self._change(p, id=str(uuid.uuid4()), title=p.stem)          # a copy made in the explorer is a project of its own
                elif not fits(p, m):
                    m["title"] = p.stem                                               # renamed in the explorer
                self.where[m["id"]] = p
                rows.append({**m, "deleted_at": None})
            return rows

    def trash(self) -> list[dict]:
        return [m for p in (self.side / "trash").glob(f"*{END}") if (m := self._head(p))] if (self.side / "trash").is_dir() else []

    def path(self, i: str) -> Path | None:
        with self.lock:
            p = self.where.get(i)
            if p and (m := self._head(p)) and m["id"] == i:
                return p
            self.look()
            return self.where.get(i)

    def _gone(self, i: str) -> Path | None:
        p = self.side / "trash" / f"{i}{END}"
        return p if ID.fullmatch(str(i)) and p.is_file() else None

    def read(self, i: str) -> dict | None:
        p = self.path(i)
        if not p:
            return None
        d = unpack(p)
        m = next((r for r in self.look() if r["id"] == i), d["meta"])
        return {**m, "data": d["data"]}

    def preview(self, i: str) -> str:
        p = self.path(i)
        return unpack(p).get("preview", "") if p else ""

    # ---------- what changes

    def _change(self, p: Path, data=None, preview=None, **meta) -> dict:
        d = unpack(p)
        m = {**d["meta"], **meta}
        write(p, pack(m, d["data"] if data is None else data, d.get("preview", "") if preview is None else preview))
        return m

    def _free(self, title: str, but: Path | None = None, place: Path | None = None) -> Path:
        place, name = place or self.folder, safe(title)
        p, n = place / f"{name}{END}", 2
        while p.exists() and not (but and p.exists() and but.exists() and os.path.samefile(p, but)):
            p, n = place / f"{name} ({n}){END}", n + 1
        return p

    def new(self, tool: str, title: str, data) -> dict:
        if tool not in TOOLS:
            raise ValueError("This tool is unknown.")
        with self.lock:
            t = now()
            m = {"id": str(uuid.uuid4()), "tool": tool, "title": " ".join(str(title or "Untitled").split())[:200] or "Untitled", "created_at": t, "updated_at": t, "tags": []}
            p = self._free(m["title"])
            write(p, pack(m, data))
            self.where[m["id"]] = p
            return m

    def save(self, i: str, change: dict, stamp: str | None = None) -> dict | None:
        """Change a project. With a stamp, only when nobody else has saved it since."""
        with self.lock:
            p = self.path(i)
            if not p:
                return None
            m = self._head(p)
            if stamp and m["updated_at"] != stamp:
                raise Conflict
            new = {}
            if "title" in change and (t := " ".join(str(change["title"] or "").split())[:200] or "Untitled") != m["title"]:
                new["title"] = t
            if "tags" in change:
                new["tags"] = [str(t)[:40] for t in change["tags"] or []][:12]
            if "data" in change or new:
                new["updated_at"] = now()
            if isinstance(change.get("source"), dict):              # the book a figure was taken from; not a change of the drawing
                new["source"] = {k: v if k == "page" and isinstance(v, int) else str(v)[:300] for k, v in change["source"].items() if k in ("file", "title", "page")}
            m = self._change(p, data=change.get("data"), preview=change.get("preview"), **new)
            if "title" in new:
                to = self._free(m["title"], but=p, place=p.parent)
                if to != p:
                    os.replace(p, to)
                    self.more = [to if x == p else x for x in self.more]
                    self.where[i] = to
            return m

    def throw(self, i: str) -> None:
        """Into the trash. From the trash, for ever."""
        with self.lock:
            if p := self._gone(i):
                p.unlink()
                shutil.rmtree(self.side / "versions" / i, ignore_errors=True)
                (self.side / "comments" / f"{i}.json").unlink(missing_ok=True)
            elif p := self.path(i):
                self._change(p, deleted_at=now())
                (self.side / "trash").mkdir(exist_ok=True)
                shutil.move(str(p), str(self.side / "trash" / f"{i}{END}"))
                self.where.pop(i, None)

    def back(self, i: str) -> None:
        with self.lock:
            if p := self._gone(i):
                m = self._change(p, deleted_at=None)
                to = self._free(m["title"])
                shutil.move(str(p), str(to))
                self.where[i] = to

    def bring(self, p: Path) -> str:
        """Open a project file that somebody double-clicked, wherever it is."""
        p = Path(p).resolve()
        m = unpack(p)["meta"]
        if not ID.fullmatch(str(m.get("id"))):
            raise ValueError("This is not a FlowCraft project.")
        with self.lock:
            if self.folder.resolve() not in p.parents and p not in self.more:
                self.more.insert(0, p)
            self.look()
            return next((i for i, w in self.where.items() if os.path.samefile(w, p)), m["id"])

    def move(self, to: Path) -> int:
        """Another folder for the projects. All of them go there, with their versions and the trash."""
        to = Path(to)
        with self.lock:
            if to.resolve() == self.folder.resolve():
                return 0
            if self.folder.resolve() in to.resolve().parents:
                raise ValueError("The new folder cannot be inside the old one.")
            new, n = Store(to), 0
            self.look()
            for p in [p for p in self.where.values() if p not in self.more]:
                t = new._free(p.stem, place=to / p.parent.relative_to(self.folder))
                t.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(p), str(t))
                n += 1
            for f in [f for f in self.side.rglob("*") if f.is_file()]:
                t = new.side / f.relative_to(self.side)
                if not t.exists():
                    t.parent.mkdir(parents=True, exist_ok=True)
                    shutil.move(str(f), str(t))
            self.folder, self.side, self.seen, self.where = new.folder, new.side, {}, {}
            return n

    # ---------- versions and comments

    def versions(self, i: str, full=False) -> list[dict]:
        out = []
        for f in (self.side / "versions" / i).glob("*.json") if ID.fullmatch(str(i)) else []:
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
                out.append(d if full else {k: v for k, v in d.items() if k != "data"})
            except (OSError, ValueError):
                pass
        return sorted(out, key=lambda v: v["created_at"], reverse=True)

    def version(self, v: str) -> dict | None:
        f = next((self.side / "versions").glob(f"*/{v}.json"), None) if ID.fullmatch(str(v)) else None
        return json.loads(f.read_text(encoding="utf-8")) if f else None

    def keep(self, i: str, row: dict) -> dict:
        if not ID.fullmatch(str(i)) or not self.path(i):
            raise ValueError("This project was not found.")
        with self.lock:
            v = {"id": str(uuid.uuid4()), "project_id": i, "title": str(row.get("title") or "")[:200], "label": str(row["label"])[:200] if row.get("label") else None, "created_at": now(), "author": "local", "data": row.get("data")}
            write(self.side / "versions" / i / f"{v['id']}.json", json.dumps(v, ensure_ascii=False))
            for old in [x for x in self.versions(i) if not x.get("label")][KEEP:]:
                (self.side / "versions" / i / f"{old['id']}.json").unlink(missing_ok=True)
            return v

    def comments(self, i: str) -> list[dict]:
        try:
            return json.loads((self.side / "comments" / f"{i}.json").read_text(encoding="utf-8")) if ID.fullmatch(str(i)) else []
        except (OSError, ValueError):
            return []

    def all_comments(self) -> list[dict]:
        return [c for f in (self.side / "comments").glob("*.json") for c in self.comments(f.stem)]

    def put_comments(self, i: str, rows: list[dict]) -> None:
        if not ID.fullmatch(str(i)):
            raise ValueError("This project was not found.")
        write(self.side / "comments" / f"{i}.json", json.dumps(rows, ensure_ascii=False))
