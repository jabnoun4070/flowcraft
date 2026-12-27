/* ============================================================
 * flowcraft-workspace.js — history, sharing, comments, organisation
 *
 * Sits on top of FlowCloud. Each export is independent so tools can
 * pull in only what they need.
 *   FCHistory   — snapshot + restore
 *   FCShare     — invite people, manage roles, link sharing
 *   FCComments  — anchored comments incl. share-link viewers
 *   FCTrash     — soft delete + restore
 *   FCTags      — tag a project, filter by tag
 * ============================================================ */

import { FlowCloud } from "./flowcraft-cloud.js";
import { FCDialog } from "./flowcraft-extras.js";

const sb = FlowCloud.client;
const esc = t => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const ago = d => {
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return Math.round(s / 60) + "m ago";
  if (s < 86400) return Math.round(s / 3600) + "h ago";
  if (s < 604800) return Math.round(s / 86400) + "d ago";
  return new Date(d).toLocaleDateString();
};

/* ============================================================
 * FCHistory — version snapshots
 * ============================================================ */
export const FCHistory = {
  _sinceSnap: 0,
  EVERY: 15,          // snapshot roughly every N autosaves

  /** Call after each successful save; snapshots periodically. */
  async maybeSnapshot(projectId, data, title) {
    if (!projectId) return;
    if (++this._sinceSnap < this.EVERY) return;
    this._sinceSnap = 0;
    await this.snapshot(projectId, data, title);
  },

  async snapshot(projectId, data, title, label = null) {
    if (!projectId) return null;
    try {
      const { data: u } = await sb.auth.getUser();
      const { data: row, error } = await sb.from("project_versions")
        .insert({ project_id: projectId, data, title, label, author: u?.user?.id })
        .select("id").single();
      if (error) throw error;
      return row.id;
    } catch (e) { console.warn("snapshot failed", e.message); return null; }
  },

  async list(projectId) {
    const { data, error } = await sb.from("project_versions")
      .select("id,title,label,created_at,author")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false });
    return error ? [] : (data || []);
  },

  async get(id) {
    const { data, error } = await sb.from("project_versions")
      .select("*").eq("id", id).single();
    return error ? null : data;
  },

  /**
   * Compare two document states element-by-element.
   * "Which version was before we moved auth out?" is the real question;
   * a list of 30 unlabelled snapshots doesn't answer it.
   */
  diff(oldDoc, newDoc, adapter) {
    const listOf = d => {
      if (!d) return [];
      if (adapter && adapter.listFrom) return adapter.listFrom(d) || [];
      // Fall back to whichever element array this tool uses.
      return d.shapes || d.layers || d.screens || d.tables ||
             (d.pages && d.pages[0] && d.pages[0].state && d.pages[0].state.shapes) || [];
    };
    const idOf = el => el.id;
    const labelOf = el => String(el.text || el.name || (el.props && el.props.text) || "")
      .split("\n")[0].slice(0, 40) || ("#" + idOf(el));

    const A = new Map(listOf(oldDoc).map(e => [idOf(e), e]));
    const B = new Map(listOf(newDoc).map(e => [idOf(e), e]));
    const added = [], removed = [], changed = [];

    for (const [id, el] of B) if (!A.has(id)) added.push(labelOf(el));
    for (const [id, el] of A) if (!B.has(id)) removed.push(labelOf(el));
    for (const [id, el] of B) {
      if (!A.has(id)) continue;
      const a = A.get(id);
      const moved = a.x !== el.x || a.y !== el.y;
      const resized = a.w !== el.w || a.h !== el.h;
      const retext = labelOf(a) !== labelOf(el);
      const restyled = a.fill !== el.fill || a.stroke !== el.stroke;
      if (moved || resized || retext || restyled) {
        const what = [retext && "text", moved && "moved", resized && "resized", restyled && "restyled"]
          .filter(Boolean).join(", ");
        changed.push(`${labelOf(el)} — ${what}`);
      }
    }
    return { added, removed, changed,
             total: added.length + removed.length + changed.length };
  },

  /** Side-by-side comparison of a snapshot against the live document. */
  async compare(versionId, currentData, onRestore) {
    const v = await this.get(versionId);
    if (!v) return;
    const d = this.diff(v.data, currentData(), window.FC_COLLAB_ADAPTER);
    const section = (title, items, color) => !items.length ? "" : `
      <div style="margin-bottom:12px">
        <div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;
                    color:${color};margin-bottom:5px">${title} (${items.length})</div>
        ${items.slice(0, 12).map(t => `<div style="font-size:12.5px;color:#4A5160;padding:2px 0">${esc(t)}</div>`).join("")}
        ${items.length > 12 ? `<div style="font-size:11.5px;color:#8B93A5;margin-top:3px">…and ${items.length - 12} more</div>` : ""}
      </div>`;

    FCDialog.modal("What changed", `
      <p style="color:#6B7385;font-size:12.5px;line-height:1.5;margin-bottom:14px">
        Comparing <b>${esc(v.label || v.title || "that snapshot")}</b> (${esc(ago(v.created_at))})
        against what's on screen now.
      </p>
      ${d.total === 0
        ? `<p style="color:#8B93A5;font-size:13px">No differences — this snapshot matches the current document.</p>`
        : section("Added since", d.added, "#1B7A48") +
          section("Removed since", d.removed, "#B42318") +
          section("Modified", d.changed, "#B25E09")}
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px;padding-top:14px;border-top:1px solid #EEF0F5">
        <button class="tbtn" id="fcDiffBack">Back</button>
        <button class="tbtn" id="fcDiffGo" style="background:#3D6BFF;color:#fff">Restore this version</button>
      </div>`);
    document.getElementById("fcDiffBack").onclick = () => FCDialog.close();
    document.getElementById("fcDiffGo").onclick = async () => {
      await this.snapshot(v.project_id, currentData(), null, "Before restore");
      onRestore(v.data);
      FCDialog.close();
    };
  },

  /**
   * Open the history browser.
   * onRestore(versionData) should apply it to the live document.
   */
  async open(projectId, onRestore, currentData, currentTitle) {
    FCDialog.modal("Version history", "<p style='color:#8B93A5'>Loading…</p>");
    const rows = await this.list(projectId);
    const body = `
      <p style="color:#4A5160;font-size:13px;line-height:1.5;margin-bottom:14px">
        Snapshots are kept automatically as you work — the newest 30 are stored.
      </p>
      <button class="tbtn" id="fcSnapNow" style="background:#3D6BFF;color:#fff;margin-bottom:14px">
        ⛳ Save a snapshot now
      </button>
      ${rows.length ? rows.map(r => `
        <div style="display:flex;align-items:center;gap:10px;padding:10px 4px;border-bottom:1px solid #EEF0F5">
          <div style="flex:1">
            <div style="font-size:13.5px;color:#171A21">${esc(r.label || r.title || "Snapshot")}</div>
            <div style="font-size:11px;color:#8B93A5">${ago(r.created_at)}</div>
          </div>
          <button class="tbtn fcVPrev" data-id="${r.id}">What changed</button>
          <button class="tbtn fcVRest" data-id="${r.id}" style="background:#3D6BFF;color:#fff">Restore</button>
        </div>`).join("")
        : "<p style='color:#8B93A5;font-size:13px'>No snapshots yet.</p>"}`;
    FCDialog.modal("Version history", body);

    document.getElementById("fcSnapNow").onclick = async () => {
      const label = await FCDialog.prompt("Name this snapshot", "Label (optional)", "");
      await this.snapshot(projectId, currentData(), currentTitle(), label || null);
      this.open(projectId, onRestore, currentData, currentTitle);
    };

    document.querySelectorAll(".fcVPrev").forEach(b => b.onclick = () =>
      this.compare(b.dataset.id, currentData, onRestore));

    document.querySelectorAll(".fcVRest").forEach(b => b.onclick = async () => {
      const v = await this.get(b.dataset.id);
      if (!v) return;
      await this.snapshot(projectId, currentData(), currentTitle(), "Before restore");
      onRestore(v.data);
      FCDialog.close();
    });
  }
};

