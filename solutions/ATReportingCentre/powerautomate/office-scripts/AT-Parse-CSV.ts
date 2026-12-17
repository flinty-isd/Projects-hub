/**
 * AT Reporting Centre: parse one uploaded CSV for Power Automate flow AT1.
 *
 * Built by tools/build_templates.py from src/office-scripts/AT-Parse-CSV.src.ts and
 * sharepoint/list-schema.json. Don't edit the built copy: paste it into Excel
 * (Automate > New script) as described in DEPLOY-AND-TEST.md.
 *
 * Input: the CSV text, its file name, and the date order to use when a file's dates
 * can't settle it ("DMY" or "MDY"). The workbook is not used.
 * Output: JSON text the flow reads with json(): which list the file is for, and each
 * row's values typed for the SharePoint REST API, keyed by column internal name.
 * Values are never corrected: a value the column can't take is left out of that row
 * and reported.
 */

interface FieldDef { name: string; type: string; choices?: string[] }
interface DatasetDef { id: string; name: string; list: string; key: string; order: string; fields: FieldDef[] }
interface RowOut { key: string; values: { [column: string]: string | number | boolean | null }; problems: string[] }
interface ParseResult {
  ok: boolean; message: string; dataset: string; list: string; key: string; keyColumn: string;
  dateOrder: string; rows: RowOut[]; skipped: number; duplicates: string[];
  headersMissing: string[]; headersIgnored: string[]; problemCount: number
}

