/* ============================================================
 * flowcraft-studio.js — edit a picture of Pro or Poster in the studio (FlowCraft Photo)
 *
 *   const r = await FCStudio.open({ src, name, item })   → { href, width, height } or null
 *
 * The layers of a picture stay beside the drawing, in the same file, so the next edit
 * goes on where the last one ended. They are not part of undo: they would fill the memory.
 * ============================================================ */
const kept = new Map(); let frame = null;
const mark = s => { let h = s.length; for (let i = 0; i < s.length; i += Math.max(1, s.length >> 9)) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
const uses = (o, S = new Set()) => { if (Array.isArray(o)) for (const x of o) uses(x, S); else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) if (k === "photo" && v && v.k) S.add(v.k); else if (v && typeof v === "object") uses(v, S); return S; };

export const FCStudio = {
  /* called when a project is opened, and before one is saved */
  learn(doc) { if (doc && doc.studio) { for (const [k, v] of Object.entries(doc.studio)) kept.set(k, v); delete doc.studio; } return doc; },
  used(doc) { const o = {}; let n = 0; for (const k of uses(doc)) if (kept.has(k)) { o[k] = kept.get(k); n++; } return n ? o : undefined; },
  get busy() { return !!frame; },
  /* item: the shape or layer that shows the picture; it gets the mark of its layers. then: a command to begin with */
  open({ src, name = "Picture", item = null, then = null }) {
    if (frame) return Promise.resolve(null);
    return new Promise(yes => {
      const f = frame = document.createElement("iframe"), focus = document.activeElement; f.src = "flowcraft-photo.html?embed=1"; f.title = "Edit the picture"; f.allow = "clipboard-read; clipboard-write; local-fonts"; f.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483000;background:#F7F8FA";
      const end = r => { if (!frame) return; frame = null; removeEventListener("message", ready); f.remove(); if (focus && focus.focus) focus.focus(); if (r && item) { if (r.layers) { const k = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); kept.set(k, r.layers); item.photo = { k, n: mark(r.href) }; } else delete item.photo; } yes(r && { href: r.href, width: r.width, height: r.height }); };
      const ready = e => { if (e.origin !== location.origin || e.source !== f.contentWindow || e.data?.photo !== "ready") return; const p = item?.photo, layers = p && p.n === mark(src) ? kept.get(p.k) : null; f.contentWindow.FCPhoto.openIn({ src, name, layers, then }, { done: end }); f.contentWindow.focus(); };
      addEventListener("message", ready); document.body.append(f);
    });
  },
};
window.FCStudio = FCStudio;
if (window.doc) FCStudio.learn(window.doc);          // a project that was open before this file
