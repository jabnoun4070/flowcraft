/* ============================================================
 * flowcraft-take.js — a piece from another program
 *
 * Papershelf (or the command line) gives a page and a border. What lies
 * inside becomes shapes and words that can be changed; a photograph stays a
 * picture; a program opens in "Make a diagram". See docs/TOGETHER.md.
 * ============================================================ */
/* global state, doc, renderAll, pushHistory, undoStack, shapeCorners, toast, makeShape, buildPageBar, fitAll, scheduleAutosave, makeDiagram */
import { ask } from "./flowcraft-local.js";
import { ground, diagram } from "./flowcraft-diagram-read.js";
const K = 96 / 72;

const around = s => { const C = shapeCorners(s), x = C.map(c => c[0]), y = C.map(c => c[1]); return { x: Math.min(...x), y: Math.min(...y), X: Math.max(...x), Y: Math.max(...y) }; };
const pale = c => { if (!c || c === "none") return true; const m = /^#([0-9a-f]{6})$/i.exec(c); return !!m && [0, 2, 4].every(i => parseInt(m[1].slice(i, i + 2), 16) > 246); };

/** Only what belongs to the piece stays. Words and marks count when their middle lies inside, long lines when most of them does. */
export function crop(B) {
  const W = B.X - B.x, H = B.Y - B.y;
  state.shapes = state.shapes.filter(s => {
    const b = around(s), w = Math.max(.5, b.X - b.x), h = Math.max(.5, b.Y - b.y), ix = Math.min(b.X, B.X) - Math.max(b.x, B.x), iy = Math.min(b.Y, B.Y) - Math.max(b.y, B.y); if (ix < -1 || iy < -1) return false;
    if (b.x < B.x - W * .02 && b.X > B.X + W * .02 && b.y < B.y - H * .02 && b.Y > B.Y + H * .02) return false;           // the paper behind it
    if (s.type === "text" && s.text) return ix / w > .6 && iy / h > .6;                                  // half a line of the text around it stays out
    const cx = (b.x + b.X) / 2, cy = (b.y + b.Y) / 2; return cx > B.x - 2 && cx < B.X + 2 && cy > B.y - 2 && cy < B.Y + 2 && Math.max(0, ix) / w > .55 && Math.max(0, iy) / h > .55;
  });
  const all = state.shapes.map(around); if (!all.length) return null;
  // the sheet takes in what sticks out a little, such as the number at the end of an axis
  const x = Math.min(B.x, ...all.map(b => b.x)), y = Math.min(B.y, ...all.map(b => b.y)), X = Math.max(B.X, ...all.map(b => b.X)), Y = Math.max(B.Y, ...all.map(b => b.Y));
  for (const s of state.shapes) { s.x -= x; s.y -= y; }
  state.shapes = state.shapes.filter(s => !(s.w * s.h > .92 * (X - x) * (Y - y) && pale(s.fill) && (!s.stroke || s.stroke === "none") && !s.text && s.type !== "image"));
  return { w: X - x, h: Y - y };
}

/** Is this the picture of a diagram that a program drew? Looked at small and without its words. */
function boxes(c) {
  const k = Math.min(1, 1900 / Math.max(c.width, c.height)), q = document.createElement("canvas"); q.width = Math.max(1, Math.round(c.width * k)); q.height = Math.max(1, Math.round(c.height * k)); const x = q.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.fillStyle = "#fff"; x.fillRect(0, 0, q.width, q.height); x.drawImage(c, 0, 0, q.width, q.height);
  try { const D = x.getImageData(0, 0, q.width, q.height).data; if (!ground(D, q.width, q.height)) return false; const R = diagram(D, q.width, q.height, []), large = new Set(R.nodes.filter(n => Math.min(n.w, n.h) > .02 * Math.max(R.w, R.h)).map(n => n.id)), tied = R.links.filter(l => large.has(l.a) && large.has(l.b) && l.a !== l.b && l.head !== "none" && l.pts.length < 6); return new Set(tied.flatMap(l => [l.a, l.b])).size > 3 && tied.length > 2; /* bars and axes have no heads */ } catch (e) { console.error(e); return false; }
}

/** The picture as it lies in the file, not drawn again: thin lines keep their colour. */
async function whole(href) { try { const im = await createImageBitmap(await (await fetch(href)).blob()), c = document.createElement("canvas"); if (im.width < 300 || im.width > 6000) return null; c.width = im.width; c.height = im.height; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0); return c; } catch (e) { return null; } }

