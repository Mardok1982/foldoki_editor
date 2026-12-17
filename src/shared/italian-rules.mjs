// Regole aggiuntive per gli errori italiani che LanguageTool (versione gratuita) spesso non vede:
// o/ho, a/ha, ai/hai, anno/hanno, e/è, po'/pò, qual è…
// Restituisce segnalazioni nello stesso formato di LanguageTool: { offset, length, message, replacements }.

const L = '[\\p{L}]';
const NB = `(?<!${L}|')`;        // inizio parola
const NA = `(?!${L})`;           // fine parola

// participi passati frequenti: dopo "a", "ai", "anno" sono quasi sempre errori (ha, hai, hanno)
const PARTICIPI = [
  'fatto', 'detto', 'visto', 'avuto', 'preso', 'messo', 'dato', 'chiesto', 'scritto', 'letto', 'capito', 'deciso',
  'voluto', 'potuto', 'dovuto', 'sentito', 'trovato', 'mangiato', 'bevuto', 'parlato', 'pensato', 'lavorato', 'finito',
  'perso', 'vinto', 'aperto', 'chiuso', 'risposto', 'spiegato', 'raccontato', 'ricevuto', 'mandato', 'comprato',
  'cominciato', 'iniziato', 'lasciato', 'portato', 'provato', 'chiamato', 'conosciuto', 'creduto', 'dimenticato',
  'incontrato', 'imparato', 'insegnato', 'pagato', 'perduto', 'promesso', 'pubblicato', 'scelto', 'scoperto',
  'sofferto', 'speso', 'studiato', 'superato', 'telefonato', 'tradotto', 'usato', 'venduto', 'vissuto', 'ottenuto',
  'offerto', 'ricordato', 'domandato', 'giocato', 'aspettato', 'ascoltato', 'guardato', 'cercato', 'amato', 'odiato',
  'rotto', 'spento', 'acceso', 'riso', 'pianto', 'corso', 'camminato', 'dormito', 'viaggiato', 'nuotato', 'vissuto',
];
// "avere" + nome: ho fame, ha ragione, hanno paura…
const NOMI_AVERE = ['fame', 'sete', 'sonno', 'paura', 'freddo', 'caldo', 'fretta', 'bisogno', 'voglia', 'ragione', 'torto', 'mal di', 'la febbre', 'l\'impressione'];

// parole che possono precedere "ho/ha/hai/hanno" (pronomi, negazione, pronomi atoni)
const PRIMA = "(?:non|io|tu|lui|lei|noi|voi|loro|ce l'|me l'|te l'|se l'|gliel'|l'|lo|la|li|le|ne|ci|mi|ti|gli|si|vi|chi|che|ieri|oggi|già|appena|anche|ancora|finalmente|sempre|mai|davvero|solo|spesso|stamattina|stanotte|stasera|poi|ormai|forse)";

const P = PARTICIPI.join('|');
// con un pronome davanti ("l'ho fatta", "li ho visti") il participio può essere anche femminile o plurale
const P_ALL = [...new Set(PARTICIPI.flatMap((p) => [p, p.slice(0, -1) + 'a', p.slice(0, -1) + 'i', p.slice(0, -1) + 'e']))].join('|');
const N = NOMI_AVERE.join('|');

