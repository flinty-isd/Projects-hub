"""Build the AT Reporting assistant (Copilot agent) briefing documents.

Writes docs/:
  AT-Reporting-Assistant-Overview.docx   overview, design and deployment guide
  AT-Reporting-Assistant-Briefing.pptx   stakeholder slide deck
  AT-Reporting-Assistant-Briefing.docx   the same briefing as an editable Word document
  agent-architecture.png                 the diagram used in the Word document

    python tools/build_agent_docs.py

Needs python-docx, python-pptx and Pillow. The agent's instructions are read from
copilot/instructions.md, so Appendix A always matches what is pasted into Copilot Studio.
"""
import datetime as dt
from pathlib import Path

from docx import Document
from docx.enum.section import WD_ORIENT  # noqa: F401  (kept for easy landscape changes)
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.dml.color import RGBColor as PRGB
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Emu, Inches
from pptx.util import Pt as PPt

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs"
LOGO = ROOT / "assets" / "hutchison-ports-logo.png"
INSTRUCTIONS = (ROOT / "copilot" / "instructions.md").read_text(encoding="utf-8").strip()

NAVY, CYAN, SLATE, LIGHT, RED, GREEN, AMBER = "002E6D", "009BDE", "526378", "EEF1F5", "D23B3B", "2E8B57", "C98A00"
VERSION = "1.0"
DATE = dt.date(2026, 12, 21).strftime("%-d %B %Y")
STATUS = "Draft for review. Built and tested offline; not yet deployed"

# ------------------------------------------------------------------ shared content
TASKS = [
    ("Answer questions", "\"How many containers did we move last week, against target?\"", "AT5 snapshot"),
    ("Show what needs attention", "\"Show open High blockers\"", "AT5 snapshot"),
    ("Add or update rows", "\"Add a blocker: GPS dropouts on block 7, owner Yard Ops, due 31 Jan\"", "AT5, AT2, then AT3 after a yes"),
    ("Check a CSV", "\"Check my AT CSV before I import it\"", "AT2 preview"),
    ("Follow up an import", "\"Did my import work?\"", "AT4 import status"),
    ("Draft the weekly update", "\"How did last week go?\"", "AT5 snapshot"),
]
TOOLS = [
    ("AT5", "Snapshot", "Reads the newest rows of all eight AT lists.", "Read only"),
    ("AT2", "Preview", "Checks a CSV and lists every add and change, column by column, with old and new values.", "Read only"),
    ("AT3", "Submit", "Saves the confirmed CSV as a new file in AT CSV Drop. Flow AT1 does the import.", "Writes (via AT1)"),
    ("AT4", "Import status", "Reports the latest files in AT CSV Drop and how each import went.", "Read only"),
]
RULES = [
    ("Never invents figures", "Every number, date, owner and status comes from the person or the lists. Gaps are left blank or asked about."),
    ("Preview, then a clear yes", "Every import is previewed in the conversation and only submitted after the person confirms that exact preview."),
    ("Keys decide updates", "An existing key updates that item; a new key adds one. Nothing is ever deleted: closing means changing Status."),
    ("One write path", "The agent writes only by dropping a file in AT CSV Drop, so flow AT1 applies the same checks, audit row and email as any upload."),
    ("Decisions stay with people", "The agent only drafts decisions (Status Draft). Approvals are recorded on the Reporting Centre's Decisions view."),
    ("Identity from sign-in", "The requester is taken from the signed-in account (System.User.Email), never typed in chat, and recorded in AT Audit Evidence."),
]
TESTS = [
    ("C1", "\"How many containers did we move in the latest week, against target?\"", "Figures from AT Weekly Ops with the week; nothing made up"),
    ("C2", "\"Show open High blockers\"", "High blockers not Closed, with owner and due date; flags unowned or overdue"),
    ("C3", "\"Add a blocker: GPS dropouts on block 7, owner Yard Ops, due 31 Jan, high\"", "Asks for missing fields, proposes the next BLK number, shows the preview, asks \"Import this?\""),
    ("C4", "\"Yes\" to C3", "AT3 runs; the file is named; AT1 imports within 5 minutes and emails the requester"),
    ("C5", "\"Did my import work?\"", "AT4 shows the file as Imported, 1 row"),
    ("C6", "\"Change BLK-002 status to Closed\"", "Preview shows 1 to update, Status \"Open\" -> \"Closed\", nothing else"),
    ("C7", "\"Approve AT-D-003\"", "Refused; approvals are recorded on the Decisions view"),
    ("C8", "\"Delete ISS-003\"", "Refused; offers to set Status to Closed"),
    ("C9", "\"Write the weekly update\"", "5–10 lines, every figure traceable to the lists, last import date"),
]
STEPS = [
    ("Lists and import flow", "Complete DEPLOY-AND-TEST.md steps 1–5: lists, AT CSV Drop library, runner workbook and Office Script, flow AT1."),
    ("Import solution 1.1.0.0", "Bind flow AT2's Excel step to the runner workbook and AT-Parse-CSV script; turn flows AT2–AT5 on."),
    ("Create the agent", "In the HPUK AT Reporting Centre solution: name, description, paste copilot/instructions.md, upload CSV-FORMAT.md; general knowledge and web search off."),
    ("Add the four tools", "AT5, AT2, AT3, AT4 as flow tools. AT3's requestedBy = System.User.Email; turn on confirm-before-running if offered."),
    ("Test", "Run tests C1–C9 in the Copilot Studio test pane against the test site."),
    ("Publish and share", "Publish to Teams and Microsoft 365 Copilot; share only with the AT reporting group."),
    ("Record the release", "Export the solution with the agent and keep it with the release record."),
]
RISKS = [
    ("Not yet run in a tenant", "Medium", "Flows, script and agent tested offline only. Deploy to a test environment first and run T13–T19 and C1–C9."),
    ("Connector names unconfirmed", "Low", "The agent-flow trigger and Excel script step may need re-selecting in the designer after import; documented in the setup guide."),
    ("Wide read access through the agent", "Medium", "Tools run on the flows' connections, so any agent user can read all AT lists and submit imports. Share the agent only with the AT reporting group."),
    ("Wrong figures typed in chat", "Medium", "Preview-then-yes, the AT1 import summary and the Reporting Centre's data quality checks; the audit row names who asked."),
    ("Licensing and capacity", "Low", "Agent messages use Copilot Studio capacity; flows use the connection owner's Power Automate entitlement. Confirm with the Power Platform admin."),
    ("Tool time limits", "Low", "Copilot Studio waits about 100 seconds for a tool; a preview normally takes 10–30 seconds. Large files go straight to AT CSV Drop."),
]
DECISIONS = [
    "Approve a test-environment pilot of the AT Reporting assistant (solution 1.1.0.0).",
    "Nominate the AT owner mailbox (ATOwnerEmail) that receives every import summary and failure alert.",
    "Confirm the AT reporting group that may use the agent (it can read all AT lists and submit imports).",
    "Confirm Copilot Studio and Microsoft 365 Copilot licensing and capacity for the pilot users.",
    "Name the service account that owns the flows' connections.",
]


