# AT Reporting Centre: deploy and test

Status: **built and tested against a mocked SharePoint REST API; not yet run in
a tenant.** Do steps 1–7 on a test site first. Flow AT1 (step 5) has passed the
repo's static checks and its Office Script the parsing tests, but has not been
imported into an environment yet.

## 1. Create the lists

Choose either route.

**PnP PowerShell** (site owner):

```powershell
./provisioning/Provision-ATReportingCentre.ps1 -SiteUrl https://<tenant>.sharepoint.com/sites/<at-site> `
    -ClientId <pnp-app-id> -Interactive -SkipPage
# optional: load the original exports
./provisioning/Provision-ATReportingCentre.ps1 -SiteUrl ... -ClientId <pnp-app-id> -Interactive -SkipLists -SkipPage -CsvFolder ./samples
```

**From the page** (after step 2): *Data sources › Create or repair lists*. This
needs Manage Lists permission. It creates the missing lists and columns, and
leaves existing ones alone.

## 2. Upload the page

SharePoint Online downloads `.html` files from libraries instead of showing
them. The page is therefore uploaded as **`AT-Reporting-Centre.aspx`** to
**Site Assets**. Uploading an `.aspx` file needs **custom script** allowed on
the site:

1. A SharePoint admin allows custom script on the site:
   `Set-SPOSite -Identity <site-url> -DenyAddAndCustomizePages 0`.
   In SharePoint Online this lapses on its own after 24 hours.
2. Upload the page: run the provisioning script without `-SkipPage`, or rename
   `AT-Reporting-Centre.html` to `.aspx` and upload it to Site Assets.
3. Leave the setting to lapse, or set it back with `-DenyAddAndCustomizePages 1`.

**Check in your tenant:** after custom script is blocked again, open the page
and confirm that it still renders (test T10). Replacing the page later needs
the window reopened. If your tenant policy refuses custom script outright, the
supported route is an SPFx web part that wraps the same code. That is not
built yet.

## 3. Put it on a page

- **Direct link:** `https://<tenant>.sharepoint.com/sites/<at-site>/SiteAssets/AT-Reporting-Centre.aspx`
- **Embedded:** add an *Embed* web part to a modern page, with
  `<iframe src="/sites/<at-site>/SiteAssets/AT-Reporting-Centre.aspx?embed=1" width="100%" height="1400"></iframe>`.
  `?embed=1` hides the logo and footer. If the web part refuses the address,
  add the tenant domain under *Site settings › HTML Field Security*.
- Deep links: `…/AT-Reporting-Centre.aspx#/blockers`, `#/decisions`, `#/quality`.

## 4. Permissions

| Who | Needs |
|-----|-------|
| Viewers | Read on the eight lists and Site Assets |
| People who maintain the data | Edit on the data lists |
| People who record decisions | Edit on **AT Decisions** only. Restrict this list: whoever can edit it can record an approval |
| Whoever runs *Create or repair lists* | Manage Lists on the site |
| People who upload CSVs for flow AT1 | Contribute on **AT CSV Drop** (no rights on the lists needed) |
| The account behind AT1's SharePoint and Excel connections | Edit on the data lists, AT Audit Evidence and AT CSV Drop; Read on Site Assets › AT Import |

## 5. Automatic CSV import (flow AT1)

With this in place nobody needs the page or a script to load data: they save
a CSV into the **AT CSV Drop** library and, within about 5 minutes, flow AT1
adds or updates the matching list by key, writes the outcome on the file,
logs the run in **AT Audit Evidence** and emails the uploader and the AT owner.
Nothing is ever deleted.

```
AT CSV Drop ──(new or replaced file)──▶ AT1 ──▶ Office Script AT-Parse-CSV (reads the CSV,
                                         │      picks the list from its columns, types values)
                                         ├──▶ the AT list: update the item with that key, or add it
                                         ├──▶ the file: Import status, Import summary, Imported rows
                                         ├──▶ AT Audit Evidence: one Import row
                                         └──▶ email: uploader + ATOwnerEmail
```

