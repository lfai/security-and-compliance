// The views of BOM viewer v2.2. They draw from the data object that model.js builds
// from the loaded BOMs, and they redraw when the data changes.
//
//   BomViews.start()           attach the page-wide listeners, once
//   BomViews.setData(data)     show new data (resets the selection)
//   BomViews.clear()           forget the data
//   BomViews.setEditor(api)    let the details drawer edit threats, controls and risks of TM-BOMs (see app.js)
//
// Every piece of text from a BOM goes through esc() before it is put in the page.
// Links go only to the CWE and CAPEC websites, and only for numeric IDs.
// Styling lives in src/shell.html. The views set no inline styles, except CSS custom
// properties that carry a data value (a bar width, a heat level).
"use strict";

const BomViews = (function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dict = () => Object.create(null);
  const num = (v) => (/^\d{1,7}$/.test(String(v)) ? String(v) : null);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
  const trunc = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s));

  let D = null, ent, adj, riskThreats, entities, threatRisk, ucSlot;
  let sel = null, hist = [], tab = "overview", archSel = null, archUc = "";
  // Editing: `editor` comes from app.js and finds and changes the item in its TM-BOM. `editing` is the open form.
  let editor = null, editing = null;
  const EDIT_KINDS = ["threat", "control", "risk"];
  // Diagram zoom: "fit" scales it to the width of the page; a number is a scale (1 = 100 %). archFull fills the window.
  let archZoom = "fit", archFull = false;
  // Filters and sort order of the threats table, and the taxonomy of the OWASP heatmap.
  let thQ = "", thUc = "", thS = "", thM = "", thMiss = "", thSort = "risk", hmTax = "STRIDE";
  const resetThreatFilters = () => { thQ = ""; thUc = ""; thS = ""; thM = ""; thMiss = ""; };

  const TABS = [["overview", "Overview"], ["threats", "Threats"], ["arch", "Architecture"], ["checks", "Data checks"], ["exportV", "Export"]];
  // Architecture items. On the Architecture page these show under the diagram; other items open the details drawer.
  const ARCH_KINDS = ["component", "actor", "flow", "zone", "boundary"];
  // The seven MAESTRO layers, in layer order: [value used in the BOMs, name].
  const MAESTRO = [["foundation-models", "L1: Foundation Model"], ["data-operations", "L2: Data Operations"], ["agent-frameworks", "L3: Agent Frameworks"],
    ["deployment-and-infrastructure", "L4: Deployment Infrastructure"], ["evaluation-and-observability", "L5: Evaluation and Observability"],
    ["security-and-compliance", "L6: Security and Compliance"], ["agent-ecosystem", "L7: Agent Ecosystem"]];
  const STRIDE_CATS = ["spoofing", "tampering", "repudiation", "information-disclosure", "denial-of-service", "elevation-of-privilege"];
  // CycloneDX 2.0 risk scales, lowest first.
  const LIKELIHOOD = ["very-low", "low", "medium", "high", "very-high", "certain"];
  const IMPACT = ["negligible", "low", "moderate", "major", "catastrophic"];
  const KIND1 = { component: "Component", actor: "Actor", flow: "Flow", threat: "Threat", control: "Control", risk: "Risk", scenario: "Threat scenario", damage: "Damage scenario", weakness: "Weakness", req: "Standard requirement", pattern: "Attack pattern", party: "Threat actor", zone: "Zone", boundary: "Trust boundary", usecase: "Use case" };
  const KIND = { component: "Components", actor: "Actors", flow: "Flows", threat: "Threats", control: "Controls", risk: "Risks", scenario: "Threat scenarios", damage: "Damage scenarios", weakness: "Weaknesses", req: "Standard requirements", pattern: "Attack patterns", party: "Threat actors", zone: "Zones", boundary: "Trust boundaries", usecase: "Use cases" };
  const ORDER = ["threat", "control", "req", "risk", "scenario", "damage", "weakness", "pattern", "component", "actor", "flow", "zone", "boundary", "usecase", "party"];

  const canon = (id) => (D.realizes[id] || id);
  const oid = (id) => String(id).split("@")[0];
  const cat = (t, tax) => t.categories.filter((c) => c.taxonomy === tax).map((c) => c.category);
  const catLabel = (tax, c) => {
    if (tax === "MAESTRO") { const m = MAESTRO.find((x) => x[0] === c); return m ? m[1] : c; }
    if (tax === "STRIDE") { const s = String(c).replace(/-/g, " "); return s.charAt(0).toUpperCase() + s.slice(1); }
    return c;
  };
  const catsText = (t, tax) => cat(t, tax).map((c) => catLabel(tax, c)).join(", ");
  /** MAESTRO categories on the loaded threats: all seven layers in order, then any other value. */
  function maestroCats() {
    const seen = new Set(D.threats.flatMap((t) => cat(t, "MAESTRO")));
    return MAESTRO.map((m) => m[0]).concat([...seen].filter((c) => !MAESTRO.some((m) => m[0] === c)).sort());
  }
  /** STRIDE categories: the six in order, then any other value a BOM uses. */
  function strideCats() {
    const seen = new Set(D.threats.flatMap((t) => cat(t, "STRIDE")));
    return STRIDE_CATS.concat([...seen].filter((c) => !STRIDE_CATS.includes(c)).sort());
  }
  const nm = (id) => (ent[id] ? ent[id].label : String(id).split(":").pop());
  const nb = (id, kind) => [...(adj[id] || [])].filter((x) => !kind || ent[x].kind === kind);
  const nbs = (ids, kind) => [...new Set(ids.flatMap((i) => nb(i, kind)))];
  const nT = (id) => nb(canon(id), "threat").length;

  // ---- the few building blocks every page uses
  /** A link to an item. It opens the item (in the drawer, or under the diagram on the Architecture page). */
  const ref = (id, short) => {
    if (!ent[id]) return esc(id);
    const l = nm(id);
    return `<button class="lnk" data-id="${esc(id)}" title="${esc(KIND1[ent[id].kind] + ": " + l)}">${esc(l)}</button>`;
  };
  const refs = (ids, short, col) => (ids.length ? `<span class="lnks${col ? " col" : ""}">${ids.map((i) => ref(i, short)).join("")}</span>` : '<span class="muted">none</span>');
  /** The one chip: something that needs attention. The text says what. */
  const flag = (t) => `<span class="flag">${esc(t)}</span>`;
  /** The name of a use case, or its ID without the prefix when the system BOM does not name it. */
  const ucLabel = (id) => { const u = D.usecases.find((x) => x.id === id); return u ? u.name : String(id || "").replace(/^(usecase|file):/, ""); };
  /** Each use case keeps one colour on every page, in system BOM order. Past eight, they share a grey. */
  const ucClass = (id) => `uc-s${ucSlot[id] || 0}`;
  const ucDot = (id) => `<i class="dot ${ucClass(id)}" aria-hidden="true"></i>`;
  const ucTag = (id) => (id ? `<span class="uc">${ucDot(id)}${esc(ucLabel(id))}</span>` : "");
  const ucNames = (f) => f.usecases.map(ucLabel);
  const empty = (what) => `<div class="page"><div class="empty-s">${esc(what)}</div></div>`;

  // ------------------------------------------------------------------ data
  /** Show new data. With keep (after an edit or an undo), the page, the selection, the filters and the zoom stay. */
  function setData(data, keep) {
    const prev = keep && D ? { sel, hist, archSel, uc: sel && ent[sel] ? ent[sel].uc : "" } : null;
    D = data; sel = null; hist = []; archSel = null; editing = null;
    if (!prev) { archUc = ""; archZoom = "fit"; setFull(false); resetThreatFilters(); }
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
    // The highest risk that names each threat. Score = likelihood step x impact step.
    threatRisk = dict();
    D.risks.forEach((r) => {
      const score = (LIKELIHOOD.indexOf(r.likelihood) + 1) * (IMPACT.indexOf(r.impact) + 1);
      r.relatedThreats.forEach((t) => { if (!threatRisk[t] || score > threatRisk[t].score) threatRisk[t] = { id: r.id, score, lik: r.likelihood || "not stated", imp: r.impact || "not stated" }; });
    });
    ucSlot = dict();
    [...new Set(D.usecases.map((u) => u.id).concat(D.sources.filter((s) => s.usecase).map((s) => s.usecase)))].forEach((id, i) => { ucSlot[id] = i < 8 ? i + 1 : 0; });
    if (!TABS.some((t) => t[0] === tab)) tab = "overview";
    if (prev) {
      // An edit can add or remove the use case suffix of an ID (see model.js), so look for the same refId in the same use case too.
      const again = (id) => (!id ? null : ent[id] ? id : Object.keys(ent).find((k) => oid(k) === oid(id) && (!prev.uc || ent[k].uc === prev.uc)) || null);
      sel = again(prev.sel); hist = prev.hist.map(again).filter(Boolean); archSel = again(prev.archSel);
      drawNav(); VIEWS[tab](); drawDetail(); refresh();
      return;
    }
    drawDetail();
    show(tab);
  }
  function clear() { D = null; $("#side").hidden = true; $("#detail").hidden = true; $("#main").innerHTML = ""; }

  function drawNav() {
    const n = $("#side");
    n.hidden = false;
    const open = checks().filter((x) => x.ids.length).length;
    n.innerHTML = TABS.map(([k, l]) => `<button type="button" data-tab="${k}" ${k === tab ? 'aria-current="page"' : ""}>${esc(l)}${k === "checks" && open ? `<span class="count" title="${open} checks with findings">${open}</span>` : ""}</button>`).join("");
  }

  // ------------------------------------------------------------------ details drawer
  function open(id) { if (!ent[id]) return; if (sel && sel !== id) hist.push(sel); sel = id; editing = null; drawDetail(); refresh(); }
  function closeDetail() { sel = null; hist = []; editing = null; drawDetail(); refresh(); }
  function refresh() {
    const cur = tab === "arch" ? archSel : sel;
    document.querySelectorAll("svg [data-id]").forEach((n) => n.classList.toggle("sel", n.dataset.id === cur));
  }
  function drawDetail() {
    const a = $("#detail");
    if (!sel) { a.hidden = true; return; }
    a.hidden = false;
    if (editing && editing.id === sel) return drawEditor(a);
    const e = ent[sel], c = canon(sel);
    const F = [];
    const fact = (k, v) => { if (v) F.push([k, v]); };
    const txt = (v) => (v === null || v === undefined || v === "" ? "" : esc(v));
    if (e.kind === "threat") {
      fact("Use case", ucTag(e.uc));
      fact("STRIDE", esc(catsText(e, "STRIDE")) || flag("None"));
      fact("MAESTRO", esc(catsText(e, "MAESTRO")) || flag("None"));
      const r = threatRisk[sel];
      fact("Risk", r ? `${ref(r.id)}<div class="muted small">likelihood ${esc(r.lik)}, impact ${esc(r.imp)}</div>` : flag("Not named by a risk"));
      fact("Origin", txt(e.origin)); fact("Source", txt(e.source));
      fact("Techniques", e.technique.length ? `<span class="mono">${esc(e.technique.join(", "))}</span>` : "");
      fact("NIST 800-30", txt(e.nistEvent.join(", ")));
    }
    if (e.kind === "control") { fact("Category", txt(e.category)); fact("Status", txt(e.status)); fact("Tier", txt(e.tier)); fact("Use case", ucTag(e.uc)); }
    if (e.kind === "risk") { fact("Likelihood", txt(e.likelihood)); fact("Impact", txt(e.impact)); fact("Status", txt(e.status)); fact("Response", txt(e.strategy)); fact("Use case", ucTag(e.uc)); }
    if (e.kind === "scenario") {
      fact("Actor", e.actor ? (ent[e.actor] ? ref(e.actor) : esc(nm(e.actor))) : ""); fact("Intent", txt(e.intent)); fact("Access", txt(e.access));
      fact("Vector", txt(e.vector)); fact("Motivation", txt((e.motivation || []).join(", "))); fact("Likelihood", txt(e.likelihood));
    }
    if (e.kind === "damage") e.impacts.forEach((i, k) => fact(`Impact ${k + 1}`, esc([i.level].concat(i.categories).filter(Boolean).join(" · "))));
    if (e.kind === "flow") {
      fact("From", ref(canon(e.source))); fact("To", ref(canon(e.destination)));
      fact("Step", e.seq !== null && e.seq !== undefined ? esc(e.seq) : ""); fact("Mode", e.sync === true ? "synchronous" : e.sync === false ? "asynchronous" : "");
      fact("Use cases", e.usecases.map(ucTag).join("<br>"));
    }
    if (e.kind === "component" || e.kind === "actor") { fact("Type", txt(e.type)); fact("Zone", e.zone && ent[e.zone] ? ref(e.zone) : ""); }
    if (e.kind === "weakness" && num(String(e.cwe).replace("CWE-", ""))) fact("CWE", `<a href="https://cwe.mitre.org/data/definitions/${num(String(e.cwe).replace("CWE-", ""))}.html" target="_blank" rel="noopener">${esc(e.cwe)}</a>`);
    if (e.kind === "pattern" && num(e.capec)) fact("CAPEC", `<a href="https://capec.mitre.org/data/definitions/${num(e.capec)}.html" target="_blank" rel="noopener">CAPEC-${num(e.capec)}</a>`);
    const loc = locate(e);
    const editBtn = loc ? `<button class="btn" type="button" id="dedit" title="Edit this ${esc(KIND1[e.kind].toLowerCase())} in ${esc(loc.file)}">Edit</button>` : "";
    let h = `<div class="dhead noprint"><button class="btn ghost" type="button" id="dback" ${hist.length ? "" : "disabled"}>← Back</button><span class="toolbar-r">${editBtn}<button class="btn ghost" type="button" id="dclose">Close ✕</button></span></div>
 <div class="kind">${esc(KIND1[e.kind] || e.kind)}</div><h2>${esc(e.label)}</h2><div class="mono muted small">${esc(sel)}</div>`;
    if (e.description) h += `<p>${esc(e.description)}</p>`;
    if (e.statement) h += `<p>${esc(e.statement)}</p>`;
    if (e.rationale) h += `<p class="muted small">${esc(e.rationale)}</p>`;
    if (e.kind === "damage") e.impacts.forEach((i) => { if (i.description) h += `<p class="small">${esc(i.description)}</p>`; });
    if (F.length) h += `<dl class="facts">${F.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>`;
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
    if (e.kind === "zone") { const m = D.zones.find((z) => z.id === sel); if (m) { const mem = [...new Set(m.members.map(canon))].filter((x) => ent[x]); if (mem.length) sec.member = [mem, ""]; } }
    const titles = { control_via: "Controls (indirect)", risk_via: "Risks (indirect)", component_via: "Components (indirect)", threat_via: "Threats (indirect)", member: "Members" };
    ORDER.concat(["control_via", "risk_via", "component_via", "threat_via", "member"]).forEach((k) => {
      if (!sec[k]) return;
      h += `<h3>${esc(titles[k] || KIND[k])} <span class="num">${sec[k][0].length}</span></h3>${sec[k][1] ? `<div class="sub">${esc(sec[k][1])}</div>` : ""}${refs(sec[k][0], true, true)}`;
    });
    const an = D.annotations.filter((x) => x.subjects.includes(sel));
    if (an.length) h += `<h3>Review notes <span class="num">${an.length}</span></h3>` + an.map((x) => `<div class="notecard">${esc(x.text)}</div>`).join("");
    a.innerHTML = h; a.scrollTop = 0;
    $("#dclose").onclick = closeDetail;
    $("#dback").onclick = () => { if (hist.length) { sel = hist.pop(); drawDetail(); refresh(); } };
    if (loc) $("#dedit").onclick = () => startEdit(sel);
  }

  // ------------------------------------------------------------------ editing (U4, first step: TM-BOMs only)
  /** Where an item can be edited: its TM-BOM file and its refId there. Null for items of the system BOM and other kinds. */
  function locate(e) {
    if (!editor || !e || !EDIT_KINDS.includes(e.kind) || !e.uc) return null;
    try { return editor.locate(e.kind, e.id, e.uc); } catch (x) { return null; }
  }
  /** A name for a refId of the file being edited. IDs that clash between TM-BOMs carry a use case suffix in the views. */
  function edLabel(id) {
    if (ent[id]) return nm(id);
    const k = Object.keys(ent).find((x) => oid(x) === id && (!editing || ent[x].uc === editing.uc));
    return k ? nm(k) : String(id).split(":").pop();
  }
  function startEdit(id) {
    const e = ent[id], loc = locate(e);
    if (!loc) return;
    const base = BomEdit.read(loc.obj, e.kind);
    editing = { id, kind: e.kind, uc: e.uc, loc, base, cur: JSON.parse(JSON.stringify(base.values)), tg: loc.targets || BomEdit.targets(loc.doc) };
    drawDetail();
  }
  function stopEdit() { editing = null; drawDetail(); }
  const edOptLabel = (list, v) => (list === "STRIDE" || list === "MAESTRO" ? catLabel(list, v) : v);
  function edField(f) {
    const E = editing, v = E.cur[f.key], lock = E.base.locked[f.key];
    const msg = `<div class="ef-m" data-msg="${f.key}"></div>`;
    const lab = `<span class="ef-l">${esc(f.label)}${f.required ? ' <span class="muted">required</span>' : ""}</span>`;
    if (lock) return `<div class="ef locked">${lab}<div class="muted small">${esc(lock)}</div></div>`;
    if (f.type === "text") return `<label class="ef">${lab}<input type="text" name="${f.key}" value="${esc(v)}" autocomplete="off">${msg}</label>`;
    if (f.type === "long") return `<label class="ef">${lab}<textarea name="${f.key}" rows="4">${esc(v)}</textarea>${msg}</label>`;
    if (f.type === "enum") {
      const custom = E.base.custom[f.key];
      const opts = (custom ? [["__current__", `${custom} (custom value, kept)`]] : []).concat([["", "not set"]], BomEdit.ENUMS[f.list].map((x) => [x, x]));
      const note = f.key === "strategy" && E.base.locked.strategyNote ? `<div class="muted small">${esc(E.base.locked.strategyNote)}</div>` : "";
      return `<label class="ef">${lab}<select name="${f.key}">${opts.map(([o, l]) => `<option value="${esc(o)}"${o === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>${note}${msg}</label>`;
    }
    if (f.type === "tags") {
      const all = BomEdit.ENUMS[f.list].concat(v.filter((x) => !BomEdit.ENUMS[f.list].includes(x)));
      return `<fieldset class="ef"><legend class="ef-l">${esc(f.label)}</legend><div class="ef-tags">${all.map((x) => `<label class="ef-c"><input type="checkbox" name="${f.key}" value="${esc(x)}"${v.includes(x) ? " checked" : ""}><span>${esc(edOptLabel(f.list, x))}</span></label>`).join("")}</div>${msg}</fieldset>`;
    }
    return `<div class="ef">${lab}<div data-refbox="${f.key}">${edRefs(f)}</div>${msg}</div>`;
  }
  /** The links of a field: one row per link with a remove button, then a list to add one of the file's other items. */
  function edRefs(f) {
    const E = editing, v = E.cur[f.key], left = (E.tg[f.target] || []).filter((x) => !v.includes(x));
    const rows = v.length ? `<ul class="ef-refs">${v.map((id) => `<li><span title="${esc(id)}">${esc(edLabel(id))}</span><button type="button" class="btn ghost" data-rm="${f.key}" data-v="${esc(id)}" aria-label="Remove ${esc(edLabel(id))}">✕</button></li>`).join("")}</ul>` : '<div class="muted small">none</div>';
    const add = left.length ? `<select data-add="${f.key}" aria-label="Add to ${esc(f.label)}"><option value="">Add…</option>${left.map((id) => `<option value="${esc(id)}">${esc(edLabel(id))}</option>`).join("")}</select>` : "";
    return rows + add;
  }
  /** The values the form would write: only the fields that are not locked. */
  function edNext() {
    const E = editing, out = {};
    for (const f of BomEdit.FIELDS[E.kind]) if (!E.base.locked[f.key] && f.key in E.cur) out[f.key] = E.cur[f.key];
    return out;
  }
  /** Check the form, show the findings next to their fields, and allow Apply only when there is a change and no error. */
  function edValidate(a) {
    const E = editing, next = edNext(), ch = BomEdit.diff(E.base.values, next), res = BomEdit.check(E.kind, next, E.tg);
    a.querySelectorAll("[data-msg]").forEach((m) => {
      const k = m.dataset.msg, er = res.errors[k] || [], wa = res.warnings[k] || [];
      m.innerHTML = er.map((x) => `<div class="ef-err">${esc(x)}</div>`).join("") + wa.map((x) => `<div class="ef-warn">${esc(x)}</div>`).join("");
    });
    const nErr = Object.values(res.errors).flat().length, nCh = Object.keys(ch).length;
    $("#edsave").disabled = !!nErr || !nCh;
    $("#edsum").textContent = nErr ? `Fix ${plural(nErr, "error")} first.` : nCh ? `${plural(nCh, "field")} changed.` : "No changes yet.";
    return { ch, nErr };
  }
  function drawEditor(a) {
    const E = editing, e = ent[E.id];
    let h = `<div class="dhead noprint"><span class="kind">Edit ${esc(KIND1[E.kind].toLowerCase())}</span><button class="btn ghost" type="button" id="edcancel2">Cancel ✕</button></div>
 <h2>${esc(e ? e.label : E.loc.refId)}</h2><div class="mono muted small">${esc(E.loc.refId)} · ${esc(E.loc.file)}</div>`;
    if (E.loc.also.length) h += `<p class="ef-note">The same ${esc(KIND1[E.kind].toLowerCase())} is also in ${esc(E.loc.also.join(", "))}. This edit changes ${esc(E.loc.file)} only.</p>`;
    if (!E.loc.layoutKept) h += `<p class="ef-note">This file does not use the layout the viewer writes (2-space indent, no extra spaces). The saved file keeps the data, but a diff shows layout changes too.</p>`;
    h += `<form id="edform" class="edform" novalidate>${BomEdit.FIELDS[E.kind].map(edField).join("")}
 <div class="edfoot"><button type="submit" class="btn primary" id="edsave" disabled>Apply changes</button><button type="button" class="btn ghost" id="edcancel">Cancel</button><span class="muted small" id="edsum"></span></div>
 <p class="muted small">Apply changes the loaded BOM and runs the data checks again. Download the file from <b>Files</b> to save it. Links can point only at items declared in this file.</p></form>`;
    a.innerHTML = h; a.scrollTop = 0;
    const form = $("#edform");
    const sync = () => {
      for (const f of BomEdit.FIELDS[E.kind]) {
        if (E.base.locked[f.key]) continue;
        if (f.type === "text" || f.type === "long" || f.type === "enum") { const n = form.elements[f.key]; if (n) E.cur[f.key] = n.value; }
        if (f.type === "tags") E.cur[f.key] = [...form.querySelectorAll(`input[name="${f.key}"]`)].filter((n) => n.checked).map((n) => n.value);
      }
      edValidate(a);
    };
    const redrawRefs = (key) => { const f = BomEdit.FIELDS[E.kind].find((x) => x.key === key); form.querySelector(`[data-refbox="${key}"]`).innerHTML = edRefs(f); edValidate(a); };
    form.addEventListener("input", sync);
    form.addEventListener("change", (ev) => {
      const t = ev.target;
      if (t.dataset && t.dataset.add) { if (t.value) E.cur[t.dataset.add].push(t.value); return redrawRefs(t.dataset.add); }
      sync();
    });
    form.addEventListener("click", (ev) => {
      const b = ev.target.closest && ev.target.closest("[data-rm]");
      if (!b) return;
      E.cur[b.dataset.rm] = E.cur[b.dataset.rm].filter((x) => x !== b.dataset.v);
      redrawRefs(b.dataset.rm);
    });
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const { ch, nErr } = edValidate(a);
      if (nErr || !Object.keys(ch).length) return;
      const obj = BomEdit.apply(E.loc.obj, E.kind, ch);
      editing = null;
      editor.commit(E.loc, obj, `${KIND1[E.kind]} ${E.loc.refId}`);
    });
    $("#edcancel").onclick = stopEdit;
    $("#edcancel2").onclick = stopEdit;
    edValidate(a);
    const first = form.querySelector("input, textarea, select");
    if (first) first.focus();
  }

  // ------------------------------------------------------------------ pages
  function show(t) {
    tab = t;
    if (t !== "arch") setFull(false);
    if (sel) { sel = null; hist = []; editing = null; drawDetail(); }
    drawNav();
    VIEWS[t]();
    refresh(); $("#main").scrollTop = 0;
  }

  /** Use cases that have a threat-model BOM loaded, in load order. */
  function tmUseCases() {
    const ids = [...new Set(D.sources.filter((s) => s.usecase).map((s) => s.usecase))];
    return ids.map((id) => ({ id, name: ucLabel(id), threats: D.threats.filter((t) => t.uc === id) }));
  }
  const legend = (ucs) => (ucs.length > 1 ? `<div class="legend">${ucs.map((u) => `<span>${ucDot(u.id)}${esc(u.name)}</span>`).join("")}</div>` : "");
  /** Bars with one segment per use case. rows: {label, per: [n per use case], jump, none}. */
  function stackBars(rows, ucs) {
    const mx = Math.max(1, ...rows.map((r) => r.per.reduce((s, v) => s + v, 0)));
    return `<div class="bars">${rows.map((r) => {
      const tot = r.per.reduce((s, v) => s + v, 0);
      const segs = r.per.map((v, i) => (v ? `<span class="seg ${ucClass(ucs[i].id)}" style="--f:${v}" data-tip="${esc(r.label)} · ${esc(ucs[i].name)}: ${plural(v, "threat")}"></span>` : "")).join("");
      return `<button type="button" class="bar-row" data-thjump="${esc(r.jump)}" data-tip="${esc(r.label)}: ${plural(tot, "threat")}. Select to list them."><span class="bar-l${r.none && tot ? " alert" : ""}${tot ? "" : " zero"}">${esc(r.label)}</span><span class="bar-track"><span class="bar-fill" style="--w:${(tot / mx * 100).toFixed(1)}%">${segs}</span><span class="bar-n${tot ? "" : " zero"}">${tot}</span></span></button>`;
    }).join("")}</div>`;
  }
  /** Bars for one series. rows: [label, value]. */
  function soloBars(rows) {
    const mx = Math.max(1, ...rows.map((r) => r[1]));
    return `<div class="bars">${rows.map(([l, v]) => `<div class="bar-row static" data-tip="${esc(l)}: ${v}"><span class="bar-l${v ? "" : " zero"}">${esc(l)}</span><span class="bar-track"><span class="bar-fill solo" style="--w:${(v / mx * 100).toFixed(1)}%"></span><span class="bar-n${v ? "" : " zero"}">${v}</span></span></div>`).join("")}</div>`;
  }

  // ------------------------------------------------------------------ overview
  function kpis() {
    const L = checks(), open = L.filter((x) => x.ids.length).length, ucs = tmUseCases();
    const impl = D.controls.filter((c) => c.status === "implemented").length;
    const rated = D.threats.filter((t) => threatRisk[t.id]).length;
    const tile = (label, value, sub, to, alert) => `<${to ? `button type="button" data-tab="${to}"` : "div"} class="kpi"><span class="kpi-l">${esc(label)}</span><span class="kpi-v${alert ? " alert" : ""}">${value}</span><span class="kpi-s">${sub}</span></${to ? "button" : "div"}>`;
    const ucLines = (f) => ucs.map((u) => `<span class="kline">${ucDot(u.id)}<span>${esc(u.name)}</span>${f ? `<b>${f(u)}</b>` : ""}</span>`).join("");
    return `<div class="kpis">${tile("Use cases", ucs.length, ucLines() || "No threat-model BOM loaded")}
 ${tile("Threats", D.threats.length, ucLines((u) => u.threats.length) || "none", "threats")}
 ${tile("Controls", D.controls.length, `${impl} implemented`)}
 ${tile("Risks", D.risks.length, `${rated} of ${plural(D.threats.length, "threat")} rated`)}
 ${tile("Data checks", open, `with findings, of ${L.length} checks`, "checks", open > 0)}</div>`;
  }

  const fmtTime = (s) => String(s || "").replace("T", " ").replace(/(:\d\d)(\.\d+)?(Z|[+-]\d\d:?\d\d)?$/, "$1").slice(0, 16);
  function filesSec() {
    const rows = D.sources.map((s) => {
      const sys = s.role.startsWith("System");
      const own = (l) => l.filter((x) => x.uc === s.usecase).length;
      const what = sys
        ? (s.role === "System BOM" ? `${plural(entities.length, "component or actor", "components and actors")} · ${plural(D.flows.length, "flow")} · ${plural(D.zones.length, "zone")}` : "Not used: another system BOM was loaded first")
        : `${plural(own(D.threats), "threat")} · ${plural(own(D.controls), "control")} · ${plural(own(D.risks), "risk")}`;
      return `<tr><td class="mono fname">${esc(s.file)}</td><td>${esc(sys ? s.role : "Threat-model BOM")}</td><td>${sys ? '<span class="muted">all</span>' : ucTag(s.usecase)}</td><td>${esc(what)}</td><td class="mono muted">${esc(fmtTime(s.time))}</td></tr>`;
    }).join("");
    return `<section class="sec"><div class="sec-h"><h2>Loaded files</h2><span class="muted">${plural(D.sources.length, "file")}. Use <b>Files</b> at the top to add or remove them.</span></div>
 <div class="tscroll"><table><thead><tr><th>File</th><th>Type</th><th>Use case</th><th>Contains</th><th>Created</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
  }

  function distChart(tax, ucs) {
    const cats = tax === "STRIDE" ? strideCats() : maestroCats();
    const rows = cats.map((c) => ({ label: catLabel(tax, c), jump: tax + "|" + c, per: ucs.map((u) => u.threats.filter((t) => cat(t, tax).includes(c)).length) }));
    rows.push({ label: tax === "STRIDE" ? "No STRIDE category" : "No MAESTRO layer", jump: tax + "|-", none: true, per: ucs.map((u) => u.threats.filter((t) => !cat(t, tax).length).length) });
    return stackBars(rows, ucs);
  }
  function distSec() {
    const ucs = tmUseCases();
    if (!D.threats.length || !ucs.length) return "";
    return `<section class="sec"><div class="sec-h"><h2>Threats by category</h2>${legend(ucs)}</div>
 <div class="cols2 charts2"><div><h3>Threats by STRIDE category</h3>${distChart("STRIDE", ucs)}</div><div><h3>Threats by MAESTRO layer</h3>${distChart("MAESTRO", ucs)}</div></div>
 <p class="note-s">A threat with several categories counts in each. Select a row to list its threats.</p></section>`;
  }

  /** Threats with no STRIDE category, no MAESTRO layer, or neither. Each threat opens its details. */
  function missingSec() {
    if (!D.threats.length) return "";
    const head = `<div class="sec-h"><h2>Threats missing a STRIDE or MAESTRO tag</h2>`;
    const rows = D.threats.map((t) => ({ t, s: !cat(t, "STRIDE").length, m: !cat(t, "MAESTRO").length })).filter((r) => r.s || r.m);
    if (!rows.length) return `<section class="sec">${head}</div><p class="lead">${D.threats.length === 1 ? "The 1 threat has" : `All ${D.threats.length} threats have`} a STRIDE category and a MAESTRO layer.</p></section>`;
    const nS = rows.filter((r) => r.s).length, nM = rows.filter((r) => r.m).length, both = rows.filter((r) => r.s && r.m).length;
    const miss = (r) => [r.s ? flag("No STRIDE") : "", r.m ? flag("No MAESTRO") : ""].join(" ");
    const has = (r) => esc([r.s ? "" : catsText(r.t, "STRIDE"), r.m ? "" : catsText(r.t, "MAESTRO")].filter(Boolean).join(" · "));
    return `<section class="sec">${head}<span class="toolbar-r noprint"><button type="button" class="btn" data-thmiss="any">Open all ${rows.length} in Threats</button></span></div>
 <p class="lead">${rows.length} of ${D.threats.length} threats miss at least one tag: ${nS} with no STRIDE category, ${nM} with no MAESTRO layer, ${both} with neither. Select a threat to see its details.</p>
 <div class="tscroll"><table><thead><tr><th>Threat</th><th>Use case</th><th>Missing</th><th>Tags it has</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${ref(r.t.id, true)}</td><td>${ucTag(r.t.uc)}</td><td class="nowrap">${miss(r)}</td><td>${has(r) || '<span class="muted">none</span>'}</td></tr>`).join("")}</tbody></table></div>
 <div class="toolbar noprint"><button type="button" class="btn ghost" data-thmiss="stride">Only no STRIDE (${nS})</button><button type="button" class="btn ghost" data-thmiss="maestro">Only no MAESTRO (${nM})</button></div></section>`;
  }

  function overview() {
    $("#main").innerHTML = `<div class="page">${kpis()}${distSec()}${missingSec()}${filesSec()}</div>`;
  }

  // ------------------------------------------------------------------ threats
  const ctlStatus = (id) => (ent[id] && ent[id].status ? ` <span class="muted small">${esc(ent[id].status)}</span>` : "");
  /** The controls that mitigate a threat, each with its status. */
  const ctlCell = (ids) => (ids.length ? ids.map((id) => `<div class="ctl">${ref(id, true)}${ctlStatus(id)}</div>`).join("") : flag("No control"));
  function thRows() {
    const q = thQ.trim().toLowerCase();
    const rows = D.threats.filter((t) => {
      const s = cat(t, "STRIDE"), m = cat(t, "MAESTRO");
      if (thUc && t.uc !== thUc) return false;
      if (thS && !(thS === "-" ? !s.length : s.includes(thS))) return false;
      if (thM && !(thM === "-" ? !m.length : m.includes(thM))) return false;
      if (thMiss === "any" && s.length && m.length) return false;
      if (thMiss === "stride" && s.length) return false;
      if (thMiss === "maestro" && m.length) return false;
      return !q || (t.name + " " + t.id + " " + t.description).toLowerCase().includes(q);
    });
    const name = (t) => String(t.name || t.id).toLowerCase();
    const score = (t) => (threatRisk[t.id] ? threatRisk[t.id].score + 1 : 0);
    const by = {
      risk: (a, b) => score(b) - score(a) || name(a).localeCompare(name(b)),
      name: (a, b) => name(a).localeCompare(name(b)),
      usecase: (a, b) => ucLabel(a.uc).localeCompare(ucLabel(b.uc)) || name(a).localeCompare(name(b)),
      order: () => 0,
    };
    return rows.slice().sort(by[thSort] || by.risk);
  }
  function thTable() {
    const rows = thRows();
    const body = rows.map((t) => {
      const r = threatRisk[t.id], s = catsText(t, "STRIDE"), m = catsText(t, "MAESTRO");
      const aff = [...new Set(t.affects.filter((x) => typeof x === "string").map(canon))];
      return `<tr><td class="tcell"><button class="lnk tname" data-id="${esc(t.id)}">${esc(t.name || t.id)}</button>${t.description ? `<div class="tdesc">${esc(t.description)}</div>` : ""}</td>
 <td>${ucTag(t.uc)}</td><td>${s ? esc(s) : flag("None")}</td><td>${m ? esc(m) : flag("None")}</td>
 <td class="nowrap">${r ? `<button class="lnk" data-id="${esc(r.id)}" title="${esc(nm(r.id))}">${esc(r.lik)}, ${esc(r.imp)}</button>` : '<span class="muted">not rated</span>'}</td>
 <td>${refs(aff, true, true)}</td><td>${ctlCell(t.mitigations)}</td></tr>`;
    }).join("");
    return `<div class="count-l muted">Showing ${rows.length} of ${D.threats.length} threats</div>
 <div class="tscroll"><table class="threats"><thead><tr><th>Threat</th><th>Use case</th><th>STRIDE</th><th>MAESTRO</th><th title="The highest risk that names the threat: likelihood, impact">Risk</th><th>Affects</th><th>Mitigations</th></tr></thead>
 <tbody>${body || '<tr><td colspan="7" class="muted">No threats match the filters.</td></tr>'}</tbody></table></div>`;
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
  const fwItems = (t) => CAT_COLS.map(([k, l]) => [l, catItems(t, k)]).concat([["MITRE ATLAS", atlasItems(t)]]);

  function coverage() {
    const n = D.threats.length;
    const names = CAT_COLS.map((c) => c[1]).concat(["MITRE ATLAS"]);
    const per = D.threats.map(fwItems);
    const none = per.filter((p) => !p.some((x) => x[1].length)).length;
    return `<h3>Threats covered by framework</h3><p class="note-s">${n - none} of ${plural(n, "threat")} name at least one OWASP or MITRE ATLAS item. Each bar counts the threats that name an item from that framework.</p>
 ${soloBars(names.map((f, i) => [f, per.filter((p) => p[i][1].length).length]))}`;
  }
  function weaknesses() {
    const m = new Map();
    D.threats.forEach((t) => [...new Set(t.weaknesses.map(canon))].forEach((w) => m.set(w, (m.get(w) || 0) + 1)));
    if (!m.size) return '<h3>Weaknesses</h3><p class="note-s">No threat names a weakness.</p>';
    const top = [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, 8);
    const without = D.threats.filter((t) => !t.weaknesses.length).length;
    return `<h3>Most frequent weaknesses (CWE)</h3><p class="note-s">Top ${top.length} of ${m.size}, by number of threats that name them. ${without} of ${plural(D.threats.length, "threat")} name no weakness.</p>${soloBars(top.map(([id, v]) => [nm(id), v]))}`;
  }
  function heatmap() {
    const cats = hmTax === "STRIDE" ? strideCats() : maestroCats();
    const rows = new Map();
    D.threats.forEach((t) => catItems(t, "owasp-llm-top10").forEach((it) => { if (!rows.has(it)) rows.set(it, []); rows.get(it).push(t); }));
    const keys = [...rows.keys()].sort();
    const cnt = (ts, c) => ts.filter((t) => (c === null ? !cat(t, hmTax).length : cat(t, hmTax).includes(c))).length;
    const all = [...cats, null];
    const mx = Math.max(1, ...keys.flatMap((k) => all.map((c) => cnt(rows.get(k), c))));
    const colName = (c) => (c === null ? (hmTax === "STRIDE" ? "No STRIDE" : "No layer") : catLabel(hmTax, c));
    const head = all.map((c) => `<th class="h">${esc(colName(c))}</th>`).join("");
    const body = keys.map((k) => `<tr><td>${esc(k)}</td>${all.map((c) => { const v = cnt(rows.get(k), c); return v ? `<td class="h" style="--p:${Math.round(12 + v / mx * 48)}%" data-tip="${esc(k)} · ${esc(colName(c))}: ${plural(v, "threat")}">${v}</td>` : '<td class="h"></td>'; }).join("")}</tr>`).join("");
    const toggle = `<div class="seg-ctl noprint" role="group" aria-label="Columns"><button type="button" data-hmtax="STRIDE" aria-pressed="${hmTax === "STRIDE"}">STRIDE</button><button type="button" data-hmtax="MAESTRO" aria-pressed="${hmTax === "MAESTRO"}">MAESTRO layers</button></div>`;
    return `<div class="sec-h sub-h"><h3>OWASP LLM Top 10 items by ${hmTax === "STRIDE" ? "STRIDE category" : "MAESTRO layer"}</h3>${toggle}</div>
 <p class="note-s">Which kind of threat each OWASP LLM item turns out to be. A threat with several values counts in each.</p>
 ${keys.length ? `<div class="tscroll"><table class="heat"><thead><tr><th>OWASP LLM item</th>${head}</tr></thead><tbody>${body}</tbody></table></div>` : '<p class="muted">No threat names an OWASP LLM Top 10 item.</p>'}`;
  }

  function threatsV() {
    if (!D.threats.length) { $("#main").innerHTML = empty("No threats are loaded. Load a threat-model BOM."); return; }
    const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`;
    const pick = (id, label, cur, opts) => `<label class="field">${esc(label)} <select id="${id}">${opts.map(([v, l]) => opt(v, l, cur)).join("")}</select></label>`;
    const filters = `<div class="toolbar noprint"><input type="search" id="thq" placeholder="Search threats" aria-label="Search threats" value="${esc(thQ)}">
 ${pick("thuc", "Use case", thUc, [["", "All"]].concat(tmUseCases().map((u) => [u.id, u.name])))}
 ${pick("ths", "STRIDE", thS, [["", "All"]].concat(strideCats().map((c) => [c, catLabel("STRIDE", c)]), [["-", "No STRIDE category"]]))}
 ${pick("thm", "MAESTRO", thM, [["", "All"]].concat(maestroCats().map((c) => [c, catLabel("MAESTRO", c)]), [["-", "No MAESTRO layer"]]))}
 ${pick("thmiss", "Tags", thMiss, [["", "All threats"], ["any", "Missing STRIDE or MAESTRO"], ["stride", "Missing STRIDE"], ["maestro", "Missing MAESTRO"]])}
 ${pick("thsort", "Sort", thSort, [["risk", "Highest risk first"], ["name", "Name"], ["usecase", "Use case"], ["order", "BOM order"]])}
 <button type="button" class="btn ghost" id="thclear">Clear</button></div>`;
    $("#main").innerHTML = `<div class="page"><section class="sec"><div class="sec-h"><h2>Threats</h2>${legend(tmUseCases())}</div>${filters}<div id="thtable">${thTable()}</div></section>
 <section class="sec"><div class="sec-h"><h2>Frameworks and weaknesses</h2></div><div class="cols2"><div>${coverage()}</div><div>${weaknesses()}</div></div>${heatmap()}</section></div>`;
    const redraw = () => { $("#thtable").innerHTML = thTable(); };
    $("#thq").oninput = (e) => { thQ = e.target.value; redraw(); };
    [["#thuc", (v) => { thUc = v; }], ["#ths", (v) => { thS = v; }], ["#thm", (v) => { thM = v; }], ["#thmiss", (v) => { thMiss = v; }], ["#thsort", (v) => { thSort = v; }]]
      .forEach(([id, set]) => { $(id).onchange = (e) => { set(e.target.value); redraw(); }; });
    $("#thclear").onclick = () => { resetThreatFilters(); threatsV(); };
  }

  // ------------------------------------------------------------------ architecture
  /** Zones as groups of columns, for the diagram. A zone that holds other zones is a group. */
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
      const walk = (zz) => {
        const own = itemsOf(zz);
        if (own.length || (includeEmpty && !zz.children.length)) cols.push({ id: zz.id, name: zz.name, items: own });
        zz.children.forEach((cid) => { if (zm[cid]) walk(zm[cid]); });
      };
      walk(z);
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

  const shortType = (t) => (t === "machine-learning-model" ? "ML model" : trunc(t, 14));
  /** The use cases whose flows start or end at each item. */
  function nodeUseCases() {
    const m = dict();
    D.flows.forEach((f) => f.usecases.forEach((u) => [canon(f.source), canon(f.destination)].forEach((id) => { (m[id] = m[id] || new Set()).add(u); })));
    return m;
  }
  function arch() {
    const L = layout(false);
    const cols = [];
    const cw = 232, nw = 210, nh = 56, gapIn = 64, gapGrp = 96, x0 = 24, headH = 88, step = 70;
    let x = x0; const gx = [];
    L.groups.forEach((g, gi) => {
      const start = x;
      g.cols.forEach((c, ci) => { cols.push({ x, id: c.id, name: c.name, items: c.items, gi }); x += cw + (ci < g.cols.length - 1 ? gapIn : 0); });
      gx.push({ x0: start - 10, x1: x + 10, g }); x += gapGrp;
    });
    if (!cols.length) { $("#main").innerHTML = empty("There is no architecture to draw. Load a system BOM that has zones, components or flows."); return; }
    // Trust boundaries sit in the gap between two neighbouring groups. Their names and counts go in a band under the zones.
    const byGap = dict();
    L.links.forEach((l) => { if (l.b === l.a + 1) (byGap[l.a] = byGap[l.a] || []).push(l); });
    const rows = Math.max(0, ...Object.values(byGap).map((v) => v.length));
    const W = Math.max(600, x - gapGrp + x0), maxItems = Math.max(1, ...cols.map((c) => c.items.length));
    const zoneBottom = headH + maxItems * step + 30, H = zoneBottom + 10 + (rows ? 12 + rows * 26 : 0);
    const pos = dict(), colOf = dict(), nodeUcs = nodeUseCases();
    cols.forEach((c, ci) => c.items.forEach((id, i) => { colOf[id] = ci; pos[id] = { x: c.x + (cw - nw) / 2, y: headH + i * step }; }));
    const onUc = (id) => !archUc || (nodeUcs[id] && nodeUcs[id].has(archUc));
    /** The one threat-count badge: a black circle with the number, used on boxes, flows and trust boundaries. */
    const badge = (cx, cy, n) => `<circle class="cnt${n ? "" : " zero"}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="10"/><text class="cnt-t${n ? "" : " zero-t"}" x="${cx.toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="middle">${n}</text>`;
    let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="--sw:${W}px" data-w="${W}" data-h="${H}" role="group" aria-label="Architecture diagram"><defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path class="arrow" d="M0 0L10 5L0 10z"/></marker></defs>`;
    gx.forEach((o) => { if (o.g.nested) svg += `<rect class="grp" x="${o.x0}" y="8" width="${o.x1 - o.x0}" height="${zoneBottom}" rx="10"/><text class="grp-t" x="${o.x0 + 12}" y="28">${esc(trunc(o.g.name.toUpperCase(), 40))}</text>`; });
    cols.forEach((c) => {
      const can = c.id && ent[c.id];
      svg += `<g class="node zone-g${can && archSel === c.id ? " sel" : ""}" ${can ? `data-id="${esc(c.id)}" tabindex="0" role="button" data-tip="Zone: ${esc(c.name)}"` : ""} aria-label="Zone ${esc(c.name)}"><rect class="zone" x="${c.x}" y="42" width="${cw}" height="${zoneBottom - 42}" rx="10"/><text class="zone-t" x="${c.x + 12}" y="64">${esc(trunc(c.name.toUpperCase(), 28))}</text></g>`;
    });
    // The dashed line of each trust boundary runs the full height. In the band under the zones, each boundary in the gap
    // has its own row: a count badge on the line, and the boundary's name beside it.
    const gapX = Object.keys(byGap).map((a) => [+a, (gx[a].x1 + gx[+a + 1].x0) / 2]).sort((p, q) => p[1] - q[1]);
    let bnds = "";
    gapX.forEach(([a, bx], gi) => {
      svg += `<line class="bnd" x1="${bx}" y1="12" x2="${bx}" y2="${H - 8}"/>`;
      const room = ((gi + 1 < gapX.length ? gapX[gi + 1][1] : W) - bx - 34) / 6.6;
      byGap[a].forEach((l, i) => {
        const n = nb(l.id, "threat").length, cy = zoneBottom + 22 + i * 26;
        bnds += `<g class="node${archSel === l.id ? " sel" : ""}" data-id="${esc(l.id)}" tabindex="0" role="button" aria-label="Trust boundary ${esc(nm(l.id))}, ${plural(n, "threat")}" data-tip="Trust boundary: ${esc(nm(l.id))} · ${plural(n, "threat")}">${badge(bx, cy, n)}<text class="bnd-l" x="${bx + 16}" y="${cy + 4}">${esc(trunc(nm(l.id), Math.max(8, Math.floor(room))))}</text></g>`;
      });
    });
    // Each count badge goes where it hits no other badge and no box, so lines and other badges never cover a number.
    const placed = [];
    Object.keys(pos).forEach((id) => placed.push([pos[id].x + nw - 20, pos[id].y + 34]));
    const inBox = (px, py) => Object.keys(pos).some((id) => px > pos[id].x - 12 && px < pos[id].x + nw + 12 && py > pos[id].y - 12 && py < pos[id].y + nh + 12);
    const free = (px, py) => !inBox(px, py) && placed.every(([qx, qy]) => Math.hypot(px - qx, py - qy) > 23);
    const used = dict(); let skipped = 0, badges = "";
    D.flows.forEach((f) => {
      const s = canon(f.source), d = canon(f.destination);
      if (!pos[s] || !pos[d] || s === d) { skipped++; return; }
      const n = nT(f.id), key = s + ">" + d; used[key] = (used[key] || 0) + 1;
      const cs = colOf[s], cd = colOf[d], cy = (id) => pos[id].y + nh / 2;
      let x1, y1, x2, y2, c1x, c1y, c2x, c2y;
      if (cs === cd) { x1 = pos[s].x + nw; y1 = cy(s); x2 = pos[d].x + nw; y2 = cy(d); const o = 34 + 12 * (used[key] - 1); c1x = x1 + o; c1y = y1; c2x = x2 + o; c2y = y2; }
      else if (cs < cd) { x1 = pos[s].x + nw; y1 = cy(s); x2 = pos[d].x; y2 = cy(d); const bow = cd - cs > 1 ? -50 * (cd - cs - 1) : 0; c1x = x1 + 60; c1y = y1 + bow; c2x = x2 - 60; c2y = y2 + bow; }
      else { x1 = pos[s].x; y1 = cy(s); x2 = pos[d].x + nw; y2 = cy(d); const bow = cs - cd > 1 ? -50 * (cs - cd - 1) : 0; c1x = x1 - 60; c1y = y1 + bow; c2x = x2 + 60; c2y = y2 + bow; }
      const B = (t) => [(1 - t) ** 3 * x1 + 3 * (1 - t) ** 2 * t * c1x + 3 * (1 - t) * t * t * c2x + t ** 3 * x2, (1 - t) ** 3 * y1 + 3 * (1 - t) ** 2 * t * c1y + 3 * (1 - t) * t * t * c2y + t ** 3 * y2];
      const tries = [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73, 0.2, 0.8];
      const at = tries.map(B).find(([px, py]) => free(px, py)) || B(0.5);
      placed.push(at);
      // One line per use case, side by side, in the use case's colour. A flow in no use case gets one grey line.
      const lanes = f.usecases.length ? f.usecases : [null];
      const len = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
      const tip = `${f.name}: ${nm(s)} → ${nm(d)} · ${plural(n, "threat")}${f.usecases.length ? " · " + ucNames(f).join(", ") : " · in no use case"}`;
      const dim = archUc && !f.usecases.includes(archUc) ? " dim" : "";
      svg += `<g class="flow${dim}">`;
      lanes.forEach((u, i) => {
        const o = (i - (lanes.length - 1) / 2) * 4;
        const P = (px, py) => `${(px + nx * o).toFixed(1)},${(py + ny * o).toFixed(1)}`;
        svg += `<path class="edge${u === null ? "" : " " + ucClass(u)}${archSel === f.id ? " sel" : ""}" data-id="${esc(f.id)}" d="M${P(x1, y1)} C${P(c1x, c1y)} ${P(c2x, c2y)} ${P(x2, y2)}"${i === lanes.length - 1 ? ' marker-end="url(#ar)"' : ""}/>`;
      });
      svg += `<path class="hit" data-id="${esc(f.id)}" data-tip="${esc(tip)}" d="M${x1},${y1} C${c1x},${c1y} ${c2x},${c2y} ${x2},${y2}"/></g>`;
      badges += `<g class="node${archSel === f.id ? " sel" : ""}${dim}" data-id="${esc(f.id)}" tabindex="0" role="button" aria-label="${esc(f.name)}, ${plural(n, "threat")}" data-tip="${esc(tip)}">${badge(at[0], at[1], n)}</g>`;
    });
    Object.keys(pos).forEach((id) => {
      const p = pos[id], n = nT(id), e = ent[id], uses = [...(nodeUcs[id] || [])];
      const dots = uses.map((u, i) => `<circle class="udot ${ucClass(u)}" cx="${p.x + nw - 14 - i * 10}" cy="${p.y + 12}" r="3.5"/>`).join("");
      const tip = `${e.label} · ${plural(n, "threat")}${uses.length ? " · " + uses.map(ucLabel).join(", ") : ""}`;
      svg += `<g class="node${archSel === id ? " sel" : ""}${onUc(id) ? "" : " dim"}" data-id="${esc(id)}" tabindex="0" role="button" aria-label="${esc(e.label)}, ${plural(n, "threat")}" data-tip="${esc(tip)}"><rect class="box" x="${p.x}" y="${p.y}" width="${nw}" height="${nh}" rx="6"/><text class="t1" x="${p.x + 12}" y="${p.y + 24}">${esc(trunc(e.label, 22))}</text><text class="t2" x="${p.x + 12}" y="${p.y + 43}">${esc(shortType(e.type || e.kind))}</text>${dots}${badge(p.x + nw - 20, p.y + 34, n)}</g>`;
    });
    // Badges last, so no line is drawn over a number.
    svg += badges + bnds + "</svg>";
    const ucs = D.usecases.filter((u) => D.flows.some((f) => f.usecases.includes(u.id)));
    const seg = ucs.length ? `<div class="seg-ctl" role="group" aria-label="Highlight a use case"><button type="button" data-archuc="" aria-pressed="${!archUc}">All use cases</button>${ucs.map((u) => `<button type="button" data-archuc="${esc(u.id)}" aria-pressed="${archUc === u.id}">${ucDot(u.id)}${esc(u.name)}</button>`).join("")}</div>` : "";
    const zoomCtl = `<div class="toolbar-r noprint zoom" role="group" aria-label="Diagram size"><button type="button" class="btn ghost" data-archzoom="out" title="Zoom out" aria-label="Zoom out">−</button><button type="button" class="btn ghost" data-archzoom="fit" id="zoomlbl" title="Fit to the width">Fit</button><button type="button" class="btn ghost" data-archzoom="in" title="Zoom in" aria-label="Zoom in">+</button><button type="button" class="btn" data-archfull id="fullbtn"></button></div>`;
    $("#main").innerHTML = `<div class="page"><section class="sec" id="archsec"><div class="sec-h"><h2>Architecture</h2><span class="toolbar-r">${seg}${zoomCtl}</span></div>
 <p class="lead">The system BOM drawn by zone. Each flow has one line per use case, in that use case's colour, and the dots on a box show which use cases reach it. The black circles count the threats on each box, flow and trust boundary. Red dashed lines are trust boundaries, named under the zones. Select an item to see its threats and mitigations below the diagram. Use <b>Full view</b> to fill the window, with the diagram at the top and the details under it, or <b>+</b> and <b>−</b> to zoom.${skipped ? ` ${plural(skipped, "flow")} not drawn because an end is not placed in a zone.` : ""}</p>
 <div id="svgwrap">${svg}</div></section><section class="sec" id="archinfo">${archInfo()}</section></div>`;
    applyZoom();
  }

  const flowBtn = (f) => `<button class="lnk" data-id="${esc(f.id)}" title="${esc(f.description || f.name)}">${esc(f.name)}</button><div class="muted small">${esc(nm(canon(f.source)))} → ${esc(nm(canon(f.destination)))}</div>`;
  /**
   * A table with one row per threat: item | threat | mitigation. rows: [{cell, threats}].
   * The item cell spans the rows of its threats. An item with no threat gets one row that says so.
   */
  function triTable(title, itemHead, rows) {
    const n = rows.reduce((s, r) => s + r.threats.length, 0);
    const thCell = (id) => `${ref(id, true)}${ent[id] ? `<div class="muted small">${esc([catsText(ent[id], "STRIDE"), catsText(ent[id], "MAESTRO")].filter(Boolean).join(" · "))}</div>` : ""}`;
    const body = rows.map((r) => {
      if (!r.threats.length) return `<tr><td class="k">${r.cell}</td><td colspan="2" class="muted">No threats in the loaded BOMs.</td></tr>`;
      return r.threats.map((id, i) => `<tr>${i ? "" : `<td class="k" rowspan="${r.threats.length}">${r.cell}</td>`}<td>${thCell(id)}</td><td>${ctlCell(ent[id] ? ent[id].mitigations : [])}</td></tr>`).join("");
    }).join("");
    return `<h3>${esc(title)} (${rows.length} ${rows.length === 1 ? "item" : "items"}, ${n} ${n === 1 ? "threat" : "threats"})</h3>
 ${rows.length ? `<div class="tscroll"><table class="tri"><thead><tr><th>${esc(itemHead)}</th><th>Threat</th><th>Mitigation</th></tr></thead><tbody>${body}</tbody></table></div>` : '<p class="muted">none</p>'}`;
  }
  /** Controls that the BOMs apply to these items but that mitigate none of the threats in the tables above. */
  function otherCtls(ids, threats) {
    const named = new Set(threats.flatMap((t) => (ent[t] ? ent[t].mitigations : [])));
    const list = [...new Set(ids.flatMap((i) => nb(i, "control")))].filter((id) => !named.has(id));
    return list.length ? `<h3>Other controls that apply here (${list.length})</h3><p class="note-s">These controls name the item in appliesTo, but mitigate none of the threats above.</p>${list.map((id) => `<div class="ctl">${ref(id)}${ctlStatus(id)}</div>`).join("")}` : "";
  }
  /** The zone an item sits in, and whether a zone is inside another. */
  const zoneOfItem = (id) => { const c = canon(id); return (ent[c] && ent[c].zone) || (ent[id] && ent[id].zone) || ""; };
  function within(z, top) {
    const parent = dict(); D.zones.forEach((x) => x.children.forEach((ch) => { parent[ch] = x.id; }));
    for (let g = 0; z && g < 20; g++) { if (z === top) return true; z = parent[z]; }
    return false;
  }
  /** Flows with one end on each side of a trust boundary. */
  function crossing(b) {
    const [za, zb] = b.zones;
    if (!za || !zb) return [];
    return D.flows.filter((f) => { const s = zoneOfItem(f.source), d = zoneOfItem(f.destination); return (within(s, za) && within(d, zb)) || (within(s, zb) && within(d, za)); });
  }
  function archInfo() {
    if (!archSel || !ent[archSel]) return '<div class="empty-s">Select a box, a flow, a zone or a trust boundary in the diagram. Its threats and their mitigations show here.</div>';
    const e = ent[archSel], c = canon(archSel);
    const head = (extra) => `<div class="kind">${esc(KIND1[e.kind])}${e.type ? ` · ${esc(e.type)}` : ""}${extra || ""}</div><h2>${esc(e.label)}</h2>`;
    const flowsOf = (ids) => D.flows.filter((f) => ids.includes(canon(f.source)) || ids.includes(canon(f.destination)));
    const flowCell = (f) => `${flowBtn(f)}${f.usecases.length ? `<div class="small">${f.usecases.map(ucTag).join(" ")}</div>` : ""}`;
    const compRows = (ids) => ids.map((id) => ({ cell: ref(id), threats: nb(id, "threat") }));
    const flowRows = (fl) => fl.map((f) => ({ cell: flowCell(f), threats: nb(f.id, "threat") }));
    const allThreats = (rows) => rows.flatMap((r) => r.threats);
    if (e.kind === "component" || e.kind === "actor") {
      const z = e.zone && ent[e.zone] ? e.zone : "";
      const cr = compRows([c]), fr = flowRows(flowsOf([c]));
      return head() + `${z ? `<div class="muted small">Zone: ${ref(z)}</div>` : ""}${e.description ? `<p class="lead">${esc(e.description)}</p>` : '<p class="muted">The system BOM gives no description.</p>'}
 ${triTable("Component threats and mitigations", "Component", cr)}${triTable("Flows in or out, their threats and mitigations", "Flow", fr)}${otherCtls([c], allThreats(cr))}`;
    }
    if (e.kind === "flow") {
      const fr = flowRows([e]), ends = [...new Set([canon(e.source), canon(e.destination)])].filter((x) => ent[x]), cr = compRows(ends);
      const extra = `${e.seq !== null && e.seq !== undefined ? ` · step ${esc(e.seq)}` : ""}${e.sync === true ? " · synchronous" : e.sync === false ? " · asynchronous" : ""}`;
      return head(extra) + `<p>${ref(canon(e.source))} → ${ref(canon(e.destination))}</p>${e.description ? `<p class="lead">${esc(e.description)}</p>` : ""}<div class="small">Use cases: ${e.usecases.map(ucTag).join(" ") || '<span class="muted">none named</span>'}</div>
 ${triTable("Flow threats and mitigations", "Flow", fr)}${triTable("Components at each end, their threats and mitigations", "Component", cr)}${otherCtls([c], allThreats(fr))}`;
    }
    if (e.kind === "zone") {
      const z = D.zones.find((x) => x.id === archSel) || { members: [], children: [] };
      const mem = [...new Set(z.members.map(canon))].filter((x) => ent[x]);
      const fl = flowsOf(mem), cr = compRows(mem), fr = flowRows(fl);
      return head() + `${z.children.length ? `<div class="small">Zones within: ${refs(z.children)}</div>` : ""}
 ${triTable("Components in this zone, their threats and mitigations", "Component", cr)}${triTable("Flows in or out, their threats and mitigations", "Flow", fr)}${otherCtls(mem.concat(fl.map((f) => f.id)), allThreats(cr).concat(allThreats(fr)))}`;
    }
    if (e.kind === "boundary") {
      const b = D.boundaries.find((x) => x.id === archSel) || { zones: [] };
      const br = [{ cell: ref(c), threats: nb(c, "threat") }], xr = flowRows(crossing(b));
      return head() + `<div class="small">Separates: ${refs(nb(c, "zone"))}</div>${triTable("Trust boundary threats and mitigations", "Trust boundary", br)}${triTable("Flows that cross this boundary", "Flow", xr)}${otherCtls([c], allThreats(br))}`;
    }
    return head();
  }
  function archPick(id) {
    if (!ent[id]) return;
    archSel = id;
    const info = $("#archinfo");
    info.innerHTML = archInfo();
    if (archFull) info.scrollTop = 0;
    refresh();
  }
  /** Show the diagram at the chosen zoom. "fit" scales it to the width it has; a number scales its natural size. */
  function applyZoom() {
    const w = $("#svgwrap");
    if (!w || !w.dataset) return;
    w.dataset.zoom = archZoom === "fit" ? "fit" : "z";
    if (w.style && w.style.setProperty) w.style.setProperty("--z", archZoom === "fit" ? 1 : archZoom);
    const l = $("#zoomlbl"); if (l) l.textContent = archZoom === "fit" ? "Fit" : Math.round(archZoom * 100) + "%";
    const f = $("#fullbtn"); if (f) f.textContent = archFull ? "Exit full view" : "⤢ Full view";
  }
  /** The scale the diagram is drawn at now, also when it is fitted to the width. */
  function currentScale() {
    const svg = document.querySelector("#svgwrap svg");
    if (!svg || !svg.getBoundingClientRect) return 1;
    return svg.getBoundingClientRect().width / (+svg.dataset.w || 1);
  }
  function zoomBy(how) {
    if (how === "fit") archZoom = "fit";
    else archZoom = Math.min(3, Math.max(0.3, Math.round(currentScale() * (how === "in" ? 1.25 : 0.8) * 100) / 100));
    applyZoom();
  }
  /** The full view: the diagram fills the window under the header, and the details sit beside it. */
  function setFull(on) {
    archFull = !!on;
    if (document.body && document.body.classList) document.body.classList[archFull ? "add" : "remove"]("arch-full");
    applyZoom();
  }

  // ------------------------------------------------------------------ data checks
  function checks() {
    const L = []; const add = (group, title, ids, of, note) => L.push({ group, title, ids, of, note });
    const F = "Loaded files", R = "References and IDs", T = "Threat model", A = "Architecture", C = "Controls and risks";
    // The model's notes about the loaded set. The note about one ID with different content is the control-ID check below.
    add(F, "Problems with how the loaded files fit together", (D.notes || []).filter((n) => !/^The same ID is used/.test(n)), null, "For example, a missing system BOM, or a threat-model BOM made from a different system BOM.");
    const un = new Set(); const chk = (l) => (l || []).forEach((x) => { if (typeof x === "string" && !ent[canon(x)]) un.add(x); });
    D.threats.forEach((t) => { chk(t.affects); chk(t.mitigations); chk(t.weaknesses); chk(t.patterns); });
    D.controls.forEach((c) => { chk(c.appliesTo); chk(c.satisfies); });
    D.risks.forEach((r) => { chk(r.affects); chk(r.relatedThreats); chk(r.damage); chk(r.responseControls); });
    D.scenarios.forEach((x) => { chk(x.threats); chk(x.affects); chk(x.damage); });
    D.flows.forEach((f) => chk([f.source, f.destination]));
    add(R, "References to items that are not in the loaded BOMs", [...un], null, "Each one is a link that could not be followed.");
    add(R, "refIds declared more than once in the same file", (D.dupes || []).map((d) => d.file + ": " + d.id), null, "validate_bom.py reports these as errors. The viewer uses the first one.");
    const g = dict(); D.controls.forEach((c) => { (g[oid(c.id)] = g[oid(c.id)] || []).push(c.id); });
    add(R, "Control IDs used in more than one threat-model BOM with different content", Object.values(g).filter((v) => v.length > 1).flat(), null, "Shown as separate controls, so the totals do not collapse them.");
    add(T, "Threats with no STRIDE category", D.threats.filter((t) => !cat(t, "STRIDE").length).map((t) => t.id), D.threats.length);
    add(T, "Threats with no MAESTRO layer", D.threats.filter((t) => !cat(t, "MAESTRO").length).map((t) => t.id), D.threats.length);
    add(T, "Threats with no control", D.threats.filter((t) => !t.mitigations.length).map((t) => t.id), D.threats.length);
    add(T, "Threats not named by any risk", D.threats.filter((t) => !riskThreats.has(t.id)).map((t) => t.id), D.threats.length, "These have no risk rating in the BOMs.");
    add(A, "Components and actors with no threat", entities.filter((i) => !nT(i)), entities.length);
    add(A, "Flows with no threat", D.flows.filter((f) => !nT(f.id)).map((f) => f.id), D.flows.length);
    add(A, "Trust boundaries with no threat", D.boundaries.filter((x) => !nb(x.id, "threat").length).map((x) => x.id), D.boundaries.length);
    add(A, "Zones with no items assigned", D.zones.filter((z) => !z.members.length && !z.children.length).map((z) => z.id), D.zones.length);
    add(C, "Controls that mitigate no threat", D.controls.filter((c) => !D.threats.some((t) => t.mitigations.includes(c.id))).map((c) => c.id), D.controls.length);
    add(C, "Controls not marked implemented", D.controls.filter((c) => c.status !== "implemented").map((c) => c.id), D.controls.length, 'No control in the BOMs is marked "implemented", so none shows as in place.');
    add(C, "Standard requirements with no control", D.requirements.filter((r) => !nb(r.id, "control").length).map((r) => r.id), D.requirements.length);
    add(C, "Risks with no residual rating", D.risks.filter((r) => !r.residual).map((r) => r.id), D.risks.length, "Only the inherent rating is given, so the effect of controls cannot be shown.");
    return L;
  }
  function checksV() {
    const L = checks(), open = L.filter((x) => x.ids.length).length;
    const row = (x) => `<tr><td class="nowrap">${x.ids.length ? flag("Look") : '<span class="muted">✓ Clear</span>'}</td><td>${esc(x.title)}${x.note && x.ids.length ? `<div class="sub">${esc(x.note)}</div>` : ""}</td>
 <td class="n">${x.ids.length}${x.of ? `<span class="muted"> of ${x.of}</span>` : ""}</td><td>${x.ids.length ? `<details><summary>Show ${x.ids.length}</summary>${refs(x.ids, true, true)}</details>` : ""}</td></tr>`;
    const groups = [...new Set(L.map((x) => x.group))];
    $("#main").innerHTML = `<div class="page"><section class="sec"><div class="sec-h"><h2>Data checks</h2><span class="muted">${open} of ${L.length} checks have findings</span></div>
 <p class="lead">These checks run on the loaded BOMs. A finding describes the BOM data, not the system: the BOMs may be incomplete, or the gap may be intended. The viewer does not check the BOMs against the CycloneDX schema yet. To do that, run <span class="mono">validate_bom.py</span> from the cyclonedx skill.</p>
 <div class="tscroll fit"><table class="checks"><thead><tr><th>Status</th><th>Check</th><th class="n">Found</th><th>Items</th></tr></thead>
 <tbody>${groups.map((gr) => `<tr class="grp-r"><th colspan="4">${esc(gr)}</th></tr>${L.filter((x) => x.group === gr).map(row).join("")}`).join("")}</tbody></table></div></section></div>`;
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
  /** A CSV cell. A cell that starts with = + - @ is written with a leading quote so a spreadsheet does not run it as a formula. */
  const csvCell = (v) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  function catLicences() {
    const used = Object.keys(CATS).filter((k) => D.threats.some((t) => (k === "mitre-atlas" ? atlasItems(t) : catItems(t, k)).length));
    if (!used.length) return "";
    return `<section class="sec"><div class="sec-h"><h2>Catalogues used</h2></div><p class="lead">Only IDs, titles and links are copied from these lists. Each licence must stay with any copy.</p>
 <dl class="facts wide">${used.map((k) => `<dt>${esc(CATS[k].name)}</dt><dd>Edition ${esc(CATS[k].edition)}. Source: ${esc(CATS[k].source)}<div class="muted small">${esc(CATS[k].licence)}</div></dd>`).join("")}</dl></section>`;
  }
  function exportV() {
    const rows = trace();
    if (!rows.length) { $("#main").innerHTML = empty("There are no threats to export. Load a threat-model BOM."); return; }
    const cols = Object.keys(rows[0]);
    $("#main").innerHTML = `<div class="page"><section class="sec"><div class="sec-h"><h2>Export</h2><span class="toolbar-r noprint"><button type="button" class="btn primary" id="csv">Download CSV (${rows.length} rows)</button><button type="button" class="btn" id="prt">Print</button></span></div>
 <p class="lead">One row per threat, joined across all data sets: affected items, weaknesses, controls, the standard requirements those controls satisfy, and the risks. OWASP and MITRE ATLAS items are named from the catalogues in the repo's reference list. ${cols.length} columns: scroll sideways to see them all.</p>
 <div class="tscroll"><table class="ex"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td>${esc(r[c]) || '<span class="muted">-</span>'}</td>`).join("")}</tr>`).join("")}</tbody></table></div></section>${catLicences()}</div>`;
    $("#prt").onclick = () => window.print();
    $("#csv").onclick = () => {
      const csv = [cols.map(csvCell).join(",")].concat(rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))).join("\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "threat-traceability.csv"; a.click();
    };
  }

  const VIEWS = { overview, threats: threatsV, arch, checks: checksV, exportV };

  // ------------------------------------------------------------------ wiring
  /** On the Architecture page an architecture item shows under the diagram. Any other item opens the details drawer. */
  function pickItem(id) {
    if (tab === "arch" && ent[id] && ARCH_KINDS.includes(ent[id].kind)) return archPick(id);
    return open(id);
  }
  function start() {
    document.addEventListener("click", (e) => {
      if (!D || !e.target.closest) return;
      const hit = (s) => e.target.closest(s);
      let x;
      if ((x = hit("[data-tab]"))) return show(x.dataset.tab);
      if ((x = hit("[data-thmiss]"))) { resetThreatFilters(); thMiss = x.dataset.thmiss; return show("threats"); }
      if ((x = hit("[data-thjump]"))) {
        const v = x.dataset.thjump, i = v.indexOf("|"), key = v.slice(i + 1);
        resetThreatFilters(); if (v.slice(0, i) === "STRIDE") thS = key; else thM = key;
        return show("threats");
      }
      if ((x = hit("[data-hmtax]"))) { hmTax = x.dataset.hmtax; return threatsV(); }
      if ((x = hit("[data-archuc]"))) { archUc = x.dataset.archuc; return arch(); }
      if ((x = hit("[data-archzoom]"))) return zoomBy(x.dataset.archzoom);
      if ((x = hit("[data-archfull]"))) { setFull(!archFull); return arch(); }
      if ((x = hit("[data-id]")) && x.closest("#main, #detail")) return pickItem(x.dataset.id);
    });
    document.addEventListener("keydown", (e) => {
      if (!D) return;
      if (e.key === "Escape" && editing) return stopEdit();
      if (e.key === "Escape" && sel) return closeDetail();
      if (e.key === "Escape" && archFull) { setFull(false); return arch(); }
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target.closest && e.target.closest("form")) return;
      const d = e.target.closest && e.target.closest("g[data-id]");
      if (d) { e.preventDefault(); pickItem(d.dataset.id); }
    });
    // One tooltip for every element with data-tip. The text is set with textContent, never as HTML.
    document.addEventListener("mouseover", (e) => {
      const tip = document.getElementById("tip");
      if (!tip) return;
      const t = e.target.closest && e.target.closest("[data-tip]");
      if (!t) { tip.hidden = true; return; }
      tip.textContent = t.getAttribute("data-tip");
      tip.hidden = false;
    });
    document.addEventListener("mousemove", (e) => {
      const tip = document.getElementById("tip");
      if (!tip || tip.hidden) return;
      tip.style.left = Math.max(8, Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8)) + "px";
      tip.style.top = (e.clientY + 18 + tip.offsetHeight > window.innerHeight ? e.clientY - tip.offsetHeight - 10 : e.clientY + 18) + "px";
    });
  }

  return { start, setData, clear, setEditor: (api) => { editor = api; },
    _test: { checks: () => checks(), layout: (b) => layout(b), archInfo: (id) => { archSel = id; return archInfo(); }, views: VIEWS,
      detail: (id) => { open(id); return $("#detail").innerHTML; }, editLocation: (id) => locate(ent[id]) } };
})();

if (typeof module !== "undefined" && module.exports) module.exports = BomViews;
