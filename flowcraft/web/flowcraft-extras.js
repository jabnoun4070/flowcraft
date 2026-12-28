/* ============================================================
 * flowcraft-extras.js — shared upgrades for every FlowCraft tool
 *
 * Loaded by each tool AFTER its cloud controller. Provides:
 *   1. FCFonts   — user-installed fonts (upload / Google Fonts), IndexedDB
 *   2. FCPalette — Ctrl/Cmd+K command palette over registered actions
 *   3. FCDialog  — promise-based replacements for prompt/confirm
 *   4. FCQueue   — offline save queue with backoff + restore
 *   5. FCStatus  — persistent saved/editing/failed indicator
 *   6. FCSize    — payload size guard
 *   7. FCA11y    — toolbar roles + keyboard traversal
 *
 * Nothing here depends on a build step. No external packages.
 * ============================================================ */

/* ------------------------------------------------------------
 * Tiny IndexedDB helper (fonts can be multi-MB; localStorage can't hold them)
 * ------------------------------------------------------------ */
const IDB_NAME = "flowcraft-extras";
const IDB_STORE = "fonts";

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(IDB_NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE, { keyPath: "id" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbAll() {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(IDB_STORE, "readonly").objectStore(IDB_STORE).getAll();
    tx.onsuccess = () => res(tx.result || []);
    tx.onerror = () => rej(tx.error);
  });
}
async function idbPut(rec) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(IDB_STORE, "readwrite").objectStore(IDB_STORE).put(rec);
    tx.onsuccess = () => res(rec);
    tx.onerror = () => rej(tx.error);
  });
}
async function idbDel(id) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(IDB_STORE, "readwrite").objectStore(IDB_STORE).delete(id);
    tx.onsuccess = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

