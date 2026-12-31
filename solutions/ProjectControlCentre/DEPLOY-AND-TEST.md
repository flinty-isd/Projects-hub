# Set up projects in SharePoint: deploy and test

Do every step on a **test site and a dev environment** first. The rules in the
[Power Platform deployment plan](../POWER-PLATFORM-DEPLOYMENT.md) apply.

Nothing here needs PowerShell. The scripts are there for IT staff who prefer them.

## 1. Import the flows

1. Get `ProjectSetUp_<version>.zip`. To build it from the repository:
   `python solutions/SharePointGovernance/tools/build_solution.py --root solutions/ProjectControlCentre --out dist`.
2. In Power Automate, sign in as the **named flow owner** (D-03), who must also be a **Site Owner** of
   the projects site for step 2. Create connections for SharePoint, Office 365 Outlook and Approvals.
3. *Solutions > Import solution*, choose the zip and pick the three connections.
4. Fill in `ProjectsSiteUrl`, `ProjectBuildApproverEmails` and `ProjectSupportMailboxEmail`. Leave
   `ProjectBuildsEnabled` at No. Leave flow PC1 off until step 3.

## 2. Create the lists (once per site)

1. Turn on flow **PC0 - Create the project lists** and select **Run**.
2. Choose **Show the plan**, enter the PMO and IT Operations signatories, and say whether it may add
   document types (see below). This changes nothing. You get an email listing what would be created.
3. If the plan is right, run it again with **Create what is missing**. It takes several minutes.
4. Read the email. *Project lists: ready* means every list was found on the site afterwards. If it
   names problems, fix them and run it again: it only adds what is missing.
5. Open *Portfolio Document Repository* and *Document Sign-off Rules* and check them. Then turn PC0 off.

It creates the 12 PMO lists, the 14 project lists and the document sign-off rules. It never deletes
anything. In a list that is already there it only adds missing columns.

- **Document types.** If the document library already exists, sign-off needs two more choices in its
  *Document type* column: *Business Case* and *BAU Handover*. Yes to *Add document types* adds them to
  the end and keeps the rest. With No, the email reminds you to add them by hand.
- **Not included:** the PMO hub page, its colour formatting and the extra list views. Project set-up
  and document sign-off do not need them. See
  [`EnterprisePMO/DEPLOY-AND-TEST.md`](../EnterprisePMO/DEPLOY-AND-TEST.md).

**With Copilot in SharePoint instead:** the [SharePoint skill](sharepoint-skill/README.md) creates the same
lists from a conversation. Check its result with *Show the plan* above.

**With PowerShell instead** (PowerShell 7, PnP.PowerShell 2.x and a client ID): run
`skills/hpuk-project-builder/scripts/Provision-ProjectLists.ps1 -Sets pmo,project`, first with
`-PlanOnly`, then `EnterprisePMO/provisioning/Add-SignOffRules.ps1`. The lists are the same. The script
does not add the two document types.

If the site already has another RAID or decisions list (`SP_RAID`, *Programme RAID*), agree which one is
the master first: projects set up here use **Master RAID Log** and **Action and Decision Tracker**.

Set the site's time zone to **(UTC+00:00) Dublin, Edinburgh, Lisbon, London**.

**Permissions.** Project managers need Contribute on *Project Build Requests* and on the shared
lists. The flow owner needs Edit on the site. Everyone who can read the site can read every project
on it, so a confidential project needs a decision from the PMO before it is set up here.

For document sign-off, also follow *Document sign-off* in
[`EnterprisePMO/DEPLOY-AND-TEST.md`](../EnterprisePMO/DEPLOY-AND-TEST.md).

## 3. Turn on project set-up

Turn on flow PC1, with `ProjectBuildsEnabled` still at No, and do the tests below.

## 4. Tests

| # | Do | Expect |
|---|---|---|
| 0a | On an empty test site, run PC0 with *Show the plan* | An email listing 26 new lists. The site has not changed |
| 0b | Run PC0 with *Create what is missing* | *Project lists: ready*. 26 lists, 17 rows in Document Sign-off Rules, and Workstream columns that offer rows from PMO Workstreams |
| 0c | Run it again | *Project lists: ready*, nothing created |
| 0d | Delete one column that is empty, run it again | Only that column comes back |
| 1 | Upload a build file with `ProjectBuildsEnabled` = No | Build status *Failed*, note says set-up is switched off, nothing created |
| 2 | Set `ProjectBuildsEnabled` = Yes, turn the flow off and on, set the file's Build status to *Submitted* | *Waiting for approval*, and the approver gets the request |
| 3 | Reject it | *Declined* with the comment, an email to the requester, nothing created |
| 4 | Set it to *Submitted* again and approve | *Ready*. One PMO Workstreams row, rows in the lists, 15 files in `PortfolioDocuments/<ID>`, a published page. The three lists on the page show **only this project** |
| 5 | Set it to *Submitted* again and approve | *Ready*, and no row, file or page appears twice |
| 6 | Upload any other JSON file | *Not valid*, and nobody is asked to approve |
| 7 | Upload a build file with an ID that is already in use | *Not valid*, naming the other project |
| 8 | Open the page as a normal member. Follow each register link | Each list opens filtered to this project |
| 9 | Delete one Project Plan row, set the file to *Submitted*, approve | Only that row comes back |

If you will use the script, run test 4 again with `provisioning/New-ProjectInSharePoint.ps1` (`-PlanOnly` first).

**To check on the tenant.** These could not be tested from the repository:

- the *List* web part accepts the page content as written and shows the project's view (tests 4 and 8)
- file and page check-in, if the Site Pages library uses content approval
- a date in summer shows the same day in the list as in the page

## 5. Running it

- **A run failed.** The note on the file says what is missing and the support mailbox gets an alert.
  Fix the cause and set Build status to *Submitted*. The PMO approves again. Nothing is added twice.
- **To undo a project**, a person deletes its page, its folder, its views and its rows (filter by
  Project ID or Workstream), then its PMO Workstreams row. Nothing here deletes anything.
- **Each project adds a view** to Project Plan, Master RAID Log and Action and Decision Tracker.
  Delete the three views when a project closes, after taking the lists off its page.
- **Open change requests** in a build file start flow 04's approval as usual. Decided ones are added
  as decisions, so they are not approved twice.
