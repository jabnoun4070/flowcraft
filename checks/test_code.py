"""Code to figure: what must stand in the figure for small programs, and that rubbish never breaks it."""
from up import SLOW, up  # noqa: F401
import random
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from flowcraft import code

good = bad = 0


def ok(what, right, more=""):
    global good, bad
    good += bool(right)
    bad += not right
    if not right:
        print("WRONG", what, more)


def sane(what, d):
    I = [n["id"] for n in d["nodes"]]
    G = {g["id"] for g in d["groups"]}
    ok(what + ": sound", len(set(I)) == len(I) and all(l["a"] in I and l["b"] in I for l in d["links"]) and all(not n.get("group") or n["group"] in G for n in d["nodes"]))


def fig(text, want=None, name="", say="en"):
    r = code.read([{"name": name, "text": text}], want, say)
    d = r["figure"]
    sane(r["kind"], d)
    N = {n["id"]: n["text"] for n in d["nodes"]}
    return r, d, [n["text"] for n in d["nodes"]], [(N[l["a"]], N[l["b"]], l["text"]) for l in d["links"]]


NET = '''
import torch, torch.nn as nn
class Block(nn.Module):
    def __init__(self, c):
        super().__init__()
        self.conv1 = nn.Conv2d(c, c, 3, padding=1)
        self.bn = nn.BatchNorm2d(c)
        self.conv2 = nn.Conv2d(c, c, 3, padding=1)
    def forward(self, x):
        y = torch.relu(self.bn(self.conv1(x)))
        return x + self.conv2(y)
class Fusion(nn.Module):
    def __init__(self, n_classes=7):
        super().__init__()
        self.audio = nn.LSTM(40, 128, batch_first=True)
        self.image = nn.Sequential(nn.Conv2d(3, 64, 7), nn.ReLU(), nn.MaxPool2d(2))
        self.blocks = nn.ModuleList([Block(64) for _ in range(4)])
        self.head = nn.Linear(192, n_classes)
    def forward(self, a, v):
        h, _ = self.audio(a)
        v = self.image(v)
        for b in self.blocks:
            v = b(v)
        z = torch.cat([h[:, -1], v.mean((2, 3))], 1)
        return self.head(z)
'''
r, d, T, L = fig(NET)
ok("a network is offered first", r["kinds"][0]["id"].startswith("net:Fusion"), r["kinds"][:3])
ok("layers", any("LSTM" in t for t in T) and any("Conv" in t for t in T) and any("Linear" in t for t in T), T)
ok("repeated blocks", any("4" in g["text"] and "Block" in g["text"] for g in d["groups"]), d["groups"])
ok("two inputs", sum(not any(l["b"] == n["id"] for l in d["links"]) for n in d["nodes"]) == 2, T)
ok("one output", sum(not any(l["a"] == n["id"] for l in d["links"]) for n in d["nodes"]) == 1, T)
r, d, T, L = fig("from tensorflow import keras\nfrom keras import layers\nm = keras.Sequential([layers.Input((28,28,1)), layers.Conv2D(32,3,activation='relu'), layers.MaxPooling2D(), layers.Flatten(), layers.Dense(10, activation='softmax')])")
ok("keras", len(L) >= 4 and any("Dense" in t for t in T), T)

FLOW = '''def note(m):
    if m >= 10:
        print("ok")
    elif m >= 8:
        print("rattrapage")
    else:
        return None
    for i in range(3):
        if i == 1: continue
        m += i
    while True:
        m -= 1
        if m < 0: break
    return m
'''
r, d, T, L = fig(FLOW, "flow:note")
ok("questions", "m >= 10 ?" in T and "m >= 8 ?" in T, T)
ok("yes and no", {t for a, b, t in L if a == "m >= 10 ?"} == {"yes", "no"}, L)
ok("loop", any(t.startswith("for i in range(3)") for t in T), T)
ok("back to the loop", any(b.startswith("for i") and a.startswith("m += i") for a, b, _ in L), L)
r, d, T, L = fig(FLOW, "flow:note", say="fr")
ok("french words", {t for a, b, t in L if a == "m >= 10 ?"} == {"oui", "non"} and "Début" in " ".join(T) or "note" in T[0], (T, L))
r, d, T, L = fig(FLOW, "flow:note", say="ar")
ok("arabic words", {t for a, b, t in L if a == "m >= 10 ?"} == {"نعم", "لا"}, L)

JAVA = '''public abstract class Compte { private double solde = 0; protected final String nom;
  public Compte(String nom) { this.nom = nom; }
  public void deposer(double m) { if (m <= 0) { throw new IllegalArgumentException("m"); } solde += m; } }
class Epargne extends Compte implements Taxable { private double taux; List<Client> clients = new ArrayList<>(); Epargne(String n){ super(n);} }
interface Taxable { double taxe(); }
class Client { }
'''
r, d, T, L = fig(JAVA, "class")
ok("java classes", set(T) == {"Compte", "Epargne", "Taxable", "Client"}, T)
ok("extends, implements", {(a, b) for a, b, _ in L} >= {("Epargne", "Compte"), ("Epargne", "Taxable"), ("Epargne", "Client")}, L)
rows = [x["text"] for n in d["nodes"] if n["text"] == "Compte" for x in n["rows"]]
ok("java members", "- solde : double" in rows and "# nom : String" in rows and "+ deposer(m : double)" in rows, rows)