const esc = t => String(t ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  // Quotes matter: this output also lands inside HTML attributes
  // (title=, value=, placeholder=), where an unescaped " lets a crafted
  // column name or project title break out and add an event handler.
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/* ============================================================
 * 1. FCFonts — user font manager
 * ============================================================ */
export const FCFonts = {
  installed: [],   // [{id, name, stack, source, dataUrl?, href?}]
  _listeners: [],

  onChange(fn) { this._listeners.push(fn); },
  _emit() { this._listeners.forEach(f => { try { f(this.installed); } catch (e) {} }); },

  /** Load every saved font and inject it into the page. */
  async init() {
    try { this.installed = await idbAll(); } catch (e) { this.installed = []; }
    this.installed.sort((a, b) => a.name.localeCompare(b.name));
    for (const f of this.installed) this._inject(f);
    // Give layout a beat to apply newly-available faces.
    if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }
    this._emit();
    this.askComputer();
    return this.installed;
  },

  _inject(f) {
    const elId = "fcfont-" + f.id;
    if (document.getElementById(elId)) return;
    if (f.source === "google" && f.href) {
      const link = document.createElement("link");
      link.id = elId; link.rel = "stylesheet"; link.href = f.href;
      document.head.appendChild(link);
    } else if (f.dataUrl) {
      const st = document.createElement("style");
      st.id = elId;
      st.textContent = `@font-face{font-family:"${f.name}";src:url("${f.dataUrl}");font-display:swap}`;
      document.head.appendChild(st);
    }
  },

  /** Install from a user-picked file (.ttf/.otf/.woff/.woff2). */
  async addFile(file) {
    const okExt = /\.(ttf|otf|woff2?|ttc)$/i.test(file.name);
    if (!okExt) throw new Error("Use a .ttf, .otf, .woff or .woff2 file.");
    if (file.size > 8 * 1024 * 1024) throw new Error("Font is larger than 8 MB.");
    const dataUrl = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => rej(new Error("Could not read that file."));
      r.readAsDataURL(file);
    });
    const name = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
    if (this.installed.some(f => f.name.toLowerCase() === name.toLowerCase()))
      throw new Error(`"${name}" is already installed.`);
    const rec = {
      id: "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, stack: `"${name}", sans-serif`, source: "file", dataUrl
    };
    await idbPut(rec);
    this.installed.push(rec);
    this.installed.sort((a, b) => a.name.localeCompare(b.name));
    this._inject(rec);
    if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }
    this._emit();
    return rec;
  },

  /** Install a Google Font by family name. */
  async addGoogle(family) {
    const fam = String(family || "").trim();
    if (!fam) throw new Error("Type a font family name.");
    if (this.installed.some(f => f.name.toLowerCase() === fam.toLowerCase()))
      throw new Error(`"${fam}" is already installed.`);
    const href = "https://fonts.googleapis.com/css2?family=" +
      encodeURIComponent(fam).replace(/%20/g, "+") + ":wght@300;400;500;600;700;800;900&display=swap";
    // Verify the family actually exists before saving it.
    const ok = await new Promise(res => {
      const l = document.createElement("link");
      l.rel = "stylesheet"; l.href = href;
      l.onload = () => res(true); l.onerror = () => res(false);
      document.head.appendChild(l);
      setTimeout(() => res(true), 3500); // network slow: accept optimistically
    });
    if (!ok) throw new Error(`Google Fonts has no family called "${fam}".`);
    const rec = {
      id: "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: fam, stack: `"${fam}", sans-serif`, source: "google", href
    };
    await idbPut(rec);
    this.installed.push(rec);
    this.installed.sort((a, b) => a.name.localeCompare(b.name));
    this._inject(rec);
    if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }
    this._emit();
    return rec;
  },

  async remove(id) {
    await idbDel(id);
    this.installed = this.installed.filter(f => f.id !== id);
    const el = document.getElementById("fcfont-" + id);
    if (el) el.remove();
    this._emit();
  },

  /** [stack,label] pairs, shaped like each tool's built-in FONTS array. */
  asPairs() { const own = new Set(this.installed.map(f => f.name.toLowerCase())); return this.installed.map(f => [f.stack, f.name + " ⬦"]).concat(this.computer.filter(n => !own.has(n.toLowerCase())).map(n => [`"${n.replace(/["\\<>]/g, "")}", sans-serif`, n])); },

  /** The fonts of this computer, by name. The program lists them; none is sent anywhere. */
  computer: [],
  async askComputer() { try { const r = await fetch("/api/fonts"); if (!r.ok) return; const l = (await r.json()).families || []; if (l.length) { this.computer = l; this._emit(); } } catch (e) {} },

  _cssCache: new Map(),

  /**
   * Guarantee that the given font stacks are actually DECODED and ready to use
   * for measurement/layout — not merely declared via @font-face.
   *
   * Injecting a face as `@font-face` CSS makes it available eventually, but the
   * browser lays text out with a fallback until the bytes decode. For live
   * editing that's fine (font-display:swap repaints). For EXPORT it is not: the
   * poster is measured once, wrapped to fit each text box, and rasterised — if
   * that happens before the real font decodes, Arabic/þ wide fallbacks wrap
   * differently and the overflow line is clipped ("الطاولة الكبيرة" → "الطاولة"),
   * and the wrong typeface is baked in. Loading each face through the FontFace
   * API and awaiting it forces the decode up front.
   */
  async preload(usedStacks = null, usedText = "") {
    if (typeof FontFace === "undefined" || !document.fonts) return;
    const wanted = f => !usedStacks || [...usedStacks].some(u => String(u).includes(f.name));
    const jobs = [];
    for (const f of this.installed) {
      if (!wanted(f) || !f.dataUrl) continue;      // google faces load via their <link>
      try {
        const face = new FontFace(f.name, `url("${f.dataUrl}")`);
        jobs.push(face.load().then(loaded => { try { document.fonts.add(loaded); } catch {} }).catch(()=>{}));
      } catch {}
    }
    // Nudge google faces (declared via <link>) to actually fetch their glyphs.
    // Pass the used text as the sample so non-Latin scripts (Arabic, CJK…)
    // decode — document.fonts.load with only "16px Family" fetches the default
    // subset, which for a Latin-first family may not include the glyphs shown.
    try {
      const sample = String(usedText).slice(0, 400).replace(/\s+/g, "") || "Ag";
      if (usedStacks) for (const u of usedStacks) {
        try { jobs.push(document.fonts.load(`16px ${u}`, sample).catch(()=>{})); } catch {}
      }
    } catch {}
    await Promise.all(jobs);
    try { await document.fonts.ready; } catch {}
  },

  /**
   * Fully self-contained @font-face CSS for the given font stacks.
   *
   * Needed because every raster path in the suite (Poster's PNG/PDF export,
   * Pro's "send to Poster") draws an SVG through an <img>, and an SVG inside
   * an <img> renders in an ISOLATED document: it cannot see the page's
   * <style>, and it cannot fetch an external stylesheet. An uploaded font
   * already carries its bytes as a data URL, but a Google font is only a
   * <link href>, so it has to be fetched and inlined or it silently falls
   * back to a default face.
   *
   * Pass the stacks actually in use to avoid embedding the user's whole
   * library; omit to include everything. Results are cached per href.
   */
  async embeddedCSS(usedStacks = null, usedText = "") {
    const wanted = f => !usedStacks || [...usedStacks].some(u => String(u).includes(f.name));
    const out = [];
    for (const f of this.installed) {
      if (!wanted(f)) continue;
      if (f.dataUrl) {
        out.push(`@font-face{font-family:"${f.name}";src:url("${f.dataUrl}");font-display:block}`);
      } else if (f.source === "google" && f.href) {
        try { out.push(await this._inlineGoogle(f, usedText)); }
        catch (e) { console.warn(`Could not inline "${f.name}" for export:`, e.message || e); }
      }
    }
    return out.filter(Boolean).join("\n");
  },

  /** Fetch a Google stylesheet and rewrite every font URL as a data URL. */
  async _inlineGoogle(f, usedText = "") {
    const cacheKey = f.href + "|" + this._scriptKey(usedText);
    if (this._cssCache.has(cacheKey)) return this._cssCache.get(cacheKey);
    // Google serves woff2 only when the request looks like a modern browser;
    // fetch() sends a browser UA automatically, so this is fine in-app.
    const res = await fetch(f.href);
    if (!res.ok) throw new Error("HTTP " + res.status);
    let css = await res.text();

    // css2 returns one @font-face per weight PER SUBSET (latin, latin-ext,
    // arabic, cyrillic, …). Keeping them all can be dozens of files, but the
    // OLD filter hard-kept only Latin — which silently dropped every Arabic /
    // Cyrillic / CJK glyph, so a non-Latin poster exported blank in that font.
    // Instead keep the subsets whose unicode-range actually covers a character
    // in the used text (always keep a no-range block). Fall back to keeping
    // everything (capped) when we have no text to go on.
    const blocks = css.split(/(?=@font-face)/).filter(b => b.includes("@font-face"));
    if (blocks.length > 4) {
      const codepoints = [...new Set([...String(usedText)].map(ch => ch.codePointAt(0)))];
      const keep = blocks.filter(b => {
        const ranges = this._parseUnicodeRange(b);
        if (!ranges) return true;                         // no range → base subset, keep
        if (!codepoints.length) return true;              // no text info → keep all
        return codepoints.some(cp => ranges.some(([lo, hi]) => cp >= lo && cp <= hi));
      });
      if (keep.length) css = keep.join("\n");
    }

    const urls = [...new Set([...css.matchAll(/url\((https:\/\/[^)"']+)\)/g)].map(m => m[1]))].slice(0, 24);
    for (const u of urls) {
      const r = await fetch(u);
      if (!r.ok) continue;
      const blob = await r.blob();
      const data = await new Promise((ok, no) => {
        const fr = new FileReader();
        fr.onload = () => ok(fr.result);
        fr.onerror = () => no(new Error("read failed"));
        fr.readAsDataURL(blob);
      });
      css = css.split(u).join(data);
    }
    // Anything still pointing at the network would resolve to nothing inside
    // an <img>; drop those rules rather than shipping a broken src.
    css = css.split(/(?=@font-face)/).filter(b => !/url\(https:\/\//.test(b)).join("\n");
    this._cssCache.set(cacheKey, css);
    return css;
  },

  /** Small stable key so the cache distinguishes Latin vs Arabic vs … runs. */
  _scriptKey(text) {
    const cps = [...new Set([...String(text)].map(c => c.codePointAt(0)))];
    let k = 0;
    for (const cp of cps) k ^= (cp & 0xFF80);   // bucket by block, cheap + stable
    return k.toString(36);
  },

  /** Parse a @font-face block's unicode-range into [[lo,hi],…], or null. */
  _parseUnicodeRange(block) {
    const m = block.match(/unicode-range\s*:\s*([^;}]+)/i);
    if (!m) return null;
    const ranges = [];
    for (const part of m[1].split(",")) {
      const t = part.trim();
      let mm;
      if ((mm = /^U\+([0-9A-F]+)-([0-9A-F]+)$/i.exec(t))) ranges.push([parseInt(mm[1],16), parseInt(mm[2],16)]);
      else if ((mm = /^U\+([0-9A-F?]+)$/i.exec(t))) {
        // wildcard form like U+04?? → expand to a range
        const lo = parseInt(mm[1].replace(/\?/g, "0"), 16);
        const hi = parseInt(mm[1].replace(/\?/g, "F"), 16);
        ranges.push([lo, hi]);
      }
    }
    return ranges.length ? ranges : null;
  },

  /** Open the manager UI. */
  openManager() {
    const body = () => `
      <p style="color:#4A5160;margin-bottom:14px;line-height:1.5">
        Fonts you add here appear in every font menu across this tool and stay
        available on this device.
      </p>
      <div style="display:flex;gap:8px;margin-bottom:10px">
        <input id="fcGF" placeholder="Google font name, e.g. Poppins"
          style="flex:1;height:38px;padding:0 11px;border:1px solid #D3D8E3;border-radius:9px;font-size:13.5px">
        <button class="tbtn" id="fcGFAdd" style="background:#3D6BFF;color:#fff;white-space:nowrap">Add</button>
      </div>
      <button class="tbtn" id="fcFilePick"
        style="width:100%;height:40px;border:1.5px dashed #C3CBDA;border-radius:10px;background:#FAFBFD;
               color:#4A5160;font-size:13.5px;margin-bottom:16px;cursor:pointer">
        ⬆ Upload a font file (.ttf, .otf, .woff, .woff2)
      </button>
      <input type="file" id="fcFileIn" accept=".ttf,.otf,.woff,.woff2,.ttc" style="display:none">
      <div id="fcFontMsg" style="display:none;font-size:12.5px;padding:8px 10px;border-radius:8px;margin-bottom:12px"></div>
      <div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8B93A5;margin-bottom:8px">
        Installed (${this.installed.length})
      </div>
      <div id="fcFontList">${this.installed.length ? this.installed.map(f => `
        <div style="display:flex;align-items:center;gap:10px;padding:9px 4px;border-bottom:1px solid #EEF0F5">
          <span style="flex:1;font-family:${esc(f.stack)};font-size:17px">${esc(f.name)}</span>
          <span style="font-size:10.5px;color:#8B93A5;text-transform:uppercase;letter-spacing:.05em">${f.source}</span>
          <button class="tbtn fcFontDel" data-id="${f.id}" style="color:#E5484D" title="Remove">🗑</button>
        </div>`).join("") : `<p style="color:#8B93A5;font-size:13px">No custom fonts yet.</p>`}
      </div>`;

    const render = () => {
      FCDialog.modal("Fonts", body());
      const msg = (kind, text) => {
        const m = document.getElementById("fcFontMsg");
        if (!m) return;
        m.style.display = "block";
        m.style.background = kind === "err" ? "#FEECEC" : "#E7F6EE";
        m.style.color = kind === "err" ? "#B42318" : "#1B7A48";
        m.textContent = text;
      };
      const q = s => document.getElementById(s);
      q("fcGFAdd").onclick = async () => {
        try { const r = await this.addGoogle(q("fcGF").value); render(); msg("ok", `Added ${r.name}.`); }
        catch (e) { msg("err", e.message); }
      };
      q("fcGF").addEventListener("keydown", e => { if (e.key === "Enter") q("fcGFAdd").click(); });
      q("fcFilePick").onclick = () => q("fcFileIn").click();
      q("fcFileIn").onchange = async e => {
        const f = e.target.files[0]; if (!f) return;
        try { const r = await this.addFile(f); render(); msg("ok", `Added ${r.name}.`); }
        catch (err) { msg("err", err.message); }
      };
      document.querySelectorAll(".fcFontDel").forEach(b => b.onclick = async () => {
        await this.remove(b.dataset.id); render();
      });
    };
    render();
  }
};

/* ============================================================
 * 2. FCDialog — modal, prompt, confirm (replaces window.prompt/confirm)
 * ============================================================ */
export const FCDialog = {
  modal(title, html) {
    const m = document.getElementById("fcModal");
    if (!m) { alert(title); return; }
    document.getElementById("fcModalTitle").textContent = title;
    document.getElementById("fcModalBody").innerHTML = html;
    m.style.display = "grid";
  },
  close() {
    const m = document.getElementById("fcModal");
    if (m) m.style.display = "none";
  },
  /** Promise<string|null> — drop-in for prompt(). */
  prompt(title, label, value = "") {
    return new Promise(res => {
      this.modal(title, `
        <label style="display:block;font-size:12.5px;font-weight:600;color:#4A5160;margin-bottom:6px">${esc(label)}</label>
        <input id="fcPromptIn" value="${esc(value)}"
          style="width:100%;height:40px;padding:0 12px;border:1px solid #D3D8E3;border-radius:9px;font-size:14px">
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
          <button class="tbtn" id="fcPromptNo">Cancel</button>
          <button class="tbtn" id="fcPromptYes" style="background:#3D6BFF;color:#fff">OK</button>
        </div>`);
      const inp = document.getElementById("fcPromptIn");
      inp.focus(); inp.select();
      const done = v => { this.close(); res(v); };
      document.getElementById("fcPromptYes").onclick = () => done(inp.value.trim() || null);
      document.getElementById("fcPromptNo").onclick = () => done(null);
      inp.addEventListener("keydown", e => {
        if (e.key === "Enter") done(inp.value.trim() || null);
        if (e.key === "Escape") done(null);
      });
    });
  },
  /** Promise<boolean> — drop-in for confirm(). */
  confirm(title, message, danger = true) {
    return new Promise(res => {
      this.modal(title, `
        <p style="color:#4A5160;line-height:1.55;font-size:13.5px">${esc(message)}</p>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px">
          <button class="tbtn" id="fcConfNo">Cancel</button>
          <button class="tbtn" id="fcConfYes"
            style="background:${danger ? "#E5484D" : "#3D6BFF"};color:#fff">${danger ? "Delete" : "OK"}</button>
        </div>`);
      const done = v => { this.close(); res(v); };
      document.getElementById("fcConfYes").onclick = () => done(true);
      document.getElementById("fcConfNo").onclick = () => done(false);
      document.getElementById("fcConfYes").focus();
    });
  }
};

/* ============================================================
 * 3. FCPalette — Ctrl/Cmd+K command palette
 * ============================================================ */
export const FCPalette = {
  cmds: [],
  _el: null, _idx: 0, _hits: [],

  /** register([{id,label,group,keys,run}]) */
  register(list) {
    (Array.isArray(list) ? list : [list]).forEach(c => {
      if (c && c.label && typeof c.run === "function") this.cmds.push(c);
    });
    return this;
  },

  /** Auto-build commands from existing toolbar buttons with title/labels. */
  fromButtons(sel = "#toolbar button, .tbtn") {
    document.querySelectorAll(sel).forEach(b => {
      if (b.dataset.fcNoPal) return;
      const lbl = (b.getAttribute("title") || b.textContent || "").trim().split("—")[0].trim();
      if (!lbl || lbl.length > 48) return;
      this.cmds.push({ label: lbl, group: "Toolbar", run: () => b.click() });
    });
    return this;
  },

  _score(q, s) {
    // Simple subsequence fuzzy match; contiguous prefix scores highest.
    s = s.toLowerCase(); q = q.toLowerCase();
    if (!q) return 1;
    if (s.startsWith(q)) return 1000;
    if (s.includes(q)) return 500 - s.indexOf(q);
    let i = 0, sc = 0;
    for (const ch of s) { if (i < q.length && ch === q[i]) { i++; sc += 2; } }
    return i === q.length ? sc : -1;
  },

  _build() {
    if (this._el) return;
    const w = document.createElement("div");
    w.id = "fcPal";
    w.style.cssText = "display:none;position:fixed;inset:0;background:rgba(23,26,33,.38);z-index:100000;padding-top:12vh;justify-content:center";
    w.innerHTML = `
      <div role="dialog" aria-label="Command palette" style="width:560px;max-width:92vw;height:max-content;max-height:64vh;
           background:#fff;border:1px solid #E3E6EE;border-radius:14px;
           box-shadow:0 18px 50px rgba(23,26,33,.28);overflow:hidden;display:flex;flex-direction:column">
        <input id="fcPalIn" placeholder="Type a command…" aria-label="Search commands"
          style="width:100%;height:52px;padding:0 18px;border:none;border-bottom:1px solid #EEF0F5;
                 font-size:15.5px;outline:none;font-family:inherit">
        <div id="fcPalList" role="listbox" style="overflow:auto;padding:6px"></div>
        <div style="padding:8px 14px;border-top:1px solid #EEF0F5;font-size:11px;color:#8B93A5;
                    display:flex;gap:14px;background:#FAFBFD">
          <span>↑↓ navigate</span><span>⏎ run</span><span>esc close</span>
        </div>
      </div>`;
    document.body.appendChild(w);
    this._el = w;
    const inp = w.querySelector("#fcPalIn");
    w.addEventListener("mousedown", e => { if (e.target === w) this.close(); });
    inp.addEventListener("input", () => this._filter(inp.value));
    inp.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); this.close(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); this._move(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); this._move(-1); }
      else if (e.key === "Enter") { e.preventDefault(); this._run(); }
    });
  },

  _filter(q) {
    this._hits = this.cmds
      .map(c => ({ c, s: this._score(q, c.label + " " + (c.group || "")) }))
      .filter(x => x.s >= 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 60)
      .map(x => x.c);
    this._idx = 0;
    this._paint();
  },

  _paint() {
    const list = this._el.querySelector("#fcPalList");
    if (!this._hits.length) {
      list.innerHTML = `<p style="padding:22px;text-align:center;color:#8B93A5;font-size:13px">No matching command</p>`;
      return;
    }
    list.innerHTML = this._hits.map((c, i) => `
      <div class="fcPalRow" role="option" aria-selected="${i === this._idx}" data-i="${i}"
        style="display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:8px;cursor:pointer;
               background:${i === this._idx ? "#EAF0FF" : "transparent"}">
        <span style="flex:1;font-size:13.5px;color:#171A21">${esc(c.label)}</span>
        ${c.group ? `<span style="font-size:10.5px;color:#8B93A5;text-transform:uppercase;letter-spacing:.05em">${esc(c.group)}</span>` : ""}
        ${c.keys ? `<kbd style="font-size:10.5px;background:#F2F4F8;border:1px solid #E3E6EE;border-radius:5px;padding:2px 6px;color:#4A5160">${esc(c.keys)}</kbd>` : ""}
      </div>`).join("");
    list.querySelectorAll(".fcPalRow").forEach(r => {
      r.onmouseenter = () => { this._idx = +r.dataset.i; this._paint(); };
      r.onclick = () => { this._idx = +r.dataset.i; this._run(); };
    });
    const act = list.querySelector('[aria-selected="true"]');
    if (act) act.scrollIntoView({ block: "nearest" });
  },

  _move(d) {
    if (!this._hits.length) return;
    this._idx = (this._idx + d + this._hits.length) % this._hits.length;
    this._paint();
  },

  _run() {
    const c = this._hits[this._idx];
    if (!c) return;
    this.close();
    setTimeout(() => { try { c.run(); } catch (e) { console.error(e); } }, 0);
  },

  open() {
    this._build();
    this._el.style.display = "flex";
    const inp = this._el.querySelector("#fcPalIn");
    inp.value = ""; this._filter(""); inp.focus();
  },
  close() { if (this._el) this._el.style.display = "none"; },

  /** Bind Ctrl/Cmd+K globally. */
  bind() {
    this._build();
    document.addEventListener("keydown", e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault(); e.stopPropagation();
        this._el.style.display === "flex" ? this.close() : this.open();
      }
    }, true);   // capture: beat the tools' own handlers
    return this;
  }
};

