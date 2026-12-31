"""Writes flow PC0, which creates the lists without PowerShell, from the list schemas.

Reads EnterprisePMO/sharepoint/list-schema.json and sign-off-rules.json, and sharepoint/list-schema.json here.
The column XML follows Get-FieldXml in Provision-ProjectLists.ps1, so both routes make the same lists.

python solutions/ProjectControlCentre/tools/build_setup_flow.py [--check]
"""
import json
import re
import sys
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
PMO = ROOT.parent / "EnterprisePMO" / "sharepoint"
OUT = ROOT / "powerautomate" / "flows" / "PC0-Create-Project-Lists.json"
API = "/providers/Microsoft.PowerApps/apis/"
TEMPLATES = {"GenericList": 100, "DocumentLibrary": 101, "Events": 106}
OK, ANY = ["Succeeded"], ["Succeeded", "Failed", "TimedOut"]  # ANY leaves out Skipped, so nothing carries on after the site could not be read
NM, VB = "application/json;odata=nometadata", "application/json;odata=verbose"


def x(s):
    return escape(str(s), {'"': "&quot;"})


def field_xml(f):
    a = f'Name="{f["internalName"]}" StaticName="{f["internalName"]}" DisplayName="{x(f["displayName"])}" Required="{"TRUE" if f.get("required") else "FALSE"}"'
    if f.get("flowManaged"):
        a += ' ShowInNewForm="FALSE" ShowInEditForm="FALSE"'
    elif f.get("hideOnNewForm"):
        a += ' ShowInNewForm="FALSE"'
    if f.get("notes"):
        a += f' Description="{x(f["notes"])}"'
    d, t = f.get("default"), f["type"]
    if t == "Boolean" and d not in (None, ""):
        d = "1" if str(d).lower() in ("1", "true", "yes") else "0"
    d = "" if d in (None, "") else f"<Default>{x(d)}</Default>"
    if t == "Text":
        return f'<Field Type="Text" {a} MaxLength="255">{d}</Field>'
    if t == "Note":
        return f'<Field Type="Note" {a} NumLines="6" RichText="FALSE" />'
    if t == "Number":
        return f'<Field Type="Number" {a} Decimals="{f.get("decimals", 0)}">{d}</Field>'
    if t == "DateTime":
        return f'<Field Type="DateTime" {a} Format="{f.get("format", "DateTime")}" />'
    if t == "Boolean":
        return f'<Field Type="Boolean" {a}>{d}</Field>'
    if t == "Choice":
        return f'<Field Type="Choice" {a} Format="Dropdown" FillInChoice="FALSE">{d}<CHOICES>{"".join(f"<CHOICE>{x(c)}</CHOICE>" for c in f["choices"])}</CHOICES></Field>'
    if t == "Person":
        return f'<Field Type="User" {a} UserSelectionMode="PeopleOnly" UserSelectionScope="0" List="UserInfo" ShowField="ImnName" />'
    if t == "URL":
        return f'<Field Type="URL" {a} Format="Hyperlink" />'
    if t == "Lookup":
        return f'<Field Type="Lookup" {a} List="{{#LOOKUP#}}" ShowField="{f["lookupField"]}" />'
    sys.exit(f"column type {t} is not supported")


def list_specs():
    specs, titles = [], []
    for src in (PMO, ROOT / "sharepoint"):
        for l in json.loads((src / "list-schema.json").read_text())["lists"]:
            targets = {f["lookupList"] for f in l["fields"] if f["type"] == "Lookup"}
            if len(targets) > 1 or not targets <= set(titles):
                sys.exit(f"{l['listTitle']}: looks up {targets}; the flow handles one list, created earlier")
            titles.append(l["listTitle"])
            title = next((f["displayName"] for f in l["fields"] if f["internalName"] == "Title"), "")
            specs.append({"title": l["listTitle"], "url": l["url"], "slug": l["url"].split("/")[-1], "template": TEMPLATES[l["template"]],
                          "description": l.get("listDescription", ""), "titleColumn": title, "lookup": next(iter(targets), ""),
                          "columns": [{"name": f["internalName"], "label": f["displayName"], "indexed": bool(f.get("indexed")),
                                       # 8 keeps the internal name; 16 adds the column to the default view
                                       "options": 8 if f.get("hidden") or f.get("flowManaged") else 24, "xml": field_xml(f)} for f in l["fields"] if f["internalName"] != "Title"]})
    if re.search(r'@\{|"@', json.dumps(specs)):
        sys.exit("a schema text would be read as a flow expression")
    return specs


