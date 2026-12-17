# Where AT data comes from, and how it maps

Match on labels, not fixed row numbers: the layouts drift. When a source has
something the lists don't hold, leave it out and say so. When a list needs
something the source doesn't give, leave it blank, or ask if it is the key.

## AT Weekly Data Entry workbook (`AT Weekly Data Entry.xlsx`)

This is the layout the v5 dashboard read. Confirm it against the real
workbook before relying on it. Row numbers are 1-based, as Excel shows them.

| Sheet | Where | Holds |
|---|---|---|
| Performance | rows 5–11: label in A, value in B | Headline for the report month: report month, total containers, avg AT MPH, utilisation, avg cycle, MIR, monthly target |
| Performance | rows 15–19: A–G | Monthly trend: month, single, twin, TEU, MIR, cycle, total (latest month first) |
| Weekly Ops | from row 4: A metric, B current week, C previous week | Metrics such as *Week label*, *Containers*, *Avg AT MPH*, *Utilisation*, *System resets* |
| Top 5 Issues | from row 4: A title, B detail | The week's top recurring issues |
| Blockers | from row 4: B title, C description, D status (A is a number or blank) | Performance blockers |
| Roadmap | rows 4–10: A workstream, B start, C end, D bar label; plus a row labelled *Switchover date* | Roadmap |

Mapping:

- **Weekly Ops sheet → `weekly`:** one row for the current week and one for the
  previous week, from columns B and C.
  - WeekLabel: the *Week label* metric (e.g. `Week 16`).
  - WeekKey: `YYYY-Www` from the week number and the year of the week's dates.
    Ask if the year isn't evident.
  - WeekStartDate and WeekEndDate: Monday to Sunday of that ISO week.
  - Containers → TotalContainers, Avg AT MPH → AvgMPH, Utilisation → Utilisation (keep the `%`).
  - WeekType: `Current` or `Previous`. DataStatus: `Actual` unless the source says otherwise.
  - Shift targets: only if the workbook gives them.
  - *System resets* has no column: mention it in the update instead.
- **Performance trend → `monthly`:** one row per month.
  - Month: `April 2026`. MonthKey: `2026-04`. Labels like `Mar` or `Apr 21st`
    carry no year: take it from the report month and count back, and ask if
    that is unclear. `Apr 21st` means a month to date: set DataStatus `Draft`
    and say so.
  - single → SingleMoves, twin → TwinMoves, total → TotalContainers.
  - MonthTarget: from the headline, for the report month only.
  - VarianceToTarget: TotalContainers − MonthTarget, only when both are given.
    It's arithmetic on the source figures; say that you computed it.
- **Top 5 Issues → `issues`:** Title and Detail. WeekLabel is the current week.
  Occurrences only if the text states a count (e.g. *20 crashes* → 20). Status
  `Open` unless stated. IssueID: reuse an existing ID for the same issue.
- **Blockers sheet → `blockers`:** Title, Description and Status, mapping status
  to `Open`, `In progress`, `Planned`, `Resolved` or `Closed`. The sheet has no
  BlockerID, Owner, DueDate or Severity. Reuse IDs for blockers already in the
  list (match on title), leave Owner and DueDate blank, and say that they're
  missing. The checks will flag them.
- **Roadmap sheet → `roadmap`:** Workstream, StartDate, EndDate, BarLabel.
  Status only if stated (a label like *35% complete* is not a status). The
  switchover date has no column: mention it in the update.

## Emails, pasted figures, reports

Pull out the same fields. Typical phrases:

- "Week 27: 6,900 moves, 1.78 MPH, 79% utilisation" → a `weekly` row (numbers without commas)
- "June closed at 18,494 against 40k" → `monthly`: TotalContainers 18494,
  MonthTarget 40000, and VarianceToTarget −21506 only if you say you computed it
- "BSS failures are now resolved" → update the existing blocker or issue by its key, with Status `Resolved`
- "new risk: …, owner …, by …" → a new `blockers` row

If the message mixes weeks, ask which week the figures belong to.

## SharePoint list exports

"Export › Export to CSV" from the AT lists gives the template headers
directly. Run `normalise` to get template formatting, or `validate` to check.
Exports from the AT site so far use month-first dates (`6/19/2026`).
Exports carry blank-key rows. They're kept, reported, and never uploaded.

## Board packs and run logs

- A board pack run → a `boardpack` row: RunID `RUN-YYYY-MM-DD-NNN`, the run
  date, RunStatus, the counts, and links to the PPTX, the PDF and the evidence.
  "Success" with no output link is flagged. Leave it flagged; don't add a link
  you haven't seen.
- A sync, import or validation run → an `audit` row: EvidenceID `EVD-NNN`,
  RunType, RunDateTime, RunStatus, SourceSystem, RecordCount, ErrorCount, notes,
  and who did it.
