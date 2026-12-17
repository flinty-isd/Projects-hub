"""Build the CSV upload templates from sharepoint/list-schema.json.

Writes, under templates/:
  <List>.csv             header row only: fill in and upload
  examples/<List>.csv    the same headers with worked example rows
  CSV-FORMAT.md          what goes in each column
and keeps generated copies in step:
  skills/at-reporting/references/schema.json, csv-format.md
  sharepoint/list-schema.json 'lists' (repo-wide format, for validate_flows.py)
  powerautomate/office-scripts/AT-Parse-CSV.ts (the Office Script flow AT1 runs)

    python tools/build_templates.py          # build
    python tools/build_templates.py --check  # fail if templates/ is out of date

The files are UTF-8 with a byte-order mark and CRLF line endings, with every
value quoted: the format SharePoint's "Export to CSV" produces, and one Excel
opens without mangling the characters.
"""
import csv
import io
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "templates"

# What each column holds. Columns not listed take the generic text for their type.
DESCRIBE = {
    "Title": "Short name. Optional.",
    "WeekLabel": "Display name of the week, e.g. Week 26.",
    "WeekKey": "Unique ID of the week: YYYY-Www (ISO week), e.g. 2026-W26.",
    "WeekStartDate": "Monday of the week.",
    "WeekEndDate": "Sunday of the week.",
    "Utilisation": "Percentage with a % sign, e.g. 78%.",
    "ShiftTargetUtilisation": "Percentage with a % sign, e.g. 85%.",
    "ShiftTargetContainers": "Target containers for the period the report uses.",
    "Month": "Display name of the month, e.g. June 2026.",
    "MonthKey": "Unique ID of the month: YYYY-MM, e.g. 2026-06.",
    "MIR": "Percentage with a % sign, e.g. 1.6%.",
    "VarianceToTarget": "TotalContainers minus MonthTarget (negative when below target).",
    "BlockerID": "Unique ID, e.g. BLK-002.",
    "Owner": "Person or role. Several: separate with a semicolon, e.g. Yard Ops Manager; AT Lead.",
    "Escalated": "Yes or No.",
    "Escalated1": "True or False. Kept from the original export; keep it in step with Escalated.",
    "EvidenceID": "Unique ID, e.g. EVD-002.",
    "RecordCount": "Records processed. 0 with Success is flagged for review.",
    "ErrorCount": "Errors found. Above 0 with Success is flagged.",
    "RunID": "Unique ID, e.g. RUN-2026-06-26-001.",
    "EvidenceLink": "Full link (https://...) to the evidence.",
    "PPTXUrl": "Full link (https://...) to the PowerPoint output.",
    "PDFUrl": "Full link (https://...) to the PDF output.",
    "IssueID": "Unique ID, e.g. ISS-006.",
    "Occurrences": "How many times it happened in the week.",
    "Workstream": "Unique workstream name.",
    "BarLabel": "Short text shown on the timeline bar.",
    "DecisionID": "Unique ID, e.g. AT-D-004.",
    "Authority": "Role or forum that decides.",
    "Options": "One option per line, each as: option | impact. Keep the whole cell in quotes.",
    "RecommendedOption": "Must match an option name exactly.",
    "SelectedOption": "Leave blank: the Decisions workflow fills it in.",
    "Rationale": "Leave blank for a new decision: the workflow fills it in.",
    "ConditionOwner": "Leave blank for a new decision.",
    "ConditionDue": "Leave blank for a new decision.",
    "ConditionEvidence": "Leave blank for a new decision.",
    "AuditLog": "Leave blank: the workflow appends to it. Don't edit existing lines.",
}
TYPE_TEXT = {
    "Text": "Text, up to 255 characters.",
    "Note": "Text, any length; line breaks allowed inside quotes.",
    "Number": "Number only: no commas, units or % sign. Decimals use a point.",
    "Date": "Date as YYYY-MM-DD.",
    "Boolean": "True or False.",
    "Choice": "One of the listed values.",
}