Why an Office Script: Power Automate has no CSV reader that copes with quoted
commas and line breaks inside fields, which the Notes columns have. The script
does the same checks as the page and the skill (same schema, built into it by
`tools/build_templates.py`).

1. **Library.** Step 1's provisioning script creates *AT CSV Drop* (with
   *Import status*, *Import summary*, *Imported rows*, *Import stamp*,
   *Submitted by*) and the
   folder *Site Assets › AT Import*. Give the people who upload Contribute on
   the library. They don't need edit rights on the lists: the flow writes them
   with its own connection.
2. **Office Scripts** must be allowed in the tenant (Microsoft 365 admin
   centre › Settings › Org settings › Office Scripts, including *Let users
   with access to Office Scripts run them with Power Automate*).
3. **Runner workbook and script.** Signed in as the account that will own the
   flow's connections:
   1. In *Site Assets › AT Import*, create a blank Excel workbook named
      `AT-Import-Runner.xlsx`. The script never writes to it; Excel needs a
      workbook to run a script in.
   2. Open it in Excel for the web, *Automate › New script*, replace the
      sample code with the whole of
      [`powerautomate/office-scripts/AT-Parse-CSV.ts`](powerautomate/office-scripts/AT-Parse-CSV.ts),
      name it **AT-Parse-CSV** and save.
   3. Scripts save to your OneDrive (*Documents › Office Scripts*). Copy
      `AT-Parse-CSV.osts` from there into *Site Assets › AT Import*, so the
      script belongs to the site, not to a person.
   4. When the schema changes, `tools/build_templates.py` rebuilds the `.ts`
      file: paste it in again and copy it over the site's copy.
4. **Import the solution** (`ATReportingCentre_<version>.zip` from the
   deployment kit, built by `python ../SharePointGovernance/tools/build_kit.py --root . --out dist`):
   choose the three connections, then set the environment variables:

   | Variable | Value |
   |----------|-------|
   | AT site URL | The AT site, no trailing slash |
   | AT import enabled | **No** until step 5 is done |
   | AT owner email | A shared mailbox that should see every import and every failure |
   | AT CSV date order | `DMY` (UK). Only used for files where no date has a day over 12 |

