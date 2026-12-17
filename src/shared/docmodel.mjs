// Modello del documento e operazioni di scrittura a voce, senza interfaccia:
// lo usa l'app per telefono (il programma per computer lavora direttamente sull'editor).
//
// doc = { title, paragraphs: [{ style: 'body'|'h1'|'h2'|'quote', runs: [{ text, italic } | { note: { runs, bid } }] }] }
// cur = { p: indice del paragrafo corrente, note: numero della nota aperta (1…) oppure null }
// Tutte le funzioni restituiscono un NUOVO documento (comodo per Annulla).

const clone = (x) => JSON.parse(JSON.stringify(x));
export const emptyDoc = (title = 'Nuova bozza') => ({ title, paragraphs: [{ style: 'body', runs: [] }] });

// ---------- Utilità ----------
export const plain = (runs) => runs.map((r) => (r.note ? '' : r.text)).join('');

export function mergeRuns(runs) {
  const out = [];
  for (const r of runs) {
    const last = out.at(-1);
    if (!r.note && !r.text) continue;
    if (last && !last.note && !r.note && !!last.italic === !!r.italic) last.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

// elenco delle note in ordine: { n, pi, ri, note }
export function notesOf(doc) {
  const list = [];
  doc.paragraphs.forEach((p, pi) => p.runs.forEach((r, ri) => { if (r.note) list.push({ n: list.length + 1, pi, ri, note: r.note }); }));
  return list;
}

// runs del punto in cui si scrive: paragrafo corrente o nota aperta
function target(doc, cur) {
  if (cur.note) {
    const n = notesOf(doc)[cur.note - 1];
    if (n) return n.note;
  }
  return doc.paragraphs[Math.min(cur.p, doc.paragraphs.length - 1)];
}

// ---------- Testo modificabile a mano: *corsivo* e [n] per le note ----------
export function toEditable(runs, firstNote = 1) {
  let n = firstNote;
  return runs.map((r) => (r.note ? `[${n++}]` : r.italic ? `*${r.text}*` : r.text)).join('');
}

// ricostruisce i run; `notesByNumber` = note originali per numero (per ritrovarle da [n]);
// "[+]" crea una nota nuova vuota
export function fromEditable(s, notesByNumber) {
  const runs = [];
  const re = /\[(\d+|\+)\]|\*([^*]*)\*/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) runs.push({ text: s.slice(last, m.index) });
    if (m[1] === '+') runs.push({ note: { runs: [], bid: null } });
    else if (m[1]) {
      const note = notesByNumber[+m[1]];
      if (note) runs.push({ note: clone(note) });
    } else if (m[2]) runs.push({ text: m[2], italic: true });
    last = re.lastIndex;
  }
  if (last < s.length) runs.push({ text: s.slice(last).replace(/\*/g, '') });
  return mergeRuns(runs);
}

function editRunsAsText(doc, cur, fn) {
  const d = clone(doc);
  const t = target(d, cur);
  const before = notesOf(d).filter((x) => x.pi < cur.p).length + 1;
  const numbers = {};
  let k = before;
  for (const r of t.runs) if (r.note) numbers[k++] = r.note;
  let s = toEditable(t.runs, before);
  s = fn(s);
  if ((s.match(/\*/g) || []).length % 2) s += '*';
  t.runs = fromEditable(s, numbers);
  return d;
}

