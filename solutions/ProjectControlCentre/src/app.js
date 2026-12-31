/* The screens. Everything typed by a person passes through esc() before it reaches HTML. */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const $ = s => document.querySelector(s), main = $('#main'), dlg = $('#dlg');
const today = () => iso(new Date()), stamp = () => new Date().toISOString().replace(/[-:]|\.\d+/g, '');
const ragPill = v => RAGS.includes(v) ? `<span class="rag ${v}">${v}</span>` : esc(v);

/* ---------- storage: Claude's shared database when there is one, this browser otherwise ----------
   A store has write(path, change) and remove(path), and calls onDocs({path: doc}) when data arrives.
   Paths are projects/<id> and regs/<id>.<register>. An SPFx host can pass its own as window.PCC_STORE(onDocs, onError). */
const merge = (a, b) => { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && o[k] && typeof o[k] === 'object' ? merge(o[k], b[k]) : b[k]; return o; };
const docsById = {}; let store = null, keptD = null, readable = false;
function browserStore(onDocs) {
  const KEY = 'project-control-centre'; let all = {}, ok = true;
  const read = () => { try { all = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { ok = false; } };
  const put = () => { try { localStorage.setItem(KEY, JSON.stringify(all)); return Promise.resolve(); } catch { return Promise.reject({ code: 'browser' }); } };
  try { localStorage.setItem(KEY + '-t', '1'); localStorage.removeItem(KEY + '-t'); } catch { ok = false; }
  read(); onDocs(all); addEventListener('storage', e => { if (e.key === KEY) { read(); onDocs(all); } });
  return { note: ok ? 'Saved in this browser only' : 'Not saving: this page cannot store data here', bad: !ok, write: (p, v) => { read(); all[p] = merge(all[p] || {}, v); return put(); }, remove: p => { read(); delete all[p]; return put(); } };
}
function claudeStore(db, onDocs, onError) {
  const got = { projects: null, regs: null }, queue = {}; let timer = setTimeout(() => onError('Your projects cannot be reached yet. Still trying.'), 10000);
  for (const c of ['projects', 'regs']) db.collection(c).onSnapshot(s => {
    if (s.metadata.fromCache && s.empty) return;
    got[c] = Object.fromEntries(s.docs.map(d => [`${c}/${d.id}`, d.data()]));
    if (got.projects && got.regs) { if (!s.metadata.fromCache) clearTimeout(timer); onDocs({ ...got.projects, ...got.regs }); }
  }, () => { clearTimeout(timer); onError('The connection to your saved projects was lost. Reload the page to carry on.'); });
  const line = (p, f) => { const run = (queue[p] || Promise.resolve()).catch(() => {}).then(f); queue[p] = run; return run; };
  const once = f => f().catch(e => e?.code === 'unavailable' || e?.code === 'resource_exhausted' ? new Promise(r => setTimeout(r, 900 + Math.random() * 900)).then(f) : Promise.reject(e));
  return { note: 'Saved', write: (p, v, fresh) => line(p, () => once(() => fresh ? db.doc(p).set(v) : db.doc(p).update(v))), remove: p => line(p, () => once(() => db.doc(p).delete())) };
}
const setNote = t => { $('#state').textContent = t; };
function onDocs(all) { for (const k in docsById) if (!(k in all)) delete docsById[k]; Object.assign(docsById, all); readable = true; if (store) setNote(store.note); if (view.name !== 'new' || !main.querySelector('#wform')) render(); if (keptD && docsById['projects/' + view.id]) { const k = keptD; keptD = null; editRow(k.k, k.id, k.v); } }
function onError(m) { setNote(m); if (!readable) main.innerHTML = `<p class="note warn">${esc(m)}</p>`; }
/** Save a change: shown at once, then stored. */
async function save(path, change, fresh) {
  const before = docsById[path]; docsById[path] = fresh ? change : merge(before || {}, change);
  setNote('Saving…');
  try { await store.write(path, change, fresh); setNote(store.note); return true; } catch (e) {
    if (before) docsById[path] = before; else delete docsById[path];
    setNote('Last change not saved'); toast(e?.code === 'quota_exceeded' ? 'Not saved: storage is full. Download a backup, then delete an old project.' : e?.code === 'invalid_argument' ? 'Not saved: you can view this page but not change it.' : 'Not saved. Check your connection and try again.'); render(); return false;
  }
}
const projects = () => Object.entries(docsById).filter(([k]) => k.startsWith('projects/')).map(([, p]) => p).sort((a, b) => a.id < b.id ? 1 : -1);
const regDoc = (id, k) => `regs/${id}.${k}`;
const dataOf = id => Object.fromEntries(REGISTERS.map(r => [r.k, docsById[regDoc(id, r.k)]?.rows || {}]));

/* ---------- messages, downloads, routing ---------- */
let toastT;
function toast(text, label, fn) { const t = $('#toast'); clearTimeout(toastT); t.replaceChildren(Object.assign(document.createElement('span'), { textContent: text })); if (label) { const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick: () => { t.replaceChildren(); fn(); } }); t.append(b); } toastT = setTimeout(() => t.replaceChildren(), label ? 9000 : 5000); }
let saver = null;
async function download(filename, data) {
  if (saver) { try { await saver.save({ filename, data }); toast(`${filename} is ready`); } catch (e) { toast(e?.code === 'declined' ? 'Download cancelled' : e?.code === 'rate_limited' ? 'Another download is waiting. Try again in a moment.' : 'This file could not be saved here. Open the page in a browser and try again.'); } return; }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([data])), download: filename }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); toast(`${filename} downloaded`);
}
const copy = async t => { try { await navigator.clipboard.writeText(t); toast('Reminder copied. Paste it into Teams or email.'); } catch { openText('Copy this reminder', t); } };
let view = { name: 'home' }, filter = { q: '', open: true, sort: '', dir: 1 }, W = null;
const parse = () => { const h = location.hash.slice(1); if (h === 'new') return { name: 'new' }; const m = h.match(/^(PRJ-\d{4}-\d{3,})(?:-([a-z]+))?$/); return m ? { name: 'project', id: m[1], tab: m[2] || 'overview' } : { name: 'home' }; };
const go = h => { if (location.hash.slice(1) === h) route(); else location.hash = h; };
function route() { const old = view; view = parse(); if (old.tab !== view.tab || old.id !== view.id) filter = { q: '', open: view.tab !== 'gates', sort: '', dir: 1 }; if (view.name === 'new' && !W) W = freshWizard(); if (readable) { render(); if (old.name !== view.name || old.tab !== view.tab || old.id !== view.id) { scrollTo(0, 0); main.focus({ preventScroll: true }); } } }

