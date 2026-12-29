/* ============================================================
 * flowcraft-local.js — the workspace of this computer
 *
 * FlowCraft was written for an online database (Supabase). Here the same
 * questions go to the small server that runs beside this page, and the
 * answers come from ordinary files. Everything above this file is unchanged:
 * it still asks for tables, versions and comments, and gets them.
 *
 * There is no account, no key and no internet.
 * ============================================================ */

const ME = { id: "local", email: "This computer" };

export async function ask(path, body) {
  const r = await fetch("/api/" + path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json", "X-FlowCraft": "1" }, body: JSON.stringify(body)
  });
  const d = await r.json();
  if (!r.ok) { const e = new Error(d.error || "FlowCraft did not answer."); e.status = r.status; throw e; }
  return d;
}

class Query {
  constructor(table) { this.q = { table, do: "select", where: [], cols: "*" }; }
  select(cols = "*", { count, head } = {}) { this.q.cols = cols; this.count = count; this.head = head; return this; }
  insert(row) { this.q.do = "insert"; this.q.row = row; return this; }
  update(row) { this.q.do = "update"; this.q.row = row; return this; }
  delete() { this.q.do = "delete"; return this; }
  eq(c, v) { this.q.where.push([c, "eq", v]); return this; }
  is(c, v) { this.q.where.push([c, "is", v]); return this; }
  not(c, _, v) { this.q.where.push([c, "not", v]); return this; }
  order(c, { ascending = true } = {}) { this.q.order = [c, ascending]; return this; }
  limit(n) { this.q.limit = n; return this; }
  single() { this.one = true; return this; }
  async run() {
    try {
      const { rows } = await ask("table", this.q);
      if (this.head) return { data: null, count: rows.length, error: null };
      if (this.one) return rows.length ? { data: rows[0], error: null } : { data: null, error: { message: "not found" } };
      return { data: rows, error: null, ...(this.count ? { count: rows.length } : {}) };
    } catch (e) {
      // A save that lost the race looks like the online one did: no row was changed.
      if (e.status === 409) return { data: [], error: null };
      return { data: null, error: { message: e.message } };
    }
  }
  then(a, b) { return this.run().then(a, b); }
}

const nothing = { on() { return nothing; }, subscribe(f) { f && f("SUBSCRIBED"); return nothing; }, track: async () => {}, send: async () => {}, unsubscribe() {}, presenceState: () => ({}) };

export function createClient() {
  return {
    auth: {
      getUser: async () => ({ data: { user: ME } }),
      getSession: async () => ({ data: { session: { user: ME } } }),
      signOut: async () => {},
      onAuthStateChange() {}
    },
    from: t => new Query(t),
    async rpc(name) {
      if (name !== "my_projects") return { data: null, error: { message: "not available on this computer" } };
      const r = await new Query("projects").select("id,title,tool,updated_at,tags").order("updated_at", { ascending: false });
      return { data: r.data && r.data.map(x => ({ ...x, role: "owner" })), error: r.error };
    },
    channel: () => nothing,
    removeChannel() {},
    // Pictures stay inside the project, so one file holds everything.
    here: true, storage: { from: () => ({ upload: async () => ({ error: { message: "kept in the project" } }), getPublicUrl: () => ({ data: {} }) }) }
  };
}

/* The last errors of the pages stay in this browser, for the report on the help page. No drawing is in them. */
const fault = (say, at) => { try {
  const l = (JSON.parse(localStorage.getItem("flowcraft-faults")) || []).filter(x => x.say !== say || x.at !== at);
  l.push({ on: new Date().toISOString().slice(0, 16).replace("T", " "), page: location.pathname.slice(1), say, at });
  localStorage.setItem("flowcraft-faults", JSON.stringify(l.slice(-12)));
} catch { /* storage is off */ } };
const place = s => (String(s || "").match(/[\w-]+\.(?:js|mjs|html):\d+:\d+/) || [""])[0];
addEventListener("error", e => { if (e.message) fault(String(e.message).slice(0, 200), place(e.error?.stack)); });
addEventListener("unhandledrejection", e => { if (e.reason instanceof Error && e.reason.name !== "AbortError") fault(String(e.reason.message).slice(0, 200), place(e.reason.stack)); });

/* The program ends by itself when its last window is closed. */
/* One window speaks for all of them: a browser opens only six connections to one address, and the seventh window would wait for ever. When that window closes, the next one takes over. */
if (!window.__fcAlive) {
  const here = () => { window.__fcAlive = new EventSource("/api/alive"); }; window.__fcAlive = true;
  if (navigator.locks) navigator.locks.request("flowcraft-here", () => { here(); return new Promise(() => {}); }).catch(here); else here();
}

/* ---- a small picture of each project, for the list and for Papershelf ---- */
let wait = null;
const EDGE = 1100;
export function picture(id) {
  clearTimeout(wait);
  wait = setTimeout(async () => {
    try {
      const got = window.FC_EXPORT_SOURCE && await window.FC_EXPORT_SOURCE.svgString({ transparent: false });
      if (!got || !got.str || !(got.w > 0) || !(got.h > 0)) return;
      const k = Math.min(2, EDGE / Math.max(got.w, got.h));
      const im = new Image();
      await new Promise((a, b) => { im.onload = a; im.onerror = b; im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(got.str.toWellFormed ? got.str.toWellFormed() : got.str); });
      const paint = k => {
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(got.w * k)); c.height = Math.max(1, Math.round(got.h * k));
        const x = c.getContext("2d");
        x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
        x.drawImage(im, 0, 0, c.width, c.height);
        return c;
      };
      const r = await ask("preview", { id, w: got.w, png: paint(k).toDataURL("image/png").split(",")[1] });
      // a text of Papershelf shows this drawing: it gets a picture that is sharp on paper
      if (r.sharp) {
        const b = await new Promise(ok => paint(Math.min(3.2, 3600 / Math.max(got.w, got.h))).toBlob(ok, "image/png"));
        if (b) await fetch(`/api/figure/${id}/${got.w.toFixed(2)}`, { method: "POST", headers: { "X-FlowCraft": "1" }, body: b });
      }
    } catch (e) { console.warn("no picture of this project:", e && e.message); }
  }, 1200);
}

export const reveal = id => ask("reveal", { id: id || null });

/* ---- the window ----
 * The bars of the tools are longer than the screen of a laptop, and Save, the
 * name and Projects were at the hidden end. The bar now takes a second line.
 * The logo leads back to the list of projects. */
const css = document.createElement("style");
css.textContent = `
  #topbar{height:auto !important;min-height:52px;flex-wrap:wrap !important;overflow:visible !important;row-gap:4px;padding-top:6px !important;padding-bottom:6px !important}
  #brand,#topbar .brand{cursor:pointer}
  #folderRow{display:none !important}
  dialog[open]:modal{margin:auto}`;
document.head.appendChild(css);
const brand = document.querySelector("#brand, #topbar .brand, #topbar .logo");
if (brand) { brand.title = "All projects"; brand.addEventListener("click", () => { location.href = "flowcraft-hub.html"; }); }
