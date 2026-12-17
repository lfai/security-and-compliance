# BOM viewer v2.2: user requirements

This file lists what a user of the BOM viewer needs to do, as requirements the group can agree on.
Each requirement has acceptance criteria and a test.
The status says whether the viewer on this branch meets it.

The requirements start from user statements ("I want to …").
They were written for the people who build, review and use the threat models of the LF AI & Data use cases.

## How to read this file

- **User statement (U):** what a user wants to do, in their words.
- **Requirement (R):** what the viewer must do so the user can do it. One user statement can have several requirements.
- **Acceptance criteria:** the conditions that must all be true for the requirement to be met.
- **Test:** how to check the criteria.
  - **Automated** means a test in `tests/test_bom_viewer_v2_2.py` checks it. The test name is given.
  - **Manual** means a person checks it in a browser with the sample BOMs. The steps are given.
- **Status:**

  | Status | Meaning |
  |---|---|
  | Met | The viewer meets every acceptance criterion. |
  | Partial | The viewer meets some criteria. The status says which ones are missing. |
  | Not met | The viewer does not meet the requirement yet. |
  | Decision needed | The group must agree the scope before work starts. |

- **Priority:** **Must** for the first release that the group shares, **Should** for soon after, **Could** for later.

The sample BOMs for the manual tests are the three Clinician Scribe BOMs: the system BOM and the TM-BOMs for the `clinician-scribe` and `model-training` use cases.

## Summary

| ID | User statement | Priority | Status |
|---|---|---|---|
| U1 | I want to see the system and every use case in it | Must | Met |
| U2 | I want to know what threats I face, where I face them, and the mitigations | Must | Met |
| U3 | I want to know if my BOMs have errors or missing information | Must | Partial |
| U4 | I want to edit the BOMs, check them and save them | Could | Partial |
| U5 | I want to know which threats matter most | Must | Partial |
| U6 | I want to know which mitigations are in place and which are only planned | Should | Partial |
| U7 | I want to know who would attack, how, and what damage it would cause | Should | Partial |
| U8 | I want to know where my threat model has gaps | Must | Met |
| U9 | I want to know which data crosses a trust boundary and what protects it | Must | Met |
| U10 | I want to know if we considered every relevant OWASP and MITRE ATLAS item | Should | Partial |
| U11 | I want to know which standard requirements my controls meet | Should | Not met |
| U12 | I want to compare the use cases | Could | Partial |
| U13 | I want to know what still needs review | Should | Partial |
| U14 | I want to know what changed between two versions of a BOM | Could | Not met |
| U15 | I want to know if a TM-BOM still matches the system BOM | Should | Partial |
| U16 | I want to find any item by name or ID | Should | Partial |
| U17 | I want to share the findings with people who do not use the viewer | Must | Partial |
| U18 | I want my BOM data to stay on my computer | Must | Met |
| U19 | I want the pages to be clear, uncrowded and consistent | Must | Met |
| U20 | I want to use the viewer with a keyboard, a screen reader, and in light or dark mode | Must | Partial |

## U1. I want to see the system and every use case in it

### R1.1 Draw the system BOM

The Architecture page draws the zones, trust boundaries, components, actors and flows of the system BOM.

**Acceptance criteria**

- Every component and actor that a zone holds appears as a box inside that zone.
- A zone that holds other zones is drawn as a group around them.
- Every flow whose two ends are in zones appears as a line with an arrow from the source to the destination.
- Every trust boundary between two neighbouring zone groups appears as a red dashed line, named in a band under the zones.
- Boxes, flows and trust boundaries show their threat count in the same black circle.
- No line is drawn over a count, and no two counts overlap.
- When a flow cannot be drawn because an end is not in a zone, the page says how many flows it did not draw.
- The diagram fits the width of the page, so no part of it is hidden behind a scroll bar.
- The user can zoom in and out, and go back to **Fit**.
- **Full view** fills the window with the diagram above the details of the selected item. **Exit full view** or the Escape key returns to the page.

