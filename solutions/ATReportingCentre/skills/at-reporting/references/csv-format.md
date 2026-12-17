# AT CSV upload format

Copy of the solution's templates/CSV-FORMAT.md (generated; don't edit by hand). Blank templates and examples live in the solution's templates/ folder.

One CSV per list. Start from the blank template in this folder (header row only) or copy a worked
example from `examples/`, fill in rows, then either:

- drop the files on **Data sources** in the AT Reporting Centre (and, when connected, *Copy rows*
  into the list), or
- run `provisioning/Provision-ATReportingCentre.ps1 -CsvFolder <folder>`.

## Rules for every file

- **Keep the header row exactly as it is.** Column order doesn't matter; extra columns are ignored.
- **Every row needs its key** (the ID column marked *key* below). Rows without one are kept but left
  out of summaries and are not copied into lists. A row whose key is already in the list **updates** it.
- **Dates:** `YYYY-MM-DD`, e.g. `2026-06-29`. Other formats work, but `29/06/2026` vs `06/29/2026` depends
  on the page's date-order setting.
- **Numbers:** digits only, e.g. `18494` not `18,494`. Percentages are text with a `%` sign: `78%`.
- **Choice columns:** use the listed values. Other values are accepted but stand out in reports.
- **Save as CSV UTF-8.** In Excel: *File › Save As › CSV UTF-8 (Comma delimited)*. Semicolon-delimited
  files also load.
- File names don't matter (files are matched by their columns), but keeping the list name helps.

## AT Weekly Ops

Key: **WeekKey** · file: `AT Weekly Ops.csv`

| Column | Type | What to enter | Example |
|---|---|---|---|
| WeekLabel | Text | Display name of the week, e.g. Week 26. | Week 26 |
| WeekKey (key) | Text | Unique ID of the week: YYYY-Www (ISO week), e.g. 2026-W26. | 2026-W26 |
| WeekStartDate | Date | Monday of the week. Format YYYY-MM-DD. | 2026-06-22 |
| WeekEndDate | Date | Sunday of the week. Format YYYY-MM-DD. | 2026-06-28 |
| TotalContainers | Number | Number only: no commas, units or % sign. Decimals use a point. | 6481 |
| AvgMPH | Number | Number only: no commas, units or % sign. Decimals use a point. | 1.67 |
| Utilisation | Text | Percentage with a % sign, e.g. 78%. | 77% |
| AvgCycle | Number | Number only: no commas, units or % sign. Decimals use a point. | 34.3 |
| ShiftTargetContainers | Number | Target containers for the period the report uses. | 6900 |
| ShiftTargetMPH | Number | Number only: no commas, units or % sign. Decimals use a point. | 2.5 |
| ShiftTargetUtilisation | Text | Percentage with a % sign, e.g. 85%. | 85% |
| WeekType | Choice | One of the listed values. Values: `Current`, `Previous`, `Historic`. | Previous |
| DataStatus | Choice | One of the listed values. Values: `Actual`, `Forecast`, `Draft`. | Actual |
| LastUpdated | Date | Date as YYYY-MM-DD. | 2026-06-29 |

## AT Monthly Performance

Key: **MonthKey** · file: `AT Monthly Performance.csv`

| Column | Type | What to enter | Example |
|---|---|---|---|
| Month | Text | Display name of the month, e.g. June 2026. | June 2026 |
| MonthKey (key) | Text | Unique ID of the month: YYYY-MM, e.g. 2026-06. | 2026-06 |
| TotalContainers | Number | Number only: no commas, units or % sign. Decimals use a point. | 18494 |
| SingleMoves | Number | Number only: no commas, units or % sign. Decimals use a point. | 16576 |
| TwinMoves | Number | Number only: no commas, units or % sign. Decimals use a point. | 1918 |
| TEU | Number | Number only: no commas, units or % sign. Decimals use a point. | 35070 |
| MIR | Text | Percentage with a % sign, e.g. 1.6%. | 1.6% |
| AvgCycle | Number | Number only: no commas, units or % sign. Decimals use a point. | 34.3 |
| MonthTarget | Number | Number only: no commas, units or % sign. Decimals use a point. | 40000 |
| VarianceToTarget | Number | TotalContainers minus MonthTarget (negative when below target). | -21506 |
| DataStatus | Choice | One of the listed values. Values: `Actual`, `Forecast`, `Draft`. | Actual |
| LastUpdated | Date | Date as YYYY-MM-DD. | 2026-07-01 |

