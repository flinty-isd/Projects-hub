// node --test solutions/ProjectControlCentre/tests/core.test.js
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const src = ['registers', 'templates', 'core', 'files', 'documents', 'sharepoint'].map(f => fs.readFileSync(path.join(root, 'src', f + '.js'), 'utf8')).join('\n');
const C = new Function(src + `;return {REGISTERS,REG,TYPES,TIERS,APPROACHES,GATES,DOCS,addWork,workBetween,isWork,isDate,nextRef,reschedule,floats,planOrder,settle,checkRow,checkProject,createProject,approve,health,controls,draftReport,gateState,rowsOf,finishOf,nextProjectId,changeRoute,docx,xlsx,projectSheets,ics,fullKit,backup,restore,makeDoc,pmSchema,buildFile,ukMidnight,PMO_LISTS}`)();
const T = '2027-01-04'; // a Monday
const base = { name: 'Gate system', objective: 'Replace the gate system', area: 'Operations', sponsor: 'S', pm: 'P', type: 'Infrastructure', approach: 'Stage-gated', tier: 'Standard', classification: 'Internal', start: T, finish: '2027-07-30', budget: 100000, contingency: 10, supplier: 'Acme & Sons <UK>' };
const make = (o = {}) => C.createProject({ ...base, ...o }, 'PRJ-2027-001', T);