5. **Bind the Excel step.** Open AT1, open *Run_parse_script* and pick
   Location = the AT site, Document library = Site Assets, File =
   `AT Import/AT-Import-Runner.xlsx`, and the script `AT-Parse-CSV`. Its
   parameters then appear: set **csv** = *Outputs* of `Compose_csv_text`,
   **fileName** = *File name with extension*, **dateOrder** = the *AT CSV date
   order* variable, and leave the optional **existing** empty (the imported
   values are shown in the action's description if they are cleared). Save.
   If you use the Copilot agent, bind AT2's Excel step too
   ([copilot/README.md](copilot/README.md), step 2). These are the only edits
   made in the designer, like choosing connections: export the solution afterwards and
   keep it with the release record.
6. Set **AT import enabled** to **Yes** and run tests T13–T19 below.

Re-importing a file: upload it again over the old one (same name is fine) or
set its *Import status* back to *Pending*. The flow ignores its own status
edits (it stamps *Import stamp* each time and only runs for changes more than
2 minutes after that stamp), so wait 2 minutes after an import before
replacing the same file, or use *Pending*.

Limits: Excel's Run script action times out after 2 minutes and allows 1,600
runs a day per connection; requests over 5 MB fail. AT files are a few KB.
Rows are written one at a time (about 1–2 seconds each), fine for these lists.

### When an import fails

The file shows *Failed* and the uploader and owner get a *Flow failed* email
listing the failed steps. Rows written before the failure stay, and nothing
was deleted, so it is safe to fix the cause and set *Import status* back to
*Pending*. Usual causes:

| Email shows | Cause | Fix |
|-------------|-------|-----|
| Run_parse_script failed, *script not found* or *file not found* | Excel step not bound, or the script/workbook moved | Step 5 above |
| Run_parse_script failed, *Office Scripts disabled* | Tenant setting | Step 2 above |
| Mark_processing failed, 404 | The *AT CSV Drop* columns are missing | Re-run the provisioning script |
| Find_existing failed, 400 *column does not exist* | A list was made by hand with different internal names | Create the list with the provisioning script, or rename the column |

A file that is *Rejected* had columns that match no AT list (or mixed day-first
and month-first dates); its summary says which. Nothing was written. A file
that is *Imported with errors* was written except for the values or rows its
summary lists.

## 6. Copilot agent (optional)

The **AT Reporting assistant** is a Copilot Studio agent for Microsoft 365
Copilot and Teams. Its tools are agent flows AT2–AT5, which are in this
solution: snapshot, preview, submit (through AT CSV Drop and AT1) and import
status. Set it up after step 5: [copilot/README.md](copilot/README.md),
which has its own tests, C1–C9.

## 7. Test

| # | Test | Expected |
|---|------|----------|
| T1 | Open the page from Site Assets | Status shows **Live**, the site name and *Signed in as you*. No sample-data banner |
| T2 | With no lists yet | Overview says no AT lists were found. *Data sources › Create or repair lists* creates the eight lists |
| T3 | Drop the files from `samples/` on *Data sources* | Nine files are processed. `AT Blockers 1.csv` is reported as identical and not loaded. A *Copy rows* button appears per dataset |
| T4 | Copy each dataset in, then copy Weekly Ops again | First pass: *n added, 0 failed*. Second pass: *0 added, 1 updated*. Blank-key rows are not copied unless ticked |
| T5 | *Clear CSV and sample data*, then *Load from SharePoint* | Every view shows list data. Dates appear in the site's format. *Open* links go to the list item |
| T6 | Data quality | The eight v5 findings appear (8,500%, variance, category/status, missing owner, audit 0 records, board pack outputs, duplicate file, history) |
| T7 | Edit an item in the list, wait for auto-refresh or press *Load from SharePoint* | The change shows without reloading the page |
| T8 | Decisions: submit AT-D-003, *Approve with conditions*, fill in owner, due date and evidence, *Record independent verification* | The list item shows Status *Conditions verified*, the condition fields and three AuditLog lines naming you |
| T9 | Open the same decision in two tabs, act in one, then act in the other | The second is refused (*Someone else changed this decision*) and reloads |
| T10 | After custom script is blocked again (step 2) | The page still opens and loads data |
| T11 | Phone width, and in the Embed web part | Readable. Tables scroll sideways |
| T12 | Open the downloaded `.html` from disk | Sample data with a *Sample data, not live* badge. CSV upload works. SharePoint can't connect, and the page says why |

| T13 | Upload `templates/examples/AT Blockers.csv` to *AT CSV Drop* | Within 5 min: *Import status* Imported, *Imported rows* 2, BLK-002 and BLK-003 in AT Blockers, an *Import* row in AT Audit Evidence, a summary email to you and the owner |
| T14 | Upload the same file again over the first copy (wait 2 min after T13) | Runs again: *Added 0, updated 2*. No duplicate items |
| T15 | Upload `samples/AT Weekly Ops.csv` (US dates, `8,500%`) | Imported. 2026-W25 has start date 15 June 2026; the summary says *MDY (from the file)* and 3 rows without WeekKey were skipped |
| T16 | Upload a CSV with unrelated columns, and a `.xlsx` | Both *Rejected* with a reason; no list changed |
| T17 | Upload a Top Issues CSV with `lots` in Occurrences | *Imported with errors*; the item is written without Occurrences and the summary names the value |
| T18 | Set a file's *Import status* to *Pending* | Imported again within 5 min |
| T19 | With *AT import enabled* = No, upload a file | Nothing happens; the file stays *Pending* |

Automated equivalents: `node tests/ui-check.cjs` (T1–T9, T12 against a mocked
REST API) and `node tests/office-script.test.cjs` (the Office Script's parsing,
T15–T17's decisions).
