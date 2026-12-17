// Test del motore SBN.
// 1) contro un server Z39.50 di prova (yaz-ztest) se SBN_TEST_PORT è impostato
// 2) parsing UNIMARC e citazioni con un record costruito a mano in stile SBN
// 3) contro il vero OPAC SBN con:  node tests/test-sbn.mjs live calvino lezioni americane
import { searchSbn } from '../src/sbn/z3950.mjs';
import { recordToBook } from '../src/sbn/marc.mjs';
import { formatCitation, describe } from '../src/shared/citation.mjs';
import assert from 'node:assert';

function buildIso2709(fields) {
  const FT = '\x1e', SF = '\x1f';
  let dir = '', data = Buffer.alloc(0);
  for (const [tag, content] of fields) {
    const body = Buffer.from(typeof content === 'string' ? content + FT
      : content.ind + content.sub.map(([c, v]) => SF + c + v).join('') + FT, 'utf8');
    dir += tag + String(body.length).padStart(4, '0') + String(data.length).padStart(5, '0');
    data = Buffer.concat([data, body]);
  }
  const base = 24 + dir.length + 1;
  const total = base + data.length + 1;
  const leader = String(total).padStart(5, '0') + 'nam0 22' + String(base).padStart(5, '0') + '   450 ';
  return Buffer.concat([Buffer.from(leader + dir + FT, 'latin1'), data, Buffer.from('\x1d')]);
}

const [, , mode, ...words] = process.argv;

if (mode === 'live') {
  const q = words.join(' ') || 'calvino lezioni americane';
  const { total, records } = await searchSbn({ qualsiasi: q }, { host: 'opac.sbn.it', port: 2100, database: 'nopac' }, 5);
  console.log(`OPAC SBN: ${total} risultati per "${q}"`);
  for (const r of records) {
    const b = recordToBook(r);
    console.log('-', b.bid, '|', describe(b));
    console.log('  ', formatCitation(b).runs.map((x) => x.italic ? `_${x.text}_` : x.text).join(''));
  }
  process.exit(0);
}

// --- Record UNIMARC in stile SBN
const rec = buildIso2709([
  ['001', 'IT\\ICCU\\RAV\\0123456'],
  ['010', { ind: '  ', sub: [['a', '8811365560']] }],
  ['200', { ind: '1 ', sub: [['a', '*Lezioni americane'], ['e', 'sei proposte per il prossimo millennio'], ['f', 'Italo Calvino']] }],
  ['210', { ind: '  ', sub: [['a', 'Milano'], ['c', 'Garzanti'], ['d', '1988']] }],
  ['215', { ind: '  ', sub: [['a', 'IX, 135 p.']] }],
  ['700', { ind: ' 1', sub: [['a', 'Calvino, Italo']] }],
]);
const book = recordToBook({ syntax: '1.2.840.10003.5.1', data: rec });
assert.equal(book.bid, 'IT\\ICCU\\RAV\\0123456');
assert.equal(book.title, 'Lezioni americane');
assert.deepEqual(book.authors[0], { surname: 'Calvino', forename: 'Italo' });
assert.equal(book.publisher, 'Garzanti');
const c1 = formatCitation(book);
const txt = (c) => c.runs.map((x) => x.italic ? `_${x.text}_` : x.text).join('');
console.log('Prima citazione :', txt(c1));
assert.equal(txt(c1), 'I. Calvino, _Lezioni americane. Sei proposte per il prossimo millennio_, Milano, Garzanti, 1988.');
console.log('Ripetuta subito :', txt(formatCitation(book, {}, { previousBid: book.bid, page: '45' })));
console.log('Ripetuta dopo   :', txt(formatCitation(book, {}, { citedBids: new Set([book.bid]), page: '12' })));
console.log('Stile esteso    :', txt(formatCitation(book, { authorStyle: 'esteso' })));

// --- Server di prova Z39.50
if (process.env.SBN_TEST_PORT) {
  for (const syntax of ['MARC21', 'UNIMARC']) {
    const { total, records } = await searchSbn({ autore: 'calvino', titolo: 'lezioni' },
      { host: '127.0.0.1', port: +process.env.SBN_TEST_PORT, database: 'Default', syntax }, 3);
    console.log(`yaz-ztest ${syntax}: ${total} risultati, ${records.length} record scaricati`);
    assert.ok(records.length > 0);
    const b = recordToBook(records[0]);
    console.log('   primo record:', describe(b) || '(record di prova senza dati)', '| BID', b.bid);
  }
}
console.log('OK');
