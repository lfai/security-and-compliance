// BOM model for BOM viewer v2.
//
// build(files) takes the loaded BOMs, [{name, doc}], and returns {data, notes}.
// `data` is the object that every v2 view reads: the architecture from the
// system BOM (zones, boundaries, actors, components, flows, use cases) and the
// threats, controls, risks, scenarios, standards and review notes from the
// threat-model BOMs (TM-BOMs). `notes` are plain-language warnings about the
// loaded set, such as a missing system BOM.
//
// It reads the BOMs only. It does not change them and does not validate them
// against the schema. Missing sections count as empty, so a partial BOM still
// loads. Which file is a system BOM and which is a TM-BOM comes from
// BomAnalysis.docRole() in analysis.js, the same rule v1 uses.
"use strict";

const BomModel = (function () {
  const asList = (x) => (Array.isArray(x) ? x : []);
  const isDict = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
  const text = (x) => (typeof x === "string" ? x : "");
  const dict = () => Object.create(null); // ids come from the BOM, so "__proto__" must be a plain key
  const IMPACT_ORDER = ["negligible", "low", "moderate", "major", "catastrophic"]; // CycloneDX 2.0 impact levels
  const sec = (doc, key) => (isDict(doc[key]) ? doc[key] : {});

  const level = (x) => (isDict(x) && typeof x.level === "string" ? x.level : "");
  const afterColon = (id) => { const s = text(id); const i = s.indexOf(":"); return i < 0 ? s : s.slice(i + 1); };
  const plain = (id) => afterColon(id).replace(/-/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase());
  const nice = (id) => plain(id).replace(/\bAi\b/g, "AI").replace(/\bEhr\b/g, "EHR");

  /** JSON text with sorted keys, to compare two objects regardless of key order. */
  function stable(x) {
    if (Array.isArray(x)) return "[" + x.map(stable).join(",") + "]";
    if (isDict(x)) return "{" + Object.keys(x).sort().map((k) => JSON.stringify(k) + ":" + stable(x[k])).join(",") + "}";
    return JSON.stringify(x);
  }
  function uniqueBy(list, key) {
    const seen = new Set(), out = [];
    for (const x of list) {
      const k = key(x);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(x);
    }
    return out;
  }
  /** A copy of `node` with every string that is a key of `map` replaced by its value. */
  function rename(node, map) {
    if (typeof node === "string") return map.has(node) ? map.get(node) : node;
    if (Array.isArray(node)) return node.map((x) => rename(x, map));
    if (isDict(node)) {
      const o = dict();
      for (const k of Object.keys(node)) o[k] = rename(node[k], map);
      return o;
    }
    return node;
  }

  /** The objects of a TM-BOM that have their own refId and can clash with another TM-BOM's. */
  function ownObjects(doc) {
    const th = sec(doc, "threats"), rk = sec(doc, "risks");
    return [].concat(asList(doc.controls), asList(th.threats), asList(th.threatScenarios), asList(rk.risks), asList(rk.damageScenarios))
      .filter((x) => isDict(x) && text(x.refId));
  }

  function useCaseId(f) {
    const u = BomAnalysis.useCaseOf(f.doc);
    return typeof u === "string" && u ? u : "file:" + f.name.replace(/\.json$/i, "");
  }

  function build(files) {
    const notes = [];
    const sysFiles = files.filter((f) => BomAnalysis.docRole(f.doc) === "system");
    let tmFiles = files.filter((f) => BomAnalysis.docRole(f.doc) !== "system");

    // ---- which system BOM, and does each TM-BOM belong to it
    if (sysFiles.length > 1) notes.push("More than one system BOM is loaded. The architecture comes from " + sysFiles[0].name + ".");
    if (!sysFiles.length && tmFiles.length) notes.push("No system BOM is loaded. The architecture is taken from the threat-model BOMs, which each carry the part of the system they cover.");
    const serial = sysFiles.length ? text(sysFiles[0].doc.serialNumber) : "";
    for (const f of tmFiles) {
      for (const p of asList(sec(f.doc, "metadata").properties)) {
        if (!isDict(p) || p.name !== "lfai:threat-model:system-bom") continue;
        const m = /^urn:cdx:([^/]+)/.exec(text(p.value));
        if (m && sysFiles.length && !serial.endsWith(m[1])) notes.push(f.name + " was made from a different system BOM than the one loaded (" + m[1] + ").");
        else if (m && !sysFiles.length) notes.push(f.name + " was made from the system BOM " + m[1] + ", which is not loaded.");
      }
    }

    // ---- architecture
    const arch = sysFiles.length ? [sysFiles[0]] : tmFiles;
    const bps = arch.flatMap((f) => asList(f.doc.blueprints)).filter(isDict);
    const collect = (key) => uniqueBy(bps.flatMap((b) => asList(b[key])).filter((x) => isDict(x) && text(x.refId)), (x) => x.refId);
    const zonesRaw = collect("zones"), actorsRaw = collect("actors"), flowsRaw = collect("flows"), boundsRaw = collect("boundaries");
    const zoneIds = new Set(zonesRaw.map((z) => z.refId));
    const aggregates = dict(), realizes = dict(), zoneOf = dict();
    for (const r of bps.flatMap((b) => asList(b.relationships))) {
      if (!isDict(r) || !text(r.ref)) continue;
      for (const m of asList(r.aggregates)) {
        if (typeof m !== "string") continue;
        (aggregates[r.ref] = aggregates[r.ref] || []).push(m);
        if (!zoneIds.has(m)) zoneOf[m] = r.ref;
      }
      for (const x of asList(r.realizes)) if (typeof x === "string") realizes[x] = r.ref;
    }
    const flowUseCases = dict();
    for (const u of bps.flatMap((b) => asList(b.useCases))) {
      if (!isDict(u)) continue;
      for (const fl of asList(u.flows)) (flowUseCases[fl] = flowUseCases[fl] || []).push(u.ref);
    }
    const defsOf = (f) => sec(f.doc, "definitions");
    const components = uniqueBy(arch.flatMap((f) => asList(defsOf(f).components)).filter((x) => isDict(x) && text(x.refId)), (x) => x.refId);
    const useCases = uniqueBy(arch.flatMap((f) => asList(defsOf(f).useCases)).filter((x) => isDict(x) && text(x.refId)), (x) => x.refId);

    const data = {
      title: text(bps[0] && bps[0].name) || "Loaded BOMs",
      sources: [],
      zones: zonesRaw.map((z) => ({
        id: z.refId, name: text(z.name) || afterColon(z.refId), type: text(z.type),
        members: (aggregates[z.refId] || []).filter((m) => !zoneIds.has(m)).concat(actorsRaw.filter((a) => a.zone === z.refId).map((a) => a.refId)),
        children: (aggregates[z.refId] || []).filter((m) => zoneIds.has(m)),
      })),
      boundaries: boundsRaw.map((b) => ({ id: b.refId, name: text(b.name) || afterColon(b.refId), zones: asList(b.zones) })),
      components: components.map((c) => ({ id: c.refId, name: text(c.name) || afterColon(c.refId), type: text(c.type), description: text(c.description), zone: zoneOf[c.refId] || "" })),
      actors: actorsRaw.map((a) => {
        const party = isDict(a.party) ? a.party : {};
        const role = isDict(asList(party.roles)[0]) ? asList(party.roles)[0] : {};
        const persona = isDict(party.persona) ? party.persona : {};
        return { id: a.refId, name: nice(a.refId), zone: text(a.zone), description: text(role.description) || text(persona.description) };
      }),
      flows: flowsRaw.map((f) => ({
        id: f.refId, name: text(f.name) || afterColon(f.refId), source: text(f.source), destination: text(f.destination),
        seq: f.sequence === undefined ? null : f.sequence, sync: f.synchronous === undefined ? null : f.synchronous,
        description: text(f.description), usecases: flowUseCases[f.refId] || [],
      })),
      usecases: useCases.map((u) => ({
        id: u.refId, name: text(u.name) || afterColon(u.refId), description: text(u.description),
        steps: asList(u.mainFlow), exceptions: asList(u.exceptions), success: asList(u.successCriteria), pre: asList(u.preconditions),
      })),
      realizes,
    };

    // ---- threat models. Two TM-BOMs can use one ID for different things (for example a control
    // both of them define in their own way). Keep both, and add the use case to the ID in each.
    // An ID clashes when its content differs between TM-BOMs. An item that points at a clashing ID
    // then differs too once the IDs are renamed (a threat with the same words that names a different
    // control is not the same threat), so repeat until no new ID clashes.
    const suffixOf = (f) => "@" + afterColon(useCaseId(f));
    const renamed = (ids) => tmFiles.map((f) => {
      const map = new Map([...ids].map((id) => [id, id + suffixOf(f)]));
      return map.size ? rename(f.doc, map) : f.doc;
    });
    const clashIds = new Set();
    for (let round = 0; round < 10; round++) {
      const seen = new Map();
      for (const d of renamed(clashIds)) for (const o of ownObjects(d)) {
        if (!seen.has(o.refId)) seen.set(o.refId, new Set());
        seen.get(o.refId).add(stable(o));
      }
      const more = [...seen].filter(([, v]) => v.size > 1).map(([k]) => k);
      if (!more.length) break;
      more.forEach((id) => clashIds.add(id));
    }
    const clash = [...clashIds];
    if (clash.length) notes.push("The same ID is used for different content in more than one threat-model BOM: " + clash.join(", ") + ". They are shown as separate items, with the use case added to the ID.");
    const renamedDocs = renamed(clashIds);
    const tm = tmFiles.map((f, i) => ({ doc: renamedDocs[i], uc: useCaseId(f), name: f.name }));

    const weak = new Map(), reqs = new Map(), stds = new Map(), parties = new Map(), patterns = new Map();
    const out = { threats: [], controls: [], risks: [], scenarios: [], damage: [], annotations: [] };
    for (const t of tm) {
      const d = t.doc, defs = sec(d, "definitions"), th = sec(d, "threats"), rk = sec(d, "risks");
      for (const w of asList(defs.weaknesses)) {
        if (!isDict(w) || !text(w.refId)) continue;
        const idf = asList(w.identifiers).find((i) => isDict(i) && i.scheme === "cwe");
        weak.set(w.refId, { id: w.refId, name: text(w.name), cwe: idf ? text(idf.value) : "" });
      }
      for (const s of asList(defs.standards)) {
        if (!isDict(s) || !text(s.refId)) continue;
        stds.set(s.refId, text(s.name) || afterColon(s.refId));
        for (const r of asList(s.requirements)) {
          if (isDict(r) && text(r.refId)) reqs.set(r.refId, { id: r.refId, identifier: text(r.identifier), title: text(r.title), standard: s.refId });
        }
      }
      for (const p of asList(defs.parties)) if (isDict(p) && text(p.refId)) parties.set(p.refId, plain(p.refId));
      for (const ap of asList(th.attackPatterns)) if (isDict(ap) && text(ap.refId)) patterns.set(ap.refId, { id: ap.refId, name: text(ap.name), capec: ap.capecId === undefined ? null : ap.capecId });

      for (const x of asList(th.threats)) {
        if (!isDict(x) || !text(x.refId)) continue;
        const prop = (n) => asList(x.properties).filter((p) => isDict(p) && p.name === n).map((p) => p.value);
        out.threats.push({
          id: x.refId, uc: t.uc, name: text(x.name), description: text(x.description), origin: text(x.origin), source: text(x.source),
          categories: asList(x.categories).filter((c) => isDict(c) && text(c.taxonomy) && text(c.category)),
          weaknesses: asList(x.weaknesses).filter(isDict).map((w) => w.ref).filter((r) => typeof r === "string"),
          patterns: asList(x.attackPatterns), affects: asList(x.affects), mitigations: asList(x.mitigations),
          cves: [...new Set((JSON.stringify(x).match(/CVE-\d{4}-\d{4,}/gi) || []).map((c) => c.toUpperCase()))], technique: prop("lfai:technique"), catalogue: prop("lfai:catalogue-item"), nistSource: prop("lfai:nist-800-30:threat-source"), nistEvent: prop("lfai:nist-800-30:threat-event"),
        });
      }
      for (const c of asList(d.controls)) {
        if (!isDict(c) || !text(c.refId)) continue;
        const tier = asList(c.properties).find((p) => isDict(p) && p.name === "lfai:control-tier");
        out.controls.push({
          id: c.refId, uc: t.uc, name: text(c.name), description: text(c.description), category: text(c.category), status: text(c.status),
          appliesTo: asList(c.appliesTo), satisfies: asList(c.satisfies), tier: tier ? tier.value : "",
        });
      }
      for (const r of asList(rk.risks)) {
        if (!isDict(r) || !text(r.refId)) continue;
        const ir = isDict(r.inherentRisk) ? r.inherentRisk : {};
        const imp = asList(ir.impacts).map(level);
        let top = "", best = -2;
        for (const l of imp) { const i = IMPACT_ORDER.indexOf(l); if (i > best) { best = i; top = l; } }
        const resp = isDict(asList(r.responses)[0]) ? asList(r.responses)[0] : {};
        out.risks.push({
          id: r.refId, uc: t.uc, name: text(r.name), statement: text(r.statement), affects: asList(r.affects), relatedThreats: asList(r.relatedThreats),
          damage: asList(r.relatedDamageScenarios), likelihood: level(ir.likelihood), impact: top, residual: "residualRisk" in r,
          rationale: text(ir.rationale), status: text(r.status), strategy: text(resp.strategy), responseControls: asList(resp.controls),
        });
      }
      for (const s of asList(th.threatScenarios)) {
        if (!isDict(s) || !text(s.refId)) continue;
        const av = isDict(s.attackVector) ? s.attackVector : {};
        const lk = isDict(s.likelihood) ? s.likelihood : {};
        out.scenarios.push({
          id: s.refId, uc: t.uc, name: text(s.name), description: text(s.description), threats: asList(s.threats), actor: text(s.actor),
          motivation: asList(s.motivation), intent: text(s.intent), access: text(s.accessLevel), vector: text(av.type),
          likelihood: level(lk), rationale: text(lk.rationale), affects: asList(s.affects), damage: asList(s.damageScenarios),
        });
      }
      for (const x of asList(rk.damageScenarios)) {
        if (!isDict(x) || !text(x.refId)) continue;
        out.damage.push({
          id: x.refId, uc: t.uc, name: text(x.name), affects: asList(x.affects),
          impacts: asList(x.impacts).filter(isDict).map((i) => ({ level: level(i), categories: asList(i.categories), attrs: asList(i.riskAttributes), description: text(i.description) })),
        });
      }
      for (const a of asList(d.annotations)) if (isDict(a)) out.annotations.push({ uc: t.uc, subjects: asList(a.subjects), text: text(a.text) });
    }
    for (const k of ["threats", "controls", "risks", "scenarios", "damage"]) data[k] = uniqueBy(out[k], (x) => x.id);
    data.weaknesses = [...weak.values()];
    data.requirements = [...reqs.values()];
    data.standards = [...stds].map(([id, name]) => ({ id, name }));
    data.parties = [...parties].map(([id, name]) => ({ id, name }));
    data.patterns = [...patterns.values()];
    data.annotations = out.annotations;

    // refIds declared more than once in one file. JSON Schema cannot catch these; validate_bom.py reports them as errors.
    data.dupes = [];
    for (const f of files) {
      const seen = new Map();
      const walk = (n, depth) => {
        if (depth > 60) return;
        if (Array.isArray(n)) { n.forEach((x) => walk(x, depth + 1)); return; }
        if (!isDict(n)) return;
        if (typeof n.refId === "string" && n.refId) seen.set(n.refId, (seen.get(n.refId) || 0) + 1);
        for (const k of Object.keys(n)) walk(n[k], depth + 1);
      };
      walk(f.doc, 0);
      for (const [id, n] of seen) if (n > 1) data.dupes.push({ file: f.name, id, count: n });
    }

    const stamp = (f) => text(sec(f.doc, "metadata").timestamp);
    data.sources = sysFiles.slice(0, 1).map((f) => ({ file: f.name, role: "System BOM", time: stamp(f) }))
      .concat(sysFiles.slice(1).map((f) => ({ file: f.name, role: "System BOM (not used)", time: stamp(f) })))
      .concat(tmFiles.map((f) => ({ file: f.name, role: "Threat-model BOM", usecase: useCaseId(f), time: stamp(f) })));
    return { data, notes };
  }

  return { build };
})();

if (typeof module !== "undefined" && module.exports) module.exports = BomModel;
