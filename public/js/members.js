// File: /public/js/members.js
// Brief description: Handles the members page shell. It fills the visible profile/status
// fields from the authenticated session, shows access messaging when the user is not signed in,
// and keeps the member dashboard synchronized with the shared auth UI events.

document.addEventListener("DOMContentLoaded", () => {
  const accessMessageEl = document.getElementById("membersAccessMessage");
  const membersSectionEl = document.getElementById("membersSection");

  function setAccessMessage(message, isError = false) {
    if (!accessMessageEl) return;

    accessMessageEl.textContent = message;
    accessMessageEl.style.display = message ? "block" : "none";
    accessMessageEl.style.color = isError ? "#b00020" : "";
  }

  function showMembersSection(show) {
    if (!membersSectionEl) return;
    membersSectionEl.style.display = show ? "" : "none";
  }

  function setAll(selector, value) {
    document.querySelectorAll(selector).forEach((el) => {
      el.textContent = value;
    });
  }

  function titleCase(value) {
    const text = String(value || "").trim();
    if (!text) return "—";

    return text
      .replaceAll("_", " ")
      .replaceAll("-", " ")
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  function formatDate(value) {
    if (!value) return "—";

    const raw = String(value).trim();
    const parsed = new Date(raw);

    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleString();
    }

    const fallback = new Date(raw.replace(" ", "T") + "Z");
    if (!Number.isNaN(fallback.getTime())) {
      return fallback.toLocaleString();
    }

    return raw;
  }

  function getSafeName(user) {
    const displayName = String(user?.display_name || "").trim();
    const email = String(user?.email || "").trim();

    if (displayName) return displayName;
    if (email) return email;
    return "Member";
  }

  function renderSignedOut() {
    setAll("[data-member-name]", "Member");
    setAll("[data-member-email]", "—");
    setAll("[data-member-role]", "—");
    setAll("[data-member-status]", "Signed Out");
    setAll("[data-member-created-at]", "—");
    setAll("[data-member-updated-at]", "—");
    setAll("[data-member-session-expires]", "—");

    setAccessMessage("Please log in to access your member area.", true);
    showMembersSection(false);
  }

  function renderSignedIn(user, session = null) {
    const role = String(user?.role || "").trim().toLowerCase();
    const status = Number(user?.is_active || 0) === 1 ? "Active" : "Inactive";

    setAll("[data-member-name]", getSafeName(user));
    setAll("[data-member-email]", user?.email || "—");
    setAll("[data-member-role]", titleCase(role || "member"));
    setAll("[data-member-status]", status);
    setAll("[data-member-created-at]", formatDate(user?.created_at));
    setAll("[data-member-updated-at]", formatDate(user?.updated_at));
    setAll("[data-member-session-expires]", formatDate(session?.expires_at));

    setAccessMessage("");
    showMembersSection(true);
  }

  document.addEventListener("dd:members-ready", (event) => {
    const ok = !!event?.detail?.ok;
    const user = event?.detail?.user || null;
    const session = event?.detail?.session || null;

    if (!ok || !user) {
      renderSignedOut();
      return;
    }

    renderSignedIn(user, session);
  });

  document.addEventListener("dd:member-access-ready", (event) => {
    const ok = !!event?.detail?.ok;
    const user = event?.detail?.user || null;
    const session = event?.detail?.session || null;

    if (!ok || !user) {
      renderSignedOut();
      return;
    }

    renderSignedIn(user, session);
  });

  renderSignedOut();
});