## AT Blockers

Key: **BlockerID** · file: `AT Blockers.csv`

| Column | Type | What to enter | Example |
|---|---|---|---|
| Title | Text | Short name. Optional. | Block transfers |
| BlockerID (key) | Text | Unique ID, e.g. BLK-002. | BLK-002 |
| Description | Note | Text, any length; line breaks allowed inside quotes. | High numbers of yard block transfers. |
| Impact | Note | Text, any length; line breaks allowed inside quotes. | ATs reroute, adding cycle time. |
| Category | Choice | One of the listed values. Values: `Operations`, `Technology`, `Infrastructure`, `Commercial`, `People`, `Safety`. | Operations |
| Status | Choice | One of the listed values. Values: `Open`, `In progress`, `Planned`, `Resolved`, `Closed`. | Open |
| Severity | Choice | One of the listed values. Values: `Low`, `Medium`, `High`, `Critical`. | High |
| Owner | Text | Person or role. Several: separate with a semicolon, e.g. Yard Ops Manager; AT Lead. | Yard Operations Manager; AT Lead |
| DueDate | Date | Date as YYYY-MM-DD. | 2027-01-29 |
| Mitigation | Note | Text, any length; line breaks allowed inside quotes. | Review block allocation rules with planning. |
| Escalated | Choice | Yes or No. Values: `No`, `Yes`. | Yes |
| RaisedDate | Date | Date as YYYY-MM-DD. | 2026-06-22 |
| LastUpdated | Date | Date as YYYY-MM-DD. | 2026-06-29 |
| Escalated1 | Boolean | True or False. Kept from the original export; keep it in step with Escalated. | True |

## AT Audit Evidence

Key: **EvidenceID** · file: `AT Audit Evidence.csv`

| Column | Type | What to enter | Example |
|---|---|---|---|
| Title | Text | Short name. Optional. | Weekly ops sync |
| EvidenceID (key) | Text | Unique ID, e.g. EVD-002. | EVD-002 |
| RunType | Choice | One of the listed values. Values: `Sync`, `Import`, `Validation`, `Manual`. | Sync |
| RunDateTime | Date | Date as YYYY-MM-DD. | 2026-06-29 |
| RunStatus | Choice | One of the listed values. Values: `Success`, `Partial`, `Failed`. | Success |
| SourceSystem | Text | Text, up to 255 characters. | SharePoint |
| RecordCount | Number | Records processed. 0 with Success is flagged for review. | 14 |
| ErrorCount | Number | Errors found. Above 0 with Success is flagged. | 0 |
| ValidationNotes | Note | Text, any length; line breaks allowed inside quotes. | All rows validated against the source report. |
| PerformedBy | Text | Text, up to 255 characters. | Data Analyst |

## AT BoardPack Runs

Key: **RunID** · file: `AT BoardPack Runs.csv`

