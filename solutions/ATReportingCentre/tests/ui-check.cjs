// End-to-end check of AT-Reporting-Centre.html in Chromium (Playwright).
//
//   node tests/ui-check.cjs
//
// A: opened as a local file: sample data, every view, CSV upload, findings.
// B: served as https://tenant.sharepoint.com/sites/AT/SiteAssets/AT-Reporting-Centre.aspx
//    against an in-memory mock of the SharePoint REST API: create lists, copy
//    CSV rows in, read the lists back, run the decision workflow.
// Exits non-zero on the first failed check or any page error.
const {chromium} = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PAGE = path.join(ROOT, 'AT-Reporting-Centre.html');
const SAMPLES = path.join(ROOT, 'samples');
const OUT = process.env.SHOT_DIR || '';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };

/* ---------------- Mock SharePoint ---------------- */
function mockSharePoint() {
  const SITE = 'https://tenant.sharepoint.com/sites/AT';
  const lists = {};
  let clock = Date.parse('2026-12-15T09:00:00Z');
  const stamp = () => new Date(clock += 1000).toISOString().replace(/\.\d+Z$/, 'Z');
  const calls = [];
  const newList = title => {
    const ent = 'SP.Data.' + title.replace(/[^A-Za-z0-9]/g, '') + 'ListItem';
    lists[title.toLowerCase()] = {title, ent, nextId: 1, items: [], fields: [{InternalName: 'Title', EntityPropertyName: 'Title', Title: 'Title', TypeAsString: 'Text', Hidden: false, ReadOnlyField: false, Required: true}]};
  };
  const ddmmyyyy = iso => { const d = new Date(iso); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`; };
  const fva = (l, it) => Object.fromEntries(l.fields.map(f => [f.InternalName, it[f.EntityPropertyName] == null ? '' : f.TypeAsString === 'DateTime' ? ddmmyyyy(it[f.EntityPropertyName]) : String(it[f.EntityPropertyName])]));
  async function handle(route) {
    const req = route.request(), url = new URL(req.url()), p = decodeURIComponent(url.pathname), m = req.method();
    const h = req.headers();
    const json = (status, body) => route.fulfill({status, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body)});
    const err = (status, msg) => json(status, {'odata.error': {code: '-1', message: {lang: 'en-US', value: msg}}});
    calls.push(`${m} ${p}${url.search}`);
    if (!p.includes('/_api/')) return route.fulfill({status: 200, contentType: 'text/html', body: fs.readFileSync(PAGE)});
    if (!p.startsWith('/sites/AT/_api/')) return err(404, 'Not found');
    const api = p.slice('/sites/AT/_api/'.length);
    if (m !== 'GET' && !h['x-requestdigest'] && api !== 'contextinfo') return err(403, 'The security validation for this page is invalid.');
    if (api === 'contextinfo') return json(200, {FormDigestValue: 'digest-1', FormDigestTimeoutSeconds: 1800});
    if (api === 'web') return json(200, {Url: SITE, Title: 'AT Programme'});
    if (api === 'web/currentuser') return json(200, {Title: 'Test Approver', Email: 'approver@example.test', Id: 7});
    if (api === 'web/lists' && m === 'GET') return json(200, {value: Object.values(lists).map(l => ({Title: l.title, ItemCount: l.items.length, BaseTemplate: 100}))});
    if (api === 'web/lists' && m === 'POST') { const b = JSON.parse(req.postData()); if (lists[b.Title.toLowerCase()]) return err(500, 'A list with that title already exists.'); newList(b.Title); return json(201, {Title: b.Title}); }
    const lm = api.match(/^web\/lists\/getbytitle\('((?:[^']|'')*)'\)(.*)$/);
    if (!lm) return err(400, 'Unsupported mock call: ' + api);
    const l = lists[lm[1].replace(/''/g, "'").toLowerCase()], rest = lm[2];
    if (!l) return err(404, `List '${lm[1]}' does not exist at site with URL '${SITE}'.`);
    const slug = l.title.replace(/[^A-Za-z0-9]/g, '');
    if (rest === '') return json(200, {Title: l.title, Id: 'guid-' + slug, ItemCount: l.items.length, DefaultDisplayFormUrl: `/sites/AT/Lists/${slug}/DispForm.aspx`, DefaultNewFormUrl: `/sites/AT/Lists/${slug}/NewForm.aspx`, DefaultViewUrl: `/sites/AT/Lists/${slug}/AllItems.aspx`, ListItemEntityTypeFullName: l.ent});
    if (rest === '/fields' && m === 'GET') return json(200, {value: l.fields});
    if (rest === "/fields/getbyinternalnameortitle('Title')") { l.fields[0].Required = false; return json(204); }
    if (rest === '/fields/createfieldasxml') {
      const x = JSON.parse(req.postData()).parameters.SchemaXml;
      const type = x.match(/Type="(\w+)"/)[1], name = x.match(/ Name="(\w+)"/)[1], disp = x.match(/DisplayName="([^"]+)"/)[1];
      l.fields.push({InternalName: name, EntityPropertyName: name, Title: disp, TypeAsString: type, Hidden: false, ReadOnlyField: false});
      return json(201, {InternalName: name});
    }
    const validate = b => {
      if (!b.__metadata || b.__metadata.type !== l.ent) return 'Wrong or missing __metadata type';
      for (const [k, v] of Object.entries(b)) {
        if (k === '__metadata') continue;
        const f = l.fields.find(x => x.EntityPropertyName === k);
        if (!f) return `The property '${k}' does not exist on type '${l.ent}'.`;
        if (v === null) continue;
        if (f.TypeAsString === 'Number' && typeof v !== 'number') return `${k}: expected a number`;
        if (f.TypeAsString === 'DateTime' && !/^\d{4}-\d{2}-\d{2}T/.test(v)) return `${k}: expected an ISO date`;
        if (f.TypeAsString === 'Boolean' && typeof v !== 'boolean') return `${k}: expected a boolean`;
      }
      return '';
    };
    if (rest === '/items' && m === 'POST') { const b = JSON.parse(req.postData()); const e = validate(b); if (e) return err(400, e); delete b.__metadata; const it = {...b, ID: l.nextId++, Modified: stamp()}; l.items.push(it); return json(201, it); }
    if (rest.startsWith('/items?') || rest === '/items') {
      return json(200, {value: l.items.map(it => ({...it, FieldValuesAsText: fva(l, it)}))});
    }
    const im = rest.match(/^\/items\((\d+)\)$/);
    if (im) {
      const it = l.items.find(x => x.ID === +im[1]); if (!it) return err(404, 'Item does not exist');
      if (m === 'GET') return json(200, {Modified: it.Modified});
      if (h['x-http-method'] === 'MERGE') { const b = JSON.parse(req.postData()); const e = validate(b); if (e) return err(400, e); delete b.__metadata; Object.assign(it, b, {Modified: stamp()}); return json(204); }
    }
    return err(400, 'Unsupported mock call: ' + m + ' ' + api);
  }
  return {SITE, lists, calls, handle};
}

/* ---------------- Helpers ---------------- */
async function newPage(browser, errors) {
  const ctx = await browser.newContext({viewport: {width: 1366, height: 900}, deviceScaleFactor: 1});
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', msg => { if (msg.type() === 'error' && !/Failed to load resource/.test(msg.text())) errors.push('console: ' + msg.text()); });
  page.on('dialog', d => d.accept());
  return page;
}
const view = async (page, id) => { await page.click(`nav button[data-view="${id}"]`); await page.waitForTimeout(100); };
const text = page => page.locator('#content').innerText();
const shot = async (page, name) => { if (OUT) await page.screenshot({path: path.join(OUT, name), fullPage: true}); };

(async () => {
  const browser = await chromium.launch();

  /* ===== A: local file, sample data, CSV upload ===== */
  {
    const errors = [];
    const page = await newPage(browser, errors);
    await page.goto('file://' + PAGE);
    await page.waitForSelector('#nav button');
    ok(/Sample data, not live/.test(await page.locator('#status').innerText()), 'A: sample data badge shown when not on SharePoint');
    const ov = await text(page);
    ok(/Weekly operations · Week 25/.test(ov) && /Monthly performance · June 2026/.test(ov), 'A: overview shows latest week and month');
    await shot(page, 'a-overview.png');
    for (const [id] of [['weekly'], ['monthly'], ['blockers'], ['issues'], ['roadmap'], ['decisions'], ['audit'], ['boardpack'], ['quality'], ['sources']]) {
      await view(page, id);
      ok((await text(page)).length > 50, `A: view ${id} renders`);
    }
    await view(page, 'quality');
    const q = await text(page);
    for (const re of [/ShiftTargetUtilisation = 8,500%/, /Expected -40/, /Category and status look swapped/, /BLK-001 has no Owner or DueDate/, /Success with no records/, /Output not evidenced/, /AT Blockers 1\.csv is byte-identical to AT Blockers\.csv/, /Trends cannot be established/, /EvidenceLink = "0" is not a link/])
      ok(re.test(q), 'A: finding ' + re);
    await shot(page, 'a-quality.png');

    await view(page, 'blockers');
    ok(await page.locator('#tbl-blockers tbody tr').count() === 1, 'A: blockers table shows 1 keyed row by default');
    await page.check('input[data-blank="blockers"]');
    ok(await page.locator('#tbl-blockers tbody tr').count() === 3, 'A: blank-key rows shown on request');
    await page.fill('input[data-search="blockers"]', 'zzz');
    ok(/No matching rows/.test(await page.locator('#tbl-blockers').innerText()), 'A: filter works');

    await view(page, 'roadmap');
    ok(await page.locator('.gbar').count() === 7, 'A: roadmap timeline has 7 bars');

    // CSV upload: two new weeks (semicolon-delimited, UK dates) + an unknown file.
    await view(page, 'sources');
    await page.selectOption('#dateorder', 'DMY');
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'atrc-'));
    fs.writeFileSync(path.join(tmp, 'weeks.csv'), '\uFEFFWeekLabel;WeekKey;WeekStartDate;WeekEndDate;TotalContainers;AvgMPH;Utilisation;AvgCycle;ShiftTargetContainers;ShiftTargetMPH;ShiftTargetUtilisation;WeekType;DataStatus;LastUpdated\r\n' +
      'Week 26;2026-W26;22/06/2026;28/06/2026;640;1.8;78%;33;700;2.5;85%;Previous;Actual;29/06/2026\r\nWeek 27;2026-W27;29/06/2026;05/07/2026;710;1.9;80%;32;700;2.5;85%;Current;Actual;06/07/2026\r\n');
    fs.writeFileSync(path.join(tmp, 'misc.csv'), 'Alpha,Beta\r\n1,"two, with comma"\r\n');
    await page.setInputFiles('#csvpick', [path.join(tmp, 'weeks.csv'), path.join(tmp, 'misc.csv')]);
    await page.waitForTimeout(300);
    const src = await text(page);
    ok(/weeks\.csv: loaded as Weekly Ops \(2 rows, 2 keyed\)/.test(src), 'A: semicolon CSV detected as Weekly Ops');
    ok(/misc\.csv: columns not recognised/.test(src), 'A: unknown CSV kept as its own table');
    await view(page, 'overview');
    const ov2 = await text(page);
    ok(/Weekly operations · Week 27/.test(ov2), 'A: latest week is Week 27 after upload (UK dates parsed)');
    ok(await page.locator('figure.chart').count() >= 1, 'A: weekly trend chart appears with 2+ weeks');
    ok(await page.locator('nav button[data-view="x0"]').count() === 1, 'A: unknown CSV gets its own tab');

    // Local decision workflow.
    await view(page, 'decisions');
    await page.fill('#actorName', 'Local Tester');
    await page.click('button[data-act="submit"]');
    await page.fill('#dreason', 'Proceed subject to supplier evidence');
    await page.click('button[data-act="Approved with conditions"]');
    await page.waitForTimeout(100);
    ok(/Approved with conditions/.test(await page.locator('#decdetail').innerText()), 'A: local decision approved with conditions');
    await page.click('button[data-act="verify"]');
    ok(/Enter the condition owner/.test(await page.locator('#dfeedback').innerText()), 'A: verification requires owner, due date and evidence');
    ok(errors.length === 0, 'A: no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await page.context().close();
  }

  /* ===== B: on SharePoint (mocked REST) ===== */
  {
    const errors = [];
    const sp = mockSharePoint();
    const page = await newPage(browser, errors);
    await page.route('https://tenant.sharepoint.com/**', r => sp.handle(r));
    await page.goto(sp.SITE + '/SiteAssets/AT-Reporting-Centre.aspx');
    await page.waitForSelector('#nav button');
    await page.waitForTimeout(300);
    ok(/No data loaded yet/.test(await text(page)) && /None of the AT lists were found/.test(await text(page)), 'B: on SharePoint with no lists, says so (no sample data)');
    ok(/Signed in as Test Approver/.test(await page.locator('#status').innerText()), 'B: detects site and user from the page address');

    await view(page, 'sources');
    await page.click('button[data-src="ensure"]');
    await page.waitForTimeout(800);
    ok(Object.keys(sp.lists).length === 8, 'B: Create or repair lists creates 8 lists');
    ok(sp.lists['at weekly ops'].fields.length === 15 && sp.lists['at blockers'].fields.length === 14, 'B: lists have every schema column');
    ok(sp.lists['at blockers'].fields.find(f => f.InternalName === 'Escalated1').TypeAsString === 'Boolean', 'B: column types follow the schema');

    // Load the original CSVs and copy them in.
    const files = fs.readdirSync(SAMPLES).filter(f => f.endsWith('.csv')).map(f => path.join(SAMPLES, f));
    await page.setInputFiles('#csvpick', files);
    await page.waitForTimeout(400);
    ok(/AT Blockers 1\.csv: identical to AT Blockers\.csv/.test(await text(page)), 'B: duplicate export detected');
    const pushIds = await page.locator('button[data-push]').evaluateAll(bs => bs.map(b => b.dataset.push));
    ok(pushIds.length === 8, 'B: copy button offered for each CSV-loaded dataset');
    for (const id of pushIds) {
      await page.click(`button[data-push="${id}"]`);
      await page.waitForFunction(() => !document.querySelector('#pushprog progress'), null, {timeout: 10000});
      await page.waitForTimeout(100);
      const rep = await page.locator('details').first().innerText();
      ok(/0 failed/.test(rep), `B: copy ${id}: ${rep.split('\n')[1] || rep}`);
    }
    ok(sp.lists['at weekly ops'].items.length === 1, 'B: blank-key rows not copied by default');
    const w = sp.lists['at weekly ops'].items[0];
    ok(w.WeekStartDate === '2026-06-15T12:00:00Z' && w.TotalContainers === 0 && w.ShiftTargetUtilisation === '8,500%' && w.Title === '2026-W25', 'B: values written with correct types; percentages kept as text; Title set to key');
    ok(sp.lists['at blockers'].items[0].Escalated1 === false && sp.lists['at blockers'].items[0].Title === '', 'B: boolean written; blank Title kept blank where Title is a real column');
    // Copy again: should update, not duplicate.
    await page.setInputFiles('#csvpick', path.join(SAMPLES, 'AT Weekly Ops.csv'));
    await page.waitForTimeout(300);
    await page.click('button[data-push="weekly"]');
    await page.waitForFunction(() => !document.querySelector('#pushprog progress'));
    ok(/0 added, 1 updated/.test(await page.locator('details').first().innerText()) && sp.lists['at weekly ops'].items.length === 1, 'B: second copy updates by key instead of duplicating');

    // Read back live: clear CSV, load from SharePoint.
    await page.click('button[data-src="clearcsv"]');
    await page.click('button[data-src="loadsp"]');
    await page.waitForTimeout(500);
    ok(/Live/.test(await page.locator('#status').innerText()), 'B: status shows Live from SharePoint');
    await view(page, 'overview');
    ok(/Weekly operations · Week 25/.test(await text(page)), 'B: overview reads from the lists');
    await view(page, 'weekly');
    ok(/15\/06\/2026/.test(await page.locator('#tbl-weekly').innerText()), 'B: dates shown as SharePoint formats them');
    ok(await page.locator('#tbl-weekly a', {hasText: 'Open'}).count() === 1, 'B: each row links to its SharePoint item');
    await view(page, 'quality');
    const q = await text(page);
    ok(/Category and status look swapped/.test(q) && /8,500%/.test(q), 'B: findings computed from live list data');

    // Decision workflow against the list.
    await view(page, 'decisions');
    ok(/Recording as Test Approver/.test(await text(page)), 'B: decisions use the SharePoint user as actor');
    await page.click('button[data-act="submit"]');
    await page.waitForTimeout(300);
    await page.fill('#dreason', 'Approve phased planning subject to supplier evidence');
    await page.click('button[data-act="Approved with conditions"]');
    await page.waitForTimeout(300);
    await page.fill('#downer', 'Operations lead');
    await page.fill('#ddue', '2027-01-31');
    await page.fill('#devid', 'EVD-002');
    await page.click('button[data-act="verify"]');
    await page.waitForTimeout(300);
    const d = sp.lists['at decisions'].items.find(x => x.DecisionID === 'AT-D-003');
    ok(d && d.Status === 'Conditions verified' && d.ConditionDue === '2027-01-31T12:00:00Z' && d.ConditionOwner === 'Operations lead', 'B: decision status and condition saved to the list');
    ok(d && d.AuditLog.split('\n').length === 3 && /Test Approver \| Approved with conditions \|/.test(d.AuditLog), 'B: audit trail appended with the signed-in user');
    await shot(page, 'b-decisions.png');

    // Concurrency: someone else edits the item, then we act on the stale copy.
    await page.click('button[data-act="reopen"]');
    await page.waitForTimeout(300);
    const d2 = sp.lists['at decisions'].items.find(x => x.DecisionID === 'AT-D-003');
    d2.Modified = '2030-01-01T00:00:00Z';
    await page.click('button[data-act="submit"]');
    await page.waitForTimeout(400);
    ok(d2.Status === 'Draft', 'B: stale edit refused (item changed by someone else)');

    // New decision.
    await page.click('button[data-newdec]');
    await page.fill('#nd-title', 'Berth 6 go-live date');
    await page.fill('#nd-auth', 'Programme board');
    await page.fill('#nd-opts', 'Go live 15 June | On plan\nGo live 29 June | Two weeks more testing');
    await page.fill('#nd-rec', 'Go live 29 June');
    await page.click('button[data-act="create"]');
    await page.waitForTimeout(400);
    ok(sp.lists['at decisions'].items.some(x => x.DecisionID === 'AT-D-004' && x.Status === 'Draft'), 'B: new decision created in the list');

    await page.goto(sp.SITE + '/SiteAssets/AT-Reporting-Centre.aspx?embed=1#/overview');
    await page.waitForTimeout(500);
    ok(await page.evaluate(() => document.body.classList.contains('embed')), 'B: ?embed=1 gives the compact layout');
    await shot(page, 'b-overview-embed.png');
    ok(errors.length === 0, 'B: no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await page.context().close();
  }

  /* ===== C: CSV upload templates ===== */
  {
    const errors = [];
    const page = await newPage(browser, errors);
    await page.goto('file://' + PAGE);
    await page.waitForSelector('#nav button');
    await view(page, 'sources');
    await page.click('button[data-src="clearcsv"]');
    const tdir = path.join(ROOT, 'templates');
    const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'sharepoint', 'list-schema.json'), 'utf8'));
    await page.setInputFiles('#csvpick', schema.datasets.map(d => path.join(tdir, d.list + '.csv')));
    await page.waitForTimeout(300);
    const rep = await text(page);
    for (const d of schema.datasets) ok(new RegExp(`${d.list}\\.csv: loaded as ${d.name} \\(0 rows`).test(rep), `C: blank template ${d.list}.csv recognised as ${d.name}`);
    await page.setInputFiles('#csvpick', schema.datasets.map(d => path.join(tdir, 'examples', d.list + '.csv')));
    await page.waitForTimeout(300);
    const rep2 = await text(page);
    for (const d of schema.datasets) ok(new RegExp(`${d.list}\\.csv: loaded as ${d.name} \\((\\d+) rows, \\1 keyed\\)`).test(rep2), `C: example ${d.list}.csv loads with every row keyed`);
    await view(page, 'quality');
    const q = await page.locator('#content .finding').allInnerTexts();
    const bad = q.filter(x => /^(High|Medium)/.test(x));
    ok(bad.length === 0, 'C: examples raise no High or Medium findings' + (bad.length ? ': ' + bad.join(' | ') : ''));
    await view(page, 'overview');
    ok(/Weekly operations · Week 27/.test(await text(page)) && /Monthly performance · July 2026/.test(await text(page)), 'C: overview shows the example week and month');
    ok(errors.length === 0, 'C: no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await page.context().close();
  }

  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
