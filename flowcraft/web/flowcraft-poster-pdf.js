/* A poster as a real PDF: words stay words, shapes stay shapes, pictures keep their dots. The browser of this computer
 * writes the page (see /api/pdf); here the drawing is prepared for it and the sheet gets its boxes and marks.
 * Only what a PDF cannot say (soft shadows, 3D looks, some mixtures) becomes a picture, each by itself. */
const te = new TextEncoder(), latin = b => { let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return s; };

/* The shadow alone, below the thing: otherwise the thing itself becomes a picture together with its shadow. */
async function layerMarkup(l, i, defs) {
  if (l.d3?.on) {                                             // twenty shadows on each other: the PDF writer of a browser gives up on them
    const q = Math.min(300 / 96, 6000 / Math.max(l.w, l.h, 1)), r = await renderLayersToCanvas([l], q); if (!r) return ""; const blend = l.blend && l.blend !== "normal" ? `mix-blend-mode:${l.blend};` : "", img = `<img src="${r.canvas.toDataURL("image/png")}" style="position:absolute;width:${r.w}px;height:${r.h}px;`;
    return l.clip ? `<div style="position:absolute;left:${l.x}px;top:${l.y}px;width:${l.w}px;height:${l.h}px;${blend}${clipCSS(l, i)}">${img}left:${r.x - l.x}px;top:${r.y - l.y}px"/></div>` : `${img}left:${r.x}px;top:${r.y}px;${blend}"/>`;
  }
  const inner = d3wrap(l, layerHTML(l)) + (l.type !== "image" ? fxOverlayHTML(l) : ""), one = (st, h) => `<div style="position:absolute;${st}">${h}</div>`, st = layerStyle(l, i);
  if (!l.shadow || !(l.opacity == null || l.opacity >= 1) || (l.blend && l.blend !== "normal") || l.clip || l.type !== "image" && fxHasFilter(l)) return one(st, inner);
  const c = l.shColor || "#171A21", id = "sh" + l.id, k = 4 * (l.shBlur ?? 26) + 60, W = l.w + 2 * k, H = l.h + 2 * k; void W; void H;
  defs.push(`<filter id="${id}" filterUnits="userSpaceOnUse" x="${-k - Math.abs(l.shX || 0)}" y="${-k - Math.abs(l.shY ?? 10)}" width="${l.w + 2 * k + 2 * Math.abs(l.shX || 0)}" height="${l.h + 2 * k + 2 * Math.abs(l.shY ?? 10)}"><feGaussianBlur in="SourceAlpha" stdDeviation="${(l.shBlur ?? 26)}"/><feOffset dx="${l.shX ?? 0}" dy="${l.shY ?? 10}" result="s"/><feFlood flood-color="${c}" flood-opacity="${l.shAlpha ?? .35}"/><feComposite in2="s" operator="in"/></filter>`);
  const plain = st.replace(/filter:drop-shadow\([^;]*;/, ""); return one(plain + `filter:url(#${id});`, inner.replace(/ id="[^"]*"/g, "")) + one(plain, inner);
}

export async function posterPDF(o = {}) {
  const c = doc.canvas, X = pdfBoxes(c), B = X.bleed, M = X.media, F = window.FCFonts;
  try {
    _exportImgMap = await inlineImageMap(); window.__fcInlinedFontCSS = ""; if (F) { const used = new Set(); let words = ""; for (const l of doc.layers) { for (const f of [l.font, l.tFont, ...(l.rich?.r || []).map(q => q[2].f)]) if (f) used.add(String(f)); if (typeof l.text === "string") words += l.text + " "; } try { if (F.preload) await F.preload(used, words); if (F.embeddedCSS) window.__fcInlinedFontCSS = await F.embeddedCSS(used, words); } catch (e) { console.warn("fonts", e); } }
    const extra = []; let layers = ""; for (let i = 0; i < doc.layers.length; i++) if (!doc.layers[i].hidden) layers += await layerMarkup(doc.layers[i], i, extra); const z = o.zoom || 1, bx = B.x - M.x, by = B.y - M.y;
    const html = `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${B.w}px;height:${B.h}px;position:relative;overflow:hidden;font-family:Inter,'Segoe UI',sans-serif">${exportFontStyleTag()}<div style="position:absolute;left:${-B.x}px;top:${-B.y}px;width:${c.w}px;height:${c.h}px;background:${canvasBG()}">${layers}</div></div>`.replace(/<(img|br|hr)((?:[^>"']|"[^"]*"|'[^']*')*?)\s*\/?>/g, "<$1$2/>");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${M.w}" height="${M.h}" viewBox="0 0 ${M.w} ${M.h}"><defs>${exportDefs() || ""}${extra.join("")}</defs><foreignObject x="${bx}" y="${by}" width="${B.w}" height="${B.h}">${html}</foreignObject></svg>`;
    const bad = new DOMParser().parseFromString(svg, "image/svg+xml").querySelector("parsererror"); if (bad) throw new Error("drawing: " + bad.textContent.slice(0, 200));
    const a = await fetch("/api/pdf", { method: "POST", headers: { "Content-Type": "application/json", "X-FlowCraft": "1" }, body: JSON.stringify({ svg, w: M.w * z, h: M.h * z }) }); if (!a.ok || !(a.headers.get("Content-Type") || "").includes("pdf")) throw new Error((await a.json().catch(() => ({}))).error || "no PDF"); return sheet(new Uint8Array(await a.arrayBuffer()), X, o.marks !== false, o.title);
  } finally { _exportImgMap = null; }
}

/* The three boxes a printer needs, the exact size, and the marks, added at the end of the file: nothing before is touched. */
export function sheet(pdf, X, marks, title) {
  const t = latin(pdf), pt = v => v * 72 / 96, n = v => (+v).toFixed(4), P = [...t.matchAll(/(?:^|\n)(\d+) 0 obj\s*<<\s*\/Type \/Page\b(?!s)[\s\S]*?endobj/g)]; if (P.length !== 1) throw new Error("pages: " + P.length); const page = P[0], id = page[1], size = +/\/Size (\d+)/.exec(t.slice(t.lastIndexOf("trailer")))[1], root = /\/Root (\d+ \d+ R)/.exec(t.slice(t.lastIndexOf("trailer")))[1], info = /\/Info (\d+) 0 R/.exec(t.slice(t.lastIndexOf("trailer")))?.[1], prev = +/startxref\s+(\d+)\s+%%EOF\s*$/.exec(t)[1];
  let body = page[0].replace(/^\n/, "").replace(/^\d+ 0 obj\s*/, "").replace(/\s*endobj$/, ""); const mb = /\/MediaBox \[([^\]]+)\]/.exec(body)[1].trim().split(/\s+/).map(Number), top = mb[3], W = pt(X.media.w), H = pt(X.media.h), box = b => { const x = pt(b.x - X.media.x), y = pt(b.y - X.media.y); return `[${n(x)} ${n(top - y - pt(b.h))} ${n(x + pt(b.w))} ${n(top - y)}]`; };
  const out = [], obj = [], len = () => out.reduce((s, q) => s + q.length, pdf.length), add = (k, s) => { obj.push([k, len()]); out.push(te.encode(`${k} 0 obj\n${s}\nendobj\n`)); }; out.push(te.encode("\n"));
  const con = /\/Contents (\[[^\]]*\]|\d+ 0 R)/.exec(body)[1].replace(/^\[|\]$/g, "").trim(); let list = con, k = size;
  if (marks) { const ops = `q 1 0 0 1 0 ${n(top - H)} cm\n` + pdfMarksOps(W, H, pt(X.bleed.x - X.media.x), pt(X.trim.x - X.media.x)) + "Q\n"; add(k, `<</Length ${te.encode(ops).length}>>\nstream\n${ops}endstream`); add(k + 1, "<</Length 2>>\nstream\nq\nendstream"); add(k + 2, "<</Length 2>>\nstream\nQ\nendstream"); add(k + 3, `[/Separation /All /DeviceCMYK <</FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [1 1 1 1] /N 1>>]`); list = `${k + 1} 0 R ${con} ${k + 2} 0 R ${k} 0 R`; const cs = `/ColorSpace <</All ${k + 3} 0 R>>`; body = /\/ColorSpace\s*<</.test(body) ? body.replace(/\/ColorSpace\s*<</, `/ColorSpace <</All ${k + 3} 0 R `) : body.replace(/\/Resources\s*<</, "/Resources <<" + cs + " "); k += 4; }
  body = body.replace(/\/Contents (\[[^\]]*\]|\d+ 0 R)/, `/Contents [${list}]`).replace(/\/MediaBox \[[^\]]+\]/, `/MediaBox [0 ${n(top - H)} ${n(W)} ${n(top)}]\n/BleedBox ${box(X.bleed)}\n/TrimBox ${box(X.trim)}`); add(+id, body);
  if (info) { const old = new RegExp(`(?:^|\\n)${info} 0 obj\\s*<<([\\s\\S]*?)>>\\s*endobj`).exec(t)?.[1]; if (old !== undefined) add(+info, `<<${old.replace(/\/(Title|Creator)\s*(\((?:\\.|[^\\)])*\)|<[^>]*>)/g, "")}\n/Title <FEFF${(title || "Poster").split("").map(q => q.charCodeAt(0).toString(16).padStart(4, "0")).join("")}>\n/Creator (FlowCraft)>>`); }
  obj.sort((a, b) => a[0] - b[0]); const at = len(); let x = "xref\n"; for (const [i, off] of obj) x += `${i} 1\n${String(off).padStart(10, "0")} 00000 n \n`; out.push(te.encode(x + `trailer\n<</Size ${k} /Root ${root}${info ? ` /Info ${info} 0 R` : ""} /Prev ${prev}>>\nstartxref\n${at}\n%%EOF\n`)); return new Blob([pdf, ...out], { type: "application/pdf" });
}
