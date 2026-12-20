# SharePoint Online governance flows (BAU)

Power Automate flows that keep enforcing the SharePoint Online governance
controls after migration, as part of business-as-usual (BAU) service
operation. The controls come from the **SharePoint Migration PID**, now
**v4.2** (16/09/2026), which is the policy reference. Project-only controls
(change control against project tolerances, wave gates, RAID escalation)
ended with the migration and are not included.

| # | Flow | Trigger | Governance control it enforces | Source |
|---|------|---------|-------------------------------|--------|
| 01 | [Access request](powerautomate/flows/01-Access-Request.json) | New *Access Requests* item | Access Method Decision Table: service/shared accounts prohibited (D-03), staff without a licence to the Base8 CMS in the Employee App, licence (F3/E3) and Entra ID P2 checks, guests time-bound to 90 days, PIM for admins, group-based grants | PID v4.2 2.3.1, 8.4, Appendix A |
| 02 | [Guest access expiry](powerautomate/flows/02-Guest-Access-Expiry.json) | Daily 06:00 | Contractor guest access is time-bound and reviewed; removal decided by the site owner unless the Board makes it automatic (G-11) | PID v4.2 8.4, G-11 |
| 03 | [Site provisioning](powerautomate/flows/03-Site-Provisioning.json) | New *Site Requests* item | Naming standard (G-08), two named owners, permission groups, external sharing off by default; per-site Sites.Selected grant (G-04) before the baseline runbook | PID v4.2 5.3, 6.4, 8.4 |
| 05 | [File share disposition](powerautomate/flows/05-FileShare-Disposition.json) | New *File Share Register* item | Remaining file shares move to SharePoint case by case only; integration/system-dependent shares excluded | PID v4.2 2.3.1 |
| 06 | [Quarterly privileged role review](powerautomate/flows/06-Access-Recertification.json) | Monthly, 1st, 07:00 (acts Jan/Apr/Jul/Oct, or any month with `PrivilegedReviewAnyMonth`) | InfoSec reviews every SharePoint Administrator assignment by person: permanent, time-bound, PIM activation or eligible. Evidence logged; a rejection goes to IT Ops to remediate and record closure | PID v4.2 8.4, D-GSA-08 |
| 07 | [Monthly site owner digest](powerautomate/flows/07-Owner-Digest.json) | Monthly, 1st, 08:00 | One email per site owner: sites with one owner, sharing on or unconfirmed, no sensitivity label, guests ending in 30 days or awaiting their decision, open access requests; all clear when nothing is outstanding. Notify only. Off until `OwnerDigestEnabled` = Yes | PID v4.2 8.4, G-11 |
| 08 | [Urgent site alerts](powerautomate/flows/08-Urgent-Site-Alerts.json) | Site Register items created or changed (runs one at a time) | Immediate email to owners and service owner when a site becomes *Orphaned - owner inactive*, or is Highly Confidential with external sharing on (InfoSec copied). The alert is claimed in `UrgentAlertKey` before sending, so it goes once; a failed send is marked *SEND FAILED* and support told. Off until `UrgentAlertsEnabled` = Yes | PID v4.2 8.4, G-11 |
| 10 | [Page creation request](powerautomate/flows/10-Page-Creation.json) | *Create page* in the [Page Request app](pages/Page-Request-App.md) (runs as the requester) | New pages on governed sites start from the approved brand centre templates (Standard page, Policy or procedure, Team or department, Project page), only on Active sites in the Site Register, with a named, internal content owner and a review date. The page is created with the **requester's own** SharePoint rights and left as a draft for the owner to publish. Off until `PageCreationEnabled` = Yes | PID v4.2 8.4 (ownership), G-10 |

**There is no flow 09 in this solution.** Two drafts used the number on
unmerged branches (page review reminder, RAID escalation); neither shipped.

**Flow 04 (InfoPath triage) was retired on 25 October 2026.** Microsoft
removed InfoPath Forms Services on 14/07/2026, and PID v4.2 triages forms
with the Criticality Decision Tree (Category A/B) through the programme's
Flow 8. If flow 04 was imported earlier, delete it from the environment by
hand: an unmanaged upgrade doesn't remove it.