| Column | Type | What to enter | Example |
|---|---|---|---|
| Title | Text | Short name. Optional. | Week 26 board pack |
| RunID (key) | Text | Unique ID, e.g. RUN-2026-06-26-001. | RUN-2026-06-29-001 |
| RunDateTime | Date | Date as YYYY-MM-DD. | 2026-06-29 |
| RunStatus | Choice | One of the listed values. Values: `Success`, `Partial`, `Failed`. | Success |
| SnapshotID | Text | Text, up to 255 characters. | SNAP-2026-06-29 |
| OpenDecisionCount | Number | Number only: no commas, units or % sign. Decimals use a point. | 1 |
| OpenBlockerCount | Number | Number only: no commas, units or % sign. Decimals use a point. | 2 |
| ValidationSummary | Note | Text, any length; line breaks allowed inside quotes. | No validation errors. |
| GeneratedBy | Text | Text, up to 255 characters. | Board pack flow |
| EvidenceLink | Text | Full link (https://...) to the evidence. | https://example.sharepoint.com/sites/at/Evidence/RUN-2026-06-29-001 |
| PPTXUrl | Text | Full link (https://...) to the PowerPoint output. | https://example.sharepoint.com/sites/at/BoardPacks/AT-2026-W26.pptx |
| PDFUrl | Text | Full link (https://...) to the PDF output. | https://example.sharepoint.com/sites/at/BoardPacks/AT-2026-W26.pdf |

## AT Top Issues

Key: **IssueID** · file: `AT Top Issues.csv`

| Column | Type | What to enter | Example |
|---|---|---|---|
| Title | Text | Short name. Optional. | AT module crashes |
| IssueID (key) | Text | Unique ID, e.g. ISS-006. | ISS-006 |
| Detail | Note | Text, any length; line breaks allowed inside quotes. | 20 crashes in the week; top-5 issue 8 weeks running. Phase-2 hardware fix planned. |
| WeekLabel | Text | Display name of the week, e.g. Week 26. | Week 26 |
| Occurrences | Number | How many times it happened in the week. | 20 |
| Status | Choice | One of the listed values. Values: `Open`, `In progress`, `Planned`, `Resolved`, `Closed`. | Open |
| RaisedDate | Date | Date as YYYY-MM-DD. | 2026-06-22 |

## AT Roadmap

Key: **Workstream** · file: `AT Roadmap.csv`

| Column | Type | What to enter | Example |
|---|---|---|---|
| Workstream (key) | Text | Unique workstream name. | Berths 4 & 5 |
| StartDate | Date | Date as YYYY-MM-DD. | 2026-04-13 |
| EndDate | Date | Date as YYYY-MM-DD. | 2026-05-04 |
| BarLabel | Text | Short text shown on the timeline bar. | UAT to live |
| Status | Choice | One of the listed values. Values: `Planned`, `In progress`, `Complete`, `At risk`, `Late`. | Complete |

## AT Decisions

Key: **DecisionID** · file: `AT Decisions.csv`

| Column | Type | What to enter | Example |
|---|---|---|---|
| Title | Text | Short name. Optional. | Berth 6 go-live date |
| DecisionID (key) | Text | Unique ID, e.g. AT-D-004. | AT-D-004 |
| Authority | Text | Role or forum that decides. | Programme board |
| Options | Note | One option per line, each as: option &#124; impact. Keep the whole cell in quotes. | Go live 15 June &#124; On plan; less test time ⏎ Go live 29 June &#124; Two more weeks of testing; later benefits |
| RecommendedOption | Text | Must match an option name exactly. | Go live 29 June |
| SelectedOption | Text | Leave blank: the Decisions workflow fills it in. |  |
| Status | Choice | One of the listed values. Values: `Draft`, `Awaiting approval`, `Approved`, `Approved with conditions`, `Declined`, `Further information required`, `Conditions verified`. | Draft |
| Rationale | Note | Leave blank for a new decision: the workflow fills it in. |  |
| ConditionOwner | Text | Leave blank for a new decision. |  |
| ConditionDue | Date | Leave blank for a new decision. Format YYYY-MM-DD. |  |
| ConditionEvidence | Text | Leave blank for a new decision. |  |
| AuditLog | Note | Leave blank: the workflow appends to it. Don't edit existing lines. |  |
| LastUpdated | Date | Date as YYYY-MM-DD. | 2026-06-29 |
