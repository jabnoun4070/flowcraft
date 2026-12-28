"""The language model behind "Make a diagram": fetching, going on after a stop, damaged files, waking, sleeping, keys, and what is asked. Nothing is fetched from the internet: a small server here plays the part of the others."""
import hashlib, http.server, io, json, os, stat, sys, tarfile, tempfile, threading, time, zipfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from flowcraft import mind
good = bad = 0
def ok(c, t):
    global good, bad
    if c: good += 1
    else: bad += 1; print("WRONG:", t)
def told(f, *a):
    try: f(*a)
    except ValueError as e: return str(e)
    return ""
FAKE = '''#!%s
import sys, http.server, json, os
a = sys.argv
if b"BAD" in open(a[a.index("-m") + 1], "rb").read(): sys.exit(1)
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *x): pass
    def do_GET(self): self.send_response(200); self.end_headers()
    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"])); ok = self.headers.get("Authorization") == "Bearer " + os.environ["LLAMA_API_KEY"]; self.send_response(200 if ok else 401); self.end_headers()
        for t in ("<think>", "hm", "</think>", "A -> ", "B") if ok else (): self.wfile.write(b"data: " + json.dumps({"choices": [{"delta": {"content": t}}]}).encode() + b"\\n\\n")
http.server.HTTPServer(("127.0.0.1", int(a[a.index("--port") + 1])), H).serve_forever()
''' % sys.executable
tmp = Path(tempfile.mkdtemp()); b = io.BytesIO(); name = "llama-server"
if sys.platform == "win32": print("skipped here: the made-up engine needs Linux or macOS"); sys.exit(0)
with tarfile.open(fileobj=b, mode="w:gz") as t: i = tarfile.TarInfo("build/bin/" + name); i.size = len(FAKE); i.mode = 0o755; t.addfile(i, io.BytesIO(FAKE.encode()))
FILES = {"/engine": b.getvalue(), "/m0": b"GGUF" + os.urandom(900000), "/m1": b"GGUF BAD" + os.urandom(1000)}; CUT, ASKED = [], []
class Site(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        d = FILES.get(self.path)
        if d is None: self.send_response(503); self.end_headers(); return
        r = int((self.headers.get("Range") or "bytes=0-")[6:].rstrip("-")); ASKED.append((self.path, r)); self.send_response(206 if r else 200); self.send_header("Content-Length", str(len(d) - r)); self.end_headers(); d = d[r:]
        try: self.wfile.write(d[:len(d) // 2] if CUT and CUT.pop() else d)
        except OSError: pass
s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site); threading.Thread(target=s.serve_forever, daemon=True).start(); U = f"http://127.0.0.1:{s.server_port}"; os.environ["no_proxy"] = os.environ["NO_PROXY"] = "127.0.0.1"
sha = lambda d: hashlib.sha256(d).hexdigest()
mind.ENGINE = {sys.platform: ("e.tar.gz", len(FILES["/engine"]), sha(FILES["/engine"]))}; mind.ENGINE_AT = U + "/engine"; mind.HUB = U + "/{0}"; mind.OLLAMA = "http://127.0.0.1:9"
mind.SIZES = [{"id": "small", "file": "m0", "size": 900004, "sha": sha(FILES["/m0"]), "needs": 1}, {"id": "medium", "file": "m1", "size": 1008, "sha": sha(FILES["/m1"]), "needs": 1}, {"id": "large", "file": "m2", "size": 10, "sha": "0", "needs": 9999}]
M = mind.Mind(tmp / "mind", tmp / "shelf" / "spirit")
def wait():
    for _ in range(200):
        if not M.job.get("busy"): return M.job
        time.sleep(.02)
ok("Choose a model" in told(M.wake), "nothing there yet"); ok(told(lambda: next(M.draw(" "))) != "", "nothing said")
CUT.extend([1, 0]); M.fetch("small"); j = wait(); ok(j["error"] and "goes on where it stopped" in j["error"], f"a cut download is told: {j}"); part = tmp / "mind" / "m0.gguf.part"; ok(part.exists() and 0 < part.stat().st_size < 900004, "what came is kept"); M.fetch("small"); j = wait(); ok(not j["error"] and ASKED[-1][1] > 0, "it goes on where it stopped"); ok(M.about()["ready"] and M.about()["models"][0]["used"], "ready")
ok("".join(x for x in M.say([{"role": "user", "content": "x"}])) == "A -> B", "it answers, and its thinking is left out"); ok(M.about()["awake"], "awake"); p = M.proc; g = M.say([]); next(g); ok("busy" in told(lambda: next(M.say([]))), "one question at a time"); g.close(); ok(not M.talk.locked(), "free after a stop"); mind.REST = -1; M.sleep(); p.wait(5); ok(p.poll() is not None and not M.about()["awake"], "asleep: the memory is free")
M.fetch("medium"); wait(); M.use("medium"); ok("could not start" in told(M.wake), "a model that does not start is told"); FILES["/m2"] = b"x" * 10; M.fetch("large"); ok("not the expected file" in (wait()["error"] or ""), "a wrong file is thrown away"); ok(not (tmp / "mind" / "m2.gguf.part").exists(), "completely"); del FILES["/m2"]; M.fetch("large"); ok("503" in (wait()["error"] or ""), "a site that refuses is told"); M.remove("medium"); M.use("small"); ok(not (tmp / "mind" / "m1.gguf").exists(), "removed")
(tmp / "shelf" / "spirit").mkdir(parents=True); (tmp / "mind" / "m0.gguf").rename(tmp / "shelf" / "spirit" / "m0.gguf"); a = M.about()["models"][0]; ok(a["here"] and a["shelf"], "the model of Papershelf is used"); M.remove("small"); ok((tmp / "shelf" / "spirit" / "m0.gguf").exists(), "and never removed"); ok("not a model" in told(M.use, "file:" + __file__), "only model files")
M._lockup("groq", "gsk_" + "x" * 30); f = tmp / "mind" / "keys.json"; ok(stat.S_IMODE(f.stat().st_mode) == 0o600, "keys: only for this person"); ok(M.unlock("groq") == "gsk_" + "x" * 30 and "gsk_" not in json.dumps(M.about()), "a key comes back only inside"); M.drop("groq"); ok(not f.exists(), "a key is gone when taken away"); (tmp / "mind" / "mind.json").write_text("{broken"); ok(isinstance(M.about(), dict), "damaged settings do not stop it")
for t, k in {"carte mentale sur l'IA": "mind", "diagramme de classes d'une banque": "class", "base de données d'un hôpital": "data", "histoire de l'informatique": "timeline", "PDCA cycle": "cycle", "organigramme de la faculté": "tree", "diagramme de séquence login": "sequence", "خريطة ذهنية عن التعليم": "mind", "check if a number is prime": "flow", "architecture of a web app": "parts", "": "flow"}.items(): ok(mind.kind_of(t) == k, f"{t} is {k}, not {mind.kind_of(t)}")
q, k = mind.question("x" * 99999, "mind"); ok(k == "mind" and len(q[-1]["content"]) == 7000, "a long request is cut"); ok("too large" in told(mind.question, "x", "flow", "y" * 9999), "a drawing that is too large is told"); q, k = mind.question("add", now="A -> B"); ok("A -> B" in q[-1]["content"] and k == "", "a change")
M.sleep(); s.shutdown(); print(good, "right,", bad, "wrong"); sys.exit(bool(bad))
