#!/usr/bin/env python3
"""Write, normalise, check and summarise the AT Reporting Centre upload CSVs.

The column definitions come from ../references/schema.json (a copy of the
solution's sharepoint/list-schema.json), so the files match the SharePoint
lists, the upload templates and the dashboard exactly.

Commands
  write DATA.json OUT_DIR       rows extracted from any source -> one CSV per list
  normalise IN_DIR OUT_DIR      existing CSVs (SharePoint exports, Excel saves) -> template format
  validate DIR                  the same checks the dashboard runs, as a Markdown report
  summary DIR                   headline figures as Markdown, for a weekly update

Options
  --date-order MDY|DMY          how to read ambiguous dates like 06/07/2026 (default DMY: UK)
  --today YYYY-MM-DD            date used for overdue checks (default: today)
  --strict                      validate: exit 1 if any High finding

DATA.json is an object keyed by dataset id, list title or dataset name, each a
list of rows keyed by column name, for example
  {"weekly": [{"WeekLabel": "Week 27", "WeekKey": "2026-W27", ...}],
   "AT Blockers": [{"BlockerID": "BLK-004", ...}]}
Unknown keys or columns are refused rather than dropped. Missing columns are
written blank.

Formatting is the only thing changed: dates become YYYY-MM-DD, numbers lose
thousands separators, True/False is spelled out. Values are never corrected;
the checks report problems for a person to fix at source.
"""
import argparse
import csv
import hashlib
import io
import json
import re
import sys
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCHEMA = json.loads((HERE.parent / "references" / "schema.json").read_text(encoding="utf-8"))
DATASETS = SCHEMA["datasets"]
BY_ID = {d["id"]: d for d in DATASETS}
CLOSED = {"resolved", "closed", "complete", "completed", "done", "cancelled", "canceled"}


# ---------------------------------------------------------------- values
def norm(s):
    return re.sub(r"[^a-z0-9]", "", str(s or "").replace("_x0020_", "").lower())


def blank(v):
    return v is None or str(v).strip() == ""


def num(v):
    if blank(v):
        return None
    try:
        return float(re.sub(r"[,%\s£$€]", "", str(v)))
    except ValueError:
        return None


def parse_date(s, order="DMY"):
    if blank(s):
        return None
    if isinstance(s, date):
        return s
    s = str(s).strip()
    try:
        m = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", s)
        if m:
            return date(int(m[1]), int(m[2]), int(m[3]))
        m = re.match(r"^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})", s)
        if m:
            a, b, y = int(m[1]), int(m[2]), int(m[3])
            if y < 100:
                y += 2000
            if a > 12:
                d, mo = a, b
            elif b > 12:
                mo, d = a, b
            elif order == "DMY":
                d, mo = a, b
            else:
                mo, d = a, b
            return date(y, mo, d)
    except ValueError:
        return None
    return None


def fmt_number(v):
    n = num(v)
    if n is None or "%" in str(v):
        return str(v)
    return str(int(n)) if n == int(n) and abs(n) < 1e15 else repr(n)


def format_value(field, v, order):
    """Template formatting only. Unreadable values are kept as given (and reported)."""
    if v is None:
        return ""
    if isinstance(v, bool):
        v = "True" if v else "False"
    s = str(v).strip() if field["type"] != "Note" else str(v).replace("\r\n", "\n").strip()
    if s == "":
        return ""
    t = field["type"]
    if t == "Date":
        d = parse_date(s, order)
        return d.isoformat() if d else s
    if t == "Number":
        return fmt_number(s)
    if t == "Boolean":
        low = s.lower()
        return "True" if low in ("true", "yes", "y", "1") else "False" if low in ("false", "no", "n", "0") else s
    return s


