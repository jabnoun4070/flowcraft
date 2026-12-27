"""The files, the installation and the end of the program, without a browser. Runs on Windows, Linux and macOS: python checks/test_store.py"""
import json, os, subprocess, sys, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
T = Path(tempfile.mkdtemp())
os.environ["LOCALAPPDATA"] = str(T / "app")
from flowcraft import app
from flowcraft.store import Conflict, Store, safe

s = Store(T / "one")
a = s.new("pro", 'Réseau: "A/B" <test>?', {"pages": []})
assert (T / "one" / "Réseau A B test.flowcraft").is_file()
b = s.new("pro", 'Réseau: "A/B" <test>?', {"pages": [1]})
assert (T / "one" / "Réseau A B test (2).flowcraft").is_file() and len(s.look()) == 2
assert safe("CON") == "CON_" and safe("...") == "Untitled" and safe("مخطط الشبكة") == "مخطط الشبكة"
m = s.save(a["id"], {"data": {"pages": ["é"]}}, a["updated_at"])
try:
    s.save(a["id"], {"data": {}}, a["updated_at"]); raise SystemExit("an old window replaced newer work")
except Conflict:
    pass
s.save(a["id"], {"title": "مخطط"})
assert s.path(a["id"]).name == "مخطط.flowcraft" and Store(T / "one").read(a["id"])["data"] == {"pages": ["é"]}
for k in range(35):
    s.keep(a["id"], {"data": k, "label": "mine" if k == 0 else None})
assert len(s.versions(a["id"])) == 31 and s.versions(a["id"])[-1]["label"] == "mine"
s.throw(b["id"]); assert len(s.look()) == 1 and len(s.trash()) == 1
s.back(b["id"]); assert len(s.look()) == 2 and not s.trash()
(T / "one" / "broken.flowcraft").write_text("{", encoding="utf-8"); assert len(s.look()) == 2
s.throw(b["id"]); assert s.move(T / "two") == 1 and len(s.look()) == 1 and len(s.trash()) == 1 and s.versions(a["id"])
assert not list((T / "two").rglob("*.part"))
print("files: ok")

start = app.install()
assert start.is_file() and (app.HOME / "app" / "flowcraft" / "web" / "flowcraft-pro.html").is_file()
app.remember(folder=str(T / "two"))
if app.WIN:
    import winreg
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\FlowCraft.Project\shell\open\command") as k:
        assert str(start) in winreg.QueryValueEx(k, None)[0]
print("installation: ok")

code = f"import sys;sys.path.insert(0,{str(start.parent)!r});from flowcraft import app;app.window=lambda u:print('window',u,flush=True);app.QUIET=2;app.main([sys.argv[1],'--port','8961'])"
p = subprocess.Popen([sys.executable, "-c", code, str(s.path(a["id"]))], stdout=subprocess.PIPE, text=True, encoding="utf-8", env={**os.environ, "PYTHONIOENCODING": "utf-8"})
while not (line := p.stdout.readline()).startswith("window"):
    assert line, "it did not start"
assert a["id"] in line, line
import http.client
c = http.client.HTTPConnection("127.0.0.1", 8961); c.request("GET", "/api/alive"); r = c.getresponse(); r.read(8)
time.sleep(4); assert p.poll() is None, "it ended while a window was open"
second = subprocess.run([sys.executable, "-c", code.replace("[sys.argv[1],", "["), "x"], capture_output=True, text=True, timeout=20, env={**os.environ, "PYTHONIOENCODING": "utf-8"})
assert "window http://127.0.0.1:8961/" in second.stdout, second
r.close(); c.close()
app._ask(8961, "/api/where")
app._ask(8961, "/api/quit", {})
p.wait(20)
print("start, second start, end: ok")
app.uninstall()
assert not (app.HOME / "app").exists() and s.path(a["id"]).is_file()
print("removal keeps the projects: ok")