/* ---------- portfolio ---------- */
function homeHtml() {
  const list = projects(), t = today();
  if (!list.length) return `<div class="empty"><h1>Create your first project</h1><p>Answer a few questions. You get a dated plan, RAID log, budget, stakeholder and communications plans, gates, a handover list and ${DOCS.length} Word documents, already filled in.</p><div class="bar"><button class="go" data-do="new">Create project</button><button data-do="example">Open an example</button><button data-do="restore">Restore a backup</button></div></div>`;
  const all = list.map(p => { const d = dataOf(p.id); return { p, d, h: health(p, d, t), c: controls(p, d, t) }; }), live = all.filter(x => x.p.status !== 'Closed');
  const count = r => live.filter(x => x.h.overall === r).length, top = live.flatMap(x => x.c.filter(c => c.sev === 3).map(c => ({ ...c, p: x.p }))).slice(0, 8);
  const sum = k => live.reduce((a, x) => a + x.h[k], 0);
  return `<div class="top"><div><h1>${count('Red') ? `${plural(count('Red'), 'project')} need${count('Red') === 1 ? 's' : ''} action` : count('Amber') ? `${plural(count('Amber'), 'project')} to watch` : live.length ? 'All projects on track' : 'No live projects'}</h1></div><div class="bar"><button data-do="restore">Restore a backup</button></div></div>
  <div class="figs"><div><strong>${live.length}</strong>open projects</div><div><strong>${money(sum('forecast'))}</strong>forecast of ${money(sum('budget'))} approved</div><div><strong>${sum('red')}</strong>Red RAID items</div><div><strong>${sum('overdue')}</strong>overdue actions</div></div>
  <table class="stack"><thead><tr><th>Project</th><th>Status</th><th>Phase</th><th>Project manager</th><th>Next milestone</th><th>Finish</th><th class="n">Forecast</th></tr></thead><tbody>${all.map(({ p, h }) => `<tr data-row class="${p.status === 'Closed' ? 'done' : ''}"><td data-l="Project"><button class="text" data-go="${p.id}">${esc(p.name)}</button><br><small>${p.id}${p.example ? ', example data' : ''}</small></td><td data-l="Status">${p.status === 'Closed' ? 'Closed' : ragPill(h.overall)}${p.status === 'Set-up' ? '<br><small>Not approved yet</small>' : ''}</td><td data-l="Phase">${esc(h.phase)}, ${h.pct}%</td><td data-l="Project manager">${esc(p.pm)}</td><td data-l="Next milestone">${h.next ? `${esc(h.next.title)}<br><small>${fmtDate(h.next.end)}</small>` : ''}</td><td data-l="Finish" class="d">${fmtDate(h.finish)}${h.slip > 0 ? `<br><span class="late">${plural(h.slip, 'day')} late</span>` : ''}</td><td data-l="Forecast" class="n">${money(h.forecast)}</td></tr>`).join('')}</tbody></table>
  ${top.length ? `<section><h2>Needs action across the portfolio</h2><ul class="todo">${top.map(c => `<li class="sev3"><div><button class="text" data-go="${c.p.id}-${c.reg}">${esc(c.text)}</button><br><small>${esc(c.p.name)}. ${esc(c.why)}</small></div></li>`).join('')}</ul></section>` : ''}`;
}