const RULES = [
  // ---- ho
  { re: new RegExp(`${NB}${PRIMA}\\s*(o)\\s+(?:${P_ALL}|${N}|\\d+\\s+anni)${NA}`, 'giu'), to: 'ho', msg: '«o» è la congiunzione; per il verbo avere si scrive «ho».' },
  { re: new RegExp(`(?:^|[.!?…]\\s+)(O)\\s+(?:${P}|${N}|\\d+\\s+anni)${NA}`, 'gu'), to: 'Ho', msg: 'A inizio frase qui serve il verbo avere: «Ho».' },
  { re: new RegExp(`${NB}(o)\\s+(?:${N}|\\d+\\s+anni)${NA}`, 'giu'), to: 'ho', msg: 'Verbo avere: «ho» (ho fame, ho ragione, ho vent\'anni).' },
  // ---- ha
  { re: new RegExp(`${NB}(a)\\s+(?:${P})${NA}`, 'giu'), to: 'ha', msg: '«a» è la preposizione; per il verbo avere si scrive «ha».' },
  { re: new RegExp(`${NB}${PRIMA}\\s*(a)\\s+(?:${N})${NA}`, 'giu'), to: 'ha', msg: 'Verbo avere: «ha» (ha fame, ha ragione).' },
  // ---- hai
  { re: new RegExp(`${NB}(ai)\\s+(?:${P}|${N})${NA}`, 'giu'), to: 'hai', msg: '«ai» è la preposizione articolata; per il verbo avere si scrive «hai».' },
  { re: new RegExp(`${NB}(?:non|tu|ce l'|me l'|l'|lo|la|li|le|ne|ci|mi|gli|che)\\s*(ai)${NA}(?!\\s+(?:quali|cui|suoi|miei|tuoi|nostri|vostri|loro|primi|due|tre)${NA})`, 'giu'), to: 'hai', msg: 'Verbo avere: «hai».' },
  // ---- hanno
  { re: new RegExp(`(?<!(?:l'|un|ogni|quest'|quell'|nell'|dell'|all'|dall'|sull'|scorso|stesso|intero|primo|ultimo|nuovo|buon)\\s*)${NB}(anno)\\s+(?:${P}|${N})${NA}`, 'giu'), to: 'hanno', msg: '«anno» è il periodo di dodici mesi; per il verbo avere si scrive «hanno».' },
  // ---- è
  { re: new RegExp(`${NB}(?:non|che|chi|cosa|dove|come|quando|perché|questo|questa|quello|quella|ciò|tutto|ora|non lo|non mi|non ti|ci|lui|lei|esso|essa|tutto|nessuno|qualcuno|ognuno|quale|qual)\\s+(e)\\s+(?:stato|stata|stati|state|vero|vera|possibile|necessario|importante|chiaro|evidente|giusto|meglio|peggio|difficile|facile|bello|bella|tardi|presto|qui|qua|lì|là|così|già|sempre|mai|ancora|proprio|un|una|il|la|lo)${NA}`, 'giu'), to: 'è', msg: '«e» è la congiunzione; per il verbo essere si scrive «è».' },
  { re: new RegExp(`(?:^|[.!?…]\\s+)(E)\\s+(?:stato|stata|vero|possibile|necessario|importante|chiaro|evidente|giusto|meglio|difficile|facile|tardi|presto)${NA}`, 'gu'), to: 'È', msg: 'Verbo essere a inizio frase: «È» (con l\'accento, non «E\'»).' },
  { re: /(?<![\p{L}])(c'e|c’e|cè)(?![\p{L}])/giu, to: "c'è", msg: 'Si scrive «c\'è».' },
  { re: /(?<![\p{L}])(E'|E’)(?=\s)/gu, to: 'È', msg: 'La «È» maiuscola accentata si scrive «È», non «E\'».' },
  // ---- altri errori frequenti
  { re: /(?<![\p{L}])(pò)(?![\p{L}])/giu, to: "po'", msg: 'Si scrive «po\'» con l\'apostrofo (è un troncamento di «poco»).' },
  { re: /(?<![\p{L}])un\s+(po)(?![\p{L}'’])/giu, to: "po'", msg: 'Si scrive «un po\'» con l\'apostrofo.' },
  { re: /(?<![\p{L}])(qual'è|qual’è|qual'e)(?![\p{L}])/giu, to: 'qual è', msg: '«qual è» si scrive senza apostrofo (è un troncamento).' },
  { re: /(?<![\p{L}])(un'altro|un’altro)(?![\p{L}])/giu, to: 'un altro', msg: 'Al maschile si scrive «un altro», senza apostrofo.' },
  { re: /(?<![\p{L}])(sè stess[oaie])(?![\p{L}])/giu, fix: (m) => m.replace(/^sè/i, 'sé'), msg: 'Si scrive «sé stesso» con l\'accento acuto.' },
  { re: /(?<![\p{L}])(d'accordo|daccordo)(?![\p{L}])/giu, only: /^daccordo$/i, to: "d'accordo", msg: 'Si scrive «d\'accordo».' },
];

function keepCase(orig, rep) {
  if (orig[0] === orig[0].toUpperCase() && orig[0] !== orig[0].toLowerCase()) return rep[0].toUpperCase() + rep.slice(1);
  return rep;
}

export function checkItalian(text) {
  const out = [];
  const taken = new Set();
  for (const rule of RULES) {
    // flag "d": posizione esatta della parola sbagliata (gruppo 1)
    const re = new RegExp(rule.re.source, rule.re.flags.includes('d') ? rule.re.flags : rule.re.flags + 'd');
    let m;
    while ((m = re.exec(text))) {
      const [start, end] = m.indices[1];
      const word = text.slice(start, end);
      re.lastIndex = m.index + 1; // le parole vicine possono avere altri errori
      if (rule.only && !rule.only.test(word)) continue;
      if (taken.has(start)) continue;
      taken.add(start);
      const rep = rule.fix ? rule.fix(word) : keepCase(word, rule.to);
      out.push({ offset: start, length: word.length, message: rule.msg, replacements: [{ value: rep }], source: 'foldoki' });
    }
  }
  return out.sort((a, b) => a.offset - b.offset);
}