const DATASETS: DatasetDef[] = [
  {
    "id": "weekly",
    "name": "Weekly Ops",
    "list": "AT Weekly Ops",
    "key": "WeekKey",
    "order": "WeekStartDate",
    "fields": [
      {
        "name": "WeekLabel",
        "type": "Text"
      },
      {
        "name": "WeekKey",
        "type": "Text"
      },
      {
        "name": "WeekStartDate",
        "type": "Date"
      },
      {
        "name": "WeekEndDate",
        "type": "Date"
      },
      {
        "name": "TotalContainers",
        "type": "Number"
      },
      {
        "name": "AvgMPH",
        "type": "Number"
      },
      {
        "name": "Utilisation",
        "type": "Text"
      },
      {
        "name": "AvgCycle",
        "type": "Number"
      },
      {
        "name": "ShiftTargetContainers",
        "type": "Number"
      },
      {
        "name": "ShiftTargetMPH",
        "type": "Number"
      },
      {
        "name": "ShiftTargetUtilisation",
        "type": "Text"
      },
      {
        "name": "WeekType",
        "type": "Choice",
        "choices": [
          "Current",
          "Previous",
          "Historic"
        ]
      },
      {
        "name": "DataStatus",
        "type": "Choice",
        "choices": [
          "Actual",
          "Forecast",
          "Draft"
        ]
      },
      {
        "name": "LastUpdated",
        "type": "Date"
      }
    ]
  },
  {
    "id": "monthly",
    "name": "Monthly Performance",
    "list": "AT Monthly Performance",
    "key": "MonthKey",
    "order": "MonthKey",
    "fields": [
      {
        "name": "Month",
        "type": "Text"
      },
      {
        "name": "MonthKey",
        "type": "Text"
      },
      {
        "name": "TotalContainers",
        "type": "Number"
      },
      {
        "name": "SingleMoves",
        "type": "Number"
      },
      {
        "name": "TwinMoves",
        "type": "Number"
      },
      {
        "name": "TEU",
        "type": "Number"
      },
      {
        "name": "MIR",
        "type": "Text"
      },
      {
        "name": "AvgCycle",
        "type": "Number"
      },
      {
        "name": "MonthTarget",
        "type": "Number"
      },
      {
        "name": "VarianceToTarget",
        "type": "Number"
      },
      {
        "name": "DataStatus",
        "type": "Choice",
        "choices": [
          "Actual",
          "Forecast",
          "Draft"
        ]
      },
      {
        "name": "LastUpdated",
        "type": "Date"
      }
    ]
  },
  {
    "id": "blockers",
    "name": "Blockers",
    "list": "AT Blockers",
    "key": "BlockerID",
    "order": "RaisedDate",
    "fields": [
      {
        "name": "Title",
        "type": "Text"
      },
      {
        "name": "BlockerID",
        "type": "Text"
      },
      {
        "name": "Description",
        "type": "Note"
      },
      {
        "name": "Impact",
        "type": "Note"
      },
      {
        "name": "Category",
        "type": "Choice",
        "choices": [
          "Operations",
          "Technology",
          "Infrastructure",
          "Commercial",
          "People",
          "Safety"
        ]
      },
      {
        "name": "Status",
        "type": "Choice",
        "choices": [
          "Open",
          "In progress",
          "Planned",
          "Resolved",
          "Closed"
        ]
      },
      {
        "name": "Severity",
        "type": "Choice",
        "choices": [
          "Low",
          "Medium",
          "High",
          "Critical"
        ]
      },
      {
        "name": "Owner",
        "type": "Text"
      },
      {
        "name": "DueDate",
        "type": "Date"
      },
      {
        "name": "Mitigation",
        "type": "Note"
      },
      {
        "name": "Escalated",
        "type": "Choice",
        "choices": [
          "No",
          "Yes"
        ]
      },
      {
        "name": "RaisedDate",
        "type": "Date"
      },
      {
        "name": "LastUpdated",
        "type": "Date"
      },
      {
        "name": "Escalated1",
        "type": "Boolean"
      }
    ]
  },
  {
    "id": "audit",
    "name": "Audit Evidence",
    "list": "AT Audit Evidence",
    "key": "EvidenceID",
    "order": "RunDateTime",
    "fields": [
      {
        "name": "Title",
        "type": "Text"
      },
      {
        "name": "EvidenceID",
        "type": "Text"
      },
      {
        "name": "RunType",
        "type": "Choice",
        "choices": [
          "Sync",
          "Import",
          "Validation",
          "Manual"
        ]
      },
      {
        "name": "RunDateTime",
        "type": "Date"
      },
      {
        "name": "RunStatus",
        "type": "Choice",
        "choices": [
          "Success",
          "Partial",
          "Failed"
        ]
      },
      {
        "name": "SourceSystem",
        "type": "Text"
      },
      {
        "name": "RecordCount",
        "type": "Number"
      },
      {
        "name": "ErrorCount",
        "type": "Number"
      },
      {
        "name": "ValidationNotes",
        "type": "Note"
      },
      {
        "name": "PerformedBy",
        "type": "Text"
      }
    ]
  },
  {
    "id": "boardpack",
    "name": "BoardPack Runs",
    "list": "AT BoardPack Runs",
    "key": "RunID",
    "order": "RunDateTime",
    "fields": [
      {
        "name": "Title",
        "type": "Text"
      },
      {
        "name": "RunID",
        "type": "Text"
      },
      {
        "name": "RunDateTime",
        "type": "Date"
      },
      {
        "name": "RunStatus",
        "type": "Choice",
        "choices": [
          "Success",
          "Partial",
          "Failed"
        ]
      },
      {
        "name": "SnapshotID",
        "type": "Text"
      },
      {
        "name": "OpenDecisionCount",
        "type": "Number"
      },
      {
        "name": "OpenBlockerCount",
        "type": "Number"
      },
      {
        "name": "ValidationSummary",
        "type": "Note"
      },
      {
        "name": "GeneratedBy",
        "type": "Text"
      },
      {
        "name": "EvidenceLink",
        "type": "Text"
      },
      {
        "name": "PPTXUrl",
        "type": "Text"
      },
      {
        "name": "PDFUrl",
        "type": "Text"
      }
    ]
  },
  {
    "id": "issues",
    "name": "Top Issues",
    "list": "AT Top Issues",
    "key": "IssueID",
    "order": "RaisedDate",
    "fields": [
      {
        "name": "Title",
        "type": "Text"
      },
      {
        "name": "IssueID",
        "type": "Text"
      },
      {
        "name": "Detail",
        "type": "Note"
      },
      {
        "name": "WeekLabel",
        "type": "Text"
      },
      {
        "name": "Occurrences",
        "type": "Number"
      },
      {
        "name": "Status",
        "type": "Choice",
        "choices": [
          "Open",
          "In progress",
          "Planned",
          "Resolved",
          "Closed"
        ]
      },
      {
        "name": "RaisedDate",
        "type": "Date"
      }
    ]
  },
  {
    "id": "roadmap",
    "name": "Roadmap",
    "list": "AT Roadmap",
    "key": "Workstream",
    "order": "StartDate",
    "fields": [
      {
        "name": "Workstream",
        "type": "Text"
      },
      {
        "name": "StartDate",
        "type": "Date"
      },
      {
        "name": "EndDate",
        "type": "Date"
      },
      {
        "name": "BarLabel",
        "type": "Text"
      },
      {
        "name": "Status",
        "type": "Choice",
        "choices": [
          "Planned",
          "In progress",
          "Complete",
          "At risk",
          "Late"
        ]
      }
    ]
  },
  {
    "id": "decisions",
    "name": "Decisions",
    "list": "AT Decisions",
    "key": "DecisionID",
    "order": "LastUpdated",
    "fields": [
      {
        "name": "Title",
        "type": "Text"
      },
      {
        "name": "DecisionID",
        "type": "Text"
      },
      {
        "name": "Authority",
        "type": "Text"
      },
      {
        "name": "Options",
        "type": "Note"
      },
      {
        "name": "RecommendedOption",
        "type": "Text"
      },
      {
        "name": "SelectedOption",
        "type": "Text"
      },
      {
        "name": "Status",
        "type": "Choice",
        "choices": [
          "Draft",
          "Awaiting approval",
          "Approved",
          "Approved with conditions",
          "Declined",
          "Further information required",
          "Conditions verified"
        ]
      },
      {
        "name": "Rationale",
        "type": "Note"
      },
      {
        "name": "ConditionOwner",
        "type": "Text"
      },
      {
        "name": "ConditionDue",
        "type": "Date"
      },
      {
        "name": "ConditionEvidence",
        "type": "Text"
      },
      {
        "name": "AuditLog",
        "type": "Note"
      },
      {
        "name": "LastUpdated",
        "type": "Date"
      }
    ]
  }
];

