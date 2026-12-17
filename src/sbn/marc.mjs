// Parser ISO 2709 e mappatura UNIMARC / MARC21 in un oggetto bibliografico semplice.

const FT = 0x1e; // fine campo
const SF = 0x1f; // separatore sottocampo
const RT = 0x1d; // fine record

export function parseIso2709(buf) {
  const leader = buf.subarray(0, 24).toString('latin1');
  const base = parseInt(leader.slice(12, 17), 10);
  const fields = [];
  for (let i = 24; i < buf.length && buf[i] !== FT; i += 12) {
    const entry = buf.subarray(i, i + 12).toString('latin1');
    const tag = entry.slice(0, 3);
    const len = parseInt(entry.slice(3, 7), 10);
    const start = parseInt(entry.slice(7, 12), 10);
    let raw = buf.subarray(base + start, base + start + len);
    while (raw.length && (raw[raw.length - 1] === FT || raw[raw.length - 1] === RT)) raw = raw.subarray(0, raw.length - 1);
    if (/^00\d$/.test(tag)) {
      fields.push({ tag, value: raw.toString('utf8') });
    } else {
      const ind = raw.subarray(0, 2).toString('utf8');
      const subfields = [];
      let cur = null;
      let from = 2;
      for (let k = 2; k <= raw.length; k++) {
        if (k === raw.length || raw[k] === SF) {
          if (cur !== null) subfields.push([cur, raw.subarray(from, k).toString('utf8')]);
          if (k < raw.length) { cur = String.fromCharCode(raw[k + 1]); from = k + 2; k++; }
        }
      }
      fields.push({ tag, ind, subfields });
    }
  }
  return { leader, fields };
}

const sub = (f, code) => (f?.subfields || []).filter(([c]) => c === code).map(([, v]) => v);
const first = (f, code) => sub(f, code)[0] || '';
const fieldsOf = (rec, tag) => rec.fields.filter((f) => f.tag === tag);
const fieldOf = (rec, tag) => rec.fields.find((f) => f.tag === tag);

// Pulisce i marcatori di non ordinamento (asterischi SBN, caratteri NSB/NSE)
export function cleanTitle(s) {
  return s.replace(/[\u0088\u0089\u0098\u009c]/g, '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
}

const trimPunct = (s) => s.replace(/^[\s:;,./=]+|[\s:;,/=]+$/g, '').trim();

function personName(f) {
  let surname = first(f, 'a');
  let forename = first(f, 'b');
  if (!forename && surname.includes(',')) [surname, forename] = surname.split(/,\s*/, 2);
  return { surname: trimPunct(surname), forename: trimPunct(forename) };
}

export function mapUnimarc(rec) {
  const authors = [];
  for (const tag of ['700', '701']) for (const f of fieldsOf(rec, tag)) authors.push(personName(f));
  const editors = fieldsOf(rec, '702').map(personName);
  const corporate = [...fieldsOf(rec, '710'), ...fieldsOf(rec, '711')].map((f) => trimPunct(first(f, 'a')));
  const t = fieldOf(rec, '200');
  const pub = fieldOf(rec, '210') || fieldOf(rec, '214');
  const series = fieldOf(rec, '225');
  return {
    bid: (fieldOf(rec, '001')?.value || '').trim(),
    authors, editors, corporate,
    title: cleanTitle(trimPunct(sub(t, 'a').join('. '))),
    subtitle: cleanTitle(trimPunct(sub(t, 'e').join(' : '))),
    responsibility: trimPunct(sub(t, 'f').join(' ; ')),
    edition: trimPunct(first(fieldOf(rec, '205'), 'a')),
    place: trimPunct(first(pub, 'a')).replace(/^\[|\]$/g, ''),
    publisher: trimPunct(first(pub, 'c')),
    year: (first(pub, 'd').match(/\d{4}/) || [''])[0],
    pages: trimPunct(first(fieldOf(rec, '215'), 'a')),
    series: cleanTitle(trimPunct(first(series, 'a'))),
    seriesNumber: trimPunct(first(series, 'v')),
    isbn: trimPunct(first(fieldOf(rec, '010'), 'a')),
  };
}

export function mapMarc21(rec) {
  const authors = [];
  for (const tag of ['100', '700']) for (const f of fieldsOf(rec, tag)) {
    const [surname, forename = ''] = first(f, 'a').split(/,\s*/, 2);
    authors.push({ surname: trimPunct(surname), forename: trimPunct(forename) });
  }
  const t = fieldOf(rec, '245');
  const pub = fieldOf(rec, '264') || fieldOf(rec, '260');
  return {
    bid: (fieldOf(rec, '001')?.value || '').trim(),
    authors, editors: [], corporate: fieldsOf(rec, '110').map((f) => trimPunct(first(f, 'a'))),
    title: cleanTitle(trimPunct(first(t, 'a'))),
    subtitle: cleanTitle(trimPunct(first(t, 'b'))),
    responsibility: trimPunct(first(t, 'c')),
    edition: trimPunct(first(fieldOf(rec, '250'), 'a')),
    place: trimPunct(first(pub, 'a')).replace(/^\[|\]$/g, ''),
    publisher: trimPunct(first(pub, 'b')),
    year: (first(pub, 'c').match(/\d{4}/) || [''])[0],
    pages: trimPunct(first(fieldOf(rec, '300'), 'a')),
    series: trimPunct(first(fieldOf(rec, '490'), 'a')),
    seriesNumber: trimPunct(first(fieldOf(rec, '490'), 'v')),
    isbn: trimPunct(first(fieldOf(rec, '020'), 'a')),
  };
}

export function recordToBook({ syntax, data }) {
  const rec = parseIso2709(data);
  // OID MARC21 = 1.2.840.10003.5.10; tutto il resto lo trattiamo come UNIMARC (formato SBN)
  return syntax === '1.2.840.10003.5.10' ? mapMarc21(rec) : mapUnimarc(rec);
}
