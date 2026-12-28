"""FlowCraft with Papershelf: the card, the question, the exports, and a Papershelf that is absent, older or closed. python checks/test_together.py [folder of Papershelf's source]
With the folder of Papershelf's source, the two real programs are tried together."""
import base64, json, os, shutil, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
T = Path(tempfile.mkdtemp())
os.environ.update(LOCALAPPDATA=str(T / "app"), HOME=str(T / "home"), USERPROFILE=str(T / "home"), PAPERSHELF_MODELS=str(T / "shelfhome"))
(T / "home").mkdir()
P, F = 8941, T / "Documents" / "FlowCraft"
from flowcraft import together                              # noqa: E402  (the places are set first)
U, good, bad = f"http://127.0.0.1:{P}/", [], []


def ok(name, x, more=""):
    (good if x else bad).append(name)
    print("ok  " if x else "FAIL", name, "" if x else str(more)[:500], flush=True)


def ask(path, body=None, raw=None, **h):
    r = urllib.request.Request(U + path, raw if raw is not None else None if body is None else json.dumps(body).encode(), {"X-FlowCraft": "1", **h})
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r) as a:
            return a.status, json.load(a)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def until(f, s=40):
    end = time.monotonic() + s
    while time.monotonic() < end:
        if x := f():
            return x
        time.sleep(.3)
    return f()


srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", str(P), "--folder", str(F)], cwd=ROOT, env=os.environ)
other = None
try:
    for _ in range(80):
        try:
            ask("api/where"); break
        except OSError:
            time.sleep(.1)
    home = Path(os.environ["LOCALAPPDATA"]) / "FlowCraftApp"
    until(lambda: (home / "together.json").is_file(), 10)
    c = json.loads((home / "together.json").read_text(encoding="utf-8"))
    ok("the card says who, where and how", c["program"] == "flowcraft" and c["together"] == 1 and Path(c["projects"]) == F.resolve() and Path(c["plugin"]).is_file() and Path(c["start"][0]).is_file(), c)
    # nobody there
    ok("no Papershelf: it is said", ask("api/shelf")[1]["found"] is False and ask("api/shelf", {"do": "ask"})[0] == 400)
    row = ask("api/table", {"table": "projects", "do": "insert", "row": {"tool": "pro", "title": "Lamp / plan", "data": {"pages": [{"state": {"shapes": [{"t": "rect", "text": "Light the lamp"}], "conns": []}}]}}})[1]["rows"][0]
    i = row["id"]
    # exports
    a = ask(f"api/shelf/pdf/{i}", raw=b"%PDF-1.4 one")
    ok("an export goes into the folder of projects", a[0] == 200 and (F / a[1]["file"]).read_bytes() == b"%PDF-1.4 one" and a[1]["file"] == "On my shelves/Lamp plan.pdf", a)
    ask(f"api/shelf/pdf/{i}", raw=b"%PDF-1.4 two")
    ok("the same project writes over its own export", [p.read_bytes() for p in (F / "On my shelves").iterdir()] == [b"%PDF-1.4 two"])
    j = ask("api/table", {"table": "projects", "do": "insert", "row": {"tool": "pro", "title": "Lamp : plan", "data": {}}})[1]["rows"][0]["id"]
    b = ask(f"api/shelf/pdf/{j}", raw=b"%PDF-1.4 other")
    ok("another project with that name gets its own file", b[1]["file"] == "On my shelves/Lamp plan (2).pdf", b)
    ask("api/table", {"table": "projects", "do": "update", "row": {"title": "Bright lamp"}, "where": [["id", "eq", i]]})
    ask(f"api/shelf/pdf/{i}", raw=b"%PDF-1.4 three")
    ok("a new name renames the export", sorted(p.name for p in (F / "On my shelves").iterdir()) == ["Bright lamp.pdf", "Lamp plan (2).pdf"], list((F / "On my shelves").iterdir()))
    ok("something else than it says is refused", ask(f"api/shelf/pdf/{i}", raw=b"MZ program")[0] == 400 and ask(f"api/shelf/exe/{i}", raw=b"MZ")[0] in (400, 404) and ask("api/shelf/pdf/11111111-2222-3333-4444-555555555555", raw=b"%PDF")[0] == 400)
    ok("another website may not send one", ask(f"api/shelf/pdf/{i}", raw=b"%PDF", Origin="https://evil.example")[0] == 403)
    ok("exports are no projects", len(ask("api/table", {"table": "projects"})[1]["rows"]) == 2)
    # an older Papershelf, without a card
    lib, src = T / "home/Papershelf", T / "home/Papers"
    lib.mkdir(); src.mkdir(); (lib / "source.json").write_text(json.dumps({"folder": str(src)}))
    r = ask("api/shelf", {"do": "ask"})[1]
    ok("an older Papershelf gets the plugin, and the folder is named", r["ok"] and r["hand"] and (lib / "plugins/flowcraft.py").read_bytes() == (ROOT / "flowcraft/papershelf_plugin.py").read_bytes(), r)
    (lib / "folders.json").write_text(json.dumps({"more": [str(F.parent)]}))
    ok("it sees when the folder is there", ask("api/shelf")[1]["on"] and not ask("api/shelf", {"do": "ask"})[1]["hand"])
    (lib / "plugins/flowcraft.py").write_text("old"); together.renew()
    ok("an old plugin there is renewed", (lib / "plugins/flowcraft.py").read_text(encoding="utf-8") != "old")
    # a newer one, that is closed, answers, or refuses
    new = T / "elsewhere/My library"; new.mkdir(parents=True); (new / "source.json").write_text(json.dumps({"folder": str(src)}))
    card = {"program": "papershelf", "version": "9.0", "together": 7, "start": [sys.executable], "library": str(new), "extra": {}}
    (T / "shelfhome").mkdir(); (T / "shelfhome/together.json").write_text(json.dumps(card))
    s = ask("api/shelf")[1]
    ok("a library in another place is found by its card", Path(s["library"]) == new and s["asks"] and s["opens"], s)
    r = together.ask(F, wait=.5)
    ok("closed: the question waits", r["later"] and len(list((new / "together").glob("ask-*.json"))) == 1)
    together.ask(F, wait=.3)
    ok("one question is enough", len(list((new / "together").glob("ask-*.json"))) == 1)

    def answer(a):
        def go():
            q = until(lambda: next(iter((new / "together").glob("ask-*.json")), None), 8); q.unlink()
            (new / "together" / q.name.replace("ask", "answer")).write_text(json.dumps(a))
        for f in (new / "together").glob("ask-*"): f.unlink()
        threading.Thread(target=go, daemon=True).start()
        return together.ask(F, wait=8)
    ok("an answer is read and taken away", answer({"ok": True})["ok"] and not list((new / "together").iterdir()))
    r = answer({"ok": False, "say": "No."})
    ok("a no is passed on", not r["ok"] and r["say"] == "No.")
    (T / "shelfhome/together.json").write_text(json.dumps({**card, "start": ["/gone/python"]}))
    ok("a card of a removed Papershelf does not count", Path(ask("api/shelf")[1]["library"]) == lib)
    (T / "shelfhome/together.json").write_text("{broken")
    ok("a damaged card does not count", ask("api/shelf")[1]["asks"] is False)

    # both real programs
    if len(sys.argv) > 1:
        shelf = Path(sys.argv[1]).resolve(); shutil.rmtree(lib); shutil.rmtree(T / "shelfhome")
        real, papers = T / "real library", T / "papers"; papers.mkdir(); (papers / "note.txt").write_text("The lamp stands on the long table. " * 8)
        env = {**os.environ, "PYTHONPATH": str(shelf)}
        subprocess.run([sys.executable, "-m", "papershelf", "build", str(papers), "-o", str(real)], env=env, check=True, stdout=subprocess.DEVNULL)

        def start():
            return subprocess.Popen([sys.executable, "-m", "papershelf", "serve", str(real), "--port", "8942", "--no-browser"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        def books():
            t = (real / "data/library.js").read_text(encoding="utf-8")
            return {Path(p["file"]).name: p for p in json.loads(t[t.index("=") + 1:].rstrip().rstrip(";"))["papers"]}
        other = start()
        ok("both open: FlowCraft finds the library", until(lambda: ask("api/shelf")[1].get("asks")) and Path(ask("api/shelf")[1]["library"]) == real.resolve())
        for f in (F / "On my shelves").iterdir(): f.unlink()
        import pypdfium2
        d = pypdfium2.PdfDocument.new(); d.new_page(300, 200); d.save(str(T / "x.pdf"))
        ask(f"api/shelf/pdf/{i}", raw=(T / "x.pdf").read_bytes())
        r = ask("api/shelf", {"do": "ask"})[1]
        ok("the question is answered", r["ok"] and not r["later"], r)
        ok("projects and exports become books", until(lambda: {"Bright lamp.flowcraft", "Bright lamp.pdf", "note.txt"} <= set(books())) and until(lambda: books()["Bright lamp.flowcraft"]["kind"] == "Diagram"), {k: v["kind"] for k, v in books().items()})
        ok("the project did not move", (F / "Bright lamp.flowcraft").is_file())
        was = books()["Bright lamp.flowcraft"]["id"]
        (real / "user.json").write_text(json.dumps({was: {"note": "keep me"}}))
        ask("api/table", {"table": "projects", "do": "update", "row": {"data": {"pages": [{"state": {"shapes": [{"t": "rect", "text": "Put out the lamp"}], "conns": []}}]}}, "where": [["id", "eq", i]]})
        ok("a saved change renews the book, and its note stays", until(lambda: books()["Bright lamp.flowcraft"]["id"] != was) and until(lambda: "keep me" in json.dumps(json.loads((real / "user.json").read_text()).get(books()["Bright lamp.flowcraft"]["id"], {}))) and "Put out" in books()["Bright lamp.flowcraft"]["abstract"])
        ok("FlowCraft sees that it is on the shelves", ask("api/shelf")[1]["on"])
        other.terminate(); other.wait(10); other = None
        shutil.rmtree(real / "plugins"); (real / "folders.json").unlink()
        ok("Papershelf closed: later", ask("api/shelf", {"do": "ask"})[1]["later"])
        other = start()
        ok("it is taken up at the next start", until(lambda: (real / "plugins/flowcraft.py").is_file() and ask("api/shelf")[1]["on"]))
finally:
    srv.terminate()
    if other: other.terminate()
    time.sleep(.5)
    shutil.rmtree(T, ignore_errors=True)
print(f"\n{len(good)} passed, {len(bad)} failed")
sys.exit(bool(bad))