function main(workbook: ExcelScript.Workbook, csv: string, fileName: string, dateOrder: string): string {
  return JSON.stringify(parseAtCsv(csv, fileName, dateOrder));
}

function norm(s: string): string {
  return String(s || "").replace(/_x0020_/gi, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function internalName(field: string): string {
  return field === "Title" ? "Title" : field.replace(/[^A-Za-z0-9]/g, "");
}

/** RFC 4180, with BOM removal, quoted line breaks and comma / semicolon / tab detection. */
function parseCsvText(text: string): string[][] {
  text = String(text || "").replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0] || "";
  const count = (ch: string): number => {
    let n = 0; let q = false;
    for (const c of first) { if (c === '"') { q = !q; } else if (!q && c === ch) { n++; } }
    return n;
  };
  const c1 = count(","); const c2 = count(";"); const c3 = count("\t");
  const delim = c2 > c1 && c2 >= c3 ? ";" : c3 > c1 ? "\t" : ",";
  const out: string[][] = []; let row: string[] = []; let f = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else { q = false; } } else { f += c; }
      continue;
    }
    if (c === '"') { q = true; }
    else if (c === delim) { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f.replace(/\r$/, "")); out.push(row); row = []; f = ""; }
    else { f += c; }
  }
  if (f !== "" || row.length) { row.push(f.replace(/\r$/, "")); out.push(row); }
  return out.filter((r: string[]) => r.some((v: string) => v !== "")).map((r: string[]) => r.map((v: string) => v.replace(/\r\n/g, "\n")));
}

function detect(headers: string[], fileName: string): DatasetDef | null {
  const hs = headers.map(norm);
  const base = norm(String(fileName || "").replace(/\.csv$/i, "").replace(/\s*\(\d+\)$/, "").replace(/\s+\d+$/, ""));
  let best: DatasetDef | null = null; let score = 0;
  for (const d of DATASETS) {
    let s = d.fields.filter((f: FieldDef) => hs.indexOf(norm(f.name)) >= 0).length / d.fields.length;
    if (norm(d.list) === base || norm(d.name) === base) { s += 0.5; }
    if (hs.indexOf(norm(d.key)) < 0) { s -= 1; }
    if (s > score) { score = s; best = d; }
  }
  return score >= 0.6 ? best : null;
}

function pad(n: number): string { return n < 10 ? "0" + n : String(n); }

/** Returns YYYY-MM-DD, or "" when the text is not a date. */
function isoDate(s: string, order: string): string {
  const t = String(s || "").trim();
  let y = 0; let mo = 0; let d = 0;
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else {
    m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
    if (!m) { return ""; }
    const a = +m[1]; const b = +m[2]; y = +m[3]; if (y < 100) { y += 2000; }
    if (a > 12) { d = a; mo = b; } else if (b > 12) { mo = a; d = b; } else if (order === "MDY") { mo = a; d = b; } else { d = a; mo = b; }
  }
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (isNaN(dt.getTime()) || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) { return ""; }
  return `${y}-${pad(mo)}-${pad(d)}`;
}

function fileDateOrder(d: DatasetDef, rows: { [k: string]: string }[]): string {
  const votes: string[] = [];
  for (const r of rows) {
    for (const f of d.fields) {
      if (f.type !== "Date") { continue; }
      const m = String(r[f.name] || "").trim().match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-]\d{2,4}/);
      if (m && +m[1] > 12 && votes.indexOf("DMY") < 0) { votes.push("DMY"); }
      if (m && +m[2] > 12 && votes.indexOf("MDY") < 0) { votes.push("MDY"); }
    }
  }
  return votes.length === 1 ? votes[0] : votes.length > 1 ? "MIXED" : "";
}