/* ============================================================
 * 4. FCStatus — persistent save-state indicator
 * ============================================================ */
export const FCStatus = {
  _el: null,
  _init() {
    if (this._el) return this._el;
    const host = document.getElementById("fcStatus");
    if (!host) return null;
    host.innerHTML = `<span id="fcDot" style="display:inline-block;width:7px;height:7px;border-radius:50%;
      background:#2EA26B;margin-right:6px;vertical-align:middle;transition:background .2s"></span><span id="fcTxt"></span>`;
    this._el = host;
    return host;
  },
  set(state, text) {
    if (!this._init()) return;
    const colors = { saved: "#2EA26B", editing: "#E8A33D", failed: "#E5484D", offline: "#8B93A5" };
    const dot = document.getElementById("fcDot"), txt = document.getElementById("fcTxt");
    if (dot) dot.style.background = colors[state] || "#8B93A5";
    if (txt) txt.textContent = text || state;
    if (this._el) this._el.title = text || state;
  }
};

/* ============================================================
 * 5. FCQueue — offline save queue
 * ============================================================ */
export const FCQueue = {
  key: "flowcraft-pending",
  _tool: "generic",
  init(tool) { this._tool = tool; return this; },

  stash(payload, meta) {
    try {
      localStorage.setItem(this.key + "-" + this._tool,
        JSON.stringify({ payload, meta, ts: Date.now() }));
    } catch (e) { /* quota — nothing better we can do */ }
  },
  peek() {
    try { return JSON.parse(localStorage.getItem(this.key + "-" + this._tool) || "null"); }
    catch (e) { return null; }
  },
  clear() { try { localStorage.removeItem(this.key + "-" + this._tool); } catch (e) {} }
};

