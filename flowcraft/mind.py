"""Words become a diagram: a small language model on this computer, or one behind a key of the person's own.

The model only writes a few lines of text that name the boxes and arrows. FlowCraft reads these lines, repairs them and draws
them, so nothing the model says can change a file or run anything.

The engine is llama.cpp (MIT), the models are Qwen3.5 (Apache 2.0). What Papershelf or Ollama already have on this computer
is used where it stands, so nothing is fetched twice. The way of doing this comes from Papershelf (MIT, the same author).
"""
from __future__ import annotations

import atexit
import base64
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tarfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from hashlib import sha256
from pathlib import Path

WIN = sys.platform == "win32"
BUILD = "b9860"
ENGINE = {"win32": ("llama-b9860-bin-win-cpu-x64.zip", 17_479_443, "d33871623713345cd90b54e516ebada79039cab636e51b22c8c9feae72567837"),
          "linux": ("llama-b9860-bin-ubuntu-x64.tar.gz", 15_851_454, "b68e8072eb88d1cc8b8e9d6ea8237aae87b34c6d8bbffda958c870e4dc949714"),
          "darwin": ("llama-b9860-bin-macos-arm64.tar.gz", 11_136_850, "35a2e8c3528adc71db5044e7ad7de8d8b96a4221e737958915e31538a005f1d9")}
ENGINE_AT = "https://github.com/ggml-org/llama.cpp/releases/download/{0}/{1}"
HUB = "https://huggingface.co/unsloth/{0}-GGUF/resolve/main/{0}-Q4_K_M.gguf"
SIZES = [{"id": "small", "file": "Qwen3.5-0.8B", "size": 533_000_000, "sha": "bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517", "needs": 3},
         {"id": "medium", "file": "Qwen3.5-2B", "size": 1_280_835_840, "sha": "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223", "needs": 6},
         {"id": "large", "file": "Qwen3.5-4B", "size": 2_740_000_000, "sha": "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4", "needs": 12}]
REST = 300                                      # seconds without a question before the memory is given back
ROOM = 6144                                     # what the model on this computer keeps in view, in tokens
OLLAMA = "http://127.0.0.1:11434"
LOCAL = urllib.request.build_opener(urllib.request.ProxyHandler({}))

# address, page for the key, what a key looks like, which model first
PLACES = {
    "gemini": {"name": "Google Gemini", "url": "https://generativelanguage.googleapis.com/v1beta/openai", "keys": "https://aistudio.google.com/apikey", "like": r"AI\w[\w.-]{20,}|AQ\.[\w.-]{20,}", "first": r"gemini-[\d.]+-flash$", "free": True},
    "groq": {"name": "Groq", "url": "https://api.groq.com/openai/v1", "keys": "https://console.groq.com/keys", "like": r"gsk_\w{20,}", "first": r"gpt-oss-120b|llama-[\d.]+-70b|qwen", "free": True},
    "openrouter": {"name": "OpenRouter", "url": "https://openrouter.ai/api/v1", "keys": "https://openrouter.ai/settings/keys", "like": r"sk-or-[\w-]{20,}", "first": r":free$", "free": True},
    "mistral": {"name": "Mistral", "url": "https://api.mistral.ai/v1", "keys": "https://console.mistral.ai/api-keys", "like": r"\w{24,}", "first": r"mistral-medium-latest|mistral-large-latest|mistral-small-latest", "free": True},
    "anthropic": {"name": "Anthropic Claude", "url": "https://api.anthropic.com/v1", "keys": "https://platform.claude.com/settings/keys", "like": r"sk-ant-[\w-]{20,}", "first": r"sonnet|haiku"},
    "openai": {"name": "OpenAI", "url": "https://api.openai.com/v1", "keys": "https://platform.openai.com/api-keys", "like": r"sk-(?!ant-|or-)[\w-]{20,}", "first": r"gpt-[\d.]+-mini$|gpt-[\d.]+$"},
    "own": {"name": "A server of your own", "url": "", "keys": "", "like": r".{0,300}", "first": r"."},
}
SKIP = re.compile(r"embed|whisper|tts|audio|image|imagen|veo|lyria|live|guard|moderation|dall|sora|realtime|transcri|ocr|robotics|computer-use|aqa|rerank|codestral|deep-research", re.I)


