/* The build file: one JSON file holding everything to create in the projects site for one project.
   The flow (powerautomate/) and the script (New-ProjectInSharePoint.ps1) both read it and create the same things:
   a PMO Workstreams row, rows in the shared lists, a document folder, filtered views and a page in Site Pages.
   Row bodies are ready-made REST bodies. Tokens are filled in on the site:
   "@@WS@@" workstream ID, "@@PM@@" "@@SPONSOR@@" "@@SERVICE@@" user IDs (or null), @@WSID@@, @@SITE@@, @@LIST:x@@, @@VIEW:x@@. */
const PM_LISTS = { plan: 'Project Plan', budget: 'Project Budget', benefits: 'Project Benefits', suppliers: 'Project Suppliers', stakeholders: 'Project Stakeholders', comms: 'Project Communications', raci: 'Project RACI', resources: 'Project Resources', reqs: 'Project Requirements', gates: 'Project Gates', handover: 'Project Handover', lessons: 'Project Lessons', reports: 'Project Weekly Reports' };
const PMO_LISTS = { raid: 'Master RAID Log', actions: 'Action and Decision Tracker', decisions: 'Action and Decision Tracker', changes: 'Change Requests' };
const LIST_URLS = { 'Master RAID Log': 'Lists/MasterRAIDLog', 'Action and Decision Tracker': 'Lists/ActionDecisionTracker', 'Change Requests': 'Lists/ChangeRequests' };
const listUrl = l => LIST_URLS[l] || 'Lists/' + l.replace(/\W/g, '');
const spName = k => 'Pm' + k[0].toUpperCase() + k.slice(1);
const spTitleCol = r => r.cols.find(c => c.k === 'title').t !== 'note';

/** The 13 project lists and the request library, in the repository's list-schema format. */
function pmSchema() {
  const type = { text: 'Text', deps: 'Text', note: 'Note', date: 'DateTime', num: 'Number', money: 'Number', pct: 'Number', choice: 'Choice' };
  const field = c => ({ internalName: spName(c.k), displayName: c.l, type: type[c.t], required: false, ...(c.t === 'choice' ? { choices: c.o, ...(c.def ? { default: c.def } : {}) } : {}), ...(c.t === 'date' ? { format: 'DateOnly' } : {}), ...(c.hint ? { notes: c.hint } : {}) });
  const key = [{ internalName: 'ProjectID', displayName: 'Project ID', type: 'Text', required: true, indexed: true, notes: 'The project code, the same as Workstream code in PMO Workstreams. e.g. PRJ-2027-001.' }, { internalName: 'ProjectRef', displayName: 'Project reference', type: 'Text', required: false, indexed: true, notes: 'Project ID and item reference, e.g. PRJ-2027-001 T-004. Written by the build; stops a repeat run adding the row twice.' }];
  return [
    { listTitle: 'Project Build Requests', url: 'ProjectBuildRequests', template: 'DocumentLibrary', builtinColumns: ['{IsFolder}', '{Path}', '{FilenameWithExtension}'], listDescription: 'Upload a build file from the Project Control Centre here to ask for a project to be set up on this site.',
      fields: [{ internalName: 'BuildStatus', displayName: 'Build status', type: 'Choice', required: false, choices: ['Submitted', 'Waiting for approval', 'Building', 'Ready', 'Declined', 'Not valid', 'Failed'], default: 'Submitted', indexed: true, notes: 'Written by flow PC1. To try again, set it back to Submitted.' },
        { internalName: 'ProjectID', displayName: 'Project ID', type: 'Text', required: false, flowManaged: true }, { internalName: 'BuildNote', displayName: 'Build note', type: 'Note', required: false, flowManaged: true, notes: 'What happened, and what to do next.' }, { internalName: 'ProjectPage', displayName: 'Project page', type: 'URL', required: false, flowManaged: true }] },
    ...Object.entries(PM_LISTS).map(([k, listTitle]) => { const r = REG[k], cols = r.cols.filter(c => c.k !== 'title' || !spTitleCol(r)); return { listTitle, url: listUrl(listTitle), template: 'GenericList', listDescription: r.help, fields: [{ internalName: 'Title', displayName: spTitleCol(r) ? r.cols.find(c => c.k === 'title').l : 'Report', type: 'Text', required: true }, ...key, ...cols.map(field)] }; }),
  ];
}

