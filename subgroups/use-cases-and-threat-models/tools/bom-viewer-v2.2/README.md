# BOM viewer v2.2

> **v2.2 has five pages: Overview, Threats, Architecture, Data checks and Export, and it can edit the threats, controls and risks of TM-BOMs.** v2.2 started as a copy of [`../bom-viewer-v2.1/`](../bom-viewer-v2.1/README.md), which is unchanged. The v2.0 pages that v2.2 does not show (Explorer, Use cases, Heatmap, Risks, Standards) are in [`../bom-viewer-v2/`](../bom-viewer-v2/), which is also unchanged. v1 in [`../bom-viewer/`](../bom-viewer/README.md) is unchanged too.
>
> What the viewer must do, with acceptance criteria and a test for each requirement, is in [REQUIREMENTS.md](REQUIREMENTS.md).
>
> What is new in v2.2, compared with v2.1:
>
> - **Edit TM-BOMs.** Open a threat, control or risk of a TM-BOM and select **Edit**. Change its fields, its STRIDE and MAESTRO tags, and its links. The data checks run again after each change. **Undo** and **Redo** step through the changes. **Files** then downloads each changed file. See [Edit a TM-BOM](#edit-a-tm-bom).
> - **A new design.** A slim header with the page tabs, a **Files** menu and a theme button. Light and dark mode, following the computer's setting. Sections separated by space instead of boxes. One accent colour, one alert colour, and one colour per use case, from a validated palette. All colours are tokens in `src/shell.html`.
> - **Overview.** A summary: totals, threats by STRIDE category and MAESTRO layer split by use case, the threats that miss a STRIDE or MAESTRO tag, and the loaded files.
> - **Threats.** One table of every threat, with its use case, tags, risk, what it affects and its mitigations. You can search, filter and sort it. Under the table: framework coverage, the most frequent weaknesses and the OWASP LLM heatmap.
> - **Architecture.** Each flow has one line per use case, in that use case's colour. Selecting an item shows **Component | Threat | Mitigation** and **Flow | Threat | Mitigation** tables under the diagram. A trust boundary also lists the flows that cross it.
> - **Data checks.** 16 checks on the loaded BOMs, grouped, with a count in the navigation. Notes about the loaded set, such as a missing system BOM, are a check here instead of a banner. New checks: threats with no STRIDE category, threats with no MAESTRO layer, and `refId`s declared twice in one file.
> - **Export.** One row per threat, with OWASP and MITRE ATLAS names from the repo's catalogues, and the licence of each catalogue used.

BOM viewer v2 is a standalone web page for exploring a CycloneDX 2.0 system BOM and its threat-model BOMs (TM-BOMs). It joins the data sets so you can follow an item from the architecture to its threats, to the controls and standard requirements, and to the risks. It needs no install, no server and no network.

v2 sits next to [v1](../bom-viewer/README.md) and does not replace it. Which features of v1 move into v2 is decided once the group has agreed the UI overview (see [How v2 relates to v1](#how-v2-relates-to-v1)).

## Use the viewer

1. Open `bom-viewer-v2.2.html` in a browser. Double-click it, or drag it into a browser window.
2. Select **Add BOMs**, or drop the JSON files on the page.
3. Add one system BOM and any number of TM-BOMs.

You can add or remove files at any time from the **Files** menu, and the pages update. Select **×** on a file to remove it, or **Clear all** to remove all files. If a file cannot be used (not valid JSON, not a CycloneDX 2.0 BOM, or already loaded), the page says which file and why, and carries on with the others. If the TM-BOMs were made from a system BOM that is not loaded, or two TM-BOMs use the same ID for different content, the **Data checks** page says so.

### The pages

| Page | What it shows |
|---|---|
| Overview | Totals for use cases, threats, controls, risks and data checks. Threats by STRIDE category and MAESTRO layer, split by use case: select a row to list those threats. The threats that miss a STRIDE or MAESTRO tag. The loaded files. |
| Threats | One row per threat: use case, STRIDE, MAESTRO, risk (likelihood and impact of the highest risk that names it), what it affects, and its mitigations with their status. Search, filter by use case, tag or missing tag, and sort by risk, name, use case or BOM order. Then framework coverage, the most frequent weaknesses and the OWASP LLM Top 10 heatmap. |
| Architecture | The system drawn by zone, with trust boundaries as red dashed lines. Each flow has one line per use case. Dots on a box show which use cases reach it. Numbers count the threats on each item. Select a use case to dim the rest. Select an item to see its threats and mitigations under the diagram. The diagram fits the page width; **+** and **−** zoom, and **Full view** fills the window with the diagram above the details. |
| Data checks | 16 checks on the loaded BOMs, grouped into loaded files, references and IDs, threat model, architecture, and controls and risks. Each is marked **Look** or **Clear**, with the items found. |
| Export | One row per threat, joined across the data sets. Download as CSV, or print. |

### The details drawer

Select any linked name (shown in the accent colour) to open its details in a drawer on the right. The drawer shows the item's facts and everything linked to it, grouped by type. For a component it also shows links reached through its threats: controls, requirements and risks. **Back** returns to the previous item. **Close** or the Escape key closes the drawer.

On the Architecture page, the details of a component, actor, flow, zone or trust boundary show under the diagram instead, so the diagram stays in view.

### Edit a TM-BOM

This is the first step of requirement U4 in [REQUIREMENTS.md](REQUIREMENTS.md). You can edit the threats, controls and risks of a TM-BOM. The system BOM and the other parts of a TM-BOM are read-only.

1. Open a threat, control or risk, for example from the **Threats** page.
2. Select **Edit** in the details drawer.
3. Change the fields. Select **Add…** under a link field to add a link, and **✕** to remove one.
4. Select **Apply changes**. The pages and the data checks update.
5. Open **Files** and select **Download changed files**, or **Download** next to one file.
6. Replace the original file with the downloaded copy.
7. Run `validate_bom.py` on it to check it against the CycloneDX 2.0 schema.

What the form does:

| Topic | Behaviour |
|---|---|
| Fields | Threat: name, description, origin, STRIDE categories, MAESTRO layers, affects, mitigations and weaknesses. Control: name, description, category, status, applies to, and satisfies. Risk: name, statement, inherent likelihood and impact, status, response strategy and controls, related threats, and affects. |
| Allowed values | Lists and tags offer only the values of the CycloneDX 2.0 schema. A required field that is empty, or a value the schema does not allow, is an error, and **Apply changes** stays off. |
| Links | A link can point only at an item the same TM-BOM declares. When the TM-BOM declares no component, actor or flow, the form offers those of the loaded system BOM. A link to an item that is not declared is shown as a broken link. |
| Warnings | A change that a data check would report, such as removing the last control of a threat, is allowed. The form shows a warning next to the field. |
| Values it keeps | A custom value (for example a custom control category) is kept unless you change it. A risk with more than one impact, or with no response, cannot have those fields edited here. Fields the form does not show are never changed. |
| Undo | **Undo** and **Redo** in the header, or Ctrl+Z and Ctrl+Y outside a text field. |
| Saving | The browser downloads a new copy; it cannot write over the original file. The copy keeps the key order, indent and line endings of the original, so a `git diff` shows only the edited lines. By default the download adds 1 to `version` and sets `metadata.timestamp`, because CycloneDX expects a new version for each change to a BOM. Clear the box in **Files** to keep them as they are. |
| Warnings on leave | The page asks before it closes while a file has changes that were not downloaded. |

When the same item is in two TM-BOMs, the edit changes only the file it was opened from, and the form says so. The other TM-BOM keeps its copy, and the **Data checks** page then reports the ID clash.

### Data checks

The **Data checks** page runs 16 checks on whatever is loaded, such as threats with no STRIDE category, threats that no risk names, items with no threat, and references that cannot be followed. A finding describes the BOM data, not the system. The BOMs may be incomplete, or the gap may be intended. The viewer does not check the BOMs against the CycloneDX schema. To do that, run `validate_bom.py` from the cyclonedx skill.

### Your data stays on your computer

The page reads the BOM files in the browser. Its Content Security Policy blocks every network request, so it cannot send the BOM contents anywhere. Every piece of BOM text is escaped before it is shown, and tooltips set their text as plain text. Links to the CWE and CAPEC websites are made only for numeric IDs and open in a new tab only when you select them. CSV cells that start with `=`, `+`, `-` or `@` are written with a leading quote, so a spreadsheet does not run them as formulas.

### Browsers

Written for current Chrome, Edge, Firefox and Safari. The pages have been rendered in Edge in light and dark mode with the Clinician Scribe BOMs. See [Limits](#limits).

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
- `src/analysis.js` is **v1's file**. `build_viewer_v2_2.py` reads it from `../bom-viewer/src/`, so there is no second copy to keep in step. v2 uses only `isCycloneDx2`, `docRole` and `useCaseOf` from it.
- `src/model.js` turns the loaded BOMs into one data object: the architecture from the system BOM, and threats, controls, risks, scenarios, standards and review notes from the TM-BOMs. It reads only. It does not change or validate the BOMs, and missing sections count as empty.
- `src/edit.js` reads a threat, control or risk of a TM-BOM into the edit form, checks the new values against the CycloneDX 2.0 rules for those fields, writes only the changed fields, and writes the file back in its own layout. `src/app.js` keeps the undo history and the download.
- `src/views.js` builds a graph in which every item links to the items it names by `refId`, and draws the views from that graph. Counts come from the links, so they follow the loaded data.

Rules the page follows:

- An actor that a component realises (for example the Safety Agent) counts as the same item as the component, so its threats are counted once.
- When two TM-BOMs use the same ID for different content, both are kept and the use case is added to the ID in each. The **Data checks** page lists those IDs under "Control IDs used in more than one threat-model BOM with different content".
- Risk levels follow the CycloneDX 2.0 scales: likelihood very-low to certain, impact negligible to catastrophic. If a risk lists several impacts, the highest is used.
- "Not named by any risk" counts only threats that a risk lists in `relatedThreats`.
- The Architecture layout is computed. Zones that contain other zones become a group of columns, and groups are ordered so that zones joined by a trust boundary sit next to each other. Flows with an end that is not in a zone are not drawn, and the page says how many.

## How v2 relates to v1

v1 is built from its own `src/` by `build_viewer.py`, has tests, and stays unchanged. v2 has its own build script, `build_viewer_v2_2.py`, which only reads v1's `analysis.js`. `build_viewer.py` does not read or change v2, and v1's tests do not cover it.

v1's features can be merged into v2 once the group has decided on the UI overview. The main ones are the map views (Documents, Elements, Schema), the threats table with its search and filters, the CWE and CAPEC catalogue titles and links, Download HTML, and the parity tests against the Python skill scripts. How to merge them (one viewer, or extra views inside v2) is a decision for after the overview is agreed.

## Change the viewer

| File | Purpose |
|---|---|
| `bom-viewer-v2.2.html` | The built viewer. Do not edit it by hand. |
| `build_viewer_v2_2.py` | Builds `bom-viewer-v2.2.html` from `src/` and v1's `analysis.js`. |
| `src/shell.html` | The page: the header, the load screen, the colour tokens and styles, and the content security policy. |
| `src/app.js` | Loading files, drag and drop, the theme button, showing the pages, undo and redo, and downloading changed files. |
| `src/model.js` | Builds the data object from the loaded BOMs. |
| `src/edit.js` | Reads, checks and writes the threats, controls and risks of a TM-BOM. |
| `src/views.js` | The pages, the details drawer, the data checks and the CSV export. |

After you change any file in `src/`, or v1's `analysis.js`, rebuild and commit `bom-viewer-v2.2.html`:

```sh
python subgroups/use-cases-and-threat-models/tools/bom-viewer-v2.2/build_viewer_v2_2.py
```

To check that the built file is current: `build_viewer_v2_2.py --check`. The build uses only the Python standard library.

### Run the tests

Run the tests from the repository root:

```sh
python -m pytest subgroups/use-cases-and-threat-models/tools/bom-viewer-v2.2/tests -q
```

The tests need pytest and Node.js. They look for `node` on the PATH and then, on Windows, in WSL, and are skipped when neither has it. They build small BOMs in the test itself, so they need no other files. They check these things:

| Test | What it checks |
|---|---|
| Up to date | `bom-viewer-v2.2.html` matches a fresh build. |
| Offline | The page loads nothing from the network, and its only web addresses are the CWE and CAPEC link templates. |
| Model | Counts and links for a system BOM and a TM-BOM, the same result in any file order, the same ID with different content kept apart, identical content not counted twice, and notes for a missing or mismatched system BOM. |
| Odd input | Partial BOMs, wrong types and IDs like `__proto__` do not stop the model. |
| Views | All five pages draw the loaded BOMs, BOM text with HTML in it is escaped, and the CSV export does not start a spreadsheet formula. |
| Pages | The Overview is a summary, the Threats table has the risk column and sorts by risk, the Architecture tables show each item's threats and mitigations, and a trust boundary lists the flows that cross it. |
| Design | `src/views.js` contains no colour values, and sets no inline style other than CSS custom properties. |
| Loading | A file that is not valid JSON, not CycloneDX 2.0, or already loaded is reported and the rest still load. |
| Data checks | The checks find the gaps planted in the test BOMs, a `refId` declared twice in one file is reported, and a trust boundary named by a threat is not reported as empty. |
| Editing | The drawer offers **Edit** only for TM-BOM threats, controls and risks. An edit changes the BOM and the data checks run again. Values the schema does not allow are refused, and broken links are reported. Undo and redo. Custom values and fields the form does not show are kept. The downloaded file differs from the original only in the edited lines, the version and the timestamp. |

They do not click through the page in a browser. The file picker, drag and drop, the CSV download, the edit form's controls, the file download and printing are checked by hand.

## Limits

- **Browser testing is partial.** The pages were rendered in Edge, in light and dark mode, with the three Clinician Scribe BOMs, including the edit form and the **Files** menu after an edit. The file picker, drag and drop, the CSV and BOM downloads, printing, keyboard-only use and screen readers have not been checked by hand, and Chrome, Firefox and Safari have not been tried.
- **The tests have not run under pytest.** pytest was not installed where they were written. All 37 tests passed with a small stand-in runner that uses Node.js in WSL. Run them with pytest on your own machine.
- **No schema validation.** The viewer does not check the BOMs against the CycloneDX 2.0 schema. The edit form checks only the fields it edits. Run `validate_bom.py` on every saved file. See R3.2 in [REQUIREMENTS.md](REQUIREMENTS.md).
- **Editing is TM-BOMs only.** The system BOM cannot be edited, because each TM-BOM holds a copy of its slice of the system BOM, and an edit would have to update every copy. New items cannot be added, and items cannot be deleted, yet.
- The Architecture layout suits zones joined in a line, as in the samples. A BOM with many zones, or with boundaries between zones that are not neighbours, will need its layout checked.
- In the sample BOMs, all controls have the status "recommended", few threats are named by a risk, and the risks have no residual rating. The page shows what the BOMs say, so it cannot show what is implemented. That is a gap in the sample data, not in the page.
