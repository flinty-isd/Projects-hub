/* Word, Excel, calendar and zip files, written here so the page needs no library or network. */
const xml = s => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const utf8 = s => new TextEncoder().encode(s);
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 8; k--;) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ c >>> 8; return ~c >>> 0; };
/** Uncompressed zip of [name, string or bytes]. */
function zip(files) {
  const parts = [], dir = []; let at = 0;
  const head = (sig, n, f) => { const b = new Uint8Array(n), v = new DataView(b.buffer); v.setUint32(0, sig, true); f(v); return b; };
  for (const [name, body] of files) {
    const nm = utf8(name), b = typeof body === 'string' ? utf8(body) : body, crc = crc32(b), off = at;
    const common = (v, o) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 8, 0x21, true); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, b.length, true); v.setUint32(o + 18, b.length, true); v.setUint16(o + 22, nm.length, true); };
    const h = head(0x04034b50, 30, v => common(v, 4)); parts.push(h, nm, b); at += h.length + nm.length + b.length;
    dir.push(head(0x02014b50, 46, v => { v.setUint16(4, 20, true); common(v, 6); v.setUint32(42, off, true); }), nm);
  }
  const size = dir.reduce((a, b) => a + b.length, 0);
  const all = [...parts, ...dir, head(0x06054b50, 22, v => { v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true); })];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let o = 0; for (const b of all) { out.set(b, o); o += b.length; } return out;
}
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006/';
const rels = list => XML + `<Relationships xmlns="${PKG}relationships">${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${to}"/>`).join('')}</Relationships>`;

/* A document is {title, sub, blocks}; a block is ['h',text] ['p',text] ['ul',[..]] ['kv',[[k,v]..]] ['t',[heads],[[cells]..]] ['sign',[roles]] */
function docx(doc) {
  const run = (t, b) => String(t ?? '').split('\n').map((l, i) => `${i ? '<w:r><w:br/></w:r>' : ''}<w:r>${b ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${xml(l)}</w:t></w:r>`).join('');
  const para = (t, style, b) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${run(t, b)}</w:p>`;
  const tint = { Red: 'F8D7DE', Amber: 'FDEBC0', Green: 'D9EFDB' };
  const W = 9638;
  const table = (heads, rows, widths) => {
    const n = (heads || rows[0]).length, w = widths || Array(n).fill(Math.floor(W / n));
    const cell = (t, i, o = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w[i]}" w:type="dxa"/>${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ''}</w:tcPr>${para(t, o.style || 'Cell', o.b)}</w:tc>`;
    return `<w:tbl><w:tblPr><w:tblStyle w:val="Grid"/><w:tblW w:w="${W}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${w.map(x => `<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid>` +
      (heads ? `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${heads.map((h, i) => cell(h, i, { fill: '002E6D', style: 'Head' })).join('')}</w:tr>` : '') +
      rows.map(r => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((c, i) => cell(c, i, { fill: heads ? tint[c] : i ? '' : 'E6EEF7', b: !heads && !i })).join('')}</w:tr>`).join('') + '</w:tbl>' + para('');
  };
  // wider columns for longer text, never below a readable minimum
  const fit = (h, rows) => { const word = v => Math.max(...String(v ?? '').split(/\s/).map(w => Math.min(w.length, 18))) * 1.35 + 3, s = h.map((x, i) => Math.min(46, Math.max(word(x), ...rows.flatMap(r => [word(r[i]), String(r[i] ?? '').length / 1.4])))), t = s.reduce((a, b) => a + b, 0); return s.map(x => Math.floor(W * x / t)); };
  const body = doc.blocks.map(([k, a, b]) => k === 'h' ? para(a, 'Heading1') : k === 'p' ? para(a) : k === 'ul' ? a.map(x => para(x, 'Bullet')).join('') :
    k === 'kv' ? table(null, a, [2800, W - 2800]) : k === 'sign' ? table(['Role', 'Name', 'Signature', 'Date'], a.map(r => [...r, '', '']), [2600, 2600, 2838, 1600]) :
    b.length ? table(a, b, fit(a, b)) : para('Nothing recorded.')).join('');
  const st = (id, name, size, o = '', p = '', based = 1) => `<w:style w:type="paragraph" ${id === 'Normal' ? 'w:default="1" ' : ''}w:styleId="${id}"><w:name w:val="${name}"/>${based ? '<w:basedOn w:val="Normal"/>' : ''}<w:pPr>${p}</w:pPr><w:rPr>${o}<w:sz w:val="${size}"/></w:rPr></w:style>`;
  const styles = XML + `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault></w:docDefaults>` +
    st('Normal', 'Normal', 21, '', '<w:spacing w:after="120" w:line="264" w:lineRule="auto"/>', 0) + st('Title', 'Title', 44, '<w:b/><w:color w:val="002E6D"/>', '<w:spacing w:after="60"/>') + st('Subtitle', 'Subtitle', 21, '<w:color w:val="5A6472"/>', '<w:spacing w:after="240"/>') +
    st('Heading1', 'heading 1', 28, '<w:b/><w:color w:val="002E6D"/>', '<w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="0"/>') + st('Cell', 'Table text', 18, '', '<w:spacing w:before="40" w:after="40"/>') + st('Head', 'Table heading', 18, '<w:b/><w:color w:val="FFFFFF"/>', '<w:keepNext/><w:spacing w:before="50" w:after="50"/>') +
    st('Bullet', 'List Bullet', 21, '', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:spacing w:after="60"/>') + st('Footer', 'footer', 16, '<w:color w:val="5A6472"/>') +
    `<w:style w:type="table" w:styleId="Grid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="C5CCD8"/>`).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
  const ns = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"`, fld = f => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${f} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
  const wm = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
  return zip([
    ['[Content_Types].xml', XML + `<Types xmlns="${PKG}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${wm}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${wm}styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${wm}numbering+xml"/><Override PartName="/word/footer1.xml" ContentType="${wm}footer+xml"/></Types>`],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'word/document.xml']])],
    ['word/_rels/document.xml.rels', rels([['rId1', 'styles', 'styles.xml'], ['rId2', 'numbering', 'numbering.xml'], ['rId3', 'footer', 'footer1.xml']])],
    ['word/styles.xml', styles],
    ['word/numbering.xml', XML + `<w:numbering ${ns}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="260"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`],
    ['word/footer1.xml', XML + `<w:ftr ${ns}><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr>${run(doc.foot + '   |   Page ')}${fld('PAGE')}${run(' of ')}${fld('NUMPAGES')}</w:p></w:ftr>`],
    ['word/document.xml', XML + `<w:document ${ns}><w:body>${para(doc.title, 'Title')}${para(doc.sub, 'Subtitle')}${body}<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`],
  ]);
}

