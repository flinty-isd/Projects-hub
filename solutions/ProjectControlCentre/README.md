# Project Control Centre: PM front end

One page that creates a project and then runs it. It is the front end proposed in section 13 of the
*Project Management Tool Comparison* (31 December 2026): a Create Project wizard that produces the
standard project kit, instead of each project manager setting up lists and templates by hand.

**Page:** [`pages/Project-Control-Centre.html`](pages/Project-Control-Centre.html). One file, with no
libraries and no network calls. Open it in Edge or Chrome.

This is not the same as [`SharePointControlCentre`](../SharePointControlCentre/README.md), which is
the set of native SharePoint pages for the migration programme.

## What it creates

The wizard has five steps: the project, people, how it runs, dates and money, check and create.
It then creates:

| Area | Content |
|---|---|
| Plan | Dated tasks, milestones and gates with dependencies, fitted to the start and target finish. Five project types, three delivery approaches |
| Control | RAID log with starter risks, first actions, decisions, change requests |
| Money | Budget split with contingency, benefits, suppliers |
| People | Stakeholders, communications plan, RACI, resources |
| Assurance | Requirements and acceptance, gate criteria, BAU handover list, lessons |
| Reports | Weekly report drafted from the registers |
| Documents | 14 Word documents, an Excel workbook (one table per register), a calendar file of key dates |

The governance tier (Light, Standard, Complex) sets the number of gates (3, 4 or 5) and which registers are on.

## How it controls the project

| Comparison document, section 7 | In the page |
|---|---|
| Risk becomes Red | Rated from probability × impact, listed on the overview, offered as a message to copy to the owner, put in the board pack |
| Action becomes overdue | Listed with a reminder to copy; seven days late is marked for escalation |
| Milestone slips | Shows every later item that must move and the new finish date before you accept it |
| Control Board preparation | The board pack is written from the live registers |

Sponsor approval sets the baseline. Slippage and cost variance are measured from it, and approved
change requests adjust it. Changes over £25,000 or 10 days, and all scope changes, go to the Steering
Committee: the same tolerances as flow 04 in `EnterprisePMO`.

## What it does not do

- **It does not write to SharePoint itself.** SharePoint's HTML pages run in a sandbox that cannot call
  SharePoint. The page makes a build file instead, and a flow or script creates the project (below).
- **It does not create a Planner plan or a separate site.**
- **It does not get documents signed.** In SharePoint, PMO flows 06 to 08 do
  ([Document sign-off](../EnterprisePMO/README.md#document-sign-off)).
- **It sends nothing.** Reminders are copied and pasted. Automatic emails and Teams posts are the job of the PMO flows.
- **Approval is a record, not a signature,** and the page does not check who is typing. Keep the signed PID.
- The critical path uses finish-to-start links and a Monday to Friday week. It has no bank holidays,
  resource levelling or lag. Use Planner with a Plan 3 licence where those matter.
- Two people adding to the same register in the same second could be given the same reference, and one entry would be lost.

## Setting a project up in SharePoint

Each project lives inside the one projects site. **Set up in SharePoint** in the page downloads a
build file. From that one file come:

| Part | Where |
|---|---|
| Project page, published | Site Pages: `<project ID>.aspx`, with its milestones, open risks and open actions |
| 14 documents and a calendar | Portfolio Document Repository, folder `<project ID>` |
| Risks, actions, decisions, changes | The PMO's own lists, so PMO flows work for the project |
| Plan, budget, benefits, gates and 9 more | Shared project lists, filtered by Project ID |
| The project itself | A row in PMO Workstreams, with the project ID as its code |

A flow or a script builds it from the build file, with the same result. The SharePoint skill builds it
from a conversation instead:

- **[SharePoint skill](sharepoint-skill/README.md), run by Copilot in SharePoint.** Creates the lists, starts a
  project and writes reports, from a conversation on the site.
- **Flow [PC0](powerautomate/flows/PC0-Create-Project-Lists.json), once per site.** Creates the lists and
  the document sign-off rules, without PowerShell. It emails a plan before it changes anything.
- **Flow [PC1](powerautomate/flows/PC1-Project-Build.json).** Upload the file to *Project Build
  Requests*. The PMO approves, and the flow builds it and emails the link.
- **Script [`New-ProjectInSharePoint.ps1`](provisioning/New-ProjectInSharePoint.ps1),** run by the
  PMO. `-PlanOnly` shows what it would do.

Both only add. Running them again fills in what is missing and never adds anything twice.

**Skill.** [`hpuk-project-builder`](skills/hpuk-project-builder/SKILL.md) does the whole job from a
brief: it writes the plan, documents and build file, then takes the upload or script route. Build
its zip with `python tools/build_skill.py --zip dist` and add it to Claude under *Settings >
Capabilities > Skills*.

**Start here:** [DEPLOY-AND-TEST.md](DEPLOY-AND-TEST.md). Nothing has been run on a real site yet.

## Where the data is kept

| Opened as | Data |
|---|---|
| A file in a browser | In that browser, on that computer. Download backups |
| A Claude artifact | In the artifact's own database, shared with whoever the page is shared with |
| An SPFx web part (not built) | Define `window.PCC_STORE(onDocs, onError)` before the page script, returning `{note, write(path, change, fresh), remove(path)}` |

The page shows *Not saving* if the browser blocks storage. The registers use the headings and choices of the
*Master RAID Log*, *Action and Decision Tracker* and *Change Requests* lists, and a test fails if they drift apart.
Before entering real project data, check that the place you open the page is approved for its classification.

## Changing it

Edit `src/`, then build and test:

```
python solutions/ProjectControlCentre/tools/build_page.py
node solutions/ProjectControlCentre/tools/build_schema.js
python solutions/ProjectsSite/tools/build_skill.py
python solutions/ProjectControlCentre/tools/build_skill.py
node solutions/ProjectControlCentre/tools/build_sharepoint_skill.js
node --test solutions/ProjectControlCentre/tests/*.test.js
```

| File | Holds |
|---|---|
| `src/registers.js` | Registers, columns, choices |
| `src/templates.js` | Plan templates, starter risks, budget splits, gate criteria, handover list |
| `src/core.js` | Scheduling, health, controls, project creation |
| `src/documents.js` | The content of each document |
| `src/files.js` | Word, Excel, calendar and zip writers |
| `src/sharepoint.js` | The build file: list rows, page, views |
| `src/app.js`, `style.css`, `shell.html` | The screens |

`setup-flow.test.js` runs flow PC0, `flow.test.js` runs flow PC1 and `script.test.js` runs the PowerShell script (needs `pwsh`) against a simulated
site, including failed steps, repeat runs and bad files. CI (`.github/workflows/project-control-centre.yml`) runs
them all and fails if the page, list schema or skill files are out of date.
