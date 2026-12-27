/* ============================================================
 * flowcraft-collab.js — multiplayer for FlowCraft
 *
 * Model:each document is a Supabase Realtime channel.
 *   - PRESENCE  : who's here, their colour, their cursor, their selection
 *   - BROADCAST : live element patches while dragging (cheap, ephemeral)
 *   - POSTGRES  : the authoritative save, still via FlowCloud.save()
 *
 * Conflict strategy — element-level last-writer-wins:
 *   The document-level optimistic guard we built earlier is right for two
 *   people editing the SAME project from two tabs with no live link. But in
 *   a live session it would fire constantly. So when a collab session is
 *   active we switch to: whoever touched a given element most recently owns
 *   it. Elements nobody else touched are never clobbered.
 *
 * This keeps every tool's document format unchanged — we only need to know
 * how to read/write the element list, which each tool declares via
 * FC_COLLAB (see adapters at the bottom of each tool file).
 * ============================================================ */

import { FlowCloud } from "./flowcraft-cloud.js";

const sb = FlowCloud.client;

/* Distinct, readable collaborator colours. */
const PEER_COLORS = [
  "#3D6BFF", "#E5484D", "#2EA26B", "#E8A33D", "#7A5CFF",
  "#0FA0CE", "#D6336C", "#8A6D3B", "#00857A", "#B4530A"
];
const colorFor = id => {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PEER_COLORS[h % PEER_COLORS.length];
};
const initialsFor = (email, name) => {
  const s = (name || email || "?").trim();
  if (s.includes("@")) return s[0].toUpperCase();
  const p = s.split(/\s+/);
  return ((p[0]?.[0] || "") + (p[1]?.[0] || "")).toUpperCase() || s[0].toUpperCase();
};

