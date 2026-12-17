// Test del connettore JSON con un finto server che risponde come OPAC SBN
import http from 'node:http';
import assert from 'node:assert';

const brief = { numFound: 40, start: 0, rows: 2, briefRecords: [
  { codiceIdentificativo: 'IT\\ICCU\\RAV\\2002745', isbn: '', autorePrincipale: 'Comici, Emilio',
    titolo: 'Alpinismo eroico / Emilio Comici', pubblicazione: 'Milano : Corriere Della Sera : Club alpino italiano, 2014' },
  { codiceIdentificativo: 'IT\\ICCU\\CFI\\0123', isbn: '88-11-36556-0', autorePrincipale: '',
    titolo: 'Lezioni americane : sei proposte per il prossimo millennio / a cura di Mario Rossi e Anna Bianchi', pubblicazione: 'Milano : Garzanti, stampa 1988' },
] };
const full = { 'IT\\ICCU\\RAV\\2002745': { codiceIdentificativo: 'IT\\ICCU\\RAV\\2002745', autorePrincipale: 'Comici, Emilio',
  titolo: 'Alpinismo eroico / Emilio Comici', descrizioneFisica: '170 p. ; 19 cm', collezione: 'Biblioteca della montagna ; 8',
  pubblicazione: 'Milano : Corriere Della Sera : Club alpino italiano, 2014', nomi: ['Comici, Emilio'] } };

let lastQuery = '';
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  res.setHeader('content-type', 'application/json');
  if (u.pathname.endsWith('/search.json')) { lastQuery = u.searchParams.get('any'); return res.end(JSON.stringify(brief)); }
  const f = full[u.searchParams.get('bid')];
  if (!f) { res.statusCode = 404; return res.end('{}'); }
  res.end(JSON.stringify(f));
}).listen(0);
process.env.EV_SBN_JSON_BASE = `http://127.0.0.1:${server.address().port}/opacmobilegw`;

const { searchJson } = await import('../src/shared/opacjson.mjs');
const { formatCitation } = await import('../src/shared/citation.mjs');
const txt = (c) => c.runs.map((x) => (x.italic ? `_${x.text}_` : x.text)).join('');

const { total, books } = await searchJson({ autore: 'Comici', titolo: 'Alpinismo eroico' }, { max: 5 });
console.log('query inviata:', lastQuery, '| totale:', total);
for (const b of books) console.log(' ', txt(formatCitation(b)), '|', b.pages, '|', b.series, b.seriesNumber);
assert.equal(books[0].publisher, 'Corriere Della Sera');
assert.equal(books[0].series, 'Biblioteca della montagna');
assert.equal(txt(formatCitation(books[0])), 'E. Comici, _Alpinismo eroico_, Milano, Corriere Della Sera, 2014.');
assert.equal(txt(formatCitation(books[1])), '_Lezioni americane. Sei proposte per il prossimo millennio_, a cura di M. Rossi e A. Bianchi, Milano, Garzanti, 1988.');
server.close();
console.log('OK');
