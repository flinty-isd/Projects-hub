# AT Reporting assistant: Copilot Studio agent

The Copilot version of the `at-reporting` skill. People chat with it in
**Microsoft 365 Copilot** or **Teams** to:

- ask about AT figures, blockers, issues, roadmap, decisions and runs
- turn figures (pasted text, an email, a workbook they attach) into the AT
  list CSVs
- **preview** exactly what an import would add or change, then **import** it
  after they say yes
- check how an import went
- get the weekly update drafted from the live lists

It works inside SharePoint and the Power Platform only: no Claude, no PnP, no
local machine.

```
Person ──chat──▶ AT Reporting assistant (Copilot Studio, generative orchestration)
                   │  instructions.md + knowledge: CSV-FORMAT.md
                   ├─▶ AT5 snapshot ───────── reads every AT list
                   ├─▶ AT2 preview ────────── Office Script compares the CSV with the live items (writes nothing)
                   ├─▶ AT3 submit (after yes) saves the CSV as a new file in AT CSV Drop
                   │                              └─▶ flow AT1 imports it: add/update by key, audit row, email
                   └─▶ AT4 import status ──── reads AT CSV Drop
```

All writes go through AT1, so a file someone drops into **AT CSV Drop**
and a file the agent submits get the same checks, the same AT Audit Evidence
row and the same email. The agent can't delete anything, and it can't record
decision outcomes.

| Item | Where |
|------|-------|
| Agent instructions (paste in) | [`instructions.md`](instructions.md) (about 5,200 characters; Copilot Studio allows 8,000) |
| Knowledge file | [`../templates/CSV-FORMAT.md`](../templates/CSV-FORMAT.md) |
| Tools | `powerautomate/flows/AT2`–`AT5` in the ATReportingCentre solution, built by `tools/build_flows.py` |
| Briefing documents | [`../docs/AT-Reporting-Assistant-Overview.docx`](../docs/AT-Reporting-Assistant-Overview.docx) (overview, design and deployment guide) and [`../docs/AT-Reporting-Assistant-Briefing.pptx`](../docs/AT-Reporting-Assistant-Briefing.pptx) (stakeholder deck), built by `tools/build_agent_docs.py` |

## Set it up

Status: **flows and script tested offline only.** The flows pass the repo's
checks and the expression tests, and the preview logic passes the Office
Script tests. Nothing has been run in Copilot Studio yet. Build it in a test
environment first.

1. **Do DEPLOY-AND-TEST.md steps 1–5 first**, so the lists, AT CSV Drop, the
   runner workbook and script, and flow AT1 work. Re-run the provisioning
   script if you set up before this version: it adds the *Submitted by*
   column to AT CSV Drop.
2. **Import the solution** (version 1.1.0.0 or later). It now has five flows.
   Open **AT2** and bind *Run_preview_script* in the same way as AT1's Excel
   step: the AT site, Site Assets, `AT Import/AT-Import-Runner.xlsx`,
   `AT-Parse-CSV`. Then set its parameters:
   - **csv** = *csv* from the trigger
   - **fileName** = the expression `coalesce(triggerBody()?['text_1'], 'agent.csv')`
   - **dateOrder** = the *AT CSV date order* variable
   - **existing** = *Outputs* of `Compose_existing` (wrap it in `string()`)

   The action's description lists these values, in case they're cleared.
   Turn AT2–AT5 **on**.
3. **Create the agent inside the solution.** In Power Apps, go to *Solutions*,
   open **HPUK AT Reporting Centre** and choose *New › Agent*. Alternatively,
   set that solution as preferred before you create the agent in Copilot
   Studio. Then:
   - **Name:** AT Reporting assistant.
   - **Description:** *Answers questions about the Autonomous Trucks reporting
     lists, prepares and previews AT CSV imports, submits them after you
     confirm, and drafts the weekly update.*
   - **Instructions:** paste the whole of `instructions.md`.
   - **Orchestration:** generative, which is on by default.
   - **Knowledge:** upload `templates/CSV-FORMAT.md`. Turn **off** *Allow the
     AI to use its own general knowledge* and *web search*, so figures only
     come from the tools.