EXAMPLES = {
    "weekly": [
        ["Week 26", "2026-W26", "2026-06-22", "2026-06-28", "6481", "1.67", "77%", "34.3", "6900", "2.5", "85%", "Previous", "Actual", "2026-06-29"],
        ["Week 27", "2026-W27", "2026-06-29", "2026-07-05", "6900", "1.78", "79%", "33.8", "6900", "2.5", "85%", "Current", "Actual", "2026-07-06"],
    ],
    "monthly": [
        ["June 2026", "2026-06", "18494", "16576", "1918", "35070", "1.6%", "34.3", "40000", "-21506", "Actual", "2026-07-01"],
        ["July 2026", "2026-07", "23419", "20365", "3054", "43784", "1.7%", "35.9", "40000", "-16581", "Forecast", "2026-07-06"],
    ],
    "blockers": [
        ["Block transfers", "BLK-002", "High numbers of yard block transfers.", "ATs reroute, adding cycle time.", "Operations", "Open", "High",
         "Yard Operations Manager; AT Lead", "2027-01-29", "Review block allocation rules with planning.", "Yes", "2026-06-22", "2026-06-29", "True"],
        ["YC rear leg detection", "BLK-003", "Rear-leg detection blocked bypass-lane travel.", "Congestion in impacted blocks.", "Technology", "Resolved", "Medium",
         "AT Systems Lead", "2026-06-30", "Software fix deployed to production.", "No", "2026-06-08", "2026-06-29", "False"],
    ],
    "audit": [
        ["Weekly ops sync", "EVD-002", "Sync", "2026-06-29", "Success", "SharePoint", "14", "0", "All rows validated against the source report.", "Data Analyst"],
    ],
    "boardpack": [
        ["Week 26 board pack", "RUN-2026-06-29-001", "2026-06-29", "Success", "SNAP-2026-06-29", "1", "2", "No validation errors.", "Board pack flow",
         "https://example.sharepoint.com/sites/at/Evidence/RUN-2026-06-29-001", "https://example.sharepoint.com/sites/at/BoardPacks/AT-2026-W26.pptx",
         "https://example.sharepoint.com/sites/at/BoardPacks/AT-2026-W26.pdf"],
    ],
    "issues": [
        ["AT module crashes", "ISS-006", "20 crashes in the week; top-5 issue 8 weeks running. Phase-2 hardware fix planned.", "Week 26", "20", "Open", "2026-06-22"],
        ["BSS failures", "ISS-007", "12 charging issues; affects efficiency as the fleet grows.", "Week 26", "12", "In progress", "2026-06-22"],
    ],
    "roadmap": [
        ["Berths 4 & 5", "2026-04-13", "2026-05-04", "UAT to live", "Complete"],
        ["Phase 1 to 2 trucks", "2026-11-30", "2027-03-15", "WW retrofit + FXT", "Planned"],
    ],
    "decisions": [
        ["Berth 6 go-live date", "AT-D-004", "Programme board",
         "Go live 15 June | On plan; less test time\nGo live 29 June | Two more weeks of testing; later benefits",
         "Go live 29 June", "", "Draft", "", "", "", "", "", "2026-06-29"],
    ],
}