function parseAtCsv(csv: string, fileName: string, dateOrder: string): ParseResult {
  const res: ParseResult = {
    ok: false, message: "", dataset: "", list: "", key: "", keyColumn: "", dateOrder: "",
    rows: [], skipped: 0, duplicates: [], headersMissing: [], headersIgnored: [], problemCount: 0
  };
  const table = parseCsvText(csv);
  if (!table.length) { res.message = `${fileName} is empty.`; return res; }
  const headers = table[0].map((h: string) => h.trim());
  const d = detect(headers, fileName);
  if (!d) {
    res.message = `${fileName}: the columns (${headers.join(", ")}) don't match any AT list. Start from a template in the CSV templates.`;
    return res;
  }
  res.dataset = d.id; res.list = d.list; res.key = d.key; res.keyColumn = internalName(d.key);
  const colOf: { [header: number]: string } = {};
  const used: string[] = [];
  headers.forEach((h: string, i: number) => {
    const f = d.fields.find((x: FieldDef) => norm(x.name) === norm(h));
    if (f && used.indexOf(f.name) < 0) { colOf[i] = f.name; used.push(f.name); } else { res.headersIgnored.push(h); }
  });
  res.headersMissing = d.fields.filter((f: FieldDef) => used.indexOf(f.name) < 0).map((f: FieldDef) => f.name);
  const raw = table.slice(1).map((r: string[]) => {
    const o: { [k: string]: string } = {};
    for (const i of Object.keys(colOf)) { o[colOf[+i]] = r[+i] === undefined ? "" : r[+i]; }
    return o;
  });
  const detected = fileDateOrder(d, raw);
  if (detected === "MIXED") {
    res.message = `${fileName} has both day-first and month-first dates. Fix them so every date reads the same way (best: YYYY-MM-DD), then upload again.`;
    return res;
  }
  const order = detected || (dateOrder === "MDY" ? "MDY" : "DMY");
  res.dateOrder = detected ? `${order} (from the file)` : `${order} (default)`;
  const hasTitle = d.fields.some((f: FieldDef) => f.name === "Title");
  const seen: string[] = [];
  for (const r of raw) {
    const key = String(r[d.key] || "").trim();
    if (!key) { res.skipped++; continue; }
    if (seen.indexOf(key) >= 0) { if (res.duplicates.indexOf(key) < 0) { res.duplicates.push(key); } continue; }
    seen.push(key);
    const row: RowOut = { key, values: {}, problems: [] };
    for (const f of d.fields) {
      if (used.indexOf(f.name) < 0) { continue; }
      const col = internalName(f.name);
      const v = String(r[f.name] === undefined ? "" : r[f.name]);
      const t = v.trim();
      if (f.type === "Number") {
        if (!t) { row.values[col] = null; continue; }
        const n = Number(t.replace(/[,\s]/g, ""));
        if (isNaN(n) || /%/.test(t)) { row.problems.push(`${f.name} "${t}" is not a number`); } else { row.values[col] = n; }
      } else if (f.type === "Date") {
        if (!t) { row.values[col] = null; continue; }
        const iso = isoDate(t, order);
        if (iso) { row.values[col] = `${iso}T12:00:00Z`; } else { row.problems.push(`${f.name} "${t}" is not a date`); }
      } else if (f.type === "Boolean") {
        if (/^(true|yes|y|1)$/i.test(t)) { row.values[col] = true; }
        else if (!t || /^(false|no|n|0)$/i.test(t)) { row.values[col] = false; }
        else { row.problems.push(`${f.name} "${t}" is not True or False`); }
      } else if (f.type === "Text" && v.length > 255) {
        row.problems.push(`${f.name} is ${v.length} characters; the column takes 255`);
      } else {
        row.values[col] = f.type === "Note" ? v : t;
      }
    }
    if (!hasTitle) { row.values.Title = key; }
    res.problemCount += row.problems.length;
    res.rows.push(row);
  }
  res.ok = true;
  res.message = `${fileName}: ${res.rows.length} row(s) for ${d.list}` +
    (res.skipped ? `, ${res.skipped} without ${d.key} skipped` : "") +
    (res.duplicates.length ? `, repeated ${d.key} ${res.duplicates.join(", ")} (first row used)` : "") +
    (res.problemCount ? `, ${res.problemCount} value(s) that can't be written` : "") + ".";
  return res;
}
