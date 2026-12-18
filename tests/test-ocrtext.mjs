import { linesToParagraphs, ocrToParagraphs } from '../src/shared/ocrtext.mjs';
import assert from 'node:assert';
const lines = [
  'Nella vita ci sono cose che non si possono dire se non con leggerez-',
  'za, perché il peso delle parole rischia di schiacciare ciò che esse vor-',
  'rebbero sollevare.',
  'La leggerezza non è superficialità, ma planare sulle cose dall’alto, non',
  'avere macigni sul cuore , come scrive l’autore.',
  '12',
  'Un nuovo capitolo comincia qui, dopo una riga vuota che lo separa da',
  'quello precedente.',
];
const p = linesToParagraphs(lines);
p.forEach((x, i) => console.log(i + 1, x));
assert.equal(p.length, 3);
assert.ok(p[0].includes('leggerezza, perché') && p[0].includes('vorrebbero sollevare.'));
assert.ok(p[1].endsWith('macigni sul cuore, come scrive l’autore.'));
const ios = ocrToParagraphs(['Prima riga del testo che continua', 'sulla seconda riga.', 'Altro.']);
console.log(ios);
const android = ocrToParagraphs(['Primo paragrafo\nsu due righe.', 'Secondo paragrafo.'], { blocksAreParagraphs: true });
console.log(android);
assert.equal(android.length, 2);
console.log('OK');
