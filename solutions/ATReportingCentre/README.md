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
├── tools/build_templates.py      builds templates/ from the schema
└── tests/ui-check.cjs            Playwright end-to-end check (local file + mocked SharePoint)
```

Deployment and test steps: [DEPLOY-AND-TEST.md](DEPLOY-AND-TEST.md).

## Changing it

Edit `src/AT-Reporting-Centre.src.html` or `sharepoint/list-schema.json`, then:

```
python tools/build_page.py
python tools/build_templates.py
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