export const FCCollab = {
  enabled: false,
  channel: null,
  docId: null,
  me: null,
  peers: new Map(),          // key -> {id,email,color,cursor,sel,name,at}
  _adapter: null,
  _onRemote: null,
  _cursorEl: null,
  _lastSend: 0,
  _pendingPatch: new Map(),  // elementId -> element (coalesced outbound)
  _flushTimer: null,
  _touched: new Map(),       // elementId -> timestamp we last changed it
  _suspend: false,           // true while applying remote ops (prevents echo)
  _editors: null,            // Set of user ids allowed to mutate; null = unverified

  /**
   * start({ docId, user, adapter, onRemote })
   * adapter: {
   *   list()             -> array of elements (mutable reference into doc)
   *   idOf(el)           -> stable id
   *   replaceAll(els)    -> swap the element list wholesale
   *   upsert(el)         -> insert or update one element by id
   *   remove(id)         -> delete one element by id
   *   render()           -> repaint
   *   selection()        -> array of selected ids (optional)
   *   canvasPoint(ev)    -> {x,y} in document space (optional, for cursors)
   * }
   */
  async start({ docId, user, adapter, onRemote }) {
    if (!docId || !user) return false;
    this.stop();
    this.docId = docId;
    this.me = { id: user.id, email: user.email, color: colorFor(user.id) };
    this._adapter = adapter;
    this._onRemote = onRemote || (() => {});
    await this._loadEditors(docId);

    this.channel = sb.channel(`doc:${docId}`, {
      config: { presence: { key: user.id }, broadcast: { self: false } }
    });

    this.channel
      .on("presence", { event: "sync" }, () => this._syncPresence())
      .on("presence", { event: "join" }, () => this._syncPresence())
      .on("presence", { event: "leave" }, () => this._syncPresence())
      .on("broadcast", { event: "patch" }, ({ payload }) => this._applyPatch(payload))
      .on("broadcast", { event: "remove" }, ({ payload }) => this._applyRemove(payload))
      .on("broadcast", { event: "cursor" }, ({ payload }) => this._applyCursor(payload))
      .on("broadcast", { event: "full" }, ({ payload }) => this._applyFull(payload));

    await new Promise(res => {
      this.channel.subscribe(async status => {
        if (status === "SUBSCRIBED") {
          await this.channel.track({
            id: user.id, email: user.email,
            color: this.me.color, at: Date.now(), cursor: null, sel: []
          });
          res();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") res();
      });
    });

    this.enabled = true;
    this._mountUI();
    this._bindCursor();
    return true;
  },

  stop() {
    if (this._selTimer) { clearInterval(this._selTimer); this._selTimer = null; }
    if (this._moveHandler) { window.removeEventListener("pointermove", this._moveHandler); this._moveHandler = null; }
    if (this.channel) { try { sb.removeChannel(this.channel); } catch (e) {} }
    this.channel = null; this.enabled = false;
    this.peers.clear();
    this._editors = null;      // don't carry an allowlist into the next document
    this._unmountUI();
  },

  /* ---------------- authorisation ----------------
   * Subscribing to a Realtime channel is not the same as holding edit
   * rights: a 'viewer' member can join `doc:<id>` and broadcast patches.
   * Postgres RLS still refuses to persist their changes, but every other
   * client would render them mid-session. So each client independently
   * builds the set of ids entitled to mutate and ignores the rest.
   */
  async _loadEditors(docId) {
    this._editors = null;
    try {
      const [{ data: proj }, { data: mem }] = await Promise.all([
        sb.from("projects").select("owner").eq("id", docId).single(),
        sb.from("project_members").select("user_id,role").eq("project_id", docId)
      ]);
      if (!proj || !proj.owner) return;          // can't verify — stay permissive
      const set = new Set([proj.owner]);
      (mem || []).forEach(m => { if (m.role === "editor") set.add(m.user_id); });
      this._editors = set;
    } catch (e) {
      // Never let a failed lookup break an otherwise healthy session; log and
      // fall back to the previous (permissive) behaviour.
      console.warn("collab: could not verify editors, accepting all peers", e);
      this._editors = null;
    }
  },

  /** May this peer change the document? Unverified sessions stay permissive. */
  _canMutate(id) {
    if (!this._editors) return true;
    return this._editors.has(id);
  },

  /* ---------------- presence ---------------- */
  _syncPresence() {
    if (!this.channel) return;
    const state = this.channel.presenceState();
    this.peers.clear();
    for (const key in state) {
      const m = state[key][0];
      if (!m || m.id === this.me.id) continue;
      this.peers.set(m.id, m);
    }
    this._paintAvatars();
    this._paintCursors();
    this._paintSelections();
  },

  /* ---------------- outbound ---------------- */

  /** Call after any local edit to element(s). Coalesced and throttled. */
  push(ids) {
    if (!this.enabled || this._suspend) return;
    const list = Array.isArray(ids) ? ids : [ids];
    const all = this._adapter.list();
    for (const id of list) {
      const el = all.find(e => this._adapter.idOf(e) === id);
      if (el) { this._pendingPatch.set(id, el); this._touched.set(id, Date.now()); }
    }
    this._scheduleFlush();
  },

  /** Local element deleted. */
  pushRemove(ids) {
    if (!this.enabled || this._suspend) return;
    const list = Array.isArray(ids) ? ids : [ids];
    list.forEach(id => { this._pendingPatch.delete(id); this._touched.delete(id); });
    this.channel?.send({ type: "broadcast", event: "remove",
      payload: { by: this.me.id, ids: list, ts: Date.now() } });
  },

  /** Structural change too big to diff (page switch, import, undo). */
  pushFull() {
    if (!this.enabled || this._suspend) return;
    const els = this._adapter.list();
    this.channel?.send({ type: "broadcast", event: "full",
      payload: { by: this.me.id, els, ts: Date.now() } });
  },

  _scheduleFlush() {
    if (this._flushTimer) return;
    // ~20fps is smooth for dragging without flooding the socket.
    this._flushTimer = setTimeout(() => {
      this._flushTimer = null;
      if (!this._pendingPatch.size || !this.channel) return;
      const els = [...this._pendingPatch.values()];
      this._pendingPatch.clear();
      this.channel.send({ type: "broadcast", event: "patch",
        payload: { by: this.me.id, els, ts: Date.now() } });
    }, 50);
  },

  /* ---------------- inbound ---------------- */
  _applyPatch({ by, els, ts }) {
    if (by === this.me.id || !this._adapter) return;
    if (!this._canMutate(by)) return;
    this._suspend = true;
    try {
      for (const el of els) {
        const id = this._adapter.idOf(el);
        // Element-level LWW: ignore a remote edit to something I touched
        // more recently (I'm probably mid-drag on it).
        const mine = this._touched.get(id) || 0;
        if (mine > ts) continue;
        this._adapter.upsert(el);
      }
      this._adapter.render();
      this._onRemote("patch");
    } finally { this._suspend = false; }
  },

  _applyRemove({ by, ids }) {
    if (by === this.me.id || !this._adapter) return;
    if (!this._canMutate(by)) return;
    this._suspend = true;
    try {
      ids.forEach(id => this._adapter.remove(id));
      this._adapter.render();
      this._onRemote("remove");
    } finally { this._suspend = false; }
  },

  _applyFull({ by, els }) {
    if (by === this.me.id || !this._adapter) return;
    if (!this._canMutate(by)) return;
    this._suspend = true;
    try {
      this._adapter.replaceAll(els);
      this._adapter.render();
      this._onRemote("full");
    } finally { this._suspend = false; }
  },

  _applyCursor({ by, x, y, sel }) {
    if (by === this.me.id) return;
    const p = this.peers.get(by);
    if (p) { p.cursor = { x, y }; p.sel = sel || []; }
    this._paintCursors();
    this._paintSelections();
  },

  /* ---------------- cursor tracking ---------------- */
  _bindCursor() {
    if (!this._adapter.canvasPoint) return;
    this._moveHandler = ev => {
      if (!this.enabled) return;
      const now = Date.now();
      if (now - this._lastSend < 60) return;   // throttle to ~16/s
      this._lastSend = now;
      const pt = this._adapter.canvasPoint(ev);
      if (!pt) return;
      const sel = this._adapter.selection ? this._adapter.selection() : [];
      this._lastSel = JSON.stringify(sel);
      this._lastCursor = pt;
      this.channel?.send({ type: "broadcast", event: "cursor",
        payload: { by: this.me.id, x: pt.x, y: pt.y, sel } });
    };
    window.addEventListener("pointermove", this._moveHandler, { passive: true });

    // Selection used to ride only on pointermove, so clicking a shape and
    // holding still left peers looking at a stale outline — and a keyboard
    // selection was never sent at all. Poll for changes instead.
    this._selTimer = setInterval(() => {
      if (!this.enabled || !this._adapter.selection) return;
      let sel;
      try { sel = this._adapter.selection(); } catch (e) { return; }
      const sig = JSON.stringify(sel || []);
      if (sig === this._lastSel) return;
      this._lastSel = sig;
      const c = this._lastCursor || { x: 0, y: 0 };
      this.channel?.send({ type: "broadcast", event: "cursor",
        payload: { by: this.me.id, x: c.x, y: c.y, sel: sel || [] } });
    }, 400);
  },

  /* ---------------- UI: avatars + cursors ---------------- */
  _mountUI() {
    if (document.getElementById("fcCollabBar")) return;
    const bar = document.createElement("div");
    bar.id = "fcCollabBar";
    // No `gap` here: a negative gap is invalid CSS and was silently dropped.
    // The overlap comes from each avatar's margin-left in _paintAvatars().
    bar.style.cssText = "display:flex;align-items:center;margin:0 6px";
    const status = document.querySelector("#fcStatus");
    if (status && status.parentNode) status.parentNode.insertBefore(bar, status);
    else document.body.appendChild(bar);

    const layer = document.createElement("div");
    layer.id = "fcCursorLayer";
    layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:99998;overflow:hidden";
    document.body.appendChild(layer);
    this._cursorEl = layer;
    this._paintAvatars();
  },
  _unmountUI() {
    ["fcCollabBar", "fcCursorLayer", "fcSelLayer"].forEach(id => {
      const el = document.getElementById(id); if (el) el.remove();
    });
    if (this._moveHandler) window.removeEventListener("pointermove", this._moveHandler);
  },

  _paintAvatars() {
    const bar = document.getElementById("fcCollabBar");
    if (!bar) return;
    const all = [{ ...this.me, self: true }, ...this.peers.values()];
    bar.innerHTML = all.slice(0, 5).map((p, i) => `
      <div title="${(p.email || "").replace(/"/g, "&quot;")}${p.self ? " (you)" : ""}"
   style="width:26px;height:26px;border-radius:50%;background:${p.color};color:#fff;
             display:grid;place-items:center;font-size:11px;font-weight:700;
             border:2px solid #fff;margin-left:${i ? -6 : 0}px;box-shadow:0 1px 3px rgba(0,0,0,.2);
             ${p.self ? "outline:2px solid " + p.color + "33;" : ""}">
        ${initialsFor(p.email)}
      </div>`).join("") +
      (all.length > 5 ? `<div style="width:26px;height:26px;border-radius:50%;background:#8B93A5;color:#fff;
        display:grid;place-items:center;font-size:10px;font-weight:700;border:2px solid #fff;margin-left:-6px">
        +${all.length - 5}</div>` : "");
  },

  _paintCursors() {
    const layer = this._cursorEl;
    if (!layer || !this._adapter.docToScreen) return;
    layer.innerHTML = [...this.peers.values()].filter(p => p.cursor).map(p => {
      const s = this._adapter.docToScreen(p.cursor.x, p.cursor.y);
      if (!s) return "";
      return `<div style="position:absolute;left:${s.x}px;top:${s.y}px;transform:translate(-2px,-2px)">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="${p.color}"
             style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.3))">
          <path d="M5 2l14 8-6 1.5L10 19z"/></svg>
        <div style="margin-left:12px;background:${p.color};color:#fff;font-size:10.5px;font-weight:600;
                    padding:2px 6px;border-radius:5px;white-space:nowrap">
          ${initialsFor(p.email)}</div>
      </div>`;
    }).join("");
  },

  /**
   * Outline what other people currently have selected, in their colour.
   * Prevents the "we were both editing that box" surprise.
   */
  _paintSelections() {
    const layer = this._cursorEl;
    if (!layer || !this._adapter?.elementBox || !this._adapter?.docToScreen) return;
    let host = document.getElementById("fcSelLayer");
    if (!host) {
      host = document.createElement("div");
      host.id = "fcSelLayer";
      host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:99994;overflow:hidden";
      document.body.appendChild(host);
    }
    const out = [];
    for (const p of this.peers.values()) {
      for (const id of (p.sel || [])) {
        const b = this._adapter.elementBox(id);
        if (!b) continue;
        const tl = this._adapter.docToScreen(b.x, b.y);
        const br = this._adapter.docToScreen(b.x + b.w, b.y + b.h);
        if (!tl || !br) continue;
        out.push(`<div style="position:absolute;left:${tl.x}px;top:${tl.y}px;
          width:${Math.max(2, br.x - tl.x)}px;height:${Math.max(2, br.y - tl.y)}px;
          border:2px solid ${p.color};border-radius:5px;box-sizing:border-box">
          <span style="position:absolute;top:-17px;left:-2px;background:${p.color};color:#fff;
            font-size:10px;font-weight:700;padding:1px 5px;border-radius:4px;white-space:nowrap">
            ${initialsFor(p.email)}</span></div>`);
      }
    }
    host.innerHTML = out.join("");
  },

  /** Re-place cursors and selection outlines after pan/zoom. */
  refreshCursors() { this._paintCursors(); this._paintSelections(); }
};

window.FCCollab = FCCollab;
