/* ============================================================
 * flowcraft-cloud.js
 * Shared auth + cloud-storage layer for every FlowCraft tool.
 *
 * On the desktop the storage is flowcraft-local.js. The names below keep
 * the word "cloud" because every tool already calls them so.
 * ============================================================ */

// The workspace is this computer: files in a folder, no account, no internet.
import { createClient, picture, reveal } from "./flowcraft-local.js";
const sb = createClient();

/* A file renamed in the file explorer has a new name: the document takes it. */
const named = row => { if (row && row.data && typeof row.data === "object" && row.title) row.data.title = row.title; return row; };

/* ------------------------------------------------------------
 * FlowCloud: the small API each tool uses.
 * ------------------------------------------------------------ */
export const FlowCloud = {
  _tool: "generic",

  /** Call once at the top of a tool, e.g. FlowCloud.init('schema'). */
  init(tool) { this._tool = tool; return this; },

  /** Currently logged-in user, or null. */
  async user() {
    const { data } = await sb.auth.getUser();
    return data?.user || null;
  },

  /** Fast session check from local storage (no network). */
  async hasSession() {
    const { data } = await sb.auth.getSession();
    return !!data?.session;
  },

  /**
   * Hard gate: hide the page, verify auth, redirect if not signed in.
   * Call as the very first thing in a tool's module.
   */
  async gate(loginPage = "login.html") {
    // hide everything immediately so a logged-out user never sees the app
    const style = document.createElement("style");
    style.id = "fc-gate";
    style.textContent = "body{visibility:hidden!important}";
    document.documentElement.appendChild(style);
    const reveal = () => { const s=document.getElementById("fc-gate"); if(s) s.remove(); };
    // fast path: session in local storage
    if (!(await this.hasSession())) {
      const back = encodeURIComponent(location.pathname + location.search);
      location.replace(`${loginPage}?next=${back}`);
      throw new Error("redirecting to login");
    }
    // confirm with server; if the token is invalid, bounce
    const u = await this.user();
    if (!u) {
      const back = encodeURIComponent(location.pathname + location.search);
      location.replace(`${loginPage}?next=${back}`);
      throw new Error("redirecting to login");
    }
    reveal();
    return u;
  },

  /** Redirect to login page if not signed in. Returns the user. */
  async requireLogin(loginPage = "login.html") {
    const u = await this.user();
    if (!u) {
      const back = encodeURIComponent(location.pathname + location.search);
      location.href = `${loginPage}?next=${back}`;
      throw new Error("redirecting to login");
    }
    return u;
  },

  /** There is no account on the desktop. This shows the file of a project, or the folder of all of them. */
  async reveal(id = null) { await reveal(id); },

  /** Is the current page open via a share link? -> project id or null. */
  sharedId() {
    return new URLSearchParams(location.search).get("share");
  },

  /**
   * Load a document.
   * - If ?share=<id> is in the URL, loads that shared (read-only) doc.
   * - Otherwise loads the current user's most recent doc for this tool.
   * Returns { id, title, data, readOnly } or null if nothing saved yet.
   */
  async load() {
    const share = this.sharedId();
    if (share) {
      // Defence in depth: only serve a shared doc that is actually marked
      // public. RLS should enforce this too, but never rely on one layer.
      const { data, error } = await sb
        .from("projects").select("*").eq("id", share).eq("is_public", true).single();
      if (error || !data) return null;
      return { id: data.id, title: data.title, data: data.data, readOnly: true };
    }
    const u = await this.user();
    if (!u) return null;
    const { data, error } = await sb
      .from("projects")
      .select("*")
      .eq("owner", u.id).eq("tool", this._tool)
      .order("updated_at", { ascending: false })
      .limit(1);
    if (error || !data?.length) return null;
    const row = named(data[0]);
    return { id: row.id, title: row.title, data: row.data, readOnly: false, stamp: row.updated_at };
  },

  /**
   * Save a document. Pass the existing id to update, or omit to create.
   * Returns the row id (needed for share links).
   */
  async save(doc, { id = null, title = "Untitled", stamp = null, force = false } = {}) {
    const u = await this.requireLogin();
    if (id) {
      // Optimistic concurrency: only write if the row still carries the
      // updated_at we last saw. If another tab/device saved in between, the
      // filter matches zero rows and we surface a conflict instead of
      // silently clobbering their work.
      let q = sb.from("projects")
        .update({ data: doc, title, updated_at: new Date().toISOString() })
        .eq("id", id).eq("owner", u.id);
      if (stamp && !force) q = q.eq("updated_at", stamp);
      const { data, error } = await q.select("id,updated_at");
      if (error) throw error;
      if (!data || !data.length) {
        if (force) throw new Error("Save failed — project may have been deleted.");
        const err = new Error("CONFLICT");
        err.code = "CONFLICT";
        throw err;
      }
      picture(data[0].id);
      return { id: data[0].id, stamp: data[0].updated_at };
    }
    const { data, error } = await sb.from("projects")
      .insert({ owner: u.id, tool: this._tool, title, data: doc })
      .select("id,updated_at").single();
    if (error) throw error;
    picture(data.id);
    return { id: data.id, stamp: data.updated_at };
  },

  /**
   * Copy a document into a brand-new row owned by the current user.
   * Works for your own projects AND for read-only shared ones, which is how
   * a share-link viewer gets an editable copy.
   */
  async duplicate(doc, title) {
    const u = await this.requireLogin();
    const { data, error } = await sb.from("projects")
      .insert({ owner: u.id, tool: this._tool, title: String(title).slice(0, 200), data: doc })
      .select("id,updated_at").single();
    if (error) throw error;
    return { id: data.id, stamp: data.updated_at };
  },

  /** Newest projects across every tool — used by the hub dashboard. */
  async listAll(limit = 8) {
    const u = await this.user();
    if (!u) return [];
    const { data, error } = await sb
      .from("projects")
      .select("id,title,tool,updated_at,is_public")
      .eq("owner", u.id)
      .order("updated_at", { ascending: false })
      .limit(limit);
    if (error) return [];
    return data || [];
  },

  /** List the current user's projects for this tool (newest first). */
  async list() {
    const u = await this.user();
    if (!u) return [];
    const { data, error } = await sb
      .from("projects")
      .select("id,title,updated_at,is_public")
      .eq("owner", u.id).eq("tool", this._tool)
      .order("updated_at", { ascending: false });
    if (error) return [];
    return data || [];
  },

  /** Load one specific project by id (own or shared). */
  async get(id) {
    const { data, error } = await sb
      .from("projects").select("*").eq("id", id).single();
    if (error || !data) return null;
    const u = await this.user();
    named(data);
    const mine = !!(u && u.id === data.owner);
    // Only hand back a row the caller is entitled to see.
    if (!mine && !data.is_public) return null;
    return {
      id: data.id, title: data.title, data: data.data,
      readOnly: !mine, stamp: data.updated_at,
    };
  },

  /** Delete one of the user's projects. */
  async remove(id) {
    const u = await this.requireLogin();
    const { error } = await sb.from("projects").delete()
      .eq("id", id).eq("owner", u.id);
    if (error) throw error;
  },

  /** Rename a project. */
  async rename(id, title) {
    const u = await this.requireLogin();
    const { error } = await sb.from("projects")
      .update({ title: String(title).slice(0, 200), updated_at: new Date().toISOString() })
      .eq("id", id).eq("owner", u.id);
    if (error) throw error;
  },

  /** Generate a unique default title like "Diagram 3" for this tool. */
  async nextTitle(base = "Untitled") {
    const rows = await this.list();
    // `base` is frequently "Copy of " + a user-supplied title, so it can
    // contain regex metacharacters. Unescaped, "My [Draft" threw
    // "Unterminated character class" and took the whole duplicate/copy flow
    // down with it, while "My (Great) Project" silently mis-matched because
    // the parens became a capture group. Escape before interpolating.
    const rx = new RegExp("^" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s+(\\d+)$");
    const nums = rows
      .map(r => (r.title||"").match(rx))
      .filter(Boolean).map(m => +m[1]);
    const n = (nums.length ? Math.max(...nums) : 0) + 1;
    return `${base} ${n}`;
  },

  /** Mark a project public and return a full share URL. */
  async makeShareLink(id) {
    const u = await this.requireLogin();
    const { error } = await sb.from("projects")
      .update({ is_public: true }).eq("id", id).eq("owner", u.id);
    if (error) throw error;
    const base = location.href.split("?")[0];
    return `${base}?share=${id}`;
  },

  /** Raw client, if a tool needs something custom. */
  client: sb,
};

// convenience: expose on window for tools that aren't ES-modules
window.FlowCloud = FlowCloud;
