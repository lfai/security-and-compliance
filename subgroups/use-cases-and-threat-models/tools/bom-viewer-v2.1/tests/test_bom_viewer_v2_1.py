"""Tests for BOM viewer v2.

Run from the repository root:
    python -m pytest subgroups/use-cases-and-threat-models/tools/bom-viewer-v2.1/tests -q

The model and view tests run src/model.js, src/views.js and src/app.js in Node.js, with
v1's src/analysis.js. They build small BOMs in the test itself, so they need no other
files. They look for `node` on the PATH, then (on Windows) in WSL, and are skipped when
neither has it.

These tests check what v2 does with the BOMs: the counts, the links, the notes about the
loaded set, and that BOM text is escaped. They do not click through the page in a browser.
The file picker, drag and drop, the CSV download and printing are checked by hand.
"""

import copy
import json
import os
import re
import shutil
import subprocess
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
VIEWER = os.path.dirname(HERE)
sys.path.insert(0, VIEWER)

import build_viewer_v2_1  # noqa: E402

MODEL_SCRIPTS = [build_viewer_v2_1.PARTS["/*__ANALYSIS_JS__*/"], build_viewer_v2_1.PARTS["/*__MODEL_JS__*/"]]

SYSTEM_ID = "11111111-1111-4111-8111-111111111111"


def system_bom():
    """A small system BOM: two zones with a boundary between them, two components, an actor, a flow, a use case."""
    return {
        "specFormat": "CycloneDX", "specVersion": "2.0", "serialNumber": "urn:uuid:" + SYSTEM_ID, "version": 1,
        "definitions": {
            "components": [
                {"refId": "component:model", "type": "machine-learning-model", "name": "Model"},
                {"refId": "component:app", "type": "application", "name": "App"},
            ],
            "useCases": [{"refId": "usecase:main", "name": "Main", "description": "The main use case",
                          "mainFlow": [{"number": 1, "description": "The user asks", "actor": "actor:user"},
                                       {"number": 2, "description": "The model answers", "actor": "component:model"}]}],
        },
        "blueprints": [{
            "refId": "blueprint:test", "name": "Test system",
            "zones": [{"refId": "zone:a", "name": "Zone A", "type": "functional"}, {"refId": "zone:b", "name": "Zone B", "type": "deployment"}],
            "boundaries": [{"refId": "boundary:ab", "name": "A to B", "type": "functional", "zones": ["zone:a", "zone:b"]}],
            "actors": [{"refId": "actor:user", "zone": "zone:b", "party": {"refId": "party:user", "roles": [{"name": "user", "description": "A user"}]}}],
            "flows": [{"refId": "flow:ask", "name": "The user asks", "source": "actor:user", "destination": "component:model", "type": "data", "sequence": 1}],
            "relationships": [{"ref": "zone:a", "aggregates": ["component:model"]}, {"ref": "zone:b", "aggregates": ["component:app"]}],
            "useCases": [{"ref": "usecase:main", "flows": ["flow:ask"]}],
        }],
    }


