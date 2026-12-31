/* Runs a Power Automate definition against a connector function. Covers the actions and expression functions PC0, PC1 and the sign-off flows use, and
   is stricter than the real thing where unsure: both sides of if() are worked out, and null is refused where a value is needed. */
function parse(src) {
  let i = 0; const ws = () => { while (/\s/.test(src[i] || '')) i++; }, eat = c => { ws(); if (src[i] !== c) throw Error(`Expected ${c} at ${i} in ${src}`); i++; };
  const expr = () => { ws(); let n; const c = src[i];
    if (c === "'") { let s = ''; for (i++; ; i++) { if (i >= src.length) throw Error('Unclosed string in ' + src); if (src[i] === "'") { if (src[i + 1] === "'") i++; else break; } s += src[i]; } i++; n = { v: s }; }
    else if (/[-\d]/.test(c)) { const m = src.slice(i).match(/^-?\d+(\.\d+)?/)[0]; i += m.length; n = { v: +m }; }
    else { const m = (src.slice(i).match(/^[A-Za-z]\w*/) || [])[0]; if (!m) throw Error(`Unexpected ${c} at ${i} in ${src}`); i += m.length; ws(); if (src[i] === '(') { const a = []; i++; ws(); if (src[i] === ')') i++; else for (;;) { a.push(expr()); ws(); if (src[i] === ',') { i++; continue; } eat(')'); break; } n = { f: m, a }; } else if (['true', 'false', 'null'].includes(m)) n = { v: JSON.parse(m) }; else throw Error(`Unknown word ${m} in ${src}`); }
    for (;;) { ws(); let safe = false; if (src[i] === '?') { safe = true; i++; } if (src[i] !== '[') { if (safe) throw Error('Stray ? in ' + src); return n; } i++; const k = expr(); eat(']'); n = { o: n, k, safe }; } };
  const n = expr(); ws(); return [n, i];
}
const need = (x, f) => { if (x == null) throw Error(`${f}: null is not allowed`); return x; }, isObj = x => x && typeof x === 'object' && !Array.isArray(x);
const FN = {
  if: (a, b, c) => { if (typeof a !== 'boolean') throw Error('if: not a boolean'); return a ? b : c; }, equals: (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null), not: a => { if (typeof a !== 'boolean') throw Error('not: not a boolean'); return !a; }, and: (...a) => a.every(x => { if (typeof x !== 'boolean') throw Error('and: not a boolean'); return x; }), or: (...a) => a.some(x => { if (typeof x !== 'boolean') throw Error('or: not a boolean'); return x; }),
  empty: a => a == null || a === '' || (Array.isArray(a) && !a.length) || (isObj(a) && !Object.keys(a).length), length: a => need(a, 'length').length, greater: (a, b) => need(a, 'greater') > need(b, 'greater'), coalesce: (...a) => a.find(x => x != null) ?? null,
  concat: (...a) => a.map(x => x == null ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x)).join(''), string: a => typeof a === 'string' ? a : JSON.stringify(a), int: a => { if (!/^-?\d+$/.test(String(a))) throw Error('int: ' + a); return +a; }, isInt: a => /^\s*[-+]?\d+\s*$/.test(need(a, 'isInt')),
  replace: (s, a, b) => { if (typeof s !== 'string' || typeof a !== 'string' || typeof b !== 'string' || !a) throw Error(`replace: needs strings, got ${typeof s}, ${typeof a}, ${typeof b}`); return s.split(a).join(b); }, substring: (s, i, n) => { if (i + n > need(s, 'substring').length) throw Error('substring: out of range'); return s.substr(i, n); }, take: (s, n) => need(s, 'take').slice(0, n), startsWith: (s, p) => need(s, 'startsWith').toLowerCase().startsWith(p.toLowerCase()),
  contains: (a, b) => need(a, 'contains').includes(b), join: (a, s) => { if (!Array.isArray(a)) throw Error('join: not an array'); return a.join(s); }, first: a => need(a, 'first')[0] ?? null, union: (...a) => [...new Set(a.flat())], createArray: (...a) => a, json: s => JSON.parse(s), base64ToString: s => Buffer.from(need(s, 'base64ToString'), 'base64').toString('utf8'), base64ToBinary: s => ({ $content: need(s, 'base64ToBinary') }),
  encodeUriComponent: s => encodeURIComponent(need(s, 'encodeUriComponent')).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()), decodeUriComponent: s => decodeURIComponent(s), toLower: s => need(s, 'toLower').toLowerCase(), uriPath: s => new URL(s).pathname,
};
async function run(flow, { params, trigger, call, wait = async () => {}, now = () => new Date().toISOString(), runId = 'r' }) {
  const vars = {}, res = {}, trace = [];
  const make = scope => {
    const get = (n, k) => { const r = scope.res(n); return r ? r[k] : null; };
    const ctx = { ...FN, parameters: n => { if (!(n in params)) throw Error('No parameter ' + n); return params[n]; }, variables: n => { if (!(n in vars)) throw Error('No variable ' + n); return vars[n]; }, triggerBody: () => trigger, triggerOutputs: () => ({ headers: { 'x-ms-user-email': 'owner@example.com' } }), outputs: n => get(n, 'out'), body: n => get(n, 'body'), actions: n => ({ status: get(n, 'status') }), items: n => scope.loop[n], item: () => scope.item, workflow: () => ({ tags: { flowDisplayName: flow.displayName, environmentName: 'e' }, name: 'f', run: { name: runId } }), utcNow: now, guid: () => crypto.randomUUID(), result: () => trace.filter(t => t.status === 'Failed').map(t => ({ name: t.name, status: t.status, error: { message: t.error } })) };
    const ev = n => { if ('v' in n) return n.v; if (n.f) { const f = ctx[n.f]; if (!f) throw Error('No function ' + n.f); return f(...n.a.map(ev)); } const o = ev(n.o), k = ev(n.k); if (o == null) { if (n.safe) return null; throw Error(`Cannot read ${k} of null`); } if (!n.safe && !(k in Object(o))) throw Error(`No ${k}`); return o[k] ?? null; };
    const val = x => { if (Array.isArray(x)) return x.map(val); if (isObj(x)) return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, val(v)])); if (typeof x !== 'string') return x; if (x.startsWith('@@')) return x.slice(1);
      if (x[0] === '@' && x[1] !== '{') { const [n, i] = parse(x.slice(1)); if (i !== x.length - 1) throw Error('Trailing text in ' + x); return ev(n); }
      let out = '', i = 0; for (;;) { const j = x.indexOf('@{', i); if (j < 0) return out + x.slice(i); out += x.slice(i, j); const [n, used] = parse(x.slice(j + 2)); if (x[j + 2 + used] !== '}') throw Error('Expected } in ' + x.slice(j, j + 200)); const v = ev(n); out += v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); i = j + 3 + used; } };
    return val;
  };
  const test = (e, val) => { const [[op, a]] = Object.entries(e); if (op === 'and') return a.every(x => test(x, val)); if (op === 'or') return a.some(x => test(x, val)); if (op === 'not') return !test(a, val); if (op === 'greater') return FN.greater(val(a[0]), val(a[1])); if (op === 'equals') return FN.equals(val(a[0]), val(a[1])); throw Error('No operator ' + op); };
  async function block(actions, scope) {
    const st = {}, left = new Set(Object.keys(actions)), busy = new Map();
    while (left.size || busy.size) {
      for (const n of [...left]) if (Object.keys(actions[n].runAfter || {}).every(d => st[d])) { left.delete(n);
        const a = actions[n], ready = Object.entries(a.runAfter || {}).every(([d, s]) => s.includes(st[d]));
        busy.set(n, (async () => { let r; if (!ready) r = { status: 'Skipped' }; else try { r = await one(n, a, scope); } catch (e) { r = { status: 'Failed', error: e.message }; } return [n, r]; })()); }
      if (!busy.size) throw Error('Actions wait on each other: ' + [...left]);
      const [n, r] = await Promise.race(busy.values()); busy.delete(n); scope.own[n] = { body: null, out: null, ...r }; st[n] = r.status; trace.push({ name: n, status: r.status, error: r.error });
    }
    const leaves = Object.keys(actions).filter(n => !Object.values(actions).some(a => n in (a.runAfter || {}))), bad = n => ['Failed', 'TimedOut'].includes(st[n]) || (st[n] === 'Skipped' && Object.keys(actions[n].runAfter || {}).some(bad));
    return leaves.some(bad) ? 'Failed' : 'Succeeded';
  }
  async function one(name, a, scope) {
    const val = make(scope);
    switch (a.type) {
      case 'InitializeVariable': for (const v of a.inputs.variables) vars[v.name] = val(v.value); return { status: 'Succeeded' };
      case 'AppendToArrayVariable': vars[a.inputs.name].push(val(a.inputs.value)); return { status: 'Succeeded' };
      case 'SetVariable': if (!(a.inputs.name in vars)) throw Error('No variable ' + a.inputs.name); if (JSON.stringify(a.inputs.value).includes(`variables('${a.inputs.name}')`)) throw Error('A variable cannot be set from itself'); vars[a.inputs.name] = val(a.inputs.value); return { status: 'Succeeded' };
      case 'IncrementVariable': vars[a.inputs.name] += val(a.inputs.value); return { status: 'Succeeded' };
      case 'Wait': await wait(val(a.inputs.interval.count), a.inputs.interval.unit); return { status: 'Succeeded' };
      case 'Until': for (let i = 0; i < a.limit.count; i++) { const own = {}, s = { ...scope, own, res: n => own[n] || scope.res(n) }; await block(a.actions, s); if (make(s)(a.expression) === true) return { status: 'Succeeded' }; } return { status: 'Failed', error: 'Limit reached' };
      case 'Compose': return { status: 'Succeeded', out: val(a.inputs) };
      case 'Select': case 'Query': { const from = val(a.inputs.from); if (!Array.isArray(from)) throw Error('from is not an array'); const at = x => make({ ...scope, item: x }), body = a.type === 'Select' ? from.map(x => at(x)(a.inputs.select)) : from.filter(x => at(x)(a.inputs.where) === true); return { status: 'Succeeded', body, out: { body } }; }
      case 'If': { const yes = test(a.expression, val); return { status: await block(yes ? a.actions : a.else?.actions || {}, scope) }; }
      case 'Scope': return { status: await block(a.actions, scope) };
      case 'Foreach': { const from = val(a.foreach); if (!Array.isArray(from)) throw Error('foreach is not an array'); let status = 'Succeeded'; for (const x of from) { const own = {}, s = { own, res: n => own[n] || scope.res(n), loop: { ...scope.loop, [name]: x }, item: null }; if (await block(a.actions, s) === 'Failed') status = 'Failed'; } return { status }; }
      case 'OpenApiConnection': { const r = await call(a.inputs.host.operationId, val(a.inputs.parameters), name); return { status: r.status, body: r.body ?? null, out: { body: r.body, ...Object.fromEntries(Object.entries(r.body || {}).map(([k, v]) => ['body/' + k, v])) }, error: r.error }; }
    } throw Error('No action type ' + a.type);
  }
  const top = { own: res, res: n => res[n], loop: {}, item: null }; const status = await block(flow.actions, top);
  return { status, trace, on: t => make(top)(t) };
}
module.exports = { run };