# ======================= what the model is asked =======================
RULE = """You turn what a person writes into {what}.
Answer with these lines only: no greeting, no explanation, no code fence.
Write in the language of the person. Texts are short: one to six words.
Use only what the person said, and what is plainly part of it."""
SHOW = {
    "flow": ("the numbered steps of a flowchart, one per line", """A question ends with ? and says to which step each answer leads.
A step that does not lead to the next one says so with -> and a number, or -> end.""", [
        ("making tea: boil water, put the tea in the cup, pour. If it is too strong add water, otherwise drink", """1. Boil the water
2. Put the tea in the cup
3. Pour the water
4. Too strong? yes: 5, no: 6
5. Add water -> 4
6. Drink"""),
        ("connexion : l'utilisateur tape son mot de passe, on le compare à la base. S'il est juste la page s'ouvre. S'il est faux il recommence, et après trois erreurs le compte est bloqué", """1. Taper le mot de passe
2. Comparer avec la base
3. Mot de passe juste ? oui: 4, non: 5
4. Ouvrir la page -> fin
5. Trois erreurs ? oui: 6, non: 1
6. Bloquer le compte -> fin""")]),
    "parts": ("a diagram of parts and arrows: one arrow per line, as part -> part, with a word after : if it is needed", """A part keeps exactly the same name when it comes again.
Things that happen side by side have lines of their own. When several parts are joined, each has its own arrow to the part that joins them.""", [
        ("La photo passe dans un CNN et le texte dans BERT. Les deux sont réunis par une fusion, puis un classifieur donne l'émotion", """Photo -> CNN
Texte -> BERT
CNN -> Fusion
BERT -> Fusion
Fusion -> Classifieur
Classifieur -> Émotion"""),
        ("the phone talks to the server over wifi, the server reads and writes the database and sends mails with a mail service", """Phone -> Server: wifi
Server -> Database: reads, writes
Server -> Mail service: sends mails""")]),
    "tree": ("a tree that goes from the whole to its parts, one per line", "What is below something has two more spaces at the front. One line at the top without spaces.", [
        ("une école : un directeur, deux services, études et finances, chacun avec un chef et des employés", """Directeur
  Service des études
    Chef des études
    Employés des études
  Service des finances
    Chef des finances
    Employés des finances""")]),
    "mind": ("a mind map, one idea per line", "What belongs to an idea has two more spaces at the front. The subject stands alone at the top. Under it three to six branches, each with two to four ideas.", [
        ("solar energy", """Solar energy
  How it works
    Panels
    Inverter
    Battery
  Good sides
    Clean
    Cheap to run
  Limits
    Night
    First price"""),
        ("carte mentale : préparer un voyage", """Préparer un voyage
  Papiers
    Passeport
    Billets
  Bagages
    Vêtements
    Médicaments
  Argent
    Budget
    Carte bancaire""")]),
    "cycle": ("a circle: its three to eight steps in order, numbered, one per line", "The last step leads back to the first by itself. Do not write the name of the circle.", [
        ("the water cycle", """1. Evaporation
2. Clouds
3. Rain
4. Rivers and sea""")]),
    "sequence": ("a sequence diagram: who says what to whom, in order, one message per line, as from -> to: message", "An answer to a message is written with --> in place of ->.", [
        ("un client demande un article à la boutique, qui regarde dans son stock et répond", """Client -> Boutique: demande un article
Boutique -> Stock: cherche l'article
Stock --> Boutique: disponible
Boutique --> Client: donne le prix"""),
        ("a phone asks the server for the news, the server asks a cache first", """Phone -> Server: asks for the news
Server -> Cache: looks for a copy
Cache --> Server: gives the copy
Server --> Phone: sends the news""")]),
    "class": ("a class diagram", """First each class: its name, then its fields and methods, one per line with two spaces at the front.
Then the links: A --|> B means that A is a kind of B. A --> B: 1 * means that one A has many B.""", [
        ("un compte a un solde, on peut déposer. Un compte épargne et un compte courant sont des comptes. Un client a plusieurs comptes", """Compte
  -solde: double
  +deposer(montant: double)
CompteEpargne
  -taux: double
CompteCourant
  -decouvert: double
Client
  -nom: String

CompteEpargne --|> Compte
CompteCourant --|> Compte
Client --> Compte: 1 *""")]),
    "data": ("the tables of a database", """Each table: its name, then its columns, one per line with two spaces at the front, as name type.
A star stands after the primary key. A column that points to another table ends with -> and the name of that table.""", [
        ("clients and their orders of products", """client
  id* int
  name varchar
product
  id* int
  label varchar
  price decimal
orders
  id* int
  client_id int -> client
  product_id int -> product
  day date""")]),
    "timeline": ("a timeline, one line for each date, as date: what happened, in order of time", "Write only dates that you are sure of.", [
        ("the phone: 1876 Bell, 1973 first mobile, 2007 iPhone", """1876: Bell and the telephone
1973: First mobile phone
2007: iPhone""")]),
}
HINT = [
    ("mind", r"mind ?-?map|brainstorm|carte (?:mentale|heuristique|conceptuelle)|id[ée]es (?:sur|autour)|خريطة ذهنية|خارطة ذهنية"),
    ("sequence", r"sequence diagram|diagramme de s[ée]quence|s[ée]quence uml|échanges? de messages|مخطط (?:ال)?(?:تتابع|تسلسل)"),
    ("class", r"class diagram|diagramme de classes?|classes? uml|\buml\b.*\bclass|h[ée]rite|inherits?\b|مخطط (?:ال)?(?:فئات|أصناف|كلاس)"),
    ("data", r"\bdatabase (?:of|for|with)|\btables? (?:of|for)\b|data model|\berd?\b|entity|relational|base de donn[ée]es (?:de|d['’]|du|des|pour|avec)|mod[èe]le relationnel|\bmcd\b|\bmld\b|entit[ée]|sch[ée]ma relationnel|قاعدة بيانات|قواعد بيانات"),
    ("timeline", r"time ?line|chronolog|\bhistory of|\bhistoire (?:de|du|des)|\bfrise|roadmap|feuille de route|خط زمني|جدول زمني|تاريخ"),
    ("cycle", r"\bcycle\b|life ?cycle|cyclique|\bpdca\b|دورة"),
    ("tree", r"org(?:ani[sz]ation)? ?-?chart|organigram|hierarch|hi[ée]rarch|family tree|\btree\b|\barbre\b|\barborescence|taxonom|classification of|هيكل|شجرة"),
    ("parts", r"pipeline|architecture|\bnetwork\b|r[ée]seau|\bsystem\b|syst[èe]me|\bcnn\b|\blstm\b|\bbert\b|transformer|encoder|encodeur|fusion|components?\b|composants?|\brag\b|\bapi\b|معماري|بنية|شبكة|نظام"),
]
CHANGE = """You change a diagram that is written as text, one thing per line.
Answer with the whole text again, with the change in it: no greeting, no explanation, no code fence.
Keep every line that the change does not touch exactly as it is. Keep the same way of writing."""


