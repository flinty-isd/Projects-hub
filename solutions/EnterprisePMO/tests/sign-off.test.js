// node --test solutions/EnterprisePMO/tests/sign-off.test.js : runs flows 06, 07 and 08 against a simulated site,
// started by the same trigger conditions as in Power Automate. The last test needs PowerShell 7 (pwsh, or its path in PWSH).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), http = require('http'), { spawn, spawnSync } = require('child_process');
const { run } = require('../../ProjectControlCentre/tests/flow-runner.js'), { Fake } = require('../../ProjectControlCentre/tests/fake-sharepoint.js');
const root = path.join(__dirname, '..'), read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const FLOWS = ['06-Document-Sign-Off-Start', '07-Document-Sign-Off-Ask', '08-Signed-Document-Changed'].map(f => read(`powerautomate/flows/${f}.json`)), SCHEMA = Object.fromEntries(read('sharepoint/list-schema.json').lists.map(l => [l.listTitle, l]));
const LOG = 'Document Sign-off Log', LIB = 'Portfolio Document Repository', RULES = 'Document Sign-off Rules', WS = 'PMO Workstreams', URL_ = 'https://t.sharepoint.com/sites/projects', tick = () => new Promise(r => setImmediate(r));
const odata = f => new Function('r', 'return ' + f.replace(/'((?:[^']|'')*)'|(\b[A-Za-z]\w*\b)/g, (m, s, w) => s !== undefined ? JSON.stringify(s.replace(/''/g, "'")) : { eq: '===', and: '&&', or: '||', null: 'null' }[w] || `r[${JSON.stringify(w)}]`).replace(/(r\["Active"\]) === 1/, '$1 === true'));

