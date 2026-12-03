// Threats and controls of threat-model BOMs, for the viewer's Threats table.
//
// threatRows() and controlRows() are a JavaScript port of threat_rows() and
// control_rows() in .bob/skills/cyclonedx/scripts/tm_to_markdown.py. They return
// the same Markdown cells, and tests/test_bom_viewer.py checks that they match,
// so a change to the Python rows must be made here too.
//
// buildTable() joins them into one table with one row per threat-control pair,
// and adds the plain-text values the table filters on. parseCell() turns a
// Markdown cell into nodes for display.
//
// Needs analysis.js (BomAnalysis) loaded first.
"use strict";

const BomThreats = (function () {
  const { get, truthy, or, str, strip, cmp, hasOwn, isDict, WS } = BomAnalysis.py;
  const AI_CATALOGUES = ["owasp-llm-top10", "owasp-agentic-top10"];
  const STRUCTURAL = ["aggregates", "composes", "contains"];
  const capecUrl = (id) => "https://capec.mitre.org/data/definitions/" + id + ".html";
  const NEWLINE = new RegExp("[" + WS + "]*\\r?\\n[" + WS + "]*", "g");

  /** Python's `x or []` for a list field. */
  const list = (x) => (truthy(x) && Array.isArray(x) ? x : []);
  /** Python's `x or {}` for an object field. */
  const obj = (x) => (truthy(x) && isDict(x) ? x : {});

  function partition(s, sep) {
    const i = s.indexOf(sep);
    return i < 0 ? [s, "", ""] : [s.slice(0, i), sep, s.slice(i + sep.length)];
  }

  /**
   * key -> the items whose keys(item) list holds that key, in item order. An item is
   * listed once per key, even when its list repeats the key: `x in list` is one test.
   */
  function groupBy(items, keys) {
    const out = new Map();
    for (const item of items) {
      for (const k of new Set(keys(item))) {
        if (!out.has(k)) out.set(k, []);
        out.get(k).push(item);
      }
    }
    return out;
  }

  function byRefId(items) {
    const out = new Map();
    for (const x of items) if (isDict(x) && hasOwn(x, "refId")) out.set(x.refId, x);
    return out;
  }

  // ------------------------------------------------------------ Markdown text

  /** Escape BOM text for one Markdown table cell. */
  function cell(text) {
    let t = text === null || text === undefined ? "" : str(text);
    t = t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\|/g, "\\|");
    return strip(t).replace(NEWLINE, "<br>");
  }

  function link(text, url) {
    const t = cell(text).replace(/\[/g, "\\[").replace(/\]/g, "\\]");
    return truthy(url) ? "[" + t + "](" + url + ")" : t;
  }

  function code(ref) { return "`" + str(ref).replace(/`/g, "") + "`"; }

  /** 'information-disclosure' -> 'Information disclosure'. */
  function words(value) {
    const cps = Array.from(str(value).replace(/-/g, " ").replace(/_/g, " "));
    return cps.length ? cps[0].toUpperCase() + cps.slice(1).join("") : "";
  }

  function lines(items) { return items.filter((i) => truthy(i)).join("<br>") || "-"; }

  function props(o, name) {
    return list(get(o, "properties")).filter(isDict).filter((p) => get(p, "name", "") === name).map((p) => get(p, "value", ""));
  }

  // ------------------------------------------------------------------ lookups

  /** ID -> [title, url] for each catalogue in reference/catalogues/ (embedded by build_viewer.py). */
  class Catalogues {
    constructor(data) {
      this.meta = data.meta || {};
      this.items = data.items || {};
    }

    lookup(key, ident) {
      const table = hasOwn(this.items, key) ? this.items[key] : {};
      return typeof ident === "string" && hasOwn(table, ident) ? table[ident] : null;
    }

    item(key, ident, withCatalogue) {
      const found = this.lookup(key, ident) || ["", ""];
      const text = link(strip(ident + " " + str(found[0])), found[1]);
      const name = get(obj(hasOwn(this.meta, key) ? this.meta[key] : null), "name", key);
      return withCatalogue === false ? text : cell(name) + ": " + text;
    }

    technique(ident) {
      const key = str(ident).startsWith("AML.") ? "mitre-atlas" : "mitre-attack-enterprise";
      return [key, this.item(key, str(ident), false)];
    }
  }

  /** Names, zones and parties of the elements in a TM-BOM. */
  class Index {
    constructor(doc) {
      const defs = obj(get(doc, "definitions"));
      const bps = get(doc, "blueprints");
      const first = truthy(bps) && Array.isArray(bps) ? bps[0] : {};
      const bp = isDict(first) ? first : {};
      this.names = new Map();
      this.kinds = new Map();
      this._walk(doc, null);
      this.zones = new Set(list(get(bp, "zones")).filter((z) => isDict(z) && hasOwn(z, "refId")).map((z) => z.refId));
      this.parties = byRefId(list(get(defs, "parties")));
      this.actors = new Map();
      for (const a of list(get(bp, "actors"))) {
        const party = get(a, "party");
        if (isDict(party) && hasOwn(party, "refId") && !this.parties.has(party.refId)) this.parties.set(party.refId, party);
        if (isDict(a) && hasOwn(a, "refId")) this.actors.set(a.refId, a);
      }
      this.parent = new Map();
      this.realizedBy = new Map();
      for (const rel of list(get(bp, "relationships"))) {
        for (const kind of STRUCTURAL) {
          for (const child of list(get(rel, kind))) if (!this.parent.has(child)) this.parent.set(child, get(rel, "ref"));
        }
        for (const actor of list(get(rel, "realizes"))) if (!this.realizedBy.has(actor)) this.realizedBy.set(actor, get(rel, "ref"));
      }
      this.requirements = new Map();
      for (const std of list(get(defs, "standards"))) {
        for (const req of list(get(std, "requirements"))) {
          if (isDict(req) && hasOwn(req, "refId")) this.requirements.set(req.refId, [get(std, "name", ""), req]);
        }
      }
    }

    _walk(inst, key) {
      if (isDict(inst)) {
        const rid = get(inst, "refId");
        if (typeof rid === "string" && !this.names.has(rid) && truthy(get(inst, "name"))) {
          this.names.set(rid, inst.name);
          this.kinds.set(rid, key);
        }
        for (const k of Object.keys(inst)) this._walk(inst[k], k);
      } else if (Array.isArray(inst)) {
        for (const v of inst) this._walk(v, key);
      }
    }

    partyLabel(ref) {
      let party = this.parties.has(ref) ? this.parties.get(ref) : null;
      if (party === null && this.actors.has(ref)) party = get(this.actors.get(ref), "party");
      if (!isDict(party)) return code(ref);
      for (const shape of ["organization", "person", "system"]) {
        const s = get(party, shape);
        if (isDict(s) && truthy(get(s, "name"))) return cell(s.name);
      }
      const persona = obj(get(party, "persona"));
      if (truthy(get(persona, "label"))) return cell(persona.label);
      if (truthy(get(persona, "archetype"))) return cell(words(persona.archetype));
      const roles = list(get(party, "roles")).filter((r) => isDict(r) && truthy(get(r, "role"))).map((r) => r.role);
      return roles.length ? cell(words(roles[0])) : code(ref);
    }

    name(ref) {
      if (this.names.has(ref)) return cell(this.names.get(ref));
      if (this.actors.has(ref)) {
        const comp = this.realizedBy.has(ref) ? this.realizedBy.get(ref) : null;
        return comp !== null && this.names.has(comp) ? cell(this.names.get(comp)) : this.partyLabel(ref);
      }
      return code(ref);
    }

    /** The zone an element sits in, following structural relationships up to a zone. */
    zone(ref) {
      if (this.actors.has(ref)) {
        const a = this.actors.get(ref);
        if (truthy(get(a, "zone"))) return a.zone;
        ref = this.realizedBy.has(ref) ? this.realizedBy.get(ref) : ref;
      }
      const seen = new Set();
      while (truthy(ref) && !seen.has(ref)) {
        seen.add(ref);
        ref = this.parent.has(ref) ? this.parent.get(ref) : null;
        if (ref !== null && this.zones.has(ref)) return ref;
      }
      return null;
    }

    kind(ref) { return this.kinds.has(ref) ? this.kinds.get(ref) : null; }

    /** Affected elements grouped by zone, then flows and boundaries. */
    locatedIn(refs) {
      const byZone = new Map(), other = [];
      for (const ref of refs) {
        const kind = this.kind(ref);
        if (kind === "flows" || kind === "boundaries") {
          other.push((kind === "flows" ? "Flow" : "Boundary") + ": " + this.name(ref));
        } else if (this.zones.has(ref)) {
          if (!byZone.has(ref)) byZone.set(ref, []);
        } else {
          const z = this.zone(ref);
          if (!byZone.has(z)) byZone.set(z, []);
          byZone.get(z).push(this.name(ref));
        }
      }
      const out = [];
      for (const [zone, names] of byZone) {
        const label = truthy(zone) ? this.name(zone) : "";
        const body = names.join(", ");
        out.push(label && body ? label + ": " + body : (label || body));
      }
      return lines(out.concat(other));
    }

    requirement(ref) {
      const [std, req] = this.requirements.has(ref) ? this.requirements.get(ref) : ["", {}];
      if (!truthy(req)) return ["", code(ref)];
      return [std, cell(strip(str(get(req, "identifier", "")) + " " + str(get(req, "title", ""))))];
    }
  }

  // --------------------------------------------------------------------- rows
  // Each row is {refId, cells, facets}. `cells` equals the Python row; `facets`
  // holds the plain-text values the table filters on.

  function threatRows(doc, ix, cats) {
    const t = obj(get(doc, "threats"));
    const threats = list(get(t, "threats"));
    const scenarios = list(get(t, "threatScenarios"));
    const paths = list(get(t, "attackPaths"));
    const patterns = byRefId(list(get(t, "attackPatterns")));
    const weaknesses = byRefId(list(get(obj(get(doc, "definitions")), "weaknesses")));
    const controls = byRefId(list(get(doc, "controls")));
    const risksDoc = obj(get(doc, "risks"));
    const damage = byRefId(list(get(risksDoc, "damageScenarios")));
    const risks = list(get(risksDoc, "risks"));
    // Look-ups made once, so each threat finds its scenarios and risks without a search.
    // They keep document order, as the Python list comprehensions do.
    const scenByThreat = groupBy(scenarios, (s) => list(get(s, "threats")));
    const riskByRef = groupBy(risks.map((r, i) => [r, i]), ([r]) => list(get(r, "relatedThreats")));

    const rows = [];
    for (const th of threats) {
      const rid = get(th, "refId", "");
      const scen = scenByThreat.get(rid) || [];
      const scenIds = new Set(scen.map((s) => get(s, "refId")));
      const riskAt = new Set();
      for (const ref of [rid, ...scenIds]) for (const [, i] of riskByRef.get(ref) || []) riskAt.add(i);
      const relatedRisks = [...riskAt].sort((a, b) => a - b).map((i) => risks[i]);
      const byTax = new Map();
      for (const c of list(get(th, "categories"))) {
        const tax = get(c, "taxonomy");
        if (!byTax.has(tax)) byTax.set(tax, []);
        byTax.get(tax).push(words(get(c, "category", "")));
      }

      const actors = [];
      for (const s of scen) {
        if (truthy(get(s, "actor"))) {
          const label = ix.partyLabel(s.actor);
          if (!actors.includes(label)) actors.push(label);
        }
      }
      const origin = get(th, "origin");
      let actor = actors.join(", ") || "-";
      if (truthy(origin)) actor = actors.length ? actor + " (" + cell(origin) + ")" : "None (" + cell(origin) + ")";

      const adverse = props(th, "lfai:nist-800-30:adverse-impact");
      const impacts = adverse.map(cell);
      for (const s of scen) {
        for (const d of list(get(s, "damageScenarios"))) {
          if (damage.has(d) && truthy(get(damage.get(d), "name"))) impacts.push("Damage: " + cell(damage.get(d).name));
        }
      }

      const sources = props(th, "lfai:nist-800-30:threat-source");
      const events = props(th, "lfai:nist-800-30:threat-event");
      const nist30 = sources.map((v) => "Source: " + cell(v)).concat(events.map((v) => "Event: " + cell(v)));

      const items = props(th, "lfai:catalogue-item");
      const cited = items.map((value) => {
        const [key, , ident] = partition(str(value), ":");
        return cats.item(key, ident);
      });

      const techniques = props(th, "lfai:technique").slice();
      for (const p of paths) {
        if (!list(get(p, "realizes")).includes(rid)) continue;
        for (const step of list(get(p, "steps"))) {
          const tid = get(obj(get(step, "technique")), "id");
          if (truthy(tid) && !techniques.includes(tid)) techniques.push(tid);
        }
      }
      const attack = [], atlas = [];
      for (const tid of techniques) {
        const [key, text] = cats.technique(tid);
        (key === "mitre-atlas" ? atlas : attack).push(text);
      }
      const tactics = byTax.get("MITRE-ATTACK") || [];
      const mitre = [];
      if (tactics.length) mitre.push("ATT&amp;CK tactic: " + tactics.join(", "));
      if (attack.length) mitre.push("ATT&amp;CK: " + attack.join(", "));
      if (atlas.length) mitre.push("ATLAS: " + atlas.join(", "));
      const ai = atlas.length > 0 || items.some((v) => AI_CATALOGUES.includes(partition(str(v), ":")[0]));

      const rationale = new Map();
      for (const name of ["lfai:capec-rationale", "lfai:cwe-rationale"]) {
        for (const v of props(th, name)) {
          const [ident, , why] = partition(str(v), ": ");
          const key = strip(ident);
          if (!rationale.has(key)) rationale.set(key, []);
          rationale.get(key).push(strip(why));
        }
      }
      const why = (ident) => (rationale.get(ident) || []).map((w) => ": " + cell(w)).join("");
      const mech = [], capecs = [], cwes = [];
      for (const ref of list(get(th, "attackPatterns"))) {
        const ap = patterns.has(ref) ? patterns.get(ref) : {};
        let ident, text;
        if (hasOwn(ap, "capecId")) {
          ident = "CAPEC-" + str(ap.capecId);
          text = link(strip(ident + " " + str(get(ap, "name", ""))), capecUrl(str(ap.capecId)));
        } else {
          ident = ref;
          text = code(ref);
        }
        capecs.push(text);
        mech.push(text + why(ident));
      }
      for (const w of list(get(th, "weaknesses"))) {
        const ref = isDict(w) ? get(w, "ref") : w;
        const wk = weaknesses.has(ref) ? weaknesses.get(ref) : {};
        const ids = list(get(wk, "identifiers")).filter((i) => get(i, "scheme") === "cwe").map((i) => get(i, "value"));
        if (!ids.length) {
          const text = truthy(get(wk, "name")) ? cell(wk.name) : code(ref);
          cwes.push(text);
          mech.push(text);
        }
        for (const ident of ids) {
          const [title, url] = cats.lookup("cwe", ident) || [get(wk, "name", ""), ""];
          const text = link(strip(str(ident) + " " + str(title)), url);
          cwes.push(text);
          mech.push(text + why(ident));
        }
      }

      const mitigates = [];
      const mitigations = [];
      for (const ref of list(get(th, "mitigations"))) {
        if (!mitigates.includes(ref)) mitigates.push(ref);
        const c = controls.has(ref) ? controls.get(ref) : null;
        mitigations.push(truthy(c) && truthy(get(c, "name")) ? cell(c.name) + " (" + code(ref) + ")" : code(ref));
      }

      const riskText = [], likelihoods = [];
      for (const r of relatedRisks) {
        const inherent = obj(get(r, "inherentRisk"));
        const lik = get(obj(get(inherent, "likelihood")), "level");
        const imp = list(get(inherent, "impacts")).filter((i) => truthy(get(i, "level"))).map((i) => i.level);
        const rating = [];
        if (truthy(lik)) rating.push("likelihood " + str(lik));
        if (imp.length) rating.push("impact " + imp.map(str).join(", "));
        const strategies = list(get(r, "responses")).filter((x) => truthy(get(x, "strategy"))).map((x) => x.strategy);
        if (strategies.length) rating.push("response " + strategies.map(str).join(", "));
        const text = cell(or(get(r, "name"), get(r, "refId", "")));
        riskText.push(truthy(lik) || imp.length ? text + " (" + cell(rating.join("; ")) + ")" : text + " (unrated)");
        if (truthy(lik)) likelihoods.push(str(lik));
      }

      const statement = or(get(th, "description"), scen.length ? get(scen[0], "description") : "");
      const affects = list(get(th, "affects"));
      rows.push({
        refId: rid,
        mitigates,
        cells: [
          code(rid),
          truthy(get(th, "name")) ? "**" + cell(th.name) + "**<br>" + cell(statement) : cell(statement),
          (byTax.get("STRIDE") || []).join(", ") || "-",
          (byTax.get("MAESTRO") || []).join(", ") || "-",
          ix.locatedIn(affects),
          actor,
          lines(impacts),
          lines(nist30),
          lines(cited),
          lines(mitre),
          ai ? "Yes" : "No",
          lines(mech),
          lines(mitigations),
          lines(riskText),
        ],
        facets: {
          stride: byTax.get("STRIDE") || [],
          maestro: byTax.get("MAESTRO") || [],
          zone: locatedZones(ix, affects),
          element: affects.map((ref) => cellText(ix.name(ref))),
          actor: actors.map(cellText),
          origin: truthy(origin) ? [str(origin)] : [],
          impact: adverse.map(str),
          source: sources.map(str),
          event: events.map(str),
          catalogue: cited.map(cellText),
          tactic: tactics,
          technique: attack.concat(atlas).map(cellText),
          ai: [ai ? "Yes" : "No"],
          capec: capecs.map(cellText),
          cwe: cwes.map(cellText),
          likelihood: likelihoods,
        },
      });
    }
    return rows;
  }

  /** Plain names of the zones (and "Flow" or "Boundary") that locatedIn() groups the elements under. */
  function locatedZones(ix, refs) {
    const out = [];
    for (const ref of refs) {
      const kind = ix.kind(ref);
      let label;
      if (kind === "flows") label = "Flow";
      else if (kind === "boundaries") label = "Boundary";
      else {
        const z = ix.zones.has(ref) ? ref : ix.zone(ref);
        label = truthy(z) ? cellText(ix.name(z)) : "No zone";
      }
      if (!out.includes(label)) out.push(label);
    }
    return out;
  }

  function controlRows(doc, ix) {
    const threats = list(get(obj(get(doc, "threats")), "threats"));
    const threatsByControl = groupBy(threats, (t) => list(get(t, "mitigations")));
    const rows = [];
    for (const c of list(get(doc, "controls"))) {
      const rid = get(c, "refId", "");
      const reqs = new Map();
      for (const ref of list(get(c, "satisfies"))) {
        const [std, text] = ix.requirement(ref);
        if (!reqs.has(std)) reqs.set(std, []);
        reqs.get(std).push(text);
      }
      const mitigates = (threatsByControl.get(rid) || []).map((t) => code(get(t, "refId")));
      const tiers = props(c, "lfai:control-tier");
      const applies = list(get(c, "appliesTo"));
      const requirementValues = [];
      for (const [std, texts] of reqs) for (const text of texts) requirementValues.push(cellText(truthy(std) ? cell(std) + ": " + text : text));
      rows.push({
        refId: rid,
        cells: [
          code(rid),
          "**" + cell(get(c, "name", "")) + "**<br>" + cell(get(c, "description", "")),
          cell(get(c, "category", "")) || "-",
          tiers.map(cell).join(", ") || "-",
          cell(get(c, "status", "")) || "-",
          lines(applies.map((r) => ix.name(r))),
          lines([...reqs].map(([std, texts]) => (truthy(std) ? cell(std) + ": " + texts.join(", ") : texts.join(", ")))),
          lines(mitigates),
        ],
        facets: {
          category: truthy(get(c, "category")) ? [str(c.category)] : [],
          tier: tiers.map(str),
          status: truthy(get(c, "status")) ? [str(c.status)] : [],
          appliesTo: applies.map((r) => cellText(ix.name(r))),
          standard: [...reqs.keys()].map((std) => (truthy(std) ? str(std) : "Not declared in the TM-BOM")),
          requirement: requirementValues,
        },
      });
    }
    return rows;
  }

  /** A TM-BOM: it has threats, or slice_use_case.py marked it with the use case it models. */
  function isThreatModel(doc) {
    if (list(get(obj(get(doc, "threats")), "threats")).length) return true;
    return list(get(obj(get(doc, "metadata")), "properties")).some((p) => isDict(p) && get(p, "name", "") === "lfai:threat-model:use-case");
  }

  /** The Markdown cells of both tables, as tm_to_markdown.py writes them. Used by the tests. */
  function markdownRows(doc, catalogueData) {
    const ix = new Index(doc), cats = new Catalogues(catalogueData);
    return { threats: threatRows(doc, ix, cats).map((r) => r.cells), controls: controlRows(doc, ix).map((r) => r.cells) };
  }

  // -------------------------------------------------------------------- table

  // Threat cells by index in a threat row, and control cells in a control row.
  // The combined table leaves out "Mitigating Controls" and "Mitigates": each row
  // is one threat-control pair, so the other side of the row shows them.
  const COLUMNS = [
    { key: "tm", label: "Threat model", side: "tm" },
    { key: "threatId", label: "Threat ID", side: "threat", cell: 0, id: true },
    { key: "scenario", label: "Threat Scenario", side: "threat", cell: 1, wide: true },
    { key: "stride", label: "STRIDE", side: "threat", cell: 2 },
    { key: "maestro", label: "MAESTRO", side: "threat", cell: 3 },
    { key: "located", label: "Located In", side: "threat", cell: 4, wide: true },
    { key: "actor", label: "Actor", side: "threat", cell: 5 },
    { key: "impact", label: "Impact / Compromised Asset", side: "threat", cell: 6, wide: true },
    { key: "nist30", label: "NIST SP 800-30 Source and Event", side: "threat", cell: 7, wide: true },
    { key: "catalogue", label: "Catalogue Items", side: "threat", cell: 8, wide: true },
    { key: "mitre", label: "MITRE ATT&CK and ATLAS", side: "threat", cell: 9, wide: true },
    { key: "ai", label: "AI specific?", side: "threat", cell: 10 },
    { key: "mech", label: "Mechanism of Attack (CAPEC) and Weakness (CWE)", side: "threat", cell: 11, wide: true },
    { key: "risk", label: "Risk", side: "threat", cell: 13, wide: true },
    { key: "controlId", label: "Control ID", side: "control", cell: 0, id: true },
    { key: "control", label: "Control", side: "control", cell: 1, wide: true },
    { key: "category", label: "Category", side: "control", cell: 2 },
    { key: "tier", label: "Tier", side: "control", cell: 3 },
    { key: "status", label: "Status", side: "control", cell: 4 },
    { key: "appliesTo", label: "Applies To", side: "control", cell: 5, wide: true },
    { key: "requirements", label: "Requirements", side: "control", cell: 6, wide: true },
  ];

  const FACETS = [
    { key: "tm", label: "Threat model", group: "Row" },
    { key: "coverage", label: "Coverage", group: "Row" },
    { key: "stride", label: "STRIDE", group: "Threat" },
    { key: "maestro", label: "MAESTRO", group: "Threat" },
    { key: "zone", label: "Zone", group: "Threat" },
    { key: "element", label: "Affected element", group: "Threat" },
    { key: "actor", label: "Actor", group: "Threat" },
    { key: "origin", label: "Origin", group: "Threat" },
    { key: "ai", label: "AI specific?", group: "Threat" },
    { key: "tactic", label: "ATT&CK tactic", group: "Threat" },
    { key: "technique", label: "ATT&CK or ATLAS technique", group: "Threat" },
    { key: "catalogue", label: "Catalogue item", group: "Threat" },
    { key: "capec", label: "CAPEC", group: "Threat" },
    { key: "cwe", label: "CWE", group: "Threat" },
    { key: "source", label: "NIST 800-30 source", group: "Threat" },
    { key: "event", label: "NIST 800-30 event", group: "Threat" },
    { key: "impact", label: "NIST 800-30 impact", group: "Threat" },
    { key: "likelihood", label: "Risk likelihood", group: "Threat" },
    { key: "category", label: "Control category", group: "Control" },
    { key: "tier", label: "Control tier", group: "Control" },
    { key: "status", label: "Control status", group: "Control" },
    { key: "appliesTo", label: "Control applies to", group: "Control" },
    { key: "standard", label: "Standard", group: "Control" },
    { key: "requirement", label: "Requirement", group: "Control" },
  ];

  const COVERAGE = {
    pair: "Threat with a control",
    noControl: "Threat with no control",
    missing: "Control not declared in the TM-BOM",
    noThreat: "Control that mitigates no threat",
  };

  /** A label for each TM-BOM: its use case name, made unique with the file name when two match. */
  function tmLabels(tms) {
    const labels = tms.map(({ doc }) => {
      const ix = new Index(doc);
      const uc = props(obj(get(doc, "metadata")), "lfai:threat-model:use-case")[0] || "";
      return cellText(ix.names.has(uc) ? cell(ix.names.get(uc)) : cell(uc)) || "Threat model";
    });
    return labels.map((l, i) => (labels.indexOf(l) !== labels.lastIndexOf(l) ? l + " (" + tms[i].name + ")" : l));
  }

  /**
   * One row per threat-control pair, across the TM-BOMs.
   * tms: [{doc, name, docIndex}], docIndex being the BOM's index in the map data.
   */
  function buildTable(tms, catalogueData) {
    textCache.clear();
    const cats = new Catalogues(catalogueData);
    const labels = tmLabels(tms);
    const rows = [];
    tms.forEach((tm, n) => {
      const ix = new Index(tm.doc);
      const threats = threatRows(tm.doc, ix, cats);
      const controls = controlRows(tm.doc, ix);
      const byId = new Map();
      for (const c of controls) if (!byId.has(c.refId)) byId.set(c.refId, c);
      const used = new Set();
      const base = { tm: n, tmLabel: labels[n], docIndex: tm.docIndex };
      for (const t of threats) {
        if (!t.mitigates.length) rows.push(Object.assign({ threat: t, control: null, coverage: COVERAGE.noControl }, base));
        for (const ref of t.mitigates) {
          used.add(ref);
          const c = byId.get(ref);
          if (c) rows.push(Object.assign({ threat: t, control: c, coverage: COVERAGE.pair }, base));
          else {
            const missing = { refId: ref, cells: [code(ref), "Not declared in this TM-BOM", "-", "-", "-", "-", "-", "-"], facets: {}, missing: true };
            rows.push(Object.assign({ threat: t, control: missing, coverage: COVERAGE.missing }, base));
          }
        }
      }
      for (const c of controls) {
        if (!used.has(c.refId)) rows.push(Object.assign({ threat: null, control: c, coverage: COVERAGE.noThreat }, base));
      }
    });
    rows.forEach((r, i) => {
      r.order = i;
      r.facets = Object.assign({ tm: [r.tmLabel], coverage: [r.coverage] }, r.threat ? r.threat.facets : {}, r.control ? r.control.facets : {});
      r.cells = COLUMNS.map((col) => {
        if (col.side === "tm") return cell(r.tmLabel);
        const side = r[col.side];
        return side ? side.cells[col.cell] : "";
      });
      r.plain = r.cells.map(cellText); // the text of each cell, for sorting
      r.text = r.plain.join("\n").toLowerCase(); // for the search
    });
    return { columns: COLUMNS, facets: FACETS, rows, tmCount: tms.length, labels, catalogues: cats, linkHosts: linkHosts(cats) };
  }

  /**
   * The hosts that the table may link to: the catalogue sites and CAPEC. A TM-BOM can
   * hold Markdown link text in a description, and the Markdown table would show it as a
   * link; the viewer shows a link to any other host as text. A BOM can still link to
   * other pages on these hosts, but not to any other website.
   */
  function linkHosts(cats) {
    const hosts = new Set([new URL(capecUrl("1")).hostname]);
    for (const table of Object.values(cats.items)) {
      for (const item of Object.values(table)) {
        try { if (item && item[1]) hosts.add(new URL(item[1]).hostname); } catch (e) { /* not a URL: no host */ }
      }
    }
    return hosts;
  }

  /**
   * The nodes to show for one cell: parseCell(), with each link to a host not in `hosts`
   * turned into its text and its address, so you can see where it goes without opening it.
   */
  function displayNodes(md, hosts) {
    const fix = (nodes) => nodes.flatMap((n) => {
      if (n.t === "b") return [{ t: "b", kids: fix(n.kids) }];
      if (n.t !== "a") return [n];
      if (hosts && linkAllowed(n.href, hosts)) return [{ t: "a", href: n.href, kids: fix(n.kids) }];
      return fix(n.kids).concat([{ t: "text", v: " (" + n.href + ")" }]);
    });
    return fix(parseCell(md));
  }

  /** True when `href` is an http or https link to one of `hosts`. */
  function linkAllowed(href, hosts) {
    let url;
    try { url = new URL(href); } catch (e) { return false; }
    return (url.protocol === "https:" || url.protocol === "http:") && hosts.has(url.hostname);
  }

  // ---------------------------------------------------------- Markdown cells

  const SAFE_URL = /^https?:\/\//i;
  const ENTITY = { "&amp;": "&", "&lt;": "<", "&gt;": ">" };
  const ENTITIES = Object.keys(ENTITY);
  const SPECIAL = /[\\<&`*[]/g; // the characters that can start Markdown in a cell

  /**
   * Parse one cell into nodes: {t: "text", v}, {t: "br"}, {t: "code", v},
   * {t: "b", kids} and {t: "a", href, kids}. The cells use only this part of
   * Markdown. A link must be http or https; anything else stays text.
   */
  function parseCell(s) {
    const out = [];
    let buf = "", i = 0;
    const flush = () => { if (buf) { out.push({ t: "text", v: buf }); buf = ""; } };
    while (i < s.length) {
      // Copy plain text up to the next character that can start Markdown, in one step.
      SPECIAL.lastIndex = i;
      const next = SPECIAL.exec(s);
      const j = next ? next.index : s.length;
      if (j > i) { buf += s.slice(i, j); i = j; if (i >= s.length) break; }
      const c = s[i];
      if (c === "\\" && i + 1 < s.length && "|[]\\`*".includes(s[i + 1])) { buf += s[i + 1]; i += 2; continue; }
      if (c === "<" && s.startsWith("<br>", i)) { flush(); out.push({ t: "br" }); i += 4; continue; }
      if (c === "&") {
        const ent = ENTITIES.find((e) => s.startsWith(e, i));
        if (ent) { buf += ENTITY[ent]; i += ent.length; continue; }
      }
      if (c === "`") {
        const j = s.indexOf("`", i + 1);
        if (j > i) { flush(); out.push({ t: "code", v: s.slice(i + 1, j) }); i = j + 1; continue; }
      }
      if (s.startsWith("**", i)) {
        const j = s.indexOf("**", i + 2);
        if (j > i + 2) { flush(); out.push({ t: "b", kids: parseCell(s.slice(i + 2, j)) }); i = j + 2; continue; }
      }
      if (c === "[") {
        let k = i + 1;
        while (k < s.length && s[k] !== "]") k += s[k] === "\\" ? 2 : 1;
        if (s[k] === "]" && s[k + 1] === "(") {
          const e = s.indexOf(")", k + 2);
          const href = e > 0 ? s.slice(k + 2, e) : "";
          if (e > 0 && SAFE_URL.test(href)) {
            flush();
            out.push({ t: "a", href, kids: parseCell(s.slice(i + 1, k)) });
            i = e + 1;
            continue;
          }
        }
      }
      buf += c;
      i++;
    }
    flush();
    return out;
  }

  function nodesText(nodes) {
    return nodes.map((n) => (n.t === "text" || n.t === "code" ? n.v : n.t === "br" ? "\n" : nodesText(n.kids))).join("");
  }

  // A threat's cells repeat on each of its control rows, so cache the text of each cell.
  // buildTable() empties the cache, so it holds only the cells of the current table.
  const textCache = new Map();

  /** The plain text of a cell, as it reads on screen. */
  function cellText(s) {
    let t = textCache.get(s);
    if (t === undefined) {
      t = nodesText(parseCell(s));
      textCache.set(s, t);
    }
    return t;
  }

  return { buildTable, parseCell, displayNodes, cellText, linkAllowed, isThreatModel, markdownRows, COLUMNS, FACETS, COVERAGE };
})();

if (typeof module !== "undefined" && module.exports) module.exports = BomThreats;
