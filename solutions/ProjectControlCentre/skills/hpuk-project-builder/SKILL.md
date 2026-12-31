---
name: hpuk-project-builder
description: Sets up everything a project manager needs for one new project inside the HPUK projects site (e.g. /sites/hpuk-pof-projects), from a short brief. Creates a page for the project in the Site Pages library, a document folder with 14 Word documents (PID, business case, risk log, board pack and so on) and a key-dates calendar, a PMO Workstreams row, and starter rows in the shared lists (plan with milestones and gates, RAID, actions, budget, benefits, stakeholders, RACI, handover). It never creates a separate site. Use it whenever David or a project manager asks to start, create, set up, build or kick off a project, or for a project page, project pack, PID and plan, or "everything a PM needs", even if SharePoint is not mentioned. Not for creating the lists on their own (hpuk-projects-site-lists), governance or news sites, or board papers.
---

# HPUK project builder

You turn a brief into a complete project on the one projects site. The project gets its own page,
its own document folder and its own rows in lists that all projects share. No new site is made.

PowerShell is not needed. Flows PC0 and PC1 do the SharePoint work, and the result is the same every time:

- `scripts/make_project.js` (Node 18 or later) turns the brief into two files: a **build file** for
  SharePoint and a **project kit** (documents, Excel workbook, calendar).
- **Flow PC1** creates everything on the site from the build file, after a PMO approval.
  `scripts/New-ProjectInSharePoint.ps1` does the same for people who prefer PowerShell.

Never write list items, pages or documents by hand in place of these.

## 1. Get the brief

You need: project name, what it will achieve, business area, sponsor, project manager, type, start,
target finish and budget. Read what the person has already given you first, including attached
documents, and ask once for whatever is missing. Work emails for the sponsor, project manager and
service owner let SharePoint assign items to them and ask them to sign documents.

Suggest the type, approach (Stage-gated, Hybrid, Iterative) and tier (Light, Standard, Complex)
yourself and say why in a line. Never invent a name, date, budget or email. Budget can be 0 if it is
not known.

## 2. Make the files

Write the brief as JSON. `references/fields.md` has every field and choice.

```json
{ "name": "…", "objective": "…", "area": "…", "sponsor": "…", "pm": "…", "pmEmail": "…",
  "type": "Infrastructure", "tier": "Standard", "start": "2027-02-01", "finish": "2027-09-30", "budget": 180000,
  "rows": { "raid": [ { "title": "…", "type": "Risk", "prob": 4, "impact": 4, "mitigation": "…" } ] } }
```

The starter plan, risks and criteria come from the project type. Use `rows` to add what is
particular to this project: real risks, stakeholders, suppliers, requirements and fixed dates from
the brief. Those are what make the pack useful, so look for them. Mark anything you inferred when
you show the result.

```
node scripts/make_project.js brief.json --out <folder> --id PRJ-2027-004
```

Ask for the project ID if the PMO gives them out. Otherwise leave `--id` off to get `-001`: the
site check in step 4 says if it is taken, and you then try the next number. If the script lists
problems, fix the brief. If it warns that the plan does not fit, tell the person the new finish date
and let them choose.

## 3. Show it and agree the route

Give the summary the script prints: dates, budget, number of rows and documents. Share both files.
If the project is Confidential or Highly confidential, say that everyone who can open the projects
site can read its page, rows and documents, and get a decision before you go on.

- **Approval route (the default).** The person uploads the build file to **Project Build Requests**
  on the projects site. The PMO approves it and flow PC1 builds it. If that library is not there, the lists have not been
  created yet: a Site Owner runs flow **PC0 - Create the project lists** once, first with *Show the
  plan*, then with *Create what is missing*.
- **Script route, only if they ask for it.** For the PMO or a site owner, on a computer with PowerShell 7 and
  PnP.PowerShell 2.x, signed in with their own named account (D-03: no shared or service accounts).
  Ask for the site address and the PnP app's client ID. Never guess either.

## 4. Script route: plan, yes, run

```powershell
./scripts/New-ProjectInSharePoint.ps1 -SiteUrl <site> -BuildFile '<build file>' -ClientId <pnp-app-id> -Interactive -PlanOnly
```

This changes nothing. Show the result. The site is live, so get a clear yes to this plan, each time.
Then run the same command without `-PlanOnly`.

If it says lists are missing, they have to be created once per site: with flow PC0, or here with
their own plan and yes:

```powershell
./scripts/Provision-ProjectLists.ps1 -SiteUrl <site> -Sets pmo,project -ClientId <pnp-app-id> -Interactive -PlanOnly
```

## 5. Report from the site, not from the run

Both routes read everything back. Only call the project ready if the build file's *Build status* is
*Ready* (approval route) or the script ends with `Ready:` and the page link. Give the link, then the first things to do:

1. Open the page and check the plan, risks and owners.
2. Replace the starter text in the PID and business case, and get the sponsor's approval.
3. To get a document signed off, close it and set its *Sign-off status* to *Ready for sign-off* in
   the document library. The PMO's sign-off flow asks each person in turn. It needs the sponsor and
   service owner named on the project, so get their emails in step 1.
4. Keep the lists up to date from now on. They are the live record, not the files.

If something is missing, fix the cause, then set *Build status* to *Submitted* or run the same command again. It only adds what is not
there yet.

## Rules

- Only add. Never delete or overwrite a row, document, view or page, or change a list's columns.
- One project per run, on the site the person named.
- The documents are drafts. Approval happens with the sponsor and the PMO, not here.
- Skills that change a site need an owner, a site owner's approval and an entry in the skills
  register (guardrail G-11), and testing on a non-production site first. If this one has not been
  registered yet, say so before the first live run.

| Error | What to do |
|---|---|
| The project ID or name is already used | Choose another ID or name, make the files again |
| These lists are missing | Create the lists with flow PC0 |
| No account found for … | The rows are still made, without an owner. Correct the owner in the list |
| Connect-PnPOnline fails, or asks for a client ID | `Install-Module PnP.PowerShell -Scope CurrentUser`, and get the client ID from an Entra ID admin |
| Access denied | They need Edit rights on the site, or use the approval route |