class Site {
  constructor({ rules, project = {}, enabled = true } = {}) {
    this.id = 100; this.mails = []; this.asked = []; this.answers = {}; this.locked = () => false; this.enabled = enabled; this.runs = 0; this.fails = []; this.reminders = () => false;
    const p = n => ({ EMail: n + '@example.com' });
    this.lists = { [LOG]: [], [LIB]: [], [WS]: [{ Id: 1, Title: 'Gates', WorkstreamLead: p('pat'), Sponsor: p('sam'), ServiceOwner: p('olu'), ...project }],
      [RULES]: (rules || [['Service owner', ''], ['PMO', 'pmo@example.com;pmo2@example.com'], ['Sponsor', '']]).map(([SignatoryRole, ApproverEmails], i) => ({ Id: 10 + i, DocumentType: 'Business Case', StepOrder: i + 1, SignatoryRole, ApproverEmails, Active: true })) };
    this.doc = { Id: 7, n: 1, etag: 1, FileRef: "/sites/projects/PortfolioDocuments/P/O'Case.docx", FileLeafRef: "O'Case.docx", DocumentType: 'Business Case', WorkstreamId: 1, SignOffStatus: 'Not started', ApprovalStatus: 'Draft', by: 'pat' }; this.lists[LIB].push(this.doc);
  }
  edit(change = {}, by = 'pat') { Object.assign(this.doc, change); this.doc.n++; this.doc.etag++; this.doc.by = by; }
  rest(p) {
    const verbose = /verbose/.test(p['parameters/headers'].Accept), [, list, id, q = ''] = p['parameters/uri'].match(/^_api\/web\/lists\/GetByTitle\('([^']+)'\)\/items(?:\((\d+)\))?(?:\?(.*))?$/) || assert.fail('Uri ' + p['parameters/uri']), rows = this.lists[list], fields = SCHEMA[list].fields, body = p['parameters/body'], h = p['parameters/headers'];
    const o = Object.fromEntries(q.split('&').filter(Boolean).map(x => [x.slice(1, x.indexOf('=')), decodeURIComponent(x.slice(x.indexOf('=') + 1))])), known = c => ['Id', 'Title', 'FileRef', 'FileLeafRef', 'File', 'File/UIVersionLabel'].includes(c) || fields.some(f => f.internalName + (['Person', 'Lookup'].includes(f.type) ? 'Id' : '') === c || (f.type === 'Person' && [f.internalName, f.internalName + '/EMail'].includes(c)));
    for (const c of [...(o.select || '').split(','), ...(o.orderby || '').replace(/ desc/g, '').split(','), ...(o.expand || '').split(',')].filter(Boolean)) assert.ok(known(c), `${list} has no ${c}`);
    const ok = b => ({ status: 'Succeeded', body: verbose ? { d: b } : b }), view = r => ({ ...r, __metadata: { etag: `"${r.etag}"` }, ...(list === LIB ? { File: { UIVersionLabel: r.n + '.0' } } : {}) });
    if (p['parameters/method'] === 'GET') { if (id) { const r = rows.find(r => r.Id === +id); return r ? ok(view(r)) : { status: 'Failed', error: 'Not found' }; } let out = rows.filter(o.filter ? odata(o.filter) : () => true); for (const k of (o.orderby || 'Id').split(',').reverse()) { const [c, d] = k.split(' '); out = [...out].sort((a, b) => (a[c] - b[c]) * (d ? -1 : 1)); } return ok({ value: out.slice(0, +o.top || 100).map(view) }); }
    for (const [k, v] of Object.entries(body)) { assert.ok(known(k), `${list} has no ${k}`); const f = fields.find(f => f.internalName === k); if (f?.type === 'Choice') assert.ok(f.choices.includes(v), `${k}: ${v}`); if (f?.type === 'Text') assert.ok(typeof v === 'string' && v.length < 256, k); if (f?.type === 'Number') assert.equal(typeof v, 'number', k); }
    if (!id) { const r = { Id: ++this.id, etag: 1, ...body }; rows.push(r); return ok(r); }
    assert.equal(h['X-HTTP-Method'], 'MERGE'); const r = rows.find(r => r.Id === +id); if (h['IF-MATCH'] !== '*' && h['IF-MATCH'] !== `"${r.etag}"`) return { status: 'Failed', error: 'Changed' }; if (list === LIB && this.locked()) return { status: 'Failed', error: 'Locked' };
    Object.assign(r, body); r.etag++; if (list === LIB) { r.n++; r.by = 'flow'; } return ok({});
  }
  trigger(list, r) { const o = { ...r, ID: r.Id, '{Link}': 'https://x/' + r.Id, '{IsFolder}': false, '{FilenameWithExtension}': r.FileLeafRef, Editor: { Email: (r.by || 'flow') + '@example.com' } }; for (const f of SCHEMA[list].fields) if (f.type === 'Choice' && r[f.internalName]) o[f.internalName] = { Value: r[f.internalName] }; if (r.WorkstreamId) o.Workstream = { Value: 'Gates' }; return o; }
  start(i, list, r) {
    const flow = FLOWS[i], trigger = this.trigger(list, r), runId = 'run' + ++this.runs; let answered = false;
    return run(flow, { runId, trigger, params: { PMOSiteUrl: URL_, PMOOwnerEmail: 'help@example.com', PMOSupportMailboxEmail: '', SignOffEnabled: this.enabled, SignOffReminderDays: 3 },
      wait: async (n, unit) => { if (unit === 'Minute') { assert.equal(n, 10); this.waited?.(); return; } assert.equal(n, 3); if (!this.reminders()) while (['To ask', 'Asked'].includes(this.lists[LOG].find(x => x.Id === r.Id).Status) && !answered) await tick(); },
      call: async (op, p) => { if (op === 'HttpRequest') return this.rest(p); if (op === 'SendEmailV2') { this.mails.push(p); return { status: 'Succeeded', body: {} }; }
        assert.equal(op, 'StartAndWaitForAnApproval'); const role = r.SignatoryRole; this.asked.push({ role, to: p['WebhookApprovalCreationInput/assignedTo'], text: p['WebhookApprovalCreationInput/details'], link: p['WebhookApprovalCreationInput/itemLink'] }); const a = await (this.answers[role] || (() => 'Approve'))(); for (let k = 0; k < 60; k++) await tick(); answered = true;
        return a ? { status: 'Succeeded', body: { outcome: a, responses: [{ responder: { displayName: role, email: 'x@example.com' }, comments: a === 'Reject' ? 'Costs <missing>' : '', responseDate: '2027-01-05T10:00:00Z' }] } } : { status: 'TimedOut' }; } }).then(x => { assert.equal(x.status, 'Succeeded', JSON.stringify(x.trace.filter(t => t.status === 'Failed'))); if (x.trace.some(t => t.name === 'Alert_run_failed' && t.status === 'Succeeded')) this.fails.push(x.trace.filter(t => t.status === 'Failed')); return x; });
  }
  /* Starts every flow whose trigger condition is met, until nothing changes, as polling would. */
  async settle() { const seen = this.seen ||= new Set(), live = this.live ||= new Set(); for (;;) { let any = false; for (const [i, list] of [[0, LIB], [1, LOG], [2, LIB]]) for (const r of [...this.lists[list]]) { const key = `${i}/${r.Id}/${r.etag}`; if (seen.has(key)) continue; seen.add(key); const cond = Object.values(FLOWS[i].triggers)[0].conditions[0].expression; const t = await run({ actions: { C: { type: 'Compose', inputs: cond } } }, { params: {}, trigger: this.trigger(list, r) }); if (t.on("@outputs('C')") !== true) continue; any = true; const pr = this.start(i, list, r).finally(() => live.delete(pr)); live.add(pr); } if (!any) { if (!live.size) return; if (this.pause?.()) return; await Promise.race([...live, new Promise(r => setTimeout(r, 5))]); } } }
  log() { return this.lists[LOG].map(r => `${r.SignatoryRole}:${r.Status}`); }
}
const ready = async (o, prep) => { const s = new Site(o); prep?.(s); s.edit({ SignOffStatus: 'Ready for sign-off' }); await s.settle(); return s; };

