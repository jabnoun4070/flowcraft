/* ============================================================
 * flowcraft-share.js — getting work OUT of the app
 *
 * Diagrams don't live alone: they live in Notion, Confluence, docs,
 * READMEs and Slack. Export-a-file-then-upload-it is where tools like
 * this die. This adds:
 *   • Copy as PNG to clipboard (paste straight into anything)
 *   • Copy as SVG markup
 *   • Export as Mermaid / Graphviz DOT text (version-controllable)
 *   • Copy an embed snippet for the live, always-current diagram
 * ============================================================ */

import { FCDialog } from "./flowcraft-extras.js";

const toast = t => (window.toast ? window.toast(t) : console.log(t));

export const FCShareOut = {
  _src: null,
  _graph: null,

  /**
   * init({ source, graph })
   *   source : the FC_EXPORT_SOURCE shape ({svgString, title, hasSelection})
   *   graph  : optional () => ({nodes:[{id,label}], edges:[{from,to,label}]})
   *            for text formats. Omit it and those options are hidden.
   */
  init({ source, graph = null }) {
    this._src = source;
    this._graph = graph;
    return this;
  },

  /** Rasterise the current SVG and put a PNG on the clipboard. */
  async copyPNG({ scale = 2, transparent = false } = {}) {
    if (!navigator.clipboard || !window.ClipboardItem)
      throw new Error("This browser can't put images on the clipboard — use Export instead.");
    const got = this._src.svgString({ transparent });
    if (!got || !got.str) throw new Error("Nothing to copy.");

    const url = URL.createObjectURL(new Blob([got.str], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = () => rej(new Error("Could not render the diagram."));
        i.src = url;
      });
      const c = document.createElement("canvas");
      c.width = Math.round(got.w * scale);
      c.height = Math.round(got.h * scale);
      const ctx = c.getContext("2d");
      if (!transparent) { ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise(r => c.toBlob(r, "image/png"));
      // Safari needs the ClipboardItem constructed synchronously with a
      // promise, but Chrome/Firefox accept a resolved blob. This form works
      // in all three.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return `${c.width}×${c.height}`;
    } finally { URL.revokeObjectURL(url); }
  },

  async copySVG() {
    const got = this._src.svgString({});
    if (!got || !got.str) throw new Error("Nothing to copy.");
    await (window.FCClip ? window.FCClip.write : navigator.clipboard.writeText.bind(navigator.clipboard))(got.str);
    return got.str.length;
  },

  /* ---------- text formats: diagrams as code ---------- */

  _safeId(s, i) {
    const t = String(s || "").trim().replace(/[^\w]+/g, "_").replace(/^_+|_+$/g, "");
    return t && /^[A-Za-z_]/.test(t) ? t.slice(0, 40) : "n" + i;
  },

  toMermaid() {
    if (!this._graph) return null;
    const g = this._graph();
    if (!g || !g.nodes.length) return null;
    const ids = new Map();
    g.nodes.forEach((n, i) => ids.set(n.id, this._safeId(n.label || n.id, i)));
    const seen = new Set();
    const lines = ["flowchart TD"];
    for (const n of g.nodes) {
      let id = ids.get(n.id);
      while (seen.has(id)) id = id + "_";      // Mermaid ids must be unique
      seen.add(id); ids.set(n.id, id);
      const label = String(n.label || n.id).replace(/"/g, "'").replace(/\n/g, "<br/>");
      lines.push(`    ${id}["${label}"]`);
    }
    for (const e of (g.edges || [])) {
      const a = ids.get(e.from), b = ids.get(e.to);
      if (!a || !b) continue;                   // drop dangling edges
      const lbl = e.label ? `|${String(e.label).replace(/[|"]/g, "")}|` : "";
      lines.push(`    ${a} -->${lbl} ${b}`);
    }
    return lines.join("\n");
  },

  toDOT() {
    if (!this._graph) return null;
    const g = this._graph();
    if (!g || !g.nodes.length) return null;
    const ids = new Map();
    g.nodes.forEach((n, i) => ids.set(n.id, this._safeId(n.label || n.id, i)));
    const seen = new Set();
    const esc = s => String(s || "").replace(/"/g, '\\"').replace(/\n/g, "\\n");
    const lines = ["digraph G {", "  rankdir=TB;", '  node [shape=box style=rounded fontname="Inter"];'];
    for (const n of g.nodes) {
      let id = ids.get(n.id);
      while (seen.has(id)) id = id + "_";
      seen.add(id); ids.set(n.id, id);
      lines.push(`  ${id} [label="${esc(n.label || n.id)}"];`);
    }
    for (const e of (g.edges || [])) {
      const a = ids.get(e.from), b = ids.get(e.to);
      if (!a || !b) continue;
      lines.push(`  ${a} -> ${b}${e.label ? ` [label="${esc(e.label)}"]` : ""};`);
    }
    lines.push("}");
    return lines.join("\n");
  },

  /* ---------- embed ---------- */

  embedSnippet(projectId) {
    const base = location.href.split("?")[0];
    const url = `${base}?share=${projectId}&embed=1`;
    return {
      url,
      iframe: `<iframe src="${url}" width="100%" height="520" style="border:1px solid #E3E6EE;border-radius:12px" loading="lazy" title="FlowCraft diagram"></iframe>`,
      markdown: `[View diagram](${url})`
    };
  },

  /* ---------- UI ---------- */

  open(projectId, { isPublic = false } = {}) {
    const mermaid = this.toMermaid();
    const dot = this.toDOT();
    const em = null;      // a live link needs a website; on the desktop the project is a file

    const row = (id, name, note) => `
      <button class="tbtn fcSO" data-a="${id}"
        style="display:block;width:100%;text-align:left;padding:10px 11px;margin-bottom:6px;
               border:1px solid #E3E6EE;border-radius:10px;background:#fff;cursor:pointer">
        <div style="font-size:13.5px;font-weight:600;color:#171A21">${name}</div>
        <div style="font-size:11.5px;color:#8B93A5;margin-top:2px">${note}</div>
      </button>`;

    FCDialog.modal("Copy", `
      <div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8B93A5;margin-bottom:8px">Clipboard</div>
      ${row("png", "Copy as image", "Paste straight into Slack, Notion, Docs or a deck")}
      ${row("pngT", "Copy as transparent image", "For dark backgrounds and overlays")}
      ${row("svg", "Copy SVG markup", "Vector — paste into Figma or an HTML page")}

      ${(mermaid || dot) ? `
      <div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8B93A5;margin:16px 0 8px">Diagram as code</div>
      ${mermaid ? row("mermaid", "Copy as Mermaid", "Renders natively in GitHub, GitLab and Notion") : ""}
      ${dot ? row("dot", "Copy as Graphviz DOT", "Version-controllable text, renders anywhere") : ""}` : ""}

      ${em ? `
      <div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8B93A5;margin:16px 0 8px">Live embed</div>
      <p style="font-size:12px;color:#6B7385;line-height:1.5;margin-bottom:8px">
        ${isPublic
          ? "Always shows the current version — edits appear without re-uploading anything."
          : "<b>Link sharing is off.</b> Turn it on in Share, or the embed will show nothing to other people."}
      </p>
      ${row("iframe", "Copy embed code", "iframe for Notion, Confluence or any web page")}
      ${row("mdlink", "Copy Markdown link", "For READMEs and issue threads")}` : ""}

      <div id="fcSOMsg" style="display:none;font-size:12.5px;padding:9px 11px;border-radius:8px;margin-top:10px"></div>`);

    const msg = (k, t) => {
      const m = document.getElementById("fcSOMsg");
      m.style.display = "block";
      m.style.background = k === "err" ? "#FEECEC" : "#E7F6EE";
      m.style.color = k === "err" ? "#B42318" : "#1B7A48";
      m.textContent = t;
    };

    document.querySelectorAll(".fcSO").forEach(b => b.onclick = async () => {
      try {
        const a = b.dataset.a;
        if (a === "png")      msg("ok", `Image copied (${await this.copyPNG({ scale: 2 })}px). Paste anywhere.`);
        if (a === "pngT")     msg("ok", `Transparent image copied (${await this.copyPNG({ scale: 2, transparent: true })}px).`);
        if (a === "svg")     { await this.copySVG(); msg("ok", "SVG markup copied."); }
        if (a === "mermaid") { await (window.FCClip ? window.FCClip.write : navigator.clipboard.writeText.bind(navigator.clipboard))(mermaid); msg("ok", "Mermaid copied — paste into a ```mermaid block."); }
        if (a === "dot")     { await (window.FCClip ? window.FCClip.write : navigator.clipboard.writeText.bind(navigator.clipboard))(dot); msg("ok", "DOT copied."); }
        if (a === "iframe")  { await (window.FCClip ? window.FCClip.write : navigator.clipboard.writeText.bind(navigator.clipboard))(em.iframe); msg("ok", "Embed code copied."); }
        if (a === "mdlink")  { await (window.FCClip ? window.FCClip.write : navigator.clipboard.writeText.bind(navigator.clipboard))(em.markdown); msg("ok", "Markdown link copied."); }
      } catch (e) { msg("err", e.message || "Copy failed."); }
    });
  }
};

window.FCShareOut = FCShareOut;