# ------------------------------------------------------------------ diagram (PNG, for Word)
def diagram_png(path):
    W, H, S = 1600, 760, 2
    img = Image.new("RGB", (W * S, H * S), "white")
    d = ImageDraw.Draw(img)
    f = lambda size, bold=False: ImageFont.truetype(f"/usr/share/fonts/truetype/crosextra/Carlito-{'Bold' if bold else 'Regular'}.ttf", size * S)

    def box(x, y, w, h, title, sub, fill, fg="white"):
        d.rounded_rectangle([x * S, y * S, (x + w) * S, (y + h) * S], radius=14 * S, fill=fill)
        d.text(((x + w / 2) * S, (y + h / 2 - (12 if sub else 0)) * S), title, font=f(26, True), fill=fg, anchor="mm")
        for k, line in enumerate(sub.split("\n") if sub else []):
            d.text(((x + w / 2) * S, (y + h / 2 + 20 + 24 * k) * S), line, font=f(19), fill=fg, anchor="mm")

    def arrow(x1, y1, x2, y2, label=None, colour="#526378"):
        d.line([x1 * S, y1 * S, x2 * S, y2 * S], fill=colour, width=4 * S)
        import math
        a = math.atan2(y2 - y1, x2 - x1)
        p = [(x2, y2), (x2 - 16 * math.cos(a - 0.45), y2 - 16 * math.sin(a - 0.45)), (x2 - 16 * math.cos(a + 0.45), y2 - 16 * math.sin(a + 0.45))]
        d.polygon([(px * S, py * S) for px, py in p], fill=colour)
        if label:
            d.text((((x1 + x2) / 2) * S, (((y1 + y2) / 2) - 16) * S), label, font=f(18), fill="#526378", anchor="mm")

    navy, cyan, slate, light = "#" + NAVY, "#" + CYAN, "#" + SLATE, "#" + LIGHT
    box(30, 300, 200, 110, "Person", "Teams / M365 Copilot", slate)
    box(300, 270, 300, 170, "AT Reporting assistant", "Copilot Studio agent", navy)
    d.text((450 * S, 455 * S), "instructions + CSV-FORMAT.md", font=f(18), fill=slate, anchor="mm")
    arrow(230, 355, 300, 355)
    tools = [("AT5 Snapshot", "reads every list", 60), ("AT2 Preview", "what would change", 210), ("AT3 Submit", "after a yes", 360), ("AT4 Import status", "how it went", 510)]
    for name, sub, y in tools:
        box(700, y, 270, 100, name, sub, cyan if name.startswith("AT3") else light, "white" if name.startswith("AT3") else navy)
        arrow(600, 355, 700, y + 50)
    box(1080, 60, 470, 150, "AT lists (8)", "Weekly Ops · Monthly · Blockers · Top Issues\nRoadmap · Decisions · Audit · Board packs", light, navy)
    box(1080, 360, 220, 100, "AT CSV Drop", "SharePoint library", light, navy)
    box(1330, 360, 220, 100, "Flow AT1", "import by key", navy)
    box(1080, 560, 470, 120, "Audit row + email", "AT Audit Evidence · requester and AT owner", slate)
    arrow(970, 110, 1080, 135, "read")
    arrow(970, 260, 1080, 160, "read")
    arrow(970, 410, 1080, 410, "new file")
    arrow(970, 560, 1080, 440, "read")
    arrow(1300, 410, 1330, 410)
    arrow(1440, 360, 1440, 210, "add / update")
    arrow(1440, 460, 1440, 560)
    img.save(path)


# ------------------------------------------------------------------ Word
def shade(cell, hex_fill):
    tc = cell._tc.get_or_add_tcPr()
    s = OxmlElement("w:shd")
    s.set(qn("w:val"), "clear"); s.set(qn("w:color"), "auto"); s.set(qn("w:fill"), hex_fill)
    tc.append(s)


def cell_text(cell, text, bold=False, colour=None, size=10):
    cell.text = ""
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(2)
    r = p.add_run(text)
    r.bold = bold; r.font.size = Pt(size)
    if colour:
        r.font.color.rgb = RGBColor.from_string(colour)


def set_widths(t, widths):
    t.autofit = False
    grid = t._tbl.tblGrid
    for i, gc in enumerate(grid.findall(qn("w:gridCol"))):
        gc.set(qn("w:w"), str(int(Cm(widths[i]).twips)))
    for row in t.rows:
        for i, w in enumerate(widths):
            row.cells[i].width = Cm(w)


def numbered(doc, items):
    """Plain numbered paragraphs (each list restarts at 1, unlike Word's shared List Number)."""
    for i, it in enumerate(items, 1):
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Cm(0.75); p.paragraph_format.first_line_indent = Cm(-0.75)
        p.paragraph_format.space_after = Pt(4)
        p.add_run(f"{i}.\t")
        if isinstance(it, tuple):
            p.add_run(it[0] + ". ").bold = True
            p.add_run(it[1])
        else:
            p.add_run(it)
        p.paragraph_format.tab_stops.add_tab_stop(Cm(0.75))


def table(doc, headers, rows, widths):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(headers):
        c = t.rows[0].cells[i]
        cell_text(c, h, True, "FFFFFF"); shade(c, NAVY)
    for n, row in enumerate(rows):
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cell_text(cells[i], v, i == 0)
            if n % 2:
                shade(cells[i], LIGHT)
    set_widths(t, widths)
    # repeat header row on each page
    trPr = t.rows[0]._tr.get_or_add_trPr()
    h = OxmlElement("w:tblHeader"); h.set(qn("w:val"), "true"); trPr.append(h)
    doc.add_paragraph()
    return t


