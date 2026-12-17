// Connettore HTTP/JSON di OPAC SBN (lo stesso servizio usato dall'app ufficiale "OPAC SBN").
// Non è documentato da ICCU: se cambia, l'editor torna automaticamente a Z39.50.

import { stripDiacritics } from './z3950.mjs';

const BASE = (typeof process !== 'undefined' && process.env.EV_SBN_JSON_BASE) || 'https://opac.sbn.it/opacmobilegw';

const clean = (s) => String(s || '').replace(/[\u0088\u0089\u0098\u009c*]/g, '').replace(/\s+/g, ' ').trim();
const trimPunct = (s) => clean(s).replace(/^[\s:;,./=]+|[\s:;,/=.]+$/g, '').trim();

function splitName(s) {
  const [surname, forename = ''] = clean(s).split(/\s*,\s*/, 2);
  return { surname: trimPunct(surname), forename: trimPunct(forename) };
}

// "Mario Rossi e Anna Bianchi" -> [{ surname: 'Rossi', forename: 'Mario' }, ...]
function namesFromText(s) {
  return s.split(/\s*(?:,| e | ed )\s*/).map((n) => n.trim()).filter(Boolean).map((n) => {
    const parts = n.split(/\s+/);
    return { surname: parts.at(-1), forename: parts.slice(0, -1).join(' ') };
  });
}

// "Lezioni americane : sei proposte per il prossimo millennio / Italo Calvino ; a cura di ..."
export function parseTitle(t) {
  const [main, ...resp] = clean(t).split(' / ');
  const [title, ...sub] = main.split(/\s+:\s+/);
  return { title: trimPunct(title.split(' = ')[0]), subtitle: trimPunct(sub.join(' : ')), responsibility: trimPunct(resp.join(' / ')) };
}

// "Milano : Corriere della Sera : Club alpino italiano, 2014" / "Torino : Einaudi, stampa 1988"
export function parsePublication(p) {
  const s = clean(p);
  const year = (s.match(/(\d{4})(?!.*\d{4})/) || [''])[0];
  const withoutYear = s.replace(/,?\s*(?:stampa|cop\.|c|ca\.)?\s*\[?\d{4}\]?.*$/, '');
  const parts = withoutYear.split(/\s+:\s+/);
  const place = trimPunct((parts[0] || '').split(/\s+;\s+/)[0]).replace(/^\[|\]$/g, '');
  const publisher = trimPunct((parts[1] || '').split(/\s+;\s+/)[0]);
  return { place: /^s\.\s?l\.?$/i.test(place) ? '' : place, publisher, year };
}

export function mapRecord(r) {
  const t = parseTitle(r.titolo);
  const pub = parsePublication(r.pubblicazione);
  const [series = '', seriesNumber = ''] = clean(r.collezione).split(/\s*;\s*/);
  const authors = r.autorePrincipale ? [splitName(r.autorePrincipale)] : [];
  const cura = t.responsibility.match(/a cura di ([^;]+)/i);
  return {
    bid: r.codiceIdentificativo || '',
    authors,
    editors: cura ? namesFromText(cura[1].replace(/\[|\]/g, '')) : [],
    corporate: [],
    title: t.title,
    subtitle: t.subtitle,
    responsibility: t.responsibility,
    edition: '',
    place: pub.place,
    publisher: pub.publisher,
    year: pub.year,
    pages: clean(String(r.descrizioneFisica || '').split(';')[0]),
    series: trimPunct(series),
    seriesNumber: trimPunct(seriesNumber),
    isbn: trimPunct(r.isbn),
  };
}

async function getJson(url, timeout) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`OPAC SBN ha risposto ${res.status}`);
    return await res.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('OPAC SBN non risponde');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchJson(criteria, { max = 10, timeout = 15000 } = {}) {
  const any = stripDiacritics(['autore', 'titolo', 'qualsiasi', 'editore', 'anno', 'soggetto', 'isbn']
    .map((k) => criteria[k]).filter(Boolean).join(' ')).replace(/\s+/g, ' ').trim();
  if (!any) throw new Error('Ricerca vuota');
  const url = `${BASE}/search.json?any=${encodeURIComponent(any)}&type=0&start=0&rows=${max}`;
  const data = await getJson(url, timeout);
  const brief = data.briefRecords || [];
  // scheda completa per collana, descrizione fisica ecc.; se manca si usa la scheda breve
  const books = await Promise.all(brief.map(async (b) => {
    try {
      const full = await getJson(`${BASE}/full.json?bid=${encodeURIComponent(b.codiceIdentificativo)}`, timeout);
      return mapRecord({ ...b, ...full, isbn: full.isbn || b.isbn });
    } catch {
      return mapRecord(b);
    }
  }));
  return { total: data.numFound ?? books.length, books };
}