const colName = i => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26);
/** Workbook from sheets {name, heads:[{l,t}], rows:[[..]]}. Each sheet is an Excel table, ready for a SharePoint list import. */
function xlsx(sheets) {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', sm = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const serial = s => Math.round((Date.UTC(...ymd(s)) - Date.UTC(1899, 11, 30)) / 864e5);
  const files = [], ct = [], wr = [];
  sheets.forEach((s, x) => {
    const n = x + 1, rows = s.rows.length ? s.rows : [s.heads.map(() => '')], ref = `A1:${colName(s.heads.length - 1)}${rows.length + 1}`;
    const str = (at, v, st) => `<c r="${at}" t="inlineStr" s="${st}"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
    const cell = (v, h, at) => v === '' || v == null ? `<c r="${at}" s="4"/>` : h.t === 'date' && isDate(v) ? `<c r="${at}" s="2"><v>${serial(v)}</v></c>` : ['num', 'pct', 'money'].includes(h.t) && isFinite(v) ? `<c r="${at}" s="${h.t === 'money' ? 3 : 0}"><v>${+v}</v></c>` : str(at, v, 4);
    const wide = s.heads.map((h, i) => Math.min(48, Math.max(h.l.length + 5, 12, ...rows.map(r => Math.min(48, String(r[i] ?? '').length + 2)))));
    files.push([`xl/worksheets/sheet${n}.xml`, XML + `<worksheet xmlns="${main}" xmlns:r="${REL}"><sheetViews><sheetView workbookViewId="0"${x ? '' : ' tabSelected="1"'}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${wide.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${s.heads.map((h, i) => str(colName(i) + 1, h.l, 1)).join('')}</row>${rows.map((r, j) => `<row r="${j + 2}">${r.map((v, i) => cell(v, s.heads[i], colName(i) + (j + 2))).join('')}</row>`).join('')}</sheetData><tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>`],
      [`xl/worksheets/_rels/sheet${n}.xml.rels`, rels([['rId1', 'table', `../tables/table${n}.xml`]])],
      [`xl/tables/table${n}.xml`, XML + `<table xmlns="${main}" id="${n}" name="${s.name.replace(/\W/g, '')}Table" displayName="${s.name.replace(/\W/g, '')}Table" ref="${ref}"><autoFilter ref="${ref}"/><tableColumns count="${s.heads.length}">${s.heads.map((h, i) => `<tableColumn id="${i + 1}" name="${xml(h.l)}"/>`).join('')}</tableColumns><tableStyleInfo name="TableStyleLight1" showRowStripes="1"/></table>`]);
    ct.push(`<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${sm}worksheet+xml"/><Override PartName="/xl/tables/table${n}.xml" ContentType="${sm}table+xml"/>`); wr.push([`rId${n}`, 'worksheet', `worksheets/sheet${n}.xml`]);
  });
  const fill = c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`, xf = (f, o) => `<xf numFmtId="${f}" borderId="0" xfId="0" ${o}`;
  const styles = XML + `<styleSheet xmlns="${main}"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;£&quot;#,##0;[Red]-&quot;£&quot;#,##0"/></numFmts><fonts count="2"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('002E6D')}</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">${xf(0, 'fontId="0" fillId="0"/>')}${xf(0, 'fontId="1" fillId="2" applyFont="1" applyFill="1"/>')}${xf(164, 'fontId="0" fillId="0" applyNumberFormat="1"/>')}${xf(165, 'fontId="0" fillId="0" applyNumberFormat="1"/>')}${xf(0, 'fontId="0" fillId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  return zip([
    ['[Content_Types].xml', XML + `<Types xmlns="${PKG}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${sm}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${sm}styles+xml"/>${ct.join('')}</Types>`],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', XML + `<workbook xmlns="${main}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', rels([...wr, [`rId${sheets.length + 1}`, 'styles', 'styles.xml']])], ['xl/styles.xml', styles], ...files]);
}

