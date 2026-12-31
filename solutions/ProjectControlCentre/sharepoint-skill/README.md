# Project manager: a skill for Copilot in SharePoint

`hpuk-project-manager` runs inside the projects site. A person asks Copilot in SharePoint, and it
creates the lists, starts a project or writes a project document. There is no PowerShell, and no flow
to import.

| Ask | It does |
|---|---|
| *Set up the project lists on this site* | Creates the 18 lists project managers use, and 8 more if the PMO's flows will run |
| *Start a new project* | A PMO Workstreams row, starter rows in the lists, five Word documents, three views and a page |
| *Write this week's status report*, *Make the board pack* | A Word document from the live lists |

It shows a plan and waits for a yes. It never deletes anything.

## Install it

You need Edit on the site and a Microsoft 365 Copilot licence, and Copilot in SharePoint must be turned
on for the site.

1. Unzip `hpuk-project-manager.zip`.
2. On the projects site, open *Site contents > Agent Assets > Skills*. If it is not there, ask Copilot in
   SharePoint to create any small skill: that makes the library.
3. Upload the **hpuk-project-manager** folder, so that you have
   `Agent Assets/Skills/hpuk-project-manager/SKILL.md`.
4. Wait up to 10 minutes. Open Copilot on the site and ask *What skills can you run?*
   If the skill is not listed, put the folder inside another folder with the same name
   (`Skills/hpuk-project-manager/hpuk-project-manager/SKILL.md`). The published guidance gives both layouts.
5. Ask *Set up the project lists on this site*.

Anyone who can edit the site can run it and can change its files. Skills that change a site need an
owner, the site owner's approval and an entry in the skills register (guardrail G-11).

## What to expect

Copilot follows written steps. It does not run fixed code, so two runs can differ. The skill makes it
read back and compare, but a person should check the result. For lists that the flows depend on, the
safest route is flow PC0 ([DEPLOY-AND-TEST.md](../DEPLOY-AND-TEST.md)), which always does the same
thing. Use the skill for everything after that. It works on lists made either way.

| | This skill | Flows PC0 and PC1 |
|---|---|---|
| Set-up | Upload one folder | Import a solution, set variables |
| Creates the lists | Yes, check the result | Yes, the same every time |
| Starts a project | From a conversation | From a build file, after a PMO approval |
| PMO approval | It asks who approved. It cannot enforce it | Enforced |
| Writes reports from live lists | Yes | No |
| Asks people to sign documents | No: PMO flows 06 to 08 do | No: PMO flows 06 to 08 do |

## Test it on a test site first

| # | Ask or do | Expect |
|---|---|---|
| 1 | *What skills can you run?* | hpuk-project-manager is listed |
| 2 | *Set up the project lists on this site*, then say no to the plan | Nothing has changed |
| 3 | Ask again and say yes | 18 lists (26 with the PMO's). Addresses such as `/Lists/ProjectPlan`. In *List settings*, open five columns and check the internal name at the end of the address (`Field=PmStart`) |
| 4 | Ask again | It says everything is there and creates nothing |
| 5 | Run flow PC0 with *Show the plan*, if you have it | The email has no columns to add. **This is the best check of test 3** |
| 6 | *Start a new project*, with no PMO approval | It stops after the plan |
| 7 | Again, with approval | Budget adds up, dates are weekdays, no row is missing its project. Compare the row counts with its report |
| 8 | Ask for the same project again | No second copy of anything |
| 9 | *Write this week's status report* | Figures match the lists |
| 10 | Ask as someone with Read only | It cannot create anything |

If an internal name is wrong in test 3, delete the empty test lists by hand and use flow PC0.

**Not tested:** Copilot itself. The repository checks that the files are complete and that following
them gives the same project as the app. The tool names and folder layout come from the
[PnP SharePoint skills](https://github.com/pnp/sharepoint-skills) community samples (December 2026).

## Changing it

Edit `SKILL.md` by hand. The files in `references/` are generated:
`node solutions/ProjectControlCentre/tools/build_sharepoint_skill.js`.
