# AT Reporting Centre

A live front end for the Autonomous Trucks (AT) reporting data, hosted in
SharePoint Online. It reads **SharePoint lists** and **CSV files**, and replaces
the standalone *HPUK_AT_Dashboard_Decisions_v5.html* review file, which could
only show the six CSV exports embedded in it.

One self-contained page, `AT-Reporting-Centre.html`. It has no external
scripts, fonts or CDNs. It is uploaded to the site as `AT-Reporting-Centre.aspx`
and can be shown on a modern page with the Embed web part.

## What it does

| View | Contents |
|------|----------|
| Overview | Latest week and month with their source targets, trend charts once there are two or more keyed records, open, high, overdue and unowned blockers, decisions awaiting approval, latest audit and board-pack runs, top issues |
| Weekly Ops, Monthly, Blockers, Top Issues, Roadmap, Audit Evidence, Board Packs | Every record, with filter, column sort, blank-key rows on request, CSV download, and, when live, links to each SharePoint item and its New form. Roadmap adds a timeline |
| Decisions | A decision register with a workflow: draft → submit → approve, approve with conditions, decline or request information → record condition owner, due date and evidence → verify. Every step is appended to an audit trail with the user and time. Live, it writes to the **AT Decisions** list as the signed-in SharePoint user and refuses to overwrite a decision someone else changed since it loaded |
| Data quality | Findings worked out from whatever is loaded: percentages over 100%, variance that doesn't add up, category and status swapped, missing owner or due date, overdue items, "Success" runs with no records or no output, placeholder `0` text, duplicate keys, duplicate files, unreadable dates and numbers, missing columns. It reproduces all eight findings in the v5 file. Source values are never changed |
| Data sources | Load CSVs (drag and drop), connect SharePoint, map each dataset to a list, create or repair the lists, copy loaded CSV rows into a list, auto-refresh, settings export and import |

### Data sources

- **SharePoint lists (live).** When the page is opened from a SharePoint site,
  it finds the site and reads the lists through the SharePoint REST API with
  the user's own permissions. Nobody sees or changes anything they couldn't
  already. Auto-refresh is available (1–30 min).
- **CSV files.** Drop in list exports ("Export › Export to CSV") or any CSV
  with the same headers, delimited by commas, semicolons or tabs. Files are
  matched to a dataset by their column names. Unknown files are shown as
  their own tab, and an identical second copy of a file is ignored. Day/month
  order for ambiguous dates is a setting. Optionally, the files are remembered
  in this browser.
- **CSV → list.** A loaded CSV can be copied into its list. Rows are matched on
  the dataset key: an existing key updates that item, a new key adds one, and
  nothing is deleted.
- **Sample data.** Opened outside SharePoint, the page shows the original
  six exports (19 June 2026) plus example issues, roadmap and the three demo
  decisions, clearly badged *Sample data, not live*. On SharePoint, sample
  data is never shown unless someone asks for it.

## CSV templates

[`templates/`](templates/) has one blank CSV per list (header row only), worked
examples in `templates/examples/`, and [`CSV-FORMAT.md`](templates/CSV-FORMAT.md)
explaining every column: type, allowed values, date and number format.
Fill in a template and drop it on *Data sources*, or load a folder of them with
the provisioning script's `-CsvFolder`.

## Claude skill: at-reporting

[`skills/at-reporting/`](skills/at-reporting/SKILL.md) automates the data
preparation. Give Claude the week's AT data in any form: the AT Weekly Data
Entry workbook, an email, pasted figures, a board pack or list exports. Claude
then:

1. extracts the rows and writes the upload CSVs in template format with
   `scripts/at_csv.py write`, refusing unknown columns rather than dropping them
2. normalises existing CSVs (`normalise`), reading each file's day/month order
   from its unambiguous dates
3. runs the dashboard's data quality checks (`validate`) and reports what to
   fix at source, never changing a figure
4. drafts the weekly update (`summary`)
5. works with the SharePoint lists through `scripts/ATSharePoint.ps1` (PnP PowerShell, as the
   signed-in user): **Export** the live lists to CSV, **Preview** exactly what
   would be added or updated (column by column), and, only after you confirm
   that preview, **Import**. Rows are matched on the key, unchanged rows are left
   alone, and nothing is deleted

