// Da righe di testo (PDF o riconoscimento ottico) a paragrafi puliti:
// unisce le righe dello stesso paragrafo, ricompone le parole spezzate a fine riga ("propo-\nsta"),
// toglie i numeri di pagina isolati. Una riga vuota ('') indica un nuovo paragrafo sicuro.

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export function linesToParagraphs(lines) {
  const clean = lines.map((l) => (l == null ? '' : String(l).replace(/\s+/g, ' ').trim()));
  const meaningful = clean.filter((l) => l && !/^[-–—\s]*\d{1,4}[-–—\s]*$/.test(l));
  const med = median(meaningful.map((l) => l.length));
  const paras = [];
  let cur = '';
  const flush = () => { if (cur.trim()) paras.push(tidy(cur)); cur = ''; };

  for (const line of clean) {
    if (!line) { flush(); continue; }
    if (/^[-–—\s]*\d{1,4}[-–—\s]*$/.test(line)) continue;          // numero di pagina
    if (!cur) cur = line;
    else if (/\p{L}[-‐]$/u.test(cur) && /^\p{Ll}/u.test(line)) cur = cur.replace(/[-‐]$/, '') + line;  // parola spezzata
    else cur += ' ' + line;
    // riga corta che chiude una frase: fine del paragrafo
    if (med && line.length < med * 0.75 && /[.!?…:»"”)]$/.test(line)) flush();
  }
  flush();
  return paras;
}

// Blocchi del riconoscimento ottico (Android: un blocco ≈ un paragrafo, con a capo interni;
// iPhone: una riga per elemento)
export function ocrToParagraphs(texts, { blocksAreParagraphs = false } = {}) {
  const lines = [];
  for (const t of texts) {
    lines.push(...String(t).split(/\r?\n/));
    if (blocksAreParagraphs) lines.push('');
  }
  return linesToParagraphs(lines);
}

function tidy(s) {
  return s
    .replace(/\s+([,.;:!?)»”])/g, '$1')
    .replace(/([(«“])\s+/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
