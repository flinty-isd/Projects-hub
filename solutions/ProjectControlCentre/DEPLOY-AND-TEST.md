# Set up projects in SharePoint: deploy and test

Do every step on a **test site and a dev environment** first. The rules in the
[Power Platform deployment plan](../POWER-PLATFORM-DEPLOYMENT.md) apply.

## 1. Lists (once per site)

As a Site Owner, with PowerShell 7 and PnP.PowerShell 2.x:

```powershell
cd skills/hpuk-project-builder
./scripts/Provision-ProjectLists.ps1 -SiteUrl <projects-site-url> -Sets pmo,project -ClientId <pnp-app-id> -Interactive -PlanOnly
./scripts/Provision-ProjectLists.ps1 -SiteUrl <projects-site-url> -Sets pmo,project -ClientId <pnp-app-id> -Interactive
```

This creates the 12 PMO lists and 14 project lists that are missing. If the PMO lists are already
there, it adds these columns and changes nothing else: *Project reference* on three lists, *Service
owner* on PMO Workstreams, and the sign-off columns on the Portfolio Document Repository. The script
does not change an existing column, so add the choices *Business Case* and *BAU Handover* to that
library's *Document type* by hand. If the
site already has another RAID or decisions list (`SP_RAID`, *Programme RAID*), agree which one is
the master first: projects set up here use **Master RAID Log** and **Action and Decision Tracker**.

Set the site's time zone to **(UTC+00:00) Dublin, Edinburgh, Lisbon, London**.

**Permissions.** Project managers need Contribute on *Project Build Requests* and on the shared
lists. The flow owner needs Edit on the site. Everyone who can read the site can read every project
on it, so a confidential project needs a decision from the PMO before it is set up here.

For document sign-off, also follow *Document sign-off* in
[`EnterprisePMO/DEPLOY-AND-TEST.md`](../EnterprisePMO/DEPLOY-AND-TEST.md).

## 2. Flow PC1

1. Build the package: `python solutions/SharePointGovernance/tools/build_solution.py --root solutions/ProjectControlCentre --out dist`.
2. Under the **named flow owner** (D-03), create connections for SharePoint, Office 365 Outlook and
   Approvals. Import `ProjectSetUp_<version>.zip` and bind the three connection references.
3. Set `ProjectsSiteUrl`, `ProjectBuildApproverEmails` and `ProjectSupportMailboxEmail`. Leave
   `ProjectBuildsEnabled` at No and turn the flow on.

## 3. Tests

| # | Do | Expect |
|---|---|---|
| 1 | Upload a build file with `ProjectBuildsEnabled` = No | Build status *Failed*, note says set-up is switched off, nothing created |
| 2 | Set `ProjectBuildsEnabled` = Yes, turn the flow off and on, set the file's Build status to *Submitted* | *Waiting for approval*, and the approver gets the request |
| 3 | Reject it | *Declined* with the comment, an email to the requester, nothing created |
| 4 | Set it to *Submitted* again and approve | *Ready*. One PMO Workstreams row, rows in the lists, 15 files in `PortfolioDocuments/<ID>`, a published page. The three lists on the page show **only this project** |
| 5 | Set it to *Submitted* again and approve | *Ready*, and no row, file or page appears twice |
| 6 | Upload any other JSON file | *Not valid*, and nobody is asked to approve |
| 7 | Upload a build file with an ID that is already in use | *Not valid*, naming the other project |
| 8 | Open the page as a normal member. Follow each register link | Each list opens filtered to this project |
| 9 | Delete one Project Plan row, set the file to *Submitted*, approve | Only that row comes back |

Run test 4 again with the script (`provisioning/New-ProjectInSharePoint.ps1`, `-PlanOnly` first).

**To check on the tenant.** These could not be tested from the repository:

- the *List* web part accepts the page content as written and shows the project's view (tests 4 and 8)
- file and page check-in, if the Site Pages library uses content approval
- a date in summer shows the same day in the list as in the page

## 4. Running it

- **A run failed.** The note on the file says what is missing and the support mailbox gets an alert.
  Fix the cause and set Build status to *Submitted*. The PMO approves again. Nothing is added twice.
- **To undo a project**, a person deletes its page, its folder, its views and its rows (filter by
  Project ID or Workstream), then its PMO Workstreams row. Nothing here deletes anything.
- **Each project adds a view** to Project Plan, Master RAID Log and Action and Decision Tracker.
  Delete the three views when a project closes, after taking the lists off its page.
- **Open change requests** in a build file start flow 04's approval as usual. Decided ones are added
  as decisions, so they are not approved twice.
