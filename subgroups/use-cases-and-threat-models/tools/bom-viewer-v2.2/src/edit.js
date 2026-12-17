// Editing threat-model BOMs (TM-BOMs) in BOM viewer v2.2: the first step of requirement U4.
//
// The functions here work on one parsed TM-BOM. They read the current values of a threat,
// a control or a risk, check new values against the CycloneDX 2.0 rules for those fields,
// write only the fields that changed, and turn the BOM back into text in the layout of the
// original file. They do not change the system BOM, and they do not run the full schema:
// run validate_bom.py on the saved file for that.
//
//   BomEdit.FIELDS[kind]             the fields the form shows, for "threat", "control" and "risk"
//   BomEdit.find(doc, kind, refId)   the object with that refId, or null
//   BomEdit.targets(doc)             the refIds the file declares, by what a link can point at
//   BomEdit.read(obj, kind)          {values, custom, locked}: the form's starting values
//   BomEdit.diff(values, next)       only the fields whose value changed
//   BomEdit.check(kind, next, tg)    {errors, warnings}, by field
//   BomEdit.apply(obj, kind, diff)   a copy of the object with the changes written in
//   BomEdit.serialize(doc, text)     JSON text in the indent and line endings of `text`
//   BomEdit.keepsLayout(text)        true when saving unchanged data gives back the same text
//   BomEdit.bump(doc, now)           a copy with version + 1 and metadata.timestamp set to now
"use strict";

