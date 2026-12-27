/* ============================================================
 * flowcraft-uikit.js — capabilities that should exist in every tool
 *
 *   FCGuides  — smart alignment guides + snapping (Pro was missing these)
 *   FCArrange — align / distribute / tidy
 *   FCTokens  — document colour palette; recolour everything at once
 *   FCPrefs   — one preferences store (grid, snap, theme, units)
 *   FCTheme   — dark mode for every tool, not just Pro
 * ============================================================ */

/* ============================================================
 * FCPrefs — per-user settings, persisted locally
 * ============================================================ */
export const FCPrefs = {
  KEY: "flowcraft-prefs",
  _d: null,
  defaults: {
    theme: "auto",        // auto | light | dark
    snap: true,
    snapTolerance: 6,
    grid: true,
    gridSize: 20,
    showGuides: true,
    autosaveMs: 1500,
    units: "px",
  },
  load() {
    if (this._d) return this._d;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(this.KEY) || "{}"); } catch (e) {}
    this._d = { ...this.defaults, ...saved };
    return this._d;
  },
  get(k) { return this.load()[k]; },
  set(k, v) {
    this.load()[k] = v;
    try { localStorage.setItem(this.KEY, JSON.stringify(this._d)); } catch (e) {}
    this._emit(k, v);
    return v;
  },
  _subs: [],
  onChange(fn) { this._subs.push(fn); },
  _emit(k, v) { this._subs.forEach(f => { try { f(k, v); } catch (e) {} }); },

  open() {
    const d = this.load();
    const row = (label, ctrl) => `
      <div style="display:flex;align-items:center;gap:12px;padding:9px 0;border-bottom:1px solid #EEF0F5">
        <span style="flex:1;font-size:13.5px;color:#171A21">${label}</span>${ctrl}
      </div>`;
    const html =
      row("Theme", `<select id="pfTheme" style="height:32px;border:1px solid #D3D8E3;border-radius:8px;font-size:13px">
            ${["auto", "light", "dark"].map(v => `<option value="${v}" ${d.theme === v ? "selected" : ""}>${v}</option>`).join("")}
          </select>`) +
      row("Snap to objects", `<input type="checkbox" id="pfSnap" ${d.snap ? "checked" : ""}>`) +
      row("Show alignment guides", `<input type="checkbox" id="pfGuides" ${d.showGuides ? "checked" : ""}>`) +
      row("Show grid", `<input type="checkbox" id="pfGrid" ${d.grid ? "checked" : ""}>`) +
      row("Grid size", `<input type="number" id="pfGridSize" value="${d.gridSize}" min="2" max="200"
            style="width:74px;height:32px;padding:0 8px;border:1px solid #D3D8E3;border-radius:8px;font-size:13px">`) +
      row("Autosave delay (ms)", `<input type="number" id="pfAuto" value="${d.autosaveMs}" min="500" max="10000" step="100"
            style="width:84px;height:32px;padding:0 8px;border:1px solid #D3D8E3;border-radius:8px;font-size:13px">`);
    window.FCDialog.modal("Preferences", html);
    const bind = (id, key, prop = "value", cast = v => v) => {
      const el = document.getElementById(id);
      if (el) el.onchange = () => this.set(key, cast(prop === "checked" ? el.checked : el.value));
    };
    bind("pfTheme", "theme");
    bind("pfSnap", "snap", "checked");
    bind("pfGuides", "showGuides", "checked");
    bind("pfGrid", "grid", "checked");
    bind("pfGridSize", "gridSize", "value", Number);
    bind("pfAuto", "autosaveMs", "value", Number);
  }
};

/* ============================================================
 * FCTheme — dark mode everywhere
 * ============================================================ */