**Test**

- Automated: `test_every_view_draws_the_loaded_bom`.
- Manual: load the sample BOMs, open **Architecture**, and check that the 7 zones, 3 trust boundaries and 21 flows of the system BOM appear.
- Manual: check that the whole diagram is visible at 1,440 px and 1,000 px wide, then use **+**, **−**, **Fit** and **Full view**.

**Status:** Met.

### R1.2 Show every use case at the same time

The diagram shows which flows and items each use case uses, for all use cases at once.

**Acceptance criteria**

- Each use case has one colour, and it keeps that colour on every page.
- A flow that is in more than one use case has one line per use case, side by side.
- A flow that is in no use case has one grey line.
- Each box shows one dot per use case whose flows reach it.
- A legend or control names each colour, so colour is never the only way to tell use cases apart.
- The user can pick one use case to dim the flows and items that it does not use, and pick **All use cases** to undo it.

**Test**

- Manual: load the sample BOMs and open **Architecture**. Check that flows used by both use cases have two lines. Select each use case in the control and check that the other flows dim.

**Status:** Met.

## U2. I want to know what threats I face, where I face them, and the mitigations

### R2.1 List every threat with what it affects and its mitigations

The Threats page has one table with one row per threat.

**Acceptance criteria**

- The columns are Threat, Use case, STRIDE, MAESTRO, Risk, Affects and Mitigations.
- Each mitigation shows the control's status.
- A threat with no control shows **No control**.
- The user can search by name, ID or description.
- The user can filter by use case, STRIDE category, MAESTRO layer, and missing tag.
- The page says how many threats the filters show, out of the total.

**Test**

- Automated: `test_threats_page_lists_every_threat_with_its_tags_and_mitigations`.
- Manual: open **Threats**, type a word from a threat name in the search box, and check that the count changes.

**Status:** Met.

### R2.2 Show the threats and mitigations of one item

When the user selects a component, actor, flow, zone or trust boundary in the diagram, tables under the diagram show its threats and the mitigations for them.

**Acceptance criteria**

- For a component or actor: a **Component | Threat | Mitigation** table, then a **Flow | Threat | Mitigation** table for every flow in or out of it.
- For a flow: a **Flow | Threat | Mitigation** table, then a **Component | Threat | Mitigation** table for the components at each end.
- For a zone: a **Component | Threat | Mitigation** table for its components, then a **Flow | Threat | Mitigation** table for the flows in or out.
- For a trust boundary: a table of its own threats, then a table of the flows that cross it.
- An item with no threat says so in its table.
- Controls that apply to the item but mitigate none of the listed threats appear in a separate list.

**Test**

- Automated: `test_selecting_a_component_shows_component_and_flow_threats_with_mitigations`, `test_a_trust_boundary_lists_the_flows_that_cross_it`.

**Status:** Met.

## U3. I want to know if my BOMs have errors or missing information

### R3.1 Report files that the viewer cannot use

**Acceptance criteria**

- A file that is not valid JSON is reported by name, with the parser message.
- A file that is not a CycloneDX 2.0 BOM is reported by name.
- A file that is already loaded is reported, and is not loaded twice.
- The other files still load.

**Test**

- Automated: `test_files_that_cannot_be_used_are_reported_and_the_rest_load`.

**Status:** Met.

### R3.2 Check each BOM against the CycloneDX 2.0 schema

**Acceptance criteria**

- Each loaded BOM is checked against the bundled CycloneDX 2.0 schema in the browser, without a network request.
- Each error gives the file, the JSON path and a message.
- The results match `validate_bom.py --no-tm-checks` (or the equivalent schema step) for the same file.

**Test**

- Automated: a parity test that runs the browser validator and `validate_bom.py` on valid and broken BOMs and compares the errors.