**SharePoint Advanced Management (SAM) does the site reviews (D-GSA-08).**
From solution 1.2.0.0 the 90-day site access review and ownerless-site
detection are SAM policies, not flow 06: site attestation every 3 months,
site ownership (two owners), inactive sites, and data access governance
reports with site access reviews for oversharing. The policies, their
settings and the Decision Log entry are in [`SAM-POLICIES.md`](SAM-POLICIES.md).
The Site Register's `LastAccessReview` and `NextAccessReview` columns are
no longer updated by a flow; SAM holds the attestation history.

**Overlap with the programme's automation.** PID v4.2 §7 also has Flow 7 +
RB-3 (site provisioning) and Flows 27–33 (attestation, privileged access,
guest checks). With SAM adopted, attestation sits in SAM; flow 03 and the
privileged-role review in flow 06 still overlap Flow 7 and Flows 27–33, and
the Control Board decides which owns each (D-GSA-02, D-GSA-05).

Process diagrams for every flow are in
[`diagrams/governance-flows.md`](diagrams/governance-flows.md) (rendered by
GitHub).

## Layout

```
SharePointGovernance/
├── powerautomate/flows/   flow definitions (Workflow Definition Language JSON)
├── sharepoint/            list-schema.json: the 8 governance lists; csv/ holds import templates
├── runbooks/              Set-SiteGovernanceBaseline.ps1 (Azure Automation, called by flow 03)
├── provisioning/          Provision-GovernanceDashboard.ps1 (dashboard page, views, badges); New-BrandCentrePageTemplates.ps1 (flow 10 templates)
├── list-csv/              one CSV per list for "New > List > From CSV", by site (generated by tools/build_list_csvs.py)
├── pages/                 HPUK-List-Schemas.html (every list and column, generated); Page-Request-App.md (flow 10 app build guide)
├── skills/                sharepoint-governance: Claude skill that applies these rules and the SAM policies
├── SAM-POLICIES.md        SharePoint Advanced Management policies, settings and the D-GSA-08 decision
├── PERMISSIONS.md         draft permission and action matrix (review R12), governance and news
├── diagrams/              Mermaid process diagrams
├── solution-config.json   solution name, version, publisher, environment variables
└── tools/                 validate_flows.py (static checks) and build_solution.py (packager)
```

## Dashboard

`provisioning/Provision-GovernanceDashboard.ps1` builds **Governance-Dashboard.aspx**
on the IT Enterprise Governance site from `sharepoint/dashboard.json`:

| Panel | List view | Shows |
|---|---|---|
| Site requests needing action | Site Requests: *Needs action* | Submitted, Provisioning failed |
| Access requests needing action | Access Requests: *Needs action* | Submitted, awaiting AD group change, PIM assignment pending |
| Guests ending soon | Guest Access Register: *Ending soon* | Active guests ending within 14 days, and removals waiting on an owner |
| Sites without two owners | Site Register: *Ownership gaps* | No secondary owner, or Orphaned - owner inactive |
| Sites open to guests | Site Register: *External sharing on* | Sharing not Disabled, or not yet confirmed |
| File shares awaiting a decision | File Share Register: *Awaiting decision* | Registered, Awaiting owner decision, Disposition required |
| Recent decisions | Decision Log: *Last 90 days* | Newest first |
| Privileged-role reviews | Access Review Log: *Privileged reviews* | Flow 06's quarterly reviews |

Status columns are formatted as outcome badges (green good, red bad, blue
info, with the words always shown, `sharepoint/status-format.json`). The page
links to the SharePoint Advanced Management policies and reports, which hold
attestation, ownership, inactive-site and oversharing results. It uses list
views, List web parts and JSON column formatting only: no custom script (G-02)
and nothing embedded (G-06). `tools/validate_dashboard.py` checks every view
against the list schema in CI.

```powershell
./provisioning/Provision-GovernanceDashboard.ps1 -GovernanceSiteUrl https://hphneu.sharepoint.com/sites/<governance-site> -ClientId <pnp-app-id> -Interactive
```

Re-running leaves existing views and the page alone; `-RefreshViews` and
`-RefreshPage` rebuild them.

## List schemas page

`pages/HPUK-List-Schemas.html` lists every SharePoint list and column in the repository, site by
site: this governance site, HPUK News, Other News, the projects site, the asset site, and the
ISO 27001 Compliance Register. It shows each column's internal name, type, choices and notes, and
which flow writes it.

