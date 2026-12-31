# Enterprise PMO hub: deploy and test

Do every step on a **test site and a dev environment** first. Production
repeats the same steps from the same deployment kit (check its
`MANIFEST.json`), under the rules in the
[Power Platform deployment plan](../POWER-PLATFORM-DEPLOYMENT.md).

## 1. Site, lists and page

**Without PowerShell:** on the projects site, flow PC0 creates the lists and the sign-off rules
([`ProjectControlCentre/DEPLOY-AND-TEST.md`](../ProjectControlCentre/DEPLOY-AND-TEST.md)). Use it in place
of step 2 and the script in step 7, and do steps 5 and 6 as written. The hub page, colour formatting and
extra views (steps 3 and 4) are optional: the flows do not need them.

1. Create the PMO site (a communication site, e.g. `/sites/EnterprisePMO`) and
   set its regional time zone to **(UTC+00:00) Dublin, Edinburgh, Lisbon,
   London**. The flows treat date-only columns as UK local dates.
2. Run the script as a site owner:

   ```powershell
   ./provisioning/Provision-PMOHub.ps1 -SiteUrl https://<tenant>.sharepoint.com/sites/EnterprisePMO -ClientId <pnp-app-id> -Interactive `
       -LeadershipContacts <director-upn>, <head-of-pmo-upn>, <governance-lead-upn>
   ```

   Check: all 12 lists and libraries exist and versioning is on. *Tracked date
   (flow)* and *Tracked status (flow)* don't appear on the new or edit forms.
   *RAG rating* shows a coloured pill.
3. **HTML pages.** In the **Site Pages** library: *Settings > Library settings
   > File types* (or *Library settings > More library settings*), turn on
   **Allow HTML files**. Then re-run the script with `-UploadHtmlPages`. It
   uploads `PMO-Hub-Guide.html` and `PMO-Governance-Reference.html` with their
   links pointed at this site. Without the setting, the upload works but the
   files download instead of opening as pages.
4. Finish the page by hand, following the steps the script prints (Quick
   Links, Power BI, commentary, People). Then make it the home page.
5. **Permissions.** Give the flow owner Edit on the site. Make PMO Trend
   Snapshots, PMO Date Push Log, PMO Digest History and Document Sign-off Log **read-only** for
   everyone else: break inheritance, grant Read to members and Edit to the
   flow owner only. They are the audit trail.
6. Add at least two rows to *PMO Workstreams* (Active = Yes).
7. **Document sign-off.** Let only the PMO edit *Document Sign-off Rules*. If the Portfolio Document
   Repository was there before version 1.3, add the choices *Business Case* and *BAU Handover* to its
   *Document type* column by hand: the script never changes an existing column. Then add the rules:

   ```powershell
   ./provisioning/Add-SignOffRules.ps1 -SiteUrl <site-url> -PmoApprovers <pmo-lead-email> -ITOperationsApprovers <it-ops-email> -ClientId <pnp-app-id> -Interactive -PlanOnly
   ```

   Run it again without `-PlanOnly`. Fill in *Sponsor*, *Workstream lead* and *Service owner* for each
   project in *PMO Workstreams*.

## 2. Teams

1. Create, or choose, the **Executive PMO Steering Committee** channel and the
   **PMO Risk Advisory** channel. Add the flow owner to both teams.
2. Get each team ID and channel ID: in the channel, *... > Get link to
   channel*. The link contains `groupId=` and `/channel/19:...`. URL-decode the
   channel ID.

## 3. Import the solution

1. Under the **named PMO flow owner** (no service account, D-03), create
   connections for SharePoint, Microsoft Teams, Office 365 Outlook and
   Approvals.
2. Import `EnterprisePMO_<version>.zip` (Solutions > Import solution) and bind
   the four connection references.
3. Open the solution's **Environment variables** and set `PMOSiteUrl`,
   `PMOOwnerEmail`, the four Teams IDs, the approvers (`CRPMOApproverEmails`,
   `CRSteerCoApproverEmails`, `EscalationApproverEmails`), the change
   tolerances and, if you want copies, `PMOSupportMailboxEmail`. Leave
   `DigestEnabled`, `EarlyWarningEnabled`, `CRApprovalsEnabled`,
   `EscalationAlertsEnabled` and `SignOffEnabled` at No for now.
4. Turn on 03a and 03b first, then 05, 04, 01 and 02, then 08, 07 and 06.

## 4. Tests

Run each test and record the result (pass / fail, run ID).

| # | Test | Expect |
|---|------|--------|
| T1 | New RAID item with a target date | Within 5 min, one 03a run. *Original baseline date* = target date, *Date pushes* = 0, no Push Log row. Exactly one run: the flow's own update doesn't start another |
| T2 | Move T1's target date 7 days later | One 03a run. Push Log row (+7 days, *Pushes of this item in window* = 1). *Date pushes* = 1. *Last date push* filled in. Baseline unchanged |
| T3 | Move it later again | Push Log row with *Pushes in window* = 2. *Date pushes* = 2 |
| T4 | Bring the date forward | 03a runs, no Push Log row, count unchanged |
| T5 | Edit only the Title | No 03a run (trigger condition false) |
| T6 | Set Status = Closed | *Closed on* = today. Reopen and close again: *Closed on* moves to the new date |
| T7 | Repeat T1–T6 on an Action item (03b, *Completed on*) | Same behaviour |
| T8 | Set `DigestEnabled` = Yes. Have one escalated RAID item with yesterday's target date and one Executive Board action due yesterday. Run 01 | One card in the Steering Committee channel with both items, owners and dates. A PMO Digest History row marked Posted |
| T9 | Run 01 again the same day | Nothing posted (the row already exists) |
| T10 | Item due **today** | Not in the digest. On the hub it shows amber *due soon*, not red |
| T11 | Nothing overdue | 01 posts nothing and writes no row |
| T12 | Set a wrong channel ID and run 01 (delete today's row first) | Row marked Failed, digest-not-posted email to `PMOOwnerEmail` |
| T13 | Run 02 with `EarlyWarningEnabled` = No | One PMO Trend Snapshots row per active workstream, with counts that match the lists. No card |
| T14 | Run 02 again | No new rows (one per workstream per week) |
| T15 | Delete this week's rows. Push one item twice (T2–T3) and create 3 risks in one workstream. Set `EarlyWarningEnabled` = Yes and run 02 | Score ≥ 2 for that workstream. Advisory card posted with the reason. *Advisory posted* = Yes |
| T16 | Break a flow (e.g. a wrong `PMOSiteUrl`) and run it | *Flow failed* email to `PMOOwnerEmail` with the failed step |
| T18 | Set `CRApprovalsEnabled` = Yes. New Timeline CR, schedule impact 5 days, budget 0 | CR-nnn allocated, Status *Under review - PMO*, route PMO. Approve: Status Approved, *Decided by* and note filled in, a *Decision Made* item in the Action and Decision Tracker (forum PMO, Completed), requester emailed |
| T19 | New Scope CR | PMO approval, then Status *Under review - Steering Committee* and a second approval. Reject at the Steering Committee: Rejected, decision logged with forum Steering Committee |
| T20 | New Budget CR over `CRBudgetTolerance`; the PMO rejects | *Returned to requester*, no decision logged, requester and PMO emailed |
| T21 | New CR; the requester sets Withdrawn before the PMO responds, then the PMO approves | Status stays Withdrawn, no decision logged |
| T22 | CR approval left unanswered (for the test, shorten the timeout in a dev copy) | *Decision overdue*, requester and PMO emailed |
| T23 | Tick *Request Executive Board escalation* on a RAID item, with a reason | Within 5 min *Escalation status* = Requested, and the approver gets the request with the details. Only one approval is sent, even though 03a also runs |
| T24 | Approve T23 with `EscalationAlertsEnabled` = Yes | *Escalated to Executive Board* = Yes, status Approved, decision note filled in, card in the Steering Committee channel, submitter and owner emailed. The item shows in *Executive escalations* on the hub |
| T25 | Request on another item; decline | Status Declined, the tick cleared, no flag set. Tick again: a new approval is sent |
| T26 | Hub section 5 | The open CRs and the escalation requests show, with outcome badges |
| T27 | Open `SitePages/PMO-Hub-Guide.html` and the *How to use the PMO hub* quick link | It opens as a page, not a download. Select *Report a risk or issue*: the RAID new-item form opens. If links do nothing (the sandbox blocks top navigation), set `LINK_TARGET = "_blank"` in `tools/build_pages.py`, regenerate and re-upload |
| T28 | Both HTML pages on a phone, and with dark mode on | Readable, no sideways scrolling, badges show their words |
| T29 | `SignOffEnabled` = No. Set a document to *Ready for sign-off* | Back to *Not started* with a note that it is switched off. Nobody asked |
| T30 | `SignOffEnabled` = Yes. A Business Case with all three people named. Set it to *Ready for sign-off* | Three rows in Document Sign-off Log. Only the service owner is asked, in Teams and by email. After each approval the next person is asked within a few minutes |
| T31 | Approve all three | *Approved* on both status columns, one email to the project manager. Each row has the name, date and version. The last row has *Approved version* equal to the document's current version |
| T32 | Wait 10 minutes and do nothing | It stays Approved. **If it goes back to Draft, stop and check how versions are numbered in the library** |
| T33 | Edit the document in Word and close it | Back to Draft within a few minutes of closing, with an email. Repeat with the file left open: it changes after it is closed |
| T34 | Sign again; the PMO rejects with a comment | *Rejected* with the comment. The sponsor is never asked |
| T35 | Edit the document while the sponsor is deciding, then approve | *Not complete*, and the sponsor's row is *Cancelled* |
| T36 | The last person approves with the document still open in Word | *Approved* within about 10 minutes of closing it |
| T37 | Clear the project's sponsor and set *Ready for sign-off* | *Not complete*, and the note names the missing role. Nobody asked |
| T38 | Set *Ready for sign-off* again while someone is deciding | The old rows are *Cancelled* and new ones start. An answer to the old request changes nothing |
| T39 | Leave one unanswered (shorten the times in a dev copy) | Two reminders, then *No answer* and *Not complete* |
| T17 | Hub page | Each panel shows its view, and overdue dates show red with *overdue*. Comments are off. The page works on a phone |

## 5. Run checks (BAU)

- **Daily**: the PMO mailbox owner checks the run history of 01 and 03a/03b.
  The failure email only covers runs that started and then failed.
- **Weekly (Monday)**: check 02 wrote one snapshot per active workstream.

## Stopping and recovery

- **Stop all posting**: set `DigestEnabled` and `EarlyWarningEnabled` to No.
  The churn trackers keep recording and post nothing.
- **Digest failed**: fix the cause, delete today's *Failed* row in PMO Digest
  History, and resubmit the run.
- **Early warning failed part-way**: resubmit the run. Workstreams that
  already have a snapshot this week are skipped.
- **Change request stuck**: a request with *Decision overdue* is decided at
  the next Steering Committee. The PMO sets Status, *Decided by* and
  *Decision note* by hand and adds the *Decision Made* item. Requests created
  while `CRApprovalsEnabled` was No are never picked up: raise them again.
- **Escalation request stuck in Requested** (its run failed after the
  claim): set *Escalation status* back to *Not requested*. If the box is
  still ticked, flow 05 picks it up again on the next edit.
- **Churn tracker failed**: the next edit of the item retries it, because the
  tracked values weren't updated. For a date push that failed, the push is
  still detected on the next edit as long as the date stays later.
- **Document sign-off stuck**: look at its rows in Document Sign-off Log. *Asked* with nobody
  answering: wait, or name another person and set the document to *Ready for sign-off* again. After a
  *Flow failed* email from flow 07, fix the cause and set that row's Status to *To ask*. Do not type
  approvals into the log.
- **An answer given after the 14 days, or to a cancelled request, is ignored.** Teams may still show
  the old request.
- **Turning a churn tracker off loses nothing**: when it's back on, the first
  edit of each item compares against the last tracked value.
