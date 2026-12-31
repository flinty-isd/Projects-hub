// node --test solutions/ProjectControlCentre/tests/flow.test.js : runs flow PC1 against a simulated site
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const { Fake } = require('./fake-sharepoint.js'), { run } = require('./flow-runner.js'), root = path.join(__dirname, '..'), URL_ = 'https://t.sharepoint.com/sites/projects';
const flow = JSON.parse(fs.readFileSync(path.join(root, 'powerautomate/flows/PC1-Project-Build.json'), 'utf8'));
const brief = { name: `O'Hara "dock" & <Wi-Fi> 'x'`, objective: 'Replace the Wi-Fi', area: 'Operations', sponsor: 'Sam', sponsorEmail: 'sam@example.com', pm: 'Pat', pmEmail: 'pat@example.com', service: 'Gone', serviceEmail: 'gone@example.com', type: 'Infrastructure', start: '2027-02-01', finish: '2027-09-30', budget: 1000, rows: { changes: [{ title: 'More', type: 'Scope', status: 'Submitted' }], raid: [{ title: '"@@PM@@"', type: 'Issue', prob: 3, impact: 3 }] } };
const make = (o = {}, id = 'PRJ-2027-007') => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pcc-')); fs.writeFileSync(d + '/b.json', JSON.stringify({ ...brief, ...o })); execFileSync('node', [path.join(root, 'skills/hpuk-project-builder/scripts/make_project.js'), d + '/b.json', '--id', id, '--out', d, '--today', '2027-01-04']); const s = fs.readFileSync(`${d}/${id} build.json`, 'utf8'); fs.rmSync(d, { recursive: true }); return s; };
const file = make(), B = JSON.parse(file), total = B.lists.reduce((a, l) => a + l.items.length, 0);
const rowsIn = sp => Object.entries(sp.lists).filter(([n]) => !['PMO Workstreams', 'Project Build Requests', 'Portfolio Document Repository'].includes(n)).reduce((a, [, l]) => a + l.items.length, 0);
function site() { const sp = new Fake(URL_); sp.lists['Project Build Requests'].items.push({ Id: 1, BuildStatus: 'Submitted', etag: '"1"' }); return sp; }
async function go(sp, text = file, { answer = 'Approve', on = true, during } = {}) {
  const mails = [], asked = [], req = sp.lists['Project Build Requests'].items[0];
  const r = await run(flow, { params: { ProjectsSiteUrl: URL_, ProjectBuildsEnabled: on, ProjectBuildApproverEmails: 'pmo@example.com', ProjectSupportMailboxEmail: 'help@example.com' },
    trigger: { ID: 1, '{Path}': 'ProjectBuildRequests/', '{FilenameWithExtension}': 'x build.json', '{IsFolder}': false, BuildStatus: { Value: 'Submitted' }, Editor: { Email: 'pat@example.com', DisplayName: 'Pat' } },
    call: async (op, p) => {
      if (op === 'HttpRequest') { assert.equal(p.dataset, URL_); const x = sp.rest(p['parameters/method'], p['parameters/uri'], p['parameters/headers'], p['parameters/body']); return x.status < 300 ? { status: 'Succeeded', body: x.body } : { status: 'Failed', error: x.body.error.message, body: x.body }; }
      if (op === 'GetFileContentByPath') { assert.equal(p.path, '/ProjectBuildRequests/x build.json'); return { status: 'Succeeded', body: { $content: Buffer.from(text).toString('base64') } }; }
      if (op === 'CreateFile') { const n = `${p.folderPath.slice(1)}/${p.name}`; if (sp.broken('FILE', n)) return { status: 'Failed', error: 'x' }; if (!sp.folders.has(p.folderPath.slice(1))) return { status: 'Failed', error: 'no folder' }; sp.files[n] = { bytes: Buffer.from(p.body.$content, 'base64') }; return { status: 'Succeeded', body: {} }; }
      if (op === 'SendEmailV2') { mails.push(p); return { status: 'Succeeded', body: {} }; }
      if (op === 'StartAndWaitForAnApproval') { asked.push(p); during?.(); return answer ? { status: 'Succeeded', body: { outcome: answer, responses: [{ responder: { displayName: 'Lee' }, comments: 'Not yet' }] } } : { status: 'TimedOut' }; }
      throw Error('No operation ' + op); } });
  return { ...r, mails, asked, req };
}
const problems = r => r.trace.filter(t => t.status === 'Failed').map(t => `${t.name}: ${t.error}`);