**Generated, never edited.** `tools/build_schema_page.py` builds the page from every solution's
`sharepoint/list-schema.json` and the versions in their `solution-config.json` files. To change a
list, change its schema in the solution that owns it, then run the script. CI fails when the page
is out of date, and that check also runs when another solution's schema or version changes.

```
python solutions/SharePointGovernance/tools/build_schema_page.py
```

**Static.** The page is plain HTML with inline CSS, no JavaScript and no external files, so it
works as a SharePoint HTML page and stays within the no-custom-script rule (G-02). Each list
expands to show its columns. Search with the browser's find (Ctrl+F).

**Publishing it.**
1. In this site's **Site Pages** library, go to *Library settings > File types* and turn on
   **Allow HTML files**.
2. Run the dashboard script with `-UploadSchemaPage`. The governance dashboard's links section
   already points at the page.

## List CSVs (no client ID needed)

`list-csv/` has one CSV per list for SharePoint's **New > List > From CSV**, in a folder per
site, with a README in each folder. Any Site Owner can create the lists in the browser this way,
with no PnP app registration. Use it when the provisioning scripts can't be run.

- **Headers are internal column names.** SharePoint fixes a column's internal name from its
  header at import, and the flows find columns by internal name. Keep the headers as they are,
  and rename the display names after the import.
- **Example rows cycle through every choice value,** so Choice columns pick up all their options.
  Delete the rows after the import.
- **Some things need doing by hand.** Each folder's README lists the type to choose for each
  column, the name to rename it to, the required flag, the default, and the follow-up steps (hide
  from forms, index). It also lists what a CSV can't create, which must be added by hand: lookup
  and managed-metadata columns, document libraries, calendars, Site Pages and the live
  `SP_MigrationRegister`.

`tools/build_list_csvs.py` generates the folder from every solution's schema, and CI fails when
it's out of date:

```
python solutions/SharePointGovernance/tools/build_list_csvs.py
```

(`sharepoint/csv/` is different: those templates load *data* into the governance lists once they
exist.)

## Roles

The flows address roles through parameters, not names, so a change of staff
only changes an environment variable.

| Parameter | Role | What it receives |
|-----------|------|------------------|
| `SharePointServiceOwnerEmail` | SharePoint service owner | Approves new sites and file share migrations; second approver for Site Owner / Author access; receives provisioning failures and orphaned-site alerts |
| `InfoSecApproverEmail` | Security & Architecture (InfoSec) | Approves guest access, privileged admin roles, and sites with external sharing or Highly Confidential content; quarterly admin-role review |
| `ITOpsOwnerEmail` | IT Operations owner | Applies and registers the Sites.Selected grant for each new site (flow 03); creates PIM assignments; agrees dispositions for excluded file shares and permission remediation; orphaned-site alerts |
| `ServiceDeskEmail` | Service Desk shared mailbox | Fulfilment tickets: AD group changes and access removals |
| `SupportMailboxEmail` | Communications shared mailbox (optional) | A copy of every problem email: licence check failed (01), undecided guest removal (02), provisioning failed (03), urgent alert not sent (08), page request failed (10), and the *Flow failed* alert of every flow. Empty means no copy |

The SharePoint service owner role is new for BAU, so set it to whoever IT
names as service owner. A shared mailbox or distribution list is better than
one person's address: approvals still reach someone during absences.

## Deploying

