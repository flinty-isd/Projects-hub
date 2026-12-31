/* A small stand-in for the parts of SharePoint that the flow and the script use. It checks what real SharePoint would check:
   list and column names, choice values, lookup and person IDs, page checkout and ETags. It is not a full copy. */
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..', '..');
const schema = f => JSON.parse(fs.readFileSync(path.join(root, f, 'sharepoint/list-schema.json'), 'utf8')).lists;
class Fake {
  constructor(url) {
    this.url = url; this.web = new URL(url).pathname; this.next = 1; this.files = {}; this.folders = new Set(); this.pages = {}; this.users = { 'sam@example.com': 11, 'pat@example.com': 12 }; this.broken = () => false; this.log = [];
    this.lists = Object.fromEntries([...schema('EnterprisePMO'), ...schema('ProjectControlCentre')].map((l, i) => [l.listTitle, { id: `list-${i}`, fields: l.fields, items: [], views: [] }]));
  }
  err(status, message) { return { status, body: { error: { message } } }; }
  save(list, item, row) {
    for (const [k, v] of Object.entries(row)) {
      if (k === '__metadata' || k === 'Title') continue;
      const f = list.fields.find(f => f.internalName + (['Person', 'Lookup'].includes(f.type) ? 'Id' : '') === k); if (!f) return `The property '${k}' does not exist`;
      if (v === null) continue;
      if (['Person', 'Lookup', 'Number'].includes(f.type) && typeof v !== 'number') return `${k}: Cannot convert ${JSON.stringify(v)} to a number`;
      if (f.type === 'Lookup' && !this.lists[f.lookupList].items.some(i => i.Id === v)) return `${k}: no item ${v}`;
      if (f.type === 'Choice' && !f.choices.includes(v)) return `${k}: ${v} is not a choice`;
      if (f.type === 'URL' ? !v.Url : !['string', 'number', 'boolean'].includes(typeof v)) return `${k}: bad value`;
    }
    Object.assign(item, row); item.etag = `"${++this.next}"`; return '';
  }
  rest(method, uri, headers = {}, body) {
    this.log.push(method + ' ' + uri); const verbose = /verbose/.test(headers.Accept || headers['content-type'] || ''), ok = b => ({ status: 200, body: verbose ? { d: b } : b });
    if (this.broken(method, uri, body)) return this.err(503, 'Service unavailable');
    let q; const [p, qs = ''] = uri.replace(/^.*?_api\//, '').split(/\?(.*)/s); try { q = Object.fromEntries(qs.split('&').filter(Boolean).map(x => { const i = x.indexOf('='); return [x.slice(0, i), decodeURIComponent(x.slice(i + 1))]; })); } catch { return this.err(400, 'Bad query'); }
    const data = typeof body === 'string' && body ? JSON.parse(body) : body || {}, u = decodeURIComponent(p); let m;
    const filter = rows => { const f = q.$filter; if (!f) return rows; const s = f.match(/^startswith\((\w+),'((?:[^']|'')*)'\)$/); if (s) return rows.filter(r => String(r[s[1]] ?? '').startsWith(s[2])); const parts = [...f.matchAll(/(\w+) eq '((?:[^']|'')*)'/g)]; if (parts.map(x => x[0]).join(' or ') !== f) throw Error('Bad filter ' + f); return rows.filter(r => parts.some(x => r[x[1]] === x[2].replace(/''/g, "'"))); };
    if (u === 'web/lists') return ok({ value: Object.entries(this.lists).map(([Title, l]) => ({ Title, Id: l.id })) });
    if (u === 'web/ensureuser') { const id = this.users[(data.logonName.match(/^i:0#\.f\|membership\|(.+)$/) || [])[1]]; return id ? ok({ Id: id }) : this.err(400, 'The specified user could not be found.'); }
    if (u === 'web/folders') { this.folders.add(data.ServerRelativeUrl); return ok({}); }
    if ((m = u.match(/^web\/lists\/GetByTitle\('([^']+)'\)(\/.*)?$/i))) {
      const list = this.lists[m[1]], rest = m[2] || ''; if (!list) return this.err(404, `List '${m[1]}' does not exist`);
      if (!rest) return ok({ Id: list.id });
      if (rest === '/items' && method === 'GET') return ok({ value: filter(list.items) });
      if (rest === '/items') { const item = { Id: ++this.next }, bad = this.save(list, item, data); if (bad) return this.err(400, bad); list.items.push(item); return ok(item); }
      if ((m = rest.match(/^\/items\((\d+)\)$/))) { const item = list.items.find(i => i.Id === +m[1]); if (!item) return this.err(404, 'Item does not exist'); if (method === 'GET') return ok({ ...item, __metadata: { etag: item.etag } }); if (headers['IF-MATCH'] !== '*' && headers['IF-MATCH'] !== item.etag) return this.err(412, 'The version does not match'); const bad = this.save(list, item, data); return bad ? this.err(400, bad) : ok({}); }
      if (rest === '/views') return ok({ value: filter(list.views) });
      if (rest === '/views/add') { const v = data.parameters; if (v.__metadata.type !== 'SP.ViewCreationInformation' || !verbose) return this.err(400, 'Bad view'); for (const f of v.ViewFields.results) if (f !== 'LinkTitle' && !list.fields.some(x => x.internalName === f)) return this.err(400, 'No field ' + f); if (/@@/.test(v.Query)) return this.err(400, 'Token left in query'); const x = { Id: `view-${++this.next}`, Title: v.Title, Query: v.Query }; list.views.push(x); return ok(x); }
    }
    if ((m = u.match(/^web\/GetFolderByServerRelativePath\(decodedurl='(.+)'\)\/Files$/))) { const f = m[1].slice(this.web.length + 1); return this.folders.has(f) ? ok({ value: Object.keys(this.files).filter(n => n.startsWith(f + '/')).map(n => ({ Name: n.slice(f.length + 1) })) }) : this.err(404, 'Folder not found'); }
    if (u === 'sitepages/pages' && method === 'POST') { if (this.pages[data.Name]) return this.err(400, 'Page exists'); const x = this.pages[data.Name] = { Id: ++this.next, Title: data.Title, CanvasContent1: null, Level: 255, out: true }; return ok({ Id: x.Id }); }
    if ((m = u.match(/^sitepages\/pages\((\d+)\)\/(checkoutpage|savepage)$/))) { const x = Object.values(this.pages).find(x => x.Id === +m[1]); if (!x) return this.err(404, 'No page'); if (m[2] === 'checkoutpage') { x.out = true; return ok({ LayoutWebpartsContent: '[]' }); } if (!x.out) return this.err(409, 'Not checked out'); JSON.parse(data.CanvasContent1); Object.assign(x, data, { Level: 255 }); return ok({}); }
    if ((m = u.match(/^web\/GetFileByServerRelativePath\(decodedurl='(.+?)'\)\/(ListItemAllFields|CheckIn\(comment='[^']*',checkintype=1\))$/))) {
      const f = m[1].slice(this.web.length + 1);
      if (f.startsWith('SitePages/')) { const x = this.pages[f.slice(10)]; if (!x) return this.err(404, 'File not found'); if (m[2] === 'ListItemAllFields') return ok({ Id: x.Id, CanvasContent1: x.CanvasContent1, FileRef: m[1], File: { Level: x.Level } }); if (!x.out) return this.err(409, 'Not checked out'); x.out = false; x.Level = 1; return ok({}); }
      const x = this.files[f]; if (!x) return this.err(404, 'File not found'); const bad = this.save(this.lists['Portfolio Document Repository'], x, data); return bad ? this.err(400, bad) : ok({});
    }
    return this.err(400, 'The fake site does not know: ' + method + ' ' + u);
  }
}
module.exports = { Fake };