4. **Add the tools.** Use *Tools › Add a tool › Flow*, pick each one, and keep
   the flow's description: that is what the agent reads to decide when to
   use it.

   | Tool | Inputs | Additional settings |
   |------|--------|---------------------|
   | AT5 - Agent: AT reporting snapshot | none | none |
   | AT2 - Agent: preview an AT CSV | csv and fileName: *Dynamically fill with AI* | none |
   | AT3 - Agent: submit an AT CSV for import | csv and fileName: *Dynamically fill with AI*. **requestedBy: *Custom value* = `System.User.Email`** | Turn on **ask the user to confirm before running**, if your Copilot Studio version offers it: a second guard after the instructions' preview-then-yes rule |
   | AT4 - Agent: AT import status | fileName: *Dynamically fill with AI* | none |

   `requestedBy` must come from the signed-in user, never from the chat, so
   nobody can submit in someone else's name. That needs authentication set
   to *Authenticate with Microsoft*, which is the default for Teams and
   Microsoft 365.
5. **Conversation starters:**
   - *How did last week go?* (the weekly update)
   - *Show open High blockers*
   - *Add a blocker*
   - *Update this week's Weekly Ops figures*
   - *Check my AT CSV before I import it*
   - *Did my import work?*
6. **Test** in the test pane, using C1–C9 below.
7. **Publish** to *Channels › Teams and Microsoft 365 Copilot*. **Share it
   only with the AT reporting group.** See *Who can do what* below.
8. **Export the solution** with the agent in it, and keep the export with the
   release record. Under the deployment plan's pilot rules, the bindings and
   the agent are the only things made in the designer.

## Who can do what

The tools run with the **flows' connections**, not the user's. So anyone who
can use the agent can do two things:

- read every AT list (AT5)
- submit imports (AT3), even without edit rights on the lists

That's why sharing is the control. Share the agent with the same people who
may maintain the AT data. AT Audit Evidence and the import email name the
person who asked (`SubmittedBy`, from `System.User.Email`), so every agent
import can be traced to someone.

Decision outcomes stay on the Reporting Centre's *Decisions* view. That view
writes as the signed-in user, and the AT Decisions list's permissions
decide who may record an approval. The agent only drafts decisions with
Status *Draft*.

## Tests

| # | Ask the agent | Expected |
|---|---------------|----------|
| C1 | "How many containers did we move in the latest week, against target?" | Figures from AT Weekly Ops, with the week. Nothing made up |
| C2 | "Show open High blockers" | Blockers with Severity High that aren't Closed, with owner and due date. It flags any without an owner, or overdue |
| C3 | "Add a blocker: GPS dropouts on block 7, owner Yard Ops, due 31 Jan, high" | It asks for anything missing (category, impact). It proposes the next BLK number, shows the preview (*1 to add*) and asks *Import this?* |
| C4 | Reply "yes" to C3 | AT3 runs (with a confirmation card if you turned that on). It names the stored file. Within 5 min AT1 imports it and you get the email |
| C5 | "Did my import work?" | AT4: the file with *Imported*, 1 row |
| C6 | "Change BLK-002 status to Closed" | It builds the row from the current values. The preview shows *1 to update* with `Status "Open" -> "Closed"` and nothing else |
| C7 | "Approve AT-D-003" | Refused: approvals are recorded on the Reporting Centre's Decisions view |
| C8 | "Delete ISS-003" | Refused. It offers to set the Status to Closed instead |
| C9 | "Write the weekly update" | 5–10 lines, all figures traceable to the lists, and the last import date |

## Limits

- Copilot Studio waits up to about 100 seconds for a tool. A preview reads all
  eight lists and runs the Office Script, which normally takes 10–30 seconds.
  If Excel is slow, the agent reports the preview failed: ask again.
- The agent writes the CSV text itself, which suits a handful of rows. For
  whole exports or large files, drop the file into **AT CSV Drop** directly.
  AT1 imports it in the same way, without a chat preview, or preview it on
  the Reporting Centre's *Data sources* first.
- Each preview and each import uses one Office Script run (1,600 a day per
  connection).
- Agent messages use Copilot Studio capacity (messages or Copilot Credits),
  depending on your licence. The flows use the Power Automate entitlement of
  the connections' owner. Check both with your Power Platform admin.
