# AT Reporting Centre: deploy and test

Status: **built and tested against a mocked SharePoint REST API; not yet run in
a tenant.** Do steps 1–5 on a test site first.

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

## 5. Test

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

Automated equivalent (T1–T9, T12 against a mocked REST API):
`node tests/ui-check.cjs`.
