/* ============================================================
 * flowcraft-bridge.js — universal "Send to →" between tools
 *
 * Before: data→pro and pro→poster were hardcoded, and schema/proto
 * were dead ends. This generalises the handoff into a graph, with a
 * converter per (source → target) pair.
 *
 * A tool registers what it can emit and what it can accept, then the
 * router builds the menu automatically.
 * ============================================================ */

import { FCDialog } from "./flowcraft-extras.js";

const KEY = "flowcraft-bridge";

export const TOOL_META = {
  pro:    { file: "flowcraft-pro.html",    name: "FlowCraft Pro", ic: "🧩" },
  proto:  { file: "flowcraft-proto.html",  name: "App Prototyper", ic: "📱" },
  poster: { file: "flowcraft-poster.html", name: "Academic Poster", ic: "🎓" },
  schema: { file: "flowcraft-schema.html", name: "Schema Designer", ic: "🗄" },
  data:   { file: "flowcraft-data.html",   name: "Data Explorer", ic: "📊" },
  photo:  { file: "flowcraft-photo.html",  name: "FlowCraft Photo", ic: "📷" },
};

/* ------------------------------------------------------------
 * Converters: source tool -> target tool.
 * Each returns a payload in the TARGET's import shape.
 * Keeping these in one file (rather than scattered across tools)
 * means adding a pair is a single edit.
 * ------------------------------------------------------------ */

const RECT = (x, y, w, h, extra = {}) => ({
  t: "rect", x, y, w, h, radius: 8,
  fill: "#FFFFFF", stroke: "#3D6BFF", text: "", ...extra
});

export const CONVERTERS = {
  /* ---- Schema → Pro : tables become labelled boxes, relations become connectors ---- */
  "schema>pro": doc => {
    const shapes = [], conns = [];
    (doc.tables || []).forEach((t, i) => {
      // Schema stores fields as {n:name, t:type}
      const fields = (t.fields || []).map(f =>
        `${f.pk ? "🔑 " : ""}${f.n || f.name || ""}${(f.t || f.type) ? " : " + (f.t || f.type) : ""}`).join("\n");
      shapes.push(RECT(
        t.x ?? (60 + (i % 4) * 240), t.y ?? (60 + Math.floor(i / 4) * 200),
        200, Math.max(70, 34 + (t.fields || []).length * 18),
        { id: "s_" + t.id, text: (t.name || "table") + "\n" + fields,
          align: "left", bold: false, fill: "#F7F9FF" }
      ));
    });
    (doc.rels || []).forEach((r, i) => {
      conns.push({
        id: "c_" + (r.id || i),
        from: "s_" + (r.from?.table), to: "s_" + (r.to?.table),
        label: r.card || "", arrow: "end"
      });
    });
    return { shapes, conns };
  },

  /* ---- Schema → Poster : one text layer holding the whole schema ---- */
  "schema>poster": doc => {
    const lines = (doc.tables || []).map(t =>
      `${t.name}\n` + (t.fields || []).map(f => `  • ${f.n || f.name}: ${f.t || f.type || "text"}`).join("\n")
    ).join("\n\n");
    return { layers: [{ type: "text", w: 900, h: 700,
      props: { name: "Schema", text: lines, size: 26, lineHeight: 1.4,
               color: "#171A21", font: "'Courier New', monospace" } }] };
  },

  /* ---- Proto → Pro : screens become boxes, tap-links become connectors ---- */
  "proto>pro": doc => {
    const shapes = [], conns = [];
    (doc.screens || []).forEach((s, i) => {
      shapes.push(RECT(
        60 + (i % 5) * 330, 80 + Math.floor(i / 5) * 300, 170, 220,
        { id: "s_" + s.id, text: s.name || `Screen ${i + 1}`,
          radius: 14, fill: "#FAFBFF" }
      ));
    });
    (doc.links || []).forEach(L => {
      const s = (doc.screens || []).find(z => z.id === L.from?.screen);
      const c = s && (s.comps || []).find(z => z.id === L.from.comp);
      if (s) conns.push({
        id: "c_" + L.id, from: "s_" + s.id, to: "s_" + L.to,
        label: String((c && c.text) || "tap").slice(0, 24), arrow: "end"
      });
    });
    return { shapes, conns };
  },

  /* ---- Proto → Poster : screens as a labelled grid of frames ---- */
  "proto>poster": doc => ({
    layers: (doc.screens || []).slice(0, 12).map((s, i) => ({
      type: "rect", x: 80 + (i % 4) * 320, y: 120 + Math.floor(i / 4) * 460,
      w: 280, h: 420,
      props: { name: s.name || `Screen ${i + 1}`, fill: "#FFFFFF",
               stroke: "#D3D8E3", radius: 18 }
    }))
  }),

  /* ---- Pro → Proto : boxes become screens ---- */
  "pro>proto": doc => {
    const page = (doc.pages && doc.pages[doc.cur || 0]) || doc.pages?.[0];
    const shapes = page?.state?.shapes || doc.shapes || [];
    return {
      screens: shapes.slice(0, 20).map((s, i) => ({
        id: "sc_" + (s.id ?? i),
        name: (s.text || `Screen ${i + 1}`).split("\n")[0].slice(0, 40),
        w: 320, h: 640, comps: []
      }))
    };
  },

  /* ---- Pro → Schema : boxes become tables ---- */
  "pro>schema": doc => {
    const page = (doc.pages && doc.pages[doc.cur || 0]) || doc.pages?.[0];
    const shapes = page?.state?.shapes || doc.shapes || [];
    return {
      tables: shapes.slice(0, 24).map((s, i) => {
        const lines = String(s.text || "").split("\n").filter(Boolean);
        return {
          id: "t_" + (s.id ?? i),
          name: (lines[0] || `table_${i + 1}`).replace(/[^\w]+/g, "_").toLowerCase(),
          x: s.x ?? 60 + (i % 4) * 240, y: s.y ?? 60 + Math.floor(i / 4) * 200,
          fields: lines.slice(1).map((l, j) => ({
            id: `f_${i}_${j}`,
            // Schema's field shape is {n, t} — emit that, not {name, type}.
            n: l.replace(/^[•\-\s🔑]+/, "").split(":")[0].trim().replace(/[^\w]+/g, "_") || `col_${j}`,
            t: (l.split(":")[1] || "text").trim() || "text",
            pk: j === 0, nn: j === 0
          }))
        };
      }),
      rels: []
    };
  },
};