def kind_of(words: str) -> str:
    t = words.lower()
    for k, x in HINT:
        if re.search(x, t):
            return k
    return "flow"


def question(words: str, kind="auto", now="", wide=False, rule=None) -> tuple[list[dict], str]:
    """The messages for the model, and the kind of figure they ask for."""
    words = re.sub(r"[ \t]+", " ", words).strip()[:60000 if wide else 7000]
    if now.strip():
        if len(now) > (40000 if wide else 6000):
            raise ValueError("This diagram is too large to be changed by words here. Change its text yourself.")
        return [{"role": "system", "content": CHANGE},
                {"role": "user", "content": "The diagram:\nStart -> Read the file\nRead the file -> Empty?\nEmpty? -yes-> End\nEmpty? -no-> Print it\n\nThe change: after printing, close the file"},
                {"role": "assistant", "content": "Start -> Read the file\nRead the file -> Empty?\nEmpty? -yes-> End\nEmpty? -no-> Print it\nPrint it -> Close the file\nClose the file -> End"},
                {"role": "user", "content": f"The diagram:\n{now.strip()}\n\nThe change: {words}"}], ""
    if rule:                                    # a figure for an exam: its rule stands beside the drawing (flowcraft-exam.js)
        k, what, more, shown = "exam", str(rule.get("what"))[:400], str(rule.get("how"))[:2000], [(str(a)[:600], str(b)[:600]) for a, b in list(rule.get("shows") or [])[:6]]
    else:
        k = kind if kind in SHOW else kind_of(words)
        what, more, shown = SHOW[k]
    m = [{"role": "system", "content": RULE.format(what=what) + "\n" + more}]
    for a, b in shown:
        m += [{"role": "user", "content": a}, {"role": "assistant", "content": b}]
    return m + [{"role": "user", "content": words}], k


