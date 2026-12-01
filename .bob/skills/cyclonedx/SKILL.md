---
name: cyclonedx
description: Use when the user wants to create, convert, validate, explain or visualise an OWASP CycloneDX BOM (including mapping where elements are declared and referenced across a system BOM and its threat-model BOMs), and in particular to turn a system diagram (image or Mermaid) and supporting Markdown into a CycloneDX 2.0 system BOM, or to generate threat-model BOMs (one TM-BOM per use case) from a system BOM for LF AI & Data threat modelling. Also covers CycloneDX 1.7 SBOM and AI/ML-BOM questions.
---

# CycloneDX 2.0 BOMs and threat models

This skill makes Bob an expert on the OWASP CycloneDX standard: CycloneDX 2.0 (in final drafting, and used for all LF AI & Data threat-modelling work) and CycloneDX 1.7 (ECMA-424). It covers the two **AI Skill: CycloneDX 2.0** steps of the working group's pipeline:

```
diagram + .md ──▶ [1] system BOM (JSON) ──▶ [2] TM-BOM per use case (JSON)
                                    ▲                 │
                                    └── BOM-Links ────┘
```

All paths below are relative to the repository root. The skill directory is `.bob/skills/cyclonedx/`.

## Choose the workflow

People setting this up for the first time should read `.bob/skills/cyclonedx/GETTING-STARTED.md`; this file is for the assistant.

Two placeholders appear in the commands in this file and in the workflows:

- **`python`** means the interpreter in rule 9: normally `.venv/bin/python` on macOS and Linux or `.venv\Scripts\python.exe` on Windows, and `python3` if there is no virtual environment on macOS or Linux. Do not run a bare `python` without checking that it exists.
- **`<scratch>`** means a folder outside the repository for output the user has not asked to keep: one the user names, or else a new folder under the system temporary directory (`$TMPDIR` or `/tmp` on macOS and Linux, `%TEMP%` on Windows). Never create a scratch folder inside the repository.

| The user wants to… | Read and follow |
|---|---|
| Turn a diagram, image or description of a system into a system BOM | [workflows/diagram-to-system-bom.md](workflows/diagram-to-system-bom.md) |
| Generate a threat model (TM-BOMs) from a system BOM | [workflows/system-bom-to-threat-model.md](workflows/system-bom-to-threat-model.md) |
| Validate a CycloneDX 2.0 BOM, or check its links | run `python .bob/skills/cyclonedx/scripts/validate_bom.py <bom>.json [--system <system>.json]` and explain the result |
| Ask what a 2.0 field or object means | run `python .bob/skills/cyclonedx/scripts/schema_tool.py outline <module>[:<object>]` |
| See where elements are declared and referenced, within a BOM and across a system BOM and its TM-BOMs | run `python .bob/skills/cyclonedx/scripts/visualise_bom.py bom <system>.json [<tm>.json …] -o <scratch>/bom-map.html` (or `schema -o <scratch>/schema-map.html` for the schema alone) and give the user the file path to open |
| Write a TM-BOM as a readable threat table | run `python .bob/skills/cyclonedx/scripts/tm_to_markdown.py <tm>.json` (writes `<tm>.threats.md`) and give the user the file path |
| Work with CycloneDX 1.7 | [reference/v1.7-quick-reference.md](reference/v1.7-quick-reference.md) |

Read the workflow file with `read_file` before starting. Each workflow is the procedure to follow, step by step.

## Rules for every CycloneDX 2.0 document

