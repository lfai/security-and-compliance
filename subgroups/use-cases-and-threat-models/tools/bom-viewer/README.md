# BOM viewer

The BOM viewer is a standalone web page that shows a CycloneDX 2.0 system BOM and its threat-model BOMs (TM-BOMs). You load the BOM files into the page, and it draws an interactive map of them. It needs no install, no server and no network.

## Use the viewer

1. Open [bom-viewer.html](bom-viewer.html) in a browser. Double-click it, or drag it into a browser window.
2. Select **Add BOMs**, or drop the JSON files on the page.
3. Add one system BOM and any number of TM-BOMs.

You can add or remove files at any time, and the map updates. Select **×** on a file to remove it, or **Clear** to remove all files.

The map has three views:

| View | What it shows |
|---|---|
| Documents | Each BOM, the BOM-Links between them, every problem found, and which element types reference which. |
| Elements | Every declared element: where it is declared, what it references, and what references it, across all loaded BOMs. |
| Schema | Every object in the CycloneDX 2.0 schema, and its reference fields. |

Select **Download HTML** to save the map as one HTML file. The saved file opens in any browser without the viewer, so you can send it to people who do not have the BOM files.

### Your data stays on your computer

The page reads the BOM files in the browser. Its Content Security Policy lets the page load only itself, and blocks every other request, so the page cannot send the BOM contents anywhere.

### Browsers

The viewer works in current versions of Chrome, Edge and Firefox. It needs Chrome or Edge 111 or later, Firefox 113 or later, or Safari 16.2 or later. It is tested in Edge and Firefox.

### Where the BOMs come from

The CycloneDX skill in [.bob/skills/cyclonedx/](../../../../.bob/skills/cyclonedx/) creates the BOMs. It turns a system diagram into a system BOM, and slices the system BOM into one TM-BOM per use case. The viewer only reads BOMs. It does not create or change them, and it does not run the full checks. To check a BOM before you share it, run `validate_bom.py` from the skill.

## How the viewer works

The skill also has a command-line tool, `visualise_bom.py`, which writes the same map as an HTML file. The viewer does the same work in the browser:

```mermaid
flowchart LR
    files["BOM files"] -->|read in the browser| analysis["src/analysis.js<br>finds elements, references,<br>BOM-Links and problems"]
    analysis -->|map data| template["visualise_bom.html<br>page template from the skill"]
    template -->|filled page| frame["map, shown in a frame"]
    template -->|filled page| download["Download HTML"]
```

- `src/analysis.js` is a JavaScript port of the analysis in `visualise_bom.py`.
- The viewer fills the skill's own page template, `visualise_bom.html`, with the data. It does not copy the template's code, so the map looks and works the same as the one the Python tool writes.
- The frame loads the viewer file again as `bom-viewer.html?map=N`, and that copy writes the map page over itself. The map then has a normal file address, so its view links work the same way in every browser.
- A small bridge script in the frame's copy of the map sends dropped files and theme changes to the viewer bar. Download HTML saves the page without the bridge.

## Change the viewer

The files in this folder:

| File | Purpose |
|---|---|
| `bom-viewer.html` | The built viewer. Do not edit it by hand. |
| `build_viewer.py` | Builds `bom-viewer.html` from `src/`, the skill's page template and the bundled CycloneDX 2.0 schema. |
| `src/shell.html` | The viewer page: the bar, the load screen and the frame. |
| `src/app.js` | Loading files, building the map, the frame and the bridge. |
| `src/analysis.js` | The analysis, ported from `visualise_bom.py`. |
| `tests/test_bom_viewer.py` | Tests for the viewer. |

After you change any file in `src/`, or the skill's `visualise_bom.html` or schema, rebuild the viewer and commit `bom-viewer.html`:

```sh
python subgroups/use-cases-and-threat-models/tools/bom-viewer/build_viewer.py
```

The build uses only the Python standard library.

### Keep the analysis in step with the skill

When you change the analysis in `visualise_bom.py` or `validate_bom.py`, make the same change in `src/analysis.js`. The parity test fails until both write the same page.

### Run the tests

Run the tests from the repository root:

```sh
python -m pytest subgroups/use-cases-and-threat-models/tools/bom-viewer/tests -q
```

The tests need pytest. They check three things:

| Test | What it checks |
|---|---|
| Parity | `src/analysis.js` and `visualise_bom.py` write byte-identical pages for the same BOMs. The cases include the example BOMs, the Code Assistant BOMs, and edited BOMs that raise each kind of problem. |
| Up to date | `bom-viewer.html` matches a fresh build. |
| Offline | The page loads no scripts, styles or data from the network. |

The parity test runs `src/analysis.js` in Node.js. It looks for `node` on the PATH and then, on Windows, in WSL. The test is skipped when it finds neither.
