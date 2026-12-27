"""An installed copy changes itself, keeps the old version when the new one is broken, and refuses wrong files: python checks/test_update.py"""
import hashlib, io, json, os, re, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.request, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]; T = Path(tempfile.mkdtemp()); P = 8871
os.environ.update(LOCALAPPDATA=str(T / "app"), HOME=str(T)); sys.path.insert(0, str(ROOT))
from flowcraft import __version__                                                 # noqa: E402
from flowcraft.app import install                                                 # noqa: E402
good = bad = 0
def ok(n, x, more=""):
    global good, bad; good, bad = good + bool(x), bad + (not x); print("ok  " if x else "FAIL", n, "" if x else more, flush=True)
def ask(path, body=None, raw=None):
    r = urllib.request.Request(f"http://127.0.0.1:{P}/api/{path}", raw if raw is not None else None if body is None else json.dumps(body).encode(), {"X-FlowCraft": "1"})
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r, timeout=60) as a: return json.load(a)
    except urllib.error.HTTPError as e: return json.load(e)
def until(f, s=25):
    e = time.monotonic() + s
    while time.monotonic() < e:
        try:
            if f(): return True
        except OSError: pass
        time.sleep(.2)
    return False
def made(version, change=lambda d: None, engine=None, lie=False):
    d = T / "new"; shutil.rmtree(d, ignore_errors=True); shutil.copytree(ROOT / "flowcraft", d, ignore=shutil.ignore_patterns("__pycache__", "vendor"))
    f = d / "__init__.py"; f.write_text(f.read_text().replace(__version__, version)); change(d)
    b, files = io.BytesIO(), {}
    with zipfile.ZipFile(b, "w") as z:
        for p in d.rglob("*"):
            if p.is_file(): n = "flowcraft/" + p.relative_to(d).as_posix(); files[n] = hashlib.sha256(p.read_bytes()).hexdigest(); z.write(p, n)
        if lie: files["flowcraft/app.py"] = "0" * 64
        z.writestr("update.json", json.dumps({"app": "flowcraft", "version": version, "engine": engine or 1, "files": files}))
    return b.getvalue()
start = install(); app = start.parent
one = subprocess.Popen([sys.executable, str(start), "serve", "--port", str(P)], stdout=subprocess.DEVNULL)
try:
    ok("an installed copy can change itself", until(lambda: ask("about")["can"]))
    ok("the help pages are in the program", all((app / "flowcraft/web/legal" / f"{n}.txt").is_file() for n in ("TERMS", "PRIVACY", "NOTICE", "LICENSE", "SECURITY", "CHANGES")))
    for n, data, word in (("a picture", b"\x89PNG" * 50, "not an update"), ("a damaged one", made("9.0.0", lie=True), "damaged"), ("an older one", made("0.9.0"), "already have"), ("one that needs another Python", made("9.0.0", engine=7), "full installer")):
        e = ask("update/file", raw=data).get("error", ""); ok(f"refuses {n}", word in e, e)
    z = io.BytesIO(); w = zipfile.ZipFile(z, "w"); w.writestr("flowcraft/../../evil.py", "x"); w.writestr("update.json", json.dumps({"app": "flowcraft", "version": "9.0.0", "engine": 1, "files": {"flowcraft/../../evil.py": hashlib.sha256(b"x").hexdigest()}})); w.close()
    ok("refuses a way out of its folder", "not an update" in ask("update/file", raw=z.getvalue()).get("error", ""))
    ask("update/file", raw=made("9.0.1", lambda d: (d / "app.py").write_text("this is broken(")))
    e = ask("update", {"do": "apply"}).get("error", ""); ok("a version that does not start changes nothing", "does not start" in e and ask("where")["flowcraft"] == __version__ and (app / "flowcraft/app.py").is_file(), e)
    ask("update/file", raw=made("9.1.0")); r = ask("update", {"do": "apply"}); ok("a good one is put in place", r.get("to") == "9.1.0", str(r))
    ok("and comes back by itself, at the same address", until(lambda: ask("where")["flowcraft"] == "9.1.0")); ok("the first one has ended", until(lambda: one.poll() is not None, 5))
    ok("it says that it is new", ask("about")["news"] == "9.1.0"); ask("update", {"do": "seen"}); ok("once", ask("about")["news"] is None)
    ok("nothing is left over", until(lambda: sorted(p.name for p in app.iterdir()) == ["FlowCraft.pyw", "flowcraft"], 5), str(list(app.iterdir())))
    subprocess.run([sys.executable, str(start), "quit", "--port", str(P)], timeout=30)
    def gone():
        try: ask("where"); return False
        except OSError: return True
    ok("quit ends it", gone())
finally:
    one.kill(); subprocess.run(["pkill", "-f", str(start)]) if os.name != "nt" else None; shutil.rmtree(T, ignore_errors=True)
print(f"\n{good} passed, {bad} failed"); sys.exit(bool(bad))
