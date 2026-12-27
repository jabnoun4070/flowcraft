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

