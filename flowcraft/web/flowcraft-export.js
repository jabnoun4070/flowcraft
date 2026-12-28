/* ============================================================
 * flowcraft-export.js — one export pipeline for every tool
 *
 * Tools differ in how they build SVG, so each supplies a small
 * source object. Everything downstream (scaling, DPI, PNG/PDF
 * rasterising, filenames, presets) is shared.
 * ============================================================ */

import { FCDialog } from "./flowcraft-extras.js";

export const PRESETS = [
  { id: "web",     name: "Web / screen",      w: 1600, dpi: 96,  fmt: "png", bg: "#FFFFFF",
    note: "1600 px wide, good for docs and chat" },
  { id: "slide",   name: "Slide (1920×1080)", w: 1920, h: 1080, dpi: 96, fmt: "png", bg: "#FFFFFF",
    note: "Fits a 16:9 deck exactly" },
  { id: "print",   name: "Print (300 DPI)",   dpi: 300, fmt: "png", bg: "#FFFFFF",
    note: "High resolution for posters and papers" },
  { id: "vector",  name: "Vector (SVG)",      fmt: "svg",
    /* Not "editable in Illustrator/Inkscape". Those applications OPEN this
       file, but what they get is the chart's rendered geometry — paths, not a
       chart object with data behind it — so "editable" promises a thing the
       export cannot deliver and the disappointment lands on whoever trusted
       it. Rule 103: name what you can, never what you cannot. */
    note: "Infinitely scalable; opens in Illustrator, Inkscape and Figma" },
  { id: "pdf",     name: "PDF",               fmt: "pdf", bg: "#FFFFFF",
    note: "Sharp at any size, and the text can be selected" },
  { id: "transparent", name: "Transparent PNG", w: 1600, dpi: 96, fmt: "png", bg: null,
    note: "No background — for overlaying" },
];

const dl = (blob, name) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};

const safeName = t => (String(t || "flowcraft").trim()
  .replace(/[^\p{L}\p{M}\p{N}_\-. ]+/gu, "").replace(/\s+/g, "-").slice(0, 60) || "flowcraft");