def tm_bom(use_case="usecase:main", threats=("t1", "t2"), control_name="Encrypt the channel"):
    """A small TM-BOM. Threat t1 is named by the risk, t2 is not. Requirement s:2 has no control."""
    all_threats = {
        "t1": {"refId": "threat:t1", "name": "Threat one", "description": "d", "origin": "adversarial", "source": "test",
               "categories": [{"taxonomy": "STRIDE", "category": "tampering"}, {"taxonomy": "MAESTRO", "category": "data-operations"}],
               "weaknesses": [{"ref": "weakness:cwe-311"}], "affects": ["component:model", "flow:ask", "boundary:ab"], "mitigations": ["control:c1"]},
        "t2": {"refId": "threat:t2", "name": "Threat two", "description": "d", "origin": "accidental", "source": "test",
               "categories": [{"taxonomy": "STRIDE", "category": "spoofing"}],
               "weaknesses": [], "affects": ["component:app"], "mitigations": ["control:c1"]},
        "t3": {"refId": "threat:t3", "name": "Threat three", "description": "d", "origin": "adversarial", "source": "test",
               "categories": [{"taxonomy": "STRIDE", "category": "denial-of-service"}],
               "weaknesses": [], "affects": ["component:app"], "mitigations": ["control:c1"]},
    }
    return {
        "specFormat": "CycloneDX", "specVersion": "2.0", "serialNumber": "urn:uuid:" + format(sum(map(ord, use_case)) % 10**8, "08d") + "-2222-4222-8222-222222222222", "version": 1,
        "metadata": {"properties": [{"name": "lfai:threat-model:system-bom", "value": "urn:cdx:" + SYSTEM_ID + "/1"},
                                    {"name": "lfai:threat-model:use-case", "value": use_case}]},
        "definitions": {
            "weaknesses": [{"refId": "weakness:cwe-311", "name": "Missing Encryption", "identifiers": [{"scheme": "cwe", "value": "CWE-311"}]}],
            "standards": [{"refId": "standard:s", "name": "Standard S", "requirements": [
                {"refId": "req:s:1", "identifier": "S-1", "title": "Requirement one"},
                {"refId": "req:s:2", "identifier": "S-2", "title": "Requirement two"}]}],
        },
        "threats": {"threats": [all_threats[t] for t in threats], "threatScenarios": []},
        "controls": [{"refId": "control:c1", "name": control_name, "category": "preventive", "status": "recommended",
                      "appliesTo": ["component:model"], "satisfies": ["req:s:1"]}],
        "risks": {"risks": [{"refId": "risk:r1", "name": "A risk", "statement": "s", "relatedThreats": ["threat:t1"], "affects": ["component:model"],
                             "inherentRisk": {"likelihood": {"level": "high"}, "impacts": [{"level": "low"}, {"level": "major"}]},
                             "responses": [{"strategy": "reduce", "controls": ["control:c1"]}], "status": "identified"}],
                  "damageScenarios": []},
        "annotations": [],
    }


def as_file(name, doc):
    return {"name": name, "text": json.dumps(doc)}


def node_command():
    if shutil.which("node"):
        return ["node", "-"]
    if os.name == "nt" and shutil.which("wsl"):
        probe = subprocess.run(["wsl", "-e", "bash", "-ic", "command -v node"], capture_output=True, text=True)
        if probe.returncode == 0 and probe.stdout.strip():
            return ["wsl", "-e", "bash", "-ic", "node -"]
    return None


def run_node(source_files, req, runner, prefix=""):
    """Run the given script files, then `runner`, with REQ set to `req`. Return what the runner prints."""
    cmd = node_command()
    if not cmd:
        pytest.skip("Node.js not found on the PATH or in WSL")
    program = prefix + "".join(build_viewer_v2_1.read_text(p) + "\n" for p in source_files)
    program += "const REQ = " + json.dumps(req, ensure_ascii=False) + ";\n" + runner
    proc = subprocess.run(cmd, input=program.encode("utf-8"), capture_output=True, timeout=300)
    out = proc.stdout.decode("utf-8", errors="replace")
    assert proc.returncode == 0 and "@@RESULT@@" in out, proc.stderr.decode("utf-8", errors="replace")[-3000:]
    return json.loads(out.split("@@RESULT@@", 1)[1])


MODEL_RUNNER = r"""
const out = REQ.cases.map((files) => {
  try {
    const r = BomModel.build(files.map((f) => ({ name: f.name, doc: JSON.parse(f.text) })));
    const d = r.data, n = (k) => d[k].length;
    return { ok: true, notes: r.notes,
      counts: { zones: n("zones"), boundaries: n("boundaries"), components: n("components"), actors: n("actors"), flows: n("flows"),
        usecases: n("usecases"), threats: n("threats"), controls: n("controls"), risks: n("risks"), requirements: n("requirements"), weaknesses: n("weaknesses") },
      threatIds: d.threats.map((t) => t.id), controlIds: d.controls.map((c) => c.id), mitigations: d.threats.map((t) => [t.id, t.mitigations]),
      riskImpact: d.risks.map((r) => [r.likelihood, r.impact]), sources: d.sources.map((s) => s.role) };
  } catch (e) { return { ok: false, error: e.message }; }
});
process.stdout.write("\n@@RESULT@@" + JSON.stringify(out));
"""