test('service owner, then PMO, then sponsor: approved, with the version on record', async () => {
  const s = await ready(); assert.deepEqual(s.fails, []);
  assert.deepEqual(s.asked.map(a => [a.role, a.to]), [['Service owner', 'olu@example.com'], ['PMO', 'pmo@example.com;pmo2@example.com'], ['Sponsor', 'sam@example.com']]);
  assert.match(s.asked[0].text, /first to sign/); assert.match(s.asked[2].text, /Signature 3 of 3[^]*- Service owner: [^]*- PMO: /); assert.equal(s.asked[0].link, "https://t.sharepoint.com/sites/projects/PortfolioDocuments/P/O'Case.docx");
  assert.deepEqual(s.log(), ['Service owner:Approved', 'PMO:Approved', 'Sponsor:Approved']); assert.ok(s.lists[LOG].every(r => r.DocumentVersion === '3.0' && r.AnsweredOn === '2027-01-05T10:00:00Z' && r.AnsweredBy.endsWith('<x@example.com>'))); assert.equal(s.lists[LOG][2].FinalVersion, '4.0');
  assert.equal(s.doc.ApprovalStatus, 'Approved'); assert.equal(s.doc.SignOffStatus, 'Approved'); assert.equal(s.mails.length, 1); assert.equal(s.mails[0]['emailMessage/To'], 'pat@example.com'); assert.match(s.mails[0]['emailMessage/Subject'], /^Signed off: O'Case\.docx$/);
});
test('an edit after approval sends it back to Draft, and it can be signed again', async () => {
  const s = await ready(); s.edit(); s.locked = (n => () => n-- > 0)(2); await s.settle(); assert.equal(s.doc.ApprovalStatus, 'Draft'); assert.equal(s.doc.SignOffStatus, 'Not started'); assert.match(s.mails[1]['emailMessage/Subject'], /Needs signing again/); assert.match(s.doc.SignOffNote, /version 4\.0/);
  s.edit({ SignOffStatus: 'Ready for sign-off' }); await s.settle(); assert.equal(s.doc.ApprovalStatus, 'Approved'); assert.equal(s.lists[LOG].length, 6); assert.equal(s.mails.length, 3); assert.deepEqual(s.fails, []);
});
test('a rejection stops there and goes back with the comments', async () => {
  const s = await ready({}, s => { s.answers.PMO = () => 'Reject'; }); assert.deepEqual(s.log(), ['Service owner:Approved', 'PMO:Rejected', 'Sponsor:Cancelled']); assert.equal(s.asked.length, 2);
  assert.equal(s.doc.SignOffStatus, 'Rejected'); assert.equal(s.doc.ApprovalStatus, 'Draft'); assert.match(s.doc.SignOffNote, /Costs <missing>/); assert.match(s.mails[0]['emailMessage/Body'], /Costs &lt;missing>/);
});
test('no answer: two reminders, then it stops', async () => {
  let s = new Site(); s.reminders = () => true; s.answers['Service owner'] = async () => { while (s.mails.length < 2) await tick(); return ''; }; s.edit({ SignOffStatus: 'Ready for sign-off' }); await s.settle();
  assert.deepEqual(s.mails.map(m => m['emailMessage/Subject'].split(':')[0]), ['Reminder', 'Reminder', 'Sign-off not complete']); assert.equal(s.mails[0]['emailMessage/To'], 'olu@example.com'); assert.equal(s.mails[1]['emailMessage/Cc'], 'pat@example.com'); assert.deepEqual(s.log(), ['Service owner:No answer', 'PMO:Cancelled', 'Sponsor:Cancelled']); assert.equal(s.doc.SignOffStatus, 'Not complete');
});
test('an edit during sign-off cancels it, even as the last person approves', async () => {
  let s = await ready({}, s => { s.answers.Sponsor = () => { s.edit(); return 'Approve'; }; }); assert.deepEqual(s.log(), ['Service owner:Approved', 'PMO:Approved', 'Sponsor:Cancelled']); assert.equal(s.doc.ApprovalStatus, 'Draft'); assert.equal(s.doc.SignOffStatus, 'Not complete'); assert.match(s.lists[LOG][2].AnswerComments, /Answer given: Approve/);
  s = await ready({}, s => { let n = 0; s.answers.Sponsor = () => { s.locked = () => ++n < 3; s.waited = () => { if (n === 1) s.edit(); }; return 'Approve'; }; }); assert.equal(s.doc.ApprovalStatus, 'Draft', 'changed while the flow waited for it to close'); assert.equal(s.doc.SignOffStatus, 'Not complete');
});
test('a document that is open when the last person approves is updated once it is closed', async () => { const s = await ready({}, s => { let n = 0; s.answers.Sponsor = () => { s.locked = () => ++n < 5; return 'Approve'; }; }); assert.equal(s.doc.ApprovalStatus, 'Approved'); const t = await ready({}, s => { s.answers.Sponsor = () => { s.locked = () => true; return 'Approve'; }; }); assert.equal(t.doc.ApprovalStatus, 'Draft'); assert.equal(t.mails.at(-1)['emailMessage/To'], 'help@example.com'); });
test('starting again while someone is deciding replaces the old request', async () => {
  let release, first = true; const s = new Site(); s.answers['Service owner'] = () => { if (!first) return 'Approve'; first = false; return new Promise(r => { release = () => r('Reject'); }); };
  s.pause = () => !!release && !s.done; s.edit({ SignOffStatus: 'Ready for sign-off' }); await s.settle(); s.edit({ SignOffStatus: 'Ready for sign-off' }); s.done = true; release(); await s.settle();
  assert.deepEqual(s.log(), ['Service owner:Cancelled', 'PMO:Cancelled', 'Sponsor:Cancelled', 'Service owner:Approved', 'PMO:Approved', 'Sponsor:Approved']); assert.equal(s.doc.ApprovalStatus, 'Approved'); assert.deepEqual(s.fails, []);
});
test('nobody is asked when a rule or a person is missing, the file is open, or it is switched off', async () => {
  let s = await ready({ project: { Sponsor: null } }); assert.match(s.doc.SignOffNote, /Nobody is named to sign as: Sponsor/); assert.equal(s.doc.SignOffStatus, 'Not complete');
  s = await ready({ rules: [] }); assert.match(s.doc.SignOffNote, /no active row for the type Business Case/); assert.equal(s.lists[LOG].length, 0);
  s = await ready({}, s => { s.doc.WorkstreamId = null; }); assert.match(s.doc.SignOffNote, /Service owner, Sponsor/);
  s = await ready({}, s => { s.locked = () => true; }); assert.match(s.mails[0]['emailMessage/Subject'], /could not start/); assert.equal(s.asked.length, 0);
  s = await ready({ enabled: false }); assert.equal(s.doc.SignOffStatus, 'Not started'); assert.match(s.doc.SignOffNote, /switched off/); assert.equal(s.asked.length, 0);
});
test('flows stay within 8 levels of nested actions', () => { const deep = (a, n = 1) => Math.max(0, ...Object.values(a).map(v => Math.max(n, deep(v.actions || {}, n + 1), deep(v.else?.actions || {}, n + 1)))); for (const f of FLOWS) assert.ok(deep(f.actions) <= 8, f.displayName + deep(f.actions)); });

const pwsh = process.env.PWSH || 'pwsh';
test('Add-SignOffRules.ps1 adds the rules once, in order, and keeps the PMO\'s own', { skip: spawnSync(pwsh, ['-v']).error ? 'PowerShell 7 is not installed' : false }, async () => {
  let sp; const server = http.createServer((q, s) => { let b = ''; q.on('data', c => { b += c; }).on('end', () => { const r = sp.rest(q.method, q.url, { Accept: 'nometadata' }, b); s.writeHead(r.status, { 'content-type': 'application/json' }); s.end(JSON.stringify(r.body)); }); }); await new Promise(r => server.listen(0, r)); const url = `http://localhost:${server.address().port}/sites/p`; sp = new Fake(url);
  const mock = 'function Connect-PnPOnline { param($Url,[switch]$Interactive,$ClientId,$Tenant,$Thumbprint,[switch]$ReturnConnection) 1 }; function Invoke-PnPSPRestMethod { param($Method,$Url,$Content,$ContentType,$Connection) $a = @{ Method = $Method; Uri = $Url }; if ($Content) { $a.Body = $Content }; Invoke-RestMethod @a }';
  const ps = (x = '', pmo = 'a@x.com;b@x.com') => new Promise(done => { const p = spawn(pwsh, ['-NoProfile', '-Command', `${mock}; & '${path.join(root, 'provisioning/Add-SignOffRules.ps1')}' -SiteUrl '${url}' -PmoApprovers '${pmo}' -ITOperationsApprovers 'o@x.com' -ClientId x -Interactive ${x}`], { env: { ...process.env, NO_PROXY: 'localhost', no_proxy: 'localhost' } }); let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('close', code => done({ code, out })); });
  try { const rules = sp.lists[RULES].items; assert.notEqual((await ps('', 'nope')).code, 0); assert.equal((await ps('-PlanOnly')).code, 0); assert.equal(rules.length, 0); rules.push({ Id: 1, DocumentType: 'Other', StepOrder: 1, SignatoryRole: 'PMO' });
    const r = await ps(); assert.equal(r.code, 0, r.out); await ps(); assert.equal(rules.length, 17); const of = t => rules.filter(x => x.DocumentType === t).map(x => x.StepOrder + x.SignatoryRole); assert.deepEqual(of('Business Case'), ['1Service owner', '2PMO', '3Sponsor']); assert.deepEqual(of('BAU Handover'), ['1Service owner', '2IT Operations']); assert.deepEqual(of('Other'), ['1PMO']); assert.deepEqual([...new Set(rules.map(x => x.DocumentType))].sort(), [...SCHEMA[RULES].fields[0].choices].sort());
  } finally { server.close(); }
});
