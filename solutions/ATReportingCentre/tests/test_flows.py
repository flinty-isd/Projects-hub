"""Expression-level checks on the built flows, beyond SharePointGovernance/tools/validate_flows.py.

    python -m pytest -q tests/test_flows.py

Every @expression and @{...} block must have closed quotes and balanced brackets and use only
known workflow functions; agent flows (AT2-AT5) must use the Skills trigger, read only inputs
they declare, and answer the agent on every path.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FLOWS = sorted((ROOT / "powerautomate" / "flows").glob("*.json"))
FUNCS = set("""
actions add addMinutes and base64ToString body coalesce concat createArray decodeUriComponent empty encodeUriComponent endsWith
equals first formatDateTime greater if items item join json last length not or outputs parameters replace result split string
ticks toLower trim triggerBody triggerOutputs utcNow variables workflow
""".split())


def strings(node):
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for k, v in node.items():
            yield k
            yield from strings(v)
    elif isinstance(node, list):
        for v in node:
            yield from strings(v)


def expressions(s):
    """The expressions in one JSON string value: the whole of '@expr', or each '@{expr}'."""
    if s.startswith("@") and not s.startswith("@{") and not s.startswith("@@"):
        return [s[1:]]
    out, i = [], 0
    while True:
        i = s.find("@{", i)
        if i < 0:
            return out
        j, depth, q = i + 2, 1, False
        while j < len(s) and depth:
            c = s[j]
            if q:
                if c == "'":
                    if j + 1 < len(s) and s[j + 1] == "'":
                        j += 1
                    else:
                        q = False
            elif c == "'":
                q = True
            elif c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
            j += 1
        assert depth == 0, f"unclosed @{{ in: {s[i:i + 80]}"
        out.append(s[i + 2:j - 1])
        i = j


def check_expr(e):
    depth, q, i, code = 0, False, 0, []
    while i < len(e):
        c = e[i]
        if q:
            if c == "'":
                if i + 1 < len(e) and e[i + 1] == "'":
                    i += 1
                else:
                    q = False
        elif c == "'":
            q = True
        else:
            code.append(c)
            depth += {"(": 1, ")": -1, "[": 1, "]": -1}.get(c, 0)
            assert depth >= 0, f"unbalanced brackets: {e[:120]}"
        i += 1
    assert not q, f"unclosed quote: {e[:120]}"
    assert depth == 0, f"unbalanced brackets: {e[:120]}"
    for fn in re.findall(r"([A-Za-z_][A-Za-z0-9_]*)\(", "".join(code)):
        assert fn in FUNCS, f"unknown function {fn}() in: {e[:120]}"


def load(name):
    return json.loads((ROOT / "powerautomate" / "flows" / name).read_text(encoding="utf-8"))


def walk(actions):
    for name, a in actions.items():
        yield name, a
        yield from walk(a.get("actions", {}))
        yield from walk(a.get("else", {}).get("actions", {}))


def test_flows_exist():
    assert [p.name for p in FLOWS] == ["AT1-CSV-Import.json", "AT2-Agent-Preview-CSV.json", "AT3-Agent-Submit-CSV.json",
                                       "AT4-Agent-Import-Status.json", "AT5-Agent-Snapshot.json"]


def test_expressions_parse():
    n = 0
    for p in FLOWS:
        doc = json.loads(p.read_text(encoding="utf-8"))
        for s in strings({"t": doc["triggers"], "a": doc["actions"]}):
            for e in expressions(s):
                check_expr(e)
                n += 1
    assert n > 150


def test_agent_flows():
    for p in FLOWS[1:]:
        doc = json.loads(p.read_text(encoding="utf-8"))
        trig = doc["triggers"]["manual"]
        assert trig["type"] == "Request" and trig["kind"] == "Skills"
        declared = set(trig["inputs"]["schema"]["properties"])
        text = "\n".join(strings(doc["actions"]))
        used = set(re.findall(r"triggerBody\(\)\?\['([^']+)'\]", text))
        assert used <= declared, (p.name, used - declared)
        responses = [n for n, a in walk(doc["actions"]) if a.get("type") == "Response"]
        assert responses and all(walk_a["kind"] == "Skills" for n, walk_a in walk(doc["actions"]) if walk_a.get("type") == "Response")
        assert "Respond_failed" in responses, p.name   # the catch answers the agent too
        assert len(doc["description"]) <= 1024  # becomes the tool description in Copilot Studio


def test_only_at1_and_at3_write():
    for p in FLOWS:
        doc = json.loads(p.read_text(encoding="utf-8"))
        writes = [n for n, a in walk(doc["actions"]) if isinstance(a.get("inputs"), dict)
                  and (a["inputs"].get("parameters", {}).get("parameters/method") in ("POST", "PATCH", "DELETE")
                       or a["inputs"].get("host", {}).get("operationId") in ("PostItem", "PatchItem", "DeleteItem"))]
        if p.name.startswith(("AT2", "AT4", "AT5")):
            assert writes == [], (p.name, writes)
    at3 = load("AT3-Agent-Submit-CSV.json")
    uris = [s for s in strings(at3["actions"]) if s.startswith("_api/")]
    assert all("AT CSV Drop" in u or "GetFileByServerRelativePath" in u for u in uris), "AT3 may only touch AT CSV Drop"


def test_nothing_deletes():
    for p in FLOWS:
        text = p.read_text(encoding="utf-8")
        assert "DELETE" not in text and "DeleteItem" not in text and "recycle" not in text.lower()


def test_copilot_instructions():
    text = (ROOT / "copilot" / "instructions.md").read_text(encoding="utf-8")
    assert len(text) <= 8000, "Copilot Studio instructions are limited to 8,000 characters"
    for tool in ("AT2", "AT3", "AT4", "AT5"):
        assert tool in text
    for ds in json.loads((ROOT / "sharepoint" / "list-schema.json").read_text(encoding="utf-8"))["datasets"]:
        assert f"{ds['list']} (" in text and ds["key"] in text, ds["list"]


def test_at3_file_name_is_safe():
    e = load("AT3-Agent-Submit-CSV.json")["actions"]["Scope_Main"]["actions"]["Condition_Enabled"]["actions"]["Compose_name"]["inputs"]
    for ch in ["'/'", "'\\'", "':'", "'*'", "'?'", "'\"'", "'<'", "'>'", "'|'", "'#'", "'%'", "''''"]:
        assert f"{ch}, '-')" in e, ch