/* ---------- create project wizard ---------- */
const STEPS = ['The project', 'People', 'How it runs', 'Dates and money', 'Check and create'];
const STEP_FIELDS = [['name', 'objective', 'why', 'scopeIn', 'scopeOut', 'area'], ['sponsor', 'sponsorEmail', 'pm', 'pmEmail', 'users', 'service', 'serviceEmail', 'supplier'], ['type', 'approach', 'tier', 'classification'], ['start', 'finish', 'budget', 'contingency', 'benefit', 'measure']];
const WL = { name: 'Project name', objective: 'What will be different when it is done?', why: 'Why now?', scopeIn: 'In scope', scopeOut: 'Out of scope', area: 'Business area', sponsor: 'Sponsor', sponsorEmail: 'Sponsor email', pmEmail: 'Project manager email', serviceEmail: 'Service owner email', pm: 'Project manager', users: 'Who will use it or be affected?', service: 'Service owner after go-live', supplier: 'Main supplier', start: 'Start date', finish: 'Target finish', budget: 'Budget (£, excluding VAT)', contingency: 'Contingency held back (%)', benefit: 'Main benefit', measure: 'How will you measure it?' };
const WH = { pmEmail: 'Emails let SharePoint assign items and ask for sign-off', objective: 'One or two sentences. It opens the PID and business case.', service: 'Leave blank if not known. An action is raised to name one.', supplier: 'Leave blank if there is none', scopeOut: 'Name the things people might assume are included', contingency: 'Taken from the budget, not added to it' };
const freshWizard = () => ({ step: 0, bad: {}, v: { name: '', objective: '', why: '', scopeIn: '', scopeOut: '', area: '', sponsor: '', pm: '', users: '', service: '', supplier: '', sponsorEmail: '', pmEmail: '', serviceEmail: '', type: 'Business change', approach: 'Stage-gated', tier: 'Standard', classification: 'Internal', start: toWork(today()), finish: toWork(addDays(today(), 182), -1), budget: '', contingency: 10, benefit: '', measure: '' } });
const wf = (k, type = 'text', full) => { const v = W.v[k], b = W.bad[k], a = `id="w-${k}" data-w="${k}" ${b ? `aria-invalid="true" aria-describedby="we-${k}"` : ''}`; return `<label class="${full ? 'full' : ''}">${WL[k]}${['why', 'scopeIn', 'scopeOut', 'users', 'service', 'supplier', 'benefit', 'measure', 'sponsorEmail', 'pmEmail', 'serviceEmail'].includes(k) ? ' <span class="hint" style="display:inline">(optional)</span>' : ''}${WH[k] ? `<span class="hint">${WH[k]}</span>` : ''}${type === 'note' ? `<textarea ${a}>${esc(v)}</textarea>` : `<input type="${type}" ${type === 'number' ? 'min="0" inputmode="decimal"' : ''} ${a} value="${esc(v)}">`}${b ? `<span class="err" id="we-${k}">${esc(b)}</span>` : ''}</label>`; };
const wo = (k, label, opts) => `<fieldset class="full"><legend>${label}</legend><div class="opts">${opts.map(([v, h], i) => `<label><input type="radio" name="w-${k}" id="w-${k}-${i}" data-w="${k}" value="${esc(v)}" ${W.v[k] === v ? 'checked' : ''}><span>${esc(v)}</span>${h ? `<span class="hint">${h}</span>` : ''}</label>`).join('')}</div></fieldset>`;
function wizardHtml() {
  const v = W.v, s = W.step;
  const body = [
    () => wf('name', 'text', 1) + wf('objective', 'note', 1) + wf('why', 'note', 1) + wf('scopeIn', 'note') + wf('scopeOut', 'note') + wf('area', 'text', 1),
    () => wf('sponsor') + wf('sponsorEmail', 'email') + wf('pm') + wf('pmEmail', 'email') + wf('service') + wf('serviceEmail', 'email') + wf('users', 'text', 1) + wf('supplier', 'text', 1),
    () => `<label class="full">Type of project<span class="hint">Sets the delivery tasks, starter risks and budget split</span><select id="w-type" data-w="type">${Object.keys(TYPES).map(t => `<option ${t === v.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` +
      wo('tier', 'Governance tier', [['Light', 'Low cost and risk. Three gates and the essential registers.'], ['Standard', 'Most projects. Four gates and every register.'], ['Complex', 'High cost, risk or many parties. Five gates, starting before the business case is funded.']]) + wo('approach', 'Delivery approach', Object.entries(APPROACHES)) +
      `<label class="full">Information classification<select id="w-classification" data-w="classification">${CLASSES.map(t => `<option ${t === v.classification ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`,
    () => wf('start', 'date') + wf('finish', 'date') + wf('budget', 'number') + wf('contingency', 'number') + wf('benefit', 'text', 1) + wf('measure', 'text', 1),
    () => { const b = createProject(v, 'PRJ-0000-000', today()), rows = rowsOf(b.regs, 'plan'), fin = finishOf(rows); return `<div class="full">${fin > v.finish ? `<p class="note warn">The dates are too short for this plan. The earliest finish it can give is ${fmtDate(fin)}, after your target of ${fmtDate(v.finish)}. You can create it anyway, or go back and change the dates or tier.</p>` : ''}<h2>${esc(v.name)}</h2><p style="margin:6px 0 16px">${esc(v.objective)}</p>${gantt(b.project, rows.filter(isPoint), { plain: 1 })}<table class="stack" style="margin-top:20px"><thead><tr><th>Setting</th><th>Your answer</th></tr></thead><tbody>${[['Sponsor', v.sponsor], ['Project manager', v.pm], ['Service owner', v.service || 'To be named'], ['Supplier', v.supplier || 'None'], ['Type', v.type], ['Governance', `${v.tier}, ${v.approach.toLowerCase()}`], ['Budget', `${money(v.budget)}, including ${num(v.contingency)}% contingency`], ['Classification', v.classification]].map(([a, c]) => `<tr><td data-l="Setting">${a}</td><td data-l="Your answer">${esc(c)}</td></tr>`).join('')}</tbody></table></div>`; }][s]();
  return `<div class="top"><h1>Create a project</h1><button data-do="wcancel">Discard</button></div><ol class="steps">${STEPS.map((x, i) => `<li class="${i === s ? 'on' : i < s ? 'ok' : ''}" ${i === s ? 'aria-current="step"' : ''}>${x}</li>`).join('')}</ol>
  <div class="wiz"><form id="wform" novalidate><div class="f">${body}</div><div class="bar">${s ? '<button type="button" data-do="wback">Back</button>' : ''}<button class="go" type="submit">${s < 4 ? 'Continue' : 'Create project'}</button></div></form><aside id="kit">${kitHtml()}</aside></div>`;
}
function kitHtml() {
  let b; try { b = createProject({ ...W.v, name: W.v.name || 'x', objective: W.v.objective || 'x' }, 'PRJ-0000-000', today()); } catch { return '<h2>What you will get</h2><p>Enter valid dates to see the plan.</p>'; }
  const n = k => rowsOf(b.regs, k).length, plan = rowsOf(b.regs, 'plan');
  return `<h2>What you will get</h2><ul>${[['Tasks with dates and dependencies', plan.filter(r => !isPoint(r)).length], ['Milestones and gates', plan.filter(isPoint).length], ['Risks and other RAID items', n('raid')], ['Budget lines', n('budget')], ['Gate criteria', n('gates')], ...(b.project.on.stakeholders ? [['Stakeholders and communications', n('stakeholders') + n('comms')], ['RACI and resource lines', n('raci') + n('resources')], ['Requirements', n('reqs')]] : []), ['First actions and decisions', n('actions') + n('decisions')], ['Handover checks', n('handover')], ['Word documents', DOCS.length]].map(([l, c]) => `<li>${l}<b>${c}</b></li>`).join('')}</ul>`;
}
async function createFrom(v, extra) {
  const id = nextProjectId(projects(), today()), b = createProject(v, id, today()); if (extra) extra(b);
  return (await writeAll(b)) && id;
}
/** Registers first, project record last, so a project only appears when its kit is complete. */
async function writeAll({ project, regs }) {
  for (let i = 0; i < REGISTERS.length; i += 4) { const r = await Promise.all(REGISTERS.slice(i, i + 4).map(({ k }) => save(regDoc(project.id, k), { rows: regs[k] || {} }, true))); if (r.includes(false)) return false; }
  return save('projects/' + project.id, project, true);
}
async function example() {
  const t = today(), start = toWork(addDays(t, -84)), v = { ...freshWizard().v, name: 'Vehicle booking system', objective: 'Replace phone and email haulier bookings with one online system, so that arrivals are spread across the day.', why: 'Morning queues at the gate, and bookings re-keyed by hand.', scopeIn: 'Booking website, gate check-in, haulier accounts, reporting', scopeOut: 'Rail bookings and automatic number plate recognition', area: 'Operations', sponsor: 'Priya Shah', pm: 'Tom Reid', users: 'Hauliers and gate clerks', service: 'Ana Costa', supplier: 'Quayline Systems', type: 'Supplier-led implementation', start, finish: toWork(addDays(t, 126), -1), budget: 180000, benefit: 'Shorter queues at the gate', measure: 'Average minutes from arrival to gate' };
  return createFrom(v, b => {
    const p = b.project, R = b.regs; p.example = true; const a = approve(p, R, v.sponsor, addDays(start, 21)); Object.assign(p, a.project); for (const id in a.plan) Object.assign(R.plan[id], a.plan[id]);
    const set = (k, id, x) => R[k][id] && (R[k][id] = settle(k, { ...R[k][id], ...x }, R[k][id], x.doneOn || t));
    const rows = rowsOf(R, 'plan'), build = rows.find(r => r.title === 'Supplier build and configuration');
    for (const r of rows) if (r.end < t) { R.plan[r.id].status = 'Complete'; R.plan[r.id].pct = 100; R.plan[r.id].doneOn = r.end; } else if (r.start <= t) set('plan', r.id, { pct: Math.min(90, Math.round(100 * workBetween(r.start, t) / (workBetween(r.start, r.end) + 1))), status: 'In progress' });
    if (build) { R.plan[build.id].end = addWork(build.end, 6); const mv = reschedule(rowsOf(R, 'plan')); for (const id in mv) Object.assign(R.plan[id], mv[id]); }
    for (const id in R.actions) if (R.actions[id].due < t) set('actions', id, { status: 'Completed', doneOn: R.actions[id].due });
    for (const id in R.decisions) if (R.decisions[id].due < t) set('decisions', id, { status: 'Decision Made', outcome: 'Approved by the sponsor', doneOn: R.decisions[id].due });
    for (const id in R.gates) if (R.gates[id].gate === GATES[1]) set('gates', id, { status: 'Met', evidence: 'PID v1.0' });
    for (const id in R.raid) if (R.raid[id].due < t) R.raid[id].due = addDays(t, 20);
    const nu = (k, x) => { const id = nextRef(R[k], REG[k].pre); R[k][id] = settle(k, { ...Object.fromEntries(REG[k].cols.map(c => [c.k, c.def ?? ''])), ...x }, null, x.doneOn || t); };
    nu('raid', { type: 'Issue', title: 'Test environment delivered late by the supplier', rag: 'Red', owner: 'Tom Reid', due: addDays(t, 5), mitigation: 'Daily call with the supplier; test plan reordered to start with gate check-in' });
    nu('actions', { title: 'Send haulier account list to the supplier', owner: 'Ana Costa', due: addDays(t, -9), raised: 'Project meeting' }); nu('actions', { title: 'Agree test dates with gate clerks', owner: 'Tom Reid', due: addDays(t, 6), raised: 'Project meeting' }); nu('actions', { title: 'Confirm data protection review', owner: 'Tom Reid', due: addDays(t, -4), status: 'Completed', doneOn: addDays(t, -3) });
    nu('decisions', { title: 'Allow hauliers to change a booking on the day', forum: 'Steering Committee', owner: 'Priya Shah', due: addDays(t, 8), options: 'Allow until two hours before; do not allow', recommend: 'Allow until two hours before' });
    nu('changes', { title: 'Add text message reminders', type: 'Budget', desc: 'Send a reminder two hours before each booking', why: 'Fewer missed slots', cost: 8500, days: 3, owner: 'Ana Costa', status: 'Under review - PMO' });
    const bl = Object.keys(R.budget); [[52000, 48000], [9000, 15500]].forEach(([actual, togo], i) => set('budget', bl[i], { actual, togo }));
    nu('lessons', { title: 'Ask for the test environment date in the contract', kind: 'Do differently', cause: 'The contract gave a build date but no environment date', advice: 'List every environment and its date as a contract deliverable', owner: 'Tom Reid' });
  });
}

/* ---------- project ---------- */
function gantt(p, rows, o = {}) {
  if (!rows.length) return '<p class="none">Nothing in the plan yet.</p>';
  const t = today(), all = rows.flatMap(r => [r.start, r.end, r.baseStart, r.baseEnd]).filter(isDate); let a = all.reduce((x, y) => x < y ? x : y), b = all.reduce((x, y) => x > y ? x : y); if (o.plain && p.start < a) a = p.start; a = addDays(a, -2); b = addDays(b, 9);
  const span = daysBetween(a, b), x = d => (100 * daysBetween(a, d) / span).toFixed(2), f = o.floats || {}, ms = []; let m = a.slice(0, 7) + '-01';
  while (m < b) { if (m >= a) ms.push(m); m = addDays(m, 32).slice(0, 7) + '-01'; } const every = Math.max(1, Math.ceil(ms.length / (innerWidth < 600 ? 3 : 7)));
  const now = t > a && t < b && !o.plain ? `<i class="now" style="left:${x(t)}%"></i>` : '';
  return `<div class="gantt"><div class="r m"><span></span><div class="t">${ms.filter((_, i) => i % every === 0).map(d => `<span style="left:${x(d)}%">${MONTHS[+d.slice(5, 7) - 1]}${d.slice(5, 7) === '01' ? ' ' + d.slice(0, 4) : ''}</span>`).join('')}</div></div>${rows.map(r => { const c = isDone('plan', r) ? 'done' : f[r.id] === 0 ? 'crit' : '', tip = `${esc(r.title)}: ${isPoint(r) ? fmtDate(r.end) : `${fmtDate(r.start)} to ${fmtDate(r.end)}`}`; return `<div class="r">${o.plain ? `<span>${esc(r.title)}<br><small>${fmtDate(r.end)}</small></span>` : `<button type="button" data-edit="plan" data-id="${r.id}" title="${tip}">${esc(r.title)}</button>`}<div class="t" title="${tip}">${now}${r.baseEnd && r.baseEnd !== r.end ? `<i class="base${isPoint(r) ? ' pt' : ''}" style="left:${x(r.baseStart)}%;${isPoint(r) ? '' : `width:${100 * (daysBetween(r.baseStart, r.baseEnd) + 1) / span}%`}"></i>` : ''}<i class="${isPoint(r) ? 'pt ' : ''}${c}" style="left:${x(r.end < r.start ? r.end : isPoint(r) ? r.end : r.start)}%${isPoint(r) ? '' : `;width:${100 * (daysBetween(r.start, r.end) + 1) / span}%`}"></i></div></div>`; }).join('')}</div>`;
}
const LINKS = { Schedule: 'plan', Cost: 'budget', Risk: 'raid', Actions: 'actions', Scope: 'changes' };
function overviewHtml(p, d) {
  const t = today(), h = health(p, d, t), c = controls(p, d, t), plan = rowsOf(d, 'plan');
  return `${p.sharepoint ? `<p class="note">A SharePoint build file was made on ${fmtDate(p.sharepoint)}. Once the project page is ready there, keep the SharePoint lists up to date, not this copy.</p>` : ''}${p.status === 'Set-up' ? `<div class="note"><h2>Get it approved</h2><p style="margin:6px 0 12px">Check the plan and budget, download the PID for ${esc(p.sponsor)}, then record the approval. That fixes the baseline that slippage and cost are measured against.</p><div class="bar"><button class="go" data-do="approve">Record sponsor approval</button><button data-doc="pid">Download the PID</button></div></div>` : ''}
  <div class="health">${Object.entries(h.rag).map(([k, [r, why]]) => `<button type="button" class="${r}" data-go="${p.id}-${LINKS[k]}"><span>${k}</span><strong>${r}</strong><span>${esc(why)}</span></button>`).join('')}</div>
  <div class="figs"><div><strong>${h.pct}%</strong>complete, ${esc(h.phase)} phase</div><div><strong>${fmtDate(h.finish)}</strong>forecast finish${h.approvedFinish ? `, ${fmtDate(h.approvedFinish)} approved` : ''}</div><div><strong>${money(h.forecast)}</strong>forecast cost of ${money(h.budget)}</div><div><strong>${money(h.spent)}</strong>spent</div></div>
  <section><h2>${c.length ? `${plural(c.length, 'thing')} need${c.length === 1 ? 's' : ''} your attention` : 'Nothing needs your attention'}</h2><ul class="todo">${c.slice(0, 12).map((x, i) => `<li class="sev${x.sev}"><div><button class="text" ${x.reg === 'overview' ? 'data-do="approve"' : x.id && x.reg !== 'gates' ? `data-edit="${x.reg}" data-id="${esc(x.id)}"` : `data-go="${p.id}-${x.reg}"`}>${esc(x.text)}</button><br><small>${esc(x.why)}${x.owner ? `. Owner: ${esc(x.owner)}` : ''}</small></div>${x.id && x.owner ? `<button type="button" data-chase="${i}">Copy reminder</button>` : ''}</li>`).join('')}</ul>${c.length > 12 ? `<p class="soft" style="margin-top:8px">And ${c.length - 12} more in the registers.</p>` : ''}</section>
  <section><h2>Milestones and gates</h2>${gantt(p, plan.filter(isPoint), { floats: floats(plan) })}</section>
  <section><h2>About this project</h2><p style="max-width:75ch">${esc(p.objective)}</p><p class="soft" style="margin:8px 0 14px">Sponsor ${esc(p.sponsor)}. Project manager ${esc(p.pm)}. ${esc(p.type)}, ${esc(p.approach).toLowerCase()}, ${esc(p.tier).toLowerCase()} governance. ${esc(p.classification)}.${p.approvedBy ? ` Approved by ${esc(p.approvedBy)} on ${fmtDate(p.approvedOn)}.` : ''}</p><div class="bar"><button data-do="sharepoint">Set up in SharePoint</button><button data-do="settings">Edit details and registers</button><button data-do="backup">Download backup</button>${p.status === 'Live' ? '<button data-do="close">Close project</button>' : p.status === 'Closed' ? '<button data-do="reopen">Reopen project</button>' : ''}<button class="danger" data-do="delproject">Delete project</button></div></section>`;
}
const cellHtml = (c, v, k, r) => c.k === 'rag' ? ragPill(v) : c.t === 'date' ? (r.status && !isDone(k, r) && v && v < today() && ['due', 'end'].includes(c.k) ? `<span class="late">${fmtDate(v)}</span>` : fmtDate(v)) : c.t === 'money' ? (v === '' || v == null ? '' : money(v)) : c.t === 'pct' ? num(v) + '%' : esc(v).replace(/\n/g, '<br>');
const isNum = c => ['num', 'money', 'pct'].includes(c.t);
function registerHtml(p, d, k) {
  const R = REG[k], cols = R.cols.filter(c => c.list), all = rowsOf(d, k), q = filter.q.toLowerCase(), can = !!DONE[k];
  let rows = all.filter(r => (!can || !filter.open || !isDone(k, r)) && (!q || [r.id, ...R.cols.map(c => r[c.k])].join(' ').toLowerCase().includes(q)));
  if (filter.sort) { const c = R.cols.find(x => x.k === filter.sort), rk = { Red: 0, Amber: 1, Green: 2, High: 0, Medium: 1, Low: 2 }; rows.sort((a, b) => { const x = a[filter.sort] ?? '', y = b[filter.sort] ?? ''; return filter.dir * (c && isNum(c) ? num(x) - num(y) : x in rk && y in rk ? rk[x] - rk[y] : String(x).localeCompare(String(y))); }); }
  const f = k === 'plan' ? floats(all) : {}, h = health(p, d, today());
  const extra = k === 'plan' ? gantt(p, rows, { floats: f }) + `<div class="key"><span><i style="background:light-dark(#002e6d,#d3e5fa)"></i>Critical: any slip moves the finish</span><span><i style="background:var(--sky)"></i>Has spare time</span><span><i style="background:light-dark(#a9b7c9,#4a617f)"></i>Complete</span>${p.baseFinish ? '<span><i style="background:light-dark(#7f8b9d,#8ba0bb);height:3px;vertical-align:middle"></i>Baseline, where it differs</span>' : ''}</div>`
    : k === 'budget' ? `<div class="figs"><div><strong>${money(h.budget)}</strong>approved budget</div><div><strong>${money(h.spent)}</strong>spent</div><div><strong>${money(h.forecast)}</strong>forecast at completion</div><div><strong class="${h.over > 0 ? 'late' : ''}">${money(Math.abs(h.over))}</strong>${h.over > 0 ? 'over' : 'under'}</div></div>`
    : k === 'gates' ? `<div class="gatez">${gateState(d).map(g => `<div><strong>${g.gate}</strong><span class="soft">${fmtDate(g.date)}</span><div class="meter"><i style="width:${100 * g.met / g.total}%"></i></div><span>${g.passed ? 'Passed' : g.met === g.total ? 'Ready for approval' : `${g.met} of ${g.total} met`}</span></div>`).join('')}</div>` : '';
  return `<div class="top"><div><h2>${R.label}</h2><p class="soft">${R.help}</p></div></div><div class="bar" style="margin-bottom:18px"><button class="go" data-edit="${k}">Add ${R.one}</button><input type="search" id="q" placeholder="Search" aria-label="Search ${R.label}" value="${esc(filter.q)}">${can ? `<select id="fo" aria-label="Show"><option value="1" ${filter.open ? 'selected' : ''}>Open only</option><option value="" ${filter.open ? '' : 'selected'}>Everything</option></select>` : ''}<span class="soft push">${rows.length} of ${all.length}</span></div>${extra}
  ${rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Ref</th>${cols.map(c => `<th class="${isNum(c) ? 'n' : ''}" ${filter.sort === c.k ? `aria-sort="${filter.dir > 0 ? 'ascending' : 'descending'}"` : ''}><button class="text" style="color:#fff;padding:0;min-height:24px;font-size:14px;text-align:inherit;text-decoration:none" data-sort="${c.k}">${c.l}${filter.sort === c.k ? (filter.dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr data-row class="${isDone(k, r) ? 'done' : ''}"><td data-l="Ref" class="d">${esc(r.id)}</td>${cols.map(c => `<td data-l="${esc(c.l)}" class="${isNum(c) ? 'n' : c.t === 'date' ? 'd' : ''}">${c.k === 'title' ? `<button class="text" data-edit="${k}" data-id="${esc(r.id)}">${esc(r.title)}</button>` : c.k === 'status' && can && k !== 'changes' && k !== 'decisions' ? `<select data-status="${esc(r.id)}" id="st-${esc(r.id)}" aria-label="Status of ${esc(r.id)}" style="min-width:126px;min-height:36px;padding:4px 6px;font-size:15px">${c.o.map(o => `<option ${o === r.status ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : cellHtml(c, r[c.k], k, r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<p class="none">${all.length ? 'Nothing matches. Clear the search or show everything.' : `No entries yet. Add the first ${R.one}.`}</p>`}`;
}
let docKey = 'pid';
const blockHtml = ([k, a, b]) => k === 'h' ? `<h3>${esc(a)}</h3>` : k === 'p' ? `<p>${esc(a)}</p>` : k === 'ul' ? `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : k === 'kv' ? `<table class="kv"><tbody>${a.map(([x, y]) => `<tr><td>${esc(x)}</td><td>${esc(y)}</td></tr>`).join('')}</tbody></table>` : k === 'sign' ? blockHtml(['t', ['Role', 'Name', 'Signature', 'Date'], a.map(r => [...r, '', ''])]) : b.length ? `<div class="scroll"><table><thead><tr>${a.map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${b.map(r => `<tr>${r.map(c => `<td>${RAGS.includes(c) ? ragPill(c) : esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="soft">Nothing recorded.</p>';
function docsHtml(p, d) {
  const doc = makeDoc(docKey, p, d, today()), gs = [...new Set(DOCS.map(x => x.group))];
  return `<div class="top"><div><h2>Documents</h2><p class="soft">Each one is written from the registers as they stand now. Download it, finish it in Word and keep the approved copy in the project library.</p></div><div class="bar"><button class="go" data-do="kit">Download everything (.zip)</button><button data-do="sharepoint">Set up in SharePoint</button><button data-do="xlsx">Registers (.xlsx)</button><button data-do="ics">Key dates (.ics)</button></div></div>
  <div class="docs"><label id="docpick">Document<select id="docsel">${DOCS.map(x => `<option value="${x.k}" ${x.k === docKey ? 'selected' : ''}>${x.label}</option>`).join('')}</select></label><div class="list">${gs.map(g => `<h3>${g}</h3>${DOCS.filter(x => x.group === g).map(x => `<button type="button" data-pick="${x.k}" ${x.k === docKey ? 'aria-current="true"' : ''}>${x.label}<small>${x.when}</small></button>`).join('')}`).join('')}</div>
  <div><div class="bar" style="margin-bottom:12px"><button class="go" data-doc="${docKey}">Download Word file</button></div><article class="paper"><h2>${esc(doc.title)}</h2><p class="soft">${esc(doc.sub)}</p>${doc.blocks.map(blockHtml).join('')}</article></div></div>`;
}
function projectHtml() {
  const p = docsById['projects/' + view.id]; if (!p) return `<div class="top"><h1>Project not found</h1></div><p>${esc(view.id)} is not in your saved projects. It may have been deleted.</p><p style="margin-top:16px"><button data-go="">See all projects</button></p>`;
  const d = dataOf(p.id), h = health(p, d, today()), regs = REGISTERS.filter(r => p.on[r.k] !== false), tabs = [['Overview', [['overview', 'Overview']]], ...['Deliver', 'Control', 'Money', 'People', 'Assure', 'Report'].map(g => [g, [...regs.filter(r => r.group === g).map(r => [r.k, r.label]), ...(g === 'Report' ? [['documents', 'Documents']] : [])]])].filter(x => x[1].length);
  const tab = tabs.some(g => g[1].some(x => x[0] === view.tab)) ? view.tab : 'overview', n = k => ['raid', 'actions', 'decisions', 'changes'].includes(k) ? rowsOf(d, k).filter(r => !isDone(k, r)).length || '' : '';
  view.tab = tab;
  return `<div class="top"><div><p class="soft">${p.id}${p.example ? ', example data' : ''}</p><h1>${esc(p.name)}</h1></div><div>${p.status === 'Closed' ? '<span class="rag">Closed</span>' : `Overall ${ragPill(h.overall)}${p.status === 'Set-up' ? ' <span class="rag">Not approved yet</span>' : ''}`}</div></div>
  <div class="shell"><nav aria-label="Project">${tabs.map(([g, ts]) => `${g === 'Overview' ? '' : `<h3>${g}</h3>`}${ts.map(([k, l]) => `<button type="button" data-go="${p.id}-${k}" ${k === tab ? 'aria-current="page"' : ''}>${l}<b>${n(k)}</b></button>`).join('')}`).join('')}</nav>
  <label id="jump">Section<select id="jumpsel">${tabs.map(([g, ts]) => `<optgroup label="${g}">${ts.map(([k, l]) => `<option value="${k}" ${k === tab ? 'selected' : ''}>${l}</option>`).join('')}</optgroup>`).join('')}</select></label>
  <div>${tab === 'overview' ? overviewHtml(p, d) : tab === 'documents' ? docsHtml(p, d) : registerHtml(p, d, tab)}</div></div>`;
}
function render() {
  if (!readable) return; const a = document.activeElement, id = main.contains(a) ? a.id : '', sel = id && a.type === 'search' ? a.selectionStart : null;
  main.innerHTML = view.name === 'new' ? wizardHtml() : view.name === 'project' ? projectHtml() : homeHtml(); $('#new').hidden = view.name === 'new' || !projects().length;
  if (id) { const e = document.getElementById(id); if (e) { e.focus({ preventScroll: true }); if (sel != null) e.setSelectionRange(sel, sel); } }
}

/* ---------- dialogs ---------- */
let D = null; // {k, id, form values}
const field = (c, v) => { const a = `id="f-${c.k}" name="${c.k}"`, full = c.t === 'note' || c.k === 'title'; return `<label class="${full ? 'full' : ''}">${esc(c.l)}${c.hint ? `<span class="hint">${esc(c.hint)}</span>` : ''}${c.t === 'note' ? `<textarea ${a}>${esc(v)}</textarea>` : c.t === 'choice' ? `<select ${a}>${(c.o.includes(v) || !v ? c.o : [v, ...c.o]).map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : `<input ${a} type="${c.t === 'date' ? 'date' : isNum(c) ? 'number' : 'text'}" ${isNum(c) ? 'step="any"' : ''} value="${esc(v)}">`}<span class="err" id="e-${c.k}"></span></label>`; };
const formVals = f => Object.fromEntries([...new FormData(f)]);
function openDialog(html, submit) { dlg.innerHTML = `<form novalidate>${html}</form>`; dlg.firstChild.onsubmit = e => { e.preventDefault(); submit(formVals(dlg.firstChild), dlg.firstChild); }; if (!dlg.open) dlg.showModal(); }
dlg.addEventListener('close', () => { D = null; }); dlg.addEventListener('click', e => { if (e.target.closest('[data-x]')) dlg.close(); });
const openText = (t, body) => openDialog(`<h2 id="dlgT">${esc(t)}</h2><textarea id="f-copy" readonly>${esc(body)}</textarea><div class="bar"><button class="go">Close</button></div>`, () => dlg.close());
const showErrors = bad => { dlg.querySelectorAll('.err').forEach(e => { e.textContent = ''; }); dlg.querySelectorAll('[aria-invalid]').forEach(e => e.removeAttribute('aria-invalid')); bad.forEach(([k, m]) => { const e = dlg.querySelector('#e-' + k), i = dlg.querySelector('#f-' + k); if (e) e.textContent = m; if (i) { i.setAttribute('aria-invalid', 'true'); i.setAttribute('aria-describedby', 'e-' + k); } }); dlg.querySelector('#f-' + bad[0]?.[0])?.focus(); };
function editRow(k, id, vals) {
  const p = docsById['projects/' + view.id], d = dataOf(p.id), R = REG[k], old = id ? d[k][id] : null; if (id && !old) return;
  const v = vals || old || { ...Object.fromEntries(R.cols.map(c => [c.k, c.def ?? ''])), ...(k === 'reports' ? draftReport(p, d, today()) : {}), ...(k === 'plan' ? { start: toWork(today()), end: toWork(today()), owner: p.pm } : {}) };
  D = { k, id };
  openDialog(`<h2 id="dlgT">${id ? `${esc(id)} ${esc(R.one)}` : `Add ${R.one}`}</h2><div class="f">${R.cols.filter(c => !c.auto).map(c => field(c, v[c.k] ?? '')).join('')}</div><div class="bar"><button class="go">Save</button><button type="button" data-x>Cancel</button>${id ? '<button type="button" class="danger push" data-del>Delete</button>' : ''}</div>`, async f => {
    const row = {}; for (const c of R.cols) if (!c.auto) row[c.k] = isNum(c) ? (f[c.k] === '' ? '' : +f[c.k]) : String(f[c.k] ?? '').trim();
    if (k === 'plan') { row.deps = depList(row).join(', '); if (row.kind !== 'Task') row.start = row.end; }
    const bad = checkRow(k, row, d, id); if (bad.length) return showErrors(bad);
    dlg.close(); await saveRow(p, k, id, row);
  });
  dlg.querySelector('[data-del]')?.addEventListener('click', () => { dlg.close(); delRow(p, k, id); });
}
async function saveRow(p, k, id, change) {
  const d = dataOf(p.id), old = id ? d[k][id] : null, ref = id || nextRef(d[k], REG[k].pre), finBefore = k === 'plan' ? finishOf(rowsOf(d, 'plan')) : '';
  const base = old || Object.fromEntries(REG[k].cols.map(c => [c.k, c.def ?? ''])), row = settle(k, { ...base, ...change }, old, today());
  const ok = await save(regDoc(p.id, k), { rows: { [ref]: row } }); render(); if (!ok) return;
  if (k === 'plan') {
    const now = rowsOf(dataOf(p.id), 'plan'), mv = reschedule(now), n = Object.keys(mv).length;
    if (n) { const after = finishOf(now.map(r => ({ ...r, ...mv[r.id] }))); return openDialog(`<h2 id="dlgT">Move ${plural(n, 'later item')}?</h2><p>${esc(row.title)} now overlaps items that depend on it. ${after !== finBefore ? `Moving them changes the finish from ${fmtDate(finBefore)} to <strong>${fmtDate(after)}</strong>.` : `The finish date stays ${fmtDate(after)}.`}</p><div class="scroll" style="margin-block:14px"><table><thead><tr><th>Item</th><th>Finish now</th><th>New finish</th></tr></thead><tbody>${now.filter(r => mv[r.id]).map(r => `<tr><td>${esc(r.id)} ${esc(r.title)}</td><td>${fmtDate(r.end)}</td><td>${fmtDate(mv[r.id].end)}</td></tr>`).join('')}</tbody></table></div><div class="bar"><button class="go">Move them</button><button type="button" data-x>Leave the dates</button></div>`, async () => { dlg.close(); if (await save(regDoc(p.id, 'plan'), { rows: mv })) toast(`${plural(n, 'item')} moved`); render(); }); }
  }
  if (k === 'raid' && row.rag === 'Red' && old?.rag !== 'Red' && !isDone(k, row)) return toast('Now Red. It will show in the Control Board pack.', 'Copy a message to the owner', () => copy(chase(p, { ...row, id: ref, text: `Red ${row.type.toLowerCase()}: ${row.title}`, why: 'It goes to the next Control Board' })));
  toast(`${ref} saved`);
}
async function delRow(p, k, id) {
  const row = docsById[regDoc(p.id, k)].rows[id], users = k === 'plan' ? rowsOf(dataOf(p.id), 'plan').filter(r => depList(r).includes(id)) : [], change = { [id]: null }, back = { [id]: row };
  for (const u of users) { change[u.id] = { deps: depList(u).filter(x => x !== id).join(', ') }; back[u.id] = { deps: u.deps }; }
  if (await save(regDoc(p.id, k), { rows: change })) toast(`${id} deleted${users.length ? ` and unlinked from ${plural(users.length, 'item')}` : ''}`, 'Undo', async () => { await save(regDoc(p.id, k), { rows: back }); render(); }); render();
}
async function removeProject(id) { await store.remove('projects/' + id); delete docsById['projects/' + id]; for (const { k } of REGISTERS) { await store.remove(regDoc(id, k)); delete docsById[regDoc(id, k)]; } }
const actions = {
  new: () => go('new'), wback: () => { W.step--; W.bad = {}; render(); }, wcancel: () => { W = null; go(''); toast('Draft discarded'); },
  async example(b) { b.disabled = true; b.textContent = 'Creating…'; const id = await example(); if (id) go(id); }, restore: () => $('#file').click(),
  approve(_, p) { const d = dataOf(p.id); openDialog(`<h2 id="dlgT">Record sponsor approval</h2><p style="margin-bottom:16px">This fixes the baseline at a finish of ${fmtDate(finishOf(rowsOf(d, 'plan')))} and a budget of ${money(rowsOf(d, 'budget').reduce((a, r) => a + num(r.base), 0))}. It records the approval; it is not a signature, so keep the signed PID as evidence.</p><div class="f">${field({ k: 'by', l: 'Approved by', t: 'text' }, p.sponsor)}${field({ k: 'on', l: 'Date approved', t: 'date' }, today())}</div><div class="bar"><button class="go">Record approval</button><button type="button" data-x>Cancel</button></div>`, async f => {
    const bad = []; if (!f.by.trim()) bad.push(['by', 'Enter who approved it']); if (!isDate(f.on)) bad.push(['on', 'Enter the date']); else if (f.on > today()) bad.push(['on', 'The date cannot be in the future']); if (bad.length) return showErrors(bad);
    dlg.close(); const a = approve(p, d, f.by.trim(), f.on); if (await save(regDoc(p.id, 'plan'), { rows: a.plan }) && await save('projects/' + p.id, a.project)) toast('Approved. The baseline is set.'); render(); }); },
  settings(_, p) { const S = [['name', 'Project name'], ['area', 'Business area'], ['sponsor', 'Sponsor'], ['pm', 'Project manager'], ['service', 'Service owner'], ['sponsorEmail', 'Sponsor email'], ['pmEmail', 'Project manager email'], ['serviceEmail', 'Service owner email'], ['supplier', 'Main supplier'], ['objective', 'Objective', 'note'], ['why', 'Background: why now?', 'note'], ['scopeIn', 'In scope', 'note'], ['scopeOut', 'Out of scope', 'note']]; openDialog(`<h2 id="dlgT">Edit details and registers</h2><div class="f">${S.map(([k, l, t]) => field({ k, l, t: t || 'text' }, p[k])).join('')}${field({ k: 'classification', l: 'Information classification', t: 'choice', o: CLASSES }, p.classification)}<fieldset class="full"><legend>Registers to use</legend><span class="hint">Turning one off hides it. Nothing in it is deleted.</span><div class="opts" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));margin-top:8px">${REGISTERS.filter(r => r.min).map(r => `<label><input type="checkbox" id="f-on-${r.k}" name="on-${r.k}" ${p.on[r.k] !== false ? 'checked' : ''}><span>${r.label}</span></label>`).join('')}</div></fieldset></div><div class="bar"><button class="go">Save</button><button type="button" data-x>Cancel</button></div>`, async f => {
    const bad = ['name', 'area', 'sponsor', 'pm', 'objective'].filter(k => !f[k].trim()).map(k => [k, 'This cannot be blank']), dup = sameProject(projects().filter(x => x.id !== p.id), f.name); if (dup) bad.push(['name', `${dup.id} already has this name`]); for (const k of ['sponsorEmail', 'pmEmail', 'serviceEmail']) if (f[k].trim() && !isEmail(f[k].trim())) bad.push([k, 'Enter one work email address']); if (bad.length) return showErrors(bad);
    dlg.close(); if (await save('projects/' + p.id, { ...Object.fromEntries(S.map(([k]) => [k, f[k].trim()])), classification: f.classification, on: Object.fromEntries(REGISTERS.filter(r => r.min).map(r => [r.k, !!f['on-' + r.k]])) })) toast('Details saved. Names already in the registers have not changed.'); render(); }); },
  close(_, p) { const d = dataOf(p.id), g = gateState(d).at(-1), open = ['raid', 'actions', 'handover'].map(k => [k, rowsOf(d, k).filter(r => !isDone(k, r)).length]).filter(x => x[1]); const left = [...(g?.open.length ? [`${g.gate}: ${plural(g.open.length, 'criterion').replace('criterions', 'criteria')} not met`] : []), ...open.map(([k, n]) => `${REG[k].label}: ${n} open`)];
    openDialog(`<h2 id="dlgT">Close ${esc(p.name)}?</h2>${left.length ? `<p>Still open:</p><ul>${left.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p>Move them to the service owner or finish them first.</p>` : '<p>Every gate, action and handover item is complete.</p>'}<div class="bar"><button class="go">${left.length ? 'Close with items open' : 'Close project'}</button><button type="button" data-x>Cancel</button></div>`, async () => { dlg.close(); if (await save('projects/' + p.id, { status: 'Closed', closedOn: today() })) toast('Project closed'); render(); }); },
  async reopen(_, p) { if (await save('projects/' + p.id, { status: p.approvedOn ? 'Live' : 'Set-up' })) toast('Project reopened'); render(); },
  delproject(_, p) { openDialog(`<h2 id="dlgT">Delete ${esc(p.name)}?</h2><p>This removes the project and all its registers for everyone who uses this page. Download a backup first if you may need it.</p><div class="bar"><button class="go danger" style="color:#fff;background:#b3263e;border-color:#b3263e">Delete project</button><button type="button" data-x>Cancel</button></div>`, async () => { dlg.close(); setNote('Deleting…'); try { await removeProject(p.id); setNote(store.note); go(''); render(); toast(`${p.name} deleted`); } catch { setNote('Not deleted'); toast('The project could not be deleted. Try again.'); render(); } }); },
  sharepoint(_, p) { openDialog(`<h2 id="dlgT">Set up in SharePoint</h2><p>This makes one build file. In the projects site it creates a page in Site Pages, a document folder, and rows in the shared project lists.</p><ol style="padding-inline-start:22px"><li>Download the build file.</li><li>Upload it to <strong>Project Build Requests</strong> on the projects site.</li><li>The PMO approves it, and you get an email with a link to the page.</li></ol>${/onf/.test(p.classification) ? `<p class="note">This project is marked ${esc(p.classification.toLowerCase())}. Everyone who can open the projects site can read its page, rows and documents. Check with the PMO before you upload the file.</p>` : ''}${p.pmEmail ? '' : '<p class="note">No project manager email is set, so SharePoint cannot assign items or ask the right people to sign documents. Add emails for the project manager, sponsor and service owner under Edit details first.</p>'}${field({ k: 'id', l: 'Project ID', t: 'text', hint: 'Change this only if the site already uses it for another project' }, p.id)}<div class="bar" style="margin-top:14px"><button class="go">Download build file</button><button type="button" data-x>Cancel</button></div>`, async f => {
    const id = f.id.trim().toUpperCase(); if (!/^PRJ-\d{4}-\d{3}$/.test(id)) return showErrors([['id', 'Use the form PRJ-2027-001']]); if (id !== p.id && docsById['projects/' + id]) return showErrors([['id', 'Another project here uses this ID']]);
    let q = p; const d = dataOf(p.id);
    if (id !== p.id) { q = { ...p, id }; if (!await writeAll({ project: q, regs: d })) return; await removeProject(p.id); }
    dlg.close(); await download(`${id} build.json`, buildFile(q, d, today(), stamp())); await save('projects/' + id, { sharepoint: today() }); if (id !== p.id) go(id); render(); }); },
  backup: (_, p) => download(`${p.id} backup.json`, backup(p, dataOf(p.id))), kit: (_, p) => download(`${p.id} project kit.zip`, fullKit(p, dataOf(p.id), today(), stamp())),
  xlsx: (_, p) => download(`${p.id} registers.xlsx`, xlsx(projectSheets(p, dataOf(p.id)))), ics: (_, p) => download(`${p.id} key dates.ics`, ics(p, dataOf(p.id), stamp())),
};

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || dlg.contains(b)) return; const s = b.dataset, p = docsById['projects/' + view.id];
  if (b.id === 'home') return go(''); if (b.id === 'new') return go('new');
  if ('go' in s) go(s.go); else if (s.do) actions[s.do](b, p); else if (s.edit) editRow(s.edit, s.id);
  else if (s.pick) { docKey = s.pick; render(); } else if (s.doc) { const x = makeDoc(s.doc, p, dataOf(p.id), today()); download(`${p.id} ${fileSafe(x.title)}.docx`, docx(x)); }
  else if (s.sort) { filter.dir = filter.sort === s.sort ? -filter.dir : 1; filter.sort = s.sort; render(); } else if (s.chase) copy(chase(p, controls(p, dataOf(p.id), today())[+s.chase]));
});
main.addEventListener('input', e => {
  const t = e.target; if (t.id === 'q') { filter.q = t.value; render(); }
  if (t.dataset.w) { W.v[t.dataset.w] = t.value; draftSave(); $('#kit').innerHTML = kitHtml(); }
});
main.addEventListener('change', e => {
  const t = e.target, p = docsById['projects/' + view.id];
  if (t.id === 'fo') { filter.open = !!t.value; render(); } if (t.id === 'jumpsel') go(`${p.id}-${t.value}`); if (t.id === 'docsel') { docKey = t.value; render(); }
  if (t.dataset.status) { const k = view.tab, r = dataOf(p.id)[k][t.dataset.status], c = { status: t.value }; if (k === 'plan' && r.status === 'Complete' && t.value !== 'Complete') c.pct = t.value === 'Not started' ? 0 : 90; else if (k === 'plan' && t.value === 'Not started') c.pct = 0; saveRow(p, k, t.dataset.status, c); }
});
main.addEventListener('submit', async e => {
  e.preventDefault(); if (e.target.id !== 'wform') return;
  const bad = checkProject(W.v, projects()), here = W.step < 4 ? STEP_FIELDS[W.step].filter(k => bad[k]) : [];
  if (here.length) { W.bad = Object.fromEntries(here.map(k => [k, bad[k]])); render(); return document.getElementById('w-' + here[0])?.focus(); }
  W.bad = {}; if (W.step < 4) { W.step++; draftSave(); render(); scrollTo(0, 0); return main.focus({ preventScroll: true }); }
  const back = STEP_FIELDS.findIndex(fs => fs.some(k => bad[k])); if (back >= 0) { W.step = back; W.bad = bad; return render(); }
  const b = e.submitter || e.target.querySelector('.go'); if (b.disabled) return; b.disabled = true; b.textContent = 'Creating…';
  const id = await createFrom(W.v); if (!id) return; W = null; draftSave(); go(id); toast(`${id} created with its plan, registers and documents`);
});
$('#file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const b = restore(await f.text()), ex = docsById['projects/' + b.project.id]; if (ex) { b.project.id = nextProjectId(projects(), today()); if (sameProject(projects(), b.project.name)) b.project.name += ` (restored ${fmtDate(today())})`; } if (await writeAll(b)) { go(b.project.id); toast(`Restored as ${b.project.id}`); } } catch (x) { toast(x.message || 'That file could not be read'); }
};
addEventListener('hashchange', route);
const DRAFT = 'project-control-centre-draft', draftSave = () => { try { W ? localStorage.setItem(DRAFT, JSON.stringify(W)) : localStorage.removeItem(DRAFT); } catch {} };
try { const w = JSON.parse(localStorage.getItem(DRAFT)); if (w?.v) W = { ...freshWizard(), step: Math.min(4, w.step | 0), v: { ...freshWizard().v, ...w.v } }; } catch {}

/* ---------- start ---------- */
async function start(kept) {
  if (kept?.W) W = kept.W; if (kept?.filter) filter = kept.filter; keptD = kept?.D || null; view = parse(); if (view.name === 'new' && !W) W = freshWizard();
  if (window.PCC_STORE) { store = window.PCC_STORE(onDocs, onError); if (readable) setNote(store.note || 'Saved'); }
  else {
    const db = window.claude?.use ? await window.claude.use('db').catch(() => null) : null;
    if (db) store = claudeStore(db, onDocs, onError); else { store = browserStore(onDocs); setNote(store.note); if (store.bad) { $('#state').classList.add('rag', 'Amber'); } }
    window.claude?.use?.('downloads').then(x => { saver = x; }).catch(() => {});
  }
}
window.claude?.hot?.snapshot(() => ({ W, filter, D: D && { ...D, v: formVals(dlg.firstChild) } }));
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