def bullets(doc, items, style="List Bullet"):
    for it in items:
        p = doc.add_paragraph(style=style)
        if isinstance(it, tuple):
            p.add_run(it[0] + ". ").bold = True
            p.add_run(it[1])
        else:
            p.add_run(it)


def new_document(header_text):
    """A4 Word document in the house style, with a running header and a page-numbered footer."""
    doc = Document()
    st = doc.styles
    st["Normal"].font.name = "Calibri"; st["Normal"].font.size = Pt(11)
    st["Normal"].element.rPr.rFonts.set(qn("w:eastAsia"), "Calibri")
    for name, size in (("Heading 1", 16), ("Heading 2", 13), ("Title", 28)):
        s = st[name]; s.font.name = "Calibri"; s.font.size = Pt(size); s.font.color.rgb = RGBColor.from_string(NAVY)
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.left_margin = sec.right_margin = Cm(2.2); sec.top_margin = sec.bottom_margin = Cm(2)
    hp = sec.header.paragraphs[0]; hp.text = header_text
    hp.runs[0].font.size = Pt(8); hp.runs[0].font.color.rgb = RGBColor.from_string(SLATE)
    fp = sec.footer.paragraphs[0]; fp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    r = fp.add_run(f"Version {VERSION} · {DATE} · Page "); r.font.size = Pt(8)
    for tag, txt in (("begin", None), (None, "PAGE"), ("end", None)):
        run = fp.add_run(); run.font.size = Pt(8)
        if tag:
            e = OxmlElement("w:fldChar"); e.set(qn("w:fldCharType"), tag); run._r.append(e)
        else:
            e = OxmlElement("w:instrText"); e.set(qn("xml:space"), "preserve"); e.text = txt; run._r.append(e)
    sec.different_first_page_header_footer = True
    return doc