/** A date-only value as SharePoint stores it: midnight in the UK, in UTC. */
function ukMidnight(s) {
  const [y, m, d] = s.split('-').map(Number), at = new Date(Date.UTC(y, m - 1, d));
  const lastSun = mo => { const x = new Date(Date.UTC(y, mo + 1, 0)); x.setUTCDate(x.getUTCDate() - x.getUTCDay()); return x; };
  return new Date(+at - (at > lastSun(2) && at <= lastSun(9) ? 36e5 : 0)).toISOString().replace('.000', '');
}
const cut = (s, n = 255) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const isEmail = s => /^[^\s@;|'"<>]+@[^\s@;|'"<>]+\.[^\s@;|'"<>]+$/.test(s || '');

function rowBody(k, r, p) {
  const who = n => !n ? null : n === p.pm && p.pmEmail ? '@@PM@@' : n === p.sponsor && p.sponsorEmail ? '@@SPONSOR@@' : n === p.service && p.serviceEmail ? '@@SERVICE@@' : null;
  // a name with no account can't go in a person column, so it is kept in the text
  const note = (...parts) => [...parts, r.owner && !who(r.owner) ? `Owner: ${r.owner}` : ''].filter(Boolean).join('\n'), on = d => isDate(d) ? ukMidnight(d) : null, ref = `${p.id} ${r.id}`;
  if (k === 'raid') return { Title: cut(r.title), RAIDType: r.type, WorkstreamId: '@@WS@@', Description: note(r.desc, r.prob && r.impact ? `Probability ${r.prob}, impact ${r.impact}` : ''), RAGRating: r.rag, OwnerId: who(r.owner), Status: r.status, TargetResolutionDate: on(r.due), Mitigation: r.mitigation || '', ProjectRef: ref };
  if (k === 'actions') return { Title: cut(r.title), Category: 'Action', WorkstreamId: '@@WS@@', AssignedOwnerId: who(r.owner), DecisionForum: 'Workstream', Status: r.status, DueDate: on(r.due), DecisionOutcome: note(r.notes, r.raised ? `Raised at: ${r.raised}` : '', r.related ? `Related item: ${r.related}` : ''), ProjectRef: ref };
  if (k === 'decisions') return { Title: cut(r.title), Category: r.status, WorkstreamId: '@@WS@@', AssignedOwnerId: who(r.owner), DecisionForum: r.forum, Status: isDone(k, r) ? 'Completed' : 'Open', DueDate: on(r.due), DecisionOutcome: note(r.outcome, r.options ? `Options: ${r.options}` : '', r.recommend ? `Recommendation: ${r.recommend}` : ''), ProjectRef: ref };
  if (k === 'changes') return { Title: cut(r.title), WorkstreamId: '@@WS@@', ChangeType: r.type, Description: note(r.desc || r.title), Justification: r.why || 'Not given', ImpactSummary: r.effect || '', BudgetImpact: num(r.cost), ScheduleImpactDays: num(r.days), Status: 'Submitted', ProjectRef: ref };
  const R = REG[k], own = spTitleCol(R), out = { Title: cut(own ? r.title : `Weekly report ${fmtDate(r.date)}`), ProjectID: p.id, ProjectRef: ref };
  for (const c of R.cols) if (c.k !== 'title' || !own) { const v = r[c.k]; out[spName(c.k)] = c.t === 'date' ? on(v) : ['num', 'money', 'pct'].includes(c.t) ? (v === '' || v == null ? null : +v) : c.t === 'note' ? String(v ?? '') : c.t === 'choice' ? v || null : cut(v); }
  return out;
}

