"""Code as a figure: a network, the classes, the way through a function, who calls whom, or the tables of a database.

The code is only read, never run. Python is read with Python's own reader, so what it says is exact; Java, C, C++, C#,
JavaScript and TypeScript with a small reader that knows blocks, classes and the words that change the way.
A figure is what flowcraft-figure.js knows: {kind, title, dir, nodes, links, groups, notes}.
"""
import ast
import json
import re

MOST = 400                       # boxes in one figure
SAY = {"en": ("yes", "no", "Start", "End", "each time", "at the end", "error"), "fr": ("oui", "non", "Début", "Fin", "à chaque tour", "à la fin", "erreur"), "ar": ("نعم", "لا", "البداية", "النهاية", "في كل مرة", "في النهاية", "خطأ")}


class Fig:
    def __init__(self, kind, title="", dir=None):
        self.d = {"kind": kind, "title": title, "dir": dir, "nodes": [], "links": [], "groups": [], "notes": []}

    def node(self, text, **k):
        if len(self.d["nodes"]) >= MOST:
            self.note(f"Only the first {MOST} boxes are drawn")
            return self.d["nodes"][-1]
        self.n = getattr(self, "n", 0) + 1
        n = {"id": f"n{self.n}", "text": str(text), **{a: b for a, b in k.items() if b is not None}}
        self.d["nodes"].append(n)
        return n

    def link(self, a, b, text="", line="", head="arrow", tail=""):
        if a and b:
            q = {"a": a["id"], "b": b["id"], "text": text, "line": line, "head": head, "tail": tail}
            if q not in self.d["links"]:
                self.d["links"].append(q)

    def group(self, text, parent=None):
        g = {"id": f"g{len(self.d['groups']) + 1}", "text": text, "parent": parent}
        self.d["groups"].append(g)
        return g

    def note(self, t):
        if t not in self.d["notes"]:
            self.d["notes"].append(t)


def short(t, n=60):
    t = re.sub(r"\s+", " ", str(t)).strip()
    return t if len(t) <= n else t[:n - 1].rstrip() + "…"


# ======================= the way through a function =======================
class Way:
    """Boxes and arrows from a list of steps that both readers give:
    ("do", text) ("io", text) ("if", question, then, else) ("loop", question, body, step) ("until", body, question) ("switch", what, [(case, body)])
    ("try", body, [(what, body)], end) ("return", text) ("stop", text) ("break",) ("continue",)"""

    def __init__(self, title, say):
        self.f, self.say = Fig("flow", title, "TD"), SAY.get(say, SAY["en"])

    def draw(self, first, steps, last=None):
        a = self.f.node(first, shape="start")
        self.end = None
        out = self.steps(steps, [(a, "")], None)
        if out:
            self.finish(out)
        return self.f.d

    def finish(self, ins, text=None):
        if text:                                                  # each return is an end of its own
            self.join(ins, self.f.node(text, shape="end"))
            self.end = self.end or True
            return
        if not isinstance(self.end, dict):
            self.end = self.f.node(self.say[3], shape="end")
        self.join(ins, self.end)

    def join(self, ins, n):
        for a, t in ins:
            self.f.link(a, n, t)

    def steps(self, L, ins, loop):
        """ins: the open ends [(box, word)]; gives the open ends after the steps."""
        i, i_most = 0, len(L)
        while i < i_most:
            if not ins:
                break                                             # nothing gets here
            k = L[i]
            if k[0] == "do" and re.match(r"(sys\.|std::|process\.|System\.|os\._?|Environment\.)?([Ee]xit|quit|abort)\(.*\)$", k[1]):
                self.finish(ins, short(k[1], 48))
                ins = []
                break
            if k[0] == "do":                                      # neighbours that only do something share a box
                T = [k[1]]
                while i + 1 < i_most and L[i + 1][0] == "do" and len(T) < 4 and not re.search(r"\b([Ee]xit|quit|abort)\(", L[i + 1][1]) and sum(map(len, T)) + len(L[i + 1][1]) < 110:
                    i += 1
                    T.append(L[i][1])
                n = self.f.node("\n".join(short(t, 44) for t in T))
                self.join(ins, n)
                ins = [(n, "")]
            elif k[0] == "io":
                n = self.f.node(short(k[1], 48), shape="io")
                self.join(ins, n)
                ins = [(n, "")]
            elif k[0] == "if":
                n = self.f.node(self.ask(k[1]), shape="question")
                self.join(ins, n)
                ins = self.steps(k[2], [(n, self.say[0])], loop) + self.steps(k[3], [(n, self.say[1])], loop)
            elif k[0] == "loop":
                each = k[1].startswith("for ")
                n = self.f.node(short(k[1], 60) if each else self.ask(k[1]) if k[1] else "∞", shape="hex" if each else "question" if k[1] else "circle")
                self.join(ins, n)
                my = {"back": n, "out": []}
                if k[3]:
                    my["back"] = self.f.node(short(k[3], 40))
                    self.f.link(my["back"], n)
                self.join(self.steps(k[2], [(n, self.say[4] if each else self.say[0] if k[1] else "")], my), my["back"])
                ins = ([(n, self.say[5] if each else self.say[1])] if k[1] else []) + my["out"]
            elif k[0] == "until":
                q = {"back": None, "out": [], "wait": []}
                mark = self.f.node("\u0000")                       # the place where the loop begins
                self.join(ins, mark)
                ends = self.steps(k[1], [(mark, "")], q)
                n = self.f.node(self.ask(k[2]), shape="question")
                self.join(ends + q["wait"], n)
                nodes, links = self.f.d["nodes"], self.f.d["links"]
                go = next((x for x in links if x["a"] == mark["id"]), None)
                target = go["b"] if go else n["id"]
                for x in links:
                    if x["b"] == mark["id"]:
                        x["b"] = target
                self.f.d["links"] = [x for x in links if x["a"] != mark["id"]]
                nodes.remove(mark)
                self.f.d["links"].append({"a": n["id"], "b": target, "text": self.say[0], "line": "", "head": "arrow", "tail": ""})
                ins = [(n, self.say[1])] + q["out"]
            elif k[0] == "switch":
                n = self.f.node(self.ask(k[1]), shape="question")
                self.join(ins, n)
                my, fall, whole = {"back": loop and loop["back"], "out": [], **({"wait": loop["wait"]} if loop and "wait" in loop else {})}, [], False
                for case, body in k[2]:
                    whole = whole or case == "*"
                    word = "…" if case == "*" else short(case, 24)
                    fall = self.steps(body, fall + [(n, word)], my) if body else fall + [(n, word)]
                ins = fall + my["out"] + ([] if whole else [(n, "…")])
            elif k[0] == "try":
                a = len(self.f.d["nodes"])
                ends = self.steps(k[1], ins, loop)
                first = self.f.d["nodes"][a] if len(self.f.d["nodes"]) > a else None
                for what, body in k[2]:
                    n = self.f.node(short(what or self.say[6], 40), tone="r")
                    if first:
                        self.f.link(first, n, self.say[6] if what else "", "dashed")
                    ends += self.steps(body, [(n, "")], loop)
                ins = self.steps(k[3], ends, loop) if k[3] else ends
            elif k[0] in ("return", "stop"):
                self.finish(ins, short(k[1], 48) if k[1] else None)
                ins = []
            elif k[0] == "break":
                if loop:
                    loop["out"] += ins
                ins = []
            elif k[0] == "continue":
                if loop and loop.get("back"):
                    self.join(ins, loop["back"])
                elif loop:
                    loop.setdefault("wait", []).extend(ins)
                ins = []
            i += 1
        return ins

    @staticmethod
    def ask(t):
        t = short(t, 60)
        return t if t.endswith("?") else t + " ?"


# ======================= Python =======================
def un(n):
    return ast.unparse(n) if n is not None else ""


