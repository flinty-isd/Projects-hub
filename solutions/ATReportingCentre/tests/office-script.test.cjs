// Checks the built Office Script powerautomate/office-scripts/AT-Parse-CSV.ts:
//  1. type-checks it strictly (Office Scripts reject implicit and explicit `any`)
//  2. runs parseAtCsv on the sample exports, the templates and awkward Excel-style files
//
//   node tests/office-script.test.cjs     (needs the typescript package: npm i typescript)
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'powerautomate', 'office-scripts', 'AT-Parse-CSV.ts');
const code = fs.readFileSync(SRC, 'utf8');
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures++; };

// 1. strict type check, with a stub for the ExcelScript API
const stub = 'declare namespace ExcelScript { interface Workbook { getName(): string } }';
const files = {'/s.ts': code, '/stub.d.ts': stub};
const opts = {strict: true, noImplicitAny: true, target: ts.ScriptTarget.ES2017, lib: ['lib.es2017.d.ts'], noEmit: true, types: []};
const host = ts.createCompilerHost(opts);
const orig = host.getSourceFile;
host.getSourceFile = (n, v) => files[n] !== undefined ? ts.createSourceFile(n, files[n], v) : orig(n, v);
host.fileExists = n => files[n] !== undefined || ts.sys.fileExists(n);
host.readFile = n => files[n] !== undefined ? files[n] : ts.sys.readFile(n);
const diags = ts.getPreEmitDiagnostics(ts.createProgram(['/s.ts', '/stub.d.ts'], opts, host));
ok(diags.length === 0, 'type-checks strictly' + (diags.length ? ': ' + diags.map(d => ts.flattenDiagnosticMessageText(d.messageText, ' ')).slice(0, 5).join(' | ') : ''));
ok(!/:\s*any\b|as any\b|<any>/.test(code), 'no explicit any');
ok(/function main\(workbook: ExcelScript\.Workbook, csv: string, fileName: string, dateOrder: string\): string/.test(code), 'main signature the flow calls');

// 2. behaviour
const js = ts.transpileModule(code, {compilerOptions: {target: ts.ScriptTarget.ES2017}}).outputText;
const parseAtCsv = new Function(js + '\nreturn parseAtCsv;')();
const run = (file, order = 'DMY') => parseAtCsv(fs.readFileSync(file, 'utf8'), path.basename(file), order);

const w = run(path.join(ROOT, 'samples', 'AT Weekly Ops.csv'));
ok(w.ok && w.list === 'AT Weekly Ops' && w.keyColumn === 'WeekKey' && w.rows.length === 1 && w.skipped === 3, 'sample weekly export: 1 row, 3 blank-key rows skipped');
const v = w.rows[0].values;
ok(v.WeekStartDate === '2026-06-15T12:00:00Z' && w.dateOrder.startsWith('MDY (from the file)'), 'month-first export detected from 6/15/2026 even with DMY default');
ok(v.TotalContainers === 0 && v.ShiftTargetUtilisation === '8,500%' && v.Title === '2026-W25', 'numbers typed, percentages kept as text, Title = key');
const b = run(path.join(ROOT, 'samples', 'AT Blockers.csv'));
ok(b.rows[0].values.Escalated1 === false && b.rows[0].values.Title === '' && b.rows[0].values.Owner === '', 'blockers: boolean typed, blanks kept blank');
const dec = run(path.join(ROOT, 'templates', 'examples', 'AT Decisions.csv'));
ok(dec.ok && dec.rows[0].values.Options.split('\n').length === 2, 'multi-line quoted Options kept');
for (const f of fs.readdirSync(path.join(ROOT, 'templates', 'examples'))) {
  const r = run(path.join(ROOT, 'templates', 'examples', f));
  ok(r.ok && r.problemCount === 0 && r.list + '.csv' === f, `example ${f}: recognised, no problems`);
}
const blank = run(path.join(ROOT, 'templates', 'AT Roadmap.csv'));
ok(blank.ok && blank.rows.length === 0, 'blank template: recognised, nothing to write');

// Excel "CSV UTF-8" style: minimal quoting, UK dates, comma inside a quoted field, line break in a field
const excel = '\uFEFFTitle,BlockerID,Description,Impact,Category,Status,Severity,Owner,DueDate,Mitigation,Escalated,RaisedDate,LastUpdated,Escalated1\r\n' +
  'Block transfers,BLK-010,"Too many transfers, AT reroutes","Line one\nline two",Operations,Open,High,Yard Ops; AT Lead,05/02/2027,Review,Yes,01/12/2026,01/12/2026,TRUE\r\n' +
  'Dup,BLK-010,x,x,Operations,Open,Low,A,05/02/2027,x,No,01/12/2026,01/12/2026,FALSE\r\n' +
  ',,,,,,,,,,,,,\r\n';
const e = parseAtCsv(excel, 'my blockers.csv', 'DMY');
const er = e.rows[0].values;
ok(e.ok && e.list === 'AT Blockers' && e.rows.length === 1 && e.duplicates[0] === 'BLK-010', 'Excel-saved file: matched by columns, duplicate key reported, first row used');
ok(er.Description === 'Too many transfers, AT reroutes' && er.Impact === 'Line one\nline two' && er.Escalated1 === true, 'quoted comma and line break kept; TRUE read as boolean');
ok(er.DueDate === '2027-02-05T12:00:00Z', 'ambiguous 05/02/2027 read with the DMY default');
ok(parseAtCsv(excel, 'x.csv', 'MDY').rows[0].values.DueDate === '2027-05-02T12:00:00Z', 'and with MDY when the flow says so');

const semi = 'Workstream;StartDate;EndDate;BarLabel;Status\nBerth 9;2027-01-04;31/03/2027;UAT;Planned\n';
const s = parseAtCsv(semi, 'roadmap.csv', 'MDY');
ok(s.ok && s.rows[0].values.EndDate === '2027-03-31T12:00:00Z' && s.dateOrder.startsWith('DMY (from the file)'), 'semicolons; day-first detected from 31/03');

const mixed = 'Workstream,StartDate,EndDate,BarLabel,Status\nA,13/01/2027,01/20/2027,,Planned\n';
ok(!parseAtCsv(mixed, 'r.csv', 'DMY').ok, 'mixed day-first and month-first dates rejected');

const bad = 'Title,IssueID,Detail,WeekLabel,Occurrences,Status,RaisedDate\nX,ISS-50,d,Week 1,lots,Open,31/02/2026\nY,ISS-51,d,Week 1,"1,200",Open,2026-02-03\n';
const br = parseAtCsv(bad, 'issues.csv', 'DMY');
ok(br.ok && br.problemCount === 2 && br.rows[0].values.Occurrences === undefined && br.rows[0].values.RaisedDate === undefined && br.rows[0].values.Title === 'X', 'bad number and impossible date left out and reported; rest of the row kept');
ok(br.rows[1].values.Occurrences === 1200, '"1,200" read as 1200');

const unknown = parseAtCsv('Alpha,Beta\n1,2\n', 'misc.csv', 'DMY');
ok(!unknown.ok && /don't match any AT list/.test(unknown.message), 'unknown columns rejected with a message');
ok(!parseAtCsv('', 'empty.csv', 'DMY').ok, 'empty file rejected');

const long = parseAtCsv('Workstream,StartDate,EndDate,BarLabel,Status\nA,2027-01-01,2027-02-01,' + 'x'.repeat(300) + ',Planned\n', 'r.csv', 'DMY');
ok(long.rows[0].problems.length === 1 && long.rows[0].values.BarLabel === undefined, 'text over 255 characters reported');

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
