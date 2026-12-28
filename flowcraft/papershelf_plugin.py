"""FlowCraft projects as books of Papershelf: the drawing, its words and its tables. This file is only read by Papershelf, from the "plugins" folder of the library."""
import base64
import io
import json
import re

NAME = "FlowCraft"
VERSION = "2"
ENDS = (".flowcraft",)
KIND = {"pro": "Diagram", "poster": "Poster", "proto": "App prototype", "schema": "Database schema", "data": "Dataset", "photo": "Picture"}


def _words(t):
    t = re.sub(r"<[^>]+>", " ", str(t or ""))
    return re.sub(r"[ \t]+", " ", t).strip()


def _texts(x, into):
    """Every text a person wrote, in the order of the drawing. Pictures, colours and code names are passed over."""
    if isinstance(x, dict):
        for k, v in x.items():
            if isinstance(v, str) and k in ("text", "label", "html", "title", "caption", "placeholder", "note") or k == "name" and isinstance(v, str) and "comps" in x:
                if (w := _words(v)) and not w.startswith("data:") and w not in into:
                    into.append(w)
            elif isinstance(v, (dict, list)):
                _texts(v, into)
    elif isinstance(x, list):
        for v in x:
            _texts(v, into)


def _tables(x, into):
    if isinstance(x, dict):
        d = x.get("data")
        if x.get("t") == "table" and isinstance(d, list) and d and all(isinstance(r, list) for r in d):
            into.append(d)
        for v in x.values():
            _tables(v, into)
    elif isinstance(x, list):
        for v in x:
            _tables(v, into)


def read(path, sheet):
    d = json.loads(path.read_text(encoding="utf-8"))
    meta, data = d["meta"], d["data"]
    kind, title = KIND.get(meta.get("tool"), "Diagram"), str(meta.get("title") or path.stem)
    try:                                        # the name of the project, without the ending of the file
        from papershelf.press import S, Paragraph, rich
        sheet.title, sheet.flow[0] = title, Paragraph(rich(title, "Body-Bold"), S["title"])
    except (ImportError, AttributeError, KeyError):
        pass
    if d.get("preview"):
        from PIL import Image
        im = Image.open(io.BytesIO(base64.b64decode(d["preview"])))
        im.load()
        sheet.picture(im, title)
    facts = [f"Made with FlowCraft {str(meta.get('tool')).capitalize()}", f"Changed on {str(meta.get('updated_at'))[:10]}"]
    if meta.get("tool") == "schema":
        tables = data.get("tables") or []
        name = {t.get("id"): t for t in tables}
        for t in tables:
            sheet.h(_words(t.get("name")) or "table")
            sheet.table([["Column", "Type", "Rules"]] + [[f.get("n"), f.get("t"), ", ".join(w for k, w in (("pk", "primary key"), ("fk", "foreign key"), ("nn", "not null"), ("uq", "unique")) if f.get(k))] for f in t.get("fields") or []])
        links = []
        for r in data.get("rels") or []:
            a, b = (name.get((r.get(e) or {}).get("table")) for e in ("from", "to"))
            if a and b:
                links.append(f"{a.get('name')} → {b.get('name')} ({r.get('card') or 'linked'})")
        if links:
            sheet.h("Relations")
            for x in links:
                sheet.li(x)
        facts.append(f"{len(tables)} tables, {len(links)} relations")
        words = [str(t.get("name")) for t in tables]
    else:
        words, tables = [], []
        _texts(data, words)
        words = [w for w in words if w != title]
        _tables(data, tables)
        if words:
            sheet.h("Words in the drawing")
            for w in words[:400]:
                sheet.li(w)
        for t in tables[:20]:
            sheet.table([[_words(c) for c in r] for r in t[:200]], "Table in the drawing")
        if isinstance(data.get("pages"), list):
            facts.append(f"{len(data['pages'])} page(s), {sum(len((p.get('state') or {}).get('shapes') or []) for p in data['pages'])} shapes")
        elif isinstance(data.get("screens"), list):
            facts.append(f"{len(data['screens'])} screens")
    if meta.get("tags"):
        facts.append("Tags: " + ", ".join(meta["tags"]))
    flat = "; ".join(" ".join(w.split()) for w in words[:25])
    return {"title": title, "kind": kind, "abstract": f"{kind} made with FlowCraft." + (f" It says: {flat}"[:800] if flat else ""), "facts": facts}