def conn(c, op, params, after=None, desc=None, once=False):
    a = {"type": "OpenApiConnection"}
    if desc:
        a["description"] = desc
    a["inputs"] = {"host": {"connectionName": c, "operationId": op, "apiId": API + c}, "parameters": params, **({"retryPolicy": {"type": "none"}} if once else {})}
    return {**a, "runAfter": after or {}}


def http(method, uri, after=None, body=None, desc=None, verbose=False, merge=False):
    t = VB if verbose else NM
    p = {"dataset": "@parameters('ProjectsSiteUrl')", "parameters/method": method, "parameters/uri": uri,
         "parameters/headers": {"Accept": t, "Content-Type": t, **({"X-HTTP-Method": "MERGE", "IF-MATCH": "*"} if merge else {})}}
    if body is not None:
        p["parameters/body"] = body
    return conn("shared_sharepointonline", "HttpRequest", p, after, desc, once=method == "POST" and not merge)


def comp(v, after=None, desc=None):
    return {"type": "Compose", **({"description": desc} if desc else {}), "inputs": v, "runAfter": after or {}}


def cond(expr, yes, after=None, desc=None, no=None):
    return {"type": "If", **({"description": desc} if desc else {}), "expression": expr, "actions": yes, "else": {"actions": no or {}}, "runAfter": after or {}}


def query(frm, where, after=None):
    return {"type": "Query", "inputs": {"from": frm, "where": where}, "runAfter": after or {}}


def select(frm, sel, after=None):
    return {"type": "Select", "inputs": {"from": frm, "select": sel}, "runAfter": after or {}}


def each(frm, acts, after=None, desc=None):
    return {"type": "Foreach", **({"description": desc} if desc else {}), "foreach": frm, "actions": acts, "runAfter": after or {}, "runtimeConfiguration": {"concurrency": {"repetitions": 1}}}


def append(var, value, after=None):
    return {"type": "AppendToArrayVariable", "inputs": {"name": var, "value": value}, "runAfter": after or {}}


def ini(name, after=None):
    return {"type": "InitializeVariable", "inputs": {"variables": [{"name": name, "type": "array", "value": []}]}, "runAfter": after or {}}


def true(e):
    return {"equals": [e, True]}


CREATE = "equals(triggerBody()?['text'], 'Create what is missing')"
FAIL = ["Failed", "TimedOut"]


