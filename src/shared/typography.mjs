// Pulizia tipografica italiana per testi destinati a InDesign.
// Lavora sul modello del documento: paragrafi -> run di testo e note.

export const DEFAULT_TYPO = {
  quotes: 'caporali',     // 'caporali' « » | 'alte' “ ”
  dash: true,             // " - " -> " – "
  ellipsis: true,         // ... -> …
  apostrophe: true,       // ' -> ’
  nbsp: true,             // spazi non separabili (p. 12, 10 %, I. Calvino)
  accents: true,          // perchè -> perché, E' -> È
};

const NBSP = '\u00a0';
const ACCENT_FIXES = [
  ['perchè', 'perché'], ['poichè', 'poiché'], ['benchè', 'benché'], ['affinchè', 'affinché'],
  ['finchè', 'finché'], ['giacchè', 'giacché'], ['purchè', 'purché'], ['sicchè', 'sicché'],
  ['nè', 'né'], ['sè', 'sé'], ['ventitrè', 'ventitré'], ['trentatrè', 'trentatré'],
];

// prev = ultimo carattere del run precedente nello stesso paragrafo
export function cleanText(text, opts = DEFAULT_TYPO, prev = '') {
  const o = { ...DEFAULT_TYPO, ...opts };
  let s = text.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ');
  s = s.replace(/ +([,;:.!?)\]»”])/g, '$1');
  s = s.replace(/([(\[«“]) +/g, '$1');
  if (o.ellipsis) s = s.replace(/\.{3}/g, '…');
  if (o.dash) s = s.replace(/ -{1,2} /g, ' – ').replace(/(\d)-(\d)/g, '$1–$2');
  if (o.accents) {
    s = s.replace(/\bE'(?=\s|$)/g, 'È').replace(/\bE` /g, 'È ');
    for (const [a, b] of ACCENT_FIXES) {
      s = s.replace(new RegExp(`(^|[^\\p{L}])${a}(?![\\p{L}])`, 'gu'), `$1${b}`);
      const A = a[0].toUpperCase() + a.slice(1), B = b[0].toUpperCase() + b.slice(1);
      s = s.replace(new RegExp(`(^|[^\\p{L}])${A}(?![\\p{L}])`, 'gu'), `$1${B}`);
    }
  }
  if (o.apostrophe) s = s.replace(/'/g, '’');
  // virgolette doppie dritte -> tipografiche, decise dal carattere precedente
  const [open, close] = o.quotes === 'alte' ? ['“', '”'] : ['«', '»'];
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') {
      const before = i > 0 ? s[i - 1] : prev;
      out += !before || /[\s(\[{\u2014\u2013]/.test(before) ? open : close;
    } else out += ch;
  }
  s = out;
  if (o.nbsp) {
    s = s.replace(/\b(p|pp|vol|voll|n|nn|cap|capp|art|artt|fig|figg|tav|tavv|t|tt|cc|c|par)\. (?=\d)/g, `$1.${NBSP}`);
    s = s.replace(/(\d) (%|€)/g, `$1${NBSP}$2`).replace(/€ (?=\d)/g, `€${NBSP}`);
    s = s.replace(/\b([A-ZÀ-Ý]\.) (?=[A-ZÀ-Ý][a-zà-ÿ])/g, `$1${NBSP}`);
    s = s.replace(/« /g, `«${NBSP}`).replace(/ »/g, `${NBSP}»`);
  }
  return s;
}

function cleanRuns(runs, opts) {
  let prev = '';
  const out = [];
  for (const r of runs) {
    if (r.note) {
      // nessuno spazio prima del richiamo di nota
      const last = out.at(-1);
      if (last && !last.note) last.text = last.text.replace(/\s+$/, '');
      out.push({ ...r, note: { ...r.note, runs: cleanRuns(r.note.runs, opts) } });
      continue;
    }
    const text = cleanText(r.text, opts, prev);
    if (text) out.push({ ...r, text });
    prev = text.slice(-1) || prev;
  }
  // niente spazi in testa e in coda al paragrafo
  const firstText = out.find((r) => !r.note);
  if (firstText) firstText.text = firstText.text.replace(/^\s+/, '');
  const lastText = [...out].reverse().find((r) => !r.note);
  if (lastText) lastText.text = lastText.text.replace(/\s+$/, '');
  return out.filter((r) => r.note || r.text);
}

export function cleanDocument(doc, opts = DEFAULT_TYPO) {
  return {
    ...doc,
    paragraphs: doc.paragraphs
      .map((p) => ({ ...p, runs: cleanRuns(p.runs, opts) }))
      .filter((p) => p.runs.length),
  };
}