1. **Lists**: create the lists in `sharepoint/list-schema.json` on the
   **IT Enterprise Governance** site, where PID v4.2 holds the governance and
   security lists (D-GSA-07, Option A). Use PnP.PowerShell.
   Bulk-load *Site Register* (templates and column guide in
   [`sharepoint/csv/`](sharepoint/csv/README.md)) with every existing site (owners, security
   groups, and, optionally, a `NextAccessReview` date spread over the next 90 days so
   reviews don't all land in one month). Load only the file shares still
   outstanding after migration into *File Share Register*. Each loaded item
   triggers flow 05, so load in batches the owners can handle.
2. **Connections**: in the target environment create a connection for
   SharePoint, Office 365 Outlook, Approvals, **HTTP with Microsoft Entra
   ID** (base resource and Azure AD resource URI both
   `https://graph.microsoft.com`) and Azure Automation, each signed in as the
   **named governance flow owner** (see the
   [deployment plan](../POWER-PLATFORM-DEPLOYMENT.md#identities)). No
   service or shared account (D-03).
3. **Graph permissions** for the HTTP with Entra ID connection:
   `User.Read.All`, `GroupMember.ReadWrite.All`, `User.Invite.All`,
   `RoleManagement.Read.Directory`.
4. **Runbook**: import `runbooks/Set-SiteGovernanceBaseline.ps1` into the
   Automation account with PnP.PowerShell 2.x on the PowerShell 7.2 runtime,
   and add the variable `TenantName`. It signs in with the account's
   **system-assigned managed identity** (DEP005 closed on this basis). Give
   the identity the SharePoint Administrator role for the tenant-level step,
   as for the RCD runbook (G-03, DEP007). Site access comes from a
   **Sites.Selected** grant per site URL: flow 03 asks IT Operations to apply
   and register it for each new site before the runbook runs (G-04).
5. **Import the solution** (see [Importing](#importing) below), then set
   the environment variables in the solution.
6. Turn the flows on in this order: 03 and 06 (sites), then 01 and 02
   (access), then 05, then 07 and 08 (their switches stay No until tested),
   then 10 (`PageCreationEnabled` stays No until the brand centre templates
   are checked and T30–T35 pass; build the
   [Page Request app](pages/Page-Request-App.md) after importing).
   The full step-by-step deployment and test script is
   [`DEPLOY-AND-TEST.md`](DEPLOY-AND-TEST.md).
7. **Ownership**: hand the flows and their connections to the SharePoint
   service owner's team in the BAU support model (runbook / KB), so they
   don't depend on a project account.

## Importing

The flows are imported as one unmanaged Power Platform solution.

**Get the package.** Either download it from GitHub (Actions → *Governance
flows* → latest run on `main` → artifact *SharePointGovernance-solution*), or
build it locally:

```
python solutions/SharePointGovernance/tools/build_solution.py
```

This writes `solutions/SharePointGovernance/dist/SharePointGovernance_<version>.zip`.

**Import it.**

1. Go to [make.powerautomate.com](https://make.powerautomate.com) and pick
   the BAU environment (top right). Use a dev or test environment first.
2. **Solutions → Import solution → Browse**, choose the .zip, **Next**.
3. **Connections**: for each of the six connection references, pick the
   connection you created in step 2 of Deploying. *SharePoint (requester's
   own, flow 10)* also takes the flow owner's SharePoint connection here:
   at run time the person using the Page Request app supplies their own
   (check flow 10's **Run only users** after import).
4. **Environment variables**: none is mandatory at import, so you can leave
   the boxes on this screen empty. After the import, open the solution →
   **Environment variables**, where each is listed by its title, and set the
   **Current value** of every variable whose description starts "Set after
   import". These are the governance
   site URL, the tenant root URL, the four role mailboxes, the three
   Automation account values, the
   site naming codes (`SiteOrgCode`, default `hpuk`, pending ruling C-03;
   `SiteLocationCodes`, default `pof;har;ltp;ldn`) `GuestAutoRemoval`
   (default No; see below) and the digest and urgent-alert switches (default No).
5. **Import**. It takes a minute or two.
6. Set the environment variables (step 4), then open the solution and turn
   each flow on (they import switched off), in
   the order given in Deploying step 6. A flow that won't turn on shows the
   connection or setting it's missing.

**Updating.** Change the flows, bump `version` in `solution-config.json`,
rebuild and import again. The flow IDs are fixed, so the import upgrades the
existing flows instead of adding copies. Your connection and environment
variable values are kept.

**Not yet tried against a real tenant.** The package follows the standard
solution format, but it hasn't been imported anywhere yet. If the import
reports a specific error, the fix belongs in `tools/build_solution.py`, so
every future build includes it.

## Behaviour worth knowing

- **Failure alerts and paging** (1.8.0.0): each flow's steps sit in a main
  scope. An error no step handles sends one high-importance *Flow failed*
  email to `ITOpsOwnerEmail`, `SharePointServiceOwnerEmail` and (if set)
  `SupportMailboxEmail`, with the run
  link and the failed steps. A run that never starts sends nothing, so IT
  Operations also does the daily run check (DEPLOY-AND-TEST.md §5). List
  reads (flows 02 and 07) page up to 100,000 rows; that needs the flow owner's
  Power Automate Premium licence (without it Power Automate stops at 5,000).
- **Guest expiry and G-11**: PID v4.2 allows no silent revocation outside
  four critical classes. With `GuestAutoRemoval` = No (the default), flow 02
  asks the site owner or sponsor on the end date: Approve removes the guest,
  Reject keeps access as an exception until *Kept until* (30 days,
  `KeptExceptionDays`), records *Kept - owner decision* and tells InfoSec; on
  that date the owner is asked again. A decision not made within 14 days (no
  answer, an expired or failed approval) is escalated to the service owner and
  InfoSec every 7 days until someone decides. Set `GuestAutoRemoval` to Yes only if the Control Board rules expired guest access a
  critical class (D-GSA-03).
- **Naming standard**: flow 03 returns any request whose alias isn't lower
  case `[org]-[location]-[department]-[site]` with a known location code
  (G-08), as *Returned - Naming standard*. This applies to new sites only: every existing site is
  authorised with the URL it has, legacy `/teams/`, upper-case or not
  (3 December 2026), and is never renamed.

- **Synced AD groups**: permissions use the federated AD security groups
  (DEP003). These are mastered on-premises and cannot be changed from the
  cloud, so for synced groups flow 01 raises a Service Desk ticket
  instead of changing membership, and flow 06 sends all access removals to
  the Service Desk. Cloud-only groups (including each site's
  Guests group) are changed directly through Graph.
- **Licence and account checks** (flow 01) read the requester's account and
  licence service plans through Graph. Only plans with provisioning status
  *Success* count, and only the names listed in `SharePointServicePlans`
  (default F3/E3/E5 SharePoint plans) and `EntraP2ServicePlans`
  (`AAD_PREMIUM_P2`). Disabled or guest accounts are rejected. Site Owner /
  Author and Privileged admin requests both need P2. If Graph can't be read
  (permission, throttling, outage), the flow makes no licensing decision: the
  request stays *Submitted* and the service owner and IT Ops are emailed.
- **Site creation** checks `SPSiteManager` reports the site as ready before
  applying the baseline. A site is marked *Provisioned* and added to the Site
  Register only when the Automation job is *Completed* and its `###RESULT###`
  line says *Success* (G-10). The runbook reads its settings back (sharing,
  custom script, label, group membership) and reports *Partial* if anything
  is missing. Any other outcome marks the request *Provisioning failed* and
  emails the service owner and IT Ops the job ID, errors and steps done. The
  Automation connector inputs follow the connector's documented names;
  confirm the action in the designer after the first import.
- **Page creation (flow 10)** runs as two identities. The flow owner's
  SharePoint connection reads and updates the Page Requests item and checks
  the Site Register. The **requester's own** connection (a run-only user
  connection from the Page Request app) proves the request is theirs
  (item-level security), checks they can add and edit items in the target
  site's Site Pages, reads the template from the brand centre and creates
  the page. So SharePoint enforces who may add pages where, and the flow
  owner gets no rights on target sites. The request is claimed with an ETag
  check (*Processing*), so a double tap creates one page. The page is a
  checked-in draft; nothing is published. `[[PageOwner]]`,
  `[[NextReviewDue]]`, `[[SiteTitle]]` and `[[Department]]` in a template are
  filled in. Templates live in the brand centre's `SitePages/Templates`
  folder under the names in `PageTemplateFiles`;
  `provisioning/New-BrandCentrePageTemplates.ps1` creates them or, with
  `-CheckOnly`, checks ones made by hand.
- **Choice values** the flows write are checked against the list schema by
  `tools/validate_flows.py`, so a renamed status fails CI rather than failing
  silently at run time.

## Validating changes

```
python solutions/SharePointGovernance/tools/validate_flows.py
```

This checks for duplicate action names, `runAfter`/`body()`/`outputs()`
references to missing actions, undeclared parameters and variables, list
columns missing from `list-schema.json`, and choice values that aren't
defined. It runs in CI on every change under this folder.
