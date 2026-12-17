# BOM viewer v2.1

> **v2.1 changes three pages: Overview, Architecture and Export.** The other pages (Explorer, Use cases, Heatmap, Risks, Standards) are greyed out ("soon") in the navigation. Their code is still in `src/views.js`, but they have not been reworked for v2.1.
>
> **v2.0 is still part of this repository** in [`../bom-viewer-v2/`](../bom-viewer-v2/) and is unchanged. If you want to merge elements of v2.0 into this version, such as the Explorer, Use cases, Heatmap, Risks or Standards pages, take them from there. v1 in [`../bom-viewer/`](../bom-viewer/README.md) is also unchanged.
>
> What is new in v2.1:
>
> - **Overview.** Loaded files, a "Threat-modelling use cases" panel with the number of use cases and threats, threats by STRIDE category and by MAESTRO layer (L1 to L7), and one panel per use case with a STRIDE and a MAESTRO donut. Then Architecture at a glance, the OWASP framework by STRIDE heatmap next to the most frequent weaknesses, and threats covered by framework. The page content is kept to a 1,100 px column, and the navigation panel is on the left. The colours follow the IBM Carbon palette.
> - **Architecture.** The details panel under the diagram now also lists the mitigation controls (with their status) for the selected component, actor, flow, zone, boundary or threat.
> - **Export.** One row per threat, with the original v2 column order, plus OWASP LLM, Agentic, API and Web names, MITRE ATLAS names, and new columns: Description, Origin, Source, CWE IDs, CVE, Attack patterns (CAPEC) and Control status. The table scrolls sideways when it does not fit. A licence panel lists the catalogues used. The CVE column is filled when a BOM contains a CVE ID, and shows "-" otherwise (the sample BOMs have none).

BOM viewer v2 is a standalone web page for exploring a CycloneDX 2.0 system BOM and its threat-model BOMs (TM-BOMs). It joins the data sets so you can follow an item from the architecture to its threats, to the controls and standard requirements, and to the risks. It needs no install, no server and no network.

