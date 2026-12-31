// node --test solutions/ProjectControlCentre/tests/script.test.js : runs New-ProjectInSharePoint.ps1 against the same simulated site.
// Needs PowerShell 7 (pwsh on the PATH, or its path in PWSH). The PnP commands are replaced by small stand-ins.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), { execFileSync, spawn, spawnSync } = require('child_process');
const { Fake } = require('./fake-sharepoint.js'), root = path.join(__dirname, '..'), pwsh = process.env.PWSH || 'pwsh', none = spawnSync(pwsh, ['-v']).error ? 'PowerShell 7 is not installed' : false;
const MOCK = `
function Connect-PnPOnline { param($Url,[switch]$Interactive,$ClientId,$Tenant,$Thumbprint,[switch]$ReturnConnection) 'c' }
function Invoke-PnPSPRestMethod { param($Method,$Url,$Content,$ContentType,$Accept,$Connection)
  $a = @{ Method = $Method; Uri = $Url; Headers = @{ Accept = ($Accept ?? 'application/json;odata=nometadata') }; ContentType = 'application/json' }; if ($Content) { $a.Body = [Text.Encoding]::UTF8.GetBytes($Content) }; Invoke-RestMethod @a }
function Resolve-PnPFolder { param($SiteRelativePath,$Connection) Invoke-RestMethod -Method Post -Uri "$env:FAKE/_api/web/folders" -Body (@{ ServerRelativeUrl = $SiteRelativePath } | ConvertTo-Json) }
function Add-PnPFile { param($Folder,$FileName,$Stream,$Values,$Connection) Invoke-RestMethod -Method Post -Uri "$env:FAKE/file" -Body (@{ name = "$Folder/$FileName"; b64 = [Convert]::ToBase64String($Stream.ToArray()); values = $Values } | ConvertTo-Json) }
`;
test('the script makes the same project, then changes nothing when run again', { skip: none }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcc-')); let sp;
  const server = http.createServer((q, s) => { let b = ''; q.on('data', c => { b += c; }).on('end', () => { let r; try { if (q.url.endsWith('/file')) { const d = JSON.parse(b); sp.files[d.name] = { DocumentType: d.values.DocumentType, WorkstreamId: d.values.Workstream, ApprovalStatus: d.values.ApprovalStatus, bytes: Buffer.from(d.b64, 'base64') }; r = { status: 200, body: {} }; } else r = sp.rest(q.method, q.url, { Accept: q.headers.accept }, b); } catch (e) { r = { status: 500, body: { error: { message: e.message } } }; } s.writeHead(r.status, { 'content-type': 'application/json' }); s.end(JSON.stringify(r.body)); }); });
  await new Promise(r => server.listen(0, r)); const url = `http://localhost:${server.address().port}/sites/projects`; sp = new Fake(url);
  fs.writeFileSync(dir + '/b.json', JSON.stringify({ name: `O'Hara "dock" & é`, objective: 'x', area: 'Ops', sponsor: 'Sam', sponsorEmail: 'sam@example.com', pm: 'Pat', pmEmail: 'gone@example.com', type: 'Migration', start: '2027-02-01', finish: '2027-09-30', budget: 1000 }));
  execFileSync('node', [path.join(root, 'skills/hpuk-project-builder/scripts/make_project.js'), dir + '/b.json', '--id', 'PRJ-2027-007', '--out', dir]); const B = JSON.parse(fs.readFileSync(dir + '/PRJ-2027-007 build.json', 'utf8')), total = B.lists.reduce((a, l) => a + l.items.length, 0) + 1;
  const ps = extra => new Promise(done => { const p = spawn(pwsh, ['-NoProfile', '-Command', `${MOCK}; & '${path.join(root, 'provisioning/New-ProjectInSharePoint.ps1')}' -SiteUrl '${url}' -BuildFile '${dir}/PRJ-2027-007 build.json' -ClientId x -Interactive ${extra}`], { env: { ...process.env, FAKE: url, NO_PROXY: 'localhost', no_proxy: 'localhost' } }); let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; }); p.on('close', code => done({ code, out })); });
  const rows = () => Object.values(sp.lists).reduce((a, l) => a + l.items.length, 0);
  try {
    let r = await ps('-PlanOnly'); assert.equal(r.code, 0, r.out); assert.match(r.out, /PLAN ONLY/); assert.ok(sp.log.every(l => l.startsWith('GET')), 'the plan changed something'); assert.equal(rows(), 0);
    sp.broken = (m, u) => /savepage/.test(u); r = await ps(''); assert.notEqual(r.code, 0); assert.match(r.out.replace(/\s+/g, ' '), /only partly set up/);
    sp.broken = () => false; r = await ps(''); assert.equal(r.code, 0, r.out); assert.match(r.out, /Ready: /); assert.equal(rows(), total); assert.equal(Object.keys(sp.files).length, 15);
    assert.ok(Object.values(sp.files).every(f => f.bytes.length > 100 && f.WorkstreamId === sp.lists['PMO Workstreams'].items[0].Id)); assert.equal(sp.lists['PMO Workstreams'].items[0].Title, `O'Hara "dock" & é`); assert.equal(sp.lists['PMO Workstreams'].items[0].WorkstreamLeadId, null);
    assert.equal(sp.pages['PRJ-2027-007.aspx'].Level, 1); assert.ok(!sp.pages['PRJ-2027-007.aspx'].CanvasContent1.includes('@@')); assert.equal(Object.values(sp.lists).reduce((a, l) => a + l.views.length, 0), 3);
    const n = sp.log.length; r = await ps(''); assert.equal(r.code, 0, r.out); assert.ok(sp.log.slice(n).every(l => l.startsWith('GET') || l.includes('ensureuser')), 'a repeat run changed something');
  } finally { server.close(); fs.rmSync(dir, { recursive: true }); }
});