test('one approval creates the row, lists, documents, views and page', async () => {
  const sp = site(), r = await go(sp); assert.equal(r.req.BuildStatus, 'Ready', JSON.stringify([r.req, problems(r)]));
  assert.deepEqual(problems(r).map(x => x.split(':')[0]).filter(x => !['Ensure_service', 'Find_page'].includes(x)), []);
  assert.equal(rowsIn(sp), total); assert.equal(Object.keys(sp.files).length, 15); assert.ok(Object.values(sp.files).every(f => f.ApprovalStatus === 'Draft' && f.WorkstreamId));
  const ws = sp.lists['PMO Workstreams'].items[0]; assert.equal(ws.WorkstreamCode, 'PRJ-2027-007'); assert.equal(ws.SponsorId, 11); assert.equal(ws.WorkstreamLeadId, 12); assert.equal(ws.ServiceOwnerId, null); assert.deepEqual([...new Set(Object.values(sp.files).map(f => f.DocumentType))].sort(), ['BAU Handover', 'Business Case', 'Closure Report', 'Other', 'Project Initiation Document (PID)', 'Stage Gate Submission']);
  const raid = sp.lists['Master RAID Log'].items; assert.ok(raid.every(i => i.WorkstreamId === ws.Id)); assert.ok(raid.some(i => i.Title === '"@@PM@@"'), 'typed text is left as typed');
  const page = sp.pages['PRJ-2027-007.aspx']; assert.equal(page.Level, 1); assert.ok(!page.CanvasContent1.includes('@@')); for (const x of ['list-', 'view-']) assert.equal(page.CanvasContent1.split(`"${x}`).length - 1, 3);
  assert.equal(r.req.ProjectPage.Url, URL_ + '/SitePages/PRJ-2027-007.aspx'); assert.match(r.req.BuildNote, /gone@example\.com/); assert.equal(r.mails.length, 1); assert.ok(!/<Wi-Fi>/.test(r.mails[0]['emailMessage/Body']));
  assert.match(r.asked[0]['WebhookApprovalCreationInput/details'], /Classification: Internal/);
});
test('after a failure, a second run adds only what is missing', async () => {
  const sp = site(); sp.broken = (m, u, b) => (m === 'POST' && /Project Plan'\)\/items/.test(u) && /T-003/.test(JSON.stringify(b))) || (m === 'GET' && /Project Gates'\)\/items/.test(u)) || (m === 'FILE' && /\.ics/.test(u)) || /savepage/.test(u);
  let r = await go(sp); assert.equal(r.status, 'Succeeded'); assert.equal(r.req.BuildStatus, 'Failed'); assert.match(r.req.BuildNote, /Project Plan: PRJ-2027-007 T-003/); assert.match(r.req.BuildNote, /Project Gates/); assert.match(r.req.BuildNote, /Document/); assert.match(r.req.BuildNote, /Project page/); assert.equal(r.mails[0]['emailMessage/To'], 'help@example.com');
  sp.broken = () => false; r.req.BuildStatus = 'Submitted'; r = await go(sp); assert.equal(r.req.BuildStatus, 'Ready', JSON.stringify(problems(r)));
  assert.equal(rowsIn(sp), total); assert.equal(Object.keys(sp.files).length, 15); assert.equal(sp.lists['PMO Workstreams'].items.length, 1); assert.equal(Object.values(sp.lists).reduce((a, l) => a + l.views.length, 0), 3);
  r.req.BuildStatus = 'Submitted'; const before = sp.pages['PRJ-2027-007.aspx'].CanvasContent1; await go(sp); assert.equal(rowsIn(sp), total); assert.equal(sp.pages['PRJ-2027-007.aspx'].CanvasContent1, before);
});
test('if the workstream row cannot be made, support is told and nothing else is added', async () => { const sp = site(); sp.broken = (m, u) => m === 'POST' && /PMO Workstreams/.test(u); const r = await go(sp); assert.equal(r.req.BuildStatus, 'Failed'); assert.equal(rowsIn(sp), 0); assert.equal(Object.keys(sp.files).length, 0); assert.ok(r.mails.some(m => m['emailMessage/To'] === 'help@example.com')); });
test('nothing is created when declined, unanswered, switched off or already taken', async () => {
  for (const [o, st] of [[{ answer: 'Reject' }, 'Declined'], [{ answer: '' }, 'Declined'], [{ on: false }, 'Failed']]) { const sp = site(), r = await go(sp, file, o); assert.equal(r.req.BuildStatus, st); assert.equal(sp.lists['PMO Workstreams'].items.length, 0); assert.equal(rowsIn(sp), 0); assert.equal(r.status, 'Succeeded'); }
  const sp = site(); sp.lists['Project Build Requests'].items[0].BuildStatus = 'Building'; const r = await go(sp); assert.equal(r.asked.length, 0); assert.equal(r.status, 'Succeeded');
});
test('files that are wrong, unsafe or clash are refused before anyone is asked', async () => {
  const edit = f => { const b = JSON.parse(file); f(b); return JSON.stringify(b); }, bad = async (text, re, sp = site()) => { const r = await go(sp, text); assert.equal(r.req.BuildStatus, 'Not valid', JSON.stringify([r.req, problems(r)])); assert.match(r.req.BuildNote, re); assert.equal(r.asked.length, 0); assert.equal(rowsIn(sp), 0); };
  await bad('not json', /not a project build file/); await bad('{}', /not a project build file/); await bad('[]', /not a project build file/);
  for (const id of [`PRJ-2027-0'1`, '../../x', '', 'PRJ-2027-0011']) await bad(edit(b => { b.project.id = id; }), /must look like/);
  await bad(edit(b => { b.lists[0].list = 'Site Pages'; }), /list this flow does not use/); await bad(edit(b => { b.views[0].list = 'PMO Workstreams'; }), /views/);
  let sp = site(); sp.lists['PMO Workstreams'].items.push({ Id: 5, Title: 'Other', WorkstreamCode: 'PRJ-2027-007' }); await bad(file, /already used by PRJ-2027-007 Other/, sp);
  sp = site(); sp.lists['PMO Workstreams'].items.push({ Id: 5, Title: B.project.name, WorkstreamCode: 'PRJ-2026-001' }); await bad(file, /already used/, sp);
  sp = site(); delete sp.lists['Project Plan']; await bad(file, /missing from the site: Project Plan/, sp);
});
test('the flow stays within the limit of 8 levels of nested actions', () => { const deep = (a, n = 1) => Math.max(0, ...Object.values(a).map(v => Math.max(n, deep(v.actions || {}, n + 1), deep(v.else?.actions || {}, n + 1)))); assert.ok(deep(flow.actions) <= 8, `${deep(flow.actions)} levels`); });
