import { checkItalian } from '../src/shared/italian-rules.mjs';
import assert from 'node:assert';
const apply = (t) => {
  let out = t;
  for (const m of checkItalian(t).reverse()) out = out.slice(0, m.offset) + m.replacements[0].value + out.slice(m.offset + m.length);
  return out;
};
// [frase sbagliata, correzione attesa]
const wrong = [
  ['Io o fame.', 'Io ho fame.'],
  ['Non o capito la domanda.', 'Non ho capito la domanda.'],
  ['Ieri o mangiato troppo.', 'Ieri ho mangiato troppo.'],
  ["Ce l'o fatta!", "Ce l'ho fatta!"],
  ['O visto un film. O vent\'anni.', 'Ho visto un film. O vent\'anni.'],
  ['Io o 20 anni.', 'Io ho 20 anni.'],
  ['Marco a fatto un errore.', 'Marco ha fatto un errore.'],
  ['Lei non a ragione.', 'Lei non ha ragione.'],
  ['Tu ai visto Luca?', 'Tu hai visto Luca?'],
  ['Non ai capito.', 'Non hai capito.'],
  ['Loro anno detto di no.', 'Loro hanno detto di no.'],
  ['I ragazzi anno fame.', 'I ragazzi hanno fame.'],
  ['Non e vero.', 'Non è vero.'],
  ['Questo e stato un errore.', 'Questo è stato un errore.'],
  ["E' tardi. C'e tempo.", "È tardi. C'è tempo."],
  ['Ne voglio un pò.', "Ne voglio un po'."],
  ['Un po di pane.', "Un po' di pane."],
  ["Qual'è il problema?", 'Qual è il problema?'],
  ["Un'altro giorno.", 'Un altro giorno.'],
  ['Pensa a sè stesso.', 'Pensa a sé stesso.'],
  ['Lui e stato bravo.', 'Lui è stato bravo.'],
  ['Le o viste ieri.', 'Le ho viste ieri.'],
  ['Già o finito.', 'Già ho finito.'],
];
// frasi corrette che NON devono essere toccate
const right = [
  'Vuoi il tè o il caffè?', 'Giusto o sbagliato, è fatto.', 'Pubblico o privato.', 'Io o te, chi va?',
  'Vado a casa.', 'Penso a tutto io.', 'A detta di molti.', 'Ho dato i libri ai ragazzi.', "L'anno passato fu duro.",
  "L'anno scorso abbiamo detto di sì.", 'Ogni anno fatto bene conta.', 'Pane e vino.', 'Lui e lei.', 'Bianco o nero.', 'Uno o due.', 'Prima o poi.', 'Oggi o domani.',
  'Un po\' di tutto.', 'O tutto o niente.', 'Detto o scritto, vale.', 'Ho fame e sete.', 'Andiamo ai giardini.',
  'Parlo ai miei amici.', 'Torna ai suoi studi.', 'Capitolo e paragrafo.',
];
let fail = 0;
for (const [t, exp] of wrong) {
  const got = apply(t);
  const ok = got === exp;
  if (!ok) fail++;
  console.log(ok ? 'OK ' : 'NO ', t.padEnd(36), '->', got, ok ? '' : `   (atteso: ${exp})`);
}
for (const t of right) {
  const ms = checkItalian(t);
  if (ms.length) fail++;
  console.log(ms.length ? 'FALSO ALLARME' : 'OK ', t.padEnd(36), ms.length ? JSON.stringify(ms.map((m) => t.substr(m.offset, m.length) + '->' + m.replacements[0].value)) : '');
}
console.log(fail ? `${fail} problemi` : 'OK');
process.exit(fail ? 1 : 0);