/* ============================================================
 * FCShare — people & roles
 * ============================================================ */
export const FCShare = {
  async members(projectId) {
    const { data, error } = await sb.from("project_members")
      .select("user_id,role,created_at").eq("project_id", projectId);
    return error ? [] : (data || []);
  },

  /** Invite by email. Requires an RPC because client can't read auth.users. */
  async invite(projectId, email, role = "editor") {
    const { data, error } = await sb.rpc("invite_to_project", {
      pid: projectId, invitee_email: email.trim().toLowerCase(), member_role: role
    });
    if (error) throw error;
    return data;
  },

  async setRole(projectId, userId, role) {
    const { error } = await sb.from("project_members")
      .update({ role }).eq("project_id", projectId).eq("user_id", userId);
    if (error) throw error;
  },

  async remove(projectId, userId) {
    const { error } = await sb.from("project_members")
      .delete().eq("project_id", projectId).eq("user_id", userId);
    if (error) throw error;
  },

  async open(projectId, label = "project") {
    FCDialog.modal("Share", "<p style='color:#8B93A5'>Loading…</p>");
    const rows = await this.members(projectId);
    const { data: proj } = await sb.from("projects")
      .select("is_public,owner").eq("id", projectId).single();
    const link = location.href.split("?")[0] + "?share=" + projectId;

    FCDialog.modal("Share", `
      <div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8B93A5;margin-bottom:8px">Invite people</div>
      <div style="display:flex;gap:8px;margin-bottom:6px">
        <input id="fcInvEmail" type="email" placeholder="name@example.com"
          style="flex:1;height:38px;padding:0 11px;border:1px solid #D3D8E3;border-radius:9px;font-size:13.5px">
        <select id="fcInvRole" style="height:38px;border:1px solid #D3D8E3;border-radius:9px;font-size:13px;padding:0 8px">
          <option value="editor">Can edit</option>
          <option value="viewer">Can view</option>
        </select>
        <button class="tbtn" id="fcInvGo" style="background:#3D6BFF;color:#fff">Invite</button>
      </div>
      <div id="fcInvMsg" style="display:none;font-size:12.5px;padding:8px 10px;border-radius:8px;margin-bottom:10px"></div>

      <div id="fcMemList" style="margin:12px 0">
        ${rows.length ? rows.map(m => `
          <div style="display:flex;align-items:center;gap:8px;padding:8px 4px;border-bottom:1px solid #EEF0F5">
            <span style="flex:1;font-size:13px;color:#171A21">${esc(m.user_id.slice(0, 8))}…</span>
            <select class="fcMemRole" data-u="${m.user_id}" style="height:30px;border:1px solid #D3D8E3;border-radius:7px;font-size:12px">
              <option value="editor" ${m.role === "editor" ? "selected" : ""}>Can edit</option>
              <option value="viewer" ${m.role === "viewer" ? "selected" : ""}>Can view</option>
            </select>
            <button class="tbtn fcMemDel" data-u="${m.user_id}" style="color:#E5484D">✕</button>
          </div>`).join("")
          : "<p style='color:#8B93A5;font-size:12.5px'>No one invited yet.</p>"}
      </div>

      <div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8B93A5;margin:16px 0 8px">Link sharing</div>
      <label style="display:flex;align-items:center;gap:9px;font-size:13px;color:#4A5160;cursor:pointer">
        <input type="checkbox" id="fcPubTog" ${proj?.is_public ? "checked" : ""}>
        Anyone with the link can view (and comment)
      </label>
      <div id="fcLinkRow" style="display:${proj?.is_public ? "flex" : "none"};gap:8px;margin-top:10px">
        <input id="fcLinkUrl" value="${esc(link)}" readonly
          style="flex:1;height:36px;padding:0 10px;border:1px solid #D3D8E3;border-radius:8px;font-size:12.5px">
        <button class="tbtn" id="fcLinkCopy">Copy</button>
      </div>`);

    const msg = (kind, t) => {
      const m = document.getElementById("fcInvMsg");
      m.style.display = "block";
      m.style.background = kind === "err" ? "#FEECEC" : "#E7F6EE";
      m.style.color = kind === "err" ? "#B42318" : "#1B7A48";
      m.textContent = t;
    };

    document.getElementById("fcInvGo").onclick = async () => {
      const em = document.getElementById("fcInvEmail").value;
      if (!em) return;
      try {
        await this.invite(projectId, em, document.getElementById("fcInvRole").value);
        this.open(projectId, label);
      } catch (e) {
        msg("err", /not found|no user/i.test(e.message || "")
          ? "No FlowCraft account with that email. They need to sign up first."
          : (e.message || "Could not invite."));
      }
    };
    document.querySelectorAll(".fcMemRole").forEach(s => s.onchange = async () => {
      await this.setRole(projectId, s.dataset.u, s.value);
    });
    document.querySelectorAll(".fcMemDel").forEach(b => b.onclick = async () => {
      await this.remove(projectId, b.dataset.u);
      this.open(projectId, label);
    });
    document.getElementById("fcPubTog").onchange = async e => {
      await sb.from("projects").update({ is_public: e.target.checked }).eq("id", projectId);
      document.getElementById("fcLinkRow").style.display = e.target.checked ? "flex" : "none";
    };
    const lc = document.getElementById("fcLinkCopy");
    if (lc) lc.onclick = () => {
      (window.FCClip ? window.FCClip.write : navigator.clipboard.writeText.bind(navigator.clipboard))(link);
      lc.textContent = "Copied ✓";
    };
  }
};

