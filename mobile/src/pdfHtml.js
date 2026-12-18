// Pagina nascosta (WebView) che apre i PDF con PDF.js:
// - pagine con testo: estrae le righe, riconoscendo gli stacchi tra paragrafi dalla posizione;
// - pagine senza testo (scansioni): le disegna come immagine e la passa all'app per il riconoscimento ottico.
import { PDFJS, PDFJS_WORKER } from './generated/pdfjs';

const SCRIPT = `
pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([window.__WORKER__], { type: 'text/javascript' }));
const post = (o) => window.ReactNativeWebView.postMessage(JSON.stringify(o));
let chunks = [], pdf = null, ocrWaiter = null, cancelled = false;

window.addChunk = (c) => { chunks.push(c); };
window.ocrDone = () => { const w = ocrWaiter; ocrWaiter = null; w && w(); };
window.cancelExtract = () => { cancelled = true; window.ocrDone(); };

window.openPdf = async () => {
  try {
    const bin = atob(chunks.join('')); chunks = [];
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    pdf = await pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    let labels = null;
    try { labels = await pdf.getPageLabels(); } catch (e) {}
    post({ type: 'opened', pages: pdf.numPages, labels });
  } catch (e) {
    post({ type: 'error', message: e && e.name === 'PasswordException' ? 'Il PDF è protetto da password.' : 'PDF non leggibile: ' + (e.message || e) });
  }
};

// righe dalla posizione degli elementi di testo; '' = stacco tra paragrafi
function buildLines(items) {
  const lines = []; let cur = '', lastY = null, lastH = 10, newLine = false;
  for (const it of items) {
    const y = it.transform[5], h = Math.abs(it.transform[3]) || it.height || lastH;
    if (lastY !== null && Math.abs(y - lastY) > Math.min(h, lastH) * 0.6) newLine = true;
    if (newLine && it.str.trim()) {
      if (cur.trim()) lines.push(cur);
      if (lastY !== null && Math.abs(lastY - y) > Math.max(h, lastH) * 1.9) lines.push('');
      cur = ''; newLine = false;
    }
    cur += it.str;
    if (it.str.trim()) { lastY = y; lastH = h; }
    if (it.hasEOL) newLine = true;
  }
  if (cur.trim()) lines.push(cur);
  return lines;
}

window.extract = async (from, to) => {
  cancelled = false;
  for (let p = from; p <= to && !cancelled; p++) {
    try {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const lines = buildLines(tc.items);
      if (lines.join('').replace(/\\s/g, '').length >= 40) {
        post({ type: 'page', page: p, lines });
      } else {
        const vp = page.getViewport({ scale: 1 });
        const scale = Math.min(3, 2200 / Math.max(vp.width, vp.height));
        const v = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(v.width); canvas.height = Math.floor(v.height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: v }).promise;
        const data = canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
        canvas.width = canvas.height = 0;
        const wait = new Promise((r) => { ocrWaiter = r; });
        post({ type: 'image', page: p, data });
        await wait;
      }
      page.cleanup();
    } catch (e) {
      post({ type: 'pageError', page: p, message: String(e.message || e) });
    }
  }
  post({ type: 'done', cancelled });
};
post({ type: 'ready' });
`;

export function pdfHtml() {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>
<script>window.__WORKER__ = ${JSON.stringify(PDFJS_WORKER).replace(/<\/script/gi, '<\\/script')};</script>
<script>${PDFJS}</script>
<script>${SCRIPT}</script>
</body></html>`;
}