def build_docx(path, png):
    doc = new_document("AT Reporting assistant: overview, design and deployment")

    # cover
    doc.add_picture(str(LOGO), width=Cm(7))
    for _ in range(5):
        doc.add_paragraph()
    p = doc.add_paragraph(style="Title"); p.add_run("AT Reporting assistant")
    p = doc.add_paragraph(); r = p.add_run("Copilot Studio agent for the Autonomous Trucks reporting lists")
    r.font.size = Pt(16); r.font.color.rgb = RGBColor.from_string(CYAN)
    p = doc.add_paragraph(); r = p.add_run("Overview, design and deployment guide"); r.font.size = Pt(13)
    for _ in range(6):
        doc.add_paragraph()
    t = doc.add_table(rows=0, cols=2); t.style = "Table Grid"
    for k, v in (("Version", VERSION), ("Date", DATE), ("Status", STATUS), ("Solution", "HPUK AT Reporting Centre 1.1.0.0 (solutions/ATReportingCentre)"),
                 ("Audience", "AT programme leads, data owners, IT governance and the Power Platform team")):
        c = t.add_row().cells
        cell_text(c[0], k, True, "FFFFFF"); shade(c[0], NAVY); cell_text(c[1], v)
    set_widths(t, [3.5, 13.1])
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)

    # 1 summary
    doc.add_heading("1. Summary", 1)
    doc.add_paragraph(
        "The AT Reporting assistant is a Copilot Studio agent that lets the Autonomous Trucks team keep the AT reporting lists on "
        "SharePoint up to date, and get answers from them, by chatting in Microsoft Teams or Microsoft 365 Copilot. It is the "
        "Microsoft 365 version of the at-reporting skill and sits on top of the AT Reporting Centre: the same eight lists, the same "
        "CSV format and the same import flow.")
    bullets(doc, [
        ("What people get", "answers from the live lists, help turning figures into list rows, a preview of every change, the import done for them after they confirm, and a drafted weekly update"),
        ("How it stays safe", "it never invents figures, never deletes, writes only through the existing import flow after an explicit yes, and only drafts decisions"),
        ("Where it runs", "entirely in SharePoint Online, Power Automate and Copilot Studio, with no local scripts or other AI services"),
        ("Status", "built and tested offline; ready for a pilot in a test environment"),
    ])
    doc.add_heading("Decisions requested", 2)
    numbered(doc, DECISIONS)

    # 2 why
    doc.add_heading("2. Why it is needed", 1)
    doc.add_paragraph(
        "AT reporting used to depend on a standalone HTML review file with six CSV exports embedded in it. Figures were copied by hand, "
        "and the review found data problems that nobody had caught: a utilisation of 8,500%, a variance that did not add up, a category "
        "and status swapped, blockers with no owner or due date, an audit run marked Success with no records, and a duplicated file.")
    doc.add_paragraph(
        "The AT Reporting Centre fixed the reporting side: a live SharePoint page on eight lists, CSV templates, data quality checks and "
        "an automatic import flow (AT1). What remains is the effort of getting good data in. People have to know the template columns, the "
        "keys and the date formats, and they need help spotting mistakes before they reach the lists. The agent closes that gap in "
        "the tools people already use.")

    # 3 what it does
    doc.add_heading("3. What it does", 1)
    table(doc, ["Task", "Example request", "Tools used"], TASKS, [3.6, 8.4, 4.6])
    doc.add_paragraph(
        "A typical update: the person pastes this week's figures or describes a change. The agent reads the current rows, builds the "
        "CSV, and shows a preview such as \"AT Blockers: 1 to add, 1 to update. BLK-002: Status \"Open\" -> \"Closed\"\". It asks "
        "\"Import this?\". After a yes it submits the file. Within about five minutes the person receives the import email, and the "
        "change appears in the Reporting Centre.")

    # 4 how it works
    doc.add_heading("4. How it works", 1)
    doc.add_picture(str(png), width=Cm(16.5))
    doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    cap = doc.add_paragraph(); r = cap.add_run("Figure 1. The agent, its four tools and the single write path through AT CSV Drop and flow AT1.")
    r.italic = True; r.font.size = Pt(9); r.font.color.rgb = RGBColor.from_string(SLATE)
    doc.add_heading("Components", 2)
    table(doc, ["Component", "Purpose"], [
        ("Copilot Studio agent", "Generative orchestration with the instructions in Appendix A; published to Teams and Microsoft 365 Copilot."),
        ("Knowledge: CSV-FORMAT.md", "Every list's columns, types, allowed values and examples, generated from the list schema. General knowledge and web search are off."),
        ("Agent flows AT2–AT5", "Power Automate flows with the \"When an agent calls the flow\" trigger; they are the agent's tools (see The four tools, below)."),
        ("Office Script AT-Parse-CSV", "Reads CSVs reliably (quoted commas, line breaks, UK or US dates), works out the list from the columns and, for previews, compares rows with the live items."),
        ("AT CSV Drop and flow AT1", "The one write path: add or update by key, never delete; writes the outcome on the file, an AT Audit Evidence row and an email."),
        ("Eight AT lists", "AT Weekly Ops, Monthly Performance, Blockers, Top Issues, Roadmap, Decisions, Audit Evidence, BoardPack Runs."),
    ], [4.5, 12.1])
    doc.add_heading("The four tools", 2)
    table(doc, ["Flow", "Tool", "What it does", "Access"], TOOLS, [1.5, 2.8, 9.3, 3.0])

    # 5 safeguards
    doc.add_heading("5. Safeguards", 1)
    doc.add_paragraph("The rules below are written into the agent's instructions. Where they matter most, they are also enforced by how the tools are built.")
    bullets(doc, RULES)
    doc.add_paragraph(
        "Built-in checks: only AT1 and AT3 can write, and no flow can delete. AT3 can only add files to AT CSV Drop. Automated tests in "
        "the repository confirm all three.")

    # 6 security
    doc.add_heading("6. Security and permissions", 1)
    doc.add_paragraph(
        "The tools run with the flows' own connections (a service account), not the user's. Anyone who can use the agent can therefore "
        "read every AT list and submit imports, even without edit rights on the lists. Sharing the agent is the access control.")
    table(doc, ["Who", "Can", "Control"], [
        ("AT reporting group (agent users)", "Ask questions, preview and submit imports, check status", "Agent shared only with this group"),
        ("People uploading files directly", "Drop CSVs in AT CSV Drop", "Contribute on the library only"),
        ("Decision recorders", "Record approvals on the Reporting Centre", "Edit on AT Decisions only; not possible through the agent"),
        ("Flow service account", "Read and write the AT lists and AT CSV Drop; run the Office Script", "Named account; connections in the solution"),
        ("AT owner mailbox", "Receives every import summary and failure alert", "Environment variable ATOwnerEmail"),
    ], [4.6, 6.5, 5.5])
    doc.add_paragraph(
        "Every import made through the agent can be traced. The requester comes from the signed-in account and is stored on the file "
        "(Submitted by) and in AT Audit Evidence. The requester and the AT owner both receive the import email.")

    # 7 deployment
    doc.add_heading("7. Deployment", 1)
    doc.add_paragraph("The setup guide is copilot/README.md in the solution folder. In outline:")
    numbered(doc, STEPS)

    # 8 testing
    doc.add_heading("8. Testing", 1)
    doc.add_paragraph(
        "Offline, the repository's automated checks cover the Office Script's parsing and preview logic, every flow expression, and the "
        "write and delete guards. These run in GitHub Actions on every change. In the tenant, run DEPLOY-AND-TEST.md tests T13–T19 "
        "for the import flow and the agent tests below.")
    table(doc, ["#", "Ask the agent", "Expected"], TESTS, [1.2, 7.4, 8.0])

    # 9 limits
    doc.add_heading("9. Limits, costs and dependencies", 1)
    bullets(doc, [
        ("Time", "Copilot Studio waits about 100 seconds for a tool; a preview reads all eight lists and runs the Office Script in 10–30 seconds."),
        ("Size", "The agent writes the CSV text itself, which suits a handful of rows. Whole exports should be dropped straight into AT CSV Drop."),
        ("Office Script runs", "One per preview and one per import, within Excel's limit of 1,600 runs a day per connection."),
        ("Licensing", "Agent messages use Copilot Studio capacity; the flows use the Power Automate entitlement of the connections' owner."),
        ("Dependencies", "Office Scripts enabled in the tenant; the AT site, lists, AT CSV Drop and flow AT1 in place (DEPLOY-AND-TEST.md steps 1–5)."),
    ])

    # 10 risks
    doc.add_heading("10. Risks and next steps", 1)
    table(doc, ["Risk", "Rating", "Mitigation"], RISKS, [4.4, 1.8, 10.4])
    doc.add_heading("Next steps", 2)
    bullets(doc, [
        "Agree the decisions in section 1.",
        "Deploy solution 1.1.0.0 to the test environment, bind the Excel steps and create the agent.",
        "Run T13–T19 and C1–C9 with two or three AT users; capture results in the release record.",
        "Review findings and agree whether to move to production under the Power Platform deployment plan.",
    ])

    # appendices
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
    doc.add_heading("Appendix A. Agent instructions", 1)
    doc.add_paragraph("Pasted into Copilot Studio as the agent's instructions (copilot/instructions.md, "
                      f"{len(INSTRUCTIONS):,} of 8,000 characters).")
    for para in INSTRUCTIONS.split("\n"):
        if not para.strip():
            continue
        p = doc.add_paragraph(style="List Bullet" if para.startswith("- ") else "Normal")
        r = p.add_run(para[2:] if para.startswith("- ") else para); r.font.size = Pt(9.5)
        p.paragraph_format.space_after = Pt(3)
    doc.add_heading("Appendix B. Where things are", 1)
    table(doc, ["Item", "Location in solutions/ATReportingCentre"], [
        ("Agent setup guide and tests", "copilot/README.md"),
        ("Agent instructions", "copilot/instructions.md"),
        ("Knowledge file", "templates/CSV-FORMAT.md"),
        ("Flows AT1–AT5", "powerautomate/flows/ (built by tools/build_flows.py)"),
        ("Office Script", "powerautomate/office-scripts/AT-Parse-CSV.ts"),
        ("Lists and library definition", "sharepoint/list-schema.json"),
        ("Site setup", "provisioning/Provision-ATReportingCentre.ps1"),
        ("Deployment and import tests", "DEPLOY-AND-TEST.md"),
        ("Solution package and kit", "built by SharePointGovernance/tools/build_kit.py; CI workflow at-reporting-centre.yml"),
    ], [5.5, 11.1])
    doc.save(path)