/* ============================================================
 * FCComments
 * ============================================================ */
export const FCComments = {
  async list(projectId) {
    const { data, error } = await sb.from("project_comments")
      .select("*").eq("project_id", projectId)
      .order("created_at", { ascending: true });
    return error ? [] : (data || []);
  },
  async add(projectId, body, anchor = null) {
    const { data: u } = await sb.auth.getUser();
    const { error } = await sb.from("project_comments").insert({
      project_id: projectId, body, anchor,
      author: u?.user?.id || null,
      author_name: u?.user?.email || "Guest"
    });
    if (error) throw error;
  },

  /** Names/emails mentioned with @ — used to highlight and to hint who to tell. */
  mentions(body) {
    return [...new Set(
      (String(body || "").match(/(?:^|\s)@[\w.+-]+(?:@[\w.-]+\.\w+)?/g) || [])
        .map(m => m.trim().slice(1).toLowerCase())
    )];
  },

  /** Render a comment body with @mentions highlighted. */
  renderBody(body) {
    return esc(body).replace(/(^|\s)(@[\w.+-]+(?:@[\w.-]+\.\w+)?)/g,
      (_, pre, m) => `${pre}<span style="background:#EAF0FF;color:#2C50CC;border-radius:4px;padding:0 3px;font-weight:600">${m}</span>`);
  },
  async resolve(id, resolved = true) {
    await sb.from("project_comments").update({ resolved }).eq("id", id);
  },
  async remove(id) { await sb.from("project_comments").delete().eq("id", id); },

  async open(projectId, { readOnly = false } = {}) {
    FCDialog.modal("Comments", "<p style='color:#8B93A5'>Loading…</p>");
    const rows = await this.list(projectId);
    const open = rows.filter(r => !r.resolved), done = rows.filter(r => r.resolved);
    const item = (r) => `
      <div style="padding:10px 4px;border-bottom:1px solid #EEF0F5;${r.resolved ? "opacity:.55" : ""}">
        <div style="display:flex;align-items:baseline;gap:8px">
          <b style="font-size:12.5px;color:#171A21">${esc(r.author_name || "Someone")}</b>
          <span style="font-size:11px;color:#8B93A5">${ago(r.created_at)}</span>
          <span style="flex:1"></span>
          <button class="tbtn fcCRes" data-id="${r.id}" style="font-size:11px">${r.resolved ? "Reopen" : "Resolve"}</button>
          <button class="tbtn fcCDel" data-id="${r.id}" style="color:#E5484D;font-size:11px">✕</button>
        </div>
        <div style="font-size:13px;color:#4A5160;line-height:1.5;margin-top:4px;white-space:pre-wrap">${this.renderBody(r.body)}</div>
      </div>`;
    FCDialog.modal("Comments", `
      <div style="display:flex;gap:8px;margin-bottom:14px">
        <input id="fcCBody" placeholder="Leave a comment…"
          style="flex:1;height:38px;padding:0 11px;border:1px solid #D3D8E3;border-radius:9px;font-size:13.5px">
        <button class="tbtn" id="fcCAdd" style="background:#3D6BFF;color:#fff">Post</button>
      </div>
      ${open.length ? open.map(item).join("") : "<p style='color:#8B93A5;font-size:13px'>No open comments.</p>"}
      ${done.length ? `<div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8B93A5;margin:16px 0 6px">Resolved</div>${done.map(item).join("")}` : ""}`);

    const post = async () => {
      const v = document.getElementById("fcCBody").value.trim();
      if (!v) return;
      try {
        await this.add(projectId, v);
        const who = this.mentions(v);
        if (who.length) {
          // We can't email from the client; be honest about it rather than
          // implying a notification was sent.
          window.toast && window.toast(`Mentioned ${who.join(", ")} — they'll see it next time they open this project.`);
        }
        this.open(projectId, { readOnly });
      }
      catch (e) { alert(e.message || "Could not post."); }
    };
    document.getElementById("fcCAdd").onclick = post;
    document.getElementById("fcCBody").addEventListener("keydown", e => {
      if (e.key === "Enter") post();
    });
    document.querySelectorAll(".fcCRes").forEach(b => b.onclick = async () => {
      const r = rows.find(x => x.id === b.dataset.id);
      await this.resolve(b.dataset.id, !r.resolved);
      this.open(projectId, { readOnly });
    });
    document.querySelectorAll(".fcCDel").forEach(b => b.onclick = async () => {
      await this.remove(b.dataset.id);
      this.open(projectId, { readOnly });
    });
  },

  /** Unresolved count, for a toolbar badge. */
  async count(projectId) {
    const { count } = await sb.from("project_comments")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId).eq("resolved", false);
    return count || 0;
  },

  /* ============================================================
   * Anchored pins — comments attached to a point on the canvas
   * ============================================================ */
  _pinLayer: null,
  _pinMode: false,
  _adapter: null,
  _projectId: null,

  /**
   * enablePins({ projectId, docToScreen, canvasPoint, hostEl })
   *   docToScreen(x,y) -> {x,y} screen px
   *   canvasPoint(ev)  -> {x,y} document coords
   */
  enablePins({ projectId, docToScreen, canvasPoint, elementBox, elementAt, onCountChange }) {
    this._projectId = projectId;
    this._adapter = { docToScreen, canvasPoint, elementBox, elementAt, onCountChange };
    if (!this._pinLayer) {
      const l = document.createElement("div");
      l.id = "fcPinLayer";
      l.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:99997";
      document.body.appendChild(l);
      this._pinLayer = l;
    }
    this.refreshPins();
  },

  /** Toggle "click the canvas to drop a comment" mode. */
  togglePinMode(on) {
    this._pinMode = on === undefined ? !this._pinMode : on;
    document.body.style.cursor = this._pinMode ? "crosshair" : "";
    if (this._pinMode) {
      this._clickHandler = async ev => {
        if (ev.target.closest(".fcPin, #fcModal, #fcPal, .tbtn, #toolbar")) return;
        const pt = this._adapter?.canvasPoint(ev);
        if (!pt) return;
        ev.preventDefault(); ev.stopPropagation();
        this.togglePinMode(false);
        const body = await FCDialog.prompt("New comment", "Your comment", "");
        if (!body) return;
        // Prefer anchoring to whatever element is under the click, so the
        // comment travels with the shape. Store the point too, as a fallback
        // for when that element is later deleted.
        let anchor = { x: pt.x, y: pt.y };
        if (this._adapter.elementAt) {
          const hit = this._adapter.elementAt(pt.x, pt.y);
          if (hit && hit.id != null) {
            anchor = { elementId: hit.id, x: pt.x, y: pt.y };
            if (hit.box && hit.box.w && hit.box.h) {
              anchor.ox = (pt.x - hit.box.x) / hit.box.w;
              anchor.oy = (pt.y - hit.box.y) / hit.box.h;
            }
          }
        }
        await this.add(this._projectId, body, anchor);
        this.refreshPins();
      };
      window.addEventListener("pointerdown", this._clickHandler, true);
    } else if (this._clickHandler) {
      window.removeEventListener("pointerdown", this._clickHandler, true);
      this._clickHandler = null;
    }
    return this._pinMode;
  },

  async refreshPins() {
    if (!this._pinLayer || !this._projectId) return;
    const rows = (await this.list(this._projectId))
      .filter(r => r.anchor && !r.resolved &&
                   (typeof r.anchor.x === "number" || r.anchor.elementId != null));
    this._pins = rows;
    this.paintPins();
    if (this._adapter?.onCountChange) this._adapter.onCountChange();
  },

  /**
   * Where should a pin sit right now?
   * If it's anchored to an element, follow that element (so the comment
   * tracks the shape when someone moves it). Fall back to the stored point.
   */
  _pinPoint(anchor) {
    if (anchor.elementId != null && this._adapter?.elementBox) {
      const b = this._adapter.elementBox(anchor.elementId);
      if (b) {
        // Keep the original offset within the element if we have one.
        const ox = typeof anchor.ox === "number" ? anchor.ox : 0.5;
        const oy = typeof anchor.oy === "number" ? anchor.oy : 0;
        return { x: b.x + b.w * ox, y: b.y + b.h * oy };
      }
      // Element deleted — fall through to the stored coordinate if present.
    }
    if (typeof anchor.x === "number") return { x: anchor.x, y: anchor.y };
    return null;
  },

  /** Re-place pins after pan/zoom — call from the tool's applyView(). */
  paintPins() {
    const l = this._pinLayer;
    if (!l || !this._adapter) return;
    const rows = this._pins || [];
    l.innerHTML = rows.map((r, i) => {
      const p = this._pinPoint(r.anchor);
      if (!p) return "";
      const s = this._adapter.docToScreen(p.x, p.y);
      if (!s) return "";
      const orphan = r.anchor.elementId != null && this._adapter.elementBox &&
                     !this._adapter.elementBox(r.anchor.elementId);
      return `<div class="fcPin" data-id="${r.id}" title="${esc(r.body).slice(0, 120)}"
        style="position:absolute;left:${s.x}px;top:${s.y}px;transform:translate(-50%,-100%);
               pointer-events:auto;cursor:pointer">
        <div style="background:${orphan ? "#8B93A5" : "#E8A33D"};color:#fff;width:24px;height:24px;
                    border-radius:50% 50% 50% 2px;display:grid;place-items:center;font-size:11px;
                    font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,.25);border:2px solid #fff">${i + 1}</div>
      </div>`;
    }).join("");
    l.querySelectorAll(".fcPin").forEach(p => p.onclick = e => {
      e.stopPropagation();
      this.openThread(p.dataset.id);
    });
  },

  async openThread(commentId) {
    const r = (this._pins || []).find(x => x.id === commentId);
    if (!r) return;
    FCDialog.modal("Comment", `
      <div style="padding:4px 0 12px">
        <b style="font-size:12.5px">${esc(r.author_name || "Someone")}</b>
        <span style="font-size:11px;color:#8B93A5;margin-left:6px">${ago(r.created_at)}</span>
        <div style="font-size:13.5px;color:#4A5160;line-height:1.55;margin-top:6px;white-space:pre-wrap">${this.renderBody(r.body)}</div>
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end;border-top:1px solid #EEF0F5;padding-top:12px">
        <button class="tbtn" id="fcPinDel" style="color:#E5484D">Delete</button>
        <button class="tbtn" id="fcPinRes" style="background:#2EA26B;color:#fff">Resolve</button>
      </div>`);
    document.getElementById("fcPinRes").onclick = async () => {
      await this.resolve(commentId, true); FCDialog.close(); this.refreshPins();
    };
    document.getElementById("fcPinDel").onclick = async () => {
      await this.remove(commentId); FCDialog.close(); this.refreshPins();
    };
  }
};