class Python:
    def __init__(self, files):
        self.trees = []
        for f in files:
            t = f["text"].replace("\t", "    ")
            try:
                tree = ast.parse(t)
            except SyntaxError:
                try:                                              # cells of a notebook have lines that are no Python
                    tree = ast.parse(re.sub(r"(?m)^(\s*)[%!].*$", r"\1pass", t))
                except SyntaxError as e:
                    raise ValueError(f"Line {e.lineno} cannot be read as Python: {(e.text or '').strip()[:80]}") from None
            except ValueError as e:
                raise ValueError(f"This cannot be read as Python: {e}") from None
            self.trees.append((f["name"], tree))
        self.classes = {c.name: c for _, t in self.trees for c in ast.walk(t) if isinstance(c, ast.ClassDef)}
        self.funcs = {}
        for _, t in self.trees:
            for n in t.body:
                if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    self.funcs[n.name] = n
                elif isinstance(n, ast.ClassDef):
                    for m in n.body:
                        if isinstance(m, (ast.FunctionDef, ast.AsyncFunctionDef)):
                            self.funcs[f"{n.name}.{m.name}"] = m

    # ---------- classes ----------
    def kind_of(self, v, args):
        """The type a value seems to have."""
        if isinstance(v, ast.Constant):
            return "" if v.value is None else type(v.value).__name__
        if isinstance(v, (ast.List, ast.ListComp)):
            e = v.elts[0] if isinstance(v, ast.List) and v.elts else getattr(v, "elt", None)
            k = self.kind_of(e, args) if e is not None else ""
            return f"list[{k}]" if k else "list"
        if isinstance(v, (ast.Dict, ast.DictComp)):
            return "dict"
        if isinstance(v, (ast.Set, ast.SetComp)):
            return "set"
        if isinstance(v, ast.Tuple):
            return "tuple"
        if isinstance(v, ast.Call):
            n = un(v.func).split(".")[-1]
            return n if n[:1].isupper() or n in ("list", "dict", "set", "int", "str", "float", "bool") else ""
        if isinstance(v, ast.Name):
            return args.get(v.id, "")
        if isinstance(v, (ast.Compare, ast.UnaryOp)) and (isinstance(v, ast.Compare) or isinstance(v.op, ast.Not)):
            return "bool"
        if isinstance(v, ast.JoinedStr):
            return "str"
        if isinstance(v, ast.BoolOp) or isinstance(v, ast.IfExp):
            return next((k for k in (self.kind_of(x, args) for x in (v.values if isinstance(v, ast.BoolOp) else [v.body, v.orelse])) if k), "")
        return ""

    @staticmethod
    def sign(n):
        return "+" if n.startswith("__") and n.endswith("__") else "-" if n.startswith("__") else "#" if n.startswith("_") else "+"

    def figure_class(self):
        f, N = Fig("class", "", "TD"), {}
        for name, c in self.classes.items():
            bases = [re.sub(r"\[.*", "", un(b)).split(".")[-1] for b in c.bases]
            deco = [un(d) for d in c.decorator_list]
            note = "enum" if any(b.endswith("Enum") or b == "Flag" for b in bases) else "interface" if "Protocol" in bases else "abstract" if "ABC" in bases or any(k.arg == "metaclass" and "ABCMeta" in un(k.value) for k in c.keywords) or any("abstractmethod" in un(d) for m in c.body if isinstance(m, (ast.FunctionDef, ast.AsyncFunctionDef)) for d in m.decorator_list) else "dataclass" if any("dataclass" in d for d in deco) else None
            at, op = {}, []
            for m in c.body:
                if isinstance(m, ast.AnnAssign) and isinstance(m.target, ast.Name):
                    at[m.target.id] = un(m.annotation)
                elif isinstance(m, ast.Assign):
                    for t in m.targets:
                        if isinstance(t, ast.Name) and not t.id.startswith("__"):
                            at.setdefault(t.id, "" if note == "enum" else self.kind_of(m.value, {}))
                elif isinstance(m, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    A = m.args
                    args = {a.arg: un(a.annotation) for a in A.posonlyargs + A.args + A.kwonlyargs}
                    if any("property" in un(d) or ".setter" in un(d) for d in m.decorator_list):
                        if not any(".setter" in un(d) for d in m.decorator_list):
                            at.setdefault(m.name, un(m.returns))
                        continue
                    for s in ast.walk(m):
                        T = s.targets if isinstance(s, ast.Assign) else [s.target] if isinstance(s, ast.AnnAssign) else []
                        for t in T:
                            for q, v in zip(t.elts, s.value.elts) if isinstance(t, ast.Tuple) and isinstance(getattr(s, "value", None), ast.Tuple) else [(t, getattr(s, "value", None))]:
                                if isinstance(q, ast.Attribute) and isinstance(q.value, ast.Name) and q.value.id == "self":
                                    k = un(s.annotation) if isinstance(s, ast.AnnAssign) else self.kind_of(v, args)
                                    if k or q.attr not in at:
                                        at[q.attr] = at.get(q.attr) or k
                    if m.name.startswith("__") and m.name.endswith("__") and m.name != "__init__":
                        continue
                    ps = [a + (f": {short(t, 22)}" if t else "") for a, t in args.items() if a not in ("self", "cls")] + (["*" + A.vararg.arg] if A.vararg else []) + (["**" + A.kwarg.arg] if A.kwarg else [])
                    op.append({"sign": "", "text": f"{self.sign(m.name)} {name if m.name == '__init__' else m.name}({short(', '.join(ps), 46)})" + (f" : {short(un(m.returns), 24)}" if m.returns is not None and un(m.returns) != "None" else "")})
            rows = [{"sign": "", "text": a if note == "enum" else f"{self.sign(a)} {a}" + (f" : {short(t, 30)}" if t else "")} for a, t in at.items()]
            N[name] = self.few(f, f.node(name, rows=rows + op, note=note)), bases, at
        others(f, N)
        return f.d

    @staticmethod
    def few(f, n, most=16):
        at, op = [r for r in n["rows"] if "(" not in r["text"]], [r for r in n["rows"] if "(" in r["text"]]
        if len(at) + len(op) > most:
            a = max(4, most - len(op))
            b = max(4, most - min(len(at), a))
            if len(at) > a:
                at = at[:a - 1] + [{"sign": "", "text": f"… {len(at) - a + 1} more"}]
            if len(op) > b:
                op = op[:b - 1] + [{"sign": "", "text": f"… {len(op) - b + 1} more ()"}]
            f.note("Long classes are shortened")
        n["rows"] = at + op
        return n

    # ---------- the way through a function ----------
    def steps(self, body):
        out = []
        for i, s in enumerate(body):
            if isinstance(s, ast.Expr) and isinstance(s.value, ast.Constant) and isinstance(s.value.value, str) or isinstance(s, (ast.Pass, ast.Import, ast.ImportFrom, ast.Global, ast.Nonlocal, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                continue
            if isinstance(s, ast.If):
                if un(s.test) == "__name__ == '__main__'":
                    out += self.steps(s.body)
                else:
                    out.append(("if", un(s.test), self.steps(s.body), self.steps(s.orelse)))
            elif isinstance(s, ast.While):
                forever = isinstance(s.test, ast.Constant) and s.test.value
                out.append(("loop", "" if forever else un(s.test), self.steps(s.body), ""))
                out += self.steps(s.orelse)
            elif isinstance(s, (ast.For, ast.AsyncFor)):
                out.append(("loop", f"for {un(s.target)} in {un(s.iter)}", self.steps(s.body), ""))
                out += self.steps(s.orelse)
            elif isinstance(s, (ast.With, ast.AsyncWith)):
                out.append(("do", "with " + ", ".join(un(w) for w in s.items)))
                out += self.steps(s.body)
            elif isinstance(s, ast.Try) or type(s).__name__ == "TryStar":
                out.append(("try", self.steps(s.body) + self.steps(s.orelse), [(un(h.type) or "", self.steps(h.body)) for h in s.handlers], self.steps(s.finalbody)))
            elif type(s).__name__ == "Match":
                out.append(("switch", un(s.subject), [("*" if un(c.pattern) == "_" and not c.guard else un(c.pattern) + (f" if {un(c.guard)}" if c.guard else ""), self.steps(c.body) + [("break",)]) for c in s.cases]))
            elif isinstance(s, ast.Return):
                out.append(("return", "return " + un(s.value) if s.value is not None else ""))
            elif isinstance(s, ast.Raise):
                out.append(("return", "raise " + un(s.exc)))
            elif isinstance(s, ast.Break):
                out.append(("break",))
            elif isinstance(s, ast.Continue):
                out.append(("continue",))
            else:
                t = un(s)
                out.append(("io" if re.search(r"\b(print|input|open)\(", t) else "do", t))
        return out

    def figure_flow(self, name, say):
        if name and name in self.funcs:
            m = self.funcs[name]
            args = ", ".join(a.arg for a in m.args.args if a.arg not in ("self", "cls"))
            return Way("", say).draw(f"{m.name}({short(args, 40)})", self.steps(m.body))
        body = [s for _, t in self.trees for s in t.body]
        return Way("", say).draw(SAY.get(say, SAY["en"])[2], self.steps(body))

    # ---------- who calls whom ----------
    def figure_calls(self):
        f, N, G = Fig("flow", "", "LR"), {}, {}
        for q in self.funcs:
            c = q.split(".")[0] if "." in q else None
            if c and c not in G:
                G[c] = f.group(c)
            N[q] = f.node(q.split(".")[-1] + "()", group=G[c]["id"] if c else None)
        main = [s for _, t in self.trees for s in t.body if not isinstance(s, (ast.FunctionDef, ast.ClassDef, ast.AsyncFunctionDef, ast.Import, ast.ImportFrom))]
        L = list(self.funcs.items()) + ([(None, ast.Module(main, []))] if main else [])
        start = None
        for q, m in L:
            c = q.split(".")[0] if q and "." in q else None
            for s in ast.walk(m):
                if not isinstance(s, ast.Call):
                    continue
                t = un(s.func)
                to = f"{c}.{t[5:]}" if c and t.startswith("self.") else t if t in self.funcs else f"{t}.__init__" if t in self.classes else next((k for k in self.funcs if "." in k and "." in t and k.endswith("." + t.split(".")[-1]) and sum(x.endswith("." + t.split(".")[-1]) for x in self.funcs) == 1), None)
                if to in N and to != q:
                    if q is None and start is None:
                        start = f.node("Start", shape="start")
                    f.link(N[q] if q else start, N[to])
        used = {x["a"] for x in f.d["links"]} | {x["b"] for x in f.d["links"]}
        if used:
            f.d["nodes"] = [n for n in f.d["nodes"] if n["id"] in used]
            f.d["groups"] = [g for g in f.d["groups"] if any(n.get("group") == g["id"] for n in f.d["nodes"])]
        return f.d

    # ---------- networks ----------
    def nets(self):
        good = {"Module", "LightningModule", "Model", "Layer", "PreTrainedModel", "ModelMixin", "Sequential"}
        out = [n for n, c in self.classes.items() if any(un(b).split(".")[-1] in good or un(b).split(".")[-1] in self.classes and self.is_net(un(b).split(".")[-1]) for b in c.bases) and any(isinstance(m, ast.FunctionDef) and m.name in ("forward", "call") for m in c.body)]
        inner = {un(x.func).split(".")[-1] for c in out for x in ast.walk(self.classes[c]) if isinstance(x, ast.Call)}
        return sorted(out, key=lambda n: n in inner)

    def is_net(self, n, k=0):
        c = self.classes.get(n)
        return bool(c) and k < 9 and any(un(b).split(".")[-1] in ("Module", "LightningModule", "Model", "Layer") or self.is_net(un(b).split(".")[-1], k + 1) for b in c.bases)

    def loose(self):
        """Networks that are no class: Sequential([...]) or Keras with inputs and outputs."""
        t = "\n".join(un(t) for _, t in self.trees)
        return bool(re.search(r"\bSequential\(|\bInput\(", t)) and bool(re.search(r"\b(layers|nn|keras|Dense|Linear|Conv)", t))

    def figure_net(self, name=None):
        f = Fig("flow", "", None)
        N = Net(self, f)
        if name in self.classes:
            f.d["title"] = name
            c = self.classes[name]
            m = next(m for m in c.body if isinstance(m, ast.FunctionDef) and m.name in ("forward", "call"))
            N.whole(c, m)
        else:
            N.loose()
        if not f.d["nodes"]:
            raise ValueError("No layers were found in this code.")
        ways = max((sum(x["a"] == n["id"] for x in f.d["links"]) for n in f.d["nodes"]), default=0)
        f.d["dir"] = "TD" if len(f.d["nodes"]) > 7 or ways > 2 else "LR"
        return f.d

    def about(self):
        kinds = []
        nets = self.nets()
        for n in nets:
            kinds.append({"id": "net:" + n, "name": f"Network {n}"})
        if not nets and self.loose():
            kinds.append({"id": "net:", "name": "Network"})
        if len(self.classes) > (1 if nets else 0):
            kinds.append({"id": "class", "name": "Classes"})
        ways = [("flow:" + q, m) for q, m in self.funcs.items()]
        top = [s for _, t in self.trees for s in t.body if not isinstance(s, (ast.FunctionDef, ast.ClassDef, ast.AsyncFunctionDef, ast.Import, ast.ImportFrom, ast.Assign, ast.AnnAssign, ast.Expr, ast.Pass))]
        any_top = top or not self.funcs and not self.classes
        if any_top:
            kinds.append({"id": "flow:", "name": "The program, step by step"})
        size = lambda m: sum(isinstance(x, (ast.If, ast.For, ast.While, ast.Try)) for x in ast.walk(m))
        if any(size(m) for _, m in ways):
            ways = [(q, m) for q, m in ways if size(m) or len(m.body) > 3 and not q.endswith("__init__")]
        for q, m in sorted(ways, key=lambda w: -size(w[1]))[:60]:
            kinds.append({"id": q, "name": f"Steps of {q[5:]}()"})
        if len(self.funcs) > 1:
            kinds.append({"id": "calls", "name": "Who calls whom"})
        return kinds

    def figure(self, want, say):
        if want.startswith("net:"):
            return self.figure_net(want[4:])
        if want.startswith("flow:"):
            return self.figure_flow(want[5:], say)
        return {"class": self.figure_class, "calls": self.figure_calls}[want]()


def others(f, N):
    """The lines between classes: who inherits, who has whom."""
    for name, (n, bases, at) in N.items():
        for b in bases:
            if b in N:
                k = N[b][0].get("note")
                f.link(n, N[b][0], "", "dashed" if k == "interface" and n.get("note") != "interface" else "", "hollow")
        seen = set()
        for a, t in at.items():
            for w in re.findall(r"[A-Za-z_]\w*", t or ""):
                if w in N and w != name and w not in seen and w not in bases:
                    seen.add(w)
                    many = bool(re.search(r"(?i)\b(list|set|dict|tuple|sequence|iterable|vector|map|array|arraylist|collection|deque|queue|optional)\b.*[\[<]|\[\s*\d*\s*\]", t)) and "ptional" not in t
                    f.link(n, N[w][0], "0..*" if many else "", "", "arrow", "diamond" if many else "")


KNOWN = {"Linear": "dense", "Dense": "dense", "LazyLinear": "dense", "Bilinear": "dense", "Conv1d": "conv1d", "Conv1D": "conv1d", "Conv2d": "conv2d", "Conv2D": "conv2d", "SeparableConv2D": "conv2d", "DepthwiseConv2D": "conv2d", "Conv3d": "conv3d", "Conv3D": "conv3d", "ConvTranspose1d": "convT", "ConvTranspose2d": "convT", "ConvTranspose3d": "convT", "Conv2DTranspose": "convT", "Conv1DTranspose": "convT", "Upsample": "convT", "UpSampling2D": "convT",
         "MaxPool1d": "maxpool", "MaxPool2d": "maxpool", "MaxPool3d": "maxpool", "AdaptiveMaxPool2d": "maxpool", "MaxPooling1D": "maxpool", "MaxPooling2D": "maxpool", "MaxPooling3D": "maxpool", "MaxPool1D": "maxpool", "MaxPool2D": "maxpool", "AvgPool1d": "avgpool", "AvgPool2d": "avgpool", "AveragePooling1D": "avgpool", "AveragePooling2D": "avgpool", "AdaptiveAvgPool1d": "globalpool", "AdaptiveAvgPool2d": "globalpool", "AdaptiveMaxPool1d": "globalpool", "GlobalAveragePooling1D": "globalpool", "GlobalAveragePooling2D": "globalpool", "GlobalMaxPooling1D": "globalpool", "GlobalMaxPooling2D": "globalpool",
         "Flatten": "flatten", "Unflatten": "reshape", "Reshape": "reshape", "Permute": "reshape", "RepeatVector": "reshape", "Dropout": "dropout", "Dropout1d": "dropout", "Dropout2d": "dropout", "Dropout3d": "dropout", "SpatialDropout1D": "dropout", "SpatialDropout2D": "dropout", "AlphaDropout": "dropout", "BatchNorm1d": "batchnorm", "BatchNorm2d": "batchnorm", "BatchNorm3d": "batchnorm", "BatchNormalization": "batchnorm", "GroupNorm": "layernorm", "InstanceNorm2d": "layernorm", "InstanceNorm1d": "layernorm", "LayerNorm": "layernorm", "LayerNormalization": "layernorm", "RMSNorm": "layernorm",
         "Embedding": "embedding", "EmbeddingBag": "embedding", "RNN": "rnn", "SimpleRNN": "rnn", "RNNCell": "rnn", "LSTM": "lstm", "LSTMCell": "lstm", "GRU": "gru", "GRUCell": "gru", "Bidirectional": "bilstm", "MultiheadAttention": "mha", "MultiHeadAttention": "mha", "Attention": "mha", "Softmax": "softmax", "LogSoftmax": "softmax", "Input": "input", "InputLayer": "input", "GCNConv": "graphconv", "GATConv": "graphconv", "SAGEConv": "graphconv", "GraphConv": "graphconv", "GINConv": "graphconv", "Add": "add", "Concatenate": "concat", "TransformerEncoderLayer": "mha", "TransformerDecoderLayer": "crossattn"}
ACT = {"ReLU", "LeakyReLU", "PReLU", "ELU", "SELU", "GELU", "SiLU", "Swish", "Mish", "Tanh", "Sigmoid", "Hardswish", "Hardsigmoid", "Softplus", "GLU", "Activation", "ReLU6", "CELU", "Hardtanh", "LogSigmoid"}
FUN = {**{a.lower(): ("activation", a) for a in ACT}, "leaky_relu": ("activation", "LeakyReLU"), "hard_swish": ("activation", "Hardswish"), "softmax": ("softmax", "Softmax"), "log_softmax": ("softmax", "LogSoftmax"), "dropout": ("dropout", "Dropout"), "max_pool1d": ("maxpool", "MaxPool"), "max_pool2d": ("maxpool", "MaxPool"), "avg_pool1d": ("avgpool", "AvgPool"), "avg_pool2d": ("avgpool", "AvgPool"), "adaptive_avg_pool2d": ("globalpool", "GlobalPool"), "adaptive_avg_pool1d": ("globalpool", "GlobalPool"), "flatten": ("flatten", "Flatten"), "interpolate": ("convT", "Upsample"),
       "normalize": ("layernorm", "Normalize"), "scaled_dot_product_attention": ("mha", "Attention"), "global_mean_pool": ("graphpool", "Mean pool"), "global_max_pool": ("graphpool", "Max pool"), "global_add_pool": ("graphpool", "Sum pool")}
QUIET = {"size", "to", "cuda", "cpu", "detach", "contiguous", "squeeze", "unsqueeze", "transpose", "permute", "float", "long", "half", "clone", "type", "expand", "expand_as", "repeat", "t", "swapaxes", "movedim", "requires_grad_", "chunk", "split", "masked_fill", "clamp", "view_as", "int", "bool", "numpy", "dim", "new_zeros", "item", "pow", "sqrt", "abs", "exp", "log"}
WORD = {"dense": "Linear", "conv1d": "Conv1D", "conv2d": "Conv2D", "conv3d": "Conv3D", "maxpool": "MaxPool", "avgpool": "AvgPool", "globalpool": "GlobalPool", "batchnorm": "BatchNorm", "layernorm": "LayerNorm", "mha": "Multi-Head Attention", "convT": "Upsample"}


class Net:
    """Follows the data through forward(): each value is the list of boxes it comes from."""

    def __init__(self, py, f):
        self.py, self.f, self.g, self.depth = py, f, None, 0

    # ---------- layers ----------
    def layers(self, c, given=None):
        """What __init__ (or build) keeps in self. → {name: call}"""
        L, V = {}, dict(given or {})
        for b in c.bases:
            q = self.py.classes.get(un(b).split(".")[-1])
            if q:
                L |= self.layers(q)[0]
        for m in c.body:
            if isinstance(m, ast.FunctionDef) and m.name in ("__init__", "build", "setup"):
                A = m.args
                for a, d in zip((A.posonlyargs + A.args)[-len(A.defaults):] if A.defaults else [], A.defaults):
                    V.setdefault(a.arg, d)
                for a, d in zip(A.kwonlyargs, A.kw_defaults):
                    if d is not None:
                        V.setdefault(a.arg, d)
                for s in ast.walk(m):
                    if isinstance(s, ast.Assign):
                        for t in s.targets:
                            if isinstance(t, ast.Attribute) and isinstance(t.value, ast.Name) and t.value.id == "self":
                                if isinstance(s.value, (ast.Call, ast.List, ast.IfExp)):
                                    L[t.attr] = s.value
                                else:
                                    V["self." + t.attr] = s.value
                            elif isinstance(t, ast.Name):
                                V[t.id] = s.value
                    elif isinstance(s, ast.Call) and isinstance(s.func, ast.Attribute) and s.func.attr in ("append", "add_module") and isinstance(s.func.value, (ast.Name, ast.Attribute)):
                        k = un(s.func.value).removeprefix("self.")
                        L.setdefault("+" + k, []).append(s.args[-1]) if s.args else None
        return L, V

    def value(self, n, V, k=0):
        """A number or a short word, when it can be known."""
        if k < 8 and isinstance(n, (ast.Name, ast.Attribute)) and un(n) in V:
            return self.value(V[un(n)], V, k + 1)
        if isinstance(n, ast.BinOp):
            a, b = self.value(n.left, V, k + 1), self.value(n.right, V, k + 1)
            try:
                x, y = float(a), float(b)
                r = {ast.Add: lambda: x + y, ast.Sub: lambda: x - y, ast.Mult: lambda: x * y, ast.FloorDiv: lambda: x // y, ast.Div: lambda: x / y, ast.Pow: lambda: x ** y if abs(x) < 1e4 and abs(y) < 9 else None}[type(n.op)]()
                return f"{r:g}"
            except (ValueError, KeyError, ZeroDivisionError, TypeError):
                return f"{a}{ {ast.Add: '+', ast.Sub: '−', ast.Mult: '·', ast.FloorDiv: '/', ast.Div: '/'}.get(type(n.op), '?')}{b}"
        if isinstance(n, ast.Constant):
            return f"{n.value:g}" if isinstance(n.value, float) else str(n.value)
        if isinstance(n, (ast.Tuple, ast.List)):
            v = [self.value(e, V, k + 1) for e in n.elts]
            return v[0] if len(set(v)) == 1 and len(v) < 4 else "×".join(v)
        return short(un(n).removeprefix("self."), 18)

    def params(self, name, c, V):
        P, K = [self.value(a, V) for a in c.args if not isinstance(a, ast.Starred)], {k.arg: self.value(k.value, V) for k in c.keywords if k.arg}
        get = lambda i, *n: next((K[x] for x in n if x in K), P[i] if i is not None and len(P) > i else None)
        k, keras = KNOWN.get(name), name[-1:] == "D" or name in ("Dense", "LSTM", "GRU", "SimpleRNN") and "units" in K
        out = []
        sq = lambda v: v if "×" in str(v) else f"{v}×{v}"
        if name in ("Linear", "Bilinear"):
            a, b = get(0, "in_features", "in1_features"), get(1, "out_features")
            out = [f"{a} → {b}"]
        elif name == "Dense":
            out = [f"units {get(0, 'units')}"] + ([K["activation"]] if K.get("activation") not in (None, "None") else [])
        elif k in ("conv1d", "conv2d", "conv3d", "convT") and "onv" in name:
            if name[-1] == "D" or name.endswith("Transpose"):
                ch, ks, st = get(0, "filters"), get(1, "kernel_size"), get(2, "strides")
                out = [f"filters {ch}"]
            else:
                ch, ks, st = f"{get(0, 'in_channels')} → {get(1, 'out_channels')}", get(2, "kernel_size"), get(3, "stride")
                out = [ch]
            if ks:
                out.append(sq(ks) if k in ("conv2d", "convT") and "1" not in name else f"k {ks}")
            if st and st != "1":
                out.append(f"stride {st}")
            if K.get("activation") not in (None, "None"):
                out.append(K["activation"])
        elif k in ("maxpool", "avgpool"):
            v = get(0, "kernel_size", "pool_size", "output_size")
            out = [sq(v) if "2" in name else f"k {v}"] if v else ["2×2"] if "2" in name else []
        elif k == "globalpool":
            out = ["max" if "Max" in name else "mean"]
        elif k == "dropout":
            out = [f"rate {get(0, 'p', 'rate') or '0.5'}"]
        elif k == "embedding":
            out = [f"{get(0, 'num_embeddings', 'input_dim')} × {get(1, 'embedding_dim', 'output_dim')}"]
        elif k in ("rnn", "lstm", "gru"):
            h = get(0, "units") if keras or name == "SimpleRNN" else get(1, "hidden_size") or get(0, "units")
            out = [f"hidden {h}"] + ([f"{K['num_layers']} layers"] if K.get("num_layers", "1") != "1" else [])
        elif k == "mha":
            h = get(1, "num_heads", "nhead") if name != "MultiHeadAttention" else get(0, "num_heads")
            out = [f"{h} heads"] if h else []
        elif name in ("LayerNorm", "GroupNorm") and P:
            out = [P[0]]
        elif k == "input":
            v = K.get("shape") or (P[0] if P else None)
            out = [f"shape {v}"] if v else []
        elif name == "Unflatten" or name == "Reshape":
            out = ["→ " + (P[-1] if P else "")]
        elif k is None and name not in ACT:
            out = [short(", ".join(P[:2] + [f"{a} {b}" for a, b in list(K.items())[:2]]), 34)]
        return " · ".join(x for x in out if x and x != "None")

    def box(self, kind, text, params="", ins=()):
        n = self.f.node(text, ml={"kind": kind, "params": params} if kind else None, group=self.g)
        for i in ins:
            self.f.link(i, n)
        return [n]

    def layer(self, c, V, ins, own="", L=None):
        """One layer, or everything inside of it. c: the call that made it."""
        if isinstance(c, ast.IfExp):
            c = c.body
        if isinstance(c, (ast.List, ast.Tuple)):
            for e in c.elts:
                ins = self.layer(e, V, ins, own, L)
            return ins
        if isinstance(c, ast.Name) and c.id in V:
            return self.layer(V[c.id], V, ins, own, L)
        if not isinstance(c, ast.Call):
            if isinstance(c, ast.Attribute) and L and c.attr in L:
                return self.layer(L[c.attr], V, ins, c.attr, L)
            t = un(c).split(".")[-1].strip("'\"")
            return self.box(*FUN[t.lower()], "", ins) if t.lower() in FUN else ins
        name = un(c.func).split(".")[-1]
        if name in ("Sequential", "ModuleList") or name == "OrderedDict":
            A = c.args[0].elts if len(c.args) == 1 and isinstance(c.args[0], (ast.List, ast.Tuple)) else c.args
            for a in A:
                if isinstance(a, ast.Starred):
                    a = a.value
                if isinstance(a, ast.Tuple) and len(a.elts) == 2 and isinstance(a.elts[0], ast.Constant):
                    a = a.elts[1]
                if isinstance(a, ast.Call) and un(a.func).split(".")[-1] == "OrderedDict":
                    ins = self.layer(a, V, ins, own, L)
                elif isinstance(a, (ast.ListComp, ast.GeneratorExp)):
                    ins = self.often(a.elt, V, ins, self.count(a.generators[0].iter, V), own, L)
                elif isinstance(a, ast.Name) and L and "+" + a.id in L:
                    for q in L["+" + a.id]:
                        ins = self.layer(q, V, ins, own, L)
                else:
                    ins = self.layer(a, V, ins, own, L)
            return ins
        if name in ("TransformerEncoder", "TransformerDecoder") and c.args:
            n = self.value(c.args[1], V) if len(c.args) > 1 else next((self.value(k.value, V) for k in c.keywords if k.arg == "num_layers"), "N")
            return self.box("mha", "Transformer " + ("encoder" if name.endswith("Encoder") else "decoder"), f"{n} layers", ins)
        if name == "Bidirectional" and c.args and isinstance(c.args[0], ast.Call):
            q = un(c.args[0].func).split(".")[-1]
            return self.box("bilstm" if q == "LSTM" else "gru" if q == "GRU" else "rnn", "Bi-" + q, self.params(q, c.args[0], V), ins)
        if name in ("TimeDistributed", "spectral_norm", "weight_norm", "DataParallel") and c.args:
            return self.layer(c.args[0], V, ins, own, L)
        if name in ("from_pretrained", "from_config", "from_name") or re.fullmatch(r"(resnet|vgg|densenet|efficientnet|mobilenet|vit|swin|convnext|inception)\w*", name, re.I) and name not in self.py.classes:
            what = short(self.value(c.args[0], V), 30) if c.args and name.startswith("from") else ""
            return self.box("dataset" if False else "embedding" if "oken" in un(c.func) else "ffn", what.split("/")[-1] or name, "pretrained", ins)
        if name in ("Identity",):
            return ins
        if name in self.py.classes and self.py.is_net(name):
            return self.inside(name, c, V, ins, own)
        if name in ACT:
            t = self.value(c.args[0], V) if name == "Activation" and c.args else name
            return self.box("softmax" if t == "softmax" else "activation", t, "", ins)
        kind = KNOWN.get(name)
        if kind in ("lstm", "gru", "rnn") and any(k.arg == "bidirectional" and self.value(k.value, V) == "True" for k in c.keywords):
            return self.box("bilstm" if kind == "lstm" else kind, "Bi-" + name, self.params(name, c, V), ins)
        text = {"dense": name, "mha": "Transformer layer" if "Layer" in name else "Multi-Head Attention", "embedding": "Embedding"}.get(kind) or (WORD.get(kind) if kind in ("maxpool", "avgpool", "globalpool", "batchnorm", "conv1d", "conv2d", "conv3d") else name)
        return self.box(kind, text, self.params(name, c, V), ins) if kind else self.box("ffn", name, self.params(name, c, V), ins)

    def count(self, it, V):
        if isinstance(it, ast.Call) and un(it.func) == "range":
            return self.value(it.args[-1 if len(it.args) < 2 else 1], V)
        return str(len(it.elts)) if isinstance(it, (ast.List, ast.Tuple)) else "N"

    def often(self, e, V, ins, n, own, L):
        if n == "1":
            return self.layer(e, V, ins, own, L)
        g, was = self.f.group(f"× {n}", self.g), self.g
        self.g = g["id"]
        a = len(self.f.d["nodes"])
        try:
            out = self.layer(e, V, ins, own, L)
        finally:
            self.g = was
        if len(self.f.d["nodes"]) - a == 0:
            self.f.d["groups"].remove(g)
        return out

    def inside(self, name, c, V, ins, own="", method=None, extra=None):
        """A block that is a class of its own: an area with what happens in it."""
        k = self.py.classes[name]
        m = next((m for m in k.body if isinstance(m, ast.FunctionDef) and m.name in ("forward", "call")), None)
        if m is None or self.depth > 3 or len(self.f.d["nodes"]) > 150:
            return self.box("ffn", name, "", ins)
        given = {}
        init = next((q for q in k.body if isinstance(q, ast.FunctionDef) and q.name == "__init__"), None)
        if init and c is not None:
            names = [a.arg for a in init.args.posonlyargs + init.args.args][1:]
            given = {a: self.known(v, V) for a, v in zip(names, c.args)} | {q.arg: self.known(q.value, V) for q in c.keywords if q.arg}
        L, W = self.layers(k, given)
        cur = next((g for g in self.f.d["groups"] if g["id"] == self.g), None)
        alone = cur and cur["text"].startswith("× ") and not any(n.get("group") == self.g for n in self.f.d["nodes"])
        was = self.g
        if alone:
            cur["text"] = f"{name} {cur['text']}"
        else:
            self.g = self.f.group(name, self.g)["id"]
        self.depth += 1
        try:
            a = [q.arg for q in m.args.args if q.arg != "self"]
            env = {x: list(v) for x, v in zip(a, extra)} if extra else {a[0]: list(ins)} if a else {}
            return self.run(m.body, env, L, W) or ins
        finally:
            self.depth -= 1
            self.g = was

    def known(self, v, V, k=0):
        while k < 8 and isinstance(v, (ast.Name, ast.Attribute)) and un(v) in V:
            v, k = V[un(v)], k + 1
        if isinstance(v, ast.BinOp):
            t = self.value(v, V)
            try:
                return ast.Constant(int(float(t)) if float(t).is_integer() else float(t))
            except ValueError:
                pass
        return v

    # ---------- the way of the data ----------
    def whole(self, c, m):
        L, V = self.layers(c)
        env, A = {}, m.args.args[1:]
        need = len(A) - len(m.args.defaults)
        for i, a in enumerate(A):
            if i < need and a.arg not in ("training", "mask", "attention_mask", "self"):
                env[a.arg] = self.box("input", "Input" if a.arg in ("x", "inputs", "input") and need == 1 else a.arg, "")
        out = self.run(m.body, env, L, V)
        if out:
            self.box("output", "Output", "", out)
        else:
            self.f.note("The way of the data was not clear everywhere")
        used = {x["a"] for x in self.f.d["links"]} | {x["b"] for x in self.f.d["links"]}
        self.f.d["nodes"] = [n for n in self.f.d["nodes"] if n["id"] in used or (n.get("ml") or {}).get("kind") != "input"]
        self.f.d["groups"] = [g for g in self.f.d["groups"] if any(self.has(n.get("group"), g["id"]) for n in self.f.d["nodes"])]

    def has(self, g, top):
        while g:
            if g == top:
                return True
            g = next((q["parent"] for q in self.f.d["groups"] if q["id"] == g), None)
        return False

    def run(self, body, env, L, V):
        """→ the boxes from which the result comes."""
        back = []
        for s in body:
            if isinstance(s, ast.Return):
                r = self.see(s.value, env, L, V) if s.value is not None else []
                return self.all(back, r)
            if isinstance(s, (ast.Assign, ast.AnnAssign)) and s.value is not None:
                v = self.see(s.value, env, L, V)
                for t in s.targets if isinstance(s, ast.Assign) else [s.target]:
                    if isinstance(t, (ast.Tuple, ast.List)):
                        P = [self.see(e, env, L, V) for e in s.value.elts] if isinstance(s.value, ast.Tuple) and len(s.value.elts) == len(t.elts) else [v] * len(t.elts)
                        for e, q in zip(t.elts, P):
                            env[un(e.value if isinstance(e, ast.Starred) else e)] = q
                    elif isinstance(t, ast.Name):
                        if v or t.id not in env:
                            env[t.id] = v
                        if not v:
                            V.setdefault(t.id, s.value)
                    elif isinstance(t, ast.Attribute):
                        env[un(t)] = v
            elif isinstance(s, ast.AugAssign) and isinstance(s.op, (ast.Add, ast.Sub)):
                a, b = self.see(s.target, env, L, V), self.see(s.value, env, L, V)
                env[un(s.target)] = self.plus(a, b)
            elif isinstance(s, (ast.For, ast.AsyncFor)):
                back = self.all(back, self.loop(s, env, L, V))
            elif isinstance(s, ast.If):
                a, b = dict(env), dict(env)
                never = isinstance(s.test, ast.Compare) and any(isinstance(o, ast.IsNot) for o in s.test.ops) and not env.get(un(s.test.left)) and un(s.test.left).removeprefix("self.") not in L
                r = [] if never else self.run(s.body, a, L, V)
                back = self.all(back, r)
                self.run(s.orelse, b, L, V)
                for k in {**a, **b}:
                    env[k] = b.get(k, []) if never else self.all(a.get(k, []), b.get(k, [])) if a.get(k) is not b.get(k) and s.orelse and a.get(k) != env.get(k) and b.get(k) != env.get(k) else a.get(k) or b.get(k, [])
            elif isinstance(s, (ast.With, ast.AsyncWith)):
                back = self.all(back, self.run(s.body, env, L, V))
            elif isinstance(s, ast.Expr) and isinstance(s.value, ast.Call):
                c = s.value
                if isinstance(c.func, ast.Attribute) and c.func.attr in ("append", "extend") and c.args:
                    k = un(c.func.value)
                    env[k] = self.all(env.get(k, []), self.see(c.args[0], env, L, V))
        return back

    @staticmethod
    def all(*P):
        out = []
        for p in P:
            out += [n for n in p or [] if n not in out]
        return out

    def plus(self, a, b):
        return self.box("add", "Add", "", self.all(a, b)) if a and b and a != b else a or b

    def loop(self, s, env, L, V):
        t = un(s.iter)
        k = next((q for q in L if not q.startswith("+") and re.search(rf"\bself\.{re.escape(q)}\b", t)), None)
        x = s.target.elts[-1] if isinstance(s.target, ast.Tuple) else s.target
        many, e = "N", None
        if k:
            c = L[k]
            A = c.args[0] if isinstance(c, ast.Call) and c.args else c if isinstance(c, ast.List) else None
            if isinstance(A, (ast.ListComp, ast.GeneratorExp)):
                e, many = A.elt, self.count(A.generators[0].iter, V)
            elif isinstance(A, (ast.List, ast.Tuple)) and A.elts:
                E = A.elts
                if len({un(q) for q in E}) == 1 or len(E) > 6:
                    e, many = E[0], str(len(E))
                elif isinstance(x, ast.Name):                    # different ones: one after the other
                    for q in E:
                        self.run(s.body, env, {**L, "\u0000" + x.id: q}, V)
                    return []
            elif "+" + k in L:
                e, many = L["+" + k][0], "N"
        elif t.startswith("range("):
            many = self.count(s.iter, V)
        g, was = self.f.group(f"× {many}", self.g), self.g
        self.g = g["id"]
        a = len(self.f.d["nodes"])
        try:
            r = self.run(s.body, env, {**L, "\u0000" + x.id: e} if e is not None and isinstance(x, ast.Name) else L, V)
        finally:
            self.g = was
        if len(self.f.d["nodes"]) == a or many == "1":
            for n in self.f.d["nodes"][a:]:
                if n.get("group") == g["id"]:
                    n["group"] = was
            self.f.d["groups"].remove(g)
        return r

    def see(self, n, env, L, V):
        if n is None or isinstance(n, ast.Constant):
            return []
        if isinstance(n, ast.Name):
            return env.get(n.id, [])
        if isinstance(n, ast.Attribute):
            return env[un(n)] if un(n) in env else self.see(n.value, env, L, V) if not un(n).startswith("self.") or isinstance(n.value, ast.Call) else []
        if isinstance(n, (ast.Subscript, ast.Starred, ast.UnaryOp, ast.Await)):
            return self.see(getattr(n, "value", None) or getattr(n, "operand", None), env, L, V)
        if isinstance(n, (ast.Tuple, ast.List)):
            return self.all(*[self.see(e, env, L, V) for e in n.elts])
        if isinstance(n, ast.Dict):
            return self.all(*[self.see(e, env, L, V) for e in n.values])
        if isinstance(n, ast.IfExp):
            return self.see(n.body, env, L, V) or self.see(n.orelse, env, L, V)
        if isinstance(n, (ast.ListComp, ast.GeneratorExp)):
            q = n.generators[0]
            E = dict(env)
            it = self.see(q.iter, env, L, V)
            if isinstance(q.target, ast.Name):
                E[q.target.id] = it
                k = next((k for k in L if not k.startswith("+") and re.search(rf"\bself\.{re.escape(k)}\b", un(q.iter))), None)
                if k:
                    c = L[k]
                    A = c.args[0] if isinstance(c, ast.Call) and c.args else None
                    if isinstance(A, (ast.List, ast.Tuple)) and len(A.elts) < 7:
                        return self.all(*[self.see(n.elt, E, {**L, "\u0000" + q.target.id: e}, V) for e in A.elts])
                    if isinstance(A, (ast.ListComp, ast.GeneratorExp)):
                        G = A.generators[0]
                        it2 = G.iter if isinstance(G.iter, (ast.List, ast.Tuple)) else V.get(un(G.iter))
                        if isinstance(it2, (ast.List, ast.Tuple)) and len(it2.elts) < 7 and isinstance(G.target, ast.Name):
                            return self.all(*[self.see(n.elt, E, {**L, "\u0000" + q.target.id: A.elt}, {**V, G.target.id: v}) for v in it2.elts])
                        return self.see(n.elt, E, {**L, "\u0000" + q.target.id: A.elt}, V)
            return self.see(n.elt, E, L, V)
        if isinstance(n, ast.BinOp):
            a, b = self.see(n.left, env, L, V), self.see(n.right, env, L, V)
            if isinstance(n.op, (ast.Add, ast.Sub)):
                return self.plus(a, b)
            if a and b and a != b:
                return self.box("step", {ast.MatMult: "Matrix product", ast.Mult: "Multiply"}.get(type(n.op), "Combine"), "", self.all(a, b))
            return a or b
        if not isinstance(n, ast.Call):
            return []
        F, t = n.func, un(n.func)
        args = [a for a in n.args] + [k.value for k in n.keywords if k.arg not in ("mask", "attn_mask", "key_padding_mask", "attention_mask", "training", "dim", "p")]
        if isinstance(F, ast.Call):                               # Keras: Dense(10)(x)
            return self.layer(F, V, self.all(*[self.see(a, env, L, V) for a in args]), "", L)
        if isinstance(F, ast.Subscript) and un(F.value).removeprefix("self.") in L:
            c = L[un(F.value).removeprefix("self.")]
            A = c.args[0] if isinstance(c, ast.Call) and c.args else c
            e = A.elt if isinstance(A, ast.ListComp) else A.elts[F.slice.value] if isinstance(A, (ast.List, ast.Tuple)) and isinstance(F.slice, ast.Constant) and isinstance(F.slice.value, int) and -len(A.elts) <= F.slice.value < len(A.elts) else A.elts[0] if isinstance(A, (ast.List, ast.Tuple)) and A.elts else None
            ins = self.all(*[self.see(a, env, L, V) for a in args])
            return self.layer(e, V, ins, "", L) if e is not None else ins
        if isinstance(F, ast.Name) and "\u0000" + F.id in L:
            q = L["\u0000" + F.id]
            return self.call(q, args, env, L, V)
        if t.startswith("self.") and t[5:] in L:
            return self.call(L[t[5:]], args, env, L, V, t[5:])
        name = t.split(".")[-1]
        if t.startswith("self.") and t.count(".") == 1:            # a method of its own
            c = next((c for c in self.py.classes.values() if any(isinstance(m, ast.FunctionDef) and m.name == name for m in c.body) and set(self.layers(c)[0]) >= {k for k in L if k[0] not in "+\u0000"} and L), None)
            m = next((m for m in c.body if isinstance(m, ast.FunctionDef) and m.name == name), None) if c else None
            if m and self.depth < 4:
                self.depth += 1
                try:
                    E = {a.arg: self.see(v, env, L, V) for a, v in zip(m.args.args[1:], n.args)}
                    return self.run(m.body, E, L, V)
                finally:
                    self.depth -= 1
            return self.all(*[self.see(a, env, L, V) for a in args])
        ins = self.all(*[self.see(a, env, L, V) for a in args])
        on = self.see(F.value, env, L, V) if isinstance(F, ast.Attribute) else []
        if name in ("cat", "concat", "concatenate", "stack", "hstack", "vstack"):
            return self.box("concat", "Concat", "", ins) if len(ins) > 1 else ins
        if name in ("add", "sum") and len(ins) + len(on) > 1:
            return self.box("add", "Add", "", self.all(on, ins))
        if name in ("matmul", "bmm", "einsum", "mm", "dot") and len(ins) + len(on) > 1:
            return self.box("step", "Matrix product", "", self.all(on, ins))
        if name in ("view", "reshape", "flatten") and on:
            a = [self.value(q, V) for q in n.args]
            flat = name == "flatten" or a and a[-1] == "-1"
            last = on[0]
            if last.get("ml", {}).get("kind") in ("flatten", "reshape") and len(on) == 1:
                return on
            return self.box("flatten", "Flatten", "", on) if flat else self.box("reshape", "Reshape", "→ " + short("×".join(a), 24), on) if name != "view" or len(a) > 2 else on
        if name in ("mean", "max", "amax") and (on or ins) and self.f and (on or ins)[0].get("ml", {}).get("kind") not in ("loss",) and len(n.args) + len(n.keywords) > 0:
            return self.box("globalpool", "Pool", "mean" if name == "mean" else "max", on or ins[:1])
        if name.lower() in FUN and (ins or on):
            k, w = FUN[name.lower()]
            p = ""
            if k in ("maxpool", "avgpool") and len(n.args) > 1:
                v = self.value(n.args[1], V)
                p = f"{v}×{v}" if "2" in name and "×" not in v else v
            if k == "dropout":
                p = "rate " + next((self.value(q.value, V) for q in n.keywords if q.arg == "p"), self.value(n.args[1], V) if len(n.args) > 1 else "0.5")
            return self.box(k, w, p, on or ins[:1])
        if name in self.py.classes and self.py.is_net(name):
            return ins
        if name in KNOWN and KNOWN[name] == "input":
            return self.box("input", "Input", self.params(name, n, V))
        if name in ("add", "Add", "Concatenate", "concatenate") and ins:
            return self.box("add" if name.lower() == "add" else "concat", name.capitalize(), "", ins)
        if isinstance(F, ast.Name) and F.id in env and env[F.id]:
            return self.all(env[F.id], ins)
        if name in ("checkpoint", "pack_padded_sequence", "pad_packed_sequence", "relu_") or name in QUIET:
            return on or ins
        return self.all(on, ins)

    def call(self, c, args, env, L, V, own=""):
        P = [self.see(a, env, L, V) for a in args]
        if isinstance(c, ast.IfExp):
            c = c.body
        name = un(c.func).split(".")[-1] if isinstance(c, ast.Call) else ""
        if name in self.py.classes and self.py.is_net(name) and len([p for p in P if p]) > 1:
            return self.inside(name, c, V, self.all(*P), own, extra=P)
        if name in ("MultiheadAttention", "MultiHeadAttention") and len(P) > 1 and P[0] and P[1] and P[0] != P[1]:
            return self.box("crossattn", "Cross-Attention", self.params(name, c, V), self.all(*P))
        return self.layer(c, V, self.all(*P), own, L)

    def loose(self):
        """Keras as a script, or a Sequential that stands alone."""
        env, V, seq = {}, {}, {}
        T = [s for _, t in self.py.trees for s in t.body]
        T += [s for f in self.py.funcs.values() for s in f.body if re.search(r"Sequential\(|Input\(|\.add\(", un(f))]
        for s in T:
            if isinstance(s, ast.Return) and s.value is not None and isinstance(s.value, ast.Call):
                s = ast.Assign([ast.Name("model")], s.value)
            if isinstance(s, ast.Assign) and len(s.targets) == 1:
                k, v = un(s.targets[0]), s.value
                if isinstance(v, ast.Call) and un(v.func).split(".")[-1] == "Sequential":
                    seq[k] = self.layer(v, V, [])
                    if seq[k] and not any((n.get("ml") or {}).get("kind") == "input" for n in self.f.d["nodes"]):
                        self.ahead()
                elif isinstance(v, ast.Call) and un(v.func).split(".")[-1] == "Model":
                    outs = [q.value for q in v.keywords if q.arg == "outputs"] or v.args[1:2]
                    r = self.all(*[self.see(o, env, {}, V) for o in outs])
                    if r:
                        seq[k] = self.box("output", "Output", "", r)
                else:
                    r = self.see(v, env, {}, V)
                    env[k] = r
                    if not r:
                        V[k] = v
            elif isinstance(s, ast.Expr) and isinstance(s.value, ast.Call) and isinstance(s.value.func, ast.Attribute) and s.value.func.attr == "add" and un(s.value.func.value) in seq and s.value.args:
                k = un(s.value.func.value)
                seq[k] = self.layer(s.value.args[0], V, seq[k])
                if len(self.f.d["nodes"]) == 1:
                    self.ahead()
            elif isinstance(s, ast.For):
                k = next((q for q in seq if f"{q}.add(" in un(s)), None)
                for q in s.body:
                    if k and isinstance(q, ast.Expr) and isinstance(q.value, ast.Call) and q.value.args:
                        seq[k] = self.layer(q.value.args[0], V, seq[k])

    def ahead(self):
        first = self.f.d["nodes"][0]
        if (first.get("ml") or {}).get("kind") != "input":
            n = {"id": "in", "text": "Input", "ml": {"kind": "input", "params": ""}}
            self.f.d["nodes"].insert(0, n)
            self.f.d["links"].insert(0, {"a": "in", "b": first["id"], "text": "", "line": "", "head": "arrow", "tail": ""})


# ======================= Java, C, C++, C#, JavaScript, TypeScript =======================
TOKEN = re.compile(r"""(?P<skip>\s+|//[^\n]*|/\*[\s\S]*?\*/)|(?P<str>R"\((?:[\s\S]*?)\)"|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(?P<pre>\#[^\n]*(?:\\\n[^\n]*)*)|(?P<word>[^\W\d][\w$]*|\$[\w$]*|@\w+)|(?P<num>\d[\w.]*)|(?P<op>=>|->|::|\+\+|--|<<=|>>=|&&|\|\||[=!<>+\-*/%&|^]=|<<|[{}()\[\];:,.<>=+\-*/%!&|^~?@\\])|(?P<other>.)""", re.X)
WORDS = {"if", "for", "while", "do", "switch", "return", "try", "catch", "else", "throw", "new", "delete", "sizeof", "case", "default", "using", "namespace", "finally", "synchronized", "lock", "await", "typeof", "in", "of"}
MOD = {"public", "private", "protected", "static", "final", "abstract", "virtual", "override", "const", "constexpr", "inline", "explicit", "friend", "synchronized", "native", "transient", "volatile", "readonly", "sealed", "async", "internal", "partial", "extern", "mutable", "unsigned", "signed", "export", "default", "declare", "strictfp", "open", "required", "get", "set", "noexcept"}


class Braces:
    def __init__(self, files, lang):
        self.lang, self.T = lang, []
        for f in files:
            for m in TOKEN.finditer(f["text"]):
                if m.lastgroup not in ("skip", "pre", "other"):
                    self.T.append((m.group(), m.lastgroup))
            self.T.append((";", "op"))
        self.pair = {}
        st = []
        for i, (t, k) in enumerate(self.T):
            if k == "op":
                if t in "({[":
                    st.append(i)
                elif t in ")}]":
                    while st and {"(": ")", "{": "}", "[": "]"}[self.T[st[-1]][0]] != t:
                        st.pop()
                    if st:
                        a = st.pop()
                        self.pair[a], self.pair[i] = i, a
        self.found, self.funcs = {}, {}
        self.scan(0, len(self.T), None)

    def text(self, a, b):
        """Words as they were, with the spaces a person would write."""
        out = ""
        prev = ""
        for i in range(a, min(b, len(self.T))):
            t, k = self.T[i]
            tight = not out or prev in ("(", "[", ".", "::", "->", "!", "~", "@") or t in (")", "]", ",", ";", ".", "::", "->", "++", "--") or t in "([" and (prev and (prev[-1].isalnum() or prev[-1] in "_$])>")) and prev not in WORDS and not (t == "(" and prev in ("=", "return")) or prev in ("++", "--") or t == ":" and self.lang != "java" or prev in ("-", "*", "&", "+") and i >= a + 2 and self.T[i - 2][0] in ("(", ",", "=", "return", "[", "==", "<", ">", "&&", "||") or i == a + 1 and prev in ("-", "*", "&")
            if t == ">" and prev == ">" and not self.angle(i):
                tight = True
            elif t in ("<", ">") and self.angle(i):
                tight = True
            elif prev in ("<",) and self.angle(i - 1):
                tight = True
            out += t if tight else " " + t
            prev = t
        return out.strip()

    def angle(self, i):
        """Is this < or > part of a type such as List<Item>?"""
        if self.T[i][0] == "<":
            j, d = i, 0
            if not i or self.T[i - 1][1] != "word":
                return False
            while j < min(len(self.T), i + 24):
                t, k = self.T[j]
                d += (t == "<") - (t == ">")
                if not d:
                    n = self.T[j + 1] if j + 1 < len(self.T) else ("", "")
                    return n[1] == "word" or n[0] in ("(", ")", ",", "{", ">", "::", "[", "&", "*", ";", "=", ".")
                if k not in ("word",) and t not in "<>,?[].&*::" and k != "num":
                    return False
                j += 1
            return False
        j, d = i, 0
        while j >= max(0, i - 24):
            d += (self.T[j][0] == ">") - (self.T[j][0] == "<")
            if not d:
                return self.angle(j)
            j -= 1
        return False

    # ---------- classes and functions ----------
    def scan(self, a, b, owner):
        """The members between a and b."""
        i, start, seen = a, a, {"java": "", "cpp": "-", "cs": "-"}.get(self.lang, "+")
        if owner and owner["note"] in ("interface", "struct"):
            seen = "+"
        while i < b:
            t, k = self.T[i]
            if t == ";":
                self.member(start, i, None, owner, seen)
                i += 1
                start = i
            elif t in ("(", "["):
                i = self.pair.get(i, i) + 1
            elif t == ":" and owner and self.lang == "cpp" and self.T[i - 1][0] in ("public", "private", "protected") and i - start == 1:
                seen = {"public": "+", "private": "-", "protected": "#"}[self.T[i - 1][0]]
                i += 1
                start = i
            elif t == "{":
                e = self.pair.get(i, b)
                if self.T[start][0] == "namespace" or [x[0] for x in self.T[start:i]][:1] == ["extern"] or start == i:
                    self.scan(i + 1, e, owner)
                    i = e + 1
                    start = i
                    continue
                more = self.member(start, i, e, owner, seen)
                i = e + 1
                if more and i < b and self.T[i][0] == ";":
                    i += 1
                elif not more and i < b and self.T[i][0] not in (";",) and "=" in [x[0] for x in self.T[start:e]]:
                    continue
                start = i
            elif t == "}":
                i += 1
                start = i
            else:
                i += 1

    def member(self, a, i, body, owner, seen):
        W = [x[0] for x in self.T[a:i]]
        while W and W[0].startswith("@") and len(W[0]) > 1:            # @Override, @GetMapping("/x")
            n = 1
            if len(W) > 1 and W[1] == "(":
                n = self.pair.get(a + 1, a + 1) - a + 1
            W, a = W[n:], a + n
        while self.lang == "cs" and W[:1] == ["["]:                    # [Test]
            n = self.pair.get(a, a) - a + 1
            W, a = W[n:], a + n
        if self.lang in ("js", "cs", "java") and body is not None:     # what stands before it without a semicolon
            j = next((j for j, w in enumerate(W) if w in ("class", "interface", "enum", "record") and W[j - 1:j] not in (["<"], [","], [":"], ["."], ["="]) and j + 1 < len(W) and re.match(r"\w", W[j + 1]) and "(" not in W[max(0, j - 2):j]), 0)
            if j and not any(w in ("(", "function", "=>") for w in W[:j]):
                while j and W[j - 1] in MOD:
                    j -= 1
                W, a = W[j:], a + j
        if self.lang == "cpp" and W[:1] == ["template"]:
            n, d = 1, 0
            for n in range(1, len(W)):
                d += (W[n] == "<") - (W[n] == ">")
                if not d:
                    break
            W, a = W[n + 1:], a + n + 1
        if not W:
            return True
        what = next((j for j, w in enumerate(W[:7]) if w in ("class", "interface", "enum", "struct", "record", "union")), None)
        if what is not None and all(w in MOD or w == "typedef" for w in W[:what]) and body is not None and len(W) > what + 1:
            kind = W[what]
            j = what + 1
            if W[j] in ("class", "struct") and len(W) > j + 1:
                j += 1
            name, rest = W[j], W[j + 1:]
            depth, base, cur, mode, gen = 0, [], "", None, []
            for w in rest:
                if w == "<":
                    depth += 1
                    continue
                if w == ">":
                    depth -= 1
                    continue
                if depth:
                    if mode is None:
                        gen.append(w)
                    continue
                if w in ("extends", "implements", ":"):
                    if cur:
                        base.append(cur)
                    mode, cur = w, ""
                    continue
                if w in (",", "public", "private", "protected", "virtual", "(", ")", "final"):
                    if cur:
                        base.append(cur)
                    cur = ""
                    continue
                if mode:
                    cur = w if w in ("::", ".") or not cur or cur[-1] not in ":." else cur + w
                    cur = w if w not in ("::", ".") else cur
            if cur:
                base.append(cur)
            note = {"interface": "interface", "enum": "enum", "record": "record", "struct": "struct" if self.lang == "c" else None}.get(kind) or ("abstract" if "abstract" in W[:what] else None)
            c = {"name": name + (f"<{''.join(gen)}>" if gen else ""), "bases": base, "at": {}, "rows": [], "note": note, "op": []}
            self.found[name] = c
            if kind == "record" and "(" in W:
                p = a + W.index("(")
                for t, n in self.params(p + 1, self.pair.get(p, p + 1)):
                    c["at"][n] = t
                    c["rows"].append({"sign": "", "text": f"- {n} : {short(t, 28)}"})
            if kind == "enum":
                j, first = a + (i - a) + 1, True
                while j < body and self.T[j][0] != ";":
                    if self.T[j][1] == "word" and first:
                        c["rows"].append({"sign": "", "text": self.T[j][0]})
                        first = False
                    if self.T[j][0] == ",":
                        first = True
                    j = self.pair.get(j, j) + 1 if self.T[j][0] in "({[" else j + 1
                if j < body:
                    self.scan(j + 1, body, c)
            else:
                self.scan(i + 1, body, c)
            c["rows"] += c.pop("op")
            return True
        if W[0] in WORDS or W[0] in ("package", "import", "typedef", "friend", "using", "export") and body is None:
            return True
        js = self.lang == "js"
        mods = []
        while W and (W[0] in MOD and not (js and len(W) > 1 and W[1] in ("(", "=", ":") and W[0] not in ("static", "async", "private", "public", "readonly", "protected"))):
            mods.append(W.pop(0))
            a += 1
        if js and W[:1] and W[0] in ("function", "const", "let", "var"):
            if W[0] == "function" and body is not None and len(W) > 1:
                self.funcs[W[1] if W[1] != "*" else W[2]] = (a + 2, a + W.index("("), i + 1, body)
            elif len(W) > 1 and ("=>" in W or "function" in W) and body is not None:
                p = a + W.index("(") if "(" in W else None
                self.funcs[W[1]] = (a, p, i + 1, body)
            return True
        if not W:
            return True
        s = {"public": "+", "private": "-", "protected": "#", "internal": "~"}
        sign = next((s[m] for m in mods if m in s), seen or ("+" if owner and owner["note"] == "interface" else "~" if self.lang == "java" else "+"))
        depth = 0
        p = None
        for j, w in enumerate(W):                                   # the bracket of the parameters
            if w == "<" and self.angle(a + j):
                depth += 1
            elif w == ">" and depth:
                depth -= 1
            elif not depth and w == "(":
                p = j
                break
            elif w == "=":
                break
        if p is not None and p and (self.T[a + p - 1][1] == "word" or W[p - 1] in "=<>+-*/[]" and "operator" in W):
            name = W[p - 1]
            if name in WORDS:
                return True
            tilde = p > 1 and W[p - 2] == "~"
            q = p - 1 - tilde
            cls = None
            if q > 1 and W[q - 1] == "::":                              # void Account::deposit(double a) { … }
                cls, q = W[q - 2], q - 2
            ret = self.text(a, a + q)
            end = self.pair.get(a + p, i)
            if js and end + 1 < i and self.T[end + 1][0] == ":":
                ret = self.text(end + 2, i)
            args = self.params(a + p + 1, end)
            if owner is None and body is None:
                return True
            if owner is not None:
                own = name == owner["name"].split("<")[0] or name == "constructor"
                if js and name == "constructor":
                    for m, t, n in self.promoted(a + p + 1, end):
                        owner["at"][n] = t
                        owner["rows"].append({"sign": "", "text": f"{m} {n}" + (f" : {short(t, 28)}" if t else "")})
                    if body is not None:
                        self.fields(i + 1, body, owner)
                label = ("~" if tilde else "") + (owner["name"].split("<")[0] if own else name)
                owner["op"].append({"sign": "", "text": f"{sign} {label}({short(', '.join(f'{n} : {t}' if t and n else n or t for t, n in args), 46)})" + (f" : {short(ret, 26)}" if ret and not own and ret not in ("void", "function", "async") else "")})
                if owner["note"] is None and self.lang == "cpp" and [x[0] for x in self.T[i - 2:i]] == ["=", "0"]:
                    owner["note"] = "abstract"
            if body is not None and not tilde:
                self.funcs[f"{owner['name'].split('<')[0]}.{name}" if owner else f"{cls}.{name}" if cls else name] = (a, a + p, i + 1, body)
            return True
        if owner is None:
            return True
        cut = W.index("=") if "=" in W else W.index("{") if "{" in W else len(W)
        D = W[:cut]
        if js:
            if ":" in D:
                n, t = D[0], self.text(a + D.index(":") + 1, a + cut)
            else:
                n, t = D[0], self.guess(W[cut + 1:cut + 3])
            if n.isidentifier() or n.startswith("$"):
                if "=>" in W and body is not None:
                    owner["op"].append({"sign": "", "text": f"{sign} {n}()"})
                else:
                    owner["at"][n] = t
                    owner["rows"].append({"sign": "", "text": f"{sign} {n.rstrip('?')}" + (f" : {short(t, 28)}" if t else "")})
            return True
        N, cur, depth = [], [], 0                                    # int a, b[10], *c;
        for j, w in enumerate(D):
            depth += (w in "<([") - (w in ">)]")
            if w == "," and not depth:
                N.append(cur)
                cur = []
            else:
                cur.append((w, a + j))
        N.append(cur)
        first = [w for w, _ in N[0]]
        arr = first[first.index("["):] if "[" in first and first.index("[") > 1 else []
        core = first[:len(first) - len(arr)]
        if len(core) < 2 or not re.fullmatch(r"[^\W\d][\w$]*", core[-1]):
            return True
        t = re.sub(r"\s+(?=[*&])", "", self.text(a, a + len(core) - 1)) + "".join(arr)
        for k, c in enumerate(N):
            w = [x for x, _ in c]
            n = core[-1] if not k else next((x for x in w if re.fullmatch(r"[^\W\d][\w$]*", x)), None)
            if n:
                t2 = t if not k else re.sub(r"(\[.*\]|[*&])$", "", t) + "".join(x for x in w[:w.index(n)] if x in "*&") + "".join(w[w.index(n) + 1:] if "[" in w else [])
                owner["at"][n] = t2
                owner["rows"].append({"sign": "", "text": f"{sign} {n} : {short(t2, 30)}"})
        if self.lang == "cs" and body is not None:
            return False
        return True

    @staticmethod
    def guess(w):
        return "string" if w and w[0][:1] in "\"'`" else "number" if w and w[0][:1].isdigit() else w[1] if len(w) > 1 and w[0] == "new" else "boolean" if w and w[0] in ("true", "false") else "Array" if w and w[0] == "[" else ""

    def promoted(self, a, b):
        i, start = a, a
        while i <= b:
            if i == b or self.T[i][0] == ",":
                W = [x[0] for x in self.T[start:i]]
                if W and W[0] in ("private", "public", "protected", "readonly"):
                    m = {"private": "-", "protected": "#"}.get(W[0], "+")
                    while W and W[0] in MOD:
                        W.pop(0)
                    if W:
                        yield m, self.text(i - len(W) + W.index(":") + 1, i) if ":" in W else "", W[0]
                start = i + 1
            i = self.pair.get(i, i) + 1 if i < b and self.T[i][0] in "([{<" and i in self.pair else i + 1

    def fields(self, a, b, owner):
        for i in range(a, b - 3):
            if self.T[i][0] == "this" and self.T[i + 1][0] == "." and self.T[i + 3][0] == "=" and self.T[i + 2][0] not in owner["at"]:
                n = self.T[i + 2][0]
                t = self.guess([self.T[i + 4][0], self.T[i + 5][0]] if i + 5 < len(self.T) else [])
                owner["at"][n] = t
                owner["rows"].append({"sign": "", "text": f"{'-' if n.startswith('_') else '+'} {n}" + (f" : {t}" if t else "")})

    def params(self, a, b):
        out, i, start, depth = [], a, a, 0
        while i <= b and i <= len(self.T):
            t = self.T[i][0] if i < b else ","
            if t == "<" and i < b and self.angle(i):
                depth += 1
            elif t == ">" and depth:
                depth -= 1
            if i == b or t == "," and not depth:
                W = [x[0] for x in self.T[start:i]]
                cut = W.index("=") if "=" in W else len(W)
                W = W[:cut]
                if W and W != ["void"]:
                    if self.lang == "js":
                        W0 = [w for w in W if w not in MOD]
                        out.append((self.text(start + W.index(":") + 1, start + cut) if ":" in W else "", W0[0] if W0[0] != "." else "..." + W0[-1]))
                    else:
                        arr = W[W.index("["):] if "[" in W else []
                        core = W[:len(W) - len(arr)]
                        out.append((re.sub(r"\s+(?=[*&])", "", re.sub(r"^(final|const) (?=\w+$)", "", self.text(start, start + len(core) - 1))) + "".join(arr), core[-1]) if len(core) > 1 and re.fullmatch(r"\w+", core[-1]) else (self.text(start, start + len(W)), ""))
                start = i + 1
            i = self.pair.get(i, i) + 1 if i < b and self.T[i][0] in ("(", "[", "{") else i + 1
        return out

    # ---------- the way through a function ----------
    def block(self, i, b):
        """One statement, or a block. → steps, where it ends"""
        if i >= b:
            return [], b
        if self.T[i][0] == "{":
            e = self.pair.get(i, b)
            return self.steps(i + 1, min(e, b)), min(e, b) + 1
        return self.one(i, b)

    def steps(self, a, b):
        out, i = [], a
        while i < b:
            s, j = self.block(i, b)
            out += s
            i = max(j, i + 1)
        return out

    def until(self, i, b):
        while i < b and self.T[i][0] != ";":
            i = self.pair.get(i, i) + 1 if self.T[i][0] in "({[" else i + 1
        return min(i, b)

    def one(self, i, b):
        t = self.T[i][0]
        if t == ";":
            return [], i + 1
        paren = lambda k: (k, self.pair.get(k, b)) if k < b and self.T[k][0] == "(" else (k, k)
        if t == "if":
            k = i + 1
            if k < b and self.T[k][0] == "constexpr":
                k += 1
            p, q = paren(k)
            yes, j = self.block(q + 1, b)
            no = []
            if j < b and self.T[j][0] == "else":
                no, j = self.block(j + 1, b)
            return [("if", self.text(p + 1, q), yes, no)], j
        if t in ("while",):
            p, q = paren(i + 1)
            body, j = self.block(q + 1, b)
            c = self.text(p + 1, q)
            return [("loop", "" if c in ("true", "1") else c, body, "")], j
        if t == "for":
            k = i + 1 + (self.T[i + 1][0] == "await")
            p, q = paren(k)
            cut, x = [], p + 1
            while x < q:
                if self.T[x][0] == ";":
                    cut.append(x)
                x = self.pair.get(x, x) + 1 if self.T[x][0] in "({[" else x + 1
            body, j = self.block(q + 1, b)
            if len(cut) == 2:
                first, ask, step = self.text(p + 1, cut[0]), self.text(cut[0] + 1, cut[1]), self.text(cut[1] + 1, q)
                return ([("do", first)] if first else []) + [("loop", ask, body, step)], j
            return [("loop", "for " + self.text(p + 1, q), body, "")], j
        if t == "do":
            body, j = self.block(i + 1, b)
            if j < b and self.T[j][0] == "while":
                p, q = paren(j + 1)
                return [("until", body, self.text(p + 1, q))], self.until(q, b) + 1
            return body, j
        if t == "switch":
            p, q = paren(i + 1)
            o = q + 1
            e = self.pair.get(o, b) if o < b and self.T[o][0] == "{" else o
            cases, x, name, start = [], o + 1, None, None
            while x < e:
                w = self.T[x][0]
                if w in ("case", "default"):
                    if name is not None:
                        cases.append((name, self.steps(start, x)))
                    y = x + 1
                    while y < e and self.T[y][0] not in (":", "->", "=>"):
                        y = self.pair.get(y, y) + 1 if self.T[y][0] in "([{" else y + 1
                    name, start = "*" if w == "default" else self.text(x + 1, y), y + 1
                    if y < e and self.T[y][0] in ("->", "=>"):
                        s, z = self.block(start, e)
                        cases.append((name, s + [("break",)]))
                        name, x = None, z
                        continue
                    x = y + 1
                else:
                    x = self.pair.get(x, x) + 1 if w in "({[" else x + 1
            if name is not None:
                cases.append((name, self.steps(start, e)))
            return [("switch", self.text(p + 1, q), cases)], e + 1
        if t == "try":
            k = i + 1
            if k < b and self.T[k][0] == "(":
                k = self.pair.get(k, k) + 1
            body, j = self.block(k, b)
            H, end = [], []
            while j < b and self.T[j][0] in ("catch", "finally"):
                if self.T[j][0] == "catch":
                    p, q = paren(j + 1)
                    h, j = self.block(q + 1 if q > p else j + 1, b)
                    H.append((self.text(p + 1, q) if q > p else "", h))
                else:
                    end, j = self.block(j + 1, b)
            return [("try", body, H, end)], j
        e = self.until(i, b)
        if t == "return":
            return [("return", "return " + self.text(i + 1, e) if e > i + 1 else "")], e + 1
        if t == "throw":
            return [("return", self.text(i, e))], e + 1
        if t in ("break", "continue"):
            return [(t,)], e + 1
        s = self.text(i, e)
        io = re.search(r"\b(cout|cin|cerr|printf|scanf|puts|gets|getline|console\.log|alert|prompt|System\.(out|in|err)|Console\.|scanner\.next|sc\.next|fopen|readLine)\b", s, re.I)
        return [("io" if io else "do", s)], e + 1

    def figure(self, want, say):
        if want == "class":
            f, N = Fig("class", "", "TD"), {}
            for k, c in self.found.items():
                n = f.node(c["name"], rows=c["rows"], note=c["note"])
                N[k] = Python.few(f, n), c["bases"], c["at"]
            others(f, N)
            return f.d
        if want == "calls":
            f, N, G = Fig("flow", "", "LR"), {}, {}
            for q in self.funcs:
                c = q.split(".")[0] if "." in q else None
                if c and c not in G:
                    G[c] = f.group(c)
                N[q] = f.node(q.split(".")[-1] + "()", group=G[c]["id"] if c else None)
            last = {}
            for q in self.funcs:
                last.setdefault(q.split(".")[-1], []).append(q)
            for q, (_, _, a, b) in self.funcs.items():
                for i in range(a, b - 1):
                    t = self.T[i][0]
                    if self.T[i + 1][0] == "(" and t in last:
                        own = q.split(".")[0] + "." + t if "." in q else None
                        to = own if own in N and self.T[i - 1][0] not in (".", "->") else last[t][0] if len(last[t]) == 1 else None
                        if to and to != q:
                            f.link(N[q], N[to])
            used = {x["a"] for x in f.d["links"]} | {x["b"] for x in f.d["links"]}
            if used:
                f.d["nodes"] = [n for n in f.d["nodes"] if n["id"] in used]
                f.d["groups"] = [g for g in f.d["groups"] if any(n.get("group") == g["id"] for n in f.d["nodes"])]
            return f.d
        name = want[5:]
        if name:
            a, p, i, e = self.funcs[name]
            args = ", ".join(n or t for t, n in self.params(p + 1, self.pair.get(p, p + 1))) if p else ""
            return Way("", say).draw(f"{name.split('.')[-1]}({short(args, 40)})", self.steps(i, e))
        return Way("", say).draw(SAY.get(say, SAY["en"])[2], self.steps(0, len(self.T)))

    def about(self):
        kinds = []
        if self.found:
            kinds.append({"id": "class", "name": "Classes"})
        size = {q: sum(self.T[i][0] in ("if", "for", "while", "switch", "do", "try") for i in range(a, b)) for q, (_, _, a, b) in self.funcs.items()}
        for q in sorted(self.funcs, key=lambda q: (-(q.split(".")[-1] == "main" and size[q] > 0), -size[q]))[:60]:
            kinds.append({"id": "flow:" + q, "name": f"Steps of {q}()"})
        if not self.funcs and not self.found:
            kinds.append({"id": "flow:", "name": "Step by step"})
        if len(self.funcs) > 1:
            kinds.append({"id": "calls", "name": "Who calls whom"})
        if len(self.found) < 2 and self.funcs and kinds and kinds[0]["id"] == "class" and max(size.values(), default=0) > 1:
            kinds.append(kinds.pop(0))
        return kinds


# ======================= SQL =======================
class Sql:
    def __init__(self, files):
        t = "\n".join(f["text"] for f in files)
        t = re.sub(r"--[^\n]*|/\*[\s\S]*?\*/", " ", t)
        self.tables, self.keys = {}, []
        name = lambda s: re.sub(r'["`\[\]]', "", s).split(".")[-1].strip()
        for m in re.finditer(r"(?i)\bcreate\s+(?:global\s+|local\s+)?(?:temp(?:orary)?\s+|unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?([\w.\"`\[\] ]+?)\s*\(", t):
            i, d, q = m.end(), 1, None
            while i < len(t) and d:
                c = t[i]
                if q:
                    q = None if c == q else q
                elif c in "'\"`":
                    q = c
                else:
                    d += (c == "(") - (c == ")")
                i += 1
            T, cols = name(m[1]), {}
            for p in self.cut(t[m.end():i - 1]):
                p = re.sub(r"\s+", " ", p).strip()
                k = re.match(r"(?i)(?:constraint\s+\S+\s+)?primary\s+key\s*(?:clustered\s*)?\(([^)]*)\)", p)
                if k:
                    for c in k[1].split(","):
                        if name(c) in cols:
                            cols[name(c)]["sign"] = "key"
                    continue
                k = re.match(r"(?i)(?:constraint\s+\S+\s+)?foreign\s+key\s*(?:\S+\s*)?\(([^)]*)\)\s*references\s+([\w.\"`\[\]]+)", p)
                if k:
                    self.keys.append((T, [name(c) for c in k[1].split(",")], name(k[2])))
                    continue
                if re.match(r"(?i)(constraint|unique|check|index|key|exclude|like|period|fulltext|spatial)\b(?!\s+(int|varchar|text|char))", p):
                    continue
                k = re.match(r"(\"[^\"]+\"|`[^`]+`|\[[^\]]+\]|\S+)\s*([\w ]*?(?:\([^)]*\))?(?:\s*\[\])?)(?=\s+(?:not|null|primary|unique|default|references|check|constraint|collate|generated|auto_increment|autoincrement|identity|comment|on|as|character set)\b|$|\s*,)", p, re.I)
                if not k:
                    k = re.match(r"(\S+)\s*(.*)", p)
                col, typ = name(k[1]), short(re.sub(r"\s+", " ", k[2]).strip().lower(), 24)
                cols[col] = {"sign": "key" if re.search(r"(?i)\bprimary\s+key\b", p) else "", "text": f"{col} {typ}".strip(), "one": bool(re.search(r"(?i)\bunique\b", p))}
                r = re.search(r"(?i)\breferences\s+([\w.\"`\[\]]+)", p)
                if r:
                    self.keys.append((T, [col], name(r[1])))
            self.tables[T] = cols
        for m in re.finditer(r"(?i)\balter\s+table\s+(?:only\s+)?([\w.\"`\[\]]+)\s+add\s+(?:constraint\s+\S+\s+)?foreign\s+key\s*\(([^)]*)\)\s*references\s+([\w.\"`\[\]]+)", t):
            self.keys.append((name(m[1]), [name(c) for c in m[2].split(",")], name(m[3])))
        if not self.tables:
            raise ValueError("No CREATE TABLE was found in this SQL.")

    @staticmethod
    def cut(s):
        out, d, a, q = [], 0, 0, None
        for i, c in enumerate(s):
            if q:
                q = None if c == q else q
            elif c in "'\"`":
                q = c
            elif c == "(":
                d += 1
            elif c == ")":
                d -= 1
            elif c == "," and not d:
                out.append(s[a:i])
                a = i + 1
        return [x for x in [*out, s[a:]] if x.strip()]

    def about(self):
        return [{"id": "data", "name": "Tables"}]

    def figure(self, want, say):
        f, N = Fig("data", "", "TD"), {}
        low = {k.lower(): k for k in self.tables}
        for t, cols in self.tables.items():
            for a, c, b in self.keys:
                if a.lower() == t.lower():
                    for x in c:
                        if x in cols and cols[x]["sign"] != "key":
                            cols[x]["sign"] = "to"
            rows = [{"sign": c["sign"], "text": c["text"]} for c in cols.values()]
            if len(rows) > 18:
                rows = rows[:17] + [{"sign": "", "text": f"… {len(rows) - 17} more"}]
                f.note("Long tables are shortened")
            N[t] = f.node(t, rows=rows)
        for a, c, b in self.keys:
            A, B = N.get(low.get(a.lower())), N.get(low.get(b.lower()))
            if A and B:
                cols = self.tables[low[a.lower()]]
                one = len(c) == 1 and c[0] in cols and (cols[c[0]]["one"] or cols[c[0]]["sign"] == "key" and sum(x["sign"] == "key" for x in cols.values()) == 1)
                f.link(A, B, "", "", "one", "one" if one else "many")
        return f.d


# ======================= JSON =======================
class Json:
    def __init__(self, files):
        self.d = json.loads(files[0]["text"])
        self.name = files[0]["name"]

    def about(self):
        return [{"id": "tree", "name": "Its structure"}]

    def figure(self, want, say):
        f = Fig("mind", "", None)

        def go(v, name, up, depth):
            if len(f.d["nodes"]) > 160:
                f.note("Only the first part is drawn")
                return
            t = name if isinstance(v, (dict, list)) and v else f"{name}: {short(json.dumps(v, ensure_ascii=False), 30)}"
            if isinstance(v, list) and v:
                t += f" [{len(v)}]"
            n = f.node(t, parent=up["id"] if up else None)
            if up:
                f.link(up, n, head="none")
            if depth < 6:
                for k, x in (v.items() if isinstance(v, dict) else [("", v[0])] if isinstance(v, list) and v and isinstance(v[0], (dict, list)) else []):
                    if isinstance(v, list) and isinstance(x, dict):
                        for a, b in x.items():
                            go(b, a, n, depth + 1)
                    else:
                        go(x, k or "…", n, depth + 1)
        go(self.d, (self.name.rsplit(".", 1)[0] if self.name else "") or "data", None, 0)
        return f.d


# ======================= which language =======================
EXT = {"py": "python", "ipynb": "notebook", "java": "java", "c": "c", "h": "cpp", "cpp": "cpp", "cc": "cpp", "cxx": "cpp", "hpp": "cpp", "cs": "cs", "js": "js", "jsx": "js", "mjs": "js", "ts": "js", "tsx": "js", "sql": "sql", "json": "json"}
SHOW = {"python": "Python", "java": "Java", "c": "C", "cpp": "C++", "cs": "C#", "js": "JavaScript or TypeScript", "sql": "SQL", "json": "JSON"}


def guess(t):
    s = re.sub(r"//[^\n]*|/\*[\s\S]*?\*/", "", t)
    if re.search(r"(?i)\bcreate\s+(\w+\s+)?table\b", t):
        return "sql"
    if t.lstrip()[:1] in "{[" and t.rstrip()[-1:] in "}]":
        try:
            json.loads(t)
            return "json"
        except ValueError:
            pass
    p = {"python": len(re.findall(r"(?m)^\s*(def |class \w+.*:\s*$|import \w|from \w[\w.]* import|elif |for .+ in .+:\s*$|if .+:\s*$|while .+:\s*$|print\()", t)) * 2,
         "java": len(re.findall(r"\b(public class|System\.out|import java|extends|implements|String\[\]|@Override|private \w+ \w+;|final \w+)", s)) * 2 + len(re.findall(r"\bString\b", s)),
         "cpp": len(re.findall(r"#include|\bstd::|\bcout\b|\bcin\b|::|\btemplate\s*<|\bnamespace\b|\bvirtual\b|(?m:^\s*(public|private|protected):)|\bnullptr\b", t)) * 2,
         "c": len(re.findall(r"\bprintf\(|\bscanf\(|\bmalloc\(|\bstruct \w+ \*|#include <std\w+\.h>|\bchar \*", t)) * 2,
         "cs": len(re.findall(r"\busing System|\bConsole\.|\{\s*get;|\bnamespace \w+[\w.]*\s*[;{]|\bstring\b|\bvar \w+ = new", s)) * 2,
         "js": len(re.findall(r"\bfunction\b|=>|\bconst \w+ =|\blet \w+|\bconsole\.log|===|\bconstructor\(|: (string|number|boolean)\b|\bexport \w+", s)) * 2}
    best = max(p, key=p.get)
    if best == "c" and p["cpp"] >= p["c"] and re.search(r"\bcout\b|::|\bclass\b", s):
        best = "cpp"
    if best == "cpp" and not re.search(r"::|\bcout\b|\bcin\b|\bclass\b|\btemplate\b|\bvirtual\b|\bnullptr\b", s):
        best = "c"
    if p[best]:
        return best
    try:
        ast.parse(t)
        return "python"
    except SyntaxError:
        return "c" if re.search(r"[;{}]", s) else None


def read(files, want=None, say="en"):
    """files: [{name, text}] → {lang, name, kinds: [{id, name}], figure}"""
    F = [{"name": str(f.get("name") or "")[:200], "text": str(f.get("text") or "").replace("\ufeff", "").replace("\r\n", "\n")} for f in files][:200]
    F = [f for f in F if f["text"].strip()]
    if not F:
        raise ValueError("There is no code yet.")
    if sum(len(f["text"]) for f in F) > 3_000_000:
        raise ValueError("This is too much code for one figure. Take fewer files.")
    for f in F:
        if f["name"].endswith(".ipynb") or f["text"].lstrip().startswith("{") and '"cells"' in f["text"][:3000] and '"cell_type"' in f["text"]:
            try:
                f["text"] = "\n\n".join("".join(c["source"]) if isinstance(c["source"], list) else c["source"] for c in json.loads(f["text"])["cells"] if c.get("cell_type") == "code")
                f["name"] = "notebook.py"
            except (ValueError, KeyError, TypeError):
                raise ValueError("This notebook cannot be read.") from None
    L = [EXT.get(f["name"].rsplit(".", 1)[-1].lower()) if "." in f["name"] else None for f in F]
    lang = next((x for x in L if x), None) or guess("\n".join(f["text"] for f in F))
    if lang == "notebook":
        lang = "python"
    if any(x and x != lang for x in L):
        keep = max(set(x for x in L if x), key=L.count)
        lang = "cpp" if {"cpp", "c"} >= {x for x in L if x} else keep
        F = [f for f, x in zip(F, L) if x in (lang, None) or lang == "cpp" and x == "c"]
    if not lang:
        raise ValueError("The language of this code was not recognised. Python, Java, C, C++, C#, JavaScript, TypeScript and SQL can be read.")
    try:
        r = {"python": Python, "sql": Sql, "json": Json}[lang](F) if lang in ("python", "sql", "json") else Braces(F, lang)
        kinds = r.about()
        if not kinds:
            raise ValueError("Nothing in this code can be drawn.")
        w = want if any(k["id"] == want for k in kinds) else kinds[0]["id"]
        d = r.figure(w, say)
    except RecursionError:
        raise ValueError("This code is nested too deeply to be drawn.") from None
    if not d["nodes"]:
        raise ValueError("Nothing in this code can be drawn.")
    return {"lang": lang, "name": SHOW[lang], "kinds": kinds, "kind": w, "figure": d}