def build_model(*cases):
    """Run BomModel.build on each case, a list of files. Return one result per case."""
    return run_node(MODEL_SCRIPTS, {"cases": list(cases)}, MODEL_RUNNER)


# A stand-in for the page, so the real scripts of the built page can run in Node.js without a browser.
PAGE_STUB = r"""
const els = {};
const mk = (id) => els[id] || (els[id] = { id, _h: "", hidden: false, disabled: false, dataset: {}, style: {}, children: [],
  classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, focus() {}, setSelectionRange() {}, closest() { return null; },
  append(...k) { this.children.push(...k); }, replaceChildren() { this.children = []; }, addEventListener() {}, scrollTop: 0,
  set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h; }, set textContent(v) { this._h = String(v); }, get textContent() { return this._h; } });
global.document = { getElementById: (id) => mk("#" + id), querySelector: (s) => mk(s), querySelectorAll: () => [], addEventListener() {},
  documentElement: { setAttribute() {}, removeAttribute() {}, getAttribute() { return null; } },
  body: { classList: { add() {}, remove() {} } },
  createElement: () => ({ children: [], _h: "", setAttribute() {}, append(...k) { this.children.push(...k); }, addEventListener() {},
    set textContent(v) { this._h = v; }, get textContent() { return this._h; }, click() {}, remove() {} }) };
global.window = global;
global.addEventListener = () => {};
global.URL = { createObjectURL: () => "" };
global.Blob = function (parts) { globalThis.__csv = parts.join(""); };
"""

PAGE_RUNNER = r"""
const vm = require("vm");
for (const s of REQ.scripts) vm.runInThisContext(s);
BomViewer.load(REQ.files);
const out = { status: els["#status"]._h, messages: els["#messages"].children.map((b) => b.children[0] && b.children[0]._h),
  emptyShown: !els["#empty"].hidden, appShown: !els["#app"].hidden, views: {}, checks: null, csv: null };
if (!els["#app"].hidden) {
  const V = BomViews._test.views;
  for (const n of Object.keys(V)) {
    try { V[n](); const h = els["#main"]._h; out.views[n] = { undef: /undefined|NaN|\[object/.test(h), raw: /<img |<script/i.test(h) }; }
    catch (e) { out.views[n] = { error: e.message }; }
  }
  out.side = els["#side"]._h;
  V.overview(); out.overview = els["#main"]._h;
  V.threats(); out.threats = els["#main"]._h;
  out.archInfo = Object.fromEntries((REQ.arch || []).map((id) => [id, BomViews._test.archInfo(id)]));
  out.checks = BomViews._test.checks().map((c) => ({ title: c.title, ids: c.ids }));
  if (REQ.csv) { V.exportV(); out.export = els["#main"]._h; els["#csv"].onclick(); out.csv = globalThis.__csv; }
}
process.stdout.write("\n@@RESULT@@" + JSON.stringify(out));
"""


def page_scripts():
    """The scripts of the built page, as the browser runs them."""
    page = build_viewer_v2_1.read_text(build_viewer_v2_1.OUTPUT)
    return re.findall(r"<script>(.*?)</script>", page, re.S)


def run_page(files, csv=False, arch=()):
    """Load the files into the built page, as Add BOMs would, and report what it shows. Each call is a fresh page.

    `arch` lists architecture item IDs: for each, the result has the details shown under the diagram when it is selected.
    """
    return run_node([], {"scripts": page_scripts(), "files": files, "csv": csv, "arch": list(arch)}, PAGE_RUNNER, prefix=PAGE_STUB)


# ---------------------------------------------------------------- the build

def test_viewer_is_up_to_date():
    assert build_viewer_v2_1.main(["--check"]) == 0, "run build_viewer_v2_1.py and commit bom-viewer-v2.1.html"


def test_viewer_loads_nothing_from_the_network():
    page = build_viewer_v2_1.read_text(build_viewer_v2_1.OUTPUT)
    head = page[:page.index("</head>")]
    assert "default-src 'none'" in head
    for needle in ("<script src", "<link ", "@import", "fetch(", "XMLHttpRequest"):
        assert needle not in page, needle
    # The catalogue titles and links are data (shown as text, never loaded). Check them apart from the code.
    start = page.index("window.BOM_CATALOGUES = ")
    code = page[:start] + page[page.index(";\n", start):]
    assert sorted(set(re.findall(r"https?://[^\s\"'<>)$]+", code))) == ["https://capec.mitre.org/data/definitions/", "https://cwe.mitre.org/data/definitions/"]