test('working days skip weekends', () => {
  assert.equal(C.addWork('2027-01-08', 1), '2027-01-11'); assert.equal(C.addWork('2027-01-11', -1), '2027-01-08');
  assert.equal(C.workBetween('2027-01-08', '2027-01-11'), 1); assert.equal(C.workBetween('2027-01-11', '2027-01-08'), -1);
  assert.equal(C.isDate('2027-02-30'), false);
});
test('every type, approach and tier gives a valid plan ending on the target finish', () => {
  for (const type in C.TYPES) for (const approach in C.APPROACHES) for (const tier of C.TIERS) {
    const { regs } = make({ type, approach, tier }), rows = C.rowsOf(regs, 'plan'), id = `${type}/${approach}/${tier}`;
    assert.equal(C.finishOf(rows), '2027-07-30', id); assert.deepEqual(C.reschedule(rows), {}, id + ' starts before a dependency');
    for (const r of rows) { assert.ok(C.isWork(r.start) && C.isWork(r.end) && r.end >= r.start, id + r.id); assert.deepEqual(C.checkRow('plan', r, regs, r.id), [], id); }
    const f = C.floats(rows); assert.equal(f[rows.at(-1).id], 0, id); assert.ok(rows.filter(r => f[r.id] === 0).length > 5, id);
  }
});
test('a window too short still gives a valid plan, finishing later', () => { const rows = C.rowsOf(make({ finish: '2027-01-08' }).regs, 'plan'); assert.ok(C.finishOf(rows) > '2027-01-08'); assert.deepEqual(C.reschedule(rows), {}); });
test('starter rows in every register pass the same checks as typed rows', () => {
  for (const tier of C.TIERS) { const { regs } = make({ tier }); for (const { k } of C.REGISTERS) for (const r of C.rowsOf(regs, k)) assert.deepEqual(C.checkRow(k, r, regs, r.id), [], k + r.id); }
});
test('budget split adds up to the budget exactly', () => { for (const type in C.TYPES) for (const budget of [0, 1, 999, 123457]) assert.equal(C.rowsOf(make({ type, budget }).regs, 'budget').reduce((a, r) => a + r.base, 0), budget); });
test('a slip moves only what depends on it, and never finished work', () => {
  const row = (id, s, e, deps = '', x = {}) => ({ id, title: id, kind: 'Task', start: s, end: e, deps, status: 'Not started', ...x });
  const rows = [row('T-001', '2027-01-04', '2027-01-08'), row('T-002', '2027-01-11', '2027-01-12', 'T-001'), row('T-003', '2027-01-12', '2027-01-12', 'T-002', { kind: 'Milestone' }), row('T-004', '2027-01-04', '2027-01-05')];
  assert.deepEqual(C.floats(rows), { 'T-001': 0, 'T-002': 0, 'T-003': 0, 'T-004': 5 });
  rows[0].end = '2027-01-13';
  assert.deepEqual(C.reschedule(rows), { 'T-002': { start: '2027-01-14', end: '2027-01-15' }, 'T-003': { start: '2027-01-15', end: '2027-01-15' } });
  rows[1].status = 'Complete'; assert.deepEqual(C.reschedule(rows), {});
});
test('dependency loops and unknown references are refused', () => {
  const { regs } = make(), r = regs.plan['T-001'];
  assert.match(C.checkRow('plan', { ...r, deps: 'T-005' }, regs, 'T-001')[0][1], /itself through/); assert.match(C.checkRow('plan', { ...r, deps: 'T-999' }, regs, 'T-001')[0][1], /not in the plan/); assert.match(C.checkRow('plan', { ...r, deps: 'T-001' }, regs, 'T-001')[0][1], /itself/);
});
test('the same project cannot be created twice, and IDs move on', () => {
  const ps = [{ id: 'PRJ-2027-004', name: 'Gate  SYSTEM' }]; assert.match(C.checkProject(base, ps).name, /PRJ-2027-004/); assert.deepEqual(C.checkProject(base, []), {}); assert.equal(C.nextProjectId(ps, T), 'PRJ-2027-005');
  assert.deepEqual(Object.keys(C.checkProject({ ...base, sponsor: ' ', finish: T, budget: '' }, [])).sort(), ['budget', 'finish', 'sponsor']);
});
test('deleted references are not reused', () => assert.equal(C.nextRef({ 'A-001': {}, 'A-002': null }, 'A'), 'A-003'));
test('approval sets the baseline; approved changes move budget and finish', () => {
  const { project, regs } = make(), a = C.approve(project, regs, 'S', T); Object.assign(project, a.project); for (const id in a.plan) Object.assign(regs.plan[id], a.plan[id]);
  let h = C.health(project, regs, T); assert.equal(h.slip, 0); assert.equal(h.overall, 'Green'); assert.equal(h.budget, 100000);
  const last = C.rowsOf(regs, 'plan').at(-1).id; regs.plan[last].end = regs.plan[last].start = C.addWork(h.finish, 8);
  h = C.health(project, regs, T); assert.equal(h.rag.Schedule[0], 'Amber');
  regs.changes['CR-001'] = { type: 'Timeline', status: 'Submitted', cost: 5000, days: 8 }; assert.equal(C.health(project, regs, T).rag.Scope[0], 'Amber');
  regs.changes['CR-001'].status = 'Approved'; h = C.health(project, regs, T); assert.equal(h.slip, 0); assert.equal(h.budget, 105000); assert.equal(h.rag.Schedule[0], 'Green');
});
test('risk rating, budget forecast and completion dates are calculated', () => {
  assert.equal(C.settle('raid', { type: 'Risk', prob: 3, impact: 5, rag: 'Green' }, null, T).rag, 'Red'); assert.equal(C.settle('raid', { type: 'Issue', prob: 5, impact: 5, rag: 'Green' }, null, T).rag, 'Green');
  assert.equal(C.settle('budget', { actual: 10, togo: 5 }, null, T).fac, 15);
  const d = C.settle('actions', { status: 'Completed' }, { status: 'Open' }, T); assert.equal(d.doneOn, T); assert.equal(C.settle('actions', { status: 'Completed' }, d, '2027-02-01').doneOn, T); assert.equal(C.settle('actions', { status: 'Open' }, d, T).doneOn, '');
});
test('change routing follows the PMO tolerances', () => {
  const c = JSON.parse(fs.readFileSync(path.join(root, '../EnterprisePMO/solution-config.json'))).environmentVariables; assert.equal(+c.CRBudgetTolerance.default, 25000); assert.equal(+c.CRScheduleToleranceDays.default, 10);
  assert.equal(C.changeRoute({ type: 'Budget', cost: 25000, days: 10 }), 'PMO'); assert.equal(C.changeRoute({ type: 'Budget', cost: 25001 }), 'Steering Committee'); assert.equal(C.changeRoute({ type: 'Scope' }), 'Steering Committee');
});
test('controls raise red risks, overdue actions and open gates', () => {
  const { project, regs } = make(); regs.raid['R-001'].rag = 'Red'; regs.actions['A-001'].due = '2027-01-10';
  const g1 = regs.plan[C.rowsOf(regs, 'plan').find(r => r.title === C.GATES[1]).id].end;
  const c = C.controls(project, regs, C.addWork(g1, -2)); assert.ok(c.some(x => x.reg === 'raid' && x.sev === 3)); assert.ok(c.some(x => x.id === 'A-001' && /escalate/.test(x.why))); assert.ok(c.some(x => x.reg === 'gates')); assert.equal(C.controls({ ...project, status: 'Closed' }, regs, T).length, 0);
});
test('shared registers use the PMO lists\' headings and choices', () => {
  const lists = JSON.parse(fs.readFileSync(path.join(root, '../EnterprisePMO/sharepoint/list-schema.json'))).lists, f = (l, n) => lists.find(x => x.listTitle === l).fields.find(x => x.displayName === n);
  const same = (reg, list, names) => names.forEach(n => { const ours = C.REG[reg].cols.find(c => c.l === n), theirs = f(list, n); assert.ok(ours && theirs, `${reg} ${n}`); if (ours.o) ours.o.forEach(o => assert.ok(theirs.choices.includes(o), `${n}: ${o}`)); });
  same('raid', 'Master RAID Log', ['Type', 'Description', 'RAG rating', 'Owner', 'Status', 'Target resolution date', 'Mitigation / resolution plan']); same('actions', 'Action and Decision Tracker', ['Assigned owner', 'Status', 'Due date']); same('decisions', 'Action and Decision Tracker', ['Category', 'Decision forum', 'Due date', 'Decision / outcome']);
  same('changes', 'Change Requests', ['Change type', 'Change requested', 'Justification', 'Impact on baseline', 'Budget impact (GBP)', 'Schedule impact (days)', 'Status', 'Decision note']);
});
test('backup restores exactly and refuses anything else', () => {
  const { project, regs } = make(), b = C.restore(C.backup(project, regs)); assert.deepEqual(b.project, project); assert.deepEqual(b.regs, regs);
  for (const bad of ['x', '{}', 'null', '{"format":"project-control-centre","project":{"id":"<img>","name":"x"}}']) assert.throws(() => C.restore(bad), /not a project backup/);
});
test('calendar lines are folded and escaped', () => { const { project, regs } = make({ name: 'A, very; long name '.repeat(6) }), s = C.ics(project, regs, '20270104T000000Z'); s.split('\r\n').forEach(l => assert.ok(Buffer.byteLength(l) <= 75)); assert.match(s.replace(/\r\n /g, ''), /A\\, very\\; long/); });
test('full kit opens in Python zip and holds every document', () => {
  const { project, regs } = make(), out = process.env.KIT_OUT || path.join(require('os').tmpdir(), 'pcc-kit.zip'); fs.writeFileSync(out, C.fullKit(project, regs, T, '20270104T000000Z'));
  const list = require('child_process').execFileSync('python3', ['-c', 'import zipfile,sys,io\nfrom xml.dom import minidom\nz=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None\nfor n in z.namelist():\n print(n)\n if n.endswith(("docx","xlsx")):\n  y=zipfile.ZipFile(io.BytesIO(z.read(n)));assert y.testzip() is None\n  [minidom.parseString(y.read(m)) for m in y.namelist()]', out]).toString().trim().split('\n');
  assert.equal(list.length, C.DOCS.length + 3);
});