v2 sits next to [v1](../bom-viewer/README.md) and does not replace it. Which features of v1 move into v2 is decided once the group has agreed the UI overview (see [How v2 relates to v1](#how-v2-relates-to-v1)).

## Use the viewer

1. Open `bom-viewer-v2.1.html` in a browser. Double-click it, or drag it into a browser window.
2. Select **Add BOMs**, or drop the JSON files on the page.
3. Add one system BOM and any number of TM-BOMs.

You can add or remove files at any time, and the views update. Select **×** on a file to remove it, or **Clear** to remove all files. If a file cannot be used (not valid JSON, not a CycloneDX 2.0 BOM, or already loaded), the page says which file and why, and carries on with the others. If the TM-BOMs were made from a system BOM that is not loaded, or two TM-BOMs use the same ID for different content, a note says so.

### The views

| Tab | Status | What it shows |
|---|---|---|
| Overview | Changed in v2.1 | A summary: loaded files, use cases and threat totals, threats by STRIDE category and MAESTRO layer, and a table of the threats that miss a STRIDE or MAESTRO tag. Select a threat to see its details, or open the missing threats in the Threats page. |
| Threats | New in v2.1 | One table of every threat, with its use case, STRIDE and MAESTRO tags, the items it affects and its mitigations. You can search it and filter it by use case, STRIDE category, MAESTRO layer or missing tag. Under the table: per-use-case donuts, the OWASP framework heatmap, the most frequent weaknesses and the threats covered by framework. |
| Architecture | Changed in v2.1 | The system drawn by zone, with trust boundaries in red. Boxes, flows and boundaries show how many threats affect them. A drop-down highlights the path of one use case. When you select an item, tables under the diagram show Component, Threat and Mitigation, and Flow, Threat and Mitigation. |
| Export | Changed in v2.1 | One row per threat, joined across the data sets, with a sideways-scrolling table. Download as CSV, or print. |
| Explorer, Use cases, Heatmap, Risks, Standards | Greyed out ("soon") | Not reworked yet. The v2.0 versions are in `../bom-viewer-v2/`. |

### The details panel

Select a name with a coloured left border, a numbered box in a diagram, or a number on a trust boundary. The panel shows the item and everything linked to it, grouped by type. For a component it also shows links reached through its threats: controls, requirements and risks. **Back** returns to the previous item.

Border colours: red for threats, green for controls, amber for risks, purple for requirements and weaknesses, blue for architecture items.

### Data checks

The table at the bottom of the Overview runs 12 checks on whatever is loaded, such as threats that no risk names, requirements with no control, items with no threat, and references that cannot be followed. Each is marked **Look** or **Clear**, and **Show** lists the items. A finding describes the BOM data, not the system. The BOMs may be incomplete, or the gap may be intended.

### Your data stays on your computer

The page reads the BOM files in the browser. Its Content Security Policy blocks every network request, so it cannot send the BOM contents anywhere. Every piece of BOM text is escaped before it is shown. Links to the CWE and CAPEC websites are made only for numeric IDs and open in a new tab only when you select them. CSV cells that start with `=`, `+`, `-` or `@` are written with a leading quote, so a spreadsheet does not run them as formulas.

### Browsers

Written for current Chrome, Edge, Firefox and Safari, but only tested so far in a script and in a preview panel. See [Limits](#limits).

## How it works

```
BOM files --read in the browser--> src/app.js   (the same loading code as v1)
                                      |
                  src/analysis.js (v1's file, reused) says which file is a system BOM
                                      |
                        src/model.js  builds one data object
                                      |
                        src/views.js  draws every view from it
```

- `src/app.js` loads files the way v1's `app.js` does: file picker, drag and drop, replace a file of the same name, skip a duplicate, and show a message for a problem file.
- `src/analysis.js` is **v1's file**. `build_viewer_v2_1.py` reads it from `../bom-viewer/src/`, so there is no second copy to keep in step. v2 uses only `isCycloneDx2`, `docRole` and `useCaseOf` from it.
- `src/model.js` turns the loaded BOMs into one data object: the architecture from the system BOM, and threats, controls, risks, scenarios, standards and review notes from the TM-BOMs. It reads only. It does not change or validate the BOMs, and missing sections count as empty.
- `src/views.js` builds a graph in which every item links to the items it names by `refId`, and draws the views from that graph. Counts come from the links, so they follow the loaded data.

Rules the page follows:

- An actor that a component realises (for example the Safety Agent) counts as the same item as the component, so its threats are counted once.
- When two TM-BOMs use the same ID for different content, both are kept and the use case is added to the ID in each. The Overview then reads, for example, "18 controls (17 unique IDs)".
- Risk levels follow the CycloneDX 2.0 scales: likelihood very-low to certain, impact negligible to catastrophic. If a risk lists several impacts, the highest is used.
- "Not named by any risk" counts only threats that a risk lists in `relatedThreats`.
- The Architecture layout is computed. Zones that contain other zones become a group of columns, and groups are ordered so that zones joined by a trust boundary sit next to each other. Flows with an end that is not in a zone are not drawn, and the page says how many.

## How v2 relates to v1

v1 is built from its own `src/` by `build_viewer.py`, has tests, and stays unchanged. v2 has its own build script, `build_viewer_v2_1.py`, which only reads v1's `analysis.js`. `build_viewer.py` does not read or change v2, and v1's tests do not cover it.

v1's features can be merged into v2 once the group has decided on the UI overview. The main ones are the map views (Documents, Elements, Schema), the threats table with its search and filters, the CWE and CAPEC catalogue titles and links, Download HTML, and the parity tests against the Python skill scripts. How to merge them (one viewer, or extra views inside v2) is a decision for after the overview is agreed.

## Change the viewer

| File | Purpose |
|---|---|
| `bom-viewer-v2.1.html` | The built viewer. Do not edit it by hand. |
| `build_viewer_v2_1.py` | Builds `bom-viewer-v2.1.html` from `src/` and v1's `analysis.js`. |
| `src/shell.html` | The page: the bar, the load screen, the styles and the content security policy. |
| `src/app.js` | Loading files, drag and drop, and showing the views. |
| `src/model.js` | Builds the data object from the loaded BOMs. |
| `src/views.js` | The views, the details panel, the data checks and the CSV export. |

After you change any file in `src/`, or v1's `analysis.js`, rebuild and commit `bom-viewer-v2.1.html`:

```sh
python subgroups/use-cases-and-threat-models/tools/bom-viewer-v2.1/build_viewer_v2_1.py
```

To check that the built file is current: `build_viewer_v2_1.py --check`. The build uses only the Python standard library.

### Run the tests

Run the tests from the repository root:

```sh
python -m pytest subgroups/use-cases-and-threat-models/tools/bom-viewer-v2.1/tests -q
```

The tests need pytest and Node.js. They look for `node` on the PATH and then, on Windows, in WSL, and are skipped when neither has it. They build small BOMs in the test itself, so they need no other files. They check these things:

| Test | What it checks |
|---|---|
| Up to date | `bom-viewer-v2.1.html` matches a fresh build. |
| Offline | The page loads nothing from the network, and its only web addresses are the CWE and CAPEC link templates. |
| Model | Counts and links for a system BOM and a TM-BOM, the same result in any file order, the same ID with different content kept apart, identical content not counted twice, and notes for a missing or mismatched system BOM. |
| Odd input | Partial BOMs, wrong types and IDs like `__proto__` do not stop the model. |
| Views | All eight views draw the loaded BOMs, BOM text with HTML in it is escaped, and the CSV export does not start a spreadsheet formula. |
| Loading | A file that is not valid JSON, not CycloneDX 2.0, or already loaded is reported and the rest still load. |
| Data checks | The checks find the gaps planted in the test BOMs, and a trust boundary named by a threat is not reported as empty. |

They do not click through the page in a browser. The file picker, drag and drop, the CSV download and printing are checked by hand.

## Limits

- **Not yet tested in a full browser.** The model gives the same data as the earlier design preview for the three Clinician Scribe BOMs. All eight views were run in a script against those BOMs and against broken, partial and hostile inputs, with no errors and no unescaped text. The loaded Overview and Architecture views were looked at in a preview panel. The file picker, drag and drop, the CSV download and the print layout have not been tried in Chrome, Edge, Firefox or Safari.
- **The tests are new and have not been run under pytest yet.** `tests/test_bom_viewer_v2_1.py` was written in the style of v1's tests. Its 19 tests were run with a small stand-in runner, because pytest could not be installed where they were written, and all passed. Run them with pytest on your own machine and fix anything that differs.
- The Architecture layout suits zones joined in a line, as in the sample. A BOM with many zones, or with boundaries between zones that are not neighbours, will need its layout checked.
- All controls in the sample have the status "recommended" and the risks have no residual rating. The page shows what the BOMs say, so it cannot show what is implemented. That is a gap in the sample data, not in the page.
- v2 does not validate BOMs against the schema. To check a BOM before you share it, run `validate_bom.py` from the cyclonedx skill.