# ---------------------------------------------------------------- the model

def test_model_counts_and_links():
    got = build_model([as_file("system.json", system_bom()), as_file("tm.json", tm_bom())])[0]
    assert got["ok"], got
    assert got["counts"] == {"zones": 2, "boundaries": 1, "components": 2, "actors": 1, "flows": 1, "usecases": 1,
                             "threats": 2, "controls": 1, "risks": 1, "requirements": 2, "weaknesses": 1}
    assert got["notes"] == []
    assert got["sources"] == ["System BOM", "Threat-model BOM"]
    # a risk with two impacts is shown at the higher one
    assert got["riskImpact"] == [["high", "major"]]


def test_the_order_files_are_added_does_not_matter():
    files = [as_file("system.json", system_bom()), as_file("tm.json", tm_bom())]
    a, b = build_model(files, list(reversed(files)))
    assert a["counts"] == b["counts"] and a["sources"] == b["sources"]


def test_same_id_with_different_content_is_kept_apart():
    """Two TM-BOMs that use one ID for different things keep both, with the use case added to the ID."""
    one = tm_bom("usecase:main", control_name="Encrypt the channel")
    other = tm_bom("usecase:other", threats=("t3",), control_name="Encrypt at rest")
    got = build_model([as_file("system.json", system_bom()), as_file("one.json", one), as_file("other.json", other)])[0]
    assert got["ok"], got
    assert sorted(got["controlIds"]) == ["control:c1@main", "control:c1@other"]
    assert any("control:c1" in n and "different content" in n for n in got["notes"]), got["notes"]
    # each threat still points at the control of its own BOM
    ties = dict((t, m) for t, m in got["mitigations"])
    assert ties["threat:t1"] == ["control:c1@main"] and ties["threat:t3"] == ["control:c1@other"], ties


def test_the_same_threat_in_two_boms_whose_control_differs_keeps_both_threats():
    """Threat t1 is word for word the same in both BOMs, but the control it points at differs, so the two are not the same threat."""
    one = tm_bom("usecase:main", threats=("t1",), control_name="Encrypt the channel")
    other = tm_bom("usecase:other", threats=("t1",), control_name="Encrypt at rest")
    got = build_model([as_file("system.json", system_bom()), as_file("one.json", one), as_file("other.json", other)])[0]
    assert got["ok"], got
    assert sorted(got["controlIds"]) == ["control:c1@main", "control:c1@other"]
    assert len(got["threatIds"]) == 2, got["threatIds"]
    assert all(any(m for m in ms) for _, ms in got["mitigations"]), got["mitigations"]


def test_identical_content_in_two_boms_is_not_counted_twice():
    one = tm_bom("usecase:main")
    other = tm_bom("usecase:other")
    got = build_model([as_file("system.json", system_bom()), as_file("one.json", one), as_file("other.json", other)])[0]
    assert got["counts"]["threats"] == 2 and got["counts"]["controls"] == 1, got["counts"]
    assert got["notes"] == []


def test_missing_or_mismatched_system_bom_is_reported():
    no_system, other_system = build_model(
        [as_file("tm.json", tm_bom())],
        [as_file("system.json", dict(system_bom(), serialNumber="urn:uuid:99999999-9999-4999-8999-999999999999")), as_file("tm.json", tm_bom())])
    assert any("No system BOM" in n for n in no_system["notes"]), no_system["notes"]
    assert any("not loaded" in n for n in no_system["notes"]), no_system["notes"]
    assert any("different system BOM" in n for n in other_system["notes"]), other_system["notes"]


