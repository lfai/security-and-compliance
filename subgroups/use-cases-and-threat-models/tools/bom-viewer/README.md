# BOM viewer

The BOM viewer is a standalone web page that shows a CycloneDX 2.0 system BOM and its threat-model BOMs (TM-BOMs). You load the BOM files into the page. It draws an interactive map of them, and it lists the threats and controls of the TM-BOMs in one table. It needs no install, no server and no network.

## Use the viewer

1. Open [bom-viewer.html](bom-viewer.html) in a browser. Double-click it, or drag it into a browser window.
2. Select **Add BOMs**, or drop the JSON files on the page.
3. Add one system BOM and any number of TM-BOMs.

You can add or remove files at any time, and the map and the table update. Select **×** on a file to remove it, or **Clear** to remove all files.

Use the **Map | Threats** switch in the bar to change between the map and the threats table.

### The map

The map has three views:

| View | What it shows |
|---|---|
| Documents | Each BOM, the BOM-Links between them, every problem found, and which element types reference which. |
| Elements | Every declared element: where it is declared, what it references, and what references it, across all loaded BOMs. |
| Schema | Every object in the CycloneDX 2.0 schema, and its reference fields. |

Select **Download HTML** to save the map as one HTML file. The saved file opens in any browser without the viewer, so you can send it to people who do not have the BOM files.

### The threats table

The Threats view shows the threats and controls of every loaded TM-BOM in one table. The cells are the same as in the Markdown threat table that the skill's `tm_to_markdown.py` writes.

Each row is one threat and one control that mitigates it:

- A threat with several controls has one row for each control. Its threat cells span those rows.
- A threat with no control has one row with the control cells empty.
- A control that mitigates no threat has one row with the threat cells empty.

The table leaves out the Markdown columns "Mitigating Controls" and "Mitigates", because the other side of each row shows them. When you load more than one TM-BOM, the first column names the threat model of each row.

To find rows:

| Tool | How it works |
|---|---|
| Search | Shows the rows that contain every word you type. The table updates when you pause typing. |
| Filters | Each filter lists the values in its column, with the number of rows for each value. Tick one or more values. |
| Active filters | Each ticked value shows below the filters. Select **×** on a value to remove it, or **Clear filters** to remove all filters and the search. |
| Columns | Hides or shows columns. |
| Column headings | Select a heading to sort by it. Select it again to reverse the order, and a third time to go back to the TM-BOM order. |

The filters work together:

- Values in one filter combine with OR. For example, STRIDE "Spoofing" and "Tampering" shows the rows with either category.
- Different filters combine with AND.
- Each filter counts only the rows that pass the search and all other filters. So its values and counts change when you change another filter.
- The table waits for a short pause after you tick a value, so you can tick several values first. Close the filter list, or press Esc, to apply the change at once.
- "(no value)" selects the rows that have no value in that column.
- A filter with only one value in the whole table is not shown.

Select a Threat ID or Control ID to show that element in the map. The table draws 100 rows at a time, and draws more as you scroll, so a large TM-BOM stays fast to filter. **About this table** at the end of the view gives the source and licence of each catalogue that the table takes titles and links from.

### Your data stays on your computer

The page reads the BOM files in the browser. Its Content Security Policy lets the page load only itself, and blocks every other request, so the page cannot send the BOM contents anywhere. The threats table has links to the catalogue websites, such as MITRE CAPEC and CWE. A link opens the website in a new tab only when you select it. The table makes links only to the catalogue websites. If the text of a TM-BOM holds a link to any other website, the table shows that link as text, with its address. So a BOM can link only to pages on the catalogue websites.

### Browsers

The viewer works in current versions of Chrome, Edge and Firefox. It needs Chrome or Edge 111 or later, Firefox 113 or later, or Safari 16.2 or later. It is tested in Edge and Firefox.

### Where the BOMs come from

The CycloneDX skill in [.bob/skills/cyclonedx/](../../../../.bob/skills/cyclonedx/) creates the BOMs. It turns a system diagram into a system BOM, and slices the system BOM into one TM-BOM per use case. The viewer only reads BOMs. It does not create or change them, and it does not run the full checks. To check a BOM before you share it, run `validate_bom.py` from the skill.