export const FCTheme = {
  apply(mode) {
    const m = mode || FCPrefs.get("theme") || "auto";
    const dark = m === "dark" ||
      (m === "auto" && window.matchMedia &&
       window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-fc-theme", dark ? "dark" : "light");
    if (!document.getElementById("fcThemeCSS")) {
      const st = document.createElement("style");
      st.id = "fcThemeCSS";
      // Only remaps the shared design tokens, so each tool keeps its own layout.
      st.textContent = `
        [data-fc-theme="dark"]{
          --ink:#E8EAF0; --ink-2:#AAB2C2; --ink-3:#7C8496;
          --panel:#1B1E26; --canvas:#12141A; --border:#2B2F3A; --border-2:#363B48;
          --field:#22262F; --accent-soft:#1E2A4A;
        }
        [data-fc-theme="dark"] body{ background:var(--canvas); color:var(--ink); }
        [data-fc-theme="dark"] .tbtn{ background:var(--panel); color:var(--ink); border-color:var(--border-2); }
        [data-fc-theme="dark"] #fcModal > div{ background:var(--panel); border-color:var(--border); color:var(--ink); }
        [data-fc-theme="dark"] #fcPal > div{ background:var(--panel); border-color:var(--border); }
        [data-fc-theme="dark"] #fcPalIn{ background:var(--panel); color:var(--ink); }
        [data-fc-theme="dark"] input,[data-fc-theme="dark"] select,[data-fc-theme="dark"] textarea{
          background:var(--field); color:var(--ink); border-color:var(--border-2); }
      `;
      document.head.appendChild(st);
    }
    return dark;
  },
  init() {
    this.apply();
    if (window.matchMedia) {
      window.matchMedia("(prefers-color-scheme: dark)")
        .addEventListener("change", () => {
          if (FCPrefs.get("theme") === "auto") this.apply();
        });
    }
    FCPrefs.onChange(k => { if (k === "theme") this.apply(); });
  },
  toggle() {
    const cur = document.documentElement.getAttribute("data-fc-theme");
    FCPrefs.set("theme", cur === "dark" ? "light" : "dark");
  }
};

/* ============================================================
 * FCGuides — smart alignment guides
 *
 * Pure geometry, no DOM assumptions beyond an SVG/HTML overlay the
 * tool provides. Returns the snap delta so the caller stays in charge
 * of actually moving anything.
 * ============================================================ */
export const FCGuides = {
  /**
   * compute(moving, others, opts)
   *   moving : {x,y,w,h}                  — box being dragged (doc space)
   *   others : [{id,x,y,w,h}]             — candidate boxes to align against
   * returns { dx, dy, guides:[{type:'v'|'h', at, from, to}] }
   */
  compute(moving, others, { tolerance = 6, canvas = null } = {}) {
    const g = [];
    let dx = 0, dy = 0;
    let bestV = tolerance + 1, bestH = tolerance + 1;

    const mv = { l: moving.x, c: moving.x + moving.w / 2, r: moving.x + moving.w,
                 t: moving.y, m: moving.y + moving.h / 2, b: moving.y + moving.h };

    const consider = (mine, theirs, axis, span) => {
      const d = theirs - mine;
      const ad = Math.abs(d);
      if (ad > tolerance) return;
      if (axis === "v" && ad < bestV) { bestV = ad; dx = d; }
      if (axis === "h" && ad < bestH) { bestH = ad; dy = d; }
    };

    for (const o of others) {
      if (!o || o === moving) continue;
      const ov = { l: o.x, c: o.x + o.w / 2, r: o.x + o.w,
                   t: o.y, m: o.y + o.h / 2, b: o.y + o.h };
      // vertical alignments (affect x)
      consider(mv.l, ov.l, "v"); consider(mv.c, ov.c, "v"); consider(mv.r, ov.r, "v");
      consider(mv.l, ov.r, "v"); consider(mv.r, ov.l, "v");
      // horizontal alignments (affect y)
      consider(mv.t, ov.t, "h"); consider(mv.m, ov.m, "h"); consider(mv.b, ov.b, "h");
      consider(mv.t, ov.b, "h"); consider(mv.b, ov.t, "h");
    }

    // Canvas centre lines are useful anchors too.
    if (canvas) {
      consider(mv.c, canvas.w / 2, "v");
      consider(mv.m, canvas.h / 2, "h");
    }

    // Build guide lines for whatever we actually snapped to.
    const snapped = { x: moving.x + dx, y: moving.y + dy, w: moving.w, h: moving.h };
    const sv = { l: snapped.x, c: snapped.x + snapped.w / 2, r: snapped.x + snapped.w };
    const sh = { t: snapped.y, m: snapped.y + snapped.h / 2, b: snapped.y + snapped.h };
    for (const o of others) {
      if (!o || o === moving) continue;
      const ov = { l: o.x, c: o.x + o.w / 2, r: o.x + o.w,
                   t: o.y, m: o.y + o.h / 2, b: o.y + o.h };
      [["l", "l"], ["c", "c"], ["r", "r"], ["l", "r"], ["r", "l"]].forEach(([a, b]) => {
        if (Math.abs(sv[a] - ov[b]) < 0.5)
          g.push({ type: "v", at: ov[b],
                   from: Math.min(snapped.y, o.y), to: Math.max(snapped.y + snapped.h, o.y + o.h) });
      });
      [["t", "t"], ["m", "m"], ["b", "b"], ["t", "b"], ["b", "t"]].forEach(([a, b]) => {
        if (Math.abs(sh[a] - ov[b]) < 0.5)
          g.push({ type: "h", at: ov[b],
                   from: Math.min(snapped.x, o.x), to: Math.max(snapped.x + snapped.w, o.x + o.w) });
      });
    }
    // de-dupe
    const seen = new Set();
    const guides = g.filter(x => {
      const k = x.type + ":" + Math.round(x.at);
      if (seen.has(k)) return false;
      seen.add(k); return true;
    });
    return { dx, dy, guides };
  },

  /** Render guides into an SVG element the tool owns. */
  paint(svgEl, guides, toScreen) {
    if (!svgEl) return;
    if (!guides || !guides.length) { svgEl.innerHTML = ""; return; }
    svgEl.innerHTML = guides.map(g => {
      if (g.type === "v") {
        const a = toScreen(g.at, g.from), b = toScreen(g.at, g.to);
        return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"
                 stroke="#E5484D" stroke-width="1" stroke-dasharray="4 3" />`;
      }
      const a = toScreen(g.from, g.at), b = toScreen(g.to, g.at);
      return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"
               stroke="#E5484D" stroke-width="1" stroke-dasharray="4 3" />`;
    }).join("");
  },
  clear(svgEl) { if (svgEl) svgEl.innerHTML = ""; }
};

/* ============================================================
 * FCArrange — align / distribute
 * ============================================================ */
export const FCArrange = {
  /** align(boxes, how) -> [{id,x,y}] positions to apply */
  align(boxes, how) {
    if (boxes.length < 2) return [];
    const L = Math.min(...boxes.map(b => b.x));
    const R = Math.max(...boxes.map(b => b.x + b.w));
    const T = Math.min(...boxes.map(b => b.y));
    const B = Math.max(...boxes.map(b => b.y + b.h));
    const CX = (L + R) / 2, CY = (T + B) / 2;
    return boxes.map(b => {
      let { x, y } = b;
      if (how === "left") x = L;
      else if (how === "right") x = R - b.w;
      else if (how === "hcenter") x = CX - b.w / 2;
      else if (how === "top") y = T;
      else if (how === "bottom") y = B - b.h;
      else if (how === "vcenter") y = CY - b.h / 2;
      return { id: b.id, x, y };
    });
  },

  /** Even spacing between edges along an axis. */
  distribute(boxes, axis = "h") {
    if (boxes.length < 3) return [];
    const k = axis === "h" ? "x" : "y";
    const d = axis === "h" ? "w" : "h";
    const s = [...boxes].sort((a, b) => a[k] - b[k]);
    const first = s[0], last = s[s.length - 1];
    const span = (last[k] + last[d]) - first[k];
    const total = s.reduce((n, b) => n + b[d], 0);
    const gap = (span - total) / (s.length - 1);
    let cursor = first[k];
    return s.map((b, i) => {
      const pos = i === 0 ? b[k] : cursor;
      cursor = pos + b[d] + gap;
      return { id: b.id, [k]: pos };
    });
  },

  /** Equal gaps regardless of current spread. */
  tidy(boxes, axis = "h", gap = 24) {
    const k = axis === "h" ? "x" : "y";
    const d = axis === "h" ? "w" : "h";
    const s = [...boxes].sort((a, b) => a[k] - b[k]);
    let cursor = s.length ? s[0][k] : 0;
    return s.map(b => {
      const pos = cursor;
      cursor += b[d] + gap;
      return { id: b.id, [k]: pos };
    });
  }
};

/* ============================================================
 * FCTokens — document colour palette
 *
 * Stored on the document as doc.tokens = {name: hex}. Elements
 * reference a token; changing the token restyles everything at once.
 * ============================================================ */
export const FCTokens = {
  DEFAULT: {
    primary: "#3D6BFF", accent: "#7A5CFF", ink: "#171A21",
    muted: "#8B93A5", surface: "#FFFFFF", line: "#E3E6EE"
  },

  ensure(doc) {
    if (!doc.tokens) doc.tokens = { ...this.DEFAULT };
    return doc.tokens;
  },

  /** Swap every literal use of `from` to `to` across the given fields. */
  recolor(elements, from, to, fields = ["fill", "stroke", "color"]) {
    let n = 0;
    const norm = c => String(c || "").trim().toLowerCase();
    for (const el of elements) {
      for (const f of fields) {
        if (el[f] && norm(el[f]) === norm(from)) { el[f] = to; n++; }
        if (el.props && el.props[f] && norm(el.props[f]) === norm(from)) { el.props[f] = to; n++; }
      }
    }
    return n;
  },

  /** Every colour actually used, most frequent first. */
  used(elements, fields = ["fill", "stroke", "color"]) {
    const count = new Map();
    for (const el of elements) {
      for (const f of fields) {
        const v = el[f] || (el.props && el.props[f]);
        if (typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v.trim())) {
          const k = v.trim().toLowerCase();
          count.set(k, (count.get(k) || 0) + 1);
        }
      }
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => ({ color: c, count: n }));
  },

  open(doc, elements, onChange) {
    const tk = this.ensure(doc);
    const used = this.used(elements);
    const swatch = (c, label, extra = "") =>
      `<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #EEF0F5">
         <span style="width:24px;height:24px;border-radius:6px;background:${c};border:1px solid #00000018"></span>
         <span style="flex:1;font-size:13px">${label}</span>${extra}
       </div>`;
    window.FCDialog.modal("Colours", `
      <div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8B93A5;margin-bottom:6px">Theme</div>
      ${Object.entries(tk).map(([k, v]) => swatch(v, k,
        `<input type="color" class="fcTok" data-k="${k}" value="${v}"
           style="width:36px;height:28px;border:none;background:none;cursor:pointer">`)).join("")}
      <div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8B93A5;margin:16px 0 6px">
        Used in this document</div>
      ${used.length ? used.slice(0, 12).map(u => swatch(u.color, `${u.color} · ${u.count}×`,
        `<input type="color" class="fcSwap" data-from="${u.color}" value="${u.color}"
           style="width:36px;height:28px;border:none;background:none;cursor:pointer">`)).join("")
        : "<p style='color:#8B93A5;font-size:12.5px'>No colours detected.</p>"}
      <p style="color:#8B93A5;font-size:12px;margin-top:12px;line-height:1.5">
        Changing a swatch on the right recolours every element currently using it.</p>`);

    document.querySelectorAll(".fcTok").forEach(i => i.onchange = () => {
      tk[i.dataset.k] = i.value; onChange && onChange();
    });
    document.querySelectorAll(".fcSwap").forEach(i => i.onchange = () => {
      const n = this.recolor(elements, i.dataset.from, i.value);
      i.dataset.from = i.value;
      onChange && onChange(n);
    });
  }
};

Object.assign(window, { FCPrefs, FCTheme, FCGuides, FCArrange, FCTokens });