def test_odd_and_partial_boms_do_not_stop_the_model():
    base = {"specFormat": "CycloneDX", "specVersion": "2.0"}
    cases = [
        [as_file("empty.json", dict(base, threats={}))],
        [as_file("only-system.json", system_bom())],
        [as_file("odd.json", dict(base, threats={"threats": [{"refId": "threat:a", "name": 5, "affects": "oops", "categories": [None, {"taxonomy": "STRIDE"}]}]},
                                  controls=[None, {"refId": "control:x", "appliesTo": {}}], risks={"risks": [{"refId": "risk:r", "inherentRisk": {"impacts": "x"}}]},
                                  annotations=[None, {"subjects": "z"}]))],
        [as_file("proto.json", dict(base, threats={"threats": [{"refId": "__proto__", "affects": ["__proto__", "constructor", "toString"]}]}))],
    ]
    for case, got in zip(cases, build_model(*cases)):
        assert got["ok"], (case[0]["name"], got)


# ---------------------------------------------------------------- the page

SAMPLE = [as_file("system.json", system_bom()), as_file("tm.json", tm_bom())]


def test_every_view_draws_the_loaded_bom():
    got = run_page(SAMPLE)
    assert got["appShown"] and not got["emptyShown"]
    assert got["status"] == "2 threats · 1 controls · 1 risks", got["status"]
    assert set(got["views"]) == {"overview", "threats", "arch", "checks", "exportV"}
    for name, v in got["views"].items():
        assert v == {"undef": False, "raw": False}, (name, v)


def test_overview_is_a_summary_and_the_navigation_lists_the_pages():
    got = run_page(SAMPLE)
    page = got["overview"]
    assert "Loaded files" in page and "system.json" in page and "tm.json" in page, page
    assert "Threats by STRIDE category" in page and "Threats by MAESTRO layer" in page, page
    assert 'class="kpi"' in page and 'data-tab="checks"' in page, page
    assert "Threats missing a STRIDE or MAESTRO tag" in page, page
    # The Overview is a summary: the detail panels are on the Threats page.
    for moved in ("Architecture at a glance", "Threats covered by framework", "Most frequent weaknesses", "References to items that are not in the loaded BOMs"):
        assert moved not in page, moved
    side = got["side"]
    for t in ("overview", "threats", "arch", "checks", "exportV"):
        assert f'data-tab="{t}"' in side, (t, side)
    assert 'aria-current="page"' in side and "disabled" not in side, side


def test_export_names_the_owasp_and_atlas_items_and_keeps_their_licences():
    tm = tm_bom()
    tm["threats"]["threats"][0]["properties"] = [
        {"name": "lfai:catalogue-item", "value": "owasp-llm-top10:LLM01:2025"},
        {"name": "lfai:catalogue-item", "value": "owasp-llm-top10:LLM99:2025"},
        {"name": "lfai:technique", "value": "AML.T0051"}]
    got = run_page([as_file("system.json", system_bom()), as_file("tm.json", tm)], csv=True)
    assert "LLM01:2025 Prompt Injection" in got["csv"], got["csv"]
    assert "LLM99:2025 (not in the catalogue)" in got["csv"], got["csv"]
    assert "AML.T0051 LLM Prompt Injection" in got["csv"], got["csv"]
    assert "CC BY-SA 4.0" in got["export"] and "Apache-2.0" in got["export"], got["export"]


def test_threats_page_shows_framework_coverage_heatmap_and_weaknesses():
    tm = tm_bom()
    tm["threats"]["threats"][0]["properties"] = [
        {"name": "lfai:catalogue-item", "value": "owasp-llm-top10:LLM01:2025"},
        {"name": "lfai:technique", "value": "AML.T0051"}]
    got = run_page([as_file("system.json", system_bom()), as_file("tm.json", tm)])
    page = got["threats"]
    assert "Threats covered by framework" in page and "MITRE ATLAS" in page, page
    assert "OWASP LLM Top 10 items by STRIDE category" in page and "LLM01:2025 Prompt Injection" in page, page
    assert "Most frequent weaknesses (CWE)" in page or "Weaknesses" not in page, page


def test_views_escape_text_from_a_bom():
    evil = "<img src=x onerror=alert(1)>"
    system = system_bom()
    system["blueprints"][0]["name"] = evil
    system["definitions"]["components"][0]["name"] = evil
    tm = tm_bom()
    tm["threats"]["threats"][0]["name"] = evil
    tm["threats"]["threats"][0]["description"] = '"><script>alert(2)</script>'
    tm["controls"][0]["name"] = evil
    tm["definitions"]["standards"][0]["name"] = evil
    got = run_page([as_file("system.json", system), as_file("tm.json", tm)])
    for name, v in got["views"].items():
        assert v == {"undef": False, "raw": False}, (name, v)