function projectSheets(p, data) {
  return [{ name: 'Project', heads: [{ l: 'Field' }, { l: 'Value' }], rows: [['Project ID', p.id], ['Name', p.name], ['Status', p.status], ['Objective', p.objective], ['Business area', p.area], ['Sponsor', p.sponsor], ['Project manager', p.pm], ['Type', p.type], ['Delivery approach', p.approach], ['Governance tier', p.tier], ['Classification', p.classification], ['Start', fmtDate(p.start)], ['Target finish', fmtDate(p.target)], ['Approved by', p.approvedBy], ['Approved on', fmtDate(p.approvedOn)]] },
    ...REGISTERS.filter(r => p.on[r.k] !== false).map(r => ({ name: r.label, heads: [{ l: 'Reference' }, ...r.cols], rows: rowsOf(data, r.k).map(x => [x.id, ...r.cols.map(c => x[c.k])]) }))];
}

/** Calendar of open milestones, gates and decisions as all-day entries. */
function ics(p, data, stamp) {
  const e = s => String(s).replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n'), fold = l => { let out = '', n = 0; for (const ch of l) { const b = utf8(ch).length; if (n + b > 73) { out += '\r\n '; n = 1; } out += ch; n += b; } return out; };
  const ev = (r, d, s) => ['BEGIN:VEVENT', `UID:${p.id}-${r.id}@project-control-centre`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(d, 1).replace(/-/g, '')}`, `SUMMARY:${e(s)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT'];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Project Control Centre//EN', ...rowsOf(data, 'plan').filter(r => isPoint(r) && !isDone('plan', r)).flatMap(r => ev(r, r.end, `${p.name}: ${r.title}`)), ...rowsOf(data, 'decisions').filter(r => !isDone('decisions', r) && r.due).flatMap(r => ev(r, r.due, `${p.name}: decision due, ${r.title}`)), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
