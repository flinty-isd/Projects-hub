/* Makes everything for a new project from a brief.
   node make_project.js brief.json [--out DIR] [--id PRJ-2027-004] [--today YYYY-MM-DD]
   Writes "<id> build.json" (for SharePoint) and "<id> project kit.zip" (documents, workbook, calendar, backup).
   node make_project.js --fields      lists what the brief can hold */
{
const fs = require('fs'), path = require('path'), args = process.argv.slice(2);
const opt = n => { const i = args.indexOf('--' + n); return i < 0 ? '' : args.splice(i, 2)[1]; };
const outDir = opt('out') || '.', idArg = opt('id'), now = new Date(), day = opt('today') || new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const fail = lines => { console.error([].concat(lines).join('\n')); process.exit(1); };
if (args.includes('--fields')) {
  console.log(`Needed: name, objective, area, sponsor, pm, start, finish (YYYY-MM-DD), budget (number, 0 if not known)
Choices: type = ${Object.keys(TYPES).join(' | ')}
         approach = ${Object.keys(APPROACHES).join(' | ')}
         tier = ${TIERS.join(' | ')}
         classification = ${CLASSES.join(' | ')}
Optional: why, scopeIn, scopeOut, users, service, supplier, contingency (percent), benefit, measure, sponsorEmail, pmEmail, serviceEmail
rows: extra items per register, e.g. {"raid":[{"title":"...","type":"Risk","prob":4,"impact":4}]}\n`);
  for (const r of REGISTERS) console.log(`  ${r.k}: ${r.cols.filter(c => !c.auto).map(c => c.k + (c.req ? '*' : '') + (c.t === 'choice' ? `(${c.o.join('/')})` : c.t === 'text' ? '' : `[${c.t}]`)).join(', ')}`);
  process.exit(0);
}
if (!args[0]) fail('Give the brief file: node make_project.js brief.json --out DIR');
let o; try { o = JSON.parse(fs.readFileSync(args[0], 'utf8')); } catch (e) { fail(`Could not read ${args[0]}: ${e.message}`); }
o = { type: 'Business change', approach: 'Stage-gated', tier: 'Standard', classification: 'Internal', budget: 0, contingency: 10, ...o };
const id = idArg || nextProjectId([], day); if (!/^PRJ-\d{4}-\d{3}$/.test(id)) fail('The project ID must look like PRJ-2027-001');
const bad = Object.entries(checkProject(o, [])).map(([k, v]) => `${k}: ${v}`);
for (const [k, set] of [['type', Object.keys(TYPES)], ['approach', Object.keys(APPROACHES)], ['tier', TIERS], ['classification', CLASSES]]) if (!set.includes(o[k])) bad.push(`${k}: choose one of ${set.join(', ')}`);
if (!isDate(day)) bad.push('today: use YYYY-MM-DD');
const known = new Set('name objective why scopeIn scopeOut area sponsor pm users service supplier type approach tier classification start finish budget contingency benefit measure sponsorEmail pmEmail serviceEmail rows'.split(' '));
for (const k of Object.keys(o)) if (!known.has(k)) bad.push(`${k}: not a field in the brief (run --fields)`);
if (bad.length) fail(['Fix these in the brief:', ...bad.map(x => '  ' + x)]);
const { rows = {}, ...brief } = o, { project, regs } = createProject(brief, id, day);
for (const [k, list] of Object.entries(rows)) {
  if (!REG[k]) { bad.push(`rows.${k}: no such register`); continue; }
  for (const [i, given] of [].concat(list).entries()) {
    const cols = REG[k].cols, row = { ...Object.fromEntries(cols.filter(c => c.def != null).map(c => [c.k, c.def])), ...given }, at = `rows.${k}[${i}]`;
    for (const [f, v] of Object.entries(given)) { const c = cols.find(c => c.k === f); if (!c) bad.push(`${at}.${f}: no such column`); else if (c.t === 'choice' && !c.o.includes(v)) bad.push(`${at}.${f}: choose one of ${c.o.join(', ')}`); else if (c.t === 'date' && v && !isDate(v)) bad.push(`${at}.${f}: use YYYY-MM-DD`); }
    const ref = nextRef(regs[k] || {}, REG[k].pre), done = settle(k, row, null, day); bad.push(...checkRow(k, done, regs, ref).map(e => `${at}: ${[].concat(e).join(' ')}`)); (regs[k] ||= {})[ref] = done;
  }
}
if (bad.length) fail(['Fix these in the brief:', ...bad.map(x => '  ' + x)]);
const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, ''), build = buildFile(project, regs, day, stamp);
fs.mkdirSync(outDir, { recursive: true });
const w = (n, d) => { const f = path.join(outDir, `${id} ${n}`); fs.writeFileSync(f, d); console.log('Wrote ' + f); };
w('build.json', build); w('project kit.zip', Buffer.from(fullKit(project, regs, day, stamp)));
console.log('\n' + JSON.parse(build).summary);
if (finishOf(rowsOf(regs, 'plan')) > o.finish) console.log(`\nWARNING: the plan does not fit before the target finish. It ends ${fmtDate(finishOf(rowsOf(regs, 'plan')))}.`);
if (/onf/.test(o.classification)) console.log(`\nWARNING: this project is ${o.classification.toLowerCase()}. Everyone who can open the projects site can read it there.`);
}
