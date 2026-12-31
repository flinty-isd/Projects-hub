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

- **It does not create a SharePoint site or lists, or a Planner plan.** SharePoint's HTML pages run in
  a sandbox that cannot call SharePoint, so that needs the SPFx web part and provisioning flow in section 13.
- **It sends nothing.** Reminders are copied and pasted. Automatic emails and Teams posts are the job of the PMO flows.
- **Approval is a record, not a signature,** and the page does not check who is typing. Keep the signed PID.
- The critical path uses finish-to-start links and a Monday to Friday week. It has no bank holidays,
  resource levelling or lag. Use Planner with a Plan 3 licence where those matter.
- Two people adding to the same register in the same second could be given the same reference, and one entry would be lost.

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
node --test solutions/ProjectControlCentre/tests/core.test.js
```

| File | Holds |
|---|---|
| `src/registers.js` | Registers, columns, choices |
| `src/templates.js` | Plan templates, starter risks, budget splits, gate criteria, handover list |
| `src/core.js` | Scheduling, health, controls, project creation |
| `src/documents.js` | The content of each document |
| `src/files.js` | Word, Excel, calendar and zip writers |
| `src/app.js`, `style.css`, `shell.html` | The screens |

CI (`.github/workflows/project-control-centre.yml`) runs the tests and fails if the built page is out of date.