/* ------------------------------------------------------------
 * Router
 * ------------------------------------------------------------ */
export const FCBridge = {
  _tool: null,
  _getDoc: null,

  /** init({ tool, getDoc }) — getDoc() returns the current document. */
  init({ tool, getDoc }) {
    this._tool = tool;
    this._getDoc = getDoc;
    return this;
  },

  /** Which targets can this tool reach? */
  targets() {
    return Object.keys(TOOL_META).filter(t =>
      t !== this._tool && CONVERTERS[`${this._tool}>${t}`]);
  },

  /** Queue a payload and navigate to the target tool. */
  send(target, { newDoc = false } = {}) {
    const conv = CONVERTERS[`${this._tool}>${target}`];
    if (!conv) return false;
    let payload;
    try { payload = conv(this._getDoc()); }
    catch (e) { alert("Could not convert: " + (e.message || e)); return false; }

    try {
      localStorage.setItem(KEY, JSON.stringify({
        from: this._tool, to: target, payload, ts: Date.now()
      }));
    } catch (e) { alert("Handoff too large for browser storage."); return false; }

    location.href = TOOL_META[target].file + (newDoc ? "?new=1" : "");
    return true;
  },

  /**
   * Called by the receiving tool. Returns the payload meant for it,
   * or null. Consumes the queue so it can't be applied twice.
   */
  receive(tool) {
    let raw;
    try { raw = localStorage.getItem(KEY); } catch (e) { return null; }
    if (!raw) return null;
    let m;
    try { m = JSON.parse(raw); } catch (e) { localStorage.removeItem(KEY); return null; }
    if (!m || m.to !== tool) return null;
    // Stale handoffs (> 5 min) are almost certainly abandoned.
    if (Date.now() - (m.ts || 0) > 300000) { localStorage.removeItem(KEY); return null; }
    localStorage.removeItem(KEY);
    return m;
  },

  /** Menu of destinations. */
  openMenu() {
    const t = this.targets();
    if (!t.length) {
      FCDialog.modal("Send to", "<p style='color:#8B93A5'>No other tool can take this yet.</p>" + (window.FCShelf ? SHELF : ""));
      if (window.FCShelf) document.getElementById("fcSendShelf").onclick = () => { FCDialog.close(); FCShelf.open(); };
      return;
    }
    FCDialog.modal("Send to", `
      <p style="color:#4A5160;font-size:13px;line-height:1.5;margin-bottom:14px">
        Convert what's on screen and open it in another FlowCraft tool.
        Your current project stays untouched.
      </p>
      ${t.map(k => `
        <button class="tbtn fcSendTo" data-t="${k}"
          style="display:flex;align-items:center;gap:11px;width:100%;text-align:left;
                 padding:11px;margin-bottom:7px;border:1px solid #E3E6EE;border-radius:10px;background:#fff">
          <span style="font-size:19px">${TOOL_META[k].ic}</span>
          <span style="flex:1;font-size:13.5px;font-weight:600">${TOOL_META[k].name}</span>
          <span style="color:#8B93A5">→</span>
        </button>`).join("")}
      <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:#4A5160;margin-top:10px;cursor:pointer">
        <input type="checkbox" id="fcSendNew" checked> Open as a new project
      </label>
      ${window.FCShelf ? SHELF : ""}`);
    if (window.FCShelf) document.getElementById("fcSendShelf").onclick = () => { FCDialog.close(); FCShelf.open(); };
    document.querySelectorAll(".fcSendTo").forEach(b => b.onclick = () => {
      this.send(b.dataset.t, { newDoc: document.getElementById("fcSendNew").checked });
    });
  }
};

/* the library beside this program, see flowcraft-shelf.js */
const SHELF = `<button class="tbtn" id="fcSendShelf" style="display:flex;align-items:center;gap:11px;width:100%;height:auto;text-align:left;padding:11px;margin-top:14px;border:1px solid #E3E6EE;border-radius:10px;background:#fff">
  <span style="font-size:19px" aria-hidden="true">📚</span><span style="flex:1;font-size:13.5px;font-weight:600">Put on my shelves<br><span style="font-weight:400;color:#4A5160">Papershelf, as a book that opens here again</span></span></button>`;

window.FCBridge = FCBridge;