def test_csv_export_does_not_start_a_formula():
    tm = tm_bom()
    tm["threats"]["threats"][0]["name"] = '=HYPERLINK("http://example.invalid","click")'
    tm["threats"]["threats"][1]["name"] = "+1+1"
    got = run_page([as_file("system.json", system_bom()), as_file("tm.json", tm)], csv=True)
    rows = got["csv"].split("\n")
    assert rows[0].startswith('"Use case","Threat ID","Threat"'), rows[0]
    cells = got["csv"]
    assert "\"'=HYPERLINK(" in cells and "\"'+1+1\"" in cells, cells
    assert '"=HYPERLINK(' not in cells and '"+1+1"' not in cells, cells


def test_files_that_cannot_be_used_are_reported_and_the_rest_load():
    got = run_page([as_file("system.json", system_bom()),
                    {"name": "broken.json", "text": '{"specFormat": "CycloneDX", "specVersion": '},
                    as_file("other.json", {"hello": "world"}),
                    as_file("system.json", system_bom()),
                    as_file("tm.json", tm_bom())])
    text = " | ".join(got["messages"])
    assert "broken.json is not valid JSON" in text, text
    assert "other.json is not a CycloneDX 2.0 BOM" in text, text
    assert "system.json is already loaded" in text, text
    assert got["status"] == "2 threats · 1 controls · 1 risks", got["status"]


def test_nothing_loaded_shows_the_load_screen():
    got = run_page([as_file("other.json", {"hello": "world"})])
    assert got["emptyShown"] and not got["appShown"], got


def test_data_checks_report_what_the_bom_does_not_say():
    tm = tm_bom()
    tm["threats"]["threats"][1]["affects"].append("component:ghost")
    got = run_page([as_file("system.json", system_bom()), as_file("tm.json", tm)])
    checks = {c["title"]: c["ids"] for c in got["checks"]}
    assert checks["References to items that are not in the loaded BOMs"] == ["component:ghost"]
    assert checks["Threats not named by any risk"] == ["threat:t2"]
    assert checks["Standard requirements with no control"] == ["req:s:2"]
    assert checks["Controls not marked implemented"] == ["control:c1"]
    assert checks["Risks with no residual rating"] == ["risk:r1"]
    assert checks["Threats with no control"] == []
    assert checks["Threats with no MAESTRO layer"] == ["threat:t2"]
    assert checks["refIds declared more than once in the same file"] == []
    assert checks["Problems with how the loaded files fit together"] == []
    assert len(got["checks"]) == 16


def test_trust_boundary_counts_the_threats_that_name_it():
    # Threat t1 affects boundary:ab, so the Overview shows 1 threat on that boundary and no check calls it empty.
    got = run_page(SAMPLE)
    checks = {c["title"]: c["ids"] for c in got["checks"]}
    assert checks["Trust boundaries with no threat"] == []


def test_overview_lists_the_threats_that_miss_a_stride_or_maestro_tag():
    # t1 has both tags. t2 has a STRIDE category but no MAESTRO layer.
    tm = tm_bom()
    tm["threats"]["threats"][0]["categories"] = [{"taxonomy": "MAESTRO", "category": "data-operations"}]
    got = run_page([as_file("system.json", system_bom()), as_file("tm.json", tm)])
    page = got["overview"]
    panel = page[page.index("Threats missing a STRIDE or MAESTRO tag"):]
    assert "2 of 2 threats miss at least one tag: 1 with no STRIDE category, 1 with no MAESTRO layer, 0 with neither" in panel, panel
    assert 'data-id="threat:t1"' in panel and 'data-id="threat:t2"' in panel, panel
    assert 'data-thmiss="stride"' in panel and 'data-thmiss="maestro"' in panel, panel


def test_overview_says_when_no_threat_misses_a_tag():
    tm = tm_bom(threats=("t1",))
    got = run_page([as_file("system.json", system_bom()), as_file("tm.json", tm)])
    assert "The 1 threat has a STRIDE category and a MAESTRO layer." in got["overview"], got["overview"]