CPP = '''#include <iostream>
template <typename T> class Stack { std::vector<T> d; int m[10]; public: void push(const T& x) { d.push_back(x); } ~Stack() {} };
class Shape { public: virtual double area() = 0; Shape *next; };
int main(){ int n; std::cin >> n; int i = 0; do { i++; if (i % 2 == 0) continue; std::cout << i; } while (i < n); switch(n){ case 1: puts("a"); break; case 2: puts("b"); default: puts("c"); } return 0; }
'''
r, d, T, L = fig(CPP, "flow:main")
ok(">> stays", any(">> n" in t for t in T), T)
ok("do while", any(a.startswith("i < n") and t == "yes" for a, b, t in L), L)
ok("switch", {t for a, b, t in L if a == "n ?"} == {"1", "2", "…"}, L)
r, d, T, L = fig(CPP, "class")
rows = [x["text"] for n in d["nodes"] for x in n["rows"]]
ok("c++ classes", T == ["Stack<T>", "Shape"] or T == ["Stack<typename T>", "Shape"] or "Shape" in T and any(t.startswith("Stack") for t in T), T)
ok("c++ members", any("~Stack()" in x for x in rows) and any("m : int[10]" in x for x in rows) and any("Shape*" in x for x in rows), rows)

r, d, T, L = fig("import { A } from './a'\nexport class B<T> extends A<T> { private x?: number = 1\n  constructor(public name: string) { super() }\n  get(i: number): T { return this.d[i] } }\nclass C {}", "class")
ok("typescript without semicolons", "C" in T and any(t.startswith("B") for t in T), T)
r, d, T, L = fig("using X;\nnamespace N;\n[TestFixture]\npublic class P : Q\n{\n public string Name { get; set; }\n [Test] public void Go(int a) { if (a > 1) { Run(); } } }", "class")
ok("c#", "P" in T, T)

SQL = '''CREATE TABLE client (id INT PRIMARY KEY, nom VARCHAR(50) NOT NULL);
CREATE TABLE IF NOT EXISTS `commande` (id INT, client_id INT REFERENCES client(id), total DECIMAL(10,2), PRIMARY KEY (id));
CREATE TABLE ligne (commande_id INT, produit INT, PRIMARY KEY (commande_id, produit), FOREIGN KEY (commande_id) REFERENCES commande(id));'''
r, d, T, L = fig(SQL)
ok("sql", r["lang"] == "sql" and T == ["client", "commande", "ligne"], (r["lang"], T))
ok("sql links", {frozenset((a, b)) for a, b, _ in L} == {frozenset(("client", "commande")), frozenset(("commande", "ligne"))}, L)
r, d, T, L = fig('{"cells":[{"cell_type":"code","source":["%pip install x\\n","def f(a):\\n","    if a:\\n","        return 1\\n","    return 2"]}],"nbformat":4,"metadata":{}}', name="a.ipynb")
ok("notebook", r["lang"] == "python" and "a ?" in T, (r["lang"], T))
r, d, T, L = fig('{"a": 1, "b": {"c": [1, 2], "d": null}}')
ok("json", d["kind"] == "mind", d["kind"])

ok("exit ends", "End" not in fig("#include <stdlib.h>\nint main(){ while(1){ if(getchar()==4) exit(0); } }", "flow:main")[2])

random.seed(int(sys.argv[2]) if len(sys.argv) > 2 else 5)
ALL = [NET, FLOW, JAVA, CPP, SQL]
slow = 0
for k in range(int(sys.argv[1]) if len(sys.argv) > 1 else 3000):       # cut, mixed and damaged programs
    t = random.choice(ALL)
    for _ in range(random.randint(1, 6)):
        a, b = sorted(random.randint(0, len(t)) for _ in "ab")
        t = random.choice((lambda: t[:a] + t[b:], lambda: t[:a] + random.choice("(){}[]<>;:,'\"`\\#@\n\0é ") + t[a:], lambda: t + random.choice(ALL)[:b], lambda: t[a:] + t[:a]))()
    t0 = time.time()
    try:
        r = code.read([{"name": random.choice(("", "a.py", "a.java", "a.cpp", "a.sql", "a.ts")), "text": t}])
        sane("damaged", r["figure"])
        for q in r["kinds"][:6]:
            try:
                sane("damaged " + q["id"], code.read([{"name": "", "text": t}], q["id"])["figure"])
            except ValueError:
                pass
    except ValueError as e:
        ok("a plain sentence", len(str(e)) > 10 and "Traceback" not in str(e), str(e))
    except Exception as e:
        ok("damaged code", False, repr(e) + repr(t[:300]))
    slow = max(slow, time.time() - t0)
ok("fast", slow < 3 * SLOW, slow)
for what, t in {"deep if": "\n".join("    " * i + "if a:" for i in range(90)) + "\n" + "    " * 90 + "x()", "deep braces": "int main(){" + "if(a){" * 3000 + "}" * 3001, "long": "x = 1\n" * 200000, "many functions": "".join(f"def f{i}(a):\n    if a:\n        return f{max(0, i - 1)}(a)\n" for i in range(4000)), "brackets": "(" * 100000, "empty": "", "zeros": "\0" * 1000, "words": "Hello, how are you?", "one line": "class A{" + "int a;" * 60000 + "}"}.items():
    t0 = time.time()
    try:
        r = code.read([{"name": "", "text": t}])
        sane(what, r["figure"])
    except ValueError as e:
        ok(what, len(str(e)) > 10)
    except Exception as e:
        ok(what, False, repr(e)[:200])
    ok(what + " fast", time.time() - t0 < 6 * SLOW, round(time.time() - t0, 1))
print(good, "right,", bad, "wrong")
sys.exit(bool(bad))
