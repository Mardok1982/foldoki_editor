import { cleanText, cleanDocument } from '../src/shared/typography.mjs';
import { toIcml, toPlainText } from '../src/shared/icml.mjs';
import assert from 'node:assert';
import { writeFileSync } from 'node:fs';

const show = (s) => s.replace(/\u00a0/g, '⍽');
const cases = [
  ['Perchè l\'autore dice "basta" ...', 'Perché l’autore dice «basta»…'],
  ['E\' vero , come scrive a p. 12 - lo vedremo - nel 1920-1930', 'È vero, come scrive a p.⍽12 – lo vedremo – nel 1920–1930'],
  ['Lo dice I. Calvino ( vedi sopra ) al 10 %', 'Lo dice I.⍽Calvino (vedi sopra) al 10⍽%'],
];
for (const [inp, exp] of cases) {
  const out = show(cleanText(inp));
  console.log(inp, '\n  ->', out);
  assert.equal(out, exp);
}

const doc = {
  title: 'Capitolo primo',
  paragraphs: [
    { style: 'Titolo 1', runs: [{ text: 'Capitolo primo' }] },
    { style: 'Corpo', runs: [
      { text: 'Come osserva Calvino nelle ' }, { text: 'Lezioni americane', italic: true },
      { text: ' , la leggerezza è "una reazione al peso di vivere" ' },
      { note: { bid: 'IT\\ICCU\\RAV\\0123456', runs: [{ text: 'I. Calvino, ' }, { text: 'Lezioni americane', italic: true }, { text: ', Milano, Garzanti, 1988, p. 28.' }] } },
      { text: '. Fine & <prova>.' },
    ] },
  ],
};
const clean = cleanDocument(doc);
const icml = toIcml(clean);
writeFileSync('/tmp/prova.icml', icml);
console.log(toPlainText(clean));
assert.ok(icml.includes('<Footnote>') && icml.includes('<?ACE 4?>'));
console.log('OK');
