// The views of BOM viewer v2. They draw from the data object that model.js builds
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
  let sel = null, hist = [], tab = "overview";
  let ucFilter = "", exKind = "component", exQ = "", ucSel = null, hmTax = "STRIDE", hmCell = null;

  const TABS = [["overview", "Overview"], ["arch", "Architecture"], ["explorer", "Explorer"], ["usecase", "Use cases"], ["heat", "Heatmap"], ["risks", "Risks"], ["std", "Standards"], ["exportV", "Export"]];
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
    D = data; sel = null; hist = []; ucFilter = ""; ucSel = null; hmCell = null; exQ = "";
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
    const tabs = $("#tabs");
    tabs.hidden = false;
    if (!TABS.some((t) => t[0] === tab)) tab = "overview";
    tabs.innerHTML = TABS.map((t) => `<button data-tab="${t[0]}" aria-pressed="${t[0] === tab}">${t[1]}</button>`).join("");
    drawDetail();
    show(tab);
  }
  function clear() { D = null; $("#tabs").hidden = true; $("#detail").hidden = true; $("#main").innerHTML = ""; }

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
    document.querySelectorAll("#tabs button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tab === t));
    ({ overview, arch, explorer, usecase, heat, risks, std, exportV })[t]();
    refresh(); $("#main").scrollTop = 0;
  }
  const empty = (what) => `<div class="note">${esc(what)}</div>`;

  // ------------------------------------------------------------------ overview
  function count(tax) { const m = {}; D.threats.forEach((t) => cat(t, tax).forEach((c) => (m[c] = (m[c] || 0) + 1))); return Object.entries(m).sort((a, b) => b[1] - a[1]); }
  function bars(rows) {
    if (!rows.length) return '<div class="muted small">No threats loaded.</div>';
    const mx = Math.max(1, ...rows.map((r) => r[1]));
    return rows.map(([k, v]) => `<div class="row"><span>${esc(k)}</span><div><div class="b2" style="width:${v / mx * 100}%"></div></div><b>${v}</b></div>`).join("");
  }
  function shade(n) { return n >= 6 ? "#f4b4ac" : n >= 4 ? "#f9d3ce" : n >= 2 ? "#fdebe8" : n >= 1 ? "#fff5f3" : "#fff"; }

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

  function strip() {
    if (!D.zones.length && !entities.length) return "";
    const L = layout(true);
    const box = (id) => { const n = nT(id); return `<button class="sbox" data-id="${esc(id)}" style="background:${shade(n)}" title="${esc(ent[id].type || ent[id].kind)}"><span>${esc(nm(id))}</span><span class="n">${n}</span></button>`; };
    const col = (c) => `<div class="szone"><div class="zn">${esc(c.name)}</div>${c.items.map(box).join("") || '<span class="small muted">no items assigned</span>'}</div>`;
    const parts = L.groups.map((g) => (g.nested ? `<div class="sgrp"><div class="cap">${esc(g.name)}</div>${g.cols.map(col).join("")}</div>` : g.cols.map(col).join("")));
    const bl = D.boundaries.length ? `<div class="bnds"><span>Trust boundaries (threats affecting each):</span>${D.boundaries.map((b) => `<button data-id="${esc(b.id)}" title="${esc(b.name)}">${esc(b.name)} <b>${nb(b.id, "threat").length}</b></button>`).join("")}</div>` : "";
    return `<div class="panel"><h2>Architecture at a glance</h2><div class="small muted" style="margin-bottom:8px">Each box is a component or actor from the system BOM, grouped by zone. The number is how many threats affect it. Select a box or a boundary to see how it connects.</div>
 <div class="strip">${parts.join("")}</div>${bl}
 <div class="leg"><span>Threats:</span><i style="background:#fff"></i>0 <i style="background:#fff5f3"></i>1 <i style="background:#fdebe8"></i>2-3 <i style="background:#f9d3ce"></i>4-5 <i style="background:#f4b4ac"></i>6+</div></div>`;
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

  function overview() {
    const tn = D.threats.length;
    const stat = {}; D.controls.forEach((c) => { stat[c.status || "no status"] = (stat[c.status || "no status"] || 0) + 1; });
    const k = (n, l, sub, src) => `<div class="kpi"><b>${n}</b>${l}${sub ? `<div class="small muted">${sub}</div>` : ""}${src ? `<div class="src">${src}</div>` : ""}</div>`;
    const perUC = (l) => { const m = dict(); l.forEach((x) => { m[x.uc] = (m[x.uc] || 0) + 1; }); return Object.values(m).join(" + ") || "none"; };
    const uniqCtl = new Set(D.controls.map((c) => oid(c.id))).size;
    $("#main").innerHTML = `<div class="note">Overview: everything loaded, and how the data sets connect. Select a box to open the matching view. Every number is counted from the loaded BOMs.</div>
 <div class="panel"><h2>Loaded</h2>${D.sources.map((s) => `<div class="small"><span class="chip i">${esc(s.role)}</span> ${esc(s.file)} <span class="muted">${esc(s.time)}</span></div>`).join("")}</div>
 <div class="kpis">${k(entities.length, "components and actors", D.flows.length + " flows, " + D.zones.length + " zones", "Source: system BOM")}${k(tn, "threats", D.scenarios.length + " threat scenarios", "Source: threat-model BOMs (" + perUC(D.threats) + ")")}${k(D.controls.length, "controls" + (uniqCtl !== D.controls.length ? " (" + uniqCtl + " unique IDs)" : ""), Object.entries(stat).map(([a, b]) => b + " " + a).join(", "), "Source: threat-model BOMs (" + perUC(D.controls) + ")")}${k(D.risks.length, "risks", D.damage.length + " damage scenarios", "Source: threat-model BOMs (" + perUC(D.risks) + ")")}${k(D.requirements.length, "standard requirements", D.standards.length + " standards", "Source: threat-model BOMs, unique requirements")}</div>
 <div class="panel"><h2>How the data connects</h2><div class="small muted" style="margin-bottom:8px">Follow a threat from the architecture to the requirement it maps to, or to the risk it feeds.</div>
 <div class="chain"><button data-tab="arch"><b>${entities.length}</b>components and actors<br><span class="small muted">${D.flows.length} flows, ${D.zones.length} zones</span></button><span class="arrow">is attacked by →</span>
 <button data-tab="explorer"><b>${tn}</b>threats<br><span class="small muted">${D.weaknesses.length} weaknesses</span></button><span class="arrow">is mitigated by →</span>
 <button data-tab="explorer"><b>${D.controls.length}</b>controls</button><span class="arrow">satisfies →</span>
 <button data-tab="std"><b>${D.requirements.length}</b>requirements<br><span class="small muted">${esc(D.standards.map((s) => s.name).join(", ") || "no standards")}</span></button></div>
 <div class="chain" style="margin-top:8px"><button data-tab="explorer"><b>${tn}</b>threats</button><span class="arrow">leads to →</span><button data-tab="risks"><b>${D.scenarios.length}</b>threat scenarios</button><span class="arrow">causes →</span><button data-tab="risks"><b>${D.damage.length}</b>damage scenarios</button><span class="arrow">rolls up to →</span><button data-tab="risks"><b>${D.risks.length}</b>risks</button></div></div>
 ${strip()}
 <div class="grid">
 <div class="panel bars"><h2>Threats by STRIDE category</h2>${bars(count("STRIDE"))}<h2 style="margin-top:12px">Threats by MAESTRO layer</h2>${bars(count("MAESTRO"))}</div>
 <div class="panel"><h2>Most-attacked items</h2><table><tr><th>Item</th><th>Threats</th><th>Controls</th></tr>${entities.map((i) => [i, nT(i)]).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([i, n]) => `<tr><td>${ref(i)}</td><td>${n}</td><td>${nbs(nb(canon(i), "threat"), "control").length}</td></tr>`).join("") || '<tr><td colspan="3" class="muted">Nothing loaded.</td></tr>'}</table></div>
 </div>${checksPanel()}`;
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
    let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#7c8693"/></marker></defs>`;
    gx.forEach((o) => { if (o.g.nested) svg += `<rect class="grpbox" x="${o.x0}" y="8" width="${o.x1 - o.x0}" height="${H - 16}" rx="12"/><text x="${o.x0 + 10}" y="26" style="font-weight:600;fill:#3c5a85">${esc(o.g.name)}</text>`; });
    cols.forEach((c) => { svg += `<rect class="zone" x="${c.x}" y="40" width="${cw}" height="${H - 48}" rx="10"/><text x="${c.x + 10}" y="60" style="font-weight:600">${esc(c.name.length > 26 ? c.name.slice(0, 24) + "…" : c.name)}</text>`; });
    // trust boundaries: a red line in the gap between two neighbouring groups, one chip per boundary
    const byGap = dict();
    L.links.forEach((l) => { if (l.b === l.a + 1) (byGap[l.a] = byGap[l.a] || []).push(l); });
    Object.keys(byGap).forEach((a) => {
      const bx = (gx[a].x1 + gx[+a + 1].x0) / 2;
      svg += `<line class="bnd" x1="${bx}" y1="10" x2="${bx}" y2="${H - 10}"/>`;
      byGap[a].forEach((l, i) => {
        const n = nb(l.id, "threat").length, cy = H - 40 - i * 30;
        svg += `<g class="node" data-id="${esc(l.id)}" tabindex="0" role="button" aria-label="${esc(nm(l.id))}, ${n} threats"><circle cx="${bx}" cy="${cy}" r="12" fill="#b3261e" stroke="#fff" stroke-width="2"/><text x="${bx}" y="${cy + 4}" text-anchor="middle" style="fill:#fff;font-weight:600">${n}</text><title>${esc(nm(l.id))}: ${n} threats</title></g>`;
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
      svg += `<g style="opacity:${dim ? 0.15 : 1}"><path class="edge ${tf ? "tf" : ""} ${sel === f.id ? "sel" : ""}" data-id="${esc(f.id)}" d="${dd}" marker-end="url(#ar)" style="cursor:pointer"/><path d="${dd}" fill="none" stroke="transparent" stroke-width="12" data-id="${esc(f.id)}" style="cursor:pointer"><title>${esc(f.name)}</title></path>
 <g class="node" data-id="${esc(f.id)}" tabindex="0" role="button" aria-label="${esc(f.name)}, ${n} threats"><circle cx="${lx}" cy="${ly}" r="10" fill="${n ? "#c4372b" : "#9aa3af"}"/><text x="${lx}" y="${ly + 4}" text-anchor="middle" style="fill:#fff;font-weight:600">${n}</text></g></g>`;
    });
    Object.keys(pos).forEach((id) => {
      const p = pos[id], n = nT(id), e = ent[id], dim = ucFilter && !ucNodes().has(id);
      svg += `<g class="node ${sel === id ? "sel" : ""}" data-id="${esc(id)}" tabindex="0" role="button" aria-label="${esc(e.label)}, ${n} threats" style="opacity:${dim ? 0.25 : 1}"><rect x="${p.x}" y="${p.y}" width="${nw}" height="${nh}" rx="8" style="fill:${shade(n)}"/><text x="${p.x + nw / 2}" y="${p.y + 22}" text-anchor="middle" style="font-weight:600">${esc(e.label.length > 24 ? e.label.slice(0, 22) + "…" : e.label)}</text><text x="${p.x + nw / 2}" y="${p.y + 40}" text-anchor="middle" style="fill:#5b6470">${esc(shortType(e.type || e.kind))} · ${n} threats</text></g>`;
    });
    svg += "</svg>";
    if (!cols.length) { $("#main").innerHTML = empty("There is no architecture to draw. Load a system BOM that has zones, components or flows."); return; }
    $("#main").innerHTML = `<div class="note">Architecture from the system BOM, drawn by zone, with trust boundaries in red. Every box and numbered flow shows how many threats (from the threat-model BOMs) affect it. Darker boxes have more threats, and dashed arrows are the training feedback flows. The layout is computed from the zones and boundaries in the BOM. Select any item to see its links in the panel on the right.${skipped ? ` ${skipped} flow(s) are not drawn because an end is not placed in a zone.` : ""}</div>
 <div class="row2"><label>Highlight a use case <select id="uc"><option value="">All use cases</option>${D.usecases.map((u) => `<option value="${esc(u.id)}" ${ucFilter === u.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></label></div><div id="svgwrap">${svg}</div>`;
    $("#uc").onchange = (e) => { ucFilter = e.target.value; arch(); };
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
    const cats = hmTax === "STRIDE" ? ["spoofing", "tampering", "repudiation", "information-disclosure", "denial-of-service", "elevation-of-privilege"] : [...new Set(D.threats.flatMap((t) => cat(t, "MAESTRO")))].sort();
    const cell = (r, c) => nb(canon(r), "threat").filter((t) => cat(ent[t], hmTax).includes(c));
    const mx = Math.max(1, ...entities.flatMap((r) => cats.map((c) => cell(r, c).length)));
    const tot = cats.map((c) => D.threats.filter((t) => cat(t, hmTax).includes(c)).length);
    $("#main").innerHTML = `<div class="note">Heatmap: where each kind of threat lands on the architecture. Select a number to list those threats. A threat with several categories counts in each.</div>
 <div class="row2"><button class="btn ${hmTax === "STRIDE" ? "on" : ""}" data-tax="STRIDE">STRIDE</button><button class="btn ${hmTax === "MAESTRO" ? "on" : ""}" data-tax="MAESTRO">MAESTRO layers</button></div>
 <div class="panel" style="overflow:auto"><table><tr><th>Component or actor</th>${cats.map((c) => `<th>${esc(c)}</th>`).join("")}<th>All</th></tr>
 ${entities.map((r) => `<tr><td>${ref(r)}</td>${cats.map((c) => { const n = cell(r, c).length; return `<td class="h ${n ? "cl" : ""}" ${n ? `data-cell="${esc(r)}|${esc(c)}"` : ""} style="background:${n ? `rgba(107,79,187,${0.15 + n / mx * 0.6})` : "transparent"}">${n || ""}</td>`; }).join("")}<td class="h"><b>${nT(r)}</b></td></tr>`).join("")}
 <tr><th>All threats</th>${tot.map((n) => `<th class="h">${n}</th>`).join("")}<th></th></tr></table></div><div class="panel" id="cellout"><span class="muted small">Select a number above.</span></div>`;
    if (hmCell) showCell(hmCell);
  }
  function showCell(v) { hmCell = v; const [r, c] = v.split("|"); const th = nb(canon(r), "threat").filter((t) => cat(ent[t], hmTax).includes(c)); $("#cellout").innerHTML = `<h2>${esc(nm(r))} · ${esc(c)}</h2>${refs(th)}`; }

  // ------------------------------------------------------------------ risks
  function risks() {
    const lv = ["very-low", "low", "medium", "high", "very-high", "certain"], im = ["negligible", "low", "moderate", "major", "catastrophic"];
    const stray = D.risks.filter((r) => r.likelihood && r.impact && (!lv.includes(r.likelihood) || !im.includes(r.impact)));
    const unrated = D.risks.filter((r) => !r.likelihood || !r.impact);
    const tied = D.threats.filter((t) => riskThreats.has(t.id)).length;
    $("#main").innerHTML = `<div class="note">Risks: how threats roll up. Each risk lists its threats, the controls planned in response, and the damage if it happens. Levels follow the CycloneDX 2.0 scale: likelihood very-low to certain, impact negligible to catastrophic. Where a risk lists several impacts, the highest is used.</div>
 <div class="grid"><div class="panel"><h2>Risk matrix</h2><div style="overflow:auto"><table><tr><th></th>${im.map((i) => `<th>${i}</th>`).join("")}</tr>${lv.slice().reverse().map((l) => `<tr><th>${l}</th>${im.map((i) => { const rs = D.risks.filter((r) => r.likelihood === l && r.impact === i); return `<td class="h ${rs.length ? "cl" : ""}" ${rs.length ? `data-rcell="${esc(l)}|${esc(i)}"` : ""} style="background:${rs.length ? "#f4b4ac" : "var(--surface-2)"}">${rs.length || ""}</td>`; }).join("")}</tr>`).join("")}</table></div>${stray.length ? `<p><span class="chip t">${stray.length} risk(s) outside the schema scale</span></p>` : ""}${unrated.length ? `<p><span class="chip w">${unrated.length} risk(s) without a likelihood or impact</span></p>` : ""}<div id="rcellout" class="small" style="margin-top:8px"></div></div>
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
      return { "Use case": t.uc, "Threat ID": t.id, Threat: t.name, STRIDE: cat(t, "STRIDE").join("; "), MAESTRO: cat(t, "MAESTRO").join("; "), Affects: [...new Set(t.affects.map(canon))].map(nm).join("; "), Weaknesses: t.weaknesses.map(nm).join("; "), Controls: t.mitigations.map(nm).join("; "), Requirements: rq.map(nm).join("; "), Risks: rk.map(nm).join("; ") };
    });
  }
  /** A CSV cell. A cell that starts with = + - @ is written with a leading quote so a spreadsheet does not run it as a formula. */
  const csvCell = (v) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  function exportV() {
    const rows = trace();
    if (!rows.length) { $("#main").innerHTML = empty("There are no threats to export. Load a threat-model BOM."); return; }
    const cols = Object.keys(rows[0]);
    $("#main").innerHTML = `<div class="note">Export: one row per threat, joined across all data sets: affected items, weaknesses, controls, the standard requirements those controls satisfy, and the risks. It downloads as CSV, or you can print this page.</div>
 <div class="panel"><div class="row2 noprint"><button class="btn primary" id="csv">Download CSV (${rows.length} rows)</button><button class="btn" id="prt">Print</button></div>
 <div style="overflow:auto"><table><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>${rows.map((r) => `<tr>${cols.map((c) => `<td>${esc(r[c]) || '<span class="muted">-</span>'}</td>`).join("")}</tr>`).join("")}</table></div></div>`;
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
      const x = e.target.closest("[data-tax]"); if (x) { hmTax = x.dataset.tax; hmCell = null; return heat(); }
      const c = e.target.closest("[data-cell]"); if (c) return showCell(c.dataset.cell);
      const rc = e.target.closest("[data-rcell]"); if (rc) { const [l, i] = rc.dataset.rcell.split("|"); $("#rcellout").innerHTML = D.risks.filter((r) => r.likelihood === l && r.impact === i).map((r) => ref(r.id)).join(""); return; }
      const d = e.target.closest("[data-id]"); if (d && d.closest("#main, #detail")) open(d.dataset.id);
    });
    document.addEventListener("keydown", (e) => {
      if (!D || (e.key !== "Enter" && e.key !== " ")) return;
      const d = e.target.closest && e.target.closest("g[data-id]");
      if (d) { e.preventDefault(); open(d.dataset.id); }
    });
  }

  return { start, setData, clear, _test: { checks: () => checks(), layout: (b) => layout(b), views: { overview, arch, explorer, usecase, heat, risks, std, exportV } } };
})();

if (typeof module !== "undefined" && module.exports) module.exports = BomViews;