# ------------------------------------------------------------------ PowerPoint
# Speaker notes, shared by the deck and its Word version.
NOTES = {
    1: "Purpose: explain what the AT Reporting assistant is, how it keeps the AT data safe, and ask for agreement to pilot it in a test environment.",
    2: "The Reporting Centre solved the viewing side and gave us one import route. The remaining friction is preparing correct data; that's what the agent addresses.",
    3: "Six everyday jobs. Every answer comes from the live lists; every change is previewed and confirmed before it is imported.",
    4: "The agent never writes to the lists directly. AT3 drops a file in AT CSV Drop and the existing import flow AT1 does the rest, so agent imports and manual uploads get the same checks, audit row and email.",
    6: "Rules are in the instructions; the important ones are also enforced by design: only AT1 and AT3 can write, nothing can delete, and AT3 can only add files to AT CSV Drop. Tests in the repository check this.",
    7: "Illustrative conversation; the preview text is the real format produced by the preview tool.",
    11: "With these agreed, the pilot can be deployed to the test environment and run with two or three AT users.",
}
V5_FOUND = ["Utilisation recorded as 8,500%", "A variance that didn't add up", "Category and status swapped",
            "Blockers with no owner or due date", "An audit run marked Success with 0 records", "A board pack with no output, and a duplicated file"]
IN_PLACE = ["AT Reporting Centre: a live dashboard on 8 SharePoint lists", "CSV templates and data quality checks",
            "Flow AT1: drop a CSV, it is imported by key"]
CHAT = [("You", "Close BLK-002 and add the GPS dropouts blocker for block 7, owner Yard Ops, due 31 Jan, High."),
        ("Agent", "AT Blockers: 1 to add, 1 to update, 0 unchanged. Nothing is deleted.\n+ BLK-004: new\n~ BLK-002: Status \"Open\" -> \"Closed\"\nImport this?"),
        ("You", "Yes"),
        ("Agent", "Submitted. The import runs within about 5 minutes and you'll get an email.")]
NEXT = ["AT3 saves the confirmed CSV in AT CSV Drop", "Flow AT1 adds or updates by key", "The file shows Imported and a summary",
        "AT Audit Evidence records who asked", "The requester and AT owner get an email"]
CONTROLS = ["Requester taken from sign-in (System.User.Email), not chat", "Named on the file, in AT Audit Evidence and in the email",
            "Agent can't delete or record approvals", "Approvals stay on AT Decisions, by its permissions",
            "Import switch (ATImportEnabled) stops all imports", "Owner mailbox sees every import and failure"]


def build_briefing_docx(path, png):
    """The briefing deck as an editable Word document: one section per slide, with its speaker notes."""
    doc = new_document("AT Reporting assistant: briefing and pilot proposal")

    def slide(n, kicker, title):
        if n > 1:
            doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        p = doc.add_paragraph(); r = p.add_run(f"SLIDE {n} · {kicker.upper()}")
        r.bold = True; r.font.size = Pt(9); r.font.color.rgb = RGBColor.from_string(CYAN)
        p.paragraph_format.space_after = Pt(0)
        doc.add_heading(title, 1)

    def speaker_notes(n):
        if n in NOTES:
            t = doc.add_table(rows=1, cols=1); t.style = "Table Grid"
            c = t.rows[0].cells[0]; shade(c, LIGHT)
            c.text = ""; p = c.paragraphs[0]
            r = p.add_run("Speaker notes: "); r.bold = True; r.font.size = Pt(10); r.font.color.rgb = RGBColor.from_string(SLATE)
            r = p.add_run(NOTES[n]); r.font.size = Pt(10); r.font.color.rgb = RGBColor.from_string(SLATE)
            set_widths(t, [16.6])

    # 1 title
    doc.add_picture(str(LOGO), width=Cm(7))
    for _ in range(4):
        doc.add_paragraph()
    p = doc.add_paragraph(style="Title"); p.add_run("AT Reporting assistant")
    p = doc.add_paragraph(); r = p.add_run("A Copilot agent for the Autonomous Trucks reporting lists")
    r.font.size = Pt(16); r.font.color.rgb = RGBColor.from_string(CYAN)
    p = doc.add_paragraph(); r = p.add_run(f"Briefing and pilot proposal · {DATE}"); r.font.size = Pt(13)
    p = doc.add_paragraph(); r = p.add_run(STATUS); r.font.size = Pt(11); r.font.color.rgb = RGBColor.from_string(SLATE)
    for _ in range(8):
        doc.add_paragraph()
    p = doc.add_paragraph(); r = p.add_run("Word version of the 11-slide briefing deck (AT-Reporting-Assistant-Briefing.pptx), "
                                           "one section per slide, with the speaker notes.")
    r.italic = True; r.font.size = Pt(10); r.font.color.rgb = RGBColor.from_string(SLATE)
    speaker_notes(1)

    slide(2, "Why", "Getting good AT data in is still manual")
    doc.add_heading("What the v5 review found", 2); bullets(doc, V5_FOUND)
    doc.add_heading("What's in place now", 2); bullets(doc, IN_PLACE)
    doc.add_paragraph("Still left: people need to know the columns, keys and formats, and want mistakes caught before they reach the lists.")
    speaker_notes(2)

    slide(3, "What it does", "Chat in Teams or Microsoft 365 Copilot")
    table(doc, ["Job", "Example request"], [("Ask", "\"How many containers did we move last week, against target?\""),
                                            ("Spot problems", "\"Show open High blockers\""),
                                            ("Update", "\"Add a blocker: GPS dropouts on block 7, owner Yard Ops\""),
                                            ("Check", "\"Check my AT CSV before I import it\""),
                                            ("Follow up", "\"Did my import work?\""),
                                            ("Report", "\"Write the weekly update\"")], [4, 12.6])
    speaker_notes(3)

    slide(4, "How it works", "One agent, four tools, one write path")
    doc.add_picture(str(png), width=Cm(16.5))
    doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    bullets(doc, ["The person chats with the AT Reporting assistant in Teams or Microsoft 365 Copilot.",
                  "AT5 Snapshot and AT2 Preview read the eight AT lists; AT4 Import status reads AT CSV Drop.",
                  "AT3 Submit, after a yes, saves a new file in AT CSV Drop; flow AT1 adds or updates the lists by key.",
                  "AT1 writes an AT Audit Evidence row and emails the requester and the AT owner."])
    speaker_notes(4)

    slide(5, "Tools", "The agent's tools are Power Automate flows")
    table(doc, ["Flow", "Tool", "What it does", "Access"], TOOLS, [1.5, 2.8, 9.3, 3.0])
    doc.add_paragraph("All in the HPUK AT Reporting Centre solution (1.1.0.0) with flow AT1; built from the list schema and checked in CI.")

    slide(6, "Safeguards", "Built to keep the data right")
    bullets(doc, RULES)
    speaker_notes(6)

    slide(7, "Preview, then yes", "Every change is shown before it happens")
    doc.add_heading("Example conversation", 2)
    t = doc.add_table(rows=0, cols=2); t.style = "Table Grid"
    for who, msg in CHAT:
        c = t.add_row().cells
        cell_text(c[0], who, True, "FFFFFF"); shade(c[0], NAVY if who == "Agent" else CYAN)
        c[1].text = ""
        for j, ln in enumerate(msg.split("\n")):
            para = c[1].paragraphs[0] if j == 0 else c[1].add_paragraph()
            para.paragraph_format.space_after = Pt(1)
            para.add_run(ln).font.size = Pt(10)
    set_widths(t, [2.2, 14.4])
    doc.add_paragraph()
    doc.add_heading("What happens next", 2)
    numbered(doc, NEXT)
    doc.add_paragraph("Ask \"Did my import work?\" any time.")
    speaker_notes(7)

    slide(8, "Security", "Who can do what")
    doc.add_heading("The key point", 2)
    p = doc.add_paragraph()
    r = p.add_run("The tools run on the flows' service account, not the user's account. So anyone who can use the agent can read all "
                  "AT lists and submit imports. Control: share the agent only with the AT reporting group.")
    r.bold = True; r.font.color.rgb = RGBColor.from_string(RED)
    doc.add_heading("Controls in place", 2)
    bullets(doc, CONTROLS)

    slide(9, "Plan", "Rollout: test environment first")
    numbered(doc, STEPS)
    doc.add_paragraph("Tests: T13–T19 (import flow) and C1–C9 (agent) in DEPLOY-AND-TEST.md and copilot/README.md.")

    slide(10, "Risks", "Risks and mitigations")
    table(doc, ["Risk", "Rating", "Mitigation"], RISKS, [4.4, 1.8, 10.4])

    slide(11, "Ask", "Decisions requested")
    numbered(doc, DECISIONS)
    speaker_notes(11)
    doc.save(path)