**Status:** Not met. The bundled schema is about 970 KB, and the repository has no JavaScript schema validator. The group must decide whether to add one (licence, size, review) or to keep schema checks in `validate_bom.py`. Until then, the **Data checks** page tells the user to run `validate_bom.py`.

### R3.3 Report broken references and duplicate IDs

**Acceptance criteria**

- Every reference to an item that is not in the loaded BOMs is listed.
- Every `refId` declared more than once in the same file is listed with the file name.
- A control ID used for different content in two TM-BOMs is listed.
- Notes about how the loaded files fit together (for example, no system BOM, or a TM-BOM made from a different system BOM) are listed on the **Data checks** page, not shown as banners.

**Test**

- Automated: `test_data_checks_report_what_the_bom_does_not_say`, `test_a_refid_declared_twice_in_one_file_is_reported`, `test_notes_about_the_loaded_files_are_a_data_check_not_a_banner`.

**Status:** Met. BOM-Link checks (`urn:cdx:` links) are part of R15.1.

### R3.4 Report missing information

**Acceptance criteria**

- The **Data checks** page lists threats with no STRIDE category, no MAESTRO layer, no control, or no risk.
- It also lists items with no threat, controls that mitigate nothing, controls not marked implemented, requirements with no control, and risks with no residual rating.
- Each check shows **Look** or **Clear**, the number found out of the total, and the items found. Each item opens its details.
- The navigation shows how many checks have findings.
- The Overview lists the threats that miss a STRIDE or MAESTRO tag, and links to the Threats page filtered to them.

**Test**

- Automated: `test_data_checks_report_what_the_bom_does_not_say`, `test_overview_lists_the_threats_that_miss_a_stride_or_maestro_tag`.

**Status:** Met for these checks. U3 as a whole is Partial because R3.2 is not met.

## U4. I want to edit the BOMs, check them and save them

**Status:** Partial. v2.2 builds the first step: editing the threats, controls and risks of TM-BOMs, and saving by download. These parts are still open for the group to decide:

- **Where the schema check runs.** `validate_bom.py` also checks BOM-Links, slice equality and threat-model rules against the CAPEC, CWE, ATLAS and NIST reference files. Porting all of that to the browser puts the same logic in two languages. In the first step, the form checks only the fields it edits, and the user runs `validate_bom.py` on the saved file.
- **System BOM changes.** Each TM-BOM holds a copy of its slice of the system BOM. An edit to the system BOM must update or flag every TM-BOM that copies it. The first step does not edit the system BOM.
- **Saving.** All browsers can download a new file. Only Chrome and Edge can write back to the original file. The first step downloads.
- **Adding and deleting items.** The first step edits existing items only.
- **Scope.** A separate editor tool may be simpler than editing inside the viewer.

### R4.1 Edit an item

**Acceptance criteria**

