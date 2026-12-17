"""Tests for skills/at-reporting/scripts/at_csv.py.   python -m pytest tests/test_at_csv.py"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "skills" / "at-reporting" / "scripts" / "at_csv.py"
TODAY = "2026-12-17"


def run(*args):
    return subprocess.run([sys.executable, str(SCRIPT), *map(str, args), "--today", TODAY], capture_output=True, text=True)


def test_original_exports_give_the_dashboard_findings():
    out = run("validate", ROOT / "samples").stdout
    for text in ["ShiftTargetUtilisation = 8,500%", "expected -40", "Category and status look swapped",
                 "BLK-001 has no Owner or DueDate", "Success with RecordCount = 0", "PPTXUrl and PDFUrl are blank",
                 "AT Blockers 1.csv is identical to AT Blockers.csv", "no trend yet"]:
        assert text in out, text


def test_examples_are_clean():
    out = run("validate", ROOT / "templates" / "examples").stdout
    assert "**0 high · 0 medium · 0 info**" in out


def test_write_formats_without_changing_values(tmp_path):
    data = {"weekly": [{"WeekLabel": "Week 28", "WeekKey": "2026-W28", "WeekStartDate": "06/07/2026", "WeekEndDate": "12/07/2026",
                        "TotalContainers": "6,512", "Utilisation": "81%", "ShiftTargetUtilisation": "85%"}],
            "AT Blockers": [{"BlockerID": "BLK-010", "Title": "Test", "Status": "Open", "Severity": "High",
                             "Owner": "A; B", "DueDate": "2027-02-01", "Escalated": "Yes", "Escalated1": True}]}
    (tmp_path / "d.json").write_text(json.dumps(data))
    r = run("write", tmp_path / "d.json", tmp_path / "out")
    assert r.returncode == 0, r.stderr
    weekly = (tmp_path / "out" / "AT Weekly Ops.csv").read_bytes().decode("utf-8")
    assert weekly.startswith("\ufeff\"WeekLabel\"")
    assert '"2026-07-06","2026-07-12","6512"' in weekly  # UK dates by default, comma removed
    assert '"81%"' in weekly
    blockers = (tmp_path / "out" / "AT Blockers.csv").read_text(encoding="utf-8-sig")
    assert blockers.rstrip().endswith('"True"')
    assert "0 high" in r.stdout


def test_write_refuses_unknown_columns(tmp_path):
    (tmp_path / "d.json").write_text(json.dumps({"weekly": [{"WeekKey": "2026-W28", "Moves": "1"}]}))
    r = run("write", tmp_path / "d.json", tmp_path / "out")
    assert r.returncode == 2 and "unknown column(s) Moves" in r.stderr
    assert not (tmp_path / "out" / "AT Weekly Ops.csv").exists()


def test_normalise_detects_date_order_per_file(tmp_path):
    src = tmp_path / "in"; src.mkdir()
    (src / "us.csv").write_text('"Workstream","StartDate","EndDate","BarLabel","Status"\n"A","6/2/2026","6/15/2026","","Planned"\n', encoding="utf-8")
    (src / "AT Top Issues.csv").write_text("Title;IssueID;Detail;WeekLabel;Occurrences;Status;RaisedDate\nX;ISS-9;d;Week 1;1,200;Open;13/02/2026\n", encoding="utf-8")
    r = run("normalise", src, tmp_path / "out")
    assert r.returncode == 0, r.stderr
    road = (tmp_path / "out" / "AT Roadmap.csv").read_text(encoding="utf-8-sig")
    assert '"2026-06-02","2026-06-15"' in road  # month-first, settled by 6/15
    iss = (tmp_path / "out" / "AT Top Issues.csv").read_text(encoding="utf-8-sig")
    assert '"1200"' in iss and '"2026-02-13"' in iss  # semicolons, day-first


def test_problems_are_reported_not_fixed(tmp_path):
    data = {"monthly": [{"Month": "May 2026", "MonthKey": "2026-05", "TotalContainers": "100", "MonthTarget": "40",
                         "VarianceToTarget": "0", "MIR": "150%"}],
            "blockers": [{"BlockerID": "BLK-1", "Status": "Open"}, {"BlockerID": "BLK-1", "Status": "Open", "DueDate": "2020-01-01", "Owner": "X"}]}
    (tmp_path / "d.json").write_text(json.dumps(data))
    r = run("write", tmp_path / "d.json", tmp_path / "out")
    for text in ["expected 60", "MIR = 150%", "BlockerID repeated: BLK-1", "BLK-1 was due 2020-01-01", "Missing accountability"]:
        assert text in r.stdout, text
    assert '"0"' in (tmp_path / "out" / "AT Monthly Performance.csv").read_text(encoding="utf-8-sig")


def test_summary(tmp_path):
    out = run("summary", ROOT / "templates" / "examples").stdout
    assert "**Week 27**" in out and "July 2026" in out and "BLK-002" in out and "BLK-003" not in out