// ---------- Scrittura ----------
export function insertText(doc, cur, text, { italic = false } = {}) {
  const d = clone(doc);
  const t = target(d, cur);
  const before = plain(t.runs);
  const prev = before.slice(-1) || (t.runs.at(-1)?.note ? 'x' : '');
  let s = text;
  if (prev && !/\s/.test(prev) && !/^[\s.,;:!?)»”…]/.test(s) && !/[(«“'’]/.test(prev)) s = ' ' + s;
  if (!before.trim() || /[.!?…]\s*$/.test(before)) s = s.replace(/^(\s*)(\p{Ll})/u, (_, sp, c) => sp + c.toUpperCase());
  if (italic && /^\s/.test(s)) { t.runs.push({ text: ' ' }); s = s.trimStart(); }
  t.runs.push({ text: s, italic });
  t.runs = mergeRuns(t.runs);
  return d;
}

export function insertPunctuation(doc, cur, ch) {
  const d = clone(doc);
  const t = target(d, cur);
  const last = t.runs.at(-1);
  if (ch === '(' || ch === '"') t.runs.push({ text: (plain(t.runs) && !/\s$/.test(plain(t.runs)) ? ' ' : '') + ch });
  else {
    if (last && !last.note) last.text = last.text.replace(/\s+$/, '');
    t.runs.push({ text: ch });
  }
  t.runs = mergeRuns(t.runs);
  return d;
}

export function newParagraph(doc, cur, style = null) {
  const d = clone(doc);
  const curStyle = d.paragraphs[cur.p]?.style || 'body';
  const p = { style: style || (curStyle.startsWith('h') ? 'body' : curStyle), runs: [] };
  d.paragraphs.splice(cur.p + 1, 0, p);
  return { doc: d, cur: { p: cur.p + 1, note: null } };
}

export function heading(doc, cur, text, level = 1) {
  let d = clone(doc), c = { ...cur, note: null };
  const style = level === 1 ? 'h1' : 'h2';
  if (plain(d.paragraphs[c.p].runs).trim() || d.paragraphs[c.p].runs.some((r) => r.note)) ({ doc: d, cur: c } = newParagraph(d, c, style));
  d.paragraphs[c.p].style = style;
  d.paragraphs[c.p].runs = [{ text }];
  return newParagraph(d, c, 'body');
}

export function setStyle(doc, cur, style) {
  const d = clone(doc);
  if (d.paragraphs[cur.p]) d.paragraphs[cur.p].style = style;
  return d;
}

// ---------- Note ----------
// aggiunge una nota alla fine del paragrafo corrente; restituisce anche il suo numero
export function addNote(doc, cur, runs = [], bid = null) {
  const d = clone(doc);
  const p = d.paragraphs[cur.p];
  const last = p.runs.at(-1);
  if (last && !last.note) last.text = last.text.replace(/\s+$/, '');
  p.runs.push({ note: { runs: mergeRuns(runs), bid } });
  const n = notesOf(d).filter((x) => x.pi < cur.p || (x.pi === cur.p)).length;
  return { doc: d, n };
}

export function deleteNote(doc, n) {
  const d = clone(doc);
  const x = notesOf(d)[n - 1];
  if (!x) return null;
  d.paragraphs[x.pi].runs.splice(x.ri, 1);
  d.paragraphs[x.pi].runs = mergeRuns(d.paragraphs[x.pi].runs);
  return d;
}

// sposta il richiamo della nota n alla fine del paragrafo corrente
export function moveNote(doc, cur, n) {
  const x = notesOf(doc)[n - 1];
  if (!x) return null;
  const d = deleteNote(doc, n);
  return addNote(d, cur, x.note.runs, x.note.bid).doc;
}

// note citate prima della fine del paragrafo corrente (per «Ibid.» / «cit.»)
export function citationContext(doc, cur) {
  const bids = notesOf(doc).filter((x) => x.pi <= cur.p).map((x) => x.note.bid || null);
  return { previousBid: bids.at(-1) || null, citedBids: new Set(bids.filter(Boolean)) };
}

// ---------- Cancellazioni e sostituzioni ----------
export function deleteLastWord(doc, cur) {
  return editRunsAsText(doc, cur, (s) => s.replace(/\s*[^\s]+[\s.,;:!?…]*$/, ''));
}

export function deleteLastSentence(doc, cur) {
  return editRunsAsText(doc, cur, (s) => s.replace(/(^|(?<=[.!?…](?:\[\d+\])?)(?!\[))[^.!?…]*[.!?…]?(?:\[\d+\])?\s*$/, ''));
}

export function deleteParagraph(doc, cur) {
  const d = clone(doc);
  if (d.paragraphs.length === 1) { d.paragraphs[0].runs = []; return { doc: d, cur: { p: 0, note: null } }; }
  d.paragraphs.splice(cur.p, 1);
  return { doc: d, cur: { p: Math.max(0, cur.p - 1), note: null } };
}

// sostituisce l'ultima occorrenza (dal paragrafo corrente all'indietro), maiuscole/minuscole ignorate
export function replaceLast(doc, cur, from, to) {
  const d = clone(doc);
  const needle = from.toLowerCase();
  const order = [...d.paragraphs.keys()].slice(0, cur.p + 1).reverse().concat([...d.paragraphs.keys()].slice(cur.p + 1).reverse());
  for (const pi of order) {
    const runs = d.paragraphs[pi].runs;
    for (let ri = runs.length - 1; ri >= 0; ri--) {
      const r = runs[ri];
      if (r.note) continue;
      const idx = r.text.toLowerCase().lastIndexOf(needle);
      if (idx >= 0) { r.text = r.text.slice(0, idx) + to + r.text.slice(idx + from.length); return d; }
    }
  }
  return null;
}

// sostituisce un tratto del testo semplice di un elenco di run (per le correzioni); true se riuscito
export function replaceInRuns(runs, start, len, rep) {
  let pos = 0;
  for (const r of runs) {
    if (r.note) continue;
    const end = pos + r.text.length;
    if (start >= pos && start + len <= end) {
      r.text = r.text.slice(0, start - pos) + rep + r.text.slice(start - pos + len);
      return true;
    }
    pos = end;
  }
  return false;
}

// nel paragrafo pi (o nella nota numero `note`, se indicata)
export function replaceRange(doc, pi, start, len, rep, note = null) {
  const d = clone(doc);
  const runs = note ? notesOf(d)[note - 1]?.note.runs : d.paragraphs[pi]?.runs;
  return runs && replaceInRuns(runs, start, len, rep) ? d : null;
}

// ---------- Esecuzione di un comando vocale ----------
// Restituisce { doc, cur, say?, info? }; i comandi che non toccano il documento (rileggi, cerca…)
// li gestisce l'app.
export function applyCommand(doc, cur, cmd, opts = {}) {
  let d = doc, c = cur, r;
  switch (cmd.type) {
    case 'text': d = insertText(doc, cur, cmd.text); break;
    case 'italic': d = insertText(doc, cur, cmd.text, { italic: true }); break;
    case 'punctuation': d = insertPunctuation(doc, cur, cmd.char); break;
    case 'newParagraph': if (cur.note) return { doc, cur, info: 'Sei dentro una nota: di\' «chiudi nota» per tornare al testo' }; ({ doc: d, cur: c } = newParagraph(doc, cur)); break;
    case 'heading': ({ doc: d, cur: c } = heading(doc, cur, cmd.text, cmd.level)); break;
    case 'style': d = setStyle(doc, cur, cmd.style); break;
    case 'note': ({ doc: d } = addNote(doc, { ...cur, note: null }, [{ text: cmd.text }])); c = { ...cur, note: null }; break;
    case 'openNote': ({ doc: d, n: r } = addNote(doc, { ...cur, note: null }, [])); c = { ...cur, note: r }; break;
    case 'closeNote': c = { ...cur, note: null }; break;
    case 'goNote': if (!notesOf(doc)[cmd.index - 1]) return { doc, cur, info: `Non c'è la nota ${cmd.index}` }; c = { ...cur, note: cmd.index }; break;
    case 'deleteNote': {
      const n = cmd.index || cur.note;
      r = n && deleteNote(doc, n);
      if (!r) return { doc, cur, info: n ? `Non c'è la nota ${n}` : 'Di\' il numero: «cancella la nota 3»' };
      d = r; c = { ...cur, note: null };
      break;
    }
    case 'moveNote': r = moveNote(doc, { ...cur, note: null }, cmd.index); if (!r) return { doc, cur, info: `Non c'è la nota ${cmd.index}` }; d = r; break;
    case 'deleteLastWord': d = deleteLastWord(doc, cur); break;
    case 'deleteLastSentence': d = deleteLastSentence(doc, cur); break;
    case 'deleteParagraph': ({ doc: d, cur: c } = deleteParagraph(doc, cur)); break;
    case 'replace': r = replaceLast(doc, cur, cmd.from, cmd.to); if (!r) return { doc, cur, info: `«${cmd.from}» non trovato` }; d = r; break;
    default: return null; // non è un comando di scrittura
  }
  return { doc: d, cur: c };
}