# ---------------------------------------------------------------- files
def csv_text(headers, rows):
    buf = io.StringIO()
    w = csv.writer(buf, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    w.writerow(headers)
    for r in rows:
        w.writerow([r.get(h, "") for h in headers])
    return "\ufeff" + buf.getvalue()


def read_csv(path):
    raw = Path(path).read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252")
    first = text.split("\n", 1)[0]

    def count(ch):
        n, q = 0, False
        for c in first:
            if c == '"':
                q = not q
            elif not q and c == ch:
                n += 1
        return n

    c1, c2, c3 = count(","), count(";"), count("\t")
    delim = ";" if c2 > c1 and c2 >= c3 else "\t" if c3 > c1 else ","
    rows = [r for r in csv.reader(io.StringIO(text, newline=""), delimiter=delim) if any(x != "" for x in r)]
    return raw, rows


def detect(headers, fname):
    hs = {norm(h) for h in headers}
    base = norm(re.sub(r"\s+\d+$", "", re.sub(r"\s*\(\d+\)$", "", re.sub(r"\.csv$", "", fname, flags=re.I))))
    best, score = None, 0
    for d in DATASETS:
        s = sum(norm(f["name"]) in hs for f in d["fields"]) / len(d["fields"])
        if norm(d["list"]) == base or norm(d["name"]) == base:
            s += 0.5
        if norm(d["key"]) not in hs:
            s -= 1
        if s > score:
            best, score = d, s
    return best if score >= 0.6 else None


def load_dir(folder):
    """Returns ({dataset id: {'file','rows','missing','extra'}}, notes)."""
    out, notes, seen = {}, [], {}
    files = sorted(Path(folder).glob("*.csv"), key=lambda p: (bool(re.search(r"(\s\d+|\s?\(\d+\))\.csv$", p.name)), p.name))
    for p in files:
        raw, rows = read_csv(p)
        h = hashlib.sha256(raw.lstrip(b"\xef\xbb\xbf")).hexdigest()
        if h in seen:
            notes.append(("Info", "Source files", "Duplicate export", f"{p.name} is identical to {seen[h]}; ignored."))
            continue
        seen[h] = p.name
        if not rows:
            notes.append(("Medium", "Source files", "Empty file", f"{p.name} has no header row."))
            continue
        headers = [x.strip() for x in rows[0]]
        d = detect(headers, p.name)
        if not d:
            notes.append(("Medium", "Source files", "Unrecognised CSV", f"{p.name}: columns {', '.join(headers)} don't match an AT list."))
            continue
        mapping = {}
        for i, hd in enumerate(headers):
            f = next((f for f in d["fields"] if norm(f["name"]) == norm(hd)), None)
            if f and f["name"] not in mapping.values():
                mapping[i] = f["name"]
        recs = []
        for r in rows[1:]:
            rec = {f["name"]: "" for f in d["fields"]}
            for i, name in mapping.items():
                rec[name] = r[i] if i < len(r) else ""
            recs.append(rec)
        if d["id"] in out:
            notes.append(("Medium", d["name"], "Two files for one list", f"{out[d['id']]['file']} and {p.name} both hold {d['name']}; {p.name} was used."))
        # Date order for this file, from dates that can only be read one way (e.g. 15/06 or 06/15).
        votes = set()
        for rec in recs:
            for f in d["fields"]:
                m = re.match(r"^(\d{1,2})[/.\-](\d{1,2})[/.\-]\d{2,4}", str(rec[f["name"]]).strip()) if f["type"] == "Date" else None
                if m and int(m[1]) > 12:
                    votes.add("DMY")
                elif m and int(m[2]) > 12:
                    votes.add("MDY")
        if len(votes) > 1:
            notes.append(("High", d["name"], "Mixed date formats", f"{p.name} has both day-first and month-first dates; fix them at source."))
        order = votes.pop() if len(votes) == 1 else None
        if order:  # certain for this file: read its dates now, so later steps can't misread them
            for rec in recs:
                for f in d["fields"]:
                    if f["type"] == "Date" and (dt := parse_date(rec[f["name"]], order)):
                        rec[f["name"]] = dt.isoformat()
        out[d["id"]] = {
            "file": p.name, "rows": recs, "order": order,
            "missing": [f["name"] for f in d["fields"] if f["name"] not in mapping.values()],
            "extra": [hd for i, hd in enumerate(headers) if i not in mapping],
        }
    return out, notes


def write_dataset(d, rows, out_dir, order):
    rows = [{f["name"]: format_value(f, r.get(f["name"]), order) for f in d["fields"]} for r in rows]
    path = Path(out_dir) / f"{d['list']}.csv"
    path.write_bytes(csv_text([f["name"] for f in d["fields"]], rows).encode("utf-8"))
    return path, rows


def resolve(key):
    k = norm(key)
    for d in DATASETS:
        if k in (norm(d["id"]), norm(d["list"]), norm(d["name"])):
            return d
    return None


# ---------------------------------------------------------------- checks
def keyed(d, rows):
    return [r for r in rows if not blank(r.get(d["key"]))]


def findings(data, order="DMY", today=None, notes=()):
    """data: {dataset id: {'rows': [...], 'missing': [...], 'extra': [...]}}"""
    today = today or date.today()
    out = list(notes)
    add = lambda sev, ds, title, detail: out.append((sev, ds, title, detail))
    for d in DATASETS:
        if d["id"] not in data:
            continue
        ds, name = data[d["id"]], d["name"]
        rows, k = ds["rows"], keyed(d, ds["rows"])
        if ds.get("missing"):
            add("Medium", name, "Missing columns", f"Not in the file (left blank): {', '.join(ds['missing'])}.")
        if ds.get("extra"):
            add("Info", name, "Extra columns", f"Ignored: {', '.join(ds['extra'])}.")
        if len(rows) > len(k):
            add("Info", name, "Blank-key rows", f"{len(rows) - len(k)} row(s) have no {d['key']}; they won't be copied into the list.")
        counts = {}
        for r in k:
            counts[r[d["key"]].strip()] = counts.get(r[d["key"]].strip(), 0) + 1
        dups = [x for x, n in counts.items() if n > 1]
        if dups:
            add("High", name, "Duplicate keys", f"{d['key']} repeated: {', '.join(dups)}. On upload the last one wins.")
        for f in d["fields"]:
            for r in k:
                v = r.get(f["name"], "")
                if blank(v):
                    continue
                if f["type"] == "Number" and num(v) is None:
                    add("High", name, "Not a number", f"{r[d['key']]}: {f['name']} = \"{v}\". Upload would fail for this column.")
                elif f["type"] == "Date" and not parse_date(v, order):
                    add("High", name, "Not a date", f"{r[d['key']]}: {f['name']} = \"{v}\".")
                elif f["type"] == "Choice" and v not in f["choices"]:
                    add("Info", name, "Unlisted value", f"{r[d['key']]}: {f['name']} = \"{v}\" (listed: {', '.join(f['choices'])}). Accepted, but check it.")
                elif f["type"] == "Text" and len(v) > 255:
                    add("High", name, "Text too long", f"{r[d['key']]}: {f['name']} is {len(v)} characters; the list column takes 255.")
                elif f["type"] == "Boolean" and v not in ("True", "False"):
                    add("Medium", name, "Not True/False", f"{r[d['key']]}: {f['name']} = \"{v}\".")
        if d["id"] in ("weekly", "monthly") and len(k) < 2:
            add("Info", name, "History", f"Only {len(k)} keyed record(s); no trend yet.")

    def rows_of(i):
        return keyed(BY_ID[i], data[i]["rows"]) if i in data else []

    def pct(i, cols):
        for r in rows_of(i):
            for c in cols:
                n = num(r.get(c))
                if n is not None and "%" in str(r.get(c)) and n > 100:
                    add("High", BY_ID[i]["name"], "Percentage over 100%", f"{r[BY_ID[i]['key']]}: {c} = {r[c]}. Verify the scaling.")

    pct("weekly", ["Utilisation", "ShiftTargetUtilisation"])
    pct("monthly", ["MIR"])
    for r in rows_of("weekly"):
        s, e = parse_date(r["WeekStartDate"], order), parse_date(r["WeekEndDate"], order)
        if s and e and e < s:
            add("Medium", "Weekly Ops", "Week dates", f"{r['WeekKey']}: WeekEndDate is before WeekStartDate.")
        if not re.match(r"^\d{4}-W\d{2}$", r["WeekKey"].strip()):
            add("Info", "Weekly Ops", "Key format", f"WeekKey \"{r['WeekKey']}\" isn't YYYY-Www.")
    for r in rows_of("monthly"):
        t, g, v = num(r["TotalContainers"]), num(r["MonthTarget"]), num(r["VarianceToTarget"])
        if None not in (t, g, v) and v not in (t - g, g - t):
            add("Medium", "Monthly Performance", "Variance to target", f"{r['MonthKey']}: target {r['MonthTarget']}, containers {r['TotalContainers']}, variance {r['VarianceToTarget']}; expected {t - g:g}.")
        if not re.match(r"^\d{4}-\d{2}$", r["MonthKey"].strip()):
            add("Info", "Monthly Performance", "Key format", f"MonthKey \"{r['MonthKey']}\" isn't YYYY-MM.")
    bl = BY_ID["blockers"]
    st = [c.lower() for c in next(f for f in bl["fields"] if f["name"] == "Status")["choices"]]
    ca = [c.lower() for c in next(f for f in bl["fields"] if f["name"] == "Category")["choices"]]
    for r in rows_of("blockers"):
        i, open_ = r["BlockerID"], r["Status"].strip().lower() not in CLOSED
        if r["Category"].lower() in st or r["Status"].lower() in ca:
            add("High", "Blockers", "Category and status look swapped", f"{i}: Category = {r['Category'] or '(blank)'}, Status = {r['Status'] or '(blank)'}.")
        if open_ and (blank(r["Owner"]) or blank(r["DueDate"])):
            add("High", "Blockers", "Missing accountability", f"{i} has no {' or '.join(x for x in ('Owner', 'DueDate') if blank(r[x]))}.")
        due = parse_date(r["DueDate"], order)
        if open_ and due and due < today:
            add("High", "Blockers", "Overdue", f"{i} was due {due.isoformat()} and is not resolved.")
        zero = [c for c in ("Description", "Impact", "Mitigation") if r[c].strip() == "0"]
        if zero:
            add("Medium", "Blockers", "Placeholder text", f"{i}: {', '.join(zero)} recorded as 0.")
        e1, e2 = r["Escalated"].lower(), r["Escalated1"].lower()
        if e1 and e2 and (e1 == "yes") != (e2 == "true"):
            add("Info", "Blockers", "Escalation flags disagree", f"{i}: Escalated = {r['Escalated']}, Escalated1 = {r['Escalated1']}.")
    for r in rows_of("audit"):
        ok = r["RunStatus"].lower() == "success"
        if ok and num(r["RecordCount"]) == 0:
            add("Medium", "Audit Evidence", "Success with no records", f"{r['EvidenceID']}: Success with RecordCount = 0.")
        if ok and (num(r["ErrorCount"]) or 0) > 0:
            add("High", "Audit Evidence", "Success with errors", f"{r['EvidenceID']}: Success but ErrorCount = {r['ErrorCount']}.")
    url = lambda v: bool(re.match(r"^https?://", str(v).strip(), re.I))
    for r in rows_of("boardpack"):
        if r["RunStatus"].lower() == "success" and not url(r["PPTXUrl"]) and not url(r["PDFUrl"]):
            add("High", "BoardPack Runs", "Output not evidenced", f"{r['RunID']}: Success but PPTXUrl and PDFUrl are blank.")
        if not blank(r["EvidenceLink"]) and not url(r["EvidenceLink"]):
            add("Medium", "BoardPack Runs", "Evidence link", f"{r['RunID']}: EvidenceLink = \"{r['EvidenceLink']}\" is not a link.")
    for r in rows_of("roadmap"):
        s, e = parse_date(r["StartDate"], order), parse_date(r["EndDate"], order)
        if s and e and e < s:
            add("Medium", "Roadmap", "Dates", f"{r['Workstream']}: EndDate is before StartDate.")
        if e and e < today and r["Status"].strip().lower() not in CLOSED:
            add("Medium", "Roadmap", "Past end date", f"{r['Workstream']} ended {e.isoformat()}; status is {r['Status'] or '(blank)'}.")
    for r in rows_of("decisions"):
        opts = [l.split("|")[0].strip() for l in r["Options"].splitlines() if l.strip()]
        if r["RecommendedOption"] and r["RecommendedOption"] not in opts:
            add("Medium", "Decisions", "Recommended option", f"{r['DecisionID']}: \"{r['RecommendedOption']}\" isn't one of its options.")
        if r["Status"] == "Approved with conditions" and (blank(r["ConditionOwner"]) or blank(r["ConditionDue"])):
            add("High", "Decisions", "Condition not owned", f"{r['DecisionID']}: approved with conditions but no condition owner or due date.")
    rank = {"High": 0, "Medium": 1, "Info": 2}
    return sorted(out, key=lambda f: rank[f[0]])


def report(found, title="AT CSV check"):
    n = {s: sum(f[0] == s for f in found) for s in ("High", "Medium", "Info")}
    lines = [f"# {title}", "", f"**{n['High']} high · {n['Medium']} medium · {n['Info']} info**", ""]
    if not found:
        lines.append("No findings. Ready to upload.")
    for sev in ("High", "Medium", "Info"):
        items = [f for f in found if f[0] == sev]
        if items:
            lines += [f"## {sev}", ""] + [f"- **{ds} · {t}:** {d}" for _, ds, t, d in items] + [""]
    return "\n".join(lines)


# ---------------------------------------------------------------- summary
def latest(d, rows, order):
    k = keyed(d, rows)
    if not k:
        return None
    f = d.get("order") or d["key"]
    ftype = next((x["type"] for x in d["fields"] if x["name"] == f), "Text")
    key = (lambda r: parse_date(r[f], order) or date.min) if ftype == "Date" else (lambda r: str(r[f]))
    return sorted(k, key=key)[-1]


def summary(data, order="DMY", today=None):
    today = today or date.today()
    L = ["# AT weekly update", ""]
    if "weekly" in data and (w := latest(BY_ID["weekly"], data["weekly"]["rows"], order)):
        L += [f"**{w['WeekLabel'] or w['WeekKey']}** ({w['WeekStartDate']} to {w['WeekEndDate']}, {w['DataStatus'] or 'status not given'})", "",
              f"- Containers: {w['TotalContainers'] or '—'} (target {w['ShiftTargetContainers'] or '—'})",
              f"- Avg AT MPH: {w['AvgMPH'] or '—'} (target {w['ShiftTargetMPH'] or '—'})",
              f"- Utilisation: {w['Utilisation'] or '—'} (target {w['ShiftTargetUtilisation'] or '—'})",
              f"- Average cycle: {w['AvgCycle'] or '—'}", ""]
    if "monthly" in data and (m := latest(BY_ID["monthly"], data["monthly"]["rows"], order)):
        L += [f"**{m['Month'] or m['MonthKey']}**: {m['TotalContainers'] or '—'} containers against a target of {m['MonthTarget'] or '—'} "
              f"(variance {m['VarianceToTarget'] or '—'}), TEU {m['TEU'] or '—'}, MIR {m['MIR'] or '—'}.", ""]
    if "blockers" in data:
        k = keyed(BY_ID["blockers"], data["blockers"]["rows"])
        open_ = [r for r in k if r["Status"].strip().lower() not in CLOSED]
        L += [f"**Blockers:** {len(open_)} open of {len(k)}."] + [
            f"- {r['BlockerID']} {r['Title'] or r['Description'][:60]} · {r['Severity'] or 'no severity'} · owner {r['Owner'] or 'NOT SET'} · due {r['DueDate'] or 'NOT SET'}"
            for r in sorted(open_, key=lambda r: ["critical", "high", "medium", "low"].index(r["Severity"].lower()) if r["Severity"].lower() in ("critical", "high", "medium", "low") else 9)] + [""]
    if "issues" in data:
        k = [r for r in keyed(BY_ID["issues"], data["issues"]["rows"]) if r["Status"].strip().lower() not in CLOSED]
        if k:
            L += ["**Top issues:**"] + [f"- {r['Title'] or r['IssueID']}: {r['Detail']}" for r in k[:5]] + [""]
    if "decisions" in data:
        k = keyed(BY_ID["decisions"], data["decisions"]["rows"])
        aw = [r for r in k if r["Status"] == "Awaiting approval"]
        if aw:
            L += [f"**Decisions awaiting approval:** " + "; ".join(f"{r['DecisionID']} {r['Title']} ({r['Authority']})" for r in aw), ""]
    high = [f for f in findings(data, order, today) if f[0] == "High"]
    L += [f"**Data quality:** {len(high)} high finding(s)." + ("" if not high else " " + "; ".join(f"{d}" for _, _, _, d in high[:5]))]
    return "\n".join(L)


# ---------------------------------------------------------------- CLI
def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["write", "normalise", "validate", "summary"])
    ap.add_argument("paths", nargs="+")
    ap.add_argument("--date-order", choices=["MDY", "DMY"], default="DMY")
    ap.add_argument("--today")
    ap.add_argument("--strict", action="store_true")
    a = ap.parse_args(argv)
    today = date.fromisoformat(a.today) if a.today else date.today()

    if a.command == "write":
        payload = json.loads(Path(a.paths[0]).read_text(encoding="utf-8"))
        out_dir = Path(a.paths[1]); out_dir.mkdir(parents=True, exist_ok=True)
        data, errors = {}, []
        for key, rows in payload.items():
            d = resolve(key)
            if not d:
                errors.append(f"Unknown dataset '{key}'. Use one of: {', '.join(x['id'] for x in DATASETS)}.")
                continue
            names = {f["name"] for f in d["fields"]}
            for i, r in enumerate(rows):
                bad = [c for c in r if c not in names]
                if bad:
                    errors.append(f"{d['list']} row {i + 1}: unknown column(s) {', '.join(bad)}. Columns: {', '.join(f['name'] for f in d['fields'])}.")
        if errors:
            print("\n".join(errors), file=sys.stderr)
            return 2
        for key, rows in payload.items():
            d = resolve(key)
            path, written = write_dataset(d, rows, out_dir, a.date_order)
            data[d["id"]] = {"rows": written}
            print(f"wrote {path} ({len(written)} rows)")
        print()
        print(report(findings(data, "DMY", today)))
        return 0

    if a.command == "normalise":
        out_dir = Path(a.paths[1]); out_dir.mkdir(parents=True, exist_ok=True)
        data, notes = load_dir(a.paths[0])
        for i, ds in data.items():
            order = ds["order"] or a.date_order
            path, written = write_dataset(BY_ID[i], ds["rows"], out_dir, order)
            ds["rows"] = written
            how = f"dates read as {order}" + ("" if ds["order"] else " (from --date-order: no unambiguous dates in the file)")
            print(f"{ds['file']} -> {path} ({len(written)} rows; {how})")
        print()
        print(report(findings(data, "DMY", today, notes)))
        return 0

    data, notes = load_dir(a.paths[0])
    if a.command == "validate":
        found = findings(data, a.date_order, today, notes)
        print(report(found))
        return 1 if a.strict and any(f[0] == "High" for f in found) else 0
    print(summary(data, a.date_order, today))
    return 0


if __name__ == "__main__":
    sys.exit(main())