# ======================= keys =======================
def _dpapi(data: bytes, close: bool) -> bytes:
    import ctypes
    from ctypes import wintypes as w

    class Blob(ctypes.Structure):
        _fields_ = [("n", w.DWORD), ("p", ctypes.POINTER(ctypes.c_char))]
    crypt, kernel = ctypes.WinDLL("crypt32", use_last_error=True), ctypes.WinDLL("kernel32")
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    buf = ctypes.create_string_buffer(data, len(data))
    a, b = Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), Blob()
    f = crypt.CryptProtectData if close else crypt.CryptUnprotectData
    f.argtypes = [ctypes.POINTER(Blob), w.LPCWSTR if close else ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, w.DWORD, ctypes.POINTER(Blob)]
    f.restype = w.BOOL
    if not f(ctypes.byref(a), None, None, None, None, 1, ctypes.byref(b)):      # 1: never ask with a window
        raise OSError(ctypes.get_last_error(), "Windows could not open or close the key")
    try:
        return ctypes.string_at(b.p, b.n)
    finally:
        kernel.LocalFree(b.p)


def _read(f: Path) -> dict:
    try:
        d = json.loads(f.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _write(f: Path, d: dict, private=False) -> None:
    f.parent.mkdir(parents=True, exist_ok=True)
    t = f.with_name(f.name + ".new")
    t.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    if private and not WIN:
        os.chmod(t, 0o600)
    os.replace(t, f)


def _sum(p: Path) -> str:
    h = sha256()
    with open(p, "rb") as f:
        while b := f.read(1 << 20):
            h.update(b)
    return h.hexdigest()


def memory() -> float:
    """All the memory of this computer, in GB."""
    try:
        if WIN:
            import ctypes

            class M(ctypes.Structure):
                _fields_ = [("n", ctypes.c_ulong), ("load", ctypes.c_ulong), *[(k, ctypes.c_ulonglong) for k in ("total", "free", "a", "b", "c", "d", "e")]]
            m = M()
            m.n = ctypes.sizeof(M)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)):
                return m.total / 2**30
        return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30
    except (OSError, ValueError, AttributeError):
        return 8.0


def _open(url, key, body=None, wait=60):
    head = {"Content-Type": "application/json", "User-Agent": "FlowCraft", **({"Authorization": f"Bearer {key}"} if key else {})}
    if "api.anthropic.com" in url:
        head |= {"x-api-key": key, "anthropic-version": "2023-06-01"}
    ask = urllib.request.Request(url, json.dumps(body).encode() if body is not None else None, head)
    here = (urllib.parse.urlsplit(url).hostname or "") in ("127.0.0.1", "localhost", "::1")
    return LOCAL.open(ask, timeout=wait) if here else urllib.request.urlopen(ask, timeout=wait)


def _why(e, name) -> str:
    code = getattr(e, "code", 0)
    if code in (400, 401, 403):
        try:
            text = e.read(3000).decode("utf-8", "replace")
        except OSError:
            text = ""
        if code != 400 or re.search(r"api.?key", text, re.I):
            return f"{name} does not accept this key."
        return f"{name} did not understand the question. Try another model."
    if code == 429:
        return f"The limit of {name} is reached for now. Wait a little, or use another model."
    if code == 402:
        return f"{name} asks for credit on your account."
    if code == 404:
        return f"{name} no longer has this model. Choose another one."
    return f"{name} has a problem of its own ({code}). Try again later." if code else f"{name} does not answer. Is this computer connected to the internet?"


