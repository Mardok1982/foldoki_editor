// Formattazione delle citazioni secondo le norme redazionali (configurabili).
// Il risultato è un elenco di "run" { text, italic } così il corsivo arriva fino a InDesign.

export const DEFAULT_CITATION = {
  template: '{autori}, *{titolo}*, {curatela}, {luogo}, {editore}, {anno}',
  shortTemplate: '{cognomi}, *{titolo_breve}* cit.',
  authorStyle: 'iniziale', // 'iniziale' (I. Calvino) | 'esteso' (Italo Calvino) | 'maiuscoletto' (CALVINO, Italo)
  repeated: 'ibid',        // 'ibid' | 'ivi' | 'nessuna'
  ibidText: 'Ibid.',
  iviText: 'Ivi',
  pageText: 'p.',
  pagesText: 'pp.',
};

function formatPerson(p, style) {
  const fn = p.forename || '';
  if (style === 'esteso') return [fn, p.surname].filter(Boolean).join(' ');
  if (style === 'maiuscoletto') return [p.surname.toUpperCase(), fn].filter(Boolean).join(', ');
  const initials = fn.split(/[\s-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + '.').join(' ');
  return [initials, p.surname].filter(Boolean).join(' ');
}

const joinNames = (names) => names.length <= 1 ? (names[0] || '') : names.slice(0, -1).join(', ') + ' e ' + names.at(-1);

const capitalize = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;

function shortTitle(t) {
  const words = t.split(/\s+/);
  return words.length <= 4 ? t : words.slice(0, 3).join(' ');
}

export function tokensFor(book, cfg) {
  const style = cfg.authorStyle;
  const authors = book.authors.length ? book.authors.map((a) => formatPerson(a, style)) : book.corporate;
  return {
    autori: joinNames(authors.slice(0, 3)) + (authors.length > 3 ? ' et al.' : ''),
    cognomi: joinNames((book.authors.length ? book.authors.map((a) => a.surname) : book.corporate).slice(0, 2)),
    titolo: [book.title, capitalize(book.subtitle)].filter(Boolean).join('. '),
    titolo_breve: shortTitle(book.title),
    curatela: book.editors.length ? 'a cura di ' + joinNames(book.editors.map((e) => formatPerson(e, style))) : '',
    edizione: book.edition,
    luogo: book.place,
    editore: book.publisher,
    anno: book.year,
    collana: book.series ? `(${book.series}${book.seriesNumber ? ', ' + book.seriesNumber : ''})` : '',
    pagine: book.pages,
    isbn: book.isbn,
  };
}

// Divide "testo *corsivo* testo" in run
function toRuns(s) {
  const runs = [];
  s.split(/(\*[^*]*\*)/).forEach((part) => {
    if (!part) return;
    if (part.startsWith('*') && part.endsWith('*') && part.length > 1) runs.push({ text: part.slice(1, -1), italic: true });
    else runs.push({ text: part, italic: false });
  });
  return runs;
}

export function renderTemplate(template, tokens) {
  const segments = template.split(/\s*,\s*/).map((seg) => {
    const names = [...seg.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    if (names.length && names.every((n) => !tokens[n])) return null;
    return seg.replace(/\{(\w+)\}/g, (_, n) => tokens[n] || '').replace(/\*\s*\*/g, '');
  }).filter((s) => s && s.replace(/\*/g, '').trim());
  return segments.join(', ');
}

// Formatta una citazione. `context` = { previousBid, citedBids:Set, page }
export function formatCitation(book, cfg = DEFAULT_CITATION, context = {}) {
  const c = { ...DEFAULT_CITATION, ...cfg };
  const tokens = tokensFor(book, c);
  const pageSuffix = context.page
    ? `, ${/[-–]/.test(context.page) ? c.pagesText : c.pageText}\u00a0${String(context.page).replace('-', '–')}` : '';
  let text;
  if (c.repeated !== 'nessuna' && context.previousBid && context.previousBid === book.bid) {
    text = (c.repeated === 'ivi' ? c.iviText : c.ibidText) + pageSuffix;
  } else if (c.repeated !== 'nessuna' && context.citedBids?.has(book.bid)) {
    text = renderTemplate(c.shortTemplate, tokens) + pageSuffix;
  } else {
    text = renderTemplate(c.template, tokens) + pageSuffix;
  }
  text = text.trim();
  if (!/[.!?]$/.test(text.replace(/\*$/, ''))) text += '.';
  return { runs: toRuns(text), bid: book.bid };
}

// Testo semplice di riepilogo per la lista risultati
export function describe(book) {
  const t = tokensFor(book, { ...DEFAULT_CITATION, authorStyle: 'esteso' });
  return [t.autori, t.titolo, [t.luogo, t.editore, t.anno].filter(Boolean).join(', ')].filter(Boolean).join(' — ');
}
