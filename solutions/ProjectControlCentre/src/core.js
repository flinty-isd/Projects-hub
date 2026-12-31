/* Pure project logic: dates, scheduling, creating a project, health and controls. No DOM. */
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(s || '') && iso(day(s)) === s;
const addDays = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
const daysBetween = (a, b) => Math.round((Date.UTC(...ymd(b)) - Date.UTC(...ymd(a))) / 864e5);
const ymd = s => { const [y, m, d] = s.split('-').map(Number); return [y, m - 1, d]; };
const isWork = s => ![0, 6].includes(day(s).getDay());
const toWork = (s, dir = 1) => { while (!isWork(s)) s = addDays(s, dir); return s; };
/** Move n working days from s (n may be negative). */
function addWork(s, n) { s = toWork(s, n < 0 ? -1 : 1); for (let i = Math.abs(n); i; i--) s = toWork(addDays(s, Math.sign(n)), Math.sign(n)); return s; }
/** Working days from a to b: 0 when they are the same day, negative when b is earlier. */
function workBetween(a, b) {
  if (b < a) return -workBetween(b, a);
  let n = 0; for (let s = a; s < b;) { s = addDays(s, 1); if (isWork(s)) n++; } return n;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = s => isDate(s) ? `${+s.slice(8)} ${MONTHS[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}` : '';
const money = n => (n < 0 ? '-' : '') + '£' + Math.abs(Math.round(+n || 0)).toLocaleString('en-GB');
const num = v => +v || 0;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

const rowsOf = (data, k) => Object.entries(data[k] || {}).filter(([, r]) => r).map(([id, r]) => ({ id, ...r })).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
/** Next reference. Deleted rows leave a null behind, so a reference is never used twice. */
function nextRef(map, pre) {
  const n = Object.keys(map || {}).reduce((m, k) => Math.max(m, +(k.match(/-(\d+)$/) || [0, 0])[1]), 0);
  return `${pre}-${String(n + 1).padStart(3, '0')}`;
}
const depList = r => String(r.deps || '').split(/[\s,;]+/).filter(Boolean).map(x => x.toUpperCase());
const isPoint = r => r.kind !== 'Task';

/** Order plan rows so that each follows what it depends on. Throws on a loop. */
function planOrder(rows) {
  const by = Object.fromEntries(rows.map(r => [r.id, r])), seen = {}, out = [];
  const visit = r => {
    if (seen[r.id] === 2) return;
    if (seen[r.id] === 1) throw new Error(`${r.id} depends on itself through other items`);
    seen[r.id] = 1; depList(r).forEach(d => by[d] && visit(by[d])); seen[r.id] = 2; out.push(r);
  };
  rows.forEach(visit); return out;
}
/** Earliest start a row can have given what it depends on, or '' when nothing holds it. */
function earliest(r, by) {
  const ends = depList(r).map(d => by[d]?.end).filter(isDate); if (!ends.length) return '';
  const last = ends.reduce((a, b) => a > b ? a : b);
  return isPoint(r) ? last : addWork(last, 1);
}
/** Push later items so nothing starts before what it depends on ends. Returns only what moves. */
function reschedule(rows) {
  const by = Object.fromEntries(rows.map(r => [r.id, { ...r }])), moved = {};
  for (const { id } of planOrder(rows)) {
    const r = by[id], min = earliest(r, by);
    if (!min || r.status === 'Complete' || r.start >= min) continue;
    const len = isPoint(r) ? 0 : Math.max(0, workBetween(toWork(r.start), r.end));
    r.start = min; r.end = len ? addWork(min, len) : min; moved[id] = { start: r.start, end: r.end };
  }
  return moved;
}
const finishOf = rows => rows.reduce((m, r) => r.end > m ? r.end : m, '');
/** Working days each unfinished item can slip before the finish date moves. 0 means critical. */
function floats(rows) {
  const fin = finishOf(rows), late = {}, by = Object.fromEntries(rows.map(r => [r.id, r]));
  for (const r of planOrder(rows).reverse()) {
    let lf = fin;
    for (const s of rows) if (depList(s).includes(r.id)) {
      const ls = isPoint(s) ? late[s.id] : addWork(late[s.id], -Math.max(0, workBetween(toWork(s.start), s.end)) - 1);
      if (ls < lf) lf = ls;
    }
    late[r.id] = lf;
  }
  return Object.fromEntries(rows.map(r => [r.id, r.status === 'Complete' ? null : Math.max(0, workBetween(by[r.id].end, late[r.id]))]));
}

const riskRag = (p, i) => p * i >= 15 ? 'Red' : p * i >= 8 ? 'Amber' : 'Green';
const changeRoute = c => /Scope|Multiple/.test(c.type) || Math.abs(num(c.cost)) > 25000 || Math.abs(num(c.days)) > 10 ? 'Steering Committee' : 'PMO';

/** Finish a row before it is saved: calculated fields and completion dates. */
function settle(k, r, old, today) {
  r = { ...r };
  if (k === 'raid' && r.type === 'Risk' && num(r.prob) && num(r.impact)) r.rag = riskRag(num(r.prob), num(r.impact));
  if (k === 'budget') r.fac = num(r.actual) + num(r.togo);
  if (k === 'plan') {
    if (isPoint(r)) r.start = r.end;
    if (r.status === 'Complete') r.pct = 100; else if (num(r.pct) >= 100) r.status = 'Complete';
    else if (num(r.pct) > 0 && r.status === 'Not started') r.status = 'In progress';
  }
  if (isDone(k, r)) r.doneOn = old?.doneOn && isDone(k, old) ? old.doneOn : today; else r.doneOn = '';
  return r;
}
const DONE = { plan: ['Complete'], raid: ['Closed'], actions: ['Completed'], decisions: ['Decision Made'], changes: ['Approved', 'Rejected', 'Withdrawn'], benefits: ['Realised', 'Not realised'], suppliers: ['Accepted'], comms: ['Done'], resources: ['Released'], reqs: ['Accepted'], gates: ['Met', 'Not applicable'], handover: ['Accepted', 'Not applicable'] };
const isDone = (k, r) => (DONE[k] || []).includes(r.status);

/** Problems that stop a row being saved: [column, message]. */
function checkRow(k, r, data, id) {
  const bad = [];
  for (const c of REG[k].cols) {
    const v = r[c.k];
    if (c.auto) continue;
    if (c.req && (v === '' || v == null)) bad.push([c.k, `Enter ${c.l.toLowerCase()}`]);
    else if (c.t === 'date' && v && !isDate(v)) bad.push([c.k, 'Enter a valid date']);
    else if (['num', 'money', 'pct'].includes(c.t) && v !== '' && v != null && !isFinite(v)) bad.push([c.k, 'Enter a number']);
    else if (c.t === 'pct' && (v < 0 || v > 100)) bad.push([c.k, 'Enter 0 to 100']);
    else if (c.lo && v !== '' && v != null && (v < c.lo || v > c.hi)) bad.push([c.k, `Enter ${c.lo} to ${c.hi}`]);
  }
  if (r.start && r.end && r.end < r.start && !(k === 'plan' && isPoint(r))) bad.push(['end', 'Finish is before start']);
  if (k === 'plan') {
    const rows = rowsOf(data, 'plan'), unknown = depList(r).filter(d => d === id || !rows.some(x => x.id === d));
    if (unknown.length) bad.push(['deps', unknown.includes(id) ? 'An item cannot depend on itself' : `${unknown.join(', ')} is not in the plan`]);
    else try { planOrder([...rows.filter(x => x.id !== id), { ...r, id: id || 'NEW' }]); } catch (e) { bad.push(['deps', e.message]); }
  }
  if (k === 'changes' && r.status === 'Approved' && !(r.by && r.on)) bad.push(['by', 'Record who approved it and when']);
  if (k === 'decisions' && r.status === 'Decision Made' && !r.outcome) bad.push(['outcome', 'Record the decision']);
  return bad;
}

const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const sameProject = (projects, name) => projects.find(p => slug(p.name) === slug(name));
function nextProjectId(projects, today) {
  const y = today.slice(0, 4), n = projects.reduce((m, p) => p.id.startsWith(`PRJ-${y}-`) ? Math.max(m, +p.id.slice(9)) : m, 0);
  return `PRJ-${y}-${String(n + 1).padStart(3, '0')}`;
}
/** Problems with a create request, per wizard field. */
function checkProject(o, projects) {
  const bad = {}, need = (k, m) => { if (!String(o[k] ?? '').trim()) bad[k] = m; };
  need('name', 'Enter a project name'); need('objective', 'Say what the project will achieve'); need('area', 'Enter the business area');
  need('sponsor', 'Enter the sponsor'); need('pm', 'Enter the project manager');
  if (!isDate(o.start)) bad.start = 'Choose a start date';
  if (!isDate(o.finish)) bad.finish = 'Choose a target finish'; else if (isDate(o.start) && o.finish <= o.start) bad.finish = 'Finish must be after the start';
  if (o.budget === '' || !(+o.budget >= 0)) bad.budget = 'Enter a budget, or 0 if there is none';
  if (!(+o.contingency >= 0 && +o.contingency <= 50)) bad.contingency = 'Enter 0 to 50';
  for (const k of ['sponsorEmail', 'pmEmail', 'serviceEmail']) if (o[k] && !isEmail(o[k])) bad[k] = 'Enter one work email address';
  const dup = o.name && sameProject(projects, o.name); if (dup) bad.name = `${dup.id} already has this name`;
  return bad;
}

function buildPlan(o) {
  const shape = planShape(o), first = toWork(o.start), have = workBetween(first, toWork(o.finish, -1)) + 1;
  const total = shape.reduce((a, s) => a + (s.par ? 0 : s.w), 0), scale = have / total;
  const rows = {}; let cum = 0, next = 0, slotStart = 0, slotCum = 0, slotDeps = [], open = [], n = 0;
  for (const s of shape) {
    const id = `T-${String(++n).padStart(3, '0')}`;
    if (!s.par) { slotStart = next; slotCum = cum; slotDeps = open; open = []; cum += s.w; }
    let start, end;
    if (!s.w) { start = end = addWork(first, Math.max(0, slotStart - 1)); }
    else {
      const last = Math.max(slotStart, Math.round((slotCum + s.w) * scale) - 1);
      start = addWork(first, slotStart); end = addWork(first, last); next = Math.max(next, last + 1);
    }
    rows[id] = { title: s.title, phase: s.phase, kind: s.kind, owner: s.sponsor ? o.sponsor : o.pm, start, end, deps: slotDeps.join(', '), pct: 0, status: 'Not started', baseStart: '', baseEnd: '', notes: '' };
    open.push(id);
  }
  return rows;
}

/** The whole kit for one project: the project record and every register. */
function createProject(o, id, today) {
  const t = TYPES[o.type], plan = buildPlan(o), pr = Object.values(plan), at = name => pr.find(r => r.title === name)?.end;
  const g1 = at(GATES[1]), g3 = at(GATES[3]), live = at('Go live'), fin = finishOf(pr);
  const map = (k, list) => Object.fromEntries(list.map((r, i) => [`${REG[k].pre}-${String(i + 1).padStart(3, '0')}`, settle(k, { ...Object.fromEntries(REG[k].cols.map(c => [c.k, c.def ?? ''])), ...r }, null, today)]));
  const users = o.users || 'Affected users', service = o.service || 'Service owner (to be named)', full = o.tier !== 'Light';
  const pot = num(o.budget), cont = Math.round(pot * num(o.contingency) / 100), rest = pot - cont, sum = Object.values(t.split).reduce((a, b) => a + b, 0);
  let left = rest; const split = Object.entries(t.split).map(([cat, w], i, all) => { const v = i === all.length - 1 ? left : Math.round(rest * w / sum / 100) * 100; left -= v; return [cat, v]; });
  const regs = {
    plan,
    raid: map('raid', [...t.risks, ...COMMON_RISKS.slice(0, full ? 3 : 1)].map(([title, prob, impact, mitigation]) => ({ title, prob, impact, mitigation, owner: o.pm, due: g1, desc: 'Starter risk: confirm the score and owner.' }))
      .concat([{ type: 'Assumption', title: 'Funding and named people stay available to the end', rag: 'Green', owner: o.sponsor, due: g1 }], o.supplier ? [{ type: 'Dependency', title: `${o.supplier} delivers to the contracted dates`, rag: 'Amber', owner: o.pm, due: g3 }] : [])),
    actions: map('actions', [
      ['Agree the PID with the sponsor', o.pm, g1], ['Confirm risk scores and owners', o.pm, g1], ['Replace the starter budget split with quotes', o.pm, g1],
      ...(full ? [['Confirm names and time in the resource register', o.pm, g1]] : []), ['Book the regular board and team meetings', o.pm, addWork(toWork(o.start), 4)],
      ...(o.service ? [] : [['Name the service owner who will take over', o.sponsor, g1]])].map(([title, owner, due]) => ({ title, owner, due, raised: 'Project set-up' }))),
    decisions: map('decisions', [
      { title: 'Approve the PID, plan and budget', owner: o.sponsor, due: g1, recommend: 'Approve so that delivery can start.' },
      { title: 'Approve go-live', owner: o.sponsor, due: g3 }]),
    changes: {},
    budget: map('budget', [...split.map(([cat, v]) => ({ title: cat === 'Other' ? 'Other costs' : cat, cat, base: v, togo: v, owner: o.pm })), { title: 'Contingency', cat: 'Contingency', base: cont, togo: cont, owner: o.sponsor }]),
    benefits: map('benefits', [{ title: o.benefit || o.objective, measure: o.measure || '', owner: o.sponsor, due: addDays(fin, 91) }]),
    suppliers: map('suppliers', o.supplier ? [{ title: o.supplier, deliv: 'Contracted deliverables', owner: o.pm, due: g3 }] : []),
    stakeholders: map('stakeholders', [
      { title: o.sponsor, role: 'Sponsor', influence: 'High', interest: 'High', need: 'Early sight of decisions and anything Red', owner: o.pm },
      { title: users, role: 'Users', influence: 'Medium', interest: 'High', need: 'What changes, when, and where to get help', owner: o.pm },
      { title: service, role: 'Service owner', influence: 'High', interest: 'High', need: 'A supportable service and time to prepare', owner: o.pm },
      { title: 'IT Security and Data Protection', role: 'Assurance', influence: 'High', interest: 'Medium', need: 'Design and data flows before build starts', owner: o.pm },
      ...(o.supplier ? [{ title: o.supplier, role: 'Supplier', influence: 'Medium', interest: 'High', need: 'Clear requirements and prompt acceptance', owner: o.pm }] : [])]),
    comms: map('comms', [
      { title: 'Weekly status report', audience: `${o.sponsor} and project team`, channel: 'Email and project site', freq: 'Weekly', owner: o.pm, due: addDays(toWork(o.start), 7) },
      { title: 'Control Board pack', audience: 'Control Board', channel: 'Meeting', freq: 'Monthly', owner: o.pm, due: addWork(addDays(o.start, 28), 0) },
      { title: 'What is changing and when', audience: users, channel: 'Intranet news and team briefings', freq: 'Once', owner: o.pm, due: addWork(live, -20) < o.start ? toWork(o.start) : addWork(live, -20) },
      { title: 'Go-live notice and how to get help', audience: users, channel: 'Email', freq: 'Once', owner: o.pm, due: addWork(live, -2) }]),
    raci: map('raci', [
      ['PID and business case', o.pm, o.sponsor, 'Finance, IT Security', users], ['Plan and budget', o.pm, o.sponsor, 'Finance', 'Control Board'], ['Solution design', o.supplier || 'Project team', o.pm, 'IT Security, service owner', o.sponsor],
      ['Testing and acceptance', users, o.sponsor, o.supplier || 'Project team', 'Control Board'], ['Go-live decision', o.pm, o.sponsor, service, users], ['Service handover', o.pm, service, 'Project team', users]].map(([title, r, a, c, i]) => ({ title, r, a, c, i }))),
    resources: map('resources', [['Project manager', o.pm, 50], ['Business lead', '', 40], ['Technical or process lead', '', 50], ['Test lead', '', 20], ['Change and training lead', '', 20]].map(([title, owner, alloc]) => ({ title, owner, alloc, start: toWork(o.start), end: fin, status: owner ? 'Confirmed' : 'Requested' }))),
    reqs: map('reqs', [...t.reqs, 'Data is handled in line with its classification', 'Users can get help from day one'].map((title, i) => ({ title, pri: i < 3 ? 'Must' : 'Should', owner: o.sponsor }))),
    gates: map('gates', TIER_GATES[o.tier].flatMap(g => GATE_CRITERIA[g].slice(0, full ? 9 : 3).map((title, i) => ({ gate: GATES[g], title, owner: i ? o.pm : o.sponsor })))),
    handover: map('handover', HANDOVER.slice(0, full ? 6 : 4).map((title, i) => ({ title, owner: i === 1 ? o.sponsor : o.pm, due: fin }))),
    lessons: {}, reports: {},
  };
  const project = { id, name: o.name.trim(), objective: o.objective, why: o.why || '', scopeIn: o.scopeIn || '', scopeOut: o.scopeOut || '', area: o.area, sponsor: o.sponsor, pm: o.pm, users: o.users || '', service: o.service || '', supplier: o.supplier || '', sponsorEmail: o.sponsorEmail || '', pmEmail: o.pmEmail || '', serviceEmail: o.serviceEmail || '',
    type: o.type, approach: o.approach, tier: o.tier, classification: o.classification, start: toWork(o.start), target: o.finish, budget: pot, benefit: o.benefit || '', measure: o.measure || '',
    status: 'Set-up', approvedBy: '', approvedOn: '', created: today, template: '1.0', on: Object.fromEntries(REGISTERS.map(r => [r.k, r.min <= TIERS.indexOf(o.tier)])) };
  if (o.supplier) project.on.suppliers = true;
  return { project, regs };
}

/** Sponsor approval: record it and fix the baseline. */
function approve(project, data, by, on) {
  const plan = Object.fromEntries(rowsOf(data, 'plan').map(r => [r.id, { baseStart: r.start, baseEnd: r.end }]));
  return { project: { status: 'Live', approvedBy: by, approvedOn: on, baseFinish: finishOf(rowsOf(data, 'plan')), budget: rowsOf(data, 'budget').reduce((a, r) => a + num(r.base), 0) }, plan };
}

/** Figures and RAG for one project, each RAG with the reason for it. */
function health(p, data, today) {
  const R = k => rowsOf(data, k), plan = R('plan'), bud = R('budget'), ok = R('changes').filter(c => c.status === 'Approved');
  const finish = finishOf(plan), approvedFinish = p.baseFinish ? addWork(p.baseFinish, ok.reduce((a, c) => a + num(c.days), 0)) : '';
  const budget = num(p.budget) + ok.reduce((a, c) => a + num(c.cost), 0), spent = bud.reduce((a, r) => a + num(r.actual), 0), forecast = bud.reduce((a, r) => a + num(r.fac), 0);
  const slip = approvedFinish && finish ? workBetween(approvedFinish, finish) : 0, over = forecast - budget;
  const late = plan.filter(r => !isDone('plan', r) && r.end < today), raid = R('raid').filter(r => !isDone('raid', r)), red = raid.filter(r => r.rag === 'Red');
  const openActs = R('actions').filter(r => !isDone('actions', r)), overdue = openActs.filter(r => r.due < today), pending = R('changes').filter(r => !isDone('changes', r));
  const rag = {
    Schedule: slip > 10 ? ['Red', `Finish is ${plural(slip, 'working day')} later than approved`] : slip > 0 ? ['Amber', `Finish is ${plural(slip, 'working day')} later than approved`] : late.length ? ['Amber', `${plural(late.length, 'plan item')} past the finish date`] : ['Green', p.baseFinish ? 'On or ahead of the approved finish' : 'No late items; baseline not set yet'],
    Cost: over > 0 && (!budget || over / budget > .1) ? ['Red', `${money(over)} over the approved budget`] : over > 0 ? ['Amber', `${money(over)} over the approved budget`] : ['Green', !budget ? 'No budget set' : over < 0 ? `${money(-over)} under the approved budget` : 'On budget'],
    Risk: red.length > 2 ? ['Red', `${red.length} Red items open`] : red.length ? ['Amber', `${plural(red.length, 'Red item')} open`] : ['Green', 'No Red items open'],
    Actions: overdue.length > 4 ? ['Red', `${overdue.length} actions overdue`] : overdue.length ? ['Amber', `${plural(overdue.length, 'action')} overdue`] : ['Green', 'No overdue actions'],
    Scope: pending.length ? ['Amber', `${plural(pending.length, 'change request')} awaiting a decision`] : ['Green', 'No open change requests'],
  };
  const v = Object.values(rag).map(x => x[0]), overall = v.includes('Red') ? 'Red' : v.includes('Amber') ? 'Amber' : 'Green';
  // planned length of every task, so long tasks count for more than short ones
  const tasks = plan.filter(r => !isPoint(r)), w = r => workBetween(r.start, r.end) + 1, tot = tasks.reduce((a, r) => a + w(r), 0);
  const pct = tot ? Math.round(tasks.reduce((a, r) => a + w(r) * num(r.pct), 0) / tot) : 0;
  const next = plan.filter(r => isPoint(r) && !isDone('plan', r)).sort((a, b) => a.end < b.end ? -1 : 1)[0];
  const now = plan.filter(r => !isDone('plan', r)).sort((a, b) => a.start < b.start ? -1 : 1)[0];
  return { rag, overall, finish, approvedFinish, slip, budget, spent, forecast, over, pct, next, phase: p.status === 'Closed' ? 'Closed' : now ? now.phase : 'Complete', red: red.length, overdue: overdue.length, openRaid: raid.length };
}

function gateState(data) {
  const rows = rowsOf(data, 'gates'), plan = rowsOf(data, 'plan');
  return GATES.filter(g => rows.some(r => r.gate === g)).map(g => {
    const c = rows.filter(r => r.gate === g), item = plan.find(r => r.title === g);
    return { gate: g, met: c.filter(r => isDone('gates', r)).length, total: c.length, open: c.filter(r => !isDone('gates', r)), date: item?.end || '', passed: item?.status === 'Complete' };
  });
}

/** The automated controls: everything that needs the project manager, worst first. */
function controls(p, data, today) {
  if (p.status === 'Closed') return [];
  const R = k => p.on[k] === false ? [] : rowsOf(data, k), out = [], add = (sev, reg, r, text, why) => out.push({ sev, reg, id: r?.id || '', owner: r?.owner || '', due: r?.due || r?.end || '', title: r?.title || '', text, why });
  const ago = d => plural(daysBetween(d, today), 'day');
  if (p.status === 'Set-up') add(2, 'overview', null, 'Get sponsor approval and set the baseline', 'Slippage and cost variance are measured from the approved baseline');
  for (const r of R('raid')) if (!isDone('raid', r)) {
    if (r.rag === 'Red') add(3, 'raid', r, `Red ${r.type.toLowerCase()}: ${r.title}`, 'Tell the owner and take it to the next Control Board');
    else if (r.due && r.due < today) add(2, 'raid', r, `${r.type} past its date: ${r.title}`, `Target date was ${ago(r.due)} ago`);
    if (!r.owner) add(1, 'raid', r, `${r.type} has no owner: ${r.title}`, 'Name one person');
  }
  for (const r of R('actions')) if (!isDone('actions', r) && r.due < today) { const n = daysBetween(r.due, today); add(n >= 7 ? 3 : 2, 'actions', r, `Overdue action: ${r.title}`, n >= 7 ? `${ago(r.due)} late: escalate` : `${ago(r.due)} late: remind the owner`); }
  for (const r of R('plan')) if (!isDone('plan', r)) {
    if (r.end < today) add(isPoint(r) ? 3 : 2, 'plan', r, `Late ${r.kind.toLowerCase()}: ${r.title}`, `Due ${ago(r.end)} ago`);
  }
  // one entry for a run of slipped milestones: they usually share a cause
  const slipped = R('plan').filter(r => !isDone('plan', r) && r.end >= today && isPoint(r) && r.baseEnd && r.end > r.baseEnd).sort((a, b) => a.end < b.end ? -1 : 1);
  if (slipped.length) add(2, 'plan', slipped[0], slipped.length > 1 ? `${slipped[0].title} and ${plural(slipped.length - 1, 'later milestone')} have slipped` : `${slipped[0].title} has slipped`, `Up to ${plural(Math.max(...slipped.map(r => workBetween(r.baseEnd, r.end))), 'working day')} later than the baseline`);
  for (const r of R('decisions')) if (!isDone('decisions', r) && r.due && r.due <= addDays(today, 14)) add(r.due < today ? 3 : 2, 'decisions', r, `Decision needed: ${r.title}`, r.due < today ? `Was due ${ago(r.due)} ago` : `Due ${fmtDate(r.due)} at the ${r.forum}`);
  for (const r of R('changes')) if (!isDone('changes', r)) add(2, 'changes', r, `Change awaiting a decision: ${r.title}`, `Goes to the ${changeRoute(r)}`);
  for (const g of gateState(data)) if (!g.passed && g.open.length && g.date && g.date >= today && g.date <= addDays(today, 21)) add(2, 'gates', { ...g.open[0], title: g.gate, due: g.date }, `${g.gate}: ${g.open.length} of ${g.total} criteria open`, `Gate is on ${fmtDate(g.date)}`);
  const h = health(p, data, today); if (h.over > 0) add(h.rag.Cost[0] === 'Red' ? 3 : 2, 'budget', null, 'Forecast is over the approved budget', h.rag.Cost[1]);
  for (const r of R('suppliers')) if (!['Delivered', 'Accepted'].includes(r.status) && r.due && r.due < today) add(2, 'suppliers', r, `Supplier deliverable late: ${r.title}`, `Due ${ago(r.due)} ago`);
  if (p.status === 'Live') { const last = R('reports').reduce((m, r) => r.date > m ? r.date : m, p.approvedOn); if (last && daysBetween(last, today) >= 7) add(1, 'reports', null, 'Weekly report is due', `Last one was ${ago(last)} ago`); }
  return out.sort((a, b) => b.sev - a.sev || (a.due < b.due ? -1 : 1));
}

/** Draft of this week's report from the registers. */
function draftReport(p, data, today) {
  const h = health(p, data, today), R = k => rowsOf(data, k), since = addDays(today, -7), soon = addDays(today, 14), lines = a => a.length ? a.join('\n') : 'None';
  const why = Object.entries(h.rag).filter(([, v]) => v[0] !== 'Green').map(([k, v]) => `${k}: ${v[1].charAt(0).toLowerCase() + v[1].slice(1)}`);
  return { date: today, rag: h.overall,
    title: `The project is ${h.overall} and ${h.pct}% complete, in the ${h.phase} phase. Forecast finish is ${fmtDate(h.finish)}${h.approvedFinish ? ` against ${fmtDate(h.approvedFinish)} approved` : ''}. Forecast cost is ${money(h.forecast)} against ${money(h.budget)}.` + (why.length ? ` ${why.join('. ')}.` : ''),
    done: lines(['plan', 'actions', 'decisions', 'raid'].flatMap(k => R(k).filter(r => r.doneOn && r.doneOn > since && r.doneOn <= today).map(r => `${r.id} ${r.title}`))),
    next: lines(R('plan').filter(r => !isDone('plan', r) && r.start <= soon).slice(0, 8).map(r => `${r.id} ${r.title}, due ${fmtDate(r.end)}`)),
    needs: lines(R('decisions').filter(r => !isDone('decisions', r) && r.due && r.due <= addDays(today, 28)).map(r => `${r.id} ${r.title}, by ${fmtDate(r.due)}`)) };
}

const chase = (p, c) => `Hello${c.owner ? ' ' + c.owner : ''}, on ${p.name} (${p.id}): ${c.text}${c.id ? ` (${c.id})` : ''}. ${c.why}. Please send me an update today, or tell me what is in the way.`;