def build():
    L = lambda k: f"items('Each_list')?['{k}']"
    LIST = "_api/web/lists(guid'@{outputs('List_id')}')"
    rules = [{"type": t, "order": i + 1, "role": r} for t, rs in json.loads((PMO / "sign-off-rules.json").read_text())["rules"].items() for i, r in enumerate(rs)]
    library = next(l for l in json.loads((PMO / "list-schema.json").read_text())["lists"] if l["listTitle"] == "Portfolio Document Repository")
    doc_types = next(f for f in library["fields"] if f["internalName"] == "DocumentType")["choices"]
    state = f"@{{if(greater(length(body('By_title')), 0), 'exists', if(equals(length(body('By_address')), 0), 'new', if(equals(first(body('By_address'))?['Title'], {L('slug')}), 'half made', 'clash')))}}"
    each_list = {
        "By_title": query("@body('Site_lists')?['value']", f"@equals(item()?['Title'], {L('title')})"),
        "By_address": query("@body('Site_lists')?['value']", f"@equals(toLower(item()?['RootFolder']?['ServerRelativeUrl']), toLower(concat(uriPath(parameters('ProjectsSiteUrl')), '/', {L('url')})))", {"By_title": OK}),
        "State": comp(state, {"By_address": OK}, "Half made: an earlier run stopped before giving the list its proper name. Clash: another list already has this address."),
        "Condition_new_list": cond({"and": [true("@" + CREATE), {"equals": ["@outputs('State')", "new"]}]}, {
            "Create_list": http("POST", "_api/web/lists", None, {"Title": f"@{L('slug')}", "BaseTemplate": f"@{L('template')}", "Description": f"@{L('description')}"},
                                "Created under its short name, which becomes the web address, then given its full name.")}, {"State": OK}),
        "List_id": comp("@{if(equals(outputs('State'), 'clash'), '', coalesce(body('Create_list')?['Id'], first(body('By_title'))?['Id'], first(body('By_address'))?['Id'], ''))}", {"Condition_new_list": ANY}),
        "Condition_name_list": cond({"and": [true("@" + CREATE), {"not": {"equals": ["@outputs('List_id')", ""]}}, {"not": {"equals": ["@outputs('State')", "exists"]}}]}, {
            "Name_list": http("POST", LIST, None, {"Title": f"@{L('title')}", "EnableVersioning": True}, merge=True),
            "Condition_title_column": cond({"not": {"equals": [f"@{L('titleColumn')}", ""]}}, {
                "Name_title_column": http("POST", LIST + "/fields/getbyinternalnameortitle('Title')", None, {"Title": f"@{L('titleColumn')}"}, merge=True)}, {"Name_list": OK}),
            "Note_name_failed": append("Problems", f"@{{concat({L('title')}, ': made, but its name could not be set')}}", {"Name_list": FAIL})}, {"List_id": OK}),
        "Condition_read_columns": cond({"not": {"equals": ["@outputs('List_id')", ""]}}, {
            "Existing_columns": http("GET", LIST + "/fields?$select=InternalName&$top=1000")}, {"Condition_name_list": ANY}),
        "Note_columns_unread": append("Problems", f"@{{concat({L('title')}, ': its columns could not be read, so none were added')}}", {"Condition_read_columns": FAIL}),
        "Existing_names": select("@coalesce(body('Existing_columns')?['value'], json('[]'))", "@item()?['InternalName']", {"Condition_read_columns": OK}),
        "Columns_to_add": query(f"@{L('columns')}", "@not(contains(body('Existing_names'), item()?['name']))", {"Existing_names": OK}),
        "Labels_to_add": select("@body('Columns_to_add')", "@item()?['label']", {"Columns_to_add": OK}),
        "Condition_report": cond({"or": [{"equals": ["@outputs('State')", "clash"]}, {"greater": ["@length(body('Columns_to_add'))", 0]}]}, {
            "Report_list": append("Report", f"@{{if(equals(outputs('State'), 'clash'), concat({L('title')}, ': NOT created, because the list ', first(body('By_address'))?['Title'], ' already has its address'), if(equals(outputs('State'), 'exists'), concat({L('title')}, ': already there. Columns to add: ', join(body('Labels_to_add'), ', ')), concat({L('title')}, ': new, with ', string(length({L('columns')})), ' columns')))}}")}, {"Labels_to_add": OK}),
        "Condition_clash": cond({"equals": ["@outputs('State')", "clash"]}, {"Note_clash": append("Problems", f"@{{concat({L('title')}, ': rename or move the list ', first(body('By_address'))?['Title'], ', then run this again')}}")}, {"Condition_report": OK}),
        "Condition_not_made": cond({"and": [true("@" + CREATE), {"equals": ["@outputs('List_id')", ""]}, {"not": {"equals": ["@outputs('State')", "clash"]}}]}, {
            "Note_not_made": append("Problems", f"@{{concat({L('title')}, ': could not be created')}}")}, {"Condition_clash": OK}),
        "Condition_add_columns": cond({"and": [true("@" + CREATE), {"not": {"equals": ["@outputs('List_id')", ""]}}, {"greater": ["@length(body('Columns_to_add'))", 0]}]}, {
            "Condition_lookup": cond({"not": {"equals": [f"@{L('lookup')}", ""]}}, {"Lookup_list": http("GET", f"_api/web/lists/GetByTitle('@{{{L('lookup')}}}')?$select=Id")}),
            "Each_column": each("@body('Columns_to_add')", {
                "Add_column": http("POST", LIST + "/fields/createfieldasxml", None, {"parameters": {"__metadata": {"type": "SP.XmlSchemaFieldCreationInformation"},
                                   "SchemaXml": "@replace(items('Each_column')?['xml'], '#LOOKUP#', coalesce(body('Lookup_list')?['Id'], ''))", "Options": "@items('Each_column')?['options']"}}, verbose=True),
                "Condition_index": cond(true("@items('Each_column')?['indexed']"), {
                    "Index_column": http("POST", LIST + "/fields/getbyinternalnameortitle('@{items('Each_column')?['name']}')", None, {"Indexed": True}, merge=True),
                    "Note_index_failed": append("Problems", f"@{{concat({L('title')}, ': ', items('Each_column')?['label'], ' has no index. Add it in List settings > Indexed columns')}}", {"Index_column": FAIL})}, {"Add_column": OK}),
                "Note_column_failed": append("Problems", f"@{{concat({L('title')}, ': column ', items('Each_column')?['label'], ' could not be added')}}", {"Add_column": FAIL})}, {"Condition_lookup": ANY})}, {"Condition_not_made": OK}),
    }
    types = {
        "Type_column": http("GET", "_api/web/lists/GetByTitle('Portfolio Document Repository')/fields/getbyinternalnameortitle('DocumentType')?$select=Choices", verbose=True),
        "Types_missing": query("@outputs('Document_types')", "@not(contains(coalesce(body('Type_column')?['d']?['Choices']?['results'], outputs('Document_types')), item()))", {"Type_column": ANY}),
        "Condition_types_missing": cond({"greater": ["@length(body('Types_missing'))", 0]}, {
            "Report_types": append("Report", "@{concat('Portfolio Document Repository: Document type needs the choices ', join(body('Types_missing'), ' and '), if(equals(triggerBody()?['boolean'], true), '', '. LEFT ALONE, because you did not agree to change this column. Sign-off for these types will not work until they are added'))}"),
            "Condition_add_types": cond({"and": [true("@" + CREATE), true("@triggerBody()?['boolean']")]}, {
                "Add_types": http("POST", "_api/web/lists/GetByTitle('Portfolio Document Repository')/fields/getbyinternalnameortitle('DocumentType')", None,
                                  {"__metadata": {"type": "SP.FieldChoice"}, "Choices": {"__metadata": {"type": "Collection(Edm.String)"}, "results": "@union(body('Type_column')?['d']?['Choices']?['results'], body('Types_missing'))"}},
                                  "Adds to the end of the list of choices. Keeps every choice that is there.", verbose=True, merge=True),
                "Note_types_failed": append("Problems", "Portfolio Document Repository: the new document types could not be added", {"Add_types": FAIL})}, {"Report_types": OK})}, {"Types_missing": OK}),
    }
    add_rules = {
        "Rules_now": http("GET", "_api/web/lists/GetByTitle('Document Sign-off Rules')/items?$select=DocumentType&$top=5000", {"Condition_types_missing": ANY}),
        "Types_with_rules": select("@coalesce(body('Rules_now')?['value'], json('[]'))", "@item()?['DocumentType']", {"Rules_now": ANY}),
        "Rules_to_add": query("@outputs('Sign_off_rules')", "@not(contains(body('Types_with_rules'), item()?['type']))", {"Types_with_rules": OK}),
        "Condition_rules": cond({"greater": ["@length(body('Rules_to_add'))", 0]}, {
            "Report_rules": append("Report", "@{concat('Document Sign-off Rules: ', string(length(body('Rules_to_add'))), ' rows. PMO is ', triggerBody()?['email'], ', IT Operations is ', triggerBody()?['email_1'])}"),
            "Condition_add_rules": cond({"and": [true("@" + CREATE), {"equals": ["@actions('Rules_now')?['status']", "Succeeded"]}]}, {
                "Each_rule": each("@body('Rules_to_add')", {
                    "Add_rule": http("POST", "_api/web/lists/GetByTitle('Document Sign-off Rules')/items", None, {"Title": "@{concat(items('Each_rule')?['type'], ' ', string(items('Each_rule')?['order']), ' ', items('Each_rule')?['role'])}",
                                     "DocumentType": "@items('Each_rule')?['type']", "StepOrder": "@items('Each_rule')?['order']", "SignatoryRole": "@items('Each_rule')?['role']",
                                     "ApproverEmails": "@{if(equals(items('Each_rule')?['role'], 'PMO'), triggerBody()?['email'], if(equals(items('Each_rule')?['role'], 'IT Operations'), triggerBody()?['email_1'], ''))}", "Active": True}),
                    "Note_rule_failed": append("Problems", "@{concat('Document Sign-off Rules: ', items('Each_rule')?['type'], ', ', items('Each_rule')?['role'], ' could not be added')}", {"Add_rule": FAIL})})}, {"Report_rules": OK})}, {"Rules_to_add": OK}, "A document type that already has a rule keeps the PMO's own rules."),
    }
    add_rules["Condition_rules_unread"] = cond({"and": [true("@" + CREATE), {"not": {"equals": ["@actions('Rules_now')?['status']", "Succeeded"]}}]}, {
        "Note_rules_unread": append("Problems", "Document Sign-off Rules: could not be read, so no rows were added")}, {"Condition_rules": ANY})
    read_back = {
        "Lists_now": http("GET", "_api/web/lists?$select=Title&$top=5000", {"Condition_rules_unread": ANY}, desc="Success is judged on what is on the site now."),
        "Titles_now": select("@coalesce(body('Lists_now')?['value'], json('[]'))", "@item()?['Title']", {"Lists_now": ANY}),
        "Lists_still_missing": query("@outputs('Lists_to_have')", "@not(contains(body('Titles_now'), item()?['title']))", {"Titles_now": OK}),
        "Names_still_missing": select("@body('Lists_still_missing')", "@item()?['title']", {"Lists_still_missing": OK}),
        "Condition_still_missing": cond({"and": [true("@" + CREATE), {"greater": ["@length(body('Names_still_missing'))", 0]}]}, {
            "Note_still_missing": append("Problems", "@{concat('Still not on the site: ', join(body('Names_still_missing'), ', '))}")}, {"Names_still_missing": OK}),
    }
    li = lambda v: f"@{{if(empty(variables('{v}')), '<p>Nothing.</p>', concat('<ul><li>', join(variables('{v}'), '</li><li>'), '</li></ul>'))}}"
    mail = lambda subject, body, after=None: conn("shared_office365", "SendEmailV2", {"emailMessage/To": "@{triggerOutputs()?['headers']?['x-ms-user-email']}", "emailMessage/Subject": subject, "emailMessage/Body": body, "emailMessage/Importance": "Normal"}, after)
    site = "<a href=\"@{parameters('ProjectsSiteUrl')}/_layouts/15/viewlsts.aspx\">@{parameters('ProjectsSiteUrl')}</a>"
    main = {
        "Lists_to_have": comp(list_specs(), desc="Generated from the list schemas by tools/build_setup_flow.py. Do not edit here."),
        "Document_types": comp(doc_types, {"Lists_to_have": OK}),
        "Sign_off_rules": comp(rules, {"Document_types": OK}),
        "Site_lists": http("GET", "_api/web/lists?$select=Id,Title,RootFolder/ServerRelativeUrl&$expand=RootFolder&$top=5000", {"Sign_off_rules": OK}),
        "Each_list": each("@outputs('Lists_to_have')", each_list, {"Site_lists": OK}, "One at a time and in this order, because other lists look up PMO Workstreams."),
        **{k: ({**v, "runAfter": {"Each_list": ["Succeeded", "Failed"]}} if k == "Type_column" else v) for k, v in types.items()},
        **add_rules, **read_back,
        "Condition_plan_or_result": cond(true("@" + CREATE), {
            "Email_result": mail("@{if(empty(variables('Problems')), 'Project lists: ready', 'Project lists: finished with problems')}",
                                 f"<p>Site: {site}</p><h3>Problems to fix</h3>{li('Problems')}<h3>What this run created or added, apart from any problems above</h3>{li('Report')}<p>If there were problems, fix them and run the flow again. It only adds what is still missing.</p>")},
            {"Condition_still_missing": OK}, no={
            "Email_plan": mail("Project lists: plan, nothing changed yet",
                               f"<p>Site: {site}</p><p><b>Nothing has been changed.</b></p><h3>What would be created or added</h3>{li('Report')}<h3>Problems to fix first</h3>{li('Problems')}<p>If this is right, run the flow again and choose <b>Create what is missing</b>. It never deletes anything.</p>")}),
    }
    run = "@{concat('https://make.powerautomate.com/environments/', workflow()?['tags']?['environmentName'], '/flows/', workflow()?['name'], '/runs/', workflow()?['run']?['name'])}"
    prop = lambda title, kind, hint, desc, **k: {"title": title, "type": kind, "x-ms-dynamically-added": True, "description": desc, "x-ms-content-hint": hint, **k}
    return {
        "$schema": "https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#", "contentVersion": "1.0.0.0",
        "displayName": "PC0 - Create the project lists",
        "description": "Run by hand, once for each site, by a Site Owner. Creates the PMO and project lists and the document sign-off rules on the projects site, without PowerShell. Show the plan changes nothing and emails what would be created. Create what is missing then creates it. It never deletes anything or changes an existing list, except to add document types when you agree to that.",
        "connectionReferences": {c: {"apiId": API + c} for c in ("shared_sharepointonline", "shared_office365")},
        "parameters": {"$connections": {"type": "Object", "defaultValue": {}}, "$authentication": {"type": "SecureObject", "defaultValue": {}},
                       "ProjectsSiteUrl": {"type": "String", "defaultValue": "https://{tenant}.sharepoint.com/sites/{projects-site}"}},
        "triggers": {"manual": {"type": "Request", "kind": "Button", "inputs": {"schema": {"type": "object", "properties": {
            "text": prop("What to do", "string", "TEXT", "Show the plan first. It changes nothing.", enum=["Show the plan", "Create what is missing"]),
            "email": prop("PMO signatory", "string", "EMAIL", "Signs off documents for the PMO", format="email"),
            "email_1": prop("IT Operations signatory", "string", "EMAIL", "Accepts BAU handovers", format="email"),
            "boolean": prop("Add document types", "boolean", "BOOLEAN", "Yes adds Business Case and BAU Handover to the Document type choices if the document library already exists")},
            "required": ["text", "email", "email_1", "boolean"]}}}},
        "actions": {"Initialize_Report": ini("Report"), "Initialize_Problems": ini("Problems", {"Initialize_Report": OK}),
                    "Scope_Main": {"type": "Scope", "actions": main, "runAfter": {"Initialize_Problems": OK}},
                    "Catch_run_failed": {"type": "Scope", "description": "Any error in Scope_Main that no step handled.", "actions": {
                        "Email_run_failed": mail("Project lists: the set-up stopped", f"<p>The flow stopped with an error it did not handle, so some lists may be missing.</p><p>Run: <a href=\"{run}\">@{{workflow()?['run']?['name']}}</a></p><p>Check that ProjectsSiteUrl is right and that the flow's SharePoint connection belongs to a Site Owner. Then run it again: it only adds what is missing.</p>")},
                        "runAfter": {"Scope_Main": ["Failed", "TimedOut"]}}},
    }


def main():
    text = json.dumps(build(), indent=2, ensure_ascii=False) + "\n"
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != text:
            sys.exit("flow PC0 is out of date: run python solutions/ProjectControlCentre/tools/build_setup_flow.py")
        print("Flow PC0 is up to date")
        return
    OUT.write_text(text)
    print(f"Wrote {OUT.name} ({len(text) // 1024} KB)")


if __name__ == "__main__":
    main()
