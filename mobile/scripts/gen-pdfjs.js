// Copia PDF.js (Mozilla) dentro l'app come testo, così la lettura dei PDF funziona senza internet.
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'node_modules', 'pdfjs-dist', 'legacy', 'build');
const esc = (s) => s.replace(/<\/script/gi, '<\\/script');
const lib = esc(fs.readFileSync(path.join(dir, 'pdf.min.js'), 'utf8'));
const worker = fs.readFileSync(path.join(dir, 'pdf.worker.min.js'), 'utf8');
const out = path.join(__dirname, '..', 'src', 'generated', 'pdfjs.js');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `// File generato da scripts/gen-pdfjs.js: non modificare.\nexport const PDFJS = ${JSON.stringify(lib)};\nexport const PDFJS_WORKER = ${JSON.stringify(worker)};\n`);
console.log('PDF.js incluso nell\'app:', Math.round((lib.length + worker.length) / 1024), 'KB');
