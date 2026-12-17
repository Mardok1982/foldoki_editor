// Interpretazione dei comandi vocali (a regole, senza intelligenza artificiale).
// Un comando viene riconosciuto solo se occupa tutta la frase detta,
// tranne i comandi con contenuto ("nota …", "cerca in SBN …", "titolo …", "sostituisci … con …").
// Tutto il resto è testo da inserire.

const NUMBERS = { uno: 1, primo: 1, prima: 1, due: 2, secondo: 2, seconda: 2, tre: 3, terzo: 3, terza: 3,
  quattro: 4, quarto: 4, quarta: 4, cinque: 5, quinto: 5, quinta: 5, sei: 6, sesto: 6, sette: 7, settimo: 7,
  otto: 8, ottavo: 8, nove: 9, nono: 9, dieci: 10, decimo: 10 };

const toNumber = (w) => (/^\d+$/.test(w) ? parseInt(w, 10) : NUMBERS[w] ?? null);

// Frasi che Whisper "inventa" sul silenzio
const HALLUCINATIONS = [
  /sottotitoli (creati|e revisione|a cura)/i, /amara\.org/i, /grazie (a tutti )?per (la visione|l'ascolto|aver guardato)/i,
  /^\s*(grazie\.?|\.+|…)\s*$/i, /iscriviti al canale/i,
];

export function isHallucination(text) {
  return !text.trim() || HALLUCINATIONS.some((r) => r.test(text));
}

export const PUNCTUATION = {
  'punto e virgola': ';', 'punto interrogativo': '?', 'punto esclamativo': '!', 'due punti': ':',
  'punto': '.', 'virgola': ',', 'apri virgolette': '"', 'chiudi virgolette': '"',
  'apri parentesi': '(', 'chiudi parentesi': ')', 'trattino': ' – ', 'puntini di sospensione': '…', 'puntini': '…',
};

// normalizza per il confronto: minuscole, senza punteggiatura finale, spazi singoli
export function normalize(text) {
  return text.toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[.,;:!?…«»"]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// toglie dalla frase originale le prime n parole (mantiene maiuscole e punteggiatura del resto)
function afterWords(original, n) {
  const words = original.trim().split(/\s+/);
  return words.slice(n).join(' ').replace(/^[:,.\s]+/, '').trim();
}

// "autore calvino titolo lezioni americane" -> { autore, titolo }
export function parseSearch(q) {
  const keys = ['autore', 'titolo', 'editore', 'anno', 'soggetto', 'isbn'];
  const parts = q.split(/\s+/);
  const out = {};
  let cur = null;
  for (const w of parts) {
    if (keys.includes(w)) { cur = w; out[cur] = ''; continue; }
    if (!cur) { out.qualsiasi = ((out.qualsiasi || '') + ' ' + w).trim(); continue; }
    out[cur] = (out[cur] + ' ' + w).trim();
  }
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

export function parseCommand(original) {
  const t = normalize(original);
  let m;

  if (/^(a capo|vai a capo|nuovo paragrafo)$/.test(t)) return { type: 'newParagraph' };

  if ((m = t.match(/^(nuova nota|apri (una )?nota)$/))) return { type: 'openNote' };
  if (/^(chiudi (la )?nota|fine nota|torna al testo)$/.test(t)) return { type: 'closeNote' };
  if ((m = t.match(/^(?:cancella|elimina|togli) (?:la )?nota(?: (?:numero )?(\S+))?$/))) {
    if (!m[1] || ['questa', 'qui'].includes(m[1])) return { type: 'deleteNote', index: null };
    const n = toNumber(m[1]);
    if (n) return { type: 'deleteNote', index: n };
  }
  if ((m = t.match(/^sposta (?:la )?nota (?:numero )?(\S+)(?: qui)?$/))) {
    const n = toNumber(m[1]);
    if (n) return { type: 'moveNote', index: n };
  }
  if ((m = t.match(/^(?:vai alla|apri la|modifica la) nota (?:numero )?(\S+)$/))) {
    const n = toNumber(m[1]);
    if (n) return { type: 'goNote', index: n };
  }
  if (/^nota\s+\S/.test(t)) return { type: 'note', text: afterWords(original, 1) };

  if ((m = t.match(/^(cerca|cercami|trova)( in| nel| su| sul)? (sbn|catalogo|opac)( sbn)?\s+(.+)$/))) {
    return { type: 'sbnSearch', criteria: parseSearch(m[5]) };
  }
  if ((m = t.match(/^(inserisci|cita|usa|scegli)( il| la)?( risultato)? (\S+)( risultato)?(?: (?:a |alla |alle )?(?:pagina|pagine|p) (.+))?$/))) {
    const n = toNumber(m[4]);
    if (n) return { type: 'insertCitation', index: n, page: m[6] ? m[6].replace(/ (e|a|fino a) /g, '-').replace(/\s/g, '') : null };
  }

  if (/^cancella (l'|la )?ultima parola$/.test(t)) return { type: 'deleteLastWord' };
  if (/^cancella (l'|la )?ultima frase$/.test(t)) return { type: 'deleteLastSentence' };
  if (/^cancella (il |questo |l'ultimo )?paragrafo$/.test(t)) return { type: 'deleteParagraph' };
  if (/^annulla$/.test(t)) return { type: 'undo' };
  if (/^(ripristina|rifai)$/.test(t)) return { type: 'redo' };

  if ((m = original.trim().match(/^sostituisci\s+(.+?)\s+con\s+(.+?)[.!?]?$/i))) {
    return { type: 'replace', from: m[1].replace(/^["«]|["»]$/g, ''), to: m[2].replace(/^["«]|["»]$/g, '') };
  }

  if (/^(leggi|rileggi)( tutto| il testo| tutto il testo| dall'inizio)?$/.test(t)) return { type: 'read', what: 'all' };
  if (/^(leggi|rileggi) (il |questo |l'ultimo )?paragrafo$/.test(t)) return { type: 'read', what: 'paragraph' };
  if (/^(leggi|rileggi) (la )?selezione$/.test(t)) return { type: 'read', what: 'selection' };
  if (/^(stop|basta|ferma|fermati|silenzio|smetti)$/.test(t)) return { type: 'stop' };
  if ((m = t.match(/^(usa la )?voce (\S+)$/))) {
    const n = toNumber(m[2]);
    if (n >= 1 && n <= 3) return { type: 'voice', index: n - 1 };
  }

  if (/^(correggi|controlla)( il testo| tutto)?$/.test(t)) return { type: 'check' };
  if (/^(accetta|applica)( (la )?correzione| il suggerimento)?$/.test(t)) return { type: 'acceptCorrection' };
  if (/^(ignora|salta)( (la )?correzione)?$/.test(t)) return { type: 'ignoreCorrection' };

  if (/^titolo\s+\S/.test(t)) return { type: 'heading', level: 1, text: afterWords(original, 1).replace(/[.]$/, '') };
  if (/^sottotitolo\s+\S/.test(t)) return { type: 'heading', level: 2, text: afterWords(original, 1).replace(/[.]$/, '') };
  if ((m = t.match(/^stile (corpo|citazione|titolo uno|titolo 1|titolo due|titolo 2)$/))) {
    const map = { corpo: 'body', citazione: 'quote', 'titolo uno': 'h1', 'titolo 1': 'h1', 'titolo due': 'h2', 'titolo 2': 'h2' };
    return { type: 'style', style: map[m[1]] };
  }
  if (/^corsivo\s+\S/.test(t)) return { type: 'italic', text: afterWords(original, 1).replace(/[.]$/, '') };

  if (/^(salva|salva il (testo|documento))$/.test(t)) return { type: 'save' };
  if (/^esporta( per indesign)?$/.test(t)) return { type: 'export' };
  if (/^(invia|manda) a indesign$/.test(t)) return { type: 'pushIndesign' };
  if (/^(invia|manda|passa)( la bozza| il testo)? al (computer|mac|pc)$/.test(t)) return { type: 'sendToComputer' };
  if (/^(pulizia tipografica|sistema la tipografia)$/.test(t)) return { type: 'typography' };

  if (/^(mostra (le )?pagine|vista pagine|impagina(to)?|anteprima)$/.test(t)) return { type: 'view', view: 'pages' };
  if (/^(torna alla scrittura|vista scrittura|mostra il testo|scrittura)$/.test(t)) return { type: 'view', view: 'write' };

  if (PUNCTUATION[t] !== undefined) return { type: 'punctuation', char: PUNCTUATION[t] };

  return { type: 'text', text: original.trim() };
}

// Converte la punteggiatura detta a parole dentro il testo ("ciao virgola come stai punto interrogativo").
// Le parole che possono avere un senso normale ("punto", "due punti", "trattino") valgono come
// punteggiatura solo in fondo alla frase detta; le altre ovunque.
const ANYWHERE = ['punto e virgola', 'punto interrogativo', 'punto esclamativo', 'virgola', 'apri virgolette', 'chiudi virgolette',
  'apri parentesi', 'chiudi parentesi', 'puntini di sospensione'];
const AT_END = ['due punti', 'punto', 'puntini', 'trattino'];

export function applySpokenPunctuation(text) {
  let s = ' ' + text.trim() + ' ';
  for (const k of ANYWHERE) {
    s = s.replace(new RegExp(`[\\s,]+${k}(?=[\\s,.]|$)[\\s,.]*`, 'gi'), () => {
      const ch = PUNCTUATION[k];
      return ch === '(' || k === 'apri virgolette' ? ' ' + ch : ch + ' ';
    });
  }
  for (const k of AT_END) {
    s = s.replace(new RegExp(`[\\s,]+${k}[\\s.]*$`, 'i'), PUNCTUATION[k].trim() + ' ');
  }
  // maiuscola dopo il punto
  s = s.replace(/([.!?…]\s+)(\p{Ll})/gu, (_, a, c) => a + c.toUpperCase());
  return s.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
}

// "… punto e a capo" / "… a capo" in fondo a una frase dettata: testo + nuovo paragrafo
export function splitTrailingNewline(text) {
  const m = text.match(/^(.*?)[\s,]*(?:(punto) e )?a capo[.!]?\s*$/i);
  if (!m || !m[1].trim()) return { text, newParagraph: false };
  return { text: m[1].trim() + (m[2] ? '.' : ''), newParagraph: true };
}