class Mind:
    def __init__(self, home: Path, shelf: Path | None = None):
        self.home = Path(home)
        self.shelf = shelf or Path(os.environ.get("PAPERSHELF_MODELS") or (Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "Papershelf" if WIN else Path.home() / ".papershelf")) / "spirit"
        self.lock, self.talk = threading.RLock(), threading.Lock()
        self.proc, self.port, self.key, self.used, self.file = None, 0, "", 0.0, ""
        self.job = {"busy": False}
        atexit.register(self.sleep)

    # ---------- what is on this computer ----------
    def settings(self) -> dict:
        return _read(self.home / "mind.json")

    def keep(self, **more) -> None:
        with self.lock:
            _write(self.home / "mind.json", {**self.settings(), **more})

    def server(self) -> Path | None:
        name = "llama-server.exe" if WIN else "llama-server"
        for base in (self.home, self.shelf):
            if (base / BUILD).is_dir() and (p := next(iter(sorted((base / BUILD).rglob(name))), None)):
                return p
        return None

    def file_of(self, m) -> Path | None:
        for base in (self.home, self.shelf):
            p = base / f"{m['file']}.gguf"
            if p.is_file():
                return p
        return None

    def ollama(self) -> list[str]:
        try:
            with LOCAL.open(OLLAMA + "/api/tags", timeout=.6) as r:
                return [m["name"] for m in json.load(r).get("models", []) if not re.search(r"embed|bge|minilm", m["name"])]
        except (OSError, ValueError, KeyError, TypeError):
            return []

    def advised(self) -> str:
        n, g = os.cpu_count() or 4, memory()
        return "small" if g < 7 or n < 4 else "large" if g >= 15 and n >= 12 else "medium"

    def choice(self) -> dict | None:
        """The model that is used now."""
        s = self.settings()
        k = s.get("use") or ""
        v = (s.get("places") or {}).get(k)
        if k in PLACES and v and (key := self.unlock(k)):
            return {"how": "key", "place": k, "model": v["model"], "url": v.get("url") or PLACES[k]["url"], "key": "" if key == "-" else key, "name": f"{v['model'].split('/')[-1]} ({PLACES[k]['name']})"}
        if k.startswith("ollama:"):
            return {"how": "ollama", "model": k[7:], "name": k[7:] + " (Ollama)"}
        if k.startswith("file:") and Path(k[5:]).is_file() and self.server():
            return {"how": "own", "file": k[5:], "name": Path(k[5:]).stem}
        if self.server():
            for i in dict.fromkeys((k, self.advised(), "medium", "small", "large")):
                m = next((m for m in SIZES if m["id"] == i), None)
                if m and (p := self.file_of(m)):
                    return {"how": "own", "file": str(p), "name": m["file"], "id": i}
        return None

    def about(self) -> dict:
        c, s = self.choice(), self.settings()
        kept, keys = s.get("places") or {}, _read(self.home / "keys.json")
        return {"ready": bool(c), "name": c and c["name"], "far": bool(c and c["how"] == "key" and c["place"] != "own"), "awake": bool(self.proc and self.proc.poll() is None),
                "memory": round(memory(), 1), "job": {k: v for k, v in self.job.items() if k != "stop"}, "folder": str(self.home),
                "models": [{"id": m["id"], "name": m["file"], "size": m["size"], "here": bool(self.file_of(m)), "shelf": bool((p := self.file_of(m)) and p.parent == self.shelf), "used": bool(c and c.get("id") == m["id"]), "fits": memory() >= m["needs"] * .9, "advised": m["id"] == self.advised()} for m in SIZES],
                "engine": bool(self.server()), "ollama": [{"id": "ollama:" + n, "name": n, "used": s.get("use") == "ollama:" + n} for n in self.ollama()],
                "places": [{"id": k, "name": p["name"], "keys": p["keys"], "free": bool(p.get("free")), "here": k in kept and k in keys, "used": bool(c and c.get("place") == k), "end": (keys.get(k) or {}).get("end", ""), "model": (kept.get(k) or {}).get("model", ""), "models": (kept.get(k) or {}).get("models", []), "url": (kept.get(k) or {}).get("url", "")} for k, p in PLACES.items()]}

    # ---------- fetching ----------
    def fetch(self, mid: str) -> dict:
        m = next((m for m in SIZES if m["id"] == mid), None)
        if not m:
            raise ValueError("There is no such model.")
        if sys.platform not in ENGINE:
            raise ValueError("The engine is not made for this system. Install Ollama, and FlowCraft will use it.")
        with self.lock:
            if self.job.get("busy"):
                return self.about()
            whole = (0 if self.server() else ENGINE[sys.platform][1]) + (0 if self.file_of(m) else m["size"])
            self.home.mkdir(parents=True, exist_ok=True)
            if shutil.disk_usage(self.home).free < whole * 1.15 + 50_000_000:
                raise ValueError(f"There is not enough room on the disk: about {whole / 1e9:.1f} GB are needed.")
            self.job = {"busy": True, "id": mid, "done": 0, "size": whole, "stop": False, "error": None}
            threading.Thread(target=self._fetch, args=(m, self.job), daemon=True).start()
        return self.about()

    def stop(self) -> dict:
        self.job["stop"] = True
        return self.about()

    def _fetch(self, m, job) -> None:
        try:
            past = 0
            if not self.server():
                name, size, sha = ENGINE[sys.platform]
                pack = self.home / name
                self._get(ENGINE_AT.format(BUILD, name), pack, sha, job, 0)
                new = self.home / (BUILD + ".new")
                shutil.rmtree(new, ignore_errors=True)
                if name.endswith(".zip"):
                    with zipfile.ZipFile(pack) as z:
                        z.extractall(new)
                else:
                    with tarfile.open(pack) as t:
                        t.extractall(new, filter="data")
                shutil.rmtree(self.home / BUILD, ignore_errors=True)
                os.replace(new, self.home / BUILD)
                pack.unlink(missing_ok=True)
                past = size
            if not self.file_of(m):
                self._get(HUB.format(m["file"]), self.home / f"{m['file']}.gguf", m["sha"], job, past)
            self.sleep()
            self.keep(use=m["id"])
        except InterruptedError:
            job["error"] = "Stopped. Press the button again and it goes on where it stopped."
        except ValueError as e:
            job["error"] = str(e)
        except OSError as e:
            job["error"] = f"The download did not work: {getattr(e, 'reason', None) or e.strerror or e}. Press the button again; it goes on where it stopped."
        except (zipfile.BadZipFile, tarfile.TarError):
            job["error"] = "The engine could not be unpacked. Press the button again."
        finally:
            job["busy"] = False

    @staticmethod
    def _get(url, target: Path, sha: str, job, past: int) -> None:
        """One file; an interrupted download goes on where it stopped, and only the known file is accepted."""
        part = target.with_name(target.name + ".part")
        have = part.stat().st_size if part.exists() else 0
        head = {"User-Agent": "FlowCraft", **({"Range": f"bytes={have}-"} if have else {})}
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=60) as r:
                if have and r.status != 206:
                    have = 0
                size = have + int(r.headers.get("Content-Length") or 0)
                if size > have:
                    job["size"] = max(job["size"] if past else 0, past + size) if past or target.suffix == ".gguf" else job["size"]
                with open(part, "ab" if have else "wb") as w:
                    while b := r.read(1 << 18):
                        if job["stop"]:
                            raise InterruptedError
                        w.write(b)
                        have += len(b)
                        job["done"] = past + have
        except urllib.error.HTTPError as e:
            if e.code != 416:                       # 416: everything was there already
                raise ValueError(f"The site refused the download ({e.code}). Try again later.") from None
            size = have
        if size and have < size:
            raise ValueError("The download stopped. Press the button again; it goes on where it stopped.")
        if _sum(part) != sha:
            part.unlink(missing_ok=True)
            raise ValueError("What arrived is not the expected file. Press the button again.")
        os.replace(part, target)

    def remove(self, mid: str) -> dict:
        self.sleep()
        for m in SIZES:
            if m["id"] == mid:                      # only what FlowCraft fetched itself, never the files of Papershelf
                for p in (self.home / f"{m['file']}.gguf", self.home / f"{m['file']}.gguf.part"):
                    p.unlink(missing_ok=True)
        return self.about()

    def use(self, what: str) -> dict:
        s = self.settings()
        good = what in [m["id"] for m in SIZES if self.file_of(m)] or what in (s.get("places") or {}) or what.startswith("ollama:") and what[7:] in self.ollama()
        if what.startswith("file:"):
            p = Path(what[5:].strip().strip('"'))
            try:
                with open(p, "rb") as f:
                    good = f.read(4) == b"GGUF"
            except OSError:
                good = False
            if not good:
                raise ValueError("This is not a model file (.gguf).")
            what = "file:" + str(p)
        if not good:
            raise ValueError("This model is not on this computer.")
        self.sleep()
        self.keep(use=what)
        return self.about()

    # ---------- keys ----------
    def unlock(self, place: str) -> str:
        d = _read(self.home / "keys.json").get(place)
        try:
            raw = base64.b64decode(d["key"])
            return (_dpapi(raw, False) if d["by"] == "windows" else raw).decode()
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return ""                               # none, or from another computer

    def _lockup(self, place: str, key: str) -> None:
        f = self.home / "keys.json"
        d = _read(f)
        d.pop(place, None)
        if key:
            raw = key.encode()
            d[place] = {"by": "windows" if WIN else "file", "key": base64.b64encode(_dpapi(raw, True) if WIN else raw).decode(), "end": key[-4:] if len(key) > 11 else ""}
        if d:
            _write(f, d, True)
        else:
            f.unlink(missing_ok=True)

    def models(self, place: str, key: str, url="") -> list[str]:
        p = PLACES[place]
        try:
            with _open((url or p["url"]).rstrip("/") + "/models", key, wait=25) as r:
                d = json.load(r)
        except (OSError, ValueError) as e:
            raise ValueError(_why(e, p["name"])) from None
        ids = [re.sub(r"^models/", "", str(m.get("id") or "")) for m in (d.get("data") if isinstance(d, dict) else d) or [] if isinstance(m, dict)]
        ids = [i for i in dict.fromkeys(ids) if i and not SKIP.search(i)]
        new = lambda i: [int(x) for x in re.findall(r"\d+", i)[:3]]
        first = sorted((i for i in ids if re.search(p["first"], i, re.I) and "preview" not in i and "exp" not in i), key=new, reverse=True)
        if "|" in p["first"]:
            first.sort(key=lambda i: next(n for n, x in enumerate(p["first"].split("|")) if re.search(x, i, re.I)))
        return first + sorted(i for i in ids if i not in first)

    def connect(self, place: str, key: str, url="") -> dict:
        """Try the key by asking which models there are, then keep it. A key of another place is named as such."""
        if place not in PLACES:
            raise ValueError("This service is not known.")
        p, key, url = PLACES[place], re.sub(r"\s", "", str(key or "")), str(url or "").strip().rstrip("/")
        if place == "own":
            u = urllib.parse.urlsplit(url)
            if u.scheme not in ("http", "https") or not u.hostname:
                raise ValueError("Write the whole address, for example http://127.0.0.1:1234/v1")
        elif not key:
            raise ValueError("Paste the key first.")
        elif not re.fullmatch(p["like"], key):
            other = next((q["name"] for k, q in PLACES.items() if k not in (place, "own", "mistral") and re.fullmatch(q["like"], key)), "")
            raise ValueError(f"This looks like a key of {other}." if other else "This does not look like a key of this service. Copy it again, whole.")
        ids = self.models(place, key, url)
        if not ids:
            raise ValueError("This service offers no model that can write.")
        self._lockup(place, key or "-")
        self.sleep()
        self.keep(places={**(self.settings().get("places") or {}), place: {"url": url if place == "own" else "", "model": ids[0], "models": ids[:200]}}, use=place)
        return self.about()

    def pick(self, place: str, model: str) -> dict:
        kept = self.settings().get("places") or {}
        if place not in kept or model not in kept[place]["models"]:
            raise ValueError("There is no such model.")
        self.keep(places={**kept, place: {**kept[place], "model": model}}, use=place)
        return self.about()

    def drop(self, place: str) -> dict:
        self._lockup(place, "")
        s = self.settings()
        self.keep(places={k: v for k, v in (s.get("places") or {}).items() if k != place}, use="" if s.get("use") == place else s.get("use", ""))
        return self.about()

    # ---------- waking and sleeping ----------
    def wake(self) -> dict:
        c = self.choice()
        if not c:
            raise ValueError("Choose a model first.")
        with self.lock:
            self.used = time.monotonic()
            if c["how"] != "own" or self.proc and self.proc.poll() is None and self.file == c["file"]:
                return c
            self.sleep()
            with socket.socket() as s:
                s.bind(("127.0.0.1", 0))
                self.port = s.getsockname()[1]
            self.key, self.file = secrets.token_hex(16), c["file"]
            n, exe = os.cpu_count() or 4, self.server()
            ask = [str(exe), "-m", c["file"], "--host", "127.0.0.1", "--port", str(self.port), "-c", str(ROOM), "-np", "1", "-t", str(max(1, min(8, n // 2 if n > 4 else n - 1))), "--jinja", "--no-webui", "--chat-template-kwargs", '{"enable_thinking":false}']
            more = {"creationflags": 0x08000000 | 0x00004000} if WIN else {}        # no window, below the other programs
            self.home.mkdir(parents=True, exist_ok=True)
            with open(self.home / "engine.log", "wb") as log:
                try:
                    self.proc = subprocess.Popen(ask, stdin=subprocess.DEVNULL, stdout=log, stderr=log, cwd=str(exe.parent), env={**os.environ, "LLAMA_API_KEY": self.key}, **more)
                except OSError as e:
                    raise ValueError(f"The engine did not start: {e.strerror or e}") from None
            proc, end = self.proc, time.monotonic() + 180
            while time.monotonic() < end:
                if proc.poll() is not None:
                    self.proc = None
                    raise ValueError("The model could not start. The computer may have too little free memory: close some programs, or take a smaller model.")
                try:
                    with LOCAL.open(f"http://127.0.0.1:{self.port}/health", timeout=2) as r:
                        if r.status == 200:
                            break
                except OSError:
                    time.sleep(.15)
            else:
                self.sleep()
                raise ValueError("The model did not start in time. Take a smaller one.")
            threading.Thread(target=self._watch, args=(proc,), daemon=True).start()
            return c

    def _watch(self, proc) -> None:
        while proc.poll() is None:
            time.sleep(5)
            if time.monotonic() - self.used > REST and not self.talk.locked():
                return self.sleep()

    def sleep(self) -> None:
        with self.lock:
            p, self.proc = self.proc, None
            if p and p.poll() is None:
                p.terminate()
                try:
                    p.wait(5)
                except subprocess.TimeoutExpired:
                    p.kill()

    # ---------- asking ----------
    def say(self, messages, most=1400, heat=.2):
        """The words of the model as they come. Closing the generator stops the model."""
        c = self.wake()
        if not self.talk.acquire(timeout=2 if c["how"] == "own" else 60):
            raise ValueError("The model is still busy with another question. Stop it first.")
        try:
            self.used = time.monotonic()
            if c["how"] == "key":
                name = PLACES[c["place"]]["name"]
                plain = {"model": c["model"], "messages": messages, "stream": True, "max_tokens": most + 4000}
                r = err = None
                for body in ({**plain, "temperature": heat}, plain, {**{k: v for k, v in plain.items() if k != "max_tokens"}, "max_completion_tokens": most + 4000}):
                    try:
                        r = _open(c["url"].rstrip("/") + "/chat/completions", c["key"], body, 180)
                        break
                    except urllib.error.HTTPError as e:
                        err = e
                        if e.code not in (400, 422):
                            break
                    except OSError as e:
                        err = e
                        break
                if r is None:
                    raise ValueError(_why(err, name))
            else:
                name = "The model"
                if c["how"] == "ollama":
                    url, key = OLLAMA + "/api/chat", ""
                    body = {"model": c["model"], "messages": messages, "stream": True, "think": False, "keep_alive": f"{REST}s", "options": {"temperature": heat, "num_predict": most, "num_ctx": ROOM}}
                else:
                    url, key = f"http://127.0.0.1:{self.port}/v1/chat/completions", self.key
                    body = {"messages": messages, "stream": True, "max_tokens": most, "temperature": heat, "repeat_penalty": 1.05, "cache_prompt": True}
                r = None
                for b in (body, {k: v for k, v in body.items() if k != "think"}):          # some models of Ollama do not know "think"
                    try:
                        r = _open(url, key, b, 600)
                        break
                    except urllib.error.HTTPError as e:
                        if e.code == 404:
                            raise ValueError(f"Ollama no longer has {c['name']}. Choose another model.") from None
                        if c["how"] != "ollama" or "think" not in b:
                            raise ValueError("The model could not follow. Try with fewer words.") from None
                    except OSError:
                        raise ValueError("The model does not answer. Try again.") from None
            yield from self._words(r, name)
        finally:
            self.used = time.monotonic()
            self.talk.release()

    def _words(self, r, name):
        quiet = False
        try:
            with r:
                for line in r:
                    line = line.strip()
                    if line.startswith(b"data:"):
                        line = line[5:].strip()
                    if not line.startswith(b"{"):
                        continue
                    d = json.loads(line)
                    if d.get("error"):
                        raise ValueError(f"{name} stopped in the middle. Try again.")
                    t = (d.get("message") or {}).get("content") or "".join((x.get("delta") or {}).get("content") or "" for x in d.get("choices") or [])
                    self.used = time.monotonic()
                    if "<think>" in t:
                        quiet, t = True, t.split("<think>")[0]
                        if t:
                            yield t
                    elif quiet and "</think>" in t:
                        quiet, t = False, t.split("</think>")[-1]
                        if t:
                            yield t
                    elif not quiet and t:
                        yield t
        except (OSError, json.JSONDecodeError):
            raise ValueError(f"{name} stopped in the middle. Try again.") from None

    def draw(self, words: str, kind="auto", now="", rule=None):
        """Asks for a figure. First the kind, then the words of the model."""
        if not words.strip():
            raise ValueError("Say first what the diagram should show.")
        c = self.choice()
        wide = bool(c and c["how"] == "key")
        m, k = question(words, kind, now, wide, rule)
        yield {"kind": k}
        yield from self.say(m, 6000 if wide else 2200 if now else 400 if rule else 1600)