const BomEdit = (function () {
  const isDict = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
  const asList = (x) => (Array.isArray(x) ? x : []);
  const text = (x) => (typeof x === "string" ? x : "");
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // Allowed values, from the CycloneDX 2.0 schema (cyclonedx-2.0-bundled.schema.json).
  const ENUMS = {
    origin: ["adversarial", "accidental", "structural", "environmental"],
    category: ["preventive", "detective", "corrective", "compensating", "deterrent", "recovery"],
    status: ["recommended", "proposed", "approved", "rejected", "planned", "in-progress", "implemented", "verified", "decommissioned"],
    riskStatus: ["identified", "assessed", "treated", "monitored", "retired"],
    likelihood: ["very-low", "low", "medium", "high", "very-high", "certain"],
    impact: ["negligible", "low", "moderate", "major", "catastrophic"],
    strategy: ["avoid", "reduce", "share", "accept", "exploit", "enhance"],
    STRIDE: ["spoofing", "tampering", "repudiation", "information-disclosure", "denial-of-service", "elevation-of-privilege"],
    MAESTRO: ["foundation-models", "data-operations", "agent-frameworks", "deployment-and-infrastructure", "evaluation-and-observability", "security-and-compliance", "agent-ecosystem"],
  };

  // The fields of each kind. type: "text" one line, "long" several lines, "enum" one value from ENUMS[list],
  // "tags" categories of one taxonomy, "refs" links to items of `target` (see targets()).
  const FIELDS = {
    threat: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "description", label: "Description", type: "long" },
      { key: "origin", label: "Origin", type: "enum", list: "origin", optional: true },
      { key: "stride", label: "STRIDE categories", type: "tags", list: "STRIDE" },
      { key: "maestro", label: "MAESTRO layers", type: "tags", list: "MAESTRO" },
      { key: "affects", label: "Affects", type: "refs", target: "place" },
      { key: "mitigations", label: "Mitigations (controls)", type: "refs", target: "control" },
      { key: "weaknesses", label: "Weaknesses", type: "refs", target: "weakness" },
    ],
    control: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "description", label: "Description", type: "long" },
      { key: "category", label: "Category", type: "enum", list: "category", optional: true },
      { key: "status", label: "Status", type: "enum", list: "status", optional: true },
      { key: "appliesTo", label: "Applies to", type: "refs", target: "place" },
      { key: "satisfies", label: "Satisfies (standard requirements)", type: "refs", target: "req" },
    ],
    risk: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "statement", label: "Statement", type: "long", required: true },
      { key: "likelihood", label: "Inherent likelihood", type: "enum", list: "likelihood", optional: true },
      { key: "impact", label: "Inherent impact", type: "enum", list: "impact", optional: true },
      { key: "status", label: "Status", type: "enum", list: "riskStatus", optional: true },
      { key: "strategy", label: "Response strategy", type: "enum", list: "strategy" },
      { key: "responseControls", label: "Response controls", type: "refs", target: "control" },
      { key: "relatedThreats", label: "Related threats", type: "refs", target: "threat" },
      { key: "affects", label: "Affects", type: "refs", target: "place" },
    ],
  };
  const fieldOf = (kind, key) => (FIELDS[kind] || []).find((f) => f.key === key);

  // ---------------------------------------------------------------- finding things in a TM-BOM
  function listOf(doc, kind) {
    if (!isDict(doc)) return [];
    if (kind === "threat") return isDict(doc.threats) ? asList(doc.threats.threats) : [];
    if (kind === "control") return asList(doc.controls);
    if (kind === "risk") return isDict(doc.risks) ? asList(doc.risks.risks) : [];
    return [];
  }
  function find(doc, kind, refId) { return listOf(doc, kind).find((o) => isDict(o) && o.refId === refId) || null; }
  /** A copy of `doc` with the object `refId` replaced by `obj`. Every other key keeps its place. */
  function replace(doc, kind, refId, obj) {
    const out = clone(doc), list = listOf(out, kind), i = list.findIndex((o) => isDict(o) && o.refId === refId);
    if (i < 0) throw new Error(refId + " is not in this file");
    list[i] = obj;
    return out;
  }

  /** The refIds the file declares, grouped by what a link can point at. A link must point inside its own TM-BOM. */
  function targets(doc) {
    const ids = (l) => asList(l).filter((x) => isDict(x) && text(x.refId)).map((x) => x.refId);
    const defs = isDict(doc.definitions) ? doc.definitions : {};
    const bps = asList(doc.blueprints).filter(isDict);
    const place = ids(defs.components).concat(...["actors", "flows", "boundaries", "zones"].map((k) => bps.flatMap((b) => ids(b[k]))));
    return {
      place: [...new Set(place)],
      control: ids(doc.controls),
      threat: ids(isDict(doc.threats) ? doc.threats.threats : []),
      weakness: ids(defs.weaknesses),
      req: asList(defs.standards).filter(isDict).flatMap((s) => ids(s.requirements)),
    };
  }

  // ---------------------------------------------------------------- reading
  const cats = (o, tax) => asList(o.categories).filter((c) => isDict(c) && c.taxonomy === tax && typeof c.category === "string").map((c) => c.category);
  const firstResponse = (o) => (isDict(asList(o.responses)[0]) ? o.responses[0] : null);
  const rating = (o) => (isDict(o.inherentRisk) ? o.inherentRisk : {});

  /** The form's starting values. `custom` names a value that is not one of the schema's own (kept unless changed).
   *  `locked` gives the reason a field cannot be edited here. */
  function read(obj, kind) {
    const values = {}, custom = {}, locked = {};
    const enumValue = (key, v, list) => {
      if (v === undefined || v === null || v === "") { values[key] = ""; return; }
      if (typeof v === "string" && ENUMS[list].includes(v)) { values[key] = v; return; }
      values[key] = "__current__";
      custom[key] = isDict(v) ? text(v.name) || "custom value" : String(v);
    };
    for (const f of FIELDS[kind]) {
      if (f.type === "text" || f.type === "long") values[f.key] = text(obj[f.key]);
      else if (f.type === "tags") values[f.key] = cats(obj, f.list);
    }
    if (kind === "threat") {
      enumValue("origin", obj.origin, "origin");
      values.affects = asList(obj.affects).filter((x) => typeof x === "string");
      values.mitigations = asList(obj.mitigations).filter((x) => typeof x === "string");
      values.weaknesses = asList(obj.weaknesses).filter((w) => isDict(w) && typeof w.ref === "string").map((w) => w.ref);
    }
    if (kind === "control") {
      enumValue("category", obj.category, "category");
      enumValue("status", obj.status, "status");
      values.appliesTo = asList(obj.appliesTo).filter((x) => typeof x === "string");
      values.satisfies = asList(obj.satisfies).filter((x) => typeof x === "string");
    }
    if (kind === "risk") {
      const r = rating(obj), imps = asList(r.impacts);
      enumValue("likelihood", isDict(r.likelihood) ? r.likelihood.level : "", "likelihood");
      if (imps.length > 1) locked.impact = `This risk has ${imps.length} impacts. Edit them in the file.`;
      else enumValue("impact", isDict(imps[0]) ? imps[0].level : "", "impact");
      enumValue("status", obj.status, "riskStatus");
      const resp = firstResponse(obj);
      if (!resp) {
        locked.strategy = "This risk has no response. Add one in the file.";
        locked.responseControls = locked.strategy;
      } else {
        enumValue("strategy", resp.strategy, "strategy");
        values.responseControls = asList(resp.controls).filter((x) => typeof x === "string");
        if (asList(obj.responses).length > 1) locked.strategyNote = "Only the first response is edited here.";
      }
      values.relatedThreats = asList(obj.relatedThreats).filter((x) => typeof x === "string");
      values.affects = asList(obj.affects).filter((x) => typeof x === "string");
    }
    return { values, custom, locked };
  }

  // ---------------------------------------------------------------- changes
  /** `next` in the order of `cur`: kept items stay where they were, new items go at the end. */
  const merged = (cur, next) => cur.filter((x) => next.includes(x)).concat(next.filter((x, i) => !cur.includes(x) && next.indexOf(x) === i));

  /** Only the fields whose value changed. A field that is undefined in `next` (not on the form) is not changed. */
  function diff(values, next) {
    const out = {};
    for (const k of Object.keys(next)) {
      const v = next[k];
      if (v === undefined || !(k in values)) continue;
      if (Array.isArray(v)) {
        const m = merged(asList(values[k]), v);
        if (!same(m, values[k])) out[k] = m;
      } else if (v !== values[k]) out[k] = v;
    }
    return out;
  }

  /** Checks the values the form would write. Errors break a CycloneDX 2.0 rule; warnings are what the data checks would report. */
  function check(kind, next, tg) {
    const errors = {}, warnings = {};
    const err = (k, m) => (errors[k] = errors[k] || []).push(m);
    const warn = (k, m) => (warnings[k] = warnings[k] || []).push(m);
    for (const f of FIELDS[kind] || []) {
      const v = next[f.key];
      if (v === undefined) continue;
      if (f.required && !String(v).trim()) err(f.key, "Required: the CycloneDX schema needs a value.");
      if (f.type === "enum" && v !== "__current__" && !(v === "" && f.optional) && !ENUMS[f.list].includes(v)) err(f.key, v === "" ? "Required: pick a value." : `"${v}" is not an allowed value.`);
      if (f.type === "tags") asList(v).filter((x) => !ENUMS[f.list].includes(x)).forEach((x) => err(f.key, `"${x}" is not a ${f.list} ${f.list === "STRIDE" ? "category" : "layer"} in CycloneDX 2.0. Clear it.`));
      if (f.type === "refs" && tg) {
        const ok = new Set(tg[f.target] || []);
        asList(v).filter((x) => !ok.has(x)).forEach((x) => warn(f.key, `${x} is not declared in this file, so the link is broken.`));
      }
    }
    if (kind === "threat") {
      if (next.stride && !next.stride.length) warn("stride", "No STRIDE category: the data check \"Threats with no STRIDE category\" lists this threat.");
      if (next.maestro && !next.maestro.length) warn("maestro", "No MAESTRO layer: the data check \"Threats with no MAESTRO layer\" lists this threat.");
      if (next.mitigations && !next.mitigations.length) warn("mitigations", "No control: the data check \"Threats with no control\" lists this threat.");
    }
    if (kind === "risk" && next.relatedThreats && !next.relatedThreats.length) warn("relatedThreats", "The risk names no threat, so no threat gets its rating.");
    return { errors, warnings };
  }

  /** Set obj[key] to a list. An empty list is not added to an object that did not have the key. */
  const setList = (o, k, l) => { if (l.length || k in o) o[k] = l; };
  /** Set obj[key] to a string, or remove the key when the value is "" and the field is optional. */
  const setText = (o, k, v, optional) => { if (v === "" && optional) delete o[k]; else o[k] = v; };

  /** A copy of the object with the changes in `ch` (from diff()) written in. Keys keep their place in the object. */
  function apply(obj, kind, ch) {
    const o = clone(obj);
    for (const k of Object.keys(ch)) {
      const f = fieldOf(kind, k), v = ch[k];
      if (!f || v === "__current__") continue;
      if (f.type === "text" || f.type === "long") setText(o, k, v, !f.required);
      else if (f.type === "tags") {
        const old = asList(o.categories);
        const kept = old.filter((c) => !isDict(c) || c.taxonomy !== f.list || v.includes(c.category));
        const have = new Set(kept.filter((c) => isDict(c) && c.taxonomy === f.list).map((c) => c.category));
        setList(o, "categories", kept.concat(v.filter((c) => !have.has(c)).map((c) => ({ taxonomy: f.list, category: c }))));
      } else if (kind === "threat" && k === "weaknesses") {
        const old = asList(o.weaknesses);
        const kept = old.filter((w) => !isDict(w) || typeof w.ref !== "string" || v.includes(w.ref));
        const have = new Set(kept.filter((w) => isDict(w)).map((w) => w.ref));
        setList(o, "weaknesses", kept.concat(v.filter((r) => !have.has(r)).map((r) => ({ ref: r }))));
      } else if (kind === "risk" && (k === "likelihood" || k === "impact")) {
        if (v === "" && !isDict(o.inherentRisk)) continue;
        if (!isDict(o.inherentRisk)) o.inherentRisk = {};
        const r = o.inherentRisk;
        if (k === "likelihood") {
          if (v === "") delete r.likelihood; else r.likelihood = Object.assign(isDict(r.likelihood) ? r.likelihood : {}, { level: v });
        } else {
          const first = isDict(asList(r.impacts)[0]) ? r.impacts[0] : {};
          if (v === "") delete r.impacts; else r.impacts = [Object.assign(first, { level: v })];
        }
        if (!Object.keys(r).length) delete o.inherentRisk;
      } else if (kind === "risk" && (k === "strategy" || k === "responseControls")) {
        const resp = firstResponse(o);
        if (!resp) continue;
        if (k === "strategy") resp.strategy = v; else setList(resp, "controls", v);
      } else if (f.type === "enum") setText(o, k, v, f.optional);
      else if (f.type === "refs") setList(o, k, v);
    }
    return o;
  }

  // ---------------------------------------------------------------- saving
  function layoutOf(orig) {
    const t = String(orig || "");
    const m = /^\s*[[{]\r?\n([ \t]+)\S/.exec(t);
    return { indent: m ? m[1] : t.trim().includes("\n") ? "  " : "", crlf: /\r\n/.test(t), eol: /\n$/.test(t) };
  }
  /** JSON text in the indent, line endings and final newline of the original text. */
  function serialize(doc, orig) {
    const L = layoutOf(orig);
    let s = JSON.stringify(doc, null, L.indent);
    if (L.crlf) s = s.replace(/\n/g, "\r\n");
    if (L.eol) s += L.crlf ? "\r\n" : "\n";
    return s;
  }
  /** True when the file gives back the same text after a load and save with no change, so a diff shows only the edits. */
  function keepsLayout(orig) {
    try { return serialize(JSON.parse(orig), orig) === orig; } catch (e) { return false; }
  }
  /** A copy with version + 1 and metadata.timestamp set to `now`. CycloneDX expects a new version for each change to a BOM. */
  function bump(doc, now) {
    const d = clone(doc);
    if (Number.isInteger(d.version)) d.version += 1;
    if (isDict(d.metadata)) d.metadata.timestamp = (now || new Date()).toISOString().replace(/\.\d+Z$/, "Z");
    return d;
  }

  return { ENUMS, FIELDS, find, replace, targets, read, diff, check, apply, serialize, keepsLayout, bump };
})();

if (typeof module !== "undefined" && module.exports) module.exports = BomEdit;
