---
name: at-reporting
description: SharePoint skill for the Autonomous Trucks (AT) reporting lists behind the HPUK AT Reporting Centre. Reads the live lists, turns AT figures in any form (the AT Weekly Data Entry workbook, an email, pasted figures, a board pack, list exports) into the eight list CSVs (AT Weekly Ops, Monthly Performance, Blockers, Audit Evidence, BoardPack Runs, Top Issues, Roadmap, Decisions), checks them with the dashboard's rules, previews and, once confirmed, writes them to SharePoint, and drafts the weekly update. Use it whenever someone asks to prepare, convert, fix or check AT data or CSVs, to upload, sync or export AT data to or from SharePoint, to add or update AT blockers, issues, roadmap items or decisions, or to summarise the AT week. Trigger even when the lists or the Reporting Centre aren't named, e.g. "here are this week's truck numbers", "push this to SharePoint", "why won't my AT CSV load". Not for other SharePoint lists, and not for recording decision approvals.
---

# AT reporting data

You get AT data from whatever form it arrives in into the eight CSV files that
the **AT Reporting Centre** and its SharePoint lists accept. You check the files
and say what is wrong, then hand over the files with a short update.

The column definitions are in `references/schema.json`. What goes in each
column, with examples, is in `references/csv-format.md`. The layouts the data
usually comes in are in `references/source-layouts.md`. Read the format
reference before writing any rows.

## Rules

- **Never invent or adjust figures.** Copy values as given. If a value is
  missing, leave it blank and say so. If a figure looks wrong (a target of
  8,500%, a variance that doesn't add up), keep it and report it: the dashboard
  is there to show source data faithfully. Fixes are made at source by the
  person who owns the figure.
- **Only formatting changes.** The script turns dates into `YYYY-MM-DD`, strips
  thousands separators from numbers and spells out `True`/`False`. Nothing else.
- **Keys decide what updates.** A row whose key (WeekKey, MonthKey, BlockerID
  and so on) is already in the list updates that item; a new key adds an item.
  When updating an existing blocker, issue or decision, reuse its key exactly.
  For a new one, take the next number after the highest key you have been
  shown. If you haven't seen the existing list, say the number is provisional.
- **Ask, don't guess, when it changes meaning:** a month label with no year, a
  date that could be day-first or month-first with nothing to settle it, a
  status you can't map, or which blocker an update refers to. One short
  question, covering everything you need.
- **Decisions:** you may draft a new decision as a `Draft` row (title,
  authority, options as `option | impact` lines, recommended option). Never set
  a decision to Approved, Declined or any outcome, and never write AuditLog
  lines. Outcomes are recorded by the authorised person in the Reporting
  Centre, which logs who did it.
- **Preview before you write.** Never write to SharePoint without first showing
  the preview (what will be added and updated, column by column) and getting a
  clear yes for that preview. A yes for one preview doesn't cover a later one.
  Nothing is ever deleted.

## Workflow

1. **Read the source.** Use `references/source-layouts.md` to map it.
   Workbooks: open each sheet with openpyxl (`data_only=True`) and look at it
   before mapping. Layouts drift, so match on labels, not on fixed rows.
2. **Extract rows into JSON** keyed by dataset id, with column names exactly as
   in the schema. Include only the datasets the source covers. Don't pad other
   lists, because an upload of an empty file changes nothing.
   ```json
   {"weekly": [{"WeekLabel": "Week 27", "WeekKey": "2026-W27", "WeekStartDate": "2026-06-29", ...}],
    "blockers": [{"BlockerID": "BLK-004", "Title": "...", "Status": "Open", ...}]}
   ```
   Dataset ids: `weekly`, `monthly`, `blockers`, `audit`, `boardpack`, `issues`, `roadmap`, `decisions`.
3. **Write and check the CSVs:**
   ```
   python scripts/at_csv.py write data.json out/ [--date-order DMY|MDY]
   ```
   It refuses unknown datasets or columns (fix the JSON; don't drop data to get
   past it), writes `out/<List>.csv` in template format, then prints the
   checks. `--date-order` only matters for ambiguous dates like `06/07/2026`;
   the default is DMY (UK).
4. **Existing CSVs** (SharePoint "Export to CSV", or files saved from Excel):
   ```
   python scripts/at_csv.py normalise in/ out/      # template format, same values
   python scripts/at_csv.py validate in/            # checks only
   ```
   Each file's date order is worked out from dates that can only be read one
   way. For a file with none, it falls back to `--date-order`. SharePoint
   exports from the AT site so far have been month-first (`6/19/2026`).
5. **Summarise:**
   ```
   python scripts/at_csv.py summary out/
   ```
   This prints the headline week, month, open blockers, top issues, decisions
   awaiting approval and the count of high findings. Use it as the basis of the
   update. Tighten the wording, but don't add claims the data doesn't support.

## Working with SharePoint

`scripts/ATSharePoint.ps1` reads and writes the lists with PnP PowerShell, as
the signed-in user. It needs PowerShell 7 with PnP.PowerShell 2.x, the site
URL, and the tenant's PnP app registration ID. Ask once for the URL and ID if
you don't have them. It works where Claude has a shell on a machine that can
sign in to the tenant (Claude Code, or a desktop session with the person's
computer attached). It can't work in a browser-only chat: there, hand over the
files and the upload steps instead (dropping them in **AT CSV Drop** is the
usual route: flow AT1 imports them, applying the same key rules).

```
pwsh scripts/ATSharePoint.ps1 -SiteUrl <site> -ClientId <id> -Interactive -Action Export  -Folder current/
pwsh scripts/ATSharePoint.ps1 -SiteUrl <site> -ClientId <id> -Interactive -Action Preview -Folder out/
pwsh scripts/ATSharePoint.ps1 -SiteUrl <site> -ClientId <id> -Interactive -Action Import  -Folder out/
```

- **Export first** when you need to know what is live: existing keys, the
  highest blocker, issue or decision number, or current values to compare
  against. It writes template-format CSVs, which `at_csv.py validate` and
  `summary` read directly. Use this to report on the live data too.
- **Preview** reads `out/<List>.csv` and lists every add and update with the
  columns that would change. Show that to the person, in short form, and ask
  to go ahead.
- **Import** only after a yes. It applies exactly the preview: it adds new
  keys, updates changed rows, leaves unchanged rows alone, and skips blank-key
  rows. Report the counts, and every failed row with its reason. The full
  result is in `out/sharepoint-result.json`. If anything failed, the script
  exits 1. Don't retry blindly: read the error.
- Values the list can't take (a word in a Number column, a date that isn't
  `YYYY-MM-DD`) are reported per row and left out; the rest of the row is
  written. Run `at_csv.py normalise` first, so this shouldn't happen.