1. **Top level:** `specFormat: "CycloneDX"` and `specVersion: "2.0"` are required. `bomFormat` is a **1.7** field and the 2.0 schema rejects it. Always set `serialNumber` (`urn:uuid:<lowercase uuid4>`), `version` and `metadata.timestamp`.
2. **Identifiers:** every referable element has a `refId`, unique across the whole document. `bom-ref` is 1.7 only. A refId must not start with `urn:cdx:`.
3. **Components** are declared once, in `definitions.components[]`, and included in a system through `inventories[].components[{ "ref": … }]`. There is no top-level `components` or `services` array in 2.0.
4. **Architecture** goes in `blueprints[]`: zones, boundaries, actors, flows, structural relationships, and use-case-to-flow mappings.
5. **Threat models** go in `threats`, `controls` and `risks`. Their reference fields take in-document refIds only. A link to another BOM is a BOM-Link (`urn:cdx:<serial>/<version>#<refId>`) and is allowed only in `externalReferences` and component, weakness and party references. The threat-model workflow explains how a TM-BOM carries a slice of the system BOM so that its references resolve.
6. **Properties:** names under `cdx:` must come from the registered [CycloneDX property taxonomy](https://github.com/CycloneDX/cyclonedx-property-taxonomy); the AI/ML namespace is copied in [cyclonedx-property-taxonomy/ai-ml.md](cyclonedx-property-taxonomy/ai-ml.md). Working-group properties use the `lfai:` prefix. Never invent `cdx:` names.
7. **Component identity:** to give a component a Package URL, use `identifiers: [{ "party": "<party refId>", "identities": [{ "scheme": "purl", "value": "pkg:…" }] }]`. Follow the [purl skill](../purl/SKILL.md) for purl syntax.
8. **No speculation:** confirm fields and enum values from the schema. Confirm CAPEC, NIST SP 800-53, CSA AICM and NIST SP 800-30 IDs against `subgroups/use-cases-and-threat-models/reference_files/`, and CWE, MITRE ATT&CK, MITRE ATLAS and OWASP catalogue items against `.bob/skills/cyclonedx/reference/catalogues/` (search them with grep). The validator rejects an ID that is not in its file. Never present an unconfirmed ID as checked, and do not guess.
9. **Python:** run the scripts with a Python 3.9+ that has the packages in `.bob/skills/cyclonedx/scripts/requirements.txt` installed, normally the repository's `.venv` (`.venv/bin/python` on macOS and Linux, `.venv\Scripts\python.exe` on Windows). On macOS and Linux there may be no `python` command outside a virtual environment; use `python3`. Every `python` in this skill's commands means this interpreter.
10. **Validate before you present:** run `validate_bom.py` and fix every error. If `jsonschema` is not installed, install it into a virtual environment (`.bob/skills/cyclonedx/GETTING-STARTED.md`, section 1; a bare `pip install` into the system Python is refused on many Linux systems). If you cannot install it, run with `--no-schema` and tell the user that schema validation did not run.

## Do not read the bundled schema whole

[schema/2.0/cyclonedx-2.0-bundled.schema.json](schema/2.0/cyclonedx-2.0-bundled.schema.json) is about 1 MB: 34 modular schemas bundled together, copied from the CycloneDX specification repository. Instead of reading it:

- [reference/system-schema.md](reference/system-schema.md) is the generated field reference for the system modules (`blueprint`, `usecase`, `definitions`, `inventories`, `component`, `party`).
- [reference/tm-schema.md](reference/tm-schema.md) is the generated field reference for the threat-model modules (`threat`, `control`, `risk`, `weakness`, `standard`).
- `python .bob/skills/cyclonedx/scripts/schema_tool.py modules` lists all 34 modules, `outline <module>:<object>` prints one object's fields and enums, and `extract <module>:<object> -o <file>` writes a standalone schema for one module (for example `threat:threats`; write it to `<scratch>`, not into the repository; `-o -` prints it).

## Files in this skill

| Path | Purpose |
|---|---|
| `workflows/` | The two step-by-step workflows. |
| `scripts/validate_bom.py` | Validates a BOM: schema, refId uniqueness, dangling references, BOM-Links, and the slice against its system BOM. For a threat-model BOM it also runs the checks in `tm_checks.py`. |
| `scripts/tm_checks.py`, `scripts/tm_rules.py` | Threat-model checks: identifiers against the reference files, registered `lfai:` properties, coverage, the catalogue sweep, contradictions, reasons and reviews. |
| `scripts/slice_use_case.py` | Lists use cases, cuts the system slice for one use case into a TM-BOM skeleton (or updates an existing TM-BOM), adds serial numbers, and links the system BOM and each TM-BOM to each other. |
| `scripts/schema_tool.py` | Module-by-module navigation and extraction of the bundled schema; regenerates the schema references. |
| `scripts/visualise_bom.py`, `scripts/visualise_bom.html` | Writes an interactive, offline HTML map of one or more BOMs: the documents and BOM-Links between them, every element with where it is declared and what references it (including through slice copies in TM-BOMs), and the schema's reference fields. The `.html` file is its page template. |
| `scripts/tm_to_markdown.py` | Writes a TM-BOM as a Markdown threat table (threats, controls, and not-applicable decisions with their reasons) for people to read and review. |
| `scripts/fetch_catalogues.py` | Refreshes the threat catalogues in `reference/catalogues/` from their publishers. |
| `scripts/tests/` | The test suite for the scripts. |
| `reference/threat-model-policy.json` | Which catalogues are swept for which kind of element, the allowed `lfai:` properties, and the recorded catalogue decisions. |
| `reference/catalogues/` | ID, title and link for each threat catalogue, with its edition and licence notice. |
| `reference/` (other files) | Generated system and TM schema references, and the 1.7 quick reference. |
| `examples/` | The Code Assistant system BOM and a worked, linked TM-BOM for Sub Use Case 1b. Both validate. `tm-bom.code-assistant-1b.threats.md` is the TM-BOM's generated threat table. |
| `schema/2.0/` | The bundled CycloneDX 2.0 schema. |

The scripts need Python 3.9 or later. `validate_bom.py` also needs the packages in `scripts/requirements.txt` (`jsonschema`, `rfc3339-validator`); `fetch_catalogues.py` also needs `pyyaml` and `pypdf` (`scripts/requirements-dev.txt`). The other scripts use the standard library only.

## Reminders

- Ask questions with `ask_followup_question`, and ask before adding a serial number to a system BOM in place (`--assign-serial`). Linking the system BOM to each TM-BOM is the default: the slicer adds the system BOM's `threat-model` links when it writes a TM-BOM, without asking. Tell the user it did. If they say the system BOM must not be edited, slice from a copy of it, so the links go into the copy, and say so.
- Run scripts with `execute_command` from the repository root.
- Never present a BOM that has not been through `validate_bom.py`, and report its result.