/* ============================================================
 * 6. FCSize — payload size guard
 * ============================================================ */
export const FCSize = {
  // A project is a file here, so the old 2 MB limit of the online database is gone.
  // This is only where a page starts to feel slow.
  LIMIT: 60 * 1024 * 1024,
  check(payload) {
    let bytes = 0;
    try { bytes = new Blob([JSON.stringify(payload)]).size; } catch (e) { return { ok: true, bytes: 0 }; }
    return {
      ok: bytes < this.LIMIT,
      bytes,
      mb: (bytes / 1048576).toFixed(1),
      msg: `This project is ${(bytes / 1048576).toFixed(1)} MB. It will be saved, but smaller pictures would make it faster.`
    };
  }
};

/* ============================================================
 * 7. FCA11y — toolbar semantics + arrow-key traversal
 * ============================================================ */
export const FCA11y = {
  apply(sel = "#toolbar") {
    document.querySelectorAll(sel).forEach((bar, n) => {
      bar.setAttribute("role", "toolbar");
      if (!bar.getAttribute("aria-label")) bar.setAttribute("aria-label", n ? "Tool options" : "Main toolbar");
      const btns = [...bar.querySelectorAll("button")];
      btns.forEach((b, i) => {
        b.setAttribute("tabindex", i === 0 ? "0" : "-1");
        if (!b.getAttribute("aria-label")) {
          const t = (b.getAttribute("title") || b.textContent || "").trim();
          if (t) b.setAttribute("aria-label", t);
        }
      });
      bar.addEventListener("keydown", e => {
        if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
        const list = [...bar.querySelectorAll("button")].filter(b => b.offsetParent !== null);
        const cur = list.indexOf(document.activeElement);
        if (cur < 0) return;
        e.preventDefault();
        let next = e.key === "ArrowRight" ? cur + 1 : e.key === "ArrowLeft" ? cur - 1
          : e.key === "Home" ? 0 : list.length - 1;
        next = (next + list.length) % list.length;
        list[cur].setAttribute("tabindex", "-1");
        list[next].setAttribute("tabindex", "0");
        list[next].focus();
      });
    });
    // Modal: close on Escape, trap nothing else (keeps it lightweight).
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") {
        const m = document.getElementById("fcModal");
        if (m && m.style.display !== "none") FCDialog.close();
      }
    });
  }
};