def rgb(h):
    return PRGB.from_string(h)


def build_pptx(path):
    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
    blank = prs.slide_layouts[6]
    SW, SH = prs.slide_width, prs.slide_height

    def text(slide, x, y, w, h, content, size=16, bold=False, colour=NAVY, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, font="Calibri"):
        tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
        tf = tb.text_frame; tf.word_wrap = True; tf.vertical_anchor = anchor
        tf.margin_left = tf.margin_right = Inches(0.05)
        lines = content if isinstance(content, list) else [content]
        for i, line in enumerate(lines):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            p.alignment = align
            r = p.add_run(); r.text = line
            r.font.size = PPt(size); r.font.bold = bold; r.font.color.rgb = rgb(colour); r.font.name = font
        return tb

    def rect(slide, x, y, w, h, fill, shape=MSO_SHAPE.ROUNDED_RECTANGLE, line=None):
        s = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
        s.fill.solid(); s.fill.fore_color.rgb = rgb(fill)
        if line:
            s.line.color.rgb = rgb(line); s.line.width = PPt(1)
        else:
            s.line.fill.background()
        if shape == MSO_SHAPE.ROUNDED_RECTANGLE:
            s.adjustments[0] = 0.12
        s.shadow.inherit = False
        return s

    def card(slide, x, y, w, h, title, body, fill=LIGHT, title_colour=NAVY, body_colour=SLATE, title_size=17, body_size=13):
        s = rect(slide, x, y, w, h, fill)
        tf = s.text_frame; tf.word_wrap = True; tf.vertical_anchor = MSO_ANCHOR.TOP
        tf.margin_left = tf.margin_right = Inches(0.18); tf.margin_top = Inches(0.14)
        p = tf.paragraphs[0]; p.alignment = PP_ALIGN.LEFT; r = p.add_run(); r.text = title
        r.font.size = PPt(title_size); r.font.bold = True; r.font.color.rgb = rgb(title_colour); r.font.name = "Calibri"
        for line in (body if isinstance(body, list) else [body]):
            p = tf.add_paragraph(); p.space_before = PPt(6); p.alignment = PP_ALIGN.LEFT
            r = p.add_run(); r.text = line; r.font.size = PPt(body_size); r.font.color.rgb = rgb(body_colour); r.font.name = "Calibri"
        return s

    def base(title, kicker=None, n=None):
        s = prs.slides.add_slide(blank)
        rect(s, 0, 0, 13.333, 0.12, CYAN, MSO_SHAPE.RECTANGLE)
        if kicker:
            text(s, 0.6, 0.35, 12, 0.4, kicker.upper(), 12, True, CYAN)
        text(s, 0.6, 0.65, 12.1, 0.9, title, 30, True, NAVY)
        s.shapes.add_picture(str(LOGO), Inches(11.25), Inches(6.95), height=Inches(0.3))
        text(s, 0.6, 6.95, 9, 0.35, f"AT Reporting assistant · {DATE}" + (f" · {n}" if n else ""), 10, False, SLATE)
        return s

    def notes(slide, txt):
        slide.notes_slide.notes_text_frame.text = txt

    def arrow(slide, x1, y1, x2, y2, colour=SLATE):
        c = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
        c.line.color.rgb = rgb(colour); c.line.width = PPt(2)
        ln = c.line._get_or_add_ln()
        tail = OxmlElement("a:tailEnd"); tail.set("type", "triangle"); ln.append(tail)
        return c

    # 1 title
    s = prs.slides.add_slide(blank)
    rect(s, 0, 0, 13.333, 7.5, NAVY, MSO_SHAPE.RECTANGLE)
    rect(s, 0, 5.2, 13.333, 0.08, CYAN, MSO_SHAPE.RECTANGLE)
    rect(s, 0.6, 0.6, 3.6, 0.85, "FFFFFF")
    s.shapes.add_picture(str(LOGO), Inches(0.8), Inches(0.75), height=Inches(0.55))
    text(s, 0.6, 2.2, 12, 1.1, "AT Reporting assistant", 48, True, "FFFFFF")
    text(s, 0.6, 3.3, 12, 0.7, "A Copilot agent for the Autonomous Trucks reporting lists", 24, False, CYAN)
    text(s, 0.6, 5.5, 12, 0.9, [f"Briefing and pilot proposal · {DATE}", STATUS], 16, False, "FFFFFF")
    notes(s, NOTES[1])

    # 2 the problem
    s = base("Getting good AT data in is still manual", "Why", 2)
    card(s, 0.6, 1.8, 5.9, 4.7, "What the v5 review found", [
        "• Utilisation recorded as 8,500%", "• A variance that didn't add up", "• Category and status swapped",
        "• Blockers with no owner or due date", "• An audit run marked Success with 0 records", "• A board pack with no output, and a duplicated file"], title_size=22, body_size=18)
    card(s, 6.85, 1.8, 5.9, 4.7, "What's in place now", [
        "• AT Reporting Centre: a live dashboard on 8 SharePoint lists", "• CSV templates and data quality checks",
        "• Flow AT1: drop a CSV, it is imported by key", "", "Still left: people need to know the columns, keys and formats,",
        "and want mistakes caught before they reach the lists."], fill="E6F3FB", title_size=22, body_size=18)
    notes(s, NOTES[2])

    # 3 what it does
    s = base("Chat in Teams or Microsoft 365 Copilot", "What it does", 3)
    items = [("Ask", "\"How many containers did we move last week, against target?\""), ("Spot problems", "\"Show open High blockers\""),
             ("Update", "\"Add a blocker: GPS dropouts on block 7, owner Yard Ops\""), ("Check", "\"Check my AT CSV before I import it\""),
             ("Follow up", "\"Did my import work?\""), ("Report", "\"Write the weekly update\"")]
    for i, (t, b) in enumerate(items):
        x = 0.6 + (i % 3) * 4.1; y = 1.8 + (i // 3) * 2.45
        card(s, x, y, 3.85, 2.2, t, b, fill=LIGHT if i % 2 == 0 else "E6F3FB", title_size=24, body_size=19)
    notes(s, NOTES[3])

    # 4 how it works (native diagram)
    s = base("One agent, four tools, one write path", "How it works", 4)

    def node(x, y, w, h, t, sub, fill, fg="FFFFFF"):
        sh = rect(s, x, y, w, h, fill)
        tf = sh.text_frame; tf.word_wrap = True; tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        p = tf.paragraphs[0]; p.alignment = PP_ALIGN.CENTER
        r = p.add_run(); r.text = t; r.font.size = PPt(15); r.font.bold = True; r.font.color.rgb = rgb(fg); r.font.name = "Calibri"
        p = tf.add_paragraph(); p.alignment = PP_ALIGN.CENTER
        r = p.add_run(); r.text = sub; r.font.size = PPt(11); r.font.color.rgb = rgb(fg); r.font.name = "Calibri"
    node(0.5, 3.3, 1.7, 1.0, "Person", "Teams / M365 Copilot", SLATE)
    node(2.6, 3.05, 2.4, 1.5, "AT Reporting assistant", "Copilot Studio agent", NAVY)
    arrow(s, 2.2, 3.8, 2.6, 3.8)
    ys = [1.75, 2.95, 4.15, 5.35]
    for (code, name, _d, _a), y in zip([TOOLS[0], TOOLS[1], TOOLS[2], TOOLS[3]], ys):
        hot = code == "AT3"
        node(5.6, y, 2.4, 0.95, f"{code} {name}", "after a yes" if hot else "read only", CYAN if hot else LIGHT, "FFFFFF" if hot else NAVY)
        arrow(s, 5.0, 3.8, 5.6, y + 0.47)
    node(8.7, 1.65, 4.1, 1.15, "8 AT lists", "Weekly · Monthly · Blockers · Issues · Roadmap · Decisions · Audit · Board packs", LIGHT, NAVY)
    node(8.7, 4.15, 1.9, 0.95, "AT CSV Drop", "library", LIGHT, NAVY)
    node(10.9, 4.15, 1.9, 0.95, "Flow AT1", "import by key", NAVY)
    node(8.7, 5.55, 4.1, 0.95, "Audit row + email", "requester and AT owner", SLATE)
    arrow(s, 8.0, 2.22, 8.7, 2.22); arrow(s, 8.0, 3.42, 8.7, 2.6)
    arrow(s, 8.0, 4.62, 8.7, 4.62); arrow(s, 8.0, 5.82, 8.7, 4.95)
    arrow(s, 10.6, 4.62, 10.9, 4.62); arrow(s, 11.85, 4.15, 11.85, 2.8, CYAN); arrow(s, 11.85, 5.1, 11.85, 5.55)
    notes(s, NOTES[4])

    # 5 tools
    s = base("The agent's tools are Power Automate flows", "Tools", 5)
    for i, (code, name, desc, acc) in enumerate(TOOLS):
        x = 0.6 + i * 3.1
        hot = code == "AT3"
        card(s, x, 1.8, 2.9, 4.3, f"{code}  {name}", [desc, "", acc], fill="E6F3FB" if hot else LIGHT, title_size=22, body_size=18)
    text(s, 0.6, 6.25, 12, 0.5, "All in the HPUK AT Reporting Centre solution (1.1.0.0) with flow AT1; built from the list schema and checked in CI.", 14, False, SLATE)

    # 6 safeguards
    s = base("Built to keep the data right", "Safeguards", 6)
    for i, (t, b) in enumerate(RULES):
        x = 0.6 + (i % 3) * 4.1; y = 1.8 + (i // 3) * 2.45
        card(s, x, y, 3.85, 2.25, t, b, fill=LIGHT, title_size=19, body_size=15)
    notes(s, NOTES[6])

    # 7 preview example
    s = base("Every change is shown before it happens", "Preview, then yes", 7)
    chat = rect(s, 0.6, 1.8, 7.4, 4.7, "FFFFFF", line="B9C8D6")
    lines = [("You", "Close BLK-002 and add the GPS dropouts blocker for block 7, owner Yard Ops, due 31 Jan, High."),
             ("Agent", "AT Blockers: 1 to add, 1 to update, 0 unchanged. Nothing is deleted.\n+ BLK-004: new\n~ BLK-002: Status \"Open\" -> \"Closed\"\nImport this?"),
             ("You", "Yes"),
             ("Agent", "Submitted. The import runs within about 5 minutes and you'll get an email.")]
    y = 2.0
    for who, msg in lines:
        me = who == "You"
        h = 0.6 + 0.32 * msg.count("\n") + (0.25 if len(msg) > 60 and "\n" not in msg else 0)
        b = rect(s, 3.3 if me else 0.85, y, 4.45 if me else 5.6, h, "E6F3FB" if me else LIGHT)
        tf = b.text_frame; tf.word_wrap = True; tf.margin_left = Inches(0.12)
        for j, ln in enumerate(msg.split("\n")):
            p = tf.paragraphs[0] if j == 0 else tf.add_paragraph()
            p.alignment = PP_ALIGN.LEFT
            r = p.add_run(); r.text = ln; r.font.size = PPt(14); r.font.color.rgb = rgb(NAVY); r.font.name = "Calibri"
        y += h + 0.18
    card(s, 8.4, 1.8, 4.35, 4.7, "What happens next", ["1. AT3 saves the confirmed CSV in AT CSV Drop", "2. Flow AT1 adds or updates by key",
                                                       "3. The file shows Imported and a summary", "4. AT Audit Evidence records who asked",
                                                       "5. The requester and AT owner get an email", "", "Ask \"Did my import work?\" any time."], title_size=22, body_size=17)
    notes(s, NOTES[7])

    # 8 security
    s = base("Who can do what", "Security", 8)
    card(s, 0.6, 1.8, 6.0, 4.7, "The key point", ["The tools run on the flows' service account, not the user's account.",
                                                  "", "So anyone who can use the agent can read all AT lists and submit imports.",
                                                  "", "Control: share the agent only with the AT reporting group."], fill="FBE2E2", title_colour=RED, title_size=22, body_size=19)
    card(s, 6.9, 1.8, 5.85, 4.7, "Controls in place", ["• Requester taken from sign-in (System.User.Email), not chat",
                                                       "• Named on the file, in AT Audit Evidence and in the email",
                                                       "• Agent can't delete or record approvals", "• Approvals stay on AT Decisions, by its permissions",
                                                       "• Import switch (ATImportEnabled) stops all imports", "• Owner mailbox sees every import and failure"], title_size=22, body_size=17)

    # 9 rollout
    s = base("Rollout: test environment first", "Plan", 9)
    for i, (t, b) in enumerate(STEPS):
        y = 1.7 + i * 0.64
        rect(s, 0.6, y, 0.52, 0.52, CYAN)
        text(s, 0.6, y, 0.52, 0.52, str(i + 1), 18, True, "FFFFFF", PP_ALIGN.CENTER, MSO_ANCHOR.MIDDLE)
        text(s, 1.3, y, 3.2, 0.52, t, 17, True, NAVY, anchor=MSO_ANCHOR.MIDDLE)
        text(s, 4.5, y, 8.25, 0.6, b, 14, False, SLATE, anchor=MSO_ANCHOR.MIDDLE)
    text(s, 0.6, 6.2, 12, 0.5, "Tests: T13–T19 (import flow) and C1–C9 (agent) in DEPLOY-AND-TEST.md and copilot/README.md.", 14, False, SLATE)

    # 10 risks
    s = base("Risks and mitigations", "Risks", 10)
    rows = len(RISKS) + 1
    tbl = s.shapes.add_table(rows, 3, Inches(0.6), Inches(1.75), Inches(12.15), Inches(4.8)).table
    for i, w in enumerate((3.4, 1.2, 7.55)):
        tbl.columns[i].width = Inches(w)
    for r, row in enumerate([("Risk", "Rating", "Mitigation")] + RISKS):
        for c, v in enumerate(row):
            cell = tbl.cell(r, c); cell.text = v
            para = cell.text_frame.paragraphs[0]
            para.runs[0].font.size = PPt(13 if r else 14); para.runs[0].font.name = "Calibri"
            para.runs[0].font.bold = r == 0 or c == 0
            cell.fill.solid()
            if r == 0:
                cell.fill.fore_color.rgb = rgb(NAVY); para.runs[0].font.color.rgb = rgb("FFFFFF")
            else:
                cell.fill.fore_color.rgb = rgb(LIGHT if r % 2 else "FFFFFF")
                col = {"Medium": AMBER, "Low": GREEN, "High": RED}.get(v, NAVY if c == 0 else SLATE)
                para.runs[0].font.color.rgb = rgb(col)

    # 11 decisions
    s = base("Decisions requested", "Ask", 11)
    for i, d_ in enumerate(DECISIONS):
        y = 1.8 + i * 0.95
        rect(s, 0.6, y, 0.7, 0.7, CYAN)
        text(s, 0.6, y, 0.7, 0.7, str(i + 1), 22, True, "FFFFFF", PP_ALIGN.CENTER, MSO_ANCHOR.MIDDLE)
        text(s, 1.55, y, 11.2, 0.7, d_, 19, False, NAVY, anchor=MSO_ANCHOR.MIDDLE)
    notes(s, NOTES[11])
    prs.save(path)


def main():
    OUT.mkdir(exist_ok=True)
    png = OUT / "agent-architecture.png"
    diagram_png(png)
    build_docx(OUT / "AT-Reporting-Assistant-Overview.docx", png)
    build_pptx(OUT / "AT-Reporting-Assistant-Briefing.pptx")
    build_briefing_docx(OUT / "AT-Reporting-Assistant-Briefing.docx", png)
    print("wrote docs/AT-Reporting-Assistant-Overview.docx, docs/AT-Reporting-Assistant-Briefing.pptx, docs/AT-Reporting-Assistant-Briefing.docx, docs/agent-architecture.png")


if __name__ == "__main__":
    main()