const htm = s => xml(s).replace(/\n/g, '<br>');
function projectPage(p, data, today) {
  const uuid = n => { let h = 2166136261; const out = []; for (let i = 0; i < 4; i++) { for (const c of `${p.id}/${n}/${i}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; out.push(h.toString(16).padStart(8, '0')); } const s = out.join(''); return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-a${s.slice(17, 20)}-${s.slice(20, 32)}`; };
  let n = 0; const pos = (z, s, f, c = 1) => ({ zoneIndex: z, sectionIndex: s, controlIndex: c, sectionFactor: f, layoutIndex: 1 });
  const text = (html, at) => ({ controlType: 4, id: uuid(++n), position: at, addedFromPersistedData: true, emphasis: {}, innerHTML: html });
  const LISTPART = 'f92bf067-bc19-489e-a556-7fe95f508720';
  const list = (key, title, at) => { const id = uuid(++n); return { controlType: 3, id, position: at, webPartId: LISTPART, addedFromPersistedData: true, emphasis: {}, webPartData: { id: LISTPART, instanceId: id, title: 'List', description: 'Display a list in your site', dataVersion: '1.0', serverProcessedContent: { htmlStrings: {}, searchablePlainTexts: { listTitle: title }, imageSources: {}, links: {} }, properties: { isDocumentLibrary: false, showDefaultDocumentLibrary: false, selectedListId: `@@LIST:${key}@@`, selectedViewId: `@@VIEW:${key}@@`, selectedListUrl: '', webRelativeListUrl: '/' + listUrl(title), webpartHeightKey: 2, hideCommandBar: false } } }; };
  const q = encodeURIComponent, link = (l, t) => `<a href="@@SITE@@/${listUrl(l)}/AllItems.aspx?${PM_LISTS_SET.has(l) ? `FilterField1=ProjectID&amp;FilterValue1=${p.id}&amp;FilterType1=Text` : `FilterField1=Workstream&amp;FilterValue1=${q(cut(p.name)).replace(/'/g, '%27')}&amp;FilterType1=Lookup`}">${t}</a>`;
  const docs = `<a href="@@SITE@@/PortfolioDocuments/${p.id}">Project documents</a>`, on = REGISTERS.filter(r => p.on[r.k] !== false && r.k !== 'decisions');
  const facts = [['Project ID', p.id], ['Sponsor', p.sponsor], ['Project manager', p.pm], ['Service owner', p.service || 'To be named'], ['Business area', p.area], ['Governance', `${p.tier}, ${p.approach.toLowerCase()}`], ['Classification', p.classification], ['Start', fmtDate(p.start)], ['Target finish', fmtDate(p.target)]];
  return [
    text(`<h2>What this project will do</h2><p>${htm(p.objective)}</p>${p.why ? `<h3>Why now</h3><p>${htm(p.why)}</p>` : ''}<h3>In scope</h3><p>${htm(p.scopeIn || 'To be confirmed')}</p><h3>Out of scope</h3><p>${htm(p.scopeOut || 'To be confirmed')}</p>`, pos(1, 1, 8)),
    text(`<h2>Key facts</h2><p>${facts.map(([a, b]) => `<strong>${a}:</strong> ${htm(b)}`).join('<br>')}</p><p><strong>${docs}</strong></p><p>To get a document signed off, close it and set its Sign-off status to Ready for sign-off.</p>`, pos(1, 2, 4)),
    text('<h2>Milestones and gates</h2>', pos(2, 1, 12, 1)), list('plan', PM_LISTS.plan, pos(2, 1, 12, 2)),
    text('<h2>Open risks and issues</h2>', pos(3, 1, 6, 1)), list('raid', PMO_LISTS.raid, pos(3, 1, 6, 2)),
    text('<h2>Open actions and decisions</h2>', pos(3, 2, 6, 1)), list('actions', PMO_LISTS.actions, pos(3, 2, 6, 2)),
    text(`<h2>Every register for this project</h2><p>${on.map(r => link(PM_LISTS[r.k] || PMO_LISTS[r.k], r.k === 'actions' ? 'Actions and decisions' : r.label)).join(' &nbsp;|&nbsp; ')}</p><p>Set up from the Project Control Centre on ${fmtDate(today)}. These lists are now the live record.</p>`, pos(4, 1, 12)),
    { controlType: 0, pageSettingsSlice: { isDefaultDescription: false, isDefaultThumbnail: true } },
  ];
}
const PM_LISTS_SET = new Set(Object.values(PM_LISTS));

function projectViews(p) {
  const ws = '<Eq><FieldRef Name="Workstream" LookupId="TRUE"/><Value Type="Lookup">@@WSID@@</Value></Eq>', not = (f, v) => `<Neq><FieldRef Name="${f}"/><Value Type="Text">${v}</Value></Neq>`, order = f => `<OrderBy><FieldRef Name="${f}"/></OrderBy>`;
  return [['plan', PM_LISTS.plan, 'milestones', ['LinkTitle', 'PmOwner', 'PmEnd', 'PmBaseEnd', 'PmStatus'], `<Where><And><Eq><FieldRef Name="ProjectID"/><Value Type="Text">${p.id}</Value></Eq>${not('PmKind', 'Task')}</And></Where>${order('PmEnd')}`],
    ['raid', PMO_LISTS.raid, 'open', ['LinkTitle', 'RAIDType', 'RAGRating', 'Owner', 'TargetResolutionDate'], `<Where><And>${ws}${not('Status', 'Closed')}</And></Where>${order('TargetResolutionDate')}`],
    ['actions', PMO_LISTS.actions, 'open', ['LinkTitle', 'Category', 'AssignedOwner', 'DueDate', 'Status'], `<Where><And>${ws}${not('Status', 'Completed')}</And></Where>${order('DueDate')}`]]
    .map(([key, list, name, cols, Query]) => ({ key, list, title: `${p.id} ${name}`, body: JSON.stringify({ parameters: { __metadata: { type: 'SP.ViewCreationInformation' }, Title: `${p.id} ${name}`, ViewFields: { __metadata: { type: 'Collection(Edm.String)' }, results: cols }, Query, RowLimit: 30, Paged: true, PersonalView: false, ViewTypeKind: 1 } }) }));
}

const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8190) s += btoa(String.fromCharCode(...bytes.subarray(i, i + 8190))); return s; };
const DOC_TYPES = { case: 'Business Case', handover: 'BAU Handover', pid: 'Project Initiation Document (PID)', gates: 'Stage Gate Submission', close: 'Closure Report' };
function buildFile(p, data, today, stamp) {
  const h = health(p, data, today), lists = {}, add = (l, items) => { (lists[l] ||= []).push(...items); };
  for (const r of REGISTERS) {
    if (p.on[r.k] === false) continue;
    const rows = rowsOf(data, r.k), l = PM_LISTS[r.k] || PMO_LISTS[r.k];
    // Decided changes go in as decisions made: a new Change Requests item starts flow 04's approval
    const row = (k, x) => ({ ref: `${p.id} ${x.id}`, body: JSON.stringify(rowBody(k, x, p)) });
    if (r.k !== 'changes') { add(l, rows.map(x => row(r.k, x))); continue; }
    add(l, rows.filter(x => !isDone('changes', x)).map(x => row('changes', x)));
    add(PMO_LISTS.decisions, rows.filter(x => isDone('changes', x)).map(x => row('decisions', { id: x.id, title: `${x.title}: ${x.status.toLowerCase()}`, status: 'Decision Made', forum: changeRoute(x), owner: x.owner, due: x.on, outcome: `${x.status}${x.by ? ` by ${x.by}` : ''}. Budget ${money(x.cost)}, ${plural(num(x.days), 'day')}. ${x.note || ''}`.trim() })));
  }
  const out = Object.entries(lists).filter(([, i]) => i.length).map(([list, items]) => ({ list, items })), count = out.reduce((a, l) => a + l.items.length, 0);
  const files = [...DOCS.map(d => ({ name: `${p.id} ${fileSafe(d.label)}.docx`, type: DOC_TYPES[d.k] || 'Other', b64: b64(docx(makeDoc(d.k, p, data, today))) })), { name: `${p.id} key dates.ics`, type: 'Other', b64: b64(utf8(ics(p, data, stamp))) }];
  return JSON.stringify({
    format: 'hpuk-project-build', version: 1, created: today,
    project: { id: p.id, name: cut(p.name), classification: p.classification, pm: p.pm, sponsor: p.sponsor, pmEmail: p.pmEmail || '', sponsorEmail: p.sponsorEmail || '', serviceEmail: p.serviceEmail || '' },
    summary: `${p.id} ${p.name}\nObjective: ${p.objective}\nSponsor: ${p.sponsor}\nProject manager: ${p.pm}\nBusiness area: ${p.area}\nType: ${p.type}, ${p.tier} governance\nClassification: ${p.classification}\nDates: ${fmtDate(p.start)} to ${fmtDate(h.finish)}\nBudget: ${money(h.budget)}\nSponsor approval of the plan: ${p.approvedBy ? `recorded, ${p.approvedBy}, ${fmtDate(p.approvedOn)}` : 'not recorded yet'}\nCreates: ${count} list items, ${files.length} documents and one page`,
    workstream: { body: JSON.stringify({ Title: cut(p.name), WorkstreamCode: p.id, SponsorId: p.sponsorEmail ? '@@SPONSOR@@' : null, WorkstreamLeadId: p.pmEmail ? '@@PM@@' : null, ServiceOwnerId: p.serviceEmail ? '@@SERVICE@@' : null, Active: p.status !== 'Closed', OverallRAG: h.overall, ScheduleRAG: h.rag.Schedule[0], BudgetRAG: h.rag.Cost[0], ScopeRAG: h.rag.Scope[0], StatusSummary: draftReport(p, data, today).title }) },
    lists: out, views: projectViews(p), page: { title: cut(`${p.id} ${p.name}`), description: cut(p.objective), canvas: JSON.stringify(projectPage(p, data, today)) }, files,
  });
}