/* ------------------------------------------------------------
 * Convenience bootstrap used by every tool.
 * ------------------------------------------------------------ */
export async function initExtras({ tool, commands = [], onFonts = null } = {}) {
  FCQueue.init(tool);
  await FCFonts.init();
  if (onFonts) { FCFonts.onChange(onFonts); onFonts(FCFonts.installed); }
  FCPalette.register([
    { label: "Fonts — add or manage", group: "Setup", run: () => FCFonts.openManager() },
    ...commands
  ]).bind();
  FCA11y.apply();
  FCSlider.init();   // makes every range slider's value click-to-type, tool-wide
  return { FCFonts, FCPalette, FCDialog, FCQueue, FCStatus, FCSize };
}

// Expose for non-module inline scripts inside the tools.
Object.assign(window, { FCFonts, FCPalette, FCDialog, FCQueue, FCStatus, FCSize, FCA11y });

/* ============================================================
 * FCSlider — type an exact value into any range slider
 *
 * Every tool renders sliders as  <input type="range">  followed by a
 * <span class="val"> showing the current value. Dragging is fine for a
 * rough value but hopeless for "exactly 24". This makes that value label
 * click-to-edit, everywhere, without touching the ~90 individual call
 * sites:
 *
 *   • One delegated click listener on the document, so it covers sliders
 *     that are rendered lazily into inspector panels (no MutationObserver,
 *     no per-render wiring).
 *   • Editing swaps the span's text for a tiny number input seeded from the
 *     slider's own min/max/step — so the typed value is clamped and snapped
 *     exactly as a drag would be.
 *   • On commit it sets slider.value and dispatches a REAL 'input' event
 *     (bubbling), so every existing handler — which already listens for
 *     input on the range — runs untouched and updates both the model and
 *     the span text the normal way.
 *
 * Because commit goes through the slider's own input handler, the label's
 * suffix (%, °, ×, px) and any transform (e.g. opacity shown as 0–100%)
 * keep working with no special-casing here.
 * ============================================================ */
