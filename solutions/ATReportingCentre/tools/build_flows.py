"""Build the Power Automate flow definitions from sharepoint/list-schema.json.

Writes powerautomate/flows/:
  AT1-CSV-Import.json           AT CSV Drop -> the AT lists (add or update by key), audit row, email
  AT2-Agent-Preview-CSV.json    Copilot agent tool: what a CSV would add or change (writes nothing)
  AT3-Agent-Submit-CSV.json     Copilot agent tool: put a CSV in AT CSV Drop for AT1 to import
  AT4-Agent-Import-Status.json  Copilot agent tool: the latest files in AT CSV Drop and their outcome
  AT5-Agent-Snapshot.json       Copilot agent tool: current rows of every AT list, for answers and the weekly update

AT2-AT5 use the "When an agent calls the flow" trigger (kind Skills) and answer with
"Respond to the agent": add them to the Copilot Studio agent as tools (copilot/README.md).
Every write to the lists goes through AT1, so the agent and a person dropping a file
get the same checks, audit row and email.

    python tools/build_flows.py          # build
    python tools/build_flows.py --check  # fail if a flow file is out of date
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FLOWS = ROOT / "powerautomate" / "flows"
SCHEMA = json.loads((ROOT / "sharepoint" / "list-schema.json").read_text(encoding="utf-8"))
DATASETS = SCHEMA["datasets"]

SP = "/providers/Microsoft.PowerApps/apis/shared_sharepointonline"
O365 = "/providers/Microsoft.PowerApps/apis/shared_office365"
XL = "/providers/Microsoft.PowerApps/apis/shared_excelonlinebusiness"
NOMETA = {"Accept": "application/json;odata=nometadata", "Content-Type": "application/json;odata=nometadata"}
NL = "decodeUriComponent('%0A')"
RUNLINK = ("<a href=\"@{concat('https://make.powerautomate.com/environments/', workflow()?['tags']?['environmentName'], "
           "'/flows/', workflow()?['name'], '/runs/', workflow()?['run']?['name'])}\">@{workflow()?['run']?['name']}</a>")
# How many rows of each list the snapshot (AT5) returns, newest first by the dataset's order column.
SNAPSHOT_TOP = {"weekly": 8, "monthly": 6, "blockers": 200, "audit": 10, "boardpack": 5, "issues": 100, "roadmap": 100, "decisions": 100}

PARAMS = {
    "ATSiteUrl": {"type": "String", "defaultValue": "https://{tenant}.sharepoint.com/sites/{at-site}"},
    "ATImportEnabled": {"type": "Bool", "defaultValue": False},
    "ATOwnerEmail": {"type": "String", "defaultValue": "{at-owner-mailbox}@{domain}"},
    "ATCsvDateOrder": {"type": "String", "defaultValue": "DMY"},
}


def internal(name):
    return "Title" if name == "Title" else "".join(c for c in name if c.isalnum())


def after(*names, status=("Succeeded",)):
    return {n: list(status) for n in names}


def http(method, uri, body=None, desc=None, run_after=None, headers=None, extra_headers=None):
    h = dict(NOMETA if headers is None else headers)
    h.update(extra_headers or {})
    params = {"dataset": "@parameters('ATSiteUrl')", "parameters/method": method, "parameters/uri": uri, "parameters/headers": h}
    if body is not None:
        params["parameters/body"] = body
    a = {"type": "OpenApiConnection",
         "inputs": {"host": {"connectionName": "shared_sharepointonline", "operationId": "HttpRequest", "apiId": SP},
                    "parameters": params},
         "runAfter": run_after or {}}
    if desc:
        a["description"] = desc
    return a


def merge_item(list_title, item_id_expr, body, desc=None, run_after=None):
    return http("POST", f"_api/web/lists/getbytitle('{list_title}')/items({item_id_expr})", body,
                extra_headers={"X-HTTP-Method": "MERGE", "IF-MATCH": "*"}, desc=desc, run_after=run_after)


def email(to, subject, body, run_after, importance="Normal"):
    return {"type": "OpenApiConnection",
            "inputs": {"host": {"connectionName": "shared_office365", "operationId": "SendEmailV2", "apiId": O365},
                       "parameters": {"emailMessage/To": to, "emailMessage/Subject": subject,
                                      "emailMessage/Body": body, "emailMessage/Importance": importance}},
            "runAfter": run_after}


def incr(name, run_after=None):
    return {"type": "IncrementVariable", "inputs": {"name": name, "value": 1}, "runAfter": run_after or {}}


def run_script(desc, csv, file_name, existing=None, run_after=None):
    params = {
        "source": "@parameters('ATSiteUrl')",
        "drive": "{choose-in-designer: Site Assets}",
        "file": "{choose-in-designer: AT Import/AT-Import-Runner.xlsx}",
        "scriptSource": "@parameters('ATSiteUrl')",
        "scriptDrive": "{choose-in-designer: Site Assets}",
        "scriptId": "{choose-in-designer: AT Import/AT-Parse-CSV.osts}",
        "ScriptParameters/csv": csv,
        "ScriptParameters/fileName": file_name,
        "ScriptParameters/dateOrder": "@{parameters('ATCsvDateOrder')}",
    }
    if existing:
        params["ScriptParameters/existing"] = existing
    return {"type": "OpenApiConnection", "description": desc,
            "inputs": {"host": {"connectionName": "shared_excelonlinebusiness", "operationId": "RunScriptProdV2", "apiId": XL},
                       "parameters": params},
            "runAfter": run_after or {}}


def flow(name, description, connections, triggers, actions):
    return {
        "$schema": "https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#",
        "contentVersion": "1.0.0.0",
        "displayName": name,
        "description": description,
        "connectionReferences": {c: {"apiId": {"shared_sharepointonline": SP, "shared_office365": O365, "shared_excelonlinebusiness": XL}[c]}
                                 for c in connections},
        "parameters": {"$connections": {"type": "Object", "defaultValue": {}},
                       "$authentication": {"type": "SecureObject", "defaultValue": {}}, **PARAMS},
        "triggers": triggers,
        "actions": actions,
    }


# ---------------------------------------------------------------- agent flow plumbing
def agent_trigger(inputs):
    """'When an agent calls the flow'. inputs: [(title, description, required)] -> keys text, text_1, ... as the designer names them."""
    props, required = {}, []
    for i, (title, desc, req) in enumerate(inputs):
        key = "text" if i == 0 else f"text_{i}"
        props[key] = {"title": title, "type": "string", "x-ms-dynamically-added": True, "description": desc, "x-ms-content-hint": "TEXT"}
        if req:
            required.append(key)
    return {"manual": {"type": "Request", "kind": "Skills", "inputs": {"schema": {"type": "object", "properties": props, "required": required}}}}


def respond(result_expr, run_after=None):
    return {"type": "Response", "kind": "Skills",
            "inputs": {"statusCode": 200, "body": {"result": result_expr},
                       "schema": {"type": "object", "properties": {"result": {"title": "result", "x-ms-dynamically-added": True, "type": "string"}}}},
            "runAfter": run_after or {}}


def with_catch(main_actions, failure_text, run_after=None):
    """Scope_Main plus a catch that still answers the agent, so it can tell the person what went wrong."""
    return {
        "Scope_Main": {"type": "Scope", "actions": main_actions, "runAfter": run_after or {}},
        "Catch_failed": {
            "type": "Scope",
            "actions": {
                "Select_failed_steps": {
                    "type": "Select",
                    "inputs": {"from": "@result('Scope_Main')",
                               "select": "@concat(item()?['name'], ' ', item()?['status'], ' ', coalesce(item()?['error']?['message'], item()?['outputs']?['body']?['odata.error']?['message']?['value'], ''))"},
                    "runAfter": {},
                },
                "Respond_failed": respond(f"@{{concat('{failure_text} ', join(body('Select_failed_steps'), '; '))}}", after("Select_failed_steps")),
            },
            "runAfter": after("Scope_Main", status=("Failed", "TimedOut")),
        },
    }


def get_list(ds, query, desc=None):
    return http("GET", f"_api/web/lists/getbytitle('{ds['list']}')/items?{query}", desc=desc)


def lists_object(prefix):
    """{list title: rows, or null when the list couldn't be read} from the Get_<prefix>_<id> actions."""
    return {ds["list"]: f"@if(equals(actions('{prefix}_{ds['id']}')?['status'], 'Succeeded'), body('{prefix}_{ds['id']}')?['value'], null)"
            for ds in DATASETS}


# ---------------------------------------------------------------- AT1: import a dropped file
def at1():
    DROP_ITEM = "@{triggerBody()?['ID']}"
    P = "outputs('Compose_parsed')"
    ROW = "items('Apply_to_each_row')"
    FILE = "triggerBody()?['{FilenameWithExtension}']"
    WHO = "if(empty(triggerBody()?['SubmittedBy']), triggerBody()?['Editor']?['Email'], triggerBody()?['SubmittedBy'])"
    TO = f"@{{if(empty({WHO}), parameters('ATOwnerEmail'), concat({WHO}, ';', parameters('ATOwnerEmail')))}}"

    def mark(status, summary, rows, desc, run_after=None):
        return merge_item("AT CSV Drop", DROP_ITEM, {"ImportStatus": status, "ImportSummary": summary, "ImportedRows": rows,
                                                     "ImportStamp": "@{utcNow()}"}, desc, run_after)

    def err(a):
        return f"actions('{a}')?['outputs']?['body']?['odata.error']?['message']?['value']"

    write_row = {
        "type": "Scope",
        "actions": {
            "Find_existing": http(
                "GET",
                f"_api/web/lists/getbytitle('@{{{P}?['list']}}')/items?$select=Id&$top=1&$filter=@{{{P}?['keyColumn']}} eq '@{{encodeUriComponent(replace({ROW}?['key'], '''', ''''''))}}'",
                desc="Looks for the item with this key (WeekKey, BlockerID, ...). Keys are unique per list, so at most one is found."),
            "Condition_Exists": {
                "type": "If",
                "expression": {"greater": ["@length(coalesce(body('Find_existing')?['value'], json('[]')))", 0]},
                "actions": {
                    "Update_item": http("POST",
                                        f"_api/web/lists/getbytitle('@{{{P}?['list']}}')/items(@{{first(body('Find_existing')?['value'])?['Id']}})",
                                        f"@{ROW}?['values']", extra_headers={"X-HTTP-Method": "MERGE", "IF-MATCH": "*"},
                                        desc="Overwrites the columns the CSV has; columns it doesn't have are left as they are."),
                    "Increment_updated": incr("Updated", after("Update_item")),
                },
                "else": {"actions": {
                    "Create_item": http("POST", f"_api/web/lists/getbytitle('@{{{P}?['list']}}')/items", f"@{ROW}?['values']"),
                    "Increment_added": incr("Added", after("Create_item")),
                }},
                "runAfter": after("Find_existing"),
            },
        },
        "runAfter": {},
    }
    record_failure = {
        "type": "Scope",
        "description": "Keeps going after a row SharePoint refused (a column that doesn't exist, a value it won't take) and notes why.",
        "actions": {
            "Append_failure": {
                "type": "AppendToArrayVariable",
                "inputs": {"name": "Log", "value": f"@{{concat({ROW}?['key'], ': ', coalesce({err('Update_item')}, {err('Create_item')}, {err('Find_existing')}, 'SharePoint refused the row'))}}"},
                "runAfter": {},
            },
            "Increment_failed": incr("Failed", after("Append_failure")),
        },
        "runAfter": after("Scope_Write_row", status=("Failed", "TimedOut")),
    }
    outcome = (f"@if(or(greater(variables('Failed'), 0), greater({P}?['problemCount'], 0), greater(length({P}?['duplicates']), 0)), "
               "'Imported with errors', 'Imported')")
    summary = (f"@{{concat({P}?['message'], ' Date order: ', {P}?['dateOrder'], '. Added ', variables('Added'), ', updated ', variables('Updated'), "
               f"', failed ', variables('Failed'), '.', if(empty({P}?['headersMissing']), '', concat(' Columns not in the file (left as they are): ', join({P}?['headersMissing'], ', '), '.')), "
               f"if(empty({P}?['headersIgnored']), '', concat(' Columns ignored: ', join({P}?['headersIgnored'], ', '), '.')), "
               f"if(empty(variables('Log')), '', concat(' Refused: ', join(variables('Log'), ' | '))), "
               f"if(empty(body('Select_problem_text')), '', concat(' Values left out: ', join(body('Select_problem_text'), ' | '))))}}")
    ok_branch = {
        "Apply_to_each_row": {
            "type": "Foreach",
            "foreach": f"@{P}?['rows']",
            "actions": {"Scope_Write_row": write_row, "Record_row_failure": record_failure},
            "runtimeConfiguration": {"concurrency": {"repetitions": 1}},
            "runAfter": {},
        },
        "Filter_rows_with_problems": {
            "type": "Query",
            "inputs": {"from": f"@{P}?['rows']", "where": "@greater(length(item()?['problems']), 0)"},
            "runAfter": after("Apply_to_each_row", status=("Succeeded", "Failed")),
        },
        "Select_problem_text": {
            "type": "Select",
            "inputs": {"from": "@body('Filter_rows_with_problems')", "select": "@concat(item()?['key'], ': ', join(item()?['problems'], '; '))"},
            "runAfter": after("Filter_rows_with_problems"),
        },
        "Compose_outcome": {"type": "Compose", "inputs": outcome, "runAfter": after("Select_problem_text")},
        "Compose_summary": {"type": "Compose", "inputs": summary, "runAfter": after("Compose_outcome")},
        "Mark_done": mark("@{outputs('Compose_outcome')}", "@{outputs('Compose_summary')}",
                          "@add(variables('Added'), variables('Updated'))",
                          "Import status Imported (or Imported with errors), the summary, and the number of rows written.",
                          after("Compose_summary")),
        "Log_to_Audit_Evidence": {
            "type": "OpenApiConnection",
            "description": "One AT Audit Evidence row per import, so the dashboard's Audit view shows when each list was last loaded and by whom.",
            "inputs": {"host": {"connectionName": "shared_sharepointonline", "operationId": "PostItem", "apiId": SP},
                       "parameters": {
                           "dataset": "@parameters('ATSiteUrl')",
                           "table": "AT Audit Evidence",
                           "item/Title": f"@{{concat('CSV import: ', {P}?['list'])}}",
                           "item/EvidenceID": "@{concat('IMP-', formatDateTime(utcNow(), 'yyyyMMdd-HHmmss'), '-', triggerBody()?['ID'])}",
                           "item/RunType/Value": "Import",
                           "item/RunDateTime": "@utcNow()",
                           "item/RunStatus/Value": "@if(equals(outputs('Compose_outcome'), 'Imported'), 'Success', 'Partial')",
                           "item/SourceSystem": f"@{{concat(if(empty(triggerBody()?['SubmittedBy']), 'AT CSV Drop: ', 'AT Copilot agent via AT CSV Drop: '), {FILE})}}",
                           "item/RecordCount": "@add(variables('Added'), variables('Updated'))",
                           "item/ErrorCount": f"@add(add(variables('Failed'), {P}?['problemCount']), length({P}?['duplicates']))",
                           "item/ValidationNotes": "@{outputs('Compose_summary')}",
                           "item/PerformedBy": "@{if(empty(triggerBody()?['SubmittedBy']), coalesce(triggerBody()?['Editor']?['DisplayName'], triggerBody()?['Editor']?['Email'], ''), triggerBody()?['SubmittedBy'])}",
                       }},
            "runAfter": after("Mark_done"),
        },
        "Email_summary": email(
            TO,
            f"@{{concat('AT import ', toLower(outputs('Compose_outcome')), ': ', {FILE})}}",
            (f"<p><b>@{{{FILE}}}</b> was imported into <b>@{{{P}?['list']}}</b>.</p>"
             "<p>Added @{variables('Added')}, updated @{variables('Updated')}, failed @{variables('Failed')}.</p>"
             f"<p>@{{{P}?['message']}} Dates read as @{{{P}?['dateOrder']}}.</p>"
             "@{if(empty(variables('Log')), '', concat('<p>Rows SharePoint refused:</p><ul><li>', join(variables('Log'), '</li><li>'), '</li></ul>'))}"
             "@{if(empty(body('Select_problem_text')), '', concat('<p>Values left out (the rest of each row was written):</p><ul><li>', join(body('Select_problem_text'), '</li><li>'), '</li></ul>'))}"
             "<p>Nothing is ever deleted: rows in the list that aren't in the file are left as they are. Fix the file and upload it again (same name is fine) to correct anything above.</p>"
             f"<p>Run: {RUNLINK}</p>"),
            after("Log_to_Audit_Evidence", status=("Succeeded", "Failed"))),
    }
    rejected_branch = {
        "Mark_rejected": mark("Rejected", f"@{{{P}?['message']}}", 0, "Nothing was written to any list.", {}),
        "Email_rejected": email(
            TO,
            f"@{{concat('AT import rejected: ', {FILE})}}",
            (f"<p><b>@{{{FILE}}}</b> was not imported, and no list was changed.</p><p>@{{{P}?['message']}}</p>"
             "<p>Start from the matching template in the AT CSV templates (column headers must match), save as CSV, and upload it again.</p>"
             f"<p>Run: {RUNLINK}</p>"),
            after("Mark_rejected", status=("Succeeded", "Failed"))),
    }
    csv_branch = {
        "Mark_processing": mark("Processing", "Import running.", 0, "Also stamps ImportStamp, so this edit doesn't start the flow again.", {}),
        "Get_file_content": {
            "type": "OpenApiConnection",
            "inputs": {"host": {"connectionName": "shared_sharepointonline", "operationId": "GetFileContent", "apiId": SP},
                       "parameters": {"dataset": "@parameters('ATSiteUrl')", "id": "@triggerBody()?['{Identifier}']", "inferContentType": False}},
            "runAfter": after("Mark_processing"),
        },
        "Compose_csv_text": {"type": "Compose", "inputs": "@base64ToString(body('Get_file_content')?['$content'])",
                             "runAfter": after("Get_file_content")},
        "Run_parse_script": run_script(
            "Runs the AT-Parse-CSV Office Script (powerautomate/office-scripts/AT-Parse-CSV.ts) in the AT-Import-Runner workbook. "
            "After importing the solution, open this action and pick the workbook and the script (DEPLOY-AND-TEST.md, step 5); "
            "set csv, fileName and dateOrder to the values below and leave existing empty.",
            "@{outputs('Compose_csv_text')}", f"@{{{FILE}}}", run_after=after("Compose_csv_text")),
        "Compose_parsed": {"type": "Compose", "inputs": "@json(body('Run_parse_script')?['result'])",
                           "runAfter": after("Run_parse_script")},
        "Condition_Parsed_ok": {
            "type": "If",
            "expression": {"equals": [f"@{P}?['ok']", True]},
            "actions": ok_branch,
            "else": {"actions": rejected_branch},
            "runAfter": after("Compose_parsed"),
        },
    }
    return flow(
        "AT1 - CSV import from AT CSV Drop",
        ("When a CSV is added to the AT CSV Drop library (or uploaded again over an older copy), reads it with the AT-Parse-CSV Office Script, "
         "which works out which AT list it is for from its columns, and adds or updates that list's items by key (WeekKey, MonthKey, BlockerID, "
         "EvidenceID, RunID, IssueID, Workstream, DecisionID). Never deletes. Writes the outcome on the file (Import status, Import summary, "
         "Imported rows), logs the run in AT Audit Evidence and emails the uploader (or, for files the AT Copilot agent submitted, the person "
         "who asked it) and the AT owner. A file whose columns match no list is Rejected and nothing is written. Set a file's Import status "
         "back to Pending to import it again. Does nothing while ATImportEnabled is No."),
        ["shared_sharepointonline", "shared_office365", "shared_excelonlinebusiness"],
        {"When_a_CSV_is_dropped": {
            "type": "OpenApiConnection",
            "description": "Created or modified. The condition skips the flow's own status edits: it runs for a new file (Pending), a file set back to Pending, or a file changed more than 2 minutes after the flow last stamped it (a new upload over it).",
            "inputs": {"host": {"connectionName": "shared_sharepointonline", "operationId": "GetOnUpdatedFileItems", "apiId": SP},
                       "parameters": {"dataset": "@parameters('ATSiteUrl')", "table": "AT CSV Drop"}},
            "recurrence": {"frequency": "Minute", "interval": 5},
            "splitOn": "@triggerOutputs()?['body/value']",
            "conditions": [{"expression": (
                "@or(empty(triggerBody()?['ImportStatus']), equals(triggerBody()?['ImportStatus']?['Value'], 'Pending'), "
                "greater(ticks(triggerBody()?['Modified']), ticks(addMinutes(coalesce(triggerBody()?['ImportStamp'], '2000-01-01T00:00:00Z'), 2))))")}],
            "runtimeConfiguration": {"concurrency": {"runs": 1}},
        }},
        {
            "Init_Added": {"type": "InitializeVariable", "inputs": {"variables": [{"name": "Added", "type": "integer", "value": 0}]}, "runAfter": {}},
            "Init_Updated": {"type": "InitializeVariable", "inputs": {"variables": [{"name": "Updated", "type": "integer", "value": 0}]}, "runAfter": after("Init_Added")},
            "Init_Failed": {"type": "InitializeVariable", "inputs": {"variables": [{"name": "Failed", "type": "integer", "value": 0}]}, "runAfter": after("Init_Updated")},
            "Init_Log": {"type": "InitializeVariable", "inputs": {"variables": [{"name": "Log", "type": "array", "value": []}]}, "runAfter": after("Init_Failed")},
            "Scope_Main": {
                "type": "Scope",
                "actions": {
                    "Condition_Enabled": {
                        "type": "If",
                        "expression": {"equals": ["@parameters('ATImportEnabled')", True]},
                        "actions": {
                            "Condition_Is_csv": {
                                "type": "If",
                                "expression": {"endsWith": [f"@toLower(coalesce({FILE}, ''))", ".csv"]},
                                "actions": csv_branch,
                                "else": {"actions": {
                                    "Mark_not_csv": mark("Rejected", "Only .csv files are imported. In Excel use File, Save a copy, CSV UTF-8.", 0,
                                                         "Folders and other files are left alone apart from this note.", {}),
                                }},
                                "runAfter": {},
                            }
                        },
                        "else": {"actions": {}},
                        "runAfter": {},
                    }
                },
                "runAfter": after("Init_Log"),
            },
            "Catch_run_failed": {
                "type": "Scope",
                "description": "Run-level failure: marks the file Failed and tells the uploader and the AT owner. Rows written before the failure stay; uploading the file again is safe because rows are matched by key.",
                "actions": {
                    "Select_failed_steps": {
                        "type": "Select",
                        "inputs": {"from": "@result('Scope_Main')",
                                   "select": "@concat('<li><b>', item()?['name'], '</b>: ', item()?['status'], ' ', coalesce(item()?['error']?['code'], item()?['outputs']?['statusCode'], ''), ' ', coalesce(item()?['error']?['message'], ''), '</li>')"},
                        "runAfter": {},
                    },
                    "Mark_failed": mark("Failed", "The import stopped with an error; see the email to the AT owner. Set Import status back to Pending to try again.",
                                        "@add(variables('Added'), variables('Updated'))", None, after("Select_failed_steps")),
                    "Alert_run_failed": email(
                        TO,
                        f"@{{concat('Flow failed: ', workflow()?['tags']?['flowDisplayName'], ' (', {FILE}, ')')}}",
                        (f"<p>The flow <b>@{{workflow()?['tags']?['flowDisplayName']}}</b> stopped with an error while importing <b>@{{{FILE}}}</b>.</p>"
                         "<p>Rows written before it stopped: added @{variables('Added')}, updated @{variables('Updated')}. Nothing was deleted. "
                         "Once the cause is fixed, set the file's Import status back to Pending (or upload it again) to finish the import.</p>"
                         f"<p>Run: {RUNLINK}</p><ul>@{{join(body('Select_failed_steps'), '')}}</ul>"
                         "<p>See ATReportingCentre/DEPLOY-AND-TEST.md, When an import fails.</p>"),
                        after("Mark_failed", status=("Succeeded", "Failed")), importance="High"),
                },
                "runAfter": after("Scope_Main", status=("Failed", "TimedOut")),
            },
        })


# ---------------------------------------------------------------- AT2: preview (read-only)
def at2():
    gets = {f"Get_{ds['id']}": get_list(ds, "$top=5000") for ds in DATASETS}
    main = dict(gets)
    main["Compose_existing"] = {"type": "Compose", "inputs": lists_object("Get"),
                                "description": "Every AT list's items, or null for a list the site doesn't have. The script picks the one the CSV is for.",
                                "runAfter": after(*gets, status=("Succeeded", "Failed"))}
    main["Run_preview_script"] = run_script(
        "The same AT-Parse-CSV Office Script as AT1, given the live items as well, so it reports add / update / unchanged per row with the "
        "columns that would change. After importing the solution, pick the workbook and script (DEPLOY-AND-TEST.md, step 5) and set the "
        "four parameters to the values below.",
        "@{triggerBody()?['text']}", "@{coalesce(triggerBody()?['text_1'], 'agent.csv')}",
        existing="@{string(outputs('Compose_existing'))}", run_after=after("Compose_existing"))
    main["Respond_preview"] = respond("@{json(body('Run_preview_script')?['result'])?['preview']}", after("Run_preview_script"))
    return flow(
        "AT2 - Agent: preview an AT CSV",
        ("Copilot agent tool. Checks CSV text against the AT lists and returns what importing it would do, without writing anything: "
         "which list it is for (worked out from its columns), how many rows would be added, updated or left unchanged, every changed column "
         "with its current and new value, rows without a key, repeated keys, values that can't be written, and how dates were read. "
         "Use it before every import and show the person the result. Input: the full CSV text with its header row, and optionally a file name."),
        ["shared_sharepointonline", "shared_excelonlinebusiness"],
        agent_trigger([("csv", "The complete CSV text, header row first, one row per item, in the AT template format.", True),
                       ("fileName", "Optional file name, e.g. 'AT Blockers.csv'. Only used in messages.", False)]),
        with_catch(main, "The preview failed, so nothing was checked:"))


# ---------------------------------------------------------------- AT3: submit for import
def at3():
    raw = "coalesce(triggerBody()?['text_1'], 'AT data.csv')"
    safe = raw
    for ch in ["/", "\\", ":", "*", "?", '"', "<", ">", "|", "#", "%", "''", "~", "&"]:
        safe = f"replace({safe}, '{ch}', '-')"
    name = (f"@{{concat('AT agent ', formatDateTime(utcNow(), 'yyyy-MM-dd HHmmss'), ' ', trim({safe}), "
            f"if(endsWith(toLower(trim({raw})), '.csv'), '', '.csv'))}}")
    who = "triggerBody()?['text_2']"
    enabled = {
        "Compose_name": {"type": "Compose", "inputs": name, "runAfter": {},
                         "description": "A new, dated file each time, so an agent submission never replaces a file someone else dropped."},
        "Add_file": http("POST",
                         "_api/web/lists/getbytitle('AT CSV Drop')/RootFolder/Files/add(url='@{encodeUriComponent(outputs('Compose_name'))}',overwrite=false)",
                         "@{triggerBody()?['text']}", headers={"Accept": "application/json;odata=nometadata", "Content-Type": "text/csv; charset=utf-8"},
                         run_after=after("Compose_name")),
        "Get_file_item": http("GET",
                              "_api/web/GetFileByServerRelativePath(decodedurl='@{encodeUriComponent(replace(body('Add_file')?['ServerRelativeUrl'], '''', ''''''))}')/ListItemAllFields?$select=Id",
                              run_after=after("Add_file")),
        "Mark_queued": merge_item("AT CSV Drop", "@{body('Get_file_item')?['Id']}",
                                  {"ImportStatus": "Pending", "SubmittedBy": f"@{{{who}}}",
                                   "ImportSummary": f"@{{concat('Submitted by the AT Copilot agent for ', {who}, '. Flow AT1 imports it within about 5 minutes.')}}"},
                                  desc="Pending starts AT1; SubmittedBy makes AT1 email the person who asked, not the flow's account.",
                                  run_after=after("Get_file_item")),
        "Respond_submitted": respond(
            f"@{{concat('Submitted to AT CSV Drop as ', outputs('Compose_name'), '. Flow AT1 imports it within about 5 minutes and emails ', {who}, "
            "' and the AT owner. Use the import status tool with that file name to see the outcome.')}",
            after("Mark_queued")),
    }
    main = {"Condition_Enabled": {
        "type": "If",
        "expression": {"equals": ["@parameters('ATImportEnabled')", True]},
        "actions": enabled,
        "else": {"actions": {"Respond_disabled": respond(
            "AT imports are switched off (the ATImportEnabled setting is No), so the file was not submitted. Ask the AT owner to switch them on.")}},
        "runAfter": {},
    }}
    return flow(
        "AT3 - Agent: submit an AT CSV for import",
        ("Copilot agent tool that writes. Saves CSV text as a new file in the AT CSV Drop library; flow AT1 then imports it into its AT list "
         "within about 5 minutes (add or update by key, never delete), logs it in AT Audit Evidence and emails the person. Only use it after "
         "showing the person the preview from the preview tool for exactly this CSV and getting a clear yes. Inputs: the same CSV text that was "
         "previewed, a file name such as 'AT Blockers.csv', and the email of the person asking. Returns the stored file name."),
        ["shared_sharepointonline"],
        agent_trigger([("csv", "The complete CSV text that was previewed and confirmed.", True),
                       ("fileName", "File name, e.g. 'AT Weekly Ops.csv'.", True),
                       ("requestedBy", "Email of the person who asked for the import (the signed-in user).", True)]),
        with_catch(main, "Submitting the file failed, so nothing will be imported:"))


# ---------------------------------------------------------------- AT4: import status
def at4():
    main = {
        "Get_recent_files": http(
            "GET",
            "_api/web/lists/getbytitle('AT CSV Drop')/items?$select=FileLeafRef,ImportStatus,ImportSummary,ImportedRows,Modified,SubmittedBy&$orderby=Modified desc&$top=10"),
        "Select_lines": {
            "type": "Select",
            "inputs": {"from": "@coalesce(body('Get_recent_files')?['value'], json('[]'))",
                       "select": ("@concat(item()?['FileLeafRef'], ' | ', coalesce(item()?['ImportStatus'], 'Pending'), ' | ', "
                                  "string(coalesce(item()?['ImportedRows'], 0)), ' rows | changed ', item()?['Modified'], ' UTC | ', "
                                  "coalesce(item()?['SubmittedBy'], 'uploaded directly'), ' | ', coalesce(item()?['ImportSummary'], ''))")},
            "runAfter": after("Get_recent_files"),
        },
        "Respond_status": respond(
            f"@{{if(empty(body('Select_lines')), 'AT CSV Drop has no files yet.', concat('Latest files in AT CSV Drop, newest first (file | status | rows written | last change | submitted by | summary):', {NL}, join(body('Select_lines'), {NL})))}}",
            after("Select_lines")),
    }
    return flow(
        "AT4 - Agent: AT import status",
        ("Copilot agent tool. Returns the 10 most recent files in the AT CSV Drop library with their Import status (Pending, Processing, "
         "Imported, Imported with errors, Rejected, Failed), rows written, when they last changed, who submitted them and the import summary "
         "(what was added or updated and anything left out). Use it to tell someone how their import went. No inputs needed."),
        ["shared_sharepointonline"],
        agent_trigger([("fileName", "Optional. The file the person is asking about; the 10 latest files are returned either way.", False)]),
        with_catch(main, "Reading AT CSV Drop failed:"))


# ---------------------------------------------------------------- AT5: snapshot of every list
def at5():
    gets = {}
    for ds in DATASETS:
        cols = ["Id"] + (["Title"] if not any(f["name"] == "Title" for f in ds["fields"]) else []) + [internal(f["name"]) for f in ds["fields"]] + ["Modified"]
        gets[f"Get_{ds['id']}"] = get_list(ds, f"$select={','.join(cols)}&$orderby={internal(ds['order'])} desc&$top={SNAPSHOT_TOP.get(ds['id'], 50)}")
    main = dict(gets)
    snap = {"generatedUtc": "@utcNow()", "site": "@parameters('ATSiteUrl')", **lists_object("Get")}
    main["Compose_snapshot"] = {"type": "Compose", "inputs": snap,
                                "description": "null for a list the site doesn't have or the flow can't read.",
                                "runAfter": after(*gets, status=("Succeeded", "Failed"))}
    main["Respond_snapshot"] = respond("@{string(outputs('Compose_snapshot'))}", after("Compose_snapshot"))
    tops = ", ".join(f"{ds['list']} {SNAPSHOT_TOP.get(ds['id'], 50)}" for ds in DATASETS)
    return flow(
        "AT5 - Agent: AT reporting snapshot",
        ("Copilot agent tool. Returns the current AT reporting data as JSON: the newest rows of every AT list (" + tops + "), "
         "with every column, keyed by list name; null means the list isn't on the site. Use it to answer questions about AT performance, "
         "blockers, issues, roadmap, decisions, audit and board-pack runs, to find the next free ID or the current value of a row, and to "
         "write the weekly update. Read-only. No inputs needed."),
        ["shared_sharepointonline"],
        agent_trigger([]),
        with_catch(main, "Reading the AT lists failed:"))


def build():
    out = {}
    for name, f in [("AT1-CSV-Import", at1), ("AT2-Agent-Preview-CSV", at2), ("AT3-Agent-Submit-CSV", at3),
                    ("AT4-Agent-Import-Status", at4), ("AT5-Agent-Snapshot", at5)]:
        doc = f()
        _drop_none(doc)
        out[FLOWS / f"{name}.json"] = json.dumps(doc, indent=2, ensure_ascii=False) + "\n"
    return out


def _drop_none(node):
    if isinstance(node, dict):
        for k in [k for k, v in node.items() if k == "description" and not v]:
            del node[k]
        for v in node.values():
            _drop_none(v)
    elif isinstance(node, list):
        for v in node:
            _drop_none(v)


def main():
    files = build()
    if "--check" in sys.argv:
        stale = [p.name for p, t in files.items() if not p.exists() or p.read_text(encoding="utf-8") != t]
        extra = sorted(p.name for p in FLOWS.glob("*.json") if p not in files)
        if stale or extra:
            raise SystemExit(f"flows out of date ({', '.join(stale + extra)}): run python tools/build_flows.py")
        print("flows are up to date")
        return
    FLOWS.mkdir(parents=True, exist_ok=True)
    for p, t in files.items():
        p.write_text(t, encoding="utf-8")
    print(f"wrote {len(files)} flows")


if __name__ == "__main__":
    main()
