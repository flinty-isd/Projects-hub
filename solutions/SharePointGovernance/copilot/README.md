# Governance Copilot skill (SharePoint Agent)

A SharePoint Agent for the **IT Enterprise Governance** site that lets staff
submit an access request and lets the service owner/InfoSec log a governance
decision by chat, instead of opening the native forms. It answers questions
grounded in this site's lists exactly like any other SharePoint Agent; this
folder is about the two extra things it can **do**, not say.

**Not yet tried against a real tenant** - same caveat as the rest of this
solution (`DEPLOY-AND-TEST.md`, `../SharePointModernPages/README.md`). No
SharePoint/Copilot connector was available in the environment this was
written in, so this is reviewed, consistent configuration, not tested
output. Set it up on a test site first.

## What it can and can't do

The agent **never writes to a governance list directly** and **never makes
a governance decision**. Every action it exposes is a thin call into a new
Power Automate flow that only creates the same intake item a person would
create through the native form - the existing flows that actually enforce
policy pick it up from there, exactly as if nobody had used the agent at
all. This follows the same rule the `sharepoint-governance` Claude skill
already works under (`../skills/sharepoint-governance/SKILL.md`): *"the
flows... are the only routes for changes, so the audit trail and approvals
hold."* The agent is one more way to call those routes, not a new one.

| Action (agent-facing name) | Calls | What actually happens |
|---|---|---|
| **Submit access request** | `powerautomate/flows/09-Copilot-Submit-Access-Request.json` | Looks up the named site in Site Register, creates an *Access Requests* item with Status *Submitted*. Flow 01's existing trigger runs the real Access Method Decision Table checks (licence, P2, guest time-bound, PIM, Service Desk ticket for synced groups) within minutes, exactly as for a form submission. |
| **Log a decision** | `powerautomate/flows/10-Copilot-Log-Decision.json` | Assigns the next zero-padded `DLnnn` reference and creates a *Decision Log* item. It records a decision a named person or the Control Board has **already made** elsewhere - it does not approve, reject or decide anything. |

Deliberately left out of this first version, and why:

- **Submit a site request** (Site Requests / flow 03): the list requires
  `OwnersGroupId` and `MembersGroupId` (real Entra security-group IDs) at
  submission. That's realistic for whoever already has those IDs to hand,
  but not for a natural-language chat request - a chat-submitted request
  with blank or guessed group IDs would return *Returned - Ownership
  invalid* at best, and at worst (T03b) submit IDs that resolve to the
  wrong real group. Add this action once there's a way to resolve or
  provision those group IDs as part of the same conversation.
- **Any status change** (approve, reject, grant, close): PID v4.2 keeps
  decisions with named people (G-10, G-14) - "Decisions belong to people.
  Your verdict is a recommendation for the named approver." A chat agent
  setting `Status` to *Granted*/*Rejected*/etc. itself would be exactly the
  bypass the skill and this flow design both refuse to do.

## Setup (SharePoint Agents, no-code)

1. Deploy flows 09 and 10 the same way as every other flow in this solution
   (`DEPLOY-AND-TEST.md` §2.6-2.7) - they're already included in the
   solution package `build_solution.py`/`build_kit.py` produce. Turn them on
   after 01 and 03, since both rely on those flows actually running.
2. On the IT Enterprise Governance site, go to the site's **Agents** (or
   **Copilot**, depending on your tenant's current naming) and create a new
   agent scoped to this site's lists (Site Register, Access Requests,
   Decision Log at minimum - add the others if you want it answering
   questions about them too).
3. Paste `agent-instructions.md`'s contents into the agent's instructions.
4. Add the two actions. In the action picker, choose **Power Automate flow**
   (or **Add an action > Flow**, naming varies by tenant/release) and pick
   flows 09 and 10 by their `displayName`:
   *"Copilot: submit an access request"* and *"Copilot: log a governance
   decision"*. Each flow's manual trigger schema (`title`/`description` per
   field) supplies the action's parameter card automatically - you
   shouldn't need to redefine the fields by hand.
5. For **Submit an access request**, bind `requesterEmail` to the signed-in
   user (the tenant's "current user" / `%User.Email%`-style token, naming
   varies by release) rather than leaving it as a free-text question - this
   stops someone raising a request in another person's name. Both flow
   files carry this as a description note on the input for the same reason.
6. Test on the test site from `DEPLOY-AND-TEST.md` §1 before the real
   governance site: T30-T32 below cover both actions.
7. Publish the agent to the audiences who should see it (e.g. the whole
   tenant for "submit an access request"; just the service owner/InfoSec
   group for "log a decision" if your tenant can scope actions by
   audience - if it can't, rely on the instructions text and PERMISSIONS.md
   review instead).

## Testing

Added to `DEPLOY-AND-TEST.md` §3 as T30-T32, same evidence-based style as
the rest of that document. Run them against the test site/environment, not
production, same as every other flow here.

## Numbering convention (flow 10)

`DLnnn` is derived from the **highest existing Decision Log `Title`**
(`$orderby=Title desc`, taking the first result), not a count of items, so
a deleted row never causes a repeat. It zero-pads to 3 digits and overflows
naturally past `DL999` (becomes 4 digits) rather than failing. If the list
is empty, it starts at `DL001`.