/* ---------- SharePoint build file ---------- */
const schemaOf = f => JSON.parse(fs.readFileSync(path.join(root, '..', f), 'utf8')).lists;
const LISTS = () => Object.fromEntries([...schemaOf('EnterprisePMO/sharepoint/list-schema.json'), ...C.pmSchema()].map(l => [l.listTitle, l]));
test('list-schema.json matches the registers', () => assert.deepEqual(schemaOf('ProjectControlCentre/sharepoint/list-schema.json'), C.pmSchema(), 'run node tools/build_schema.js'));
test('every row in a build file fits the columns of the list it goes to', () => {
  const lists = LISTS();
  for (const type in C.TYPES) for (const tier of C.TIERS) {
    const m = make({ type, tier, pmEmail: 'p@example.com' }); C.approve(m.project, m.regs, 'S', T);
    (m.regs.raid ||= {})['R-900'] = { title: '"@@PM@@"', type: 'Risk', prob: 5, impact: 5, rag: 'Red', owner: 'P', due: '2027-06-01', status: 'Open' };
    (m.regs.changes ||= {})['CR-001'] = { title: 'More', type: 'Scope', why: 'x', cost: 10, days: 2, status: 'Submitted' };
    (m.regs.changes ||= {})['CR-002'] = { title: 'Less', type: 'Scope', why: 'x', cost: 10, days: 2, status: 'Approved', by: 'S', on: T };
    (m.regs.reports ||= {})['WR-001'] = { date: T };
    const b = JSON.parse(C.buildFile(m.project, m.regs, T, '20270104T000000Z')), refs = b.lists.flatMap(l => l.items.map(i => l.list + i.ref));
    assert.equal(new Set(refs).size, refs.length); assert.equal(b.files.length, 15);
    for (const { list, items } of [...b.lists, { list: 'PMO Workstreams', items: [{ body: b.workstream.body }] }]) for (const i of items) {
      const row = JSON.parse(i.body), cols = Object.fromEntries(lists[list].fields.map(f => [f.internalName + (['Person', 'Lookup'].includes(f.type) ? 'Id' : ''), f])); cols.Title ||= { type: 'Text' };
      for (const [k, v] of Object.entries(row)) {
        const f = cols[k], at = `${list}.${k} = ${v}`; assert.ok(f, at); if (v === null) continue;
        if (f.type === 'Choice') assert.ok(f.choices.includes(v), at);
        if (f.type === 'Text') assert.ok(typeof v === 'string' && v.length <= 255, at);
        if (f.type === 'Number') assert.equal(typeof v, 'number', at);
        if (f.type === 'DateTime') assert.match(v, /T(00|23):00:00Z$/, at);
        if (['Person', 'Lookup'].includes(f.type)) assert.match(v, /^@@(WS|PM|SPONSOR|SERVICE)@@$/, at);
      }
      for (const [k, f] of Object.entries(cols)) if (f.required && !f.default) assert.ok(row[k], `${list}.${k} is required`);
    }
    assert.ok(b.lists.find(l => l.list === 'Change Requests').items.length === 1, 'a decided change must not restart approval');
    for (const v of b.views) for (const c of JSON.parse(v.body).parameters.ViewFields.results) assert.ok(c === 'LinkTitle' || lists[v.list].fields.some(f => f.internalName === c), c);
  }
});
test('the project page is escaped and its tokens all resolve', () => {
  const m = make({ name: `O'Hara <b>"dock"</b>` }), b = JSON.parse(C.buildFile(m.project, m.regs, T, 'x')), parts = JSON.parse(b.page.canvas), html = parts.map(x => x.innerHTML || '').join('');
  assert.ok(!html.includes('<b>')); assert.deepEqual([...new Set(b.page.canvas.match(/@@[A-Z]+(:\w+)?@@/g))].sort(), ['@@LIST:actions@@', '@@LIST:plan@@', '@@LIST:raid@@', '@@SITE@@', '@@VIEW:actions@@', '@@VIEW:plan@@', '@@VIEW:raid@@']);
  const ids = parts.filter(x => x.id).map(x => x.id); assert.equal(new Set(ids).size, ids.length); for (const i of ids) assert.match(i, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
});
test('dates are stored as UK midnight', () => { for (const [d, z] of [['2027-01-04', '2027-01-04T00:00:00Z'], ['2027-03-28', '2027-03-28T00:00:00Z'], ['2027-03-29', '2027-03-28T23:00:00Z'], ['2027-10-31', '2027-10-30T23:00:00Z'], ['2027-11-01', '2027-11-01T00:00:00Z']]) assert.equal(C.ukMidnight(d), z); });
test('an email that is not one address is refused', () => assert.ok(C.checkProject({ ...base, pmEmail: 'a@b.com;c@d.com' }, []).pmEmail));