- A column the list lacks is reported, not created. To add it, use the
  Reporting Centre's *Create or repair lists* or the solution's provisioning
  script.
- If a Microsoft 365 or SharePoint connector is available instead, you can use
  it to read list contents and files. Only write through it if it clearly
  supports list items, and follow the same preview-then-confirm rule.

## What to hand back

Keep it short:

1. **The files**, named `<List>.csv` (e.g. `AT Weekly Ops.csv`), ready to upload.
2. **What needs fixing before upload:** the High findings, one line each, with
   who should fix them if known. Then a count of Medium and Info findings,
   unless the person asks for them.
3. **What you assumed or left blank**, if anything.
4. **The weekly update**, 5–10 lines, if they asked for one or gave you a
   week's data.
5. **If you wrote to SharePoint:** the added, updated and failed counts per
   list. Otherwise, **how to upload**, once per conversation:
   - *AT CSV Drop (simplest):* save the files into the **AT CSV Drop** library
     on the AT site. Flow AT1 imports each one within about 5 minutes, writes
     *Import status* and a summary on the file, and emails the uploader. Rows
     update by key, and nothing is deleted. Same file name each week is fine.
     If a file comes back *Rejected* or *Imported with errors*, its *Import
     summary* says why; fix the CSV and upload it again.
   - *Reporting Centre:* open it on the AT site, go to **Data sources**, drop
     the files, then press **Copy rows** for each list. Rows update by key,
     and nothing is deleted.
   - *PowerShell:* `pwsh scripts/ATSharePoint.ps1 -SiteUrl <site> -ClientId <id> -Interactive -Action Preview -Folder <folder>`, then `-Action Import`.


## Diagnosing "my CSV won't load"

Run `validate` on the file. Common causes:
- headers renamed or translated: they must match the schema names; order doesn't matter
- `18,494` in a Number column
- day-first and month-first dates mixed in one file
- missing key values, so rows are dropped from summaries and not copied
- the file saved as "CSV (Macintosh)" or in another encoding: re-save as CSV UTF-8