## How the viewer works

The skill also has two command-line tools, and the viewer does the same work as them in the browser:

- `visualise_bom.py` writes the same map as an HTML file.
- `tm_to_markdown.py` writes the threats and controls of one TM-BOM as Markdown tables.

```mermaid
flowchart LR
    files["BOM files"] -->|read in the browser| analysis["src/analysis.js<br>finds elements, references,<br>BOM-Links and problems"]
    analysis -->|map data| template["visualise_bom.html<br>page template from the skill"]
    template -->|filled page| frame["map, shown in a frame"]
    template -->|filled page| download["Download HTML"]
    files -->|TM-BOMs| threats["src/threats.js<br>threat and control rows"]
    catalogues["catalogue titles and links<br>from the skill"] -->|embedded at build time| threats
    threats -->|one row per threat and control| table["src/threats-ui.js<br>threats table"]
    table -->|sends selected ID| frame
```

- `src/analysis.js` is a JavaScript port of the analysis in `visualise_bom.py`.
- The viewer fills the skill's own page template, `visualise_bom.html`, with the data. It does not copy the template's code, so the map looks and works the same as the one the Python tool writes.
- The frame loads the viewer file again as `bom-viewer.html?map=N`, and that copy writes the map page over itself. The map then has a normal file address, so its view links work the same way in every browser.
- A small bridge script in the frame's copy of the map sends dropped files and theme changes to the viewer bar. It also shows the element that you select in the threats table. Download HTML saves the page without the bridge.
- `src/threats.js` is a JavaScript port of the threat and control rows in `tm_to_markdown.py`. It writes the same Markdown cells, and `src/threats-ui.js` shows them as text, bold, code and links.
- The build embeds the catalogue titles and links from the skill's `reference/catalogues/` folder, with the licence text of each catalogue.

## Change the viewer

The files in this folder:

| File | Purpose |
|---|---|
| `bom-viewer.html` | The built viewer. Do not edit it by hand. |
| `build_viewer.py` | Builds `bom-viewer.html` from `src/`, the skill's page template, the bundled CycloneDX 2.0 schema and the skill's catalogues. |
| `src/shell.html` | The viewer page: the bar, the load screen and the frame. |
| `src/app.js` | Loading files, building the map and the threats table, the Map and Threats switch, the frame and the bridge. |
| `src/analysis.js` | The analysis, ported from `visualise_bom.py`. |
| `src/threats.js` | The threat and control rows, ported from `tm_to_markdown.py`, joined into one row for each threat and control. |
| `src/threats-ui.js` | The threats table, its search and its filters. |
| `tests/test_bom_viewer.py` | Tests for the viewer. |

After you change any file in `src/`, or the skill's `visualise_bom.html`, schema or catalogues, rebuild the viewer and commit `bom-viewer.html`:

```sh
python subgroups/use-cases-and-threat-models/tools/bom-viewer/build_viewer.py
```

The build uses only the Python standard library.

### Keep the analysis in step with the skill

When you change the analysis in `visualise_bom.py` or `validate_bom.py`, make the same change in `src/analysis.js`. When you change the threat or control rows in `tm_to_markdown.py`, make the same change in `src/threats.js`. The parity tests fail until the Python and the JavaScript give the same result.

### Run the tests

Run the tests from the repository root:

```sh
python -m pytest subgroups/use-cases-and-threat-models/tools/bom-viewer/tests -q
```

The tests need pytest. They check these things:

| Test | What it checks |
|---|---|
| Map parity | `src/analysis.js` and `visualise_bom.py` write byte-identical pages for the same BOMs. The cases include the example BOMs, the Code Assistant BOMs, and edited BOMs that raise each kind of problem. |
| Threats parity | `src/threats.js` and `tm_to_markdown.py` write the same threat and control cells for the same TM-BOM. The cases include the example TM-BOM, the Code Assistant TM-BOMs, and an edited TM-BOM that reaches each branch of the rows. |
| Up to date | `bom-viewer.html` matches a fresh build. |
| Offline | The page loads no scripts, styles or data from the network. |

The parity tests run the JavaScript in Node.js. They look for `node` on the PATH and then, on Windows, in WSL. They are skipped when neither has it.