def csv_text(headers, rows):
    buf = io.StringIO()
    w = csv.writer(buf, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    w.writerow(headers)
    w.writerows(rows)
    return "\ufeff" + buf.getvalue()


def build():
    schema = json.loads((ROOT / "sharepoint" / "list-schema.json").read_text(encoding="utf-8"))
    files = {}
    md = [
        "# AT CSV upload format",
        "",
        "Generated by `tools/build_templates.py` from `sharepoint/list-schema.json`. Don't edit by hand.",
        "",
        "One CSV per list. Start from the blank template in this folder (header row only) or copy a worked",
        "example from `examples/`, fill in rows, then either:",
        "",
        "- drop the files on **Data sources** in the AT Reporting Centre (and, when connected, *Copy rows*",
        "  into the list), or",
        "- run `provisioning/Provision-ATReportingCentre.ps1 -CsvFolder <folder>`.",
        "",
        "## Rules for every file",
        "",
        "- **Keep the header row exactly as it is.** Column order doesn't matter; extra columns are ignored.",
        "- **Every row needs its key** (the ID column marked *key* below). Rows without one are kept but left",
        "  out of summaries and are not copied into lists. A row whose key is already in the list **updates** it.",
        "- **Dates:** `YYYY-MM-DD`, e.g. `2026-06-29`. Other formats work, but `29/06/2026` vs `06/29/2026` depends",
        "  on the page's date-order setting.",
        "- **Numbers:** digits only, e.g. `18494` not `18,494`. Percentages are text with a `%` sign: `78%`.",
        "- **Choice columns:** use the listed values. Other values are accepted but stand out in reports.",
        "- **Save as CSV UTF-8.** In Excel: *File › Save As › CSV UTF-8 (Comma delimited)*. Semicolon-delimited",
        "  files also load.",
        "- File names don't matter (files are matched by their columns), but keeping the list name helps.",
        "",
    ]
    for ds in schema["datasets"]:
        headers = [f["name"] for f in ds["fields"]]
        examples = EXAMPLES.get(ds["id"], [])
        for row in examples:
            if len(row) != len(headers):
                raise SystemExit(f"{ds['id']}: example row has {len(row)} values, expected {len(headers)}")
        files[f"{ds['list']}.csv"] = csv_text(headers, [])
        files[f"examples/{ds['list']}.csv"] = csv_text(headers, examples)
        md += [f"## {ds['list']}", "", f"Key: **{ds['key']}** · file: `{ds['list']}.csv`", "",
               "| Column | Type | What to enter | Example |", "|---|---|---|---|"]
        for i, f in enumerate(ds["fields"]):
            what = DESCRIBE.get(f["name"], TYPE_TEXT[f["type"]])
            if f["type"] == "Choice":
                what += " Values: " + ", ".join(f"`{c}`" for c in f["choices"]) + "."
            if f["type"] == "Date" and "YYYY" not in what:
                what += " Format YYYY-MM-DD."
            ex = examples[0][i].replace("\n", " ⏎ ") if examples else ""
            key = " (key)" if f["name"] == ds["key"] else ""
            md.append(f"| {f['name']}{key} | {f['type']} | {what.replace('|', '&#124;')} | {ex.replace('|', '&#124;')} |")
        md.append("")
    files["CSV-FORMAT.md"] = "\n".join(md)
    files = {OUT / n: t for n, t in files.items()}

    # The 'lists' section in the repo-wide schema format, for validate_flows.py.
    type_map = {"Date": "DateTime"}
    lists = [{"listTitle": ds["list"], "template": "GenericList", "listDescription": f"AT Reporting Centre: {ds['name']}",
              "fields": [{"internalName": f["name"] if f["name"] == "Title" else f["name"].replace(" ", ""),
                          "displayName": f["name"], "type": type_map.get(f["type"], f["type"]),
                          **({"choices": f["choices"]} if f.get("choices") else {})} for f in ds["fields"]]}
             for ds in schema["datasets"]] + schema.get("libraries", [])
    full = json.loads((ROOT / "sharepoint" / "list-schema.json").read_text(encoding="utf-8"))
    full["lists"] = lists
    files[ROOT / "sharepoint" / "list-schema.json"] = json.dumps(full, indent=2, ensure_ascii=False) + "\n"

    # The Office Script flow AT1 runs, with the dataset definitions embedded.
    slim = [{"id": ds["id"], "name": ds["name"], "list": ds["list"], "key": ds["key"], "order": ds["order"],
             "fields": [{k: f[k] for k in ("name", "type", "choices") if k in f} for f in ds["fields"]]}
            for ds in schema["datasets"]]
    script = (ROOT / "src" / "office-scripts" / "AT-Parse-CSV.src.ts").read_text(encoding="utf-8")
    if script.count("__DATASETS__") != 1:
        raise SystemExit("AT-Parse-CSV.src.ts must contain __DATASETS__ exactly once")
    files[ROOT / "powerautomate" / "office-scripts" / "AT-Parse-CSV.ts"] = script.replace("__DATASETS__", json.dumps(slim, indent=2, ensure_ascii=False))
    skill = ROOT / "skills" / "at-reporting" / "references"
    files[skill / "schema.json"] = files[ROOT / "sharepoint" / "list-schema.json"]
    files[skill / "csv-format.md"] = files[OUT / "CSV-FORMAT.md"].replace(
        "Generated by `tools/build_templates.py` from `sharepoint/list-schema.json`. Don't edit by hand.",
        "Copy of the solution's templates/CSV-FORMAT.md (generated; don't edit by hand). Blank templates and examples live in the solution's templates/ folder.")
    return files


def main():
    files = build()
    if "--check" in sys.argv:
        stale = [str(p.relative_to(ROOT)) for p, t in files.items() if not p.exists() or p.read_bytes() != t.encode("utf-8")]
        if stale:
            raise SystemExit("out of date (" + ", ".join(stale) + "): run python tools/build_templates.py")
        print("templates and skill references are up to date")
        return
    for p, text in files.items():
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(text.encode("utf-8"))
    print(f"wrote {len(files)} files (templates, skill references, list schema, Office Script)")


if __name__ == "__main__":
    main()