/** For a PDF: what carries a shadow is printed as a picture, its text too. So the shadow gets a copy of its own, below, and the shape stays drawn. */
function apartShadows(str) {
  const d = new DOMParser().parseFromString(str, "image/svg+xml");
  if (d.querySelector("parsererror")) return str;
  // only what is a plain shadow: a glow or a bevel changes the shape itself
  const plain = id => { const f = d.getElementById(id), k = f ? [...f.children] : []; return k.some(e => e.localName === "feDropShadow") && k.every(e => e.localName === "feDropShadow" || e.localName === "feMerge" && e.children.length === 1 && e.children[0].getAttribute("in") === "SourceGraphic"); };
  for (const g of [...d.querySelectorAll("[filter]")]) {
    const id = /^url\(#([\w-]+)\)$/.exec(g.getAttribute("filter"))?.[1]; if (!id || !plain(id)) continue;
    const below = g.cloneNode(true), words = [...below.querySelectorAll("text,foreignObject")];
    if (below.querySelector("path,rect,ellipse,circle,polygon,image,line,polyline")) words.forEach(t => t.remove());
    g.removeAttribute("filter"); g.before(below);
  }
  return new XMLSerializer().serializeToString(d);
}

export const FCExport = {
  _src: null,

  /**
   * init(source)
   * source = {
   *   svgString({ transparent, selectionOnly }) -> { str, w, h } | null
   *   title() -> string
   *   hasSelection() -> bool
   * }
   */
  init(source) { this._src = source; return this; },

  /** Rasterise an SVG string to a PNG blob at the requested pixel width. */
  async toPNG(svgStr, w, h, targetW, bg) {
    const scale = targetW ? targetW / w : 1;
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    // Guard against absurd canvases (browser limit ~16k, memory before that).
    if (cw > 16000 || ch > 16000)
      throw new Error(`Image would be ${cw}×${ch}px — too large. Choose a smaller size.`);

    /* A data: URL, NOT URL.createObjectURL. An SVG loaded into an <img> from a
       blob: URL is treated as cross-origin by Firefox and WebKit, which taints
       the canvas, and the failure surfaces only at toBlob/toDataURL as
       "Tainted canvases may not be exported" — long after the drawing looked
       fine. Poster worked around this locally in its own export path; this is
       the upstream fix, and it reaches Pro and Data as well (rule 106).
       Diagnosed by rule 105: Poster's own path did the same job successfully
       through the same drawImage, so the difference between the two paths WAS
       the bug, and there was exactly one. */
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgStr.toWellFormed ? svgStr.toWellFormed() : svgStr);
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = () => rej(new Error("Could not render the SVG. An embedded image may be blocked."));
        i.src = url;
      });
      const c = document.createElement("canvas");
      c.width = cw; c.height = ch;
      const ctx = c.getContext("2d");
      if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, cw, ch); }
      ctx.drawImage(img, 0, 0, cw, ch);
      return await new Promise(r => c.toBlob(r, "image/png"));
    } finally { /* a data: URL owns no handle — nothing to revoke */ }
  },

  /**
   * PDF without a library: embed the SVG-derived PNG in a minimal
   * single-page PDF. Keeps the file self-contained and dependency-free.
   */
  async toPDF(pngBlob, wPt, hPt) {
    const bytes = new Uint8Array(await pngBlob.arrayBuffer());
    const enc = new TextEncoder();
    const chunks = [];
    let len = 0;
    const push = d => {
      const b = typeof d === "string" ? enc.encode(d) : d;
      chunks.push(b); len += b.length; return len;
    };
    const offsets = [];
    const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n`); push(body); push("\nendobj\n"); };

    push("%PDF-1.4\n");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt.toFixed(2)} ${hPt.toFixed(2)}] `
         + `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
    // image object
    offsets[4] = len;
    push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pngBlob._w} /Height ${pngBlob._h} `
       + `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
    push(bytes);
    push("\nendstream\nendobj\n");
    const content = `q ${wPt.toFixed(2)} 0 0 ${hPt.toFixed(2)} 0 0 cm /Im0 Do Q`;
    obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);

    const xref = len;
    push(`xref\n0 6\n0000000000 65535 f \n`);
    for (let i = 1; i <= 5; i++) push(String(offsets[i]).padStart(10, "0") + " 00000 n \n");
    push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);

    const out = new Uint8Array(len);
    let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return new Blob([out], { type: "application/pdf" });
  },

  /** The drawing as one file: "pdf", "png" or "svg". Null when there is nothing to export. */
  async blob(kind) {
    const got = this._src && await this._src.svgString({ transparent: false });
    if (!got || !got.str) return null;
    const { str, w, h } = got;
    if (kind === "svg") return new Blob([str], { type: "image/svg+xml" });
    if (kind === "png") return this.toPNG(str, w, h, Math.round(Math.min(w * 2, 4000)), "#FFFFFF");
    try {
      const a = await fetch("/api/pdf", { method: "POST", headers: { "Content-Type": "application/json", "X-FlowCraft": "1" }, body: JSON.stringify({ svg: apartShadows(str), w, h }) });
      if (a.ok && (a.headers.get("Content-Type") || "").includes("pdf")) return a.blob();
    } catch (e) { /* the page is open without the program */ }
    const W = Math.round(w * 150 / 96), H = Math.round(h * 150 / 96), jpg = await this._toJPEG(await this.toPNG(str, w, h, W, "#FFFFFF"));
    jpg._w = W; jpg._h = H;
    return this.toPDF(jpg, w * 72 / 96, h * 72 / 96);
  },

  /** Run a preset. */
  async run(presetId, { selectionOnly = false } = {}) {
    const p = PRESETS.find(x => x.id === presetId);
    if (!p || !this._src) return;
    const got = this._src.svgString({ transparent: p.bg === null, selectionOnly });
    if (!got || !got.str) { alert("Nothing to export."); return; }
    const { str, w, h } = got;
    const name = safeName(this._src.title());

    if (p.fmt === "svg") {
      dl(new Blob([str], { type: "image/svg+xml" }), `${name}.svg`);
      return;
    }

    // Width from the preset, or derived from DPI for print.
    let targetW = p.w;
    if (!targetW && p.dpi) targetW = Math.round(w * (p.dpi / 96));
    if (p.h && p.w) targetW = p.w;   // fixed-size presets

    if (p.fmt === "png") {
      const blob = await this.toPNG(str, w, h, targetW, p.bg);
      dl(blob, `${name}${p.id === "print" ? "@300dpi" : ""}.png`);
      return;
    }

    if (p.fmt === "pdf") {
      /* A real one first: the program lets the browser print the drawing. As a picture only where that is not possible. */
      try {
        const real = apartShadows(str);
        const a = await fetch("/api/pdf", { method: "POST", headers: { "Content-Type": "application/json", "X-FlowCraft": "1" }, body: JSON.stringify({ svg: real, w, h }) });
        if (a.ok && (a.headers.get("Content-Type") || "").includes("pdf")) { dl(await a.blob(), `${name}.pdf`); return "real"; }
      } catch (e) { /* the page is open without the program */ }
      // Rasterise at 150 DPI, then wrap. JPEG keeps the PDF small and is
      // what /DCTDecode expects.
      const scale = 150 / 96;
      const png = await this.toPNG(str, w, h, Math.round(w * scale), p.bg || "#FFFFFF");
      const jpg = await this._toJPEG(png);
      jpg._w = Math.round(w * scale); jpg._h = Math.round(h * scale);
      // 96 px per CSS inch -> 72 pt per inch
      const pdf = await this.toPDF(jpg, w * 72 / 96, h * 72 / 96);
      dl(pdf, `${name}.pdf`);
      return "picture";
    }
  },

  async _toJPEG(pngBlob) {
    const url = URL.createObjectURL(pngBlob);
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url;
      });
      const c = document.createElement("canvas");
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0);
      return await new Promise(r => c.toBlob(r, "image/jpeg", 0.92));
    } finally { URL.revokeObjectURL(url); }
  },

  open() {
    const hasSel = this._src?.hasSelection?.();
    FCDialog.modal("Export", `
      ${hasSel ? `
      <label style="display:flex;align-items:center;gap:9px;font-size:13px;color:#4A5160;
                    background:#F7F9FF;border:1px solid #E3E6EE;border-radius:9px;padding:9px 11px;margin-bottom:12px;cursor:pointer">
        <input type="checkbox" id="fcExpSel"> Export only what's selected
      </label>` : ""}
      ${PRESETS.map(p => `
        <button class="tbtn fcExpGo" data-p="${p.id}"
          style="display:block;width:100%;height:auto;text-align:left;padding:11px;margin-bottom:7px;
                 border:1px solid #E3E6EE;border-radius:10px;background:#fff">
          <div style="font-size:13.5px;font-weight:600;color:#171A21">${p.name}</div>
          <div style="font-size:11.5px;color:#8B93A5;margin-top:2px">${p.note}</div>
        </button>`).join("")}
      <div id="fcExpMsg" style="display:none;font-size:12.5px;padding:9px 11px;border-radius:8px;margin-top:10px"></div>`);

    document.querySelectorAll(".fcExpGo").forEach(b => b.onclick = async () => {
      const selOnly = document.getElementById("fcExpSel")?.checked || false;
      const msg = document.getElementById("fcExpMsg");
      msg.style.display = "block";
      msg.style.background = "#EAF0FF"; msg.style.color = "#2C50CC";
      msg.textContent = "Rendering…";
      try {
        const how = await this.run(b.dataset.p, { selectionOnly: selOnly });
        msg.style.background = "#E7F6EE"; msg.style.color = "#1B7A48";
        msg.textContent = how === "picture" ? "Exported, but as a picture: a real PDF could not be made on this computer." : "Exported ✓";
      } catch (e) {
        msg.style.background = "#FEECEC"; msg.style.color = "#B42318";
        msg.textContent = e.message || "Export failed.";
      }
    });
  }
};

window.FCExport = FCExport;