- The details drawer of a threat, control or risk from a TM-BOM has an **Edit** button. Items of the system BOM have none.
- The user can change the fields of the item in a form. Lists and tags offer only the values of the CycloneDX 2.0 schema.
- The user can add and remove the links of an item (for example a threat's `affects` and `mitigations`) by picking from the items the same TM-BOM declares.
- The user can undo and redo an edit.
- A custom value, and every field the form does not show, stays as it was unless the user changes it.

**Test**

- Automated: `test_the_drawer_offers_edit_for_tm_bom_items_only`, `test_links_offered_are_the_items_declared_in_the_same_file`, `test_a_tm_bom_without_its_architecture_slice_links_to_the_system_bom_items`, `test_undo_and_redo_step_through_the_edits`, `test_values_the_form_does_not_know_are_kept_unless_changed`.
- Manual: load the sample BOMs, open a threat on the **Threats** page, select **Edit**, tick a MAESTRO layer, and select **Apply changes**. The table shows the new layer. Select **Undo**, and the layer goes away.

**Status:** Met for threats, controls and risks of TM-BOMs. Not met for the system BOM, other parts of a TM-BOM, or adding and deleting items.

### R4.2 Check again after each edit

**Acceptance criteria**

- After each edit, the data checks (R3.3, R3.4) run again, and the pages update.
- A value that breaks a schema rule for that field (an empty required field, a value that is not allowed) shows an error next to the field, and the edit cannot be applied.
- A change that a data check would report (for example a broken link, or a threat with no control) shows a warning next to the field.
- The schema check (R3.2) runs again after each edit.

**Test**

- Automated: `test_an_edit_changes_the_bom_and_the_data_checks_run_again`, `test_an_edit_that_breaks_a_rule_is_refused_and_a_broken_link_is_reported`.

**Status:** Partial. The full schema check does not run in the browser (see R3.2). Run `validate_bom.py` on the saved file.

### R4.3 Save the BOM

**Acceptance criteria**

- The user can save each changed BOM as a JSON file. The **Files** menu marks each changed file.
- The saved file differs from the original only in the edited fields, and in `version` and `metadata.timestamp`. The user can choose to keep `version` and `metadata.timestamp` as they were.
- Key order and formatting stay as they were, so a `git diff` shows only the edit.
- The page warns before it closes while a changed file has not been saved.

**Test**

- Automated: `test_saving_changes_only_the_edited_field_and_the_version`, `test_download_without_a_version_bump_keeps_the_version`, `test_the_layout_of_the_file_is_kept`.
- Manual: edit a threat in a sample TM-BOM, select **Download changed files**, replace the original with the download, and run `git diff`. Only the edited lines, `version` and `timestamp` change.

**Status:** Met, by download. Writing back to the original file is not built.

## U5. I want to know which threats matter most

### R5.1 Show the risk of each threat

**Acceptance criteria**

- The Threats table has a Risk column with the likelihood and impact of the highest risk that names the threat.
- A threat that no risk names shows **not rated**.
- The table sorts by highest risk first by default. The user can also sort by name, use case or BOM order.
- The risk opens its details.

**Test**

- Automated: `test_threats_page_lists_every_threat_with_its_tags_and_mitigations`.

**Status:** Met.

### R5.2 Show a risk matrix

**Acceptance criteria**

- A likelihood by impact matrix shows the number of risks in each cell, on the CycloneDX 2.0 scales.
- Selecting a cell lists its risks and their threats.
- The page reports risks outside the scale, and risks with no likelihood or impact.

**Test**

- Manual: open the risks view, and check that the sample risks appear in the right cells.

**Status:** Not met. The v2.0 Risks page has this, but v2.2 does not show it. The sample BOMs have 4 risks for 26 threats, so most threats are not rated (see the data checks).

## U6. I want to know which mitigations are in place and which are only planned

### R6.1 Show control status

**Acceptance criteria**

- Every control shows its status wherever it is listed.
- The Overview shows how many controls are implemented.
- The **Data checks** page lists controls not marked implemented.

**Test**

- Automated: `test_data_checks_report_what_the_bom_does_not_say`.

**Status:** Met.

### R6.2 Filter threats by control status

**Acceptance criteria**

- The Threats page can filter to threats whose controls are all not implemented.

**Test**

- Automated: a test that marks one control implemented and checks the filter.

**Status:** Not met. All controls in the sample BOMs are `recommended`.

## U7. I want to know who would attack, how, and what damage it would cause

### R7.1 Show threat scenarios and damage scenarios with each threat

**Acceptance criteria**

- The details of a threat list its threat scenarios (actor, intent, access, vector, likelihood) and its damage scenarios.
- The Threats page can show the scenarios for a threat without leaving the table.

**Test**

- Manual: open a threat that has a scenario, and check the details drawer.

**Status:** Partial. The details drawer lists them. The Threats table does not.

## U8. I want to know where my threat model has gaps

### R8.1 List the parts of the system with no threat or no control

**Acceptance criteria**

- The **Data checks** page lists components, actors, flows and trust boundaries with no threat.
- It lists threats with no control.
- Each item opens its details.

**Test**

- Automated: `test_data_checks_report_what_the_bom_does_not_say`, `test_trust_boundary_counts_the_threats_that_name_it`.

**Status:** Met.

## U9. I want to know which data crosses a trust boundary and what protects it

### R9.1 List the flows that cross each trust boundary

**Acceptance criteria**

- Selecting a trust boundary lists the flows with one end on each side, with their threats and mitigations.
- The diagram shows the number of threats on each trust boundary.

**Test**

- Automated: `test_a_trust_boundary_lists_the_flows_that_cross_it`.

**Status:** Met.

## U10. I want to know if we considered every relevant OWASP and MITRE ATLAS item

### R10.1 Show framework coverage

**Acceptance criteria**

- The Threats page shows how many threats name an item from each framework.
- The OWASP LLM Top 10 heatmap shows each item by STRIDE category or MAESTRO layer.
- The Export names each catalogue item from the repository's reference list, and keeps the licence of each catalogue used.

**Test**

- Automated: `test_threats_page_shows_framework_coverage_heatmap_and_weaknesses`, `test_export_names_the_owasp_and_atlas_items_and_keeps_their_licences`.

**Status:** Met.

### R10.2 Show the catalogue decisions for each item

**Acceptance criteria**

- For each component or flow, the viewer shows which catalogue items a threat cites, which are marked not applicable with a reason, and which have no decision yet.

**Test**

- Automated: compare with the catalogue sweep check in `tm_checks.py` for the sample TM-BOMs.

**Status:** Not met. The viewer does not read the not-applicable annotations yet.

## U11. I want to know which standard requirements my controls meet

### R11.1 Show requirements and their controls

**Acceptance criteria**

- A page lists each standard and its requirements, with the controls that satisfy each requirement and the threats behind those controls.
- Requirements with no control are marked.
- The page says that a control that is only recommended does not mean the requirement is met.

**Test**

- Automated: a view test with a requirement that has no control.

**Status:** Not met in v2.2. The v2.0 Standards page has a first version. The **Data checks** page already lists requirements with no control.

## U12. I want to compare the use cases

### R12.1 Show shared and separate threats

**Acceptance criteria**

- The Overview shows the number of threats per use case and per STRIDE category and MAESTRO layer, split by use case.
- A compare view shows which components, flows, threats and controls the use cases share, and which belong to one only.

**Test**

- Manual: load the sample BOMs, and check that the Overview bars split by use case.

**Status:** Partial. The Overview bars split by use case. There is no compare view.

## U13. I want to know what still needs review

### R13.1 List review notes and unreviewed items

**Acceptance criteria**

- A list shows every review note, with the items it is about.
- It shows the assumptions and use cases that have no review record.

**Test**

- Automated: compare with the review check in `tm_rules.py` for the sample TM-BOMs.

**Status:** Partial. Review notes show in the details drawer of each item. There is no list.

## U14. I want to know what changed between two versions of a BOM

### R14.1 Compare two versions

**Acceptance criteria**

- The user can load two versions of the same BOM.
- The viewer lists the items added, removed and changed, with the fields that changed.

**Test**

- Automated: load a BOM and a changed copy, and check the list.

**Status:** Not met. A file with the same name replaces the earlier one.

## U15. I want to know if a TM-BOM still matches the system BOM

### R15.1 Check the link between each TM-BOM and the system BOM

**Acceptance criteria**

- The viewer warns when a TM-BOM was made from a different system BOM, or when that system BOM is not loaded.
- It warns when a TM-BOM names an older version of the system BOM.
- It warns when an element in a TM-BOM's slice differs from the same element in the system BOM.

**Test**

- Automated: `test_missing_or_mismatched_system_bom_is_reported` covers the first criterion. New tests are needed for the others.

**Status:** Partial. Only the first criterion is met.

## U16. I want to find any item by name or ID

### R16.1 Search across all items

**Acceptance criteria**

- One search box finds components, actors, flows, threats, controls, risks and requirements by name or ID.
- Each result opens its details.

**Test**

- Automated: a search for an ID returns that item.

**Status:** Partial. The Threats page searches threats only.

## U17. I want to share the findings with people who do not use the viewer

### R17.1 Export and print

**Acceptance criteria**

- The Export page downloads one row per threat as CSV.
- A CSV cell that starts with `=`, `+`, `-` or `@` is written with a leading quote, so a spreadsheet does not run it as a formula.
- The pages print without the header, the navigation and the drawer.
- The user can download a Markdown report like the one from `tm_to_markdown.py`.

**Test**

- Automated: `test_csv_export_does_not_start_a_formula`.
- Manual: print the Threats page and check the result.

**Status:** Partial. The Markdown report is not met.

## U18. I want my BOM data to stay on my computer

### R18.1 Make no network requests

**Acceptance criteria**

- The Content Security Policy blocks every network request.
- The page loads no script, style or font from the network.
- The only web addresses in the code are the CWE and CAPEC link templates. A link opens only when the user selects it.
- Every piece of BOM text is escaped before it is shown.

**Test**

- Automated: `test_viewer_loads_nothing_from_the_network`, `test_views_escape_text_from_a_bom`.

**Status:** Met.

## U19. I want the pages to be clear, uncrowded and consistent

### R19.1 Use a small, fixed set of styles

**Acceptance criteria**

- Every colour comes from a named token in `src/shell.html`. `src/views.js` contains no colour values.
- Greys are used for text, lines and surfaces. One accent colour marks links, focus and selection. One alert colour marks "needs attention".
- Use-case colours are used only for use cases. They come from a validated categorical palette, with separate values for light and dark mode.
- There is one chip style. Its text says what needs attention, so the meaning never depends on colour.
- Text uses four sizes: 12, 14, 16 and 24 px. Numbers and IDs use a monospace font with even-width digits.

**Test**

- Automated: `test_pages_set_no_inline_colours`.
- Manual: check the pages in light and dark mode.

**Status:** Met.

### R19.2 Use the space well

**Acceptance criteria**

- Sections are separated by space and a thin line, not by boxes inside boxes.
- Tables, charts and the diagram sit on one panel colour: a step darker than the page in light mode, and a step lighter in dark mode.
- Summary tiles wrap their text, so nothing is cut off.
- Text, tables and the diagram use the full width of the window. Names wrap instead of being cut short.
- A table with few, short columns, such as the data checks, is only as wide as its content, so the counts sit next to the names.
- Charts sit side by side on wide windows and stack on narrow ones. Two charts side by side have the same height, the height of the taller one.
- Bar charts have a baseline where the bars start, and each count sits right after its bar.
- Banners are used only for problems with a file the user just added. Findings about the data are on the **Data checks** page.
- The header holds the title, the page tabs, a **Files** menu and the theme button. The file list opens from the **Files** menu.
- Details open in one way on every page: a drawer from the right that covers the page and does not squeeze it. **Back**, **Close** and the Escape key work the same everywhere. On the Architecture page, the details of an architecture item show under the diagram, so the diagram stays visible.

**Test**

- Manual: check each page at 1,440 px and at 1,000 px wide.

**Status:** Met.

## U20. I want to use the viewer with a keyboard, a screen reader, and in light or dark mode

### R20.1 Accessibility and themes

**Acceptance criteria**

- Every control and every item in the diagram can be reached and used with the keyboard.
- Every item in the diagram has a text label for screen readers.
- No information depends on colour alone.
- The page follows the computer's light or dark setting. A theme button overrides it, and the page remembers the choice in this browser.
- Animations stop when the computer asks for reduced motion.

**Test**

- Manual: use the pages with the keyboard only, and with a screen reader.
- Manual: switch the computer between light and dark mode, then use the theme button.

**Status:** Partial. The theme and the labels are in place. Keyboard and screen-reader tests have not been done.