/* ============================================================
 * FCTrash — soft delete
 * ============================================================ */
export const FCTrash = {
  async softDelete(id) {
    const { error } = await sb.from("projects")
      .update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) throw error;
  },
  async restore(id) {
    const { error } = await sb.from("projects")
      .update({ deleted_at: null }).eq("id", id);
    if (error) throw error;
  },
  async list() {
    const { data: u } = await sb.auth.getUser();
    if (!u?.user) return [];
    const { data, error } = await sb.from("projects")
      .select("id,title,tool,deleted_at")
      .eq("owner", u.user.id)
      .not("deleted_at", "is", null)
      .order("deleted_at", { ascending: false });
    return error ? [] : (data || []);
  },
  async purge(id) {
    const { error } = await sb.from("projects").delete().eq("id", id);
    if (error) throw error;
  },

  async open() {
    FCDialog.modal("Trash", "<p style='color:#8B93A5'>Loading…</p>");
    const rows = await this.list();
    FCDialog.modal("Trash", `
      <p style="color:#4A5160;font-size:13px;line-height:1.5;margin-bottom:14px">
        Deleted projects stay here until you delete them for ever.
      </p>
      ${rows.length ? rows.map(r => `
        <div style="display:flex;align-items:center;gap:8px;padding:9px 4px;border-bottom:1px solid #EEF0F5">
          <span style="flex:1;font-size:13px">${esc(r.title || "Untitled")}
            <span style="color:#8B93A5;font-size:11px">· ${esc(r.tool)}</span></span>
          <span style="font-size:11px;color:#8B93A5">${ago(r.deleted_at)}</span>
          <button class="tbtn fcTRes" data-id="${r.id}" style="background:#3D6BFF;color:#fff">Restore</button>
          <button class="tbtn fcTPur" data-id="${r.id}" style="color:#E5484D">Delete forever</button>
        </div>`).join("")
        : "<p style='color:#8B93A5;font-size:13px'>Trash is empty.</p>"}`);
    document.querySelectorAll(".fcTRes").forEach(b => b.onclick = async () => {
      await this.restore(b.dataset.id); this.open();
    });
    document.querySelectorAll(".fcTPur").forEach(b => b.onclick = async () => {
      const ok = await FCDialog.confirm("Delete forever",
        "This cannot be undone. The project will be permanently removed.");
      if (!ok) return;
      await this.purge(b.dataset.id); this.open();
    });
  }
};

/* ============================================================
 * FCTags
 * ============================================================ */
export const FCTags = {
  async set(projectId, tags) {
    const clean = [...new Set(tags.map(t => t.trim().toLowerCase()).filter(Boolean))].slice(0, 12);
    const { error } = await sb.from("projects").update({ tags: clean }).eq("id", projectId);
    if (error) throw error;
    return clean;
  },
  async all() {
    const { data: u } = await sb.auth.getUser();
    if (!u?.user) return [];
    const { data } = await sb.from("projects")
      .select("tags").eq("owner", u.user.id).is("deleted_at", null);
    const set = new Set();
    (data || []).forEach(r => (r.tags || []).forEach(t => set.add(t)));
    return [...set].sort();
  },

  async edit(projectId, current = []) {
    const val = await FCDialog.prompt("Tags", "Comma-separated", (current || []).join(", "));
    if (val === null) return null;
    return await this.set(projectId, val.split(","));
  }
};

Object.assign(window, { FCHistory, FCShare, FCComments, FCTrash, FCTags });