export const FCSlider = {
  _bound: false,
  _editing: null,

  init() {
    if (this._bound) return;
    this._bound = true;
    // Capture phase so we win the click before a panel's own delegated
    // handlers can act on the label.
    document.addEventListener("click", e => this._onClick(e), true);
    if (!document.getElementById("fcSliderStyle")) {
      const st = document.createElement("style");
      st.id = "fcSliderStyle";
      st.textContent =
        ".val[data-fcedit]{cursor:text}" +
        ".val[data-fcedit]:hover{text-decoration:underline dotted;text-underline-offset:2px}" +
        "input.fcValInput{width:46px;font:inherit;text-align:right;padding:0 2px;" +
        "border:1px solid var(--accent,#3D6BFF);border-radius:4px;background:var(--field,#fff);" +
        "color:var(--ink-1,inherit);-moz-appearance:textfield}" +
        "input.fcValInput::-webkit-outer-spin-button,input.fcValInput::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}";
      (document.head || document.documentElement).appendChild(st);
    }
    // Tag existing labels so they show the affordance; new ones are handled
    // lazily at click time, so this is only cosmetic and safe to re-run.
    this.refresh();
  },

  /** Mark editable value labels (those paired with a range slider). */
  refresh() {
    document.querySelectorAll("input[type=range]").forEach(r => {
      const span = this._labelFor(r);
      if (span && !span.hasAttribute("data-fcedit")) span.setAttribute("data-fcedit", "");
    });
  },

  /** The <span class="val"> that shows this slider's value, if any. */
  _labelFor(range) {
    const n = range.nextElementSibling;
    if (n && n.classList && n.classList.contains("val")) return n;
    return null;
  },

  /** The slider a value label belongs to (its immediate previous range sibling). */
  _rangeFor(span) {
    const p = span.previousElementSibling;
    return (p && p.tagName === "INPUT" && p.type === "range") ? p : null;
  },

  _onClick(e) {
    if (this._editing) return;
    const span = e.target.closest(".val");
    if (!span) return;
    const range = this._rangeFor(span);
    if (!range || range.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    this._open(range, span);
  },

  _open(range, span) {
    const prevText = span.textContent;
    // Read how this slider PRESENTS its value. Many sliders show a transformed
    // number: an opacity of 0.6 is shown as "60%". If we edit the raw slider
    // value (0.6) while the label says "60%", the user types "60" expecting
    // 60% and gets clamped to the max of 1 — the classic "slider does nothing"
    // report. So detect the presentation and edit in THAT scale.
    const disp = this._readDisplay(prevText, range);
    const inp = document.createElement("input");
    inp.type = "number";
    inp.className = "fcValInput";
    inp.step = "any";
    // Bounds shown in the label's own scale.
    if (range.min !== "") inp.min = String(this._toDisplay(parseFloat(range.min), disp));
    if (range.max !== "") inp.max = String(this._toDisplay(parseFloat(range.max), disp));
    inp.value = String(disp.value);
    span.textContent = "";
    span.appendChild(inp);
    this._editing = { range, span, inp, prevText, disp };
    inp.focus();
    inp.select();

    inp.addEventListener("blur", () => this._commit());
    inp.addEventListener("keydown", ev => {
      ev.stopPropagation();               // don't trip tool-wide shortcuts
      if (ev.key === "Enter") { ev.preventDefault(); this._commit(); }
      else if (ev.key === "Escape") { ev.preventDefault(); this._cancel(); }
    });
  },

  /* Work out the label's presentation from its current text plus the slider's
     range. Returns { value, factor, suffix } where the shown number equals
     rawValue * factor, so we can convert typed input back to raw units. */
  _readDisplay(text, range) {
    const t = String(text).trim();
    const num = parseFloat(t.replace(/[^-\d.]/g, ""));
    const suffix = (t.match(/[^\d\s.-].*$/) || [""])[0];   // trailing unit(s)
    const raw = parseFloat(range.value);
    // Percent shown for a 0..1-ish slider → factor 100 (0.6 ↔ "60%").
    const max = range.max !== "" ? parseFloat(range.max) : Infinity;
    const looksPercent = /%\s*$/.test(t) && max <= 1.0001 && Number.isFinite(raw);
    let factor = 1;
    if (looksPercent) factor = 100;
    else if (Number.isFinite(num) && Number.isFinite(raw) && raw !== 0) {
      // Infer a round ×10^k scale only when the label clearly differs from raw
      // (e.g. handlers that print value*100 without a % sign). Be conservative:
      // accept ×100 or ×10 when it matches within rounding, else no scaling.
      const ratio = num / raw;
      if (Math.abs(ratio - 100) < 0.5) factor = 100;
      else if (Math.abs(ratio - 10) < 0.05) factor = 10;
    }
    const value = Number.isFinite(num) ? num : this._toDisplay(raw, { factor });
    return { value, factor, suffix };
  },

  _toDisplay(raw, disp) { return raw * (disp.factor || 1); },
  _fromDisplay(shown, disp) { return shown / (disp.factor || 1); },

  _clampSnap(range, raw) {
    let v = parseFloat(raw);
    if (!Number.isFinite(v)) return null;
    const min = range.min !== "" ? parseFloat(range.min) : -Infinity;
    const max = range.max !== "" ? parseFloat(range.max) : Infinity;
    v = Math.min(max, Math.max(min, v));
    const step = parseFloat(range.step);
    if (Number.isFinite(step) && step > 0 && Number.isFinite(min)) {
      const snapped = min + Math.round((v - min) / step) * step;
      const dec = (String(range.step).split(".")[1] || "").length;   // kill float dust
      v = +snapped.toFixed(Math.min(6, dec || 0));
    }
    return v;
  },

  _commit() {
    const ed = this._editing;
    if (!ed) return;
    // The user typed in the label's scale (e.g. "60" for 60%); convert back to
    // the slider's raw units before clamping/snapping.
    const rawTyped = this._fromDisplay(parseFloat(ed.inp.value), ed.disp);
    const v = this._clampSnap(ed.range, rawTyped);
    this._teardown();                       // remove the input first
    if (v == null) { ed.span.textContent = ed.prevText; return; }
    ed.range.value = v;
    // Drive the slider's own handlers: they update the model AND rewrite the
    // label (with the correct suffix/transform), so we don't reimplement that.
    ed.range.dispatchEvent(new Event("input", { bubbles: true }));
    ed.range.dispatchEvent(new Event("change", { bubbles: true }));
    // Fallback if no handler rewrote the label (e.g. a handler that reads its
    // own suffix from the — now empty — label and drops it). Restore a sensible
    // display: the value in its shown scale, with the original suffix.
    if (ed.span.textContent === "" || ed.span.textContent === String(v)) {
      const shown = this._toDisplay(v, ed.disp);
      const rounded = Math.round(shown * 1e6) / 1e6;
      ed.span.textContent = rounded + (ed.disp.suffix || "");
    }
  },

  _cancel() {
    const ed = this._editing;
    if (!ed) return;
    this._teardown();
    ed.span.textContent = ed.prevText;
  },

  _teardown() {
    const ed = this._editing;
    this._editing = null;
    if (ed && ed.inp && ed.inp.parentNode === ed.span) ed.span.removeChild(ed.inp);
  },
};
Object.assign(window, { FCSlider });

/* ============================================================
 * FCClip — clipboard that tells the truth
 *
 * navigator.clipboard rejects on insecure origins, when the document
 * isn't focused, and under some permission policies. Unhandled, the
 * button still flips to "Copied ✓" having copied nothing. This resolves
 * to a boolean and falls back to the old execCommand path.
 * ============================================================ */
export const FCClip = {
  async write(text){
    try {
      if (navigator.clipboard && window.isSecureContext){
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* fall through to the legacy path */ }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:-1000px;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (e) { return false; }
  },

  /** Copy and update a button, honestly, in one call. */
  async toButton(text, btn, okLabel = "Copied ✓", failLabel = "Press Ctrl+C"){
    const original = btn ? btn.textContent : "";
    const ok = await this.write(text);
    if (btn){
      btn.textContent = ok ? okLabel : failLabel;
      setTimeout(()=>{ btn.textContent = original; }, 1600);
    }
    if (!ok && window.toast) window.toast("Couldn't reach the clipboard — the text is selected, press Ctrl+C");
    return ok;
  }
};
window.FCClip = FCClip;
