// The views of BOM viewer v2.1. They draw from the data object that model.js builds
// from the loaded BOMs, and they redraw when the data changes.
//
//   BomViews.start()           attach the page-wide listeners, once
//   BomViews.setData(data)     show new data (resets the selection)
//   BomViews.clear()           forget the data
//
// Every piece of text from a BOM goes through esc() before it is put in the page.
// Links go only to the CWE and CAPEC websites, and only for numeric IDs.
"use strict";

const BomViews = (function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dict = () => Object.create(null);
  const num = (v) => (/^\d{1,7}$/.test(String(v)) ? String(v) : null);

  let D = null, ent, adj, riskThreats, entities;
  let sel = null, hist = [], tab = "overview", archSel = null;
  let ucFilter = "", exKind = "component", exQ = "", ucSel = null, hmTax = "STRIDE", hmCell = null;
  // Filters of the threats table on the Threats page.
  let thQ = "", thUc = "", thS = "", thM = "", thMiss = "";

  const TABS = [["overview", "Overview"], ["threats", "Threats"], ["arch", "Architecture"], ["explorer", "Explorer"], ["usecase", "Use cases"], ["heat", "Heatmap"], ["risks", "Risks"], ["std", "Standards"], ["exportV", "Export"]];
  // Pages that are designed so far. The other views below are kept from v2 and are not in the navigation yet.
  const PAGES = ["overview", "threats", "arch", "exportV"];
  // Architecture items. On the Architecture page these show under the diagram; other items open the details panel.
  const ARCH_KINDS = ["component", "actor", "flow", "zone", "boundary"];
  function drawNav() {
    const n = $("#side");
    n.hidden = false;
    n.innerHTML = `<h3>Pages</h3>` + TABS.map((t) => PAGES.includes(t[0])
      ? `<button data-tab="${t[0]}" ${t[0] === tab ? 'aria-current="page"' : ""}>${esc(t[1])}</button>`
      : `<button disabled title="Not designed yet">${esc(t[1])}<span class="soon">soon</span></button>`).join("");
  }
  // The seven MAESTRO layers, in layer order: [value used in the BOMs, name]. A value outside this list is shown as "Other".
  const MAESTRO = [["foundation-models", "L1: Foundation Model"], ["data-operations", "L2: Data Operations"], ["agent-frameworks", "L3: Agent Frameworks"],
    ["deployment-and-infrastructure", "L4: Deployment Infrastructure"], ["evaluation-and-observability", "L5: Evaluation and Observability"],
    ["security-and-compliance", "L6: Security and Compliance"], ["agent-ecosystem", "L7: Agent Ecosystem"]];
  const catLabel = (tax, c) => { const m = tax === "MAESTRO" && MAESTRO.find((x) => x[0] === c); return m ? m[1] : c; };
  /** MAESTRO categories on the loaded threats: all seven layers in order (also with 0), then any other value. */
  function maestroCats() {
    const seen = new Set(D.threats.flatMap((t) => cat(t, "MAESTRO")));
    return MAESTRO.map((m) => m[0]).concat([...seen].filter((c) => !MAESTRO.some((m) => m[0] === c)).sort());
  }
  const KIND = { component: "Components", actor: "Actors", flow: "Flows", threat: "Threats", control: "Controls", risk: "Risks", scenario: "Threat scenarios", damage: "Damage scenarios", weakness: "Weaknesses", req: "Standard requirements", pattern: "Attack patterns", party: "Threat actors", zone: "Zones", boundary: "Trust boundaries", usecase: "Use cases" };
  const ORDER = ["threat", "control", "req", "risk", "scenario", "damage", "weakness", "pattern", "component", "actor", "flow", "zone", "boundary", "usecase", "party"];

  const canon = (id) => (D.realizes[id] || id);
  const oid = (id) => String(id).split("@")[0];
  const cat = (t, tax) => t.categories.filter((c) => c.taxonomy === tax).map((c) => c.category);
  const nm = (id) => (ent[id] ? ent[id].label : String(id).split(":").pop());
  const nb = (id, kind) => [...(adj[id] || [])].filter((x) => !kind || ent[x].kind === kind);
  const nbs = (ids, kind) => [...new Set(ids.flatMap((i) => nb(i, kind)))];
  const nT = (id) => nb(canon(id), "threat").length;
  const ref = (id, short) => (ent[id] ? `<button class="ref k-${ent[id].kind}" data-id="${esc(id)}" title="${esc(ent[id].kind)}">${esc(short && nm(id).length > 46 ? nm(id).slice(0, 44) + "…" : nm(id))}</button>` : esc(id));
  const refs = (ids, short) => (ids.length ? ids.map((i) => ref(i, short)).join("") : '<span class="muted small">none</span>');
  const lvlChip = (l) => (l ? `<span class="lvl ${esc(l)}">${esc(l)}</span>` : "");

  // ------------------------------------------------------------------ data
  function setData(data) {
    D = data; sel = null; hist = []; archSel = null; ucFilter = ""; ucSel = null; hmCell = null; exQ = "";
    thQ = ""; thUc = ""; thS = ""; thM = ""; thMiss = "";
    ent = dict(); adj = dict();
    const add = (l, k, f) => l.forEach((o) => { if (!ent[o.id]) ent[o.id] = Object.assign({}, o, { kind: k, label: f ? f(o) : (o.name || String(o.id).split(":").pop()) }); });
    add(D.components, "component"); add(D.actors, "actor"); add(D.flows, "flow"); add(D.threats, "threat"); add(D.controls, "control"); add(D.risks, "risk");
    add(D.scenarios, "scenario"); add(D.damage, "damage"); add(D.weaknesses, "weakness", (o) => ((o.cwe || "") + " " + o.name).trim());
    add(D.requirements, "req", (o) => (o.identifier + " " + o.title).trim()); add(D.usecases, "usecase"); add(D.zones, "zone"); add(D.boundaries, "boundary");
    add(D.patterns, "pattern", (o) => "CAPEC-" + o.capec + " " + o.name); add(D.parties, "party");
    const link = (a, b) => { if (!ent[a] || !ent[b] || a === b) return; (adj[a] = adj[a] || new Set()).add(b); (adj[b] = adj[b] || new Set()).add(a); };
    D.threats.forEach((t) => { t.affects.forEach((x) => link(t.id, canon(x))); t.mitigations.forEach((x) => link(t.id, x)); t.weaknesses.forEach((x) => link(t.id, x)); t.patterns.forEach((x) => link(t.id, x)); });
    D.controls.forEach((c) => { c.appliesTo.forEach((x) => link(c.id, canon(x))); c.satisfies.forEach((x) => link(c.id, x)); });
    D.risks.forEach((r) => { r.affects.forEach((x) => link(r.id, canon(x))); r.relatedThreats.forEach((x) => link(r.id, x)); r.damage.forEach((x) => link(r.id, x)); r.responseControls.forEach((x) => link(r.id, x)); });
    D.scenarios.forEach((s) => { s.threats.forEach((x) => link(s.id, x)); s.affects.forEach((x) => link(s.id, canon(x))); s.damage.forEach((x) => link(s.id, x)); link(s.id, s.actor); });
    D.damage.forEach((x) => x.affects.forEach((a) => link(x.id, canon(a))));
    D.flows.forEach((f) => { link(f.id, canon(f.source)); link(f.id, canon(f.destination)); f.usecases.forEach((u) => link(f.id, u)); });
    D.components.forEach((c) => link(c.id, c.zone)); D.actors.forEach((a) => link(canon(a.id), a.zone));
    D.zones.forEach((z) => z.children.forEach((c) => link(z.id, c)));
    D.boundaries.forEach((b) => b.zones.forEach((z) => link(b.id, z)));
    riskThreats = new Set(D.risks.flatMap((r) => r.relatedThreats));
    entities = D.components.map((c) => c.id).concat(D.actors.filter((a) => !D.realizes[a.id]).map((a) => a.id));
    if (!TABS.some((t) => t[0] === tab && PAGES.includes(t[0]))) tab = "overview";
    drawNav();
    drawDetail();
    show(tab);
  }
  function clear() { D = null; $("#side").hidden = true; $("#detail").hidden = true; $("#main").innerHTML = ""; }

  // ------------------------------------------------------------------ details panel
  function open(id) { if (!ent[id]) return; if (sel && sel !== id) hist.push(sel); sel = id; drawDetail(); refresh(); }
  function refresh() {
    document.querySelectorAll(".item[data-id]").forEach((n) => n.setAttribute("aria-current", n.dataset.id === sel));
    document.querySelectorAll("svg [data-id]").forEach((n) => n.classList.toggle("sel", n.dataset.id === sel));
  }
  function drawDetail() {
    const a = $("#detail");
    if (!sel) { a.hidden = true; return; }
    a.hidden = false;
    const e = ent[sel], c = canon(sel);
    let h = `<div class="row2 noprint"><button class="btn" id="dback" ${hist.length ? "" : "disabled"}>Back</button><button class="btn" id="dclose">Close</button></div>
 <span class="chip i">${esc(e.kind)}</span>${e.type ? `<span class="chip">${esc(e.type)}</span>` : ""}<h2>${esc(e.label)}</h2><div class="muted small">${esc(sel)}</div>`;
    if (e.description) h += `<p>${esc(e.description)}</p>`;
    if (e.statement) h += `<p>${esc(e.statement)}</p>`;
    const meta = [];
    if (e.kind === "threat") {
      e.categories.forEach((x) => meta.push(`<span class="chip">${esc(x.taxonomy)}: ${esc(x.category)}</span>`));
      meta.push(`<span class="chip">origin: ${esc(e.origin)}</span>`, `<span class="chip">${esc(e.source)}</span>`);
      e.technique.forEach((t) => meta.push(`<span class="chip w">${esc(t)}</span>`));
      e.nistEvent.forEach((t) => meta.push(`<span class="chip">${esc(t)}</span>`));
      if (!riskThreats.has(sel)) meta.push('<span class="chip w">not named by a risk</span>');
    }
    if (e.kind === "control") meta.push(`<span class="chip c">${esc(e.category)}</span><span class="chip">${esc(e.status)}</span>${e.tier ? `<span class="chip">tier ${esc(e.tier)}</span>` : ""}`);
    if (e.kind === "risk") {
      meta.push(`likelihood ${lvlChip(e.likelihood)} impact ${lvlChip(e.impact)} <span class="chip">${esc(e.status)}</span> <span class="chip">response: ${esc(e.strategy)}</span>`);
      if (e.rationale) h += `<p class="small muted">${esc(e.rationale)}</p>`;
    }
    if (e.kind === "scenario") {
      meta.push(`<span class="chip">${esc(nm(e.actor))}</span><span class="chip">intent: ${esc(e.intent)}</span><span class="chip">access: ${esc(e.access)}</span><span class="chip">vector: ${esc(e.vector)}</span>${(e.motivation || []).map((m) => `<span class="chip">${esc(m)}</span>`).join("")} likelihood ${lvlChip(e.likelihood)}`);
      if (e.rationale) h += `<p class="small muted">${esc(e.rationale)}</p>`;
    }
    if (e.kind === "damage") e.impacts.forEach((i) => { meta.push(`${lvlChip(i.level)} ${i.categories.map((x) => `<span class="chip">${esc(x)}</span>`).join("")}`); if (i.description) h += `<p class="small">${esc(i.description)}</p>`; });
    if (e.kind === "flow") {
      meta.push(`${e.seq !== null ? `<span class="chip">step ${esc(e.seq)}</span>` : ""}${e.sync === true ? '<span class="chip">synchronous</span>' : e.sync === false ? '<span class="chip">asynchronous</span>' : ""}`);
      h += `<p class="small">${ref(canon(e.source))} → ${ref(canon(e.destination))}</p>`;
    }
    if (e.kind === "weakness" && num(String(e.cwe).replace("CWE-", ""))) meta.push(`<a href="https://cwe.mitre.org/data/definitions/${num(String(e.cwe).replace("CWE-", ""))}.html" target="_blank" rel="noopener">${esc(e.cwe)}</a>`);
    if (e.kind === "pattern" && num(e.capec)) meta.push(`<a href="https://capec.mitre.org/data/definitions/${num(e.capec)}.html" target="_blank" rel="noopener">CAPEC-${num(e.capec)}</a>`);
    if (meta.length) h += `<div>${meta.join(" ")}</div>`;
    const sec = {};
    ORDER.forEach((k) => { const direct = nb(c, k).filter((x) => x !== sel); if (direct.length) sec[k] = [direct, ""]; });
    if (["component", "actor", "flow"].includes(e.kind)) {
      const th = nb(c, "threat");
      const viaCtl = nbs(th, "control").filter((x) => !nb(c, "control").includes(x));
      if (viaCtl.length) sec.control_via = [viaCtl, "Controls reached through its threats"];
      const rq = nbs(nb(c, "control").concat(nbs(th, "control")), "req"); if (rq.length) sec.req = [rq, "Requirements satisfied by those controls"];
      const rk = nbs(th, "risk").filter((x) => !nb(c, "risk").includes(x)); if (rk.length) sec.risk_via = [rk, "Risks reached through its threats"];
      const wk = nbs(th, "weakness"); if (wk.length) sec.weakness = [wk, "Weaknesses behind its threats"];
    }
    if (e.kind === "threat") { const rq = nbs(nb(c, "control"), "req"); if (rq.length) sec.req = [rq, "Requirements satisfied by its controls"]; }
    if (e.kind === "control") { const th = nb(c, "threat"); const cm = nbs(th, "component").filter((x) => !nb(c, "component").includes(x)); if (cm.length) sec.component_via = [cm, "Other components its threats affect"]; }
    if (e.kind === "req") { const th = nbs(nb(c, "control"), "threat"); if (th.length) sec.threat_via = [th, "Threats mitigated by controls that satisfy it"]; }
    if (e.kind === "zone") { const m = D.zones.find((z) => z.id === sel); if (m) { const mem = [...new Set(m.members.map(canon))].filter((x) => ent[x]); if (mem.length) sec.member = [mem, "Members"]; } }
    const titles = { control_via: "Controls (indirect)", risk_via: "Risks (indirect)", component_via: "Components (indirect)", threat_via: "Threats (indirect)", member: "Members" };
    ORDER.concat(["control_via", "risk_via", "component_via", "threat_via", "member"]).forEach((k) => {
      if (!sec[k]) return;
      h += `<h3>${esc(titles[k] || KIND[k])} (${sec[k][0].length})</h3>${sec[k][1] ? `<div class="small muted">${esc(sec[k][1])}</div>` : ""}<div>${refs(sec[k][0], true)}</div>`;
    });
    const an = D.annotations.filter((x) => x.subjects.includes(sel));
    if (an.length) h += `<h3>Review notes (${an.length})</h3>` + an.map((x) => `<div class="card small">${esc(x.text)}</div>`).join("");
    a.innerHTML = h; a.scrollTop = 0;
    $("#dclose").onclick = () => { sel = null; hist = []; drawDetail(); refresh(); };
    $("#dback").onclick = () => { if (hist.length) { sel = hist.pop(); drawDetail(); refresh(); } };
  }

  // ------------------------------------------------------------------ tabs
  function show(t) {
    tab = t;
    if (t === "arch" && sel) { sel = null; hist = []; drawDetail(); }
    drawNav();
    ({ overview, threats: threatsV, arch, explorer, usecase, heat, risks, std, exportV })[t]();
    refresh(); $("#main").scrollTop = 0;
  }
  const empty = (what) => `<div class="note">${esc(what)}</div>`;

  // ------------------------------------------------------------------ overview
  function count(tax) { const m = {}; D.threats.forEach((t) => cat(t, tax).forEach((c) => (m[c] = (m[c] || 0) + 1))); return Object.entries(m).sort((a, b) => b[1] - a[1]); }
  // IBM Carbon colours. STRIDE and MAESTRO categories keep the same colour everywhere on the page.
  const CARBON_STRIDE = { "information-disclosure": "#6929c4", "tampering": "#1192e8", "elevation-of-privilege": "#005d5d", "denial-of-service": "#9f1853", "spoofing": "#fa4d56", "repudiation": "#b28600" };
  const CARBON_LAYERS = ["#6929c4", "#1192e8", "#005d5d", "#9f1853", "#fa4d56", "#b28600", "#a56eff"];
  function catColor(tax, c) {
    if (tax === "STRIDE") return CARBON_STRIDE[c] || "#c6c6c6";
    if (tax === "MAESTRO") { const i = MAESTRO.findIndex((m) => m[0] === c); return i >= 0 ? CARBON_LAYERS[i] : "#c6c6c6"; }
    return "#6929c4";
  }
  function bars(rows, tax) {
    if (!D.threats.length) return '<div class="muted small">No threats loaded.</div>';
    const mx = Math.max(1, ...rows.map((r) => r[1]));
    return rows.map(([k, v]) => `<div class="row"><span>${esc(catLabel(tax, k))}</span><div><div class="b2" style="width:${v / mx * 100}%;background:${catColor(tax, k)}"></div></div><b>${v}</b></div>`).join("");
  }
  function shade(n) { return n >= 6 ? "#78a9ff" : n >= 4 ? "#a6c8ff" : n >= 2 ? "#d0e2ff" : n >= 1 ? "#edf5ff" : "#fff"; }

  /** Zones as groups of columns, for the strip and the diagram. A zone that holds other zones is a group. */
  function layout(includeEmpty) {
    const childOf = dict(); D.zones.forEach((z) => z.children.forEach((c) => { childOf[c] = z.id; }));
    const zm = dict(); D.zones.forEach((z) => { zm[z.id] = z; });
    const topOf = (id) => { let g = 0; while (childOf[id] && g++ < 20) id = childOf[id]; return id; };
    const tops = D.zones.filter((z) => !childOf[z.id]).map((z) => z.id);
    const nbrs = dict();
    D.boundaries.forEach((b) => { const t = [...new Set(b.zones.map(topOf))]; if (t.length === 2) { (nbrs[t[0]] = nbrs[t[0]] || []).push(t[1]); (nbrs[t[1]] = nbrs[t[1]] || []).push(t[0]); } });
    const left = tops.slice(), order = [];
    while (left.length) {
      const last = order[order.length - 1];
      let pick = last && nbrs[last] ? left.find((x) => nbrs[last].includes(x)) : undefined;
      if (!pick) pick = left[0];
      left.splice(left.indexOf(pick), 1); order.push(pick);
    }
    const placed = new Set();
    const itemsOf = (z) => [...new Set(z.members.map(canon))].filter((i) => ent[i] && !placed.has(i)).map((i) => { placed.add(i); return i; });
    const groups = order.map((tid) => {
      const z = zm[tid], cols = [];
      const walk = (zz, depth) => {
        const own = itemsOf(zz);
        if (own.length || (includeEmpty && !zz.children.length)) cols.push({ id: zz.id, name: zz.name, items: own });
        zz.children.forEach((cid) => { if (zm[cid]) walk(zm[cid], depth + 1); });
      };
      walk(z, 0);
      return { id: tid, name: z.name, cols, nested: z.children.length > 0 };
    }).filter((g) => g.cols.length || includeEmpty);
    const rest = entities.filter((i) => !placed.has(i));
    if (rest.length) groups.push({ id: "", name: "Not in a zone", cols: [{ id: "", name: "Not in a zone", items: rest }], nested: false });
    const groupOf = dict(); groups.forEach((g, i) => { groupOf[g.id] = i; });
    const links = [];
    D.boundaries.forEach((b) => {
      const t = [...new Set(b.zones.map(topOf))].map((x) => groupOf[x]).filter((x) => x !== undefined);
      if (t.length === 2) links.push({ id: b.id, a: Math.min(t[0], t[1]), b: Math.max(t[0], t[1]) });
    });
    return { groups, links };
  }

  function checks() {
    const L = []; const add = (title, ids, of, note) => L.push({ title, ids, of, note });
    const un = new Set(); const chk = (l) => (l || []).forEach((x) => { if (typeof x === "string" && !ent[canon(x)]) un.add(x); });
    D.threats.forEach((t) => { chk(t.affects); chk(t.mitigations); chk(t.weaknesses); chk(t.patterns); });
    D.controls.forEach((c) => { chk(c.appliesTo); chk(c.satisfies); });
    D.risks.forEach((r) => { chk(r.affects); chk(r.relatedThreats); chk(r.damage); chk(r.responseControls); });
    D.scenarios.forEach((x) => { chk(x.threats); chk(x.affects); chk(x.damage); });
    D.flows.forEach((f) => chk([f.source, f.destination]));
    add("References to items that are not in the loaded BOMs", [...un], null, "Each one is a link that could not be followed.");
    const g = dict(); D.controls.forEach((c) => { (g[oid(c.id)] = g[oid(c.id)] || []).push(c.id); });
    add("Control IDs used in more than one threat-model BOM with different content", Object.values(g).filter((v) => v.length > 1).flat(), null, "Shown as separate controls, so the totals do not collapse them.");
    add("Threats not named by any risk", D.threats.filter((t) => !riskThreats.has(t.id)).map((t) => t.id), D.threats.length, "These have no risk rating in the BOMs.");
    add("Threats with no control", D.threats.filter((t) => !t.mitigations.length).map((t) => t.id), D.threats.length);
    add("Controls that mitigate no threat", D.controls.filter((c) => !D.threats.some((t) => t.mitigations.includes(c.id))).map((c) => c.id), D.controls.length);
    add("Controls not marked implemented", D.controls.filter((c) => c.status !== "implemented").map((c) => c.id), D.controls.length, 'Status in the BOMs is "recommended" or empty, so no control shows as in place.');
    add("Standard requirements with no control", D.requirements.filter((r) => !nb(r.id, "control").length).map((r) => r.id), D.requirements.length);
    add("Components and actors with no threat", entities.filter((i) => !nT(i)), entities.length);
    add("Flows with no threat", D.flows.filter((f) => !nT(f.id)).map((f) => f.id), D.flows.length);
    add("Trust boundaries with no threat", D.boundaries.filter((x) => !nb(x.id, "threat").length).map((x) => x.id), D.boundaries.length);
    add("Zones with no items assigned", D.zones.filter((z) => !z.members.length && !z.children.length).map((z) => z.id), D.zones.length);
    add("Risks with no residual rating", D.risks.filter((r) => !r.residual).map((r) => r.id), D.risks.length, "Only the inherent rating is given, so the effect of controls cannot be shown.");
    return L;
  }
  function checksPanel() {
    const L = checks(), open = L.filter((x) => x.ids.length).length;
    return `<div class="panel"><h2>Data checks</h2><div class="small muted" style="margin-bottom:8px">Run on the loaded BOMs. They show where the data is incomplete or inconsistent, which is about the BOMs and not a verdict on the system. ${open} of ${L.length} checks have findings.</div>
 <table><tr><th></th><th>Check</th><th>Found</th><th></th></tr>${L.map((x) => `<tr><td><span class="chip ${x.ids.length ? "w" : "c"}">${x.ids.length ? "Look" : "Clear"}</span></td><td>${esc(x.title)}${x.note && x.ids.length ? `<div class="small muted">${esc(x.note)}</div>` : ""}</td><td class="n">${x.ids.length}${x.of ? " of " + x.of : ""}</td><td>${x.ids.length ? `<details class="ids"><summary>Show</summary>${refs(x.ids, true)}</details>` : ""}</td></tr>`).join("")}</table></div>`;
  }

  /** The name of a use case, or its ID without the prefix when the system BOM does not name it. */
  const ucLabel = (id) => { const u = D.usecases.find((x) => x.id === id); return u ? u.name : String(id || "").replace(/^(usecase|file):/, ""); };

  function filesPanel() {
    const ucName = ucLabel;
    const card = (s) => {
      const sys = s.role.startsWith("System");
      let facts, head;
      if (sys) {
        head = s.role;
        facts = s.role === "System BOM" ? `${entities.length} components and actors · ${D.flows.length} flows · ${D.zones.length} zones` : "Another system BOM was loaded first, so this one is not used.";
      } else {
        const own = (l) => l.filter((x) => x.uc === s.usecase).length;
        head = "Threat-model BOM";
        facts = `${own(D.threats)} threats · ${own(D.controls)} controls · ${own(D.risks)} risks`;
      }
      return `<div class="fcard ${sys ? "sys" : "tm"}"><div class="small muted">${esc(head)}</div><div class="fn">${esc(s.file)}</div>${sys ? "" : `<div class="fu">Use case: ${esc(ucName(s.usecase))}</div>`}<div class="small">${esc(facts)}</div>${s.time ? `<div class="src">${esc(s.time)}</div>` : ""}</div>`;
    };
    const ucs = new Set(D.sources.filter((s) => s.usecase).map((s) => s.usecase)).size;
    return `<div class="panel"><h2>Loaded files</h2><div class="small muted" style="margin-bottom:8px">${D.sources.length} ${D.sources.length === 1 ? "file" : "files"}, ${ucs} threat-modelling ${ucs === 1 ? "use case" : "use cases"}. Add or remove files at the top of the page.</div><div class="fgrid">${D.sources.map(card).join("")}</div></div>`;
  }

  let ovTax = "STRIDE";
  const STRIDE_CATS = ["spoofing", "tampering", "repudiation", "information-disclosure", "denial-of-service", "elevation-of-privilege"];
  /** Framework items per threat, as [framework name, items on that threat]. */
  const fwItems = (t) => CAT_COLS.map(([k, l]) => [l, catItems(t, k)]).concat([["MITRE ATLAS", atlasItems(t)]]);

  function coveragePanel() {
    const n = D.threats.length;
    if (!n) return "";
    const names = CAT_COLS.map((c) => c[1]).concat(["MITRE ATLAS"]);
    const per = D.threats.map((t) => fwItems(t));
    const rows = names.map((nameF, i) => [nameF, per.filter((p) => p[i][1].length).length]);
    const covered = per.map((p) => p.filter((x) => x[1].length).length);
    const none = covered.filter((c) => c === 0).length, one = covered.filter((c) => c === 1).length, many = n - none - one;
    const seg = (v, cls, label) => (v ? `<div class="seg ${cls}" style="flex:${v}" title="${esc(label)}">${v}</div>` : "");
    return `<div class="panel bars"><h2>Threats covered by framework</h2><div class="small muted" style="margin-bottom:8px">How many of the ${n} threats name at least one item from each framework. ${n - none} of ${n} threats name at least one OWASP or MITRE ATLAS item.</div>
 ${bars(rows, "")}
 <div class="small muted" style="margin:10px 0 4px">Frameworks per threat</div><div class="segbar">${seg(many, "s2", "2 or more frameworks")}${seg(one, "s1", "1 framework")}${seg(none, "s0", "No framework item")}</div>
 <div class="leg"><i class="s2"></i>2 or more frameworks <i class="s1"></i>1 framework <i class="s0"></i>none</div></div>`;
  }

  function frameworkHeat() {
    const n = D.threats.length;
    if (!n) return "";
    const cats = ovTax === "STRIDE" ? STRIDE_CATS : maestroCats();
    const rows = new Map();
    D.threats.forEach((t) => catItems(t, "owasp-llm-top10").forEach((it) => { if (!rows.has(it)) rows.set(it, []); rows.get(it).push(t); }));
    const keys = [...rows.keys()].sort();
    const noTag = ovTax === "STRIDE" ? "No STRIDE" : "No layer";
    const cnt = (ts, c) => ts.filter((t) => (c === null ? !cat(t, ovTax).length : cat(t, ovTax).includes(c))).length;
    const all = [...cats, null];
    const mx = Math.max(1, ...keys.flatMap((k) => all.map((c) => cnt(rows.get(k), c))));
    const head = all.map((c) => `<th class="h">${esc(c === null ? noTag : catLabel(ovTax, c))}</th>`).join("");
    const body = keys.map((k) => `<tr><td>${esc(k)}</td>${all.map((c) => { const v = cnt(rows.get(k), c); return `<td class="h" style="background:${v ? `rgba(105,41,196,${0.15 + v / mx * 0.6})` : "transparent"}">${v || ""}</td>`; }).join("")}</tr>`).join("");
    return `<div class="panel"><h2>OWASP LLM Top 10 items by ${ovTax === "STRIDE" ? "STRIDE category" : "MAESTRO layer"}</h2><div class="small muted" style="margin-bottom:8px">Which kind of threat each OWASP LLM item turns out to be. A threat with several values counts in each, so the cells can add up to more than the number of threats.</div>
 <div class="row2"><button class="btn ${ovTax === "STRIDE" ? "on" : ""}" data-ovtax="STRIDE">STRIDE</button><button class="btn ${ovTax === "MAESTRO" ? "on" : ""}" data-ovtax="MAESTRO">MAESTRO layers</button></div>
 ${keys.length ? `<div style="overflow:auto"><table class="fh"><tr><th>OWASP LLM item</th>${head}</tr>${body}</table></div>` : '<div class="muted small">No threat names an OWASP LLM Top 10 item.</div>'}</div>`;
  }

  function weaknessPanel() {
    const m = new Map();
    D.threats.forEach((t) => [...new Set(t.weaknesses.map(canon))].forEach((w) => m.set(w, (m.get(w) || 0) + 1)));
    if (!m.size) return "";
    const top = [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, 10);
    const without = D.threats.filter((t) => !t.weaknesses.length).length;
    const mx = Math.max(1, ...top.map((r) => r[1]));
    return `<div class="panel bars"><h2>Most frequent weaknesses (CWE)</h2><div class="small muted" style="margin-bottom:8px">Top ${top.length} of ${m.size} weaknesses, by number of threats that name them. ${without} of ${D.threats.length} threats name no weakness.</div>
 ${top.map(([id, v]) => `<div class="row"><span>${esc(nm(id))}</span><div><div class="b2" style="width:${v / mx * 100}%;background:#6929c4"></div></div><b>${v}</b></div>`).join("")}</div>`;
  }

  // ---- use cases, pies
  const UC_COLOURS = ["#0043ce", "#8a3ffc", "#005d5d", "#9f1853"];
  const NONE_COLOUR = "#c6c6c6";
  /** Use cases that have a threat-model BOM loaded, in load order. */
  function tmUseCases() {
    const ids = [...new Set(D.sources.filter((s) => s.usecase).map((s) => s.usecase))];
    return ids.map((id, i) => {
      const u = D.usecases.find((x) => x.id === id);
      return { id, name: u ? u.name : String(id).replace(/^usecase:/, ""), description: u ? u.description : "", threats: D.threats.filter((t) => t.uc === id), colour: UC_COLOURS[i % UC_COLOURS.length] };
    });
  }
  const pt = (cx, cy, r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  function arcPath(cx, cy, r0, r1, a0, a1) {
    const a = Math.min(a1, a0 + 2 * Math.PI - 0.0001), big = a - a0 > Math.PI ? 1 : 0;
    const p = (r, an) => pt(cx, cy, r, an).map((v) => v.toFixed(2)).join(" ");
    return `M${p(r1, a0)} A${r1} ${r1} 0 ${big} 1 ${p(r1, a)} L${p(r0, a)} A${r0} ${r0} 0 ${big} 0 ${p(r0, a0)} Z`;
  }
  /** A donut. rows: [label, value, colour]. The centre shows the number of threats. */
  function donut(rows, centre, caption) {
    const tot = rows.reduce((s, r) => s + r[1], 0);
    let a = 0, svg = "";
    rows.forEach(([l, v, col]) => {
      if (!v) return;
      const a1 = a + v / tot * 2 * Math.PI;
      svg += `<path d="${arcPath(60, 60, 34, 58, a, a1)}" fill="${col}" stroke="#fff" stroke-width="1.5"><title>${esc(l)}: ${v}</title></path>`;
      a = a1;
    });
    const leg = rows.filter((r) => r[1]).map(([l, v, col]) => `<div class="pl"><i style="background:${col}"></i><span>${esc(l)}</span><b>${v}</b></div>`).join("");
    return `<div class="pie"><svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label="${esc(caption)}">${svg || `<circle cx="60" cy="60" r="46" fill="none" stroke="${NONE_COLOUR}" stroke-width="24"/>`}<text x="60" y="66" text-anchor="middle" style="font-size:20px;font-weight:600">${centre}</text></svg><div class="pleg"><div class="small muted">${esc(caption)}</div>${leg}</div></div>`;
  }
  function pieRows(ts, tax) {
    const cats = tax === "STRIDE" ? STRIDE_CATS : maestroCats();
    const rows = cats.map((c) => [catLabel(tax, c), ts.filter((t) => cat(t, tax).includes(c)).length, catColor(tax, c)]);
    const none = ts.filter((t) => !cat(t, tax).length).length;
    rows.push([tax === "STRIDE" ? "No STRIDE tag" : "No layer assigned", none, NONE_COLOUR]);
    return rows;
  }
  function pieNote(ts, tax) {
    const tags = ts.reduce((s, t) => s + cat(t, tax).length, 0), none = ts.filter((t) => !cat(t, tax).length).length;
    return `${tags} ${tax} ${tags === 1 ? "tag" : "tags"} on ${ts.length - none} of ${ts.length} threats${none ? `; ${none} with none` : ""}. A threat with several tags counts in each slice.`;
  }

  /** The use cases panel: the number of use cases and threats, and the threats of each use case. */
  function ucTotals() {
    const ucs = tmUseCases();
    if (!ucs.length) return "";
    const tot = D.threats.length || 1;
    const stat = (label, num, unit, colour) => `<div class="stat"${colour ? ` style="border-left:3px solid ${colour};padding-left:10px"` : ""}><div class="small muted">${esc(label)}</div><div class="unum"${colour ? ` style="color:${colour}"` : ""}>${num}${unit ? `<span> ${unit}</span>` : ""}</div></div>`;
    const split = `<div class="splitbar">${ucs.map((u) => `<div title="${esc(u.name)}: ${u.threats.length}" style="flex:${u.threats.length / tot};background:${u.colour}"></div>`).join("")}</div>`;
    return `<div class="panel tot"><h2>Threat-modelling use cases</h2><div class="stats">${stat("Use cases", ucs.length, ucs.length === 1 ? "use case" : "use cases")}${stat("Total amount of threats", D.threats.length, "threats")}${ucs.map((u) => stat(u.name, u.threats.length, "threats", u.colour)).join("")}</div>${split}</div>`;
  }
  /** The STRIDE and MAESTRO bars, side by side. */
  function tagBars() {
    if (!D.threats.length) return "";
    const none = (tax) => D.threats.filter((t) => !cat(t, tax).length).length;
    const sRows = count("STRIDE").concat(none("STRIDE") ? [["No STRIDE tag", none("STRIDE")]] : []);
    const mRows = maestroCats().map((c) => [c, D.threats.filter((t) => cat(t, "MAESTRO").includes(c)).length]).concat([["No layer assigned", none("MAESTRO")]]);
    return `<div class="twocol"><div class="panel bars"><h2>Threats by STRIDE category</h2>${bars(sRows, "STRIDE")}</div><div class="panel bars"><h2>Threats by MAESTRO layer</h2>${bars(mRows, "MAESTRO")}</div></div>`;
  }
  /** One panel per use case, with a STRIDE and a MAESTRO donut. */
  function ucCards() {
    const ucs = tmUseCases();
    if (!ucs.length) return "";
    const card = (u) => `<div class="panel ucp" style="border-top:4px solid ${u.colour}"><h2>${esc(u.name)}</h2><div class="unum" style="color:${u.colour}">${u.threats.length}<span> threats</span></div>
 <div class="small" style="margin:6px 0 8px">${esc(u.description) || '<span class="muted">No description in the BOM.</span>'}</div>
 <div class="pies">${donut(pieRows(u.threats, "STRIDE"), u.threats.length, "Threats by STRIDE category")}${donut(pieRows(u.threats, "MAESTRO"), u.threats.length, "Threats by MAESTRO layer")}</div>
 <div class="small muted">${esc(pieNote(u.threats, "STRIDE"))}<br>${esc(pieNote(u.threats, "MAESTRO"))}</div></div>`;
    return `<div class="ucgrid2">${ucs.map(card).join("")}</div>`;
  }

  const tagChips = (t, tax) => cat(t, tax).map((c) => `<span class="chip tag" style="border-left-color:${catColor(tax, c)}">${esc(catLabel(tax, c))}</span>`).join("");
  /** Threats with no STRIDE category, no MAESTRO layer, or neither. Each threat opens its details. */
  function missingPanel() {
    if (!D.threats.length) return "";
    const rows = D.threats.map((t) => ({ t, s: !cat(t, "STRIDE").length, m: !cat(t, "MAESTRO").length })).filter((r) => r.s || r.m);
    if (!rows.length) return `<div class="panel"><h2>Threats missing a STRIDE or MAESTRO tag</h2><span class="chip c">None</span> <span class="small">All ${D.threats.length} threats have a STRIDE category and a MAESTRO layer.</span></div>`;
    const nS = rows.filter((r) => r.s).length, nM = rows.filter((r) => r.m).length, both = rows.filter((r) => r.s && r.m).length;
    const miss = (r) => (r.s ? '<span class="chip w">No STRIDE</span>' : "") + (r.m ? '<span class="chip w">No MAESTRO layer</span>' : "");
    const has = (r) => (r.s ? "" : tagChips(r.t, "STRIDE")) + (r.m ? "" : tagChips(r.t, "MAESTRO"));
    return `<div class="panel"><h2>Threats missing a STRIDE or MAESTRO tag</h2>
 <div class="small muted" style="margin-bottom:8px">${rows.length} of ${D.threats.length} threats miss at least one tag: ${nS} have no STRIDE category, ${nM} have no MAESTRO layer, and ${both} have neither. Select a threat to see its details.</div>
 <div class="row2 noprint"><span class="small">Open in the Threats page:</span><button class="btn" data-thmiss="any">Missing either (${rows.length})</button><button class="btn" data-thmiss="stride">No STRIDE (${nS})</button><button class="btn" data-thmiss="maestro">No MAESTRO layer (${nM})</button></div>
 <div class="xscroll"><table><tr><th>Threat</th><th>Use case</th><th>Missing</th><th>Tags it has</th></tr>${rows.map((r) => `<tr><td>${ref(r.t.id, true)}</td><td class="small">${esc(ucLabel(r.t.uc))}</td><td>${miss(r)}</td><td>${has(r) || '<span class="muted small">none</span>'}</td></tr>`).join("")}</table></div></div>`;
  }

  function overview() {
    $("#main").innerHTML = `<div class="col">${filesPanel()}
 ${ucTotals()}
 ${tagBars()}
 ${missingPanel()}</div>`;
  }

  // ------------------------------------------------------------------ threats
  const ctlStatus = (id) => (ent[id] && ent[id].status ? ` <span class="small muted">${esc(ent[id].status)}</span>` : "");
  /** The controls that mitigate a threat, each with its status. */
  const ctlCell = (ids) => (ids.length ? ids.map((id) => `<div>${ref(id, true)}${ctlStatus(id)}</div>`).join("") : '<span class="chip w">no control</span>');
  function thFiltered() {
    const q = thQ.trim().toLowerCase();
    return D.threats.filter((t) => {
      const s = cat(t, "STRIDE"), m = cat(t, "MAESTRO");
      if (thUc && t.uc !== thUc) return false;
      if (thS && !(thS === "-" ? !s.length : s.includes(thS))) return false;
      if (thM && !(thM === "-" ? !m.length : m.includes(thM))) return false;
      if (thMiss === "any" && s.length && m.length) return false;
      if (thMiss === "stride" && s.length) return false;
      if (thMiss === "maestro" && m.length) return false;
      return !q || (t.name + " " + t.id + " " + t.description).toLowerCase().includes(q);
    });
  }
  function thTable() {
    const rows = thFiltered();
    const none = (label) => `<span class="chip w">${label}</span>`;
    return `<div class="small muted" style="margin-bottom:6px">Showing ${rows.length} of ${D.threats.length} threats. Select a threat, an item or a control to see its details.</div>
 <div class="xscroll"><table class="th"><tr><th>Threat</th><th>Use case</th><th>STRIDE</th><th>MAESTRO</th><th>Affects</th><th>Mitigations</th></tr>${rows.map((t) => `<tr><td>${ref(t.id, true)}${t.description ? `<div class="small muted">${esc(t.description.length > 160 ? t.description.slice(0, 158) + "…" : t.description)}</div>` : ""}</td><td class="small">${esc(ucLabel(t.uc))}</td><td>${tagChips(t, "STRIDE") || none("none")}</td><td>${tagChips(t, "MAESTRO") || none("none")}</td><td>${refs([...new Set(t.affects.filter((x) => typeof x === "string").map(canon))], true)}</td><td>${ctlCell(t.mitigations)}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">No threats match the filters.</td></tr>'}</table></div>`;
  }
  function threatsV() {
    if (!D.threats.length) { $("#main").innerHTML = empty("No threats are loaded. Load a threat-model BOM."); return; }
    const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`;
    const pick = (id, label, cur, opts) => `<label class="small">${esc(label)} <select id="${id}">${opts.map(([v, l]) => opt(v, l, cur)).join("")}</select></label>`;
    const filters = `<div class="row2 noprint"><input type="search" id="thq" placeholder="Search threats" aria-label="Search threats" value="${esc(thQ)}">
 ${pick("thuc", "Use case", thUc, [["", "All"]].concat(tmUseCases().map((u) => [u.id, u.name])))}
 ${pick("ths", "STRIDE", thS, [["", "All"]].concat(STRIDE_CATS.map((c) => [c, c]), [["-", "No STRIDE tag"]]))}
 ${pick("thm", "MAESTRO", thM, [["", "All"]].concat(maestroCats().map((c) => [c, catLabel("MAESTRO", c)]), [["-", "No layer assigned"]]))}
 ${pick("thmiss", "Tags", thMiss, [["", "All threats"], ["any", "Missing STRIDE or MAESTRO"], ["stride", "Missing STRIDE"], ["maestro", "Missing MAESTRO"]])}
 <button class="btn" id="thclear">Clear filters</button></div>`;
    $("#main").innerHTML = `<div class="col"><div class="panel"><h2>Threats</h2>${filters}<div id="thtable">${thTable()}</div></div>
 ${ucCards()}
 <div class="twocol">${frameworkHeat()}${weaknessPanel()}</div>
 ${coveragePanel()}</div>`;
    const redraw = () => { $("#thtable").innerHTML = thTable(); refresh(); };
    $("#thq").oninput = (e) => { thQ = e.target.value; redraw(); };
    [["#thuc", (v) => { thUc = v; }], ["#ths", (v) => { thS = v; }], ["#thm", (v) => { thM = v; }], ["#thmiss", (v) => { thMiss = v; }]]
      .forEach(([id, set]) => { $(id).onchange = (e) => { set(e.target.value); redraw(); }; });
    $("#thclear").onclick = () => { thQ = ""; thUc = ""; thS = ""; thM = ""; thMiss = ""; threatsV(); };
  }

  // ------------------------------------------------------------------ architecture
  const shortType = (t) => (t === "machine-learning-model" ? "ML model" : String(t).length > 14 ? String(t).slice(0, 13) + "…" : t);
  function ucNodes() { const s = new Set(); D.flows.filter((f) => f.usecases.includes(ucFilter)).forEach((f) => { s.add(canon(f.source)); s.add(canon(f.destination)); }); return s; }
  function arch() {
    const L = layout(false);
    const cols = []; // {x, name, items, gi}
    const cw = 196, nw = 172, nh = 52, gapIn = 70, gapGrp = 90, x0 = 20, headH = 84, step = 66;
    let x = x0; const gx = [];
    L.groups.forEach((g, gi) => {
      const start = x;
      g.cols.forEach((c, ci) => { cols.push({ x, name: c.name, items: c.items, gi }); x += cw + (ci < g.cols.length - 1 ? gapIn : 0); });
      gx.push({ x0: start - 8, x1: x + 8, g }); x += gapGrp;
    });
    const W = Math.max(600, x), maxItems = Math.max(1, ...cols.map((c) => c.items.length)), H = headH + maxItems * step + 36;
    const pos = dict(), colOf = dict();
    cols.forEach((c, ci) => c.items.forEach((id, i) => { colOf[id] = ci; pos[id] = { x: c.x + (cw - nw) / 2, y: headH + i * step }; }));
    let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#6f6f6f"/></marker></defs>`;
    gx.forEach((o) => { if (o.g.nested) svg += `<rect class="grpbox" x="${o.x0}" y="8" width="${o.x1 - o.x0}" height="${H - 16}" rx="12"/><text x="${o.x0 + 10}" y="26" style="font-weight:600;fill:#0043ce">${esc(o.g.name)}</text>`; });
    cols.forEach((c) => { svg += `<g class="node ${c.id && archSel === c.id ? "sel" : ""}" ${c.id && ent[c.id] ? `data-id="${esc(c.id)}" tabindex="0" role="button"` : ""} aria-label="Zone ${esc(c.name)}"><rect class="zone" x="${c.x}" y="40" width="${cw}" height="${H - 48}" rx="10" style="${c.id && archSel === c.id ? "stroke:#0f62fe;stroke-width:2.5;stroke-dasharray:none" : ""}"/><text x="${c.x + 10}" y="60" style="font-weight:600">${esc(c.name.length > 26 ? c.name.slice(0, 24) + "…" : c.name)}</text></g>`; });
    // trust boundaries: a red line in the gap between two neighbouring groups, one chip per boundary
    const byGap = dict();
    L.links.forEach((l) => { if (l.b === l.a + 1) (byGap[l.a] = byGap[l.a] || []).push(l); });
    Object.keys(byGap).forEach((a) => {
      const bx = (gx[a].x1 + gx[+a + 1].x0) / 2;
      svg += `<line class="bnd" x1="${bx}" y1="10" x2="${bx}" y2="${H - 10}"/>`;
      byGap[a].forEach((l, i) => {
        const n = nb(l.id, "threat").length, cy = H - 40 - i * 30;
        svg += `<g class="node" data-id="${esc(l.id)}" tabindex="0" role="button" aria-label="${esc(nm(l.id))}, ${n} threats"><circle cx="${bx}" cy="${cy}" r="12" fill="#da1e28" stroke="#fff" stroke-width="2"/><text x="${bx}" y="${cy + 4}" text-anchor="middle" style="fill:#fff;font-weight:600">${n}</text><title>${esc(nm(l.id))}: ${n} threats</title></g>`;
      });
    });
    const used = dict(); let skipped = 0;
    D.flows.forEach((f) => {
      const s = canon(f.source), d = canon(f.destination);
      if (!pos[s] || !pos[d] || s === d) { skipped++; return; }
      const dim = ucFilter && !f.usecases.includes(ucFilter), n = nT(f.id), key = s + ">" + d; used[key] = (used[key] || 0) + 1;
      const cs = colOf[s], cd = colOf[d], cy = (id) => pos[id].y + nh / 2;
      let x1, y1, x2, y2, c1x, c1y, c2x, c2y;
      if (cs === cd) { x1 = pos[s].x + nw; y1 = cy(s); x2 = pos[d].x + nw; y2 = cy(d); const o = 34 + 10 * (used[key] - 1); c1x = x1 + o; c1y = y1; c2x = x2 + o; c2y = y2; }
      else if (cs < cd) { x1 = pos[s].x + nw; y1 = cy(s); x2 = pos[d].x; y2 = cy(d); const bow = cd - cs > 1 ? -50 * (cd - cs - 1) : 0; c1x = x1 + 60; c1y = y1 + bow; c2x = x2 - 60; c2y = y2 + bow; }
      else { x1 = pos[s].x; y1 = cy(s); x2 = pos[d].x + nw; y2 = cy(d); const bow = cs - cd > 1 ? -50 * (cs - cd - 1) : 0; c1x = x1 - 60; c1y = y1 + bow; c2x = x2 + 60; c2y = y2 + bow; }
      const dd = `M${x1},${y1} C${c1x},${c1y} ${c2x},${c2y} ${x2},${y2}`, t = 0.5;
      const lx = (1 - t) ** 3 * x1 + 3 * (1 - t) ** 2 * t * c1x + 3 * (1 - t) * t * t * c2x + t ** 3 * x2, ly = (1 - t) ** 3 * y1 + 3 * (1 - t) ** 2 * t * c1y + 3 * (1 - t) * t * t * c2y + t ** 3 * y2;
      const tf = /feedback/.test(f.id);
      svg += `<g style="opacity:${dim ? 0.15 : 1}"><path class="edge ${tf ? "tf" : ""} ${archSel === f.id ? "sel" : ""}" data-id="${esc(f.id)}" d="${dd}" marker-end="url(#ar)" style="cursor:pointer"/><path d="${dd}" fill="none" stroke="transparent" stroke-width="12" data-id="${esc(f.id)}" style="cursor:pointer"><title>${esc(f.name)}</title></path>
 <g class="node" data-id="${esc(f.id)}" tabindex="0" role="button" aria-label="${esc(f.name)}, ${n} threats"><circle cx="${lx}" cy="${ly}" r="10" fill="${n ? "#da1e28" : "#8d8d8d"}"/><text x="${lx}" y="${ly + 4}" text-anchor="middle" style="fill:#fff;font-weight:600">${n}</text></g></g>`;
    });
    Object.keys(pos).forEach((id) => {
      const p = pos[id], n = nT(id), e = ent[id], dim = ucFilter && !ucNodes().has(id);
      svg += `<g class="node ${archSel === id ? "sel" : ""}" data-id="${esc(id)}" tabindex="0" role="button" aria-label="${esc(e.label)}, ${n} threats" style="opacity:${dim ? 0.25 : 1}"><rect x="${p.x}" y="${p.y}" width="${nw}" height="${nh}" rx="8" style="fill:${shade(n)}"/><text x="${p.x + nw / 2}" y="${p.y + 22}" text-anchor="middle" style="font-weight:600">${esc(e.label.length > 24 ? e.label.slice(0, 22) + "…" : e.label)}</text><text x="${p.x + nw / 2}" y="${p.y + 40}" text-anchor="middle" style="fill:#5b6470">${esc(shortType(e.type || e.kind))} · ${n} threats</text></g>`;
    });
    svg += "</svg>";
    if (!cols.length) { $("#main").innerHTML = empty("There is no architecture to draw. Load a system BOM that has zones, components or flows."); return; }
    $("#main").innerHTML = `<div class="note">The system BOM drawn by zone. Trust boundaries are red lines. Numbers are the threats from the threat-model BOMs that affect each item. Select a box, a numbered flow, a zone name or a boundary: the details appear under the diagram.${skipped ? ` ${skipped} flow(s) are not drawn because an end is not placed in a zone.` : ""}</div>
 <div class="row2"><label>Highlight a use case <select id="uc"><option value="">All use cases</option>${D.usecases.map((u) => `<option value="${esc(u.id)}" ${ucFilter === u.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></label></div>${archUseCase()}<div id="svgwrap">${svg}</div><div class="panel" id="archinfo" style="margin-top:12px">${archInfo()}</div>`;
    $("#uc").onchange = (e) => { ucFilter = e.target.value; arch(); };
  }

  function archUseCase() {
    const u = D.usecases.find((x) => x.id === ucFilter);
    if (!u) return `<div class="small muted" style="margin-bottom:8px">Showing all ${D.usecases.length} use ${D.usecases.length === 1 ? "case" : "cases"}: ${esc(D.usecases.map((x) => x.name).join(", ") || "none in the BOMs")}. Pick one to dim the flows and items it does not use.</div>`;
    const fl = D.flows.filter((f) => f.usecases.includes(u.id));
    return `<div class="panel"><span class="chip i">use case</span> <b>${esc(u.name)}</b>${u.description ? `<div class="small">${esc(u.description)}</div>` : ""}<div class="small muted">${fl.length} flows: ${esc(fl.map((f) => f.name).join(", ") || "none")}</div></div>`;
  }

  const flowBtn = (f) => `<button class="ref k-flow" data-id="${esc(f.id)}" title="${esc(f.description || "")}">${esc(f.name)} <span class="muted small">${esc(nm(canon(f.source)))} → ${esc(nm(canon(f.destination)))}</span></button>`;
  const ucNames = (f) => f.usecases.map((u) => { const x = D.usecases.find((y) => y.id === u); return x ? x.name : afterId(u); });
  const afterId = (s) => String(s).split(":").pop();
  /**
   * A table with one row per threat: item | threat | mitigation. rows: [{cell, threats}].
   * The item cell spans the rows of its threats. An item with no threat gets one row that says so.
   */
  function triTable(title, itemHead, rows) {
    const n = rows.reduce((s, r) => s + r.threats.length, 0);
    const thCell = (id) => `${ref(id, true)}${ent[id] ? `<div>${tagChips(ent[id], "STRIDE")}${tagChips(ent[id], "MAESTRO")}</div>` : ""}`;
    const body = rows.map((r) => {
      if (!r.threats.length) return `<tr><td class="k">${r.cell}</td><td colspan="2" class="small muted">No threats in the loaded BOMs.</td></tr>`;
      return r.threats.map((id, i) => `<tr>${i ? "" : `<td class="k" rowspan="${r.threats.length}">${r.cell}</td>`}<td>${thCell(id)}</td><td>${ctlCell(ent[id] ? ent[id].mitigations : [])}</td></tr>`).join("");
    }).join("");
    return `<h3>${esc(title)} (${rows.length} ${rows.length === 1 ? "item" : "items"}, ${n} ${n === 1 ? "threat" : "threats"})</h3>
 ${rows.length ? `<div class="xscroll"><table class="tri"><tr><th>${esc(itemHead)}</th><th>Threat</th><th>Mitigation</th></tr>${body}</table></div>` : '<div class="small muted">none</div>'}`;
  }
  /** Controls that the BOMs apply to these items but that mitigate none of the threats in the tables above. */
  function otherCtls(ids, threats) {
    const named = new Set(threats.flatMap((t) => (ent[t] ? ent[t].mitigations : [])));
    const list = [...new Set(ids.flatMap((i) => nb(i, "control")))].filter((id) => !named.has(id));
    return list.length ? `<h3>Other controls that apply here (${list.length})</h3><div class="small muted">These controls name the item in appliesTo, but mitigate none of the threats above.</div>${list.map((id) => `<div>${ref(id)}${ctlStatus(id)}</div>`).join("")}` : "";
  }
  function archInfo() {
    if (!archSel || !ent[archSel]) return '<div class="muted">Select an item in the diagram to see its flows, its threats and the mitigations for them here.</div>';
    const e = ent[archSel], c = canon(archSel);
    const head = (extra) => `<div class="row2"><span class="chip i">${esc(e.kind === "boundary" ? "trust boundary" : e.kind)}</span>${e.type ? `<span class="chip">${esc(e.type)}</span>` : ""}${extra || ""}</div><h2>${esc(e.label)}</h2>`;
    const flowsOf = (ids) => D.flows.filter((f) => ids.includes(canon(f.source)) || ids.includes(canon(f.destination)));
    const flowCell = (f) => `${flowBtn(f)}${f.usecases.length ? `<div class="small muted">${esc(ucNames(f).join(", "))}</div>` : ""}`;
    const compRows = (ids) => ids.map((id) => ({ cell: ref(id), threats: nb(id, "threat") }));
    const flowRows = (fl) => fl.map((f) => ({ cell: flowCell(f), threats: nb(f.id, "threat") }));
    const allThreats = (rows) => rows.flatMap((r) => r.threats);
    let h = "";
    if (e.kind === "component" || e.kind === "actor") {
      const z = e.zone && ent[e.zone] ? e.zone : "";
      const cr = compRows([c]), fr = flowRows(flowsOf([c]));
      h = head() + `${z ? `<div class="small muted">Zone: ${ref(z)}</div>` : ""}${e.description ? `<p>${esc(e.description)}</p>` : '<p class="small muted">The system BOM gives no description.</p>'}
 ${triTable("Component threats and mitigations", "Component", cr)}${triTable("Flows in or out, their threats and mitigations", "Flow", fr)}${otherCtls([c], allThreats(cr))}`;
    } else if (e.kind === "flow") {
      const fr = flowRows([e]), ends = [...new Set([canon(e.source), canon(e.destination)])].filter((x) => ent[x]), cr = compRows(ends);
      h = head(`${e.seq !== null && e.seq !== undefined ? `<span class="chip">step ${esc(e.seq)}</span>` : ""}${e.sync === true ? '<span class="chip">synchronous</span>' : e.sync === false ? '<span class="chip">asynchronous</span>' : ""}`) +
        `<p>${ref(canon(e.source))} → ${ref(canon(e.destination))}</p>${e.description ? `<p>${esc(e.description)}</p>` : ""}<div class="small muted">Use cases: ${esc(ucNames(e).join(", ") || "none named")}</div>
 ${triTable("Flow threats and mitigations", "Flow", fr)}${triTable("Components at each end, their threats and mitigations", "Component", cr)}${otherCtls([c], allThreats(fr))}`;
    } else if (e.kind === "zone") {
      const z = D.zones.find((x) => x.id === archSel) || { members: [], children: [] };
      const mem = [...new Set(z.members.map(canon))].filter((x) => ent[x]);
      const cr = compRows(mem), fr = flowRows(flowsOf(mem));
      h = head() + `${z.type ? `<div class="small muted">Type: ${esc(z.type)}</div>` : ""}${z.children.length ? `<h3>Zones within</h3><div>${refs(z.children)}</div>` : ""}
 ${triTable("Components in this zone, their threats and mitigations", "Component", cr)}${triTable("Flows in or out, their threats and mitigations", "Flow", fr)}${otherCtls(mem.concat(flowsOf(mem).map((f) => f.id)), allThreats(cr).concat(allThreats(fr)))}`;
    } else if (e.kind === "boundary") {
      const br = [{ cell: ref(c), threats: nb(c, "threat") }];
      h = head() + `<h3>Separates</h3><div>${refs(nb(c, "zone"))}</div>${triTable("Trust boundary threats and mitigations", "Trust boundary", br)}${otherCtls([c], allThreats(br))}`;
    } else h = head();
    return h;
  }
  function archPick(id) {
    if (!ent[id]) return;
    archSel = id;
    $("#archinfo").innerHTML = archInfo();
    document.querySelectorAll("#svgwrap [data-id]").forEach((n) => n.classList.toggle("sel", n.dataset.id === id));
    document.querySelectorAll("#svgwrap .zone").forEach((z) => { const g = z.parentNode; const on = g && g.dataset && g.dataset.id === id; z.style.stroke = on ? "#0f62fe" : ""; z.style.strokeWidth = on ? "2.5" : ""; z.style.strokeDasharray = on ? "none" : ""; });
  }

  // ------------------------------------------------------------------ explorer
  function explorer() {
    const kinds = [["component", "Components & actors"], ["flow", "Flows"], ["threat", "Threats"], ["control", "Controls"], ["risk", "Risks"], ["req", "Requirements"]];
    const src = { flow: "flows", threat: "threats", control: "controls", risk: "risks", req: "requirements" };
    const list = exKind === "component" ? entities : D[src[exKind]].map((o) => o.id);
    const q = exQ.toLowerCase(); const rows = list.filter((i) => !q || (nm(i) + " " + i).toLowerCase().includes(q));
    const cnt = (i) => (exKind === "component" || exKind === "flow" ? nT(i) : (adj[i] || new Set()).size);
    $("#main").innerHTML = `<div class="note">Explorer: pick any item, then follow the links in the panel on the right, from an architecture item to its threats, controls and requirements, or from a requirement back to the components it protects. The number is the threat count for architecture items and the number of links for the rest.</div>
 <div class="row2">${kinds.map(([k, l]) => `<button class="btn ${exKind === k ? "on" : ""}" data-exk="${k}">${l}</button>`).join("")}<input type="search" id="exq" placeholder="Search" aria-label="Search" value="${esc(exQ)}"></div>
 <div class="panel list" style="max-height:none">${rows.map((i) => `<button class="item" data-id="${esc(i)}" aria-current="${i === sel}"><span>${esc(nm(i))}</span><span class="badge ${cnt(i) >= 5 && exKind === "component" ? "hot" : ""}">${cnt(i)}</span></button>`).join("") || '<span class="muted">No matches</span>'}</div>`;
    $("#exq").oninput = (e) => { exQ = e.target.value; const p = e.target.selectionStart; explorer(); const n = $("#exq"); n.focus(); n.setSelectionRange(p, p); };
  }

  // ------------------------------------------------------------------ use cases
  function usecase() {
    if (!D.usecases.length) { $("#main").innerHTML = empty("No use cases are loaded. Use cases come from the system BOM."); return; }
    if (!D.usecases.some((u) => u.id === ucSel)) ucSel = D.usecases[0].id;
    const u = D.usecases.find((x) => x.id === ucSel);
    const fl = D.flows.filter((f) => f.usecases.includes(ucSel)).sort((a, b) => (a.seq === null) - (b.seq === null) || a.seq - b.seq);
    const uth = D.threats.filter((t) => t.uc === ucSel).map((t) => t.id);
    $("#main").innerHTML = `<div class="note">Use case walkthrough: each step of the main flow from the system BOM, with the threat count of the actor or component doing it. It connects the story of the system to the threat model.</div>
 <div class="row2">${D.usecases.map((x) => `<button class="btn ${x.id === ucSel ? "on" : ""}" data-uc="${esc(x.id)}">${esc(x.name)}</button>`).join("")}</div>
 <div class="grid"><div class="panel"><h2>${esc(u.name)}</h2><p class="small">${esc(u.description)}</p>
 <h3>Main flow</h3><ol class="steps">${u.steps.map((s) => { const e = canon(s && s.actor || ""), ok = e && ent[e], n = ok ? nT(e) : 0; return `<li><span class="n">${esc(s && s.number)}</span><div><div>${esc(s && s.description)}</div>${ok ? `<div>${ref(e)} <span class="chip ${n ? "t" : ""}">${n} threats</span></div>` : ""}</div></li>`; }).join("") || '<li class="muted">No steps in the BOM.</li>'}</ol>
 ${u.exceptions.length ? `<h3>Exceptions</h3>${u.exceptions.map((x) => `<div class="card small"><b>${esc(x && x.name)}</b>: ${esc(x && x.condition)}<div class="muted">${esc(x && x.handling || "")}</div></div>`).join("")}` : ""}
 ${u.success.length ? `<h3>Success criteria</h3><ul class="small">${u.success.map((x) => `<li>${esc(typeof x === "string" ? x : (x && (x.description || x.name)) || "")}</li>`).join("")}</ul>` : ""}</div>
 <div><div class="panel"><h2>Data flows in this use case</h2><table><tr><th>#</th><th>Flow</th><th>Threats</th></tr>${fl.map((f) => `<tr><td>${esc(f.seq === null ? "" : f.seq)}</td><td>${ref(f.id, true)}</td><td>${nT(f.id)}</td></tr>`).join("") || '<tr><td colspan="3" class="muted">No flows listed for this use case.</td></tr>'}</table></div>
 <div class="panel"><h2>Threat model for this use case</h2><p class="small">${uth.length} threats come from the threat-model BOM for this use case.</p>${refs(uth, true)}</div></div></div>`;
  }

  // ------------------------------------------------------------------ heatmap
  function heat() {
    const cats = hmTax === "STRIDE" ? ["spoofing", "tampering", "repudiation", "information-disclosure", "denial-of-service", "elevation-of-privilege"] : maestroCats();
    const cell = (r, c) => nb(canon(r), "threat").filter((t) => cat(ent[t], hmTax).includes(c));
    const mx = Math.max(1, ...entities.flatMap((r) => cats.map((c) => cell(r, c).length)));
    const tot = cats.map((c) => D.threats.filter((t) => cat(t, hmTax).includes(c)).length);
    $("#main").innerHTML = `<div class="note">Heatmap: where each kind of threat lands on the architecture. Select a number to list those threats. A threat with several categories counts in each.</div>
 <div class="row2"><button class="btn ${hmTax === "STRIDE" ? "on" : ""}" data-tax="STRIDE">STRIDE</button><button class="btn ${hmTax === "MAESTRO" ? "on" : ""}" data-tax="MAESTRO">MAESTRO layers</button></div>
 <div class="panel" style="overflow:auto"><table><tr><th>Component or actor</th>${cats.map((c) => `<th>${esc(catLabel(hmTax, c))}</th>`).join("")}<th>All</th></tr>
 ${entities.map((r) => `<tr><td>${ref(r)}</td>${cats.map((c) => { const n = cell(r, c).length; return `<td class="h ${n ? "cl" : ""}" ${n ? `data-cell="${esc(r)}|${esc(c)}"` : ""} style="background:${n ? `rgba(105,41,196,${0.15 + n / mx * 0.6})` : "transparent"}">${n || ""}</td>`; }).join("")}<td class="h"><b>${nT(r)}</b></td></tr>`).join("")}
 <tr><th>All threats</th>${tot.map((n) => `<th class="h">${n}</th>`).join("")}<th></th></tr></table></div><div class="panel" id="cellout"><span class="muted small">Select a number above.</span></div>`;
    if (hmCell) showCell(hmCell);
  }
  function showCell(v) { hmCell = v; const [r, c] = v.split("|"); const th = nb(canon(r), "threat").filter((t) => cat(ent[t], hmTax).includes(c)); $("#cellout").innerHTML = `<h2>${esc(nm(r))} · ${esc(catLabel(hmTax, c))}</h2>${refs(th)}`; }

  // ------------------------------------------------------------------ risks
  function risks() {
    const lv = ["very-low", "low", "medium", "high", "very-high", "certain"], im = ["negligible", "low", "moderate", "major", "catastrophic"];
    const stray = D.risks.filter((r) => r.likelihood && r.impact && (!lv.includes(r.likelihood) || !im.includes(r.impact)));
    const unrated = D.risks.filter((r) => !r.likelihood || !r.impact);
    const tied = D.threats.filter((t) => riskThreats.has(t.id)).length;
    $("#main").innerHTML = `<div class="note">Risks: how threats roll up. Each risk lists its threats, the controls planned in response, and the damage if it happens. Levels follow the CycloneDX 2.0 scale: likelihood very-low to certain, impact negligible to catastrophic. Where a risk lists several impacts, the highest is used.</div>
 <div class="grid"><div class="panel"><h2>Risk matrix</h2><div style="overflow:auto"><table><tr><th></th>${im.map((i) => `<th>${i}</th>`).join("")}</tr>${lv.slice().reverse().map((l) => `<tr><th>${l}</th>${im.map((i) => { const rs = D.risks.filter((r) => r.likelihood === l && r.impact === i); return `<td class="h ${rs.length ? "cl" : ""}" ${rs.length ? `data-rcell="${esc(l)}|${esc(i)}"` : ""} style="background:${rs.length ? "#78a9ff" : "var(--surface-2)"}">${rs.length || ""}</td>`; }).join("")}</tr>`).join("")}</table></div>${stray.length ? `<p><span class="chip t">${stray.length} risk(s) outside the schema scale</span></p>` : ""}${unrated.length ? `<p><span class="chip w">${unrated.length} risk(s) without a likelihood or impact</span></p>` : ""}<div id="rcellout" class="small" style="margin-top:8px"></div></div>
 <div class="panel"><h2>Threats and risk</h2><p>${tied} of ${D.threats.length} threats feed at least one risk. The other ${D.threats.length - tied} are not named by any risk, so their impact is not quantified.</p><p class="small muted">${D.risks.some((r) => r.residual) ? "" : "No risk has a residual rating yet, so the effect of the controls cannot be shown."}</p></div></div>
 ${D.risks.map((r) => `<div class="panel"><h2>${ref(r.id)}</h2><p class="small">${esc(r.statement)}</p><p>Likelihood ${lvlChip(r.likelihood)} Impact ${lvlChip(r.impact)} <span class="chip">${esc(r.status)}</span> <span class="chip">response: ${esc(r.strategy)}</span></p>
 <h3>Threats (${r.relatedThreats.length})</h3>${refs(r.relatedThreats, true)}<h3>Damage if it happens</h3>${refs(r.damage)}<h3>Planned controls (${r.responseControls.length})</h3>${refs(r.responseControls, true)}<h3>Affects</h3>${refs([...new Set(r.affects.map(canon))])}</div>`).join("") || empty("No risks are loaded.")}`;
  }

  // ------------------------------------------------------------------ standards
  function std() {
    $("#main").innerHTML = `<div class="note">Standards: which requirements the controls satisfy, and how many threats stand behind each one. This is the link from the threat model to the standards named in the BOMs. A control that is only "recommended" does not mean the requirement is met.</div>
 ${D.standards.map((s) => { const rq = D.requirements.filter((r) => r.standard === s.id); return `<div class="panel"><h2>${esc(s.name)} <span class="chip">${rq.length} requirements</span></h2><table><tr><th>Requirement</th><th>Controls</th><th>Threats behind it</th></tr>${rq.map((r) => { const c = nb(r.id, "control"), t = nbs(c, "threat"); return `<tr><td>${ref(r.id)}</td><td>${c.length}</td><td>${t.length}</td></tr>`; }).join("")}</table></div>`; }).join("") || empty("No standards are loaded. Standards come from the threat-model BOMs.")}`;
  }

  // ------------------------------------------------------------------ export
  function trace() {
    return D.threats.map((t) => {
      const rq = nbs(t.mitigations, "req"), rk = nb(t.id, "risk");
      const cs = t.mitigations.map((id) => D.controls.find((c) => c.id === id)).filter(Boolean);
      const cwe = t.weaknesses.map((w) => { const x = D.weaknesses.find((y) => y.id === w); return x && x.cwe ? x.cwe : ""; }).filter(Boolean);
      return { "Use case": t.uc, "Threat ID": t.id, Threat: t.name, Description: t.description, STRIDE: cat(t, "STRIDE").join("; "), MAESTRO: cat(t, "MAESTRO").join("; "), Origin: t.origin, Source: t.source, Affects: [...new Set(t.affects.map(canon))].map(nm).join("; "), ...Object.fromEntries(CAT_COLS.map(([k, l]) => [l, catItems(t, k).join("; ")])), "MITRE ATLAS": atlasItems(t).join("; "), Weaknesses: t.weaknesses.map(nm).join("; "), "CWE IDs": cwe.join("; "), CVE: (t.cves || []).join("; "), "Attack patterns (CAPEC)": t.patterns.map(nm).join("; "), Controls: t.mitigations.map(nm).join("; "), "Control status": cs.map((c) => `${nm(c.id)}: ${c.status || "not stated"}`).join("; "), Requirements: rq.map(nm).join("; "), Risks: rk.map(nm).join("; ") };
    });
  }
  // OWASP and MITRE ATLAS items on a threat, named from the catalogues in the repo's reference list.
  const CAT_COLS = [["owasp-llm-top10", "OWASP LLM Top 10"], ["owasp-agentic-top10", "OWASP Agentic Top 10"], ["owasp-api-top10", "OWASP API Top 10"], ["owasp-top10-web", "OWASP Top 10 web"]];
  const CATS = typeof BOM_CATALOGUES === "undefined" ? {} : BOM_CATALOGUES;
  function catItem(key, id) {
    const c = CATS[key], it = c && c.items[id];
    return it ? id + " " + it[0] : id + " (not in the catalogue)";
  }
  /** The catalogue items on a threat for one catalogue key. Values are "<key>:<id>"; the id may itself contain ":". */
  function catItems(t, key) {
    return (t.catalogue || []).filter((x) => typeof x === "string" && x.startsWith(key + ":")).map((x) => catItem(key, x.slice(key.length + 1)));
  }
  function atlasItems(t) { return (t.technique || []).filter((x) => /^AML\./.test(x)).map((x) => catItem("mitre-atlas", x)); }
  /** A CSV cell. A cell that starts with = + - @ is written with a leading quote so a spreadsheet does not run it as a formula. */
  const csvCell = (v) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  function catLicences() {
    const used = Object.keys(CATS).filter((k) => D.threats.some((t) => (k === "mitre-atlas" ? atlasItems(t) : catItems(t, k)).length));
    if (!used.length) return "";
    return `<div class="panel"><h2>Catalogues used</h2><div class="small muted">Only IDs, titles and links are copied from these lists. Each licence must stay with any copy.</div>${used.map((k) => `<div class="card small"><b>${esc(CATS[k].name)}</b>, edition ${esc(CATS[k].edition)}<br>Source: ${esc(CATS[k].source)}<br>${esc(CATS[k].licence)}</div>`).join("")}</div>`;
  }
  function exportV() {
    const rows = trace();
    if (!rows.length) { $("#main").innerHTML = empty("There are no threats to export. Load a threat-model BOM."); return; }
    const cols = Object.keys(rows[0]);
    $("#main").innerHTML = `<div class="note">Export: one row per threat, joined across all data sets: affected items, weaknesses, controls, the standard requirements those controls satisfy, and the risks. OWASP and MITRE ATLAS items are named from the catalogues in the repo's reference list. It downloads as CSV, or you can print this page.</div>
 <div class="panel"><div class="row2 noprint"><button class="btn primary" id="csv">Download CSV (${rows.length} rows)</button><button class="btn" id="prt">Print</button></div>
 <div class="small muted noprint" style="margin-bottom:6px">${cols.length} columns. Scroll sideways to see them all.</div><div class="xscroll"><table class="ex"><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>${rows.map((r) => `<tr>${cols.map((c) => `<td>${esc(r[c]) || '<span class="muted">-</span>'}</td>`).join("")}</tr>`).join("")}</table></div></div>${catLicences()}`;
    $("#prt").onclick = () => window.print();
    $("#csv").onclick = () => {
      const csv = [cols.map(csvCell).join(",")].concat(rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))).join("\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "threat-traceability.csv"; a.click();
    };
  }

  // ------------------------------------------------------------------ wiring
  function start() {
    document.addEventListener("click", (e) => {
      if (!D) return;
      const t = e.target.closest("[data-tab]"); if (t) return show(t.dataset.tab);
      const k = e.target.closest("[data-exk]"); if (k) { exKind = k.dataset.exk; return explorer(); }
      const u = e.target.closest("[data-uc]"); if (u) { ucSel = u.dataset.uc; return usecase(); }
      const ot = e.target.closest("[data-ovtax]"); if (ot) { ovTax = ot.dataset.ovtax; return threatsV(); }
      const tm = e.target.closest("[data-thmiss]"); if (tm) { thQ = ""; thUc = ""; thS = ""; thM = ""; thMiss = tm.dataset.thmiss; return show("threats"); }
      const x = e.target.closest("[data-tax]"); if (x) { hmTax = x.dataset.tax; hmCell = null; return heat(); }
      const c = e.target.closest("[data-cell]"); if (c) return showCell(c.dataset.cell);
      const rc = e.target.closest("[data-rcell]"); if (rc) { const [l, i] = rc.dataset.rcell.split("|"); $("#rcellout").innerHTML = D.risks.filter((r) => r.likelihood === l && r.impact === i).map((r) => ref(r.id)).join(""); return; }
      const d = e.target.closest("[data-id]"); if (d && d.closest("#main, #detail")) return pickItem(d.dataset.id);
    });
    document.addEventListener("keydown", (e) => {
      if (!D || (e.key !== "Enter" && e.key !== " ")) return;
      const d = e.target.closest && e.target.closest("g[data-id]");
      if (d) { e.preventDefault(); pickItem(d.dataset.id); }
    });
  }
  /** On the Architecture page an architecture item shows under the diagram. Any other item opens the details panel. */
  function pickItem(id) {
    if (tab === "arch" && ent[id] && ARCH_KINDS.includes(ent[id].kind)) return archPick(id);
    return open(id);
  }

  return { start, setData, clear, _test: { checks: () => checks(), layout: (b) => layout(b), archInfo: (id) => { archSel = id; return archInfo(); }, views: { overview, threats: threatsV, arch, explorer, usecase, heat, risks, std, exportV } } };
})();

if (typeof module !== "undefined" && module.exports) module.exports = BomViews;
