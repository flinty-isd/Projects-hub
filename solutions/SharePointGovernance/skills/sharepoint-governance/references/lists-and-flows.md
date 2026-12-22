# Governance lists and flows (IT Enterprise Governance site)

## Lists (status values are exact; flows depend on them)

**Site Register:** Title, SiteTitle, SiteUrl, Department, PrimaryOwner,
SecondaryOwner, OwnersGroupId, MembersGroupId, VisitorsGroupId,
GuestsGroupId, SharingCapability (Disabled | ExistingExternalUserSharingOnly),
Sensitivity (General | Confidential | Highly Confidential), Status (Active |
Orphaned - owner inactive | Read-only | Archived), LastAccessReview and
NextAccessReview (optional since 1.2.0.0: site reviews are SAM attestations), UrgentAlertKey (written by flow 08 only).

**Site Requests:** SiteAlias, Purpose, Department, Requester, PrimaryOwner,
SecondaryOwner, OwnersGroupId, MembersGroupId, VisitorsGroupId,
GuestsGroupId, ExternalSharingRequired, Sensitivity, Status (Submitted |
Provisioned | Provisioning failed | Rejected | Returned - Ownership invalid |
Returned - Naming standard), SiteUrl, DecisionLog.

**Access Requests:** Requester, UserType (Employee - view only | Employee -
edit / collaborate | Site Owner / Author | Long-term contractor | Screen /
kiosk / display | Privileged admin | Service / shared account), TargetSite
(lookup to Site Register), BusinessJustification, LineManager, GuestEmail,
AccessEndDate, Status (Submitted | Granted | Approved - awaiting AD group
change | Approved - PIM eligible assignment pending | Blocked - Licence
required | Blocked - Entra ID P2 required | Closed - Use Employee App |
Closed - Use published display page | Rejected | Rejected - Not time-bound |
Rejected - Prohibited | Rejected - Unknown access type),
ApprovedAccessMethod, DecisionLog.

**Guest Access Register:** Title (guest email), GuestUserId, GroupId,
SiteId, Sponsor, AccessEndDate, AccessRequestId, Status (Active | Removal
pending owner decision | Kept - owner decision | Expired - access removed |
Revoked), ReminderSent, RemovedOn, DecisionDueBy, KeptUntil.

**Access Review Log:** quarterly privileged-role reviews only (flow 06):
SiteId (empty), Outcome, Reviewer, Comments, AccessCount.

**File Share Register:** Title (share path), ShareOwner, SizeGB,
LastModified, IntegrationMarker, GenericAccountPresent, ApplicationBackEnd,
PermissionComplexity (Low | Medium | High), TargetSiteUrl, Disposition,
Status (Registered | Awaiting owner decision | Disposition required |
Disposition agreed | Approved - permissions remediation before migration |
Ready for migration | Migrated), DecisionLog.

**Page Requests:** TargetSiteUrl, PageTemplate (Standard page | Policy or procedure |
Team or department | Project page), Purpose, ContentOwner, ReviewMonths (6 | 12 | 24),
RequestStatus (Submitted | Processing | Draft created | Rejected - site not registered |
Rejected - site not active | Rejected - no edit rights | Rejected - content owner invalid |
Failed), PageUrl, NextReviewDue, ErrorDetail, FlowRunId. Item-level security: requesters
see and edit only their own items (flow 10).

**Decision Log:** Title (DL001…), Category (InfoPath | File share | Access),
Decision, DecidedBy, DecisionDate, Rationale.

## Flows (solution 1.11.0.0)

| Flow | Trigger | Does |
|---|---|---|
| 01 Access request | new Access Requests item | applies the access table; licence and P2 checks via Graph; guest ≤ 90 days; PIM for admins; Service Desk ticket for synced AD groups |
| 02 Guest access expiry | daily 06:00 | reminder 14 days before; on the end date asks owner or sponsor (G-11); removes only on Approve unless GuestAutoRemoval = Yes |
| 03 Site provisioning | new Site Requests item | naming, two owners, groups; service owner (and InfoSec) approval; asks IT Ops for the Sites.Selected grant; creates the site; calls the baseline runbook |
| 05 File share disposition | new File Share Register item | excludes system-dependent shares; routes remediation; service owner approval |
| 06 Quarterly privileged role review | monthly, acts Jan/Apr/Jul/Oct | InfoSec confirms SharePoint Administrator is PIM-eligible only; logs to Access Review Log |
| 07 Monthly site owner digest | monthly, 1st, 08:00 | one email per owner: one-owner sites, sharing on or unconfirmed, no label, guests ending in 30 days or awaiting decision, open access requests; all-clear otherwise; notify only; off until OwnerDigestEnabled = Yes |
| 08 Urgent site alerts | Site Register item created or changed | immediate email to owners and service owner when a site becomes Orphaned - owner inactive, or is Highly Confidential with sharing not Disabled (InfoSec copied); once per issue via UrgentAlertKey; off until UrgentAlertsEnabled = Yes |
| 10 Page creation request | Page Requests item created or changed with RequestStatus Submitted (every 5 minutes) | runs as the flow owner (site collection admin on sites that take requests): checks the site is Active in the Site Register, the content owner is an enabled member, and looks up whether the requester (Created By) can edit Site Pages; copies a brand centre template (Standard page, Policy or procedure, Team or department, Project page) into a draft page and checks it in; never publishes. Back to Submitted runs it again. Off until PageCreationEnabled = Yes |

Every flow runs inside a main scope: an error no step handles sends a high-importance
*Flow failed* email (run link and failed steps) to IT Operations, the service owner and the support
mailbox. List reads page up to 100,000 rows.

Site access reviews, ownerless and inactive sites, and oversharing are SAM
policies, not flows (see pid-rules.md §7). Flow 04 was retired 25/10/2026.

## Common failures

| Symptom | Likely cause | Confirm | Fix / who |
|---|---|---|---|
| Runbook Errors mention 401/403/Forbidden | No Sites.Selected grant for that URL (G-04) | grant register; job output | IT Ops applies the grant; re-run the runbook |
| Site *Provisioned* but no label | label not published, or name mismatch | runbook throws "not published" | Purview admin publishes; re-run |
| *Provisioning failed* soon after approval | site not ready in SPSiteManager, or runbook job failed | flow run history; Automation job | re-run when ready |
| *Returned - Naming standard* unexpectedly | upper case, wrong org/location code, fewer than 4 parts | compare alias to G-08 | requester corrects and resubmits |
| *Blocked - Licence required* for a licensed user | no SharePoint plan, or user not found | assigned plans | licensing; or Employee App |
| Group change didn't happen | group synced from AD (DEP003) | group source in Entra | Service Desk changes it on-premises |
| Owner says site went read-only | SAM attestation not completed and enforcement on | SAM attestation report | owner attests; service owner restores if within policy |
| SAM ownership alert | fewer than 2 owners (owner left or disabled) | Entra account; Site Register | service owner names a replacement via request |
| Page request *Failed*: "could not read the requester's rights" | flow owner isn't site collection admin on that site (flow 10) | support email; site's admins | IT Ops adds it (DEPLOY-AND-TEST 2.1c), then sets the request back to Submitted |
| Flow stops with a connection error | named owner's connection expired or owner left | flow connections | backup owner re-authenticates; never a shared account |

The runbook's last output line is `###RESULT###{json}` with Status, SiteUrl,
Steps and Errors. Partial success is failure (PID 7.4).