/* Private creation passport controls; all ownership decisions remain server-side. */
document.addEventListener("DOMContentLoaded", () => {
  const anchor = document.getElementById("memberOrdersMount");
  if (!anchor || !window.DDAuth) return;
  const panel = document.createElement("section");
  panel.className = "card";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Creation passports");
  anchor.after(panel);
  const add = (parent, tag, value) => {
    const el = document.createElement(tag);
    if (value !== undefined) el.textContent = String(value);
    parent.append(el);
    return el;
  };
  let epoch = 0;
  let active = false;
  let busy = false;
  const api = async (body) => {
    const response = await window.DDAuth.apiFetch("/api/member/creation-passport", body ?
      {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)} : {method:"GET"});
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error("Passport request not confirmed. Refresh and check eligibility.");
    return data;
  };
  function field(parent, name, type = "number") {
    const label = add(parent, "label", name + " ");
    const input = add(label, "input");
    input.type = type;
    input.required = true;
    input.autocomplete = "off";
    if (type === "number") { input.min = "1"; input.step = "1"; }
    return input;
  }
  function button(parent, name, fn) {
    const b = add(parent, "button", name);
    b.type = "button"; b.className = "btn";
    b.addEventListener("click", fn);
    return b;
  }
  function consent(parent, wording) {
    const label = add(parent, "label");
    const box = add(label, "input"); box.type = "checkbox";
    label.append(document.createTextNode(" " + wording));
    return box;
  }
  async function load() {
    if (!active) return;
    const generation = ++epoch;
    panel.hidden = false;
    panel.replaceChildren();
    add(panel, "h2", "Creation passports");
    const status = add(panel, "p", "Loading private records…");
    status.setAttribute("role", "status");
    button(panel, "Refresh passports", load);
    try {
      const data = await api();
      if (!active || generation !== epoch) return;
      status.textContent = "Private purchase records only. Public QR verification and repair history are not yet available.";
      add(panel, "p", "Your member reference: " + data.member_reference);
      const secret = add(panel, "div");
      const action = async (body) => {
        if (busy || !active || generation !== epoch) return;
        busy = true;
        secret.replaceChildren();
        try {
          const result = await api(body);
          if (!active || generation !== epoch) return;
          if (result.transfer_token) {
            status.textContent = "Private offer created. Refresh to see its current status. The token is shown only here; revoking or refreshing removes it from this screen.";
            add(secret, "p", "Share privately with the intended recipient only: passport " + result.passport_id + ", version " + result.owner_version + ", expires " + new Date(result.expires_ms).toLocaleString());
            const tokenBox = field(secret, "Private one-use token", "password");
            tokenBox.readOnly = true; tokenBox.value = result.transfer_token;
            button(secret, "Show / hide private token", () => { tokenBox.type = tokenBox.type === "password" ? "text" : "password"; });
            button(secret, "Hide and clear token", () => secret.replaceChildren());
          } else { await load(); }
        } catch { if (active && generation === epoch) status.textContent = "Action not confirmed. Refresh and check eligibility."; }
        finally { busy = false; }
      };
      add(panel, "h3", "Eligible purchases");
      if (!data.eligible.length) add(panel, "p", "No eligible unclaimed purchases.");
      for (const item of data.eligible) {
        const row = add(panel, "p", item.serial_code + " ");
        button(row, "Claim passport", () => action({action:"issue", passport_id:item.passport_id}));
      }
      add(panel, "h3", "My passports");
      if (!data.owned.length) add(panel, "p", "No current eligible passports.");
      for (const item of data.owned) {
        const row = add(panel, "div");
        add(row, "p", [item.serial_code,item.variant_label,item.edition_label].filter(Boolean).join(" · "));
        if (item.pending_offer_expires_ms) {
          add(row, "p", "Pending private offer expires " + new Date(item.pending_offer_expires_ms).toLocaleString() + ". The original token cannot be retrieved. Refresh for current status.");
          button(row, "Revoke current offer", () => action({action:"revoke",passport_id:item.passport_id,owner_version:item.owner_version,expected_offer_expires_ms:item.pending_offer_expires_ms}));
        } else {
          const recipient = field(row, "Recipient member reference");
          const agree = consent(row, "I intend to transfer private passport custody to this member. This does not transfer payment, warranty or legal title.");
          button(row, "Create private transfer offer", () => {
            if (!agree.checked) { status.textContent = "Confirm transfer consent first."; return; }
            if (recipient.reportValidity()) action({action:"offer",passport_id:item.passport_id,owner_version:item.owner_version,recipient_reference:recipient.valueAsNumber,transfer_consent:true});
          });
        }
      }
      add(panel, "h3", "Accept a private transfer");
      const id = field(panel, "Passport ID"), version = field(panel, "Ownership version"), token = field(panel, "Transfer token", "password");
      const acceptConsent = consent(panel, "I accept private passport custody. Original purchaser details and payment records are not transferred.");
      button(panel, "Accept transfer", () => {
        if (!acceptConsent.checked) { status.textContent = "Confirm acceptance consent first."; return; }
        if (id.reportValidity() && version.reportValidity() && token.reportValidity()) {
          const value = token.value; token.value = "";
          action({action:"accept",passport_id:id.valueAsNumber,owner_version:version.valueAsNumber,token:value,transfer_consent:true});
        }
      });
    } catch {
      if (active && generation === epoch) status.textContent = "Private passport records unavailable. Sign in or refresh.";
    }
  }
  function session(event) {
    active = !!event.detail?.ok && String(event.detail?.user?.role || "").toLowerCase() === "member";
    if (active) load();
    else { ++epoch; panel.replaceChildren(); panel.hidden = true; }
  }
  document.addEventListener("dd:members-ready", session);
  document.addEventListener("dd:member-access-ready", session);
});