export async function take(token, { save, id }) {
  const m = await ask("take/" + token), r = await fetch(`/api/take/${token}/data`); if (!r.ok) throw new Error((await r.json()).error); const bytes = new Uint8Array(await r.arrayBuffer());
  history.replaceState(null, "", location.pathname + location.search.replace(/[?&]take=[0-9a-f]+/, "").replace(/^&/, "?"));
  window.FCStarters?.close?.(); document.querySelectorAll("dialog[open]").forEach(d => d.close());
  const title = t => { if (!t) return; doc.title = t; const i = document.querySelector("#fcDocTitle"); if (i) i.value = t; }, given = m.title || m.name.replace(/\.[^.]+$/, "");
  if (m.kind === "code") { title(given); return makeDiagram("code", { files: [new File([bytes], m.name, { type: "text/plain" })] }); }
  if (m.kind === "page") {
    let q; try { q = JSON.parse(new TextDecoder().decode(bytes)); } catch { q = null; } const g = q?.page; if (!g || !(g.w > 0 && g.w < 1e4 && g.h > 0 && g.h < 1e4) || !Array.isArray(g.items) || g.items.length > 5000) throw new Error("This page was not understood.");
    m.sheet = { g, show: q.show || {} };
  }
  let notes = [], drawn = null; title(given); pushHistory(); const n = undoStack.length;
  if (m.kind === "exam") {
    let q; try { q = JSON.parse(new TextDecoder().decode(bytes)); } catch { q = null; } if (typeof q?.text !== "string" || q.text.length > 40000) throw new Error("This figure was not understood.");
    const { onPage } = await import("./flowcraft-exam-panel.js"); state.shapes = []; state.page = null; onPage(q.text, { answers: !!q.answers, more: !!q.more, lang: q.lang }); notes.push("Every part can be moved. To change the text of the figure, choose a part of it, then Tools, Exam figure");
  } else if (m.kind === "page") {
    const { build } = await import("./flowcraft-page.js"), { fit } = await import("./flowcraft-pdf-open.js"), { g, show } = m.sheet, D = window.FC_DRAW;
    const r = await build(g, show, { K, fit, place: S => D.placeScene(S, { loose: true, k: K, x: 0, y: 0 }), group: () => "g" + state.nextId++ }), c = r.count;
    state.shapes = r.shapes; state.page = { kind: "custom", x: 0, y: 0, w: +(g.w * K).toFixed(2), h: +(g.h * K).toFixed(2), bg: /^#[0-9a-f]{6}$/i.test(g.paper || "") ? g.paper : "#FFFFFF" };
    notes.push(`${r.shapes.length} parts, each can be changed`); if (c.printed) notes.push(`${c.printed} formula${c.printed > 1 ? "s stay" : " stays"} as printed`); if (c.hidden) notes.push("What was written by hand is there but hidden: Layers, the eye beside it"); if (r.missing.length) notes.push(`a similar font is used for ${r.missing.slice(0, 2).join(", ")}`);
  } else if (m.kind === "pdf") {
    const { openPDF, secret } = await import("./flowcraft-pdf.js"), { fit } = await import("./flowcraft-pdf-open.js"); let d;
    try { d = await openPDF(bytes); } catch (e) { if (e.message === secret) throw new Error("This PDF asks for a password. Open it with File, Open a PDF or SVG as shapes."); throw e; }
    try {
      const i = Math.min(m.page, d.pages) - 1, S = d.read(i, { letters: "auto", flow: false }), missing = await fit(S), [pw, ph] = d.size(i), B = m.box.length ? { x: m.box[0] * K, y: m.box[1] * K, X: m.box[2] * K, Y: m.box[3] * K } : { x: 0, y: 0, X: pw, Y: ph };
      if (S.items.length) window.FC_DRAW.openScene(S, { loose: true, x: 0, y: 0 });
      const where = new Map(state.shapes.map(s => [s.id, around(s)])), got = crop(B), pics = state.shapes.filter(s => s.type === "image"), out = s => { const b = around(s); return pics.every(q => { const p = around(q); return Math.min(b.X, p.X) - Math.max(b.x, p.x) < 1 || Math.min(b.Y, p.Y) - Math.max(b.y, p.y) < 1; }); }, photo = got && pics.length > 0 && (pics.length === state.shapes.length || pics.reduce((a, s) => a + s.w * s.h, 0) > .55 * got.w * got.h && state.shapes.every(s => s.type === "image" || out(s)));          // a line of the page above it does not make a drawing of a picture
      if (!got || photo) {                                  // nothing drawn there, or a scan: the piece as it looks
        if (photo) { const L = pics.map(s => where.get(s.id)); Object.assign(B, { x: Math.max(0, Math.min(...L.map(b => b.x))), y: Math.max(0, Math.min(...L.map(b => b.y))), X: Math.min(pw, Math.max(...L.map(b => b.X))), Y: Math.min(ph, Math.max(...L.map(b => b.Y))) }); }          // the picture itself, without the words of the page around it
        const only = photo && pics.length === 1 && !pics[0].rot && !pics[0].crop ? await whole(pics[0].href) : null; state.shapes = []; const w = B.X - B.x, h = B.Y - B.y, c = only && Math.abs(only.width / only.height / (w / h) - 1) < .02 ? only : d.draw(i, Math.min(3200, Math.max(2000, w * 3)), [B.x, B.y, w, h]), s = makeShape({ t: "image", w, h }, w / 2, h / 2); s.x = 0; s.y = 0; s.w = w; s.h = h; s.href = c.toDataURL("image/png"); state.shapes.push(s); drawn = photo && boxes(c) ? [c, s.id] : null; state.page = { kind: "custom", x: 0, y: 0, w: +w.toFixed(2), h: +h.toFixed(2), bg: "#FFFFFF" };
        notes.push(photo ? "This figure is a picture in the file, so it comes as a picture. A photo of boxes and arrows can be read with Tools, Diagram from a picture or a sketch" : "Nothing could be read there, so it comes as a picture");
      } else { state.page = { kind: "custom", x: 0, y: 0, w: +got.w.toFixed(2), h: +got.h.toFixed(2), bg: "#FFFFFF" }; notes.push(`${state.shapes.length} parts, each can be changed`); if (missing.length) notes.push(`a similar font is used for ${missing.slice(0, 2).join(", ")}`); }
    } finally { d.close(); }
  } else if (m.kind === "svg") { const l = window.FC_DRAW.openSVG(new TextDecoder().decode(bytes), {}); notes.push(l.length ? "Its shapes can be changed" : "This drawing is empty"); }
  else {
    const im = await createImageBitmap(new Blob([bytes])), [a, b, c, e] = m.box.length ? m.box : [0, 0, im.width, im.height], w = Math.min(im.width, c) - Math.max(0, a), h = Math.min(im.height, e) - Math.max(0, b), C = document.createElement("canvas"); C.width = Math.max(1, Math.round(w)); C.height = Math.max(1, Math.round(h)); C.getContext("2d").drawImage(im, -Math.max(0, a), -Math.max(0, b));
    const k = Math.min(1, 1100 / Math.max(w, h)), s = makeShape({ t: "image", w: w * k, h: h * k }, w * k / 2, h * k / 2); s.x = 0; s.y = 0; s.w = w * k; s.h = h * k; s.href = C.toDataURL("image/png"); state.shapes.push(s); drawn = boxes(C) ? [C, s.id] : null; state.page = { kind: "custom", x: 0, y: 0, w: +s.w.toFixed(2), h: +s.h.toFixed(2), bg: "#FFFFFF" }; notes.push("A photo of boxes and arrows can be read with Tools, Diagram from a picture or a sketch");
  }
  undoStack.length = n; renderAll(); buildPageBar?.(); fitAll?.(); document.querySelector("#fitBtn")?.click();
  await save(); for (let i = 0; i < 25 && !id(); i++) await new Promise(q => setTimeout(q, 200));
  if (id() && Object.keys(m.source).length) await ask("table", { table: "projects", do: "update", row: { source: m.source }, where: [["id", "eq", id()]] }).catch(() => {});
  window.FCStarters?.close?.(); if (drawn) { const [c, i] = drawn; return c.toBlob(b => makeDiagram("sketch", { files: [new File([b], `${given}.png`, { type: "image/png" })], over: [i] }), "image/png"); }          // boxes and arrows that a program drew: they are read, shown beside the picture, and take its place on a yes
  toast(notes.join(". ") + (m.source.title ? `. From: ${m.source.title}${m.source.page ? ", page " + m.source.page : ""}` : ""));
}