def test_threats_page_lists_every_threat_with_its_tags_and_mitigations():
    got = run_page(SAMPLE)
    page = got["threats"]
    assert "Showing 2 of 2 threats" in page, page
    assert re.search(r"<th>Threat</th><th>Use case</th><th>STRIDE</th><th>MAESTRO</th><th[^>]*>Risk</th><th>Affects</th><th>Mitigations</th>", page), page
    # t1 is named by the risk (high, major) and sorts first; t2 has no risk.
    assert "high, major" in page and "not rated" in page and page.index("threat:t1") < page.index("threat:t2"), page
    assert 'data-id="threat:t1"' in page and 'data-id="threat:t2"' in page and 'data-id="control:c1"' in page, page
    assert "L2: Data Operations" in page and "recommended" in page, page


def test_selecting_a_component_shows_component_and_flow_threats_with_mitigations():
    got = run_page(SAMPLE, arch=["component:model", "flow:ask", "component:app", "zone:a", "boundary:ab"])
    model = got["archInfo"]["component:model"]
    assert "<th>Component</th><th>Threat</th><th>Mitigation</th>" in model, model
    assert "<th>Flow</th><th>Threat</th><th>Mitigation</th>" in model, model
    # t1 affects the model and the flow, so it shows in both tables, with its control.
    comp, flows = model.split("<th>Flow</th>", 1)
    assert 'data-id="threat:t1"' in comp and 'data-id="control:c1"' in comp, comp
    assert 'data-id="flow:ask"' in flows and 'data-id="threat:t1"' in flows, flows
    # The flow lists its own threats, then the components at each end.
    flow = got["archInfo"]["flow:ask"]
    assert flow.index("<th>Flow</th><th>Threat</th><th>Mitigation</th>") < flow.index("<th>Component</th><th>Threat</th><th>Mitigation</th>"), flow
    # The app has t2, and no flow goes in or out of it.
    app = got["archInfo"]["component:app"]
    assert 'data-id="threat:t2"' in app and "Flows in or out, their threats and mitigations (0 items, 0 threats)" in app, app
    assert "Components in this zone" in got["archInfo"]["zone:a"]
    assert "Trust boundary threats and mitigations (1 item, 1 threat)" in got["archInfo"]["boundary:ab"]
    for html in got["archInfo"].values():
        assert "undefined" not in html and "NaN" not in html, html


def test_a_refid_declared_twice_in_one_file_is_reported():
    tm = tm_bom()
    tm["controls"].append(dict(tm["controls"][0], name="A second control with the same refId"))
    got = run_page([as_file("system.json", system_bom()), as_file("tm.json", tm)])
    checks = {c["title"]: c["ids"] for c in got["checks"]}
    assert checks["refIds declared more than once in the same file"] == ["tm.json: control:c1"], checks


def test_a_trust_boundary_lists_the_flows_that_cross_it():
    # flow:ask goes from the user (zone B) to the model (zone A), so it crosses boundary:ab.
    got = run_page(SAMPLE, arch=["boundary:ab"])
    html = got["archInfo"]["boundary:ab"]
    assert "Flows that cross this boundary (1 item, 1 threat)" in html and 'data-id="flow:ask"' in html, html


def test_pages_set_no_inline_colours():
    """Colours come from the tokens in shell.html, so light and dark mode and the palette stay in one place."""
    src = build_viewer_v2_1.read_text(build_viewer_v2_1.PARTS["/*__VIEWS_JS__*/"])
    assert not re.search(r"#[0-9a-fA-F]{6}\b", src), "views.js must not contain hex colours"
    for m in re.finditer(r'style="([^"]*)"', src):
        assert all(d.strip().startswith("--") for d in m.group(1).split(";") if d.strip()), m.group(0)


def test_notes_about_the_loaded_files_are_a_data_check_not_a_banner():
    got = run_page([as_file("tm.json", tm_bom())])
    checks = {c["title"]: c["ids"] for c in got["checks"]}
    found = checks["Problems with how the loaded files fit together"]
    assert any("No system BOM" in n for n in found), found
    assert not any("No system BOM" in (m or "") for m in got["messages"]), got["messages"]