It never records decision outcomes, and it only drafts new decisions as
`Draft`. The SharePoint step needs a shell on a machine that can sign in to
the tenant: Claude Code, or a desktop session with your computer attached,
with PnP.PowerShell 2.x and your PnP app registration. In a browser-only chat,
Claude hands over the CSVs and you upload them on the Reporting Centre's
*Data sources*.

**Install:** run `python tools/package_skill.py` and upload `dist/at-reporting.zip`
in Claude under *Settings › Capabilities › Skills*, or copy the folder into
`~/.claude/skills/` for Claude Code. The skill's `references/schema.json` and
`csv-format.md` are copies, kept in step by `tools/build_templates.py`.

## Lists

Eight lists, defined in [`sharepoint/list-schema.json`](sharepoint/list-schema.json).
Column names are the CSV headers, so a list's CSV export loads straight back in.

| List | Key | From |
|------|-----|------|
| AT Weekly Ops | WeekKey | v5 CSV |
| AT Monthly Performance | MonthKey | v5 CSV |
| AT Blockers | BlockerID | v5 CSV |
| AT Audit Evidence | EvidenceID | v5 CSV |
| AT BoardPack Runs | RunID | v5 CSV |
| AT Top Issues | IssueID | v5 "live operations" snapshot |
| AT Roadmap | Workstream | v5 "live operations" snapshot |
| AT Decisions | DecisionID | v5 decisions demo, now real |

Lists made another way (for example "Create list from CSV") also work: columns
are matched by display name or internal name, and missing columns are reported.
Percentages such as `8,500%` are kept as text so the source value isn't
silently rescaled. Owner is plain text; separate several names with `;`.

## Layout

```
ATReportingCentre/
├── AT-Reporting-Centre.html      the built page (upload as .aspx)
├── src/                          page source template
├── sharepoint/list-schema.json   lists, columns, keys (single source of truth)
├── samples/                      the original CSV exports + example issues, roadmap, decisions
├── templates/                    CSV upload templates (blank + examples/) and CSV-FORMAT.md
├── assets/                       logo embedded in the page
├── provisioning/                 Provision-ATReportingCentre.ps1 (PnP): lists, CSV import, page upload
├── tools/build_page.py           builds the page from src + schema + samples + logo
├── skills/at-reporting/          Claude skill: source data → CSVs → checks → SharePoint (preview, import, export)
├── tools/build_templates.py      builds templates/ and the skill's references from the schema
├── tools/package_skill.py        zips the skill for upload to Claude
├── tests/ui-check.cjs            Playwright end-to-end check (local file + mocked SharePoint)
├── tests/test_at_csv.py          tests for the skill's CSV script (pytest)
└── tests/test-ATSharePoint.ps1    tests for the skill's SharePoint script, with stand-in PnP cmdlets (pwsh)
```

Deployment and test steps: [DEPLOY-AND-TEST.md](DEPLOY-AND-TEST.md).

## Changing it

Edit `src/AT-Reporting-Centre.src.html` or `sharepoint/list-schema.json`, then:

```
python tools/build_page.py
python tools/build_templates.py
python -m pytest tests/test_at_csv.py
pwsh tests/test-ATSharePoint.ps1
node tests/ui-check.cjs        # needs Playwright and Chromium
```

`python tools/build_page.py --check` fails if the built page is out of date.

## Limits

- **Hosting.** The page needs to run script on the site (see
  DEPLOY-AND-TEST.md, step 2). If your tenant won't allow that, the durable
  route is to package the same code as an SPFx web part. That is not built yet.
- **Recording isn't authorising.** The Decisions view records outcomes. Who may
  record them is whoever can edit the AT Decisions list. Restrict that list,
  and keep formal approvals (for example Power Automate Approvals) where a
  delegated authority requires them.
- **Opened from disk**, the page can't read SharePoint lists, because browsers
  block that across addresses. CSV and sample data still work.
- Person, lookup, hyperlink and managed-metadata columns are read but not
  written. The schema uses none of them.
