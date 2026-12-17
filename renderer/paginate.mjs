// Anteprima impaginata: il testo scorre su pagine verticali del formato del libro,
// con le note a piè della pagina in cui cade il richiamo (come in InDesign).

export const FORMATS = {
  '14x21': { w: 14, h: 21, label: '14 × 21 cm' },
  '15x23': { w: 15, h: 23, label: '15 × 23 cm' },
  '17x24': { w: 17, h: 24, label: '17 × 24 cm' },
  'a5': { w: 14.8, h: 21, label: 'A5 (14,8 × 21 cm)' },
};
const CM = 37.8; // px per cm a 96 dpi

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Paragrafo -> token: parole (con spazi) e richiami di nota numerati
function tokenize(doc, styleKeyOf) {
  let n = 0;
  const notes = [];
  const paras = doc.paragraphs.map((p) => {
    const tokens = [];
    for (const r of p.runs) {
      if (r.note) {
        notes.push(r.note.runs);
        tokens.push({ note: ++n });
      } else {
        for (const w of r.text.match(/\S+\s*|\s+/g) || []) tokens.push({ text: w, italic: !!r.italic });
      }
    }
    return { style: styleKeyOf(p.style), tokens };
  });
  return { paras, notes };
}

function tokensHtml(tokens) {
  let html = '';
  for (const t of tokens) {
    if (t.note) html += `<sup class="ref">${t.note}</sup>`;
    else html += t.italic ? `<i>${esc(t.text)}</i>` : esc(t.text);
  }
  return html;
}

function noteHtml(n, runs) {
  return `<p class="fn"><span class="fn-n">${n}</span> ${runs.map((r) => (r.italic ? `<i>${esc(r.text)}</i>` : esc(r.text))).join('')}</p>`;
}

export function paginate(container, doc, { format = '15x23', styleKeyOf, scale = 1 } = {}) {
  const f = FORMATS[format] || FORMATS['15x23'];
  const { paras, notes } = tokenize(doc, styleKeyOf);
  container.innerHTML = '';
  container.style.setProperty('--page-w', f.w * CM + 'px');
  container.style.setProperty('--page-h', f.h * CM + 'px');
  container.style.setProperty('--scale', scale);

  let pageNo = 0;
  const newPage = () => {
    const page = document.createElement('div');
    page.className = 'bpage ' + (++pageNo % 2 ? 'recto' : 'verso');
    page.innerHTML = '<div class="bbody"></div><div class="bnotes"></div><div class="folio">' + pageNo + '</div>';
    container.appendChild(page);
    return page;
  };

  // pezzi di paragrafo già sulla pagina corrente: { style, tokens, cont }
  let page = newPage();
  let items = [];

  const render = (list) => {
    const body = page.querySelector('.bbody');
    const nb = page.querySelector('.bnotes');
    body.innerHTML = list.map((it) => `<p data-style="${it.style}" class="${it.cont ? 'cont' : ''}">${tokensHtml(it.tokens) || '&nbsp;'}</p>`).join('');
    const refs = list.flatMap((it) => it.tokens.filter((t) => t.note).map((t) => t.note));
    nb.innerHTML = refs.length ? '<hr>' + refs.map((r) => noteHtml(r, notes[r - 1])).join('') : '';
    return body.scrollHeight <= body.clientHeight + 1;
  };

  for (const p of paras) {
    let remaining = { style: p.style, tokens: p.tokens, cont: false };
    while (remaining) {
      if (render([...items, remaining])) { items.push(remaining); break; }
      // non ci sta tutto: quante parole entrano? (ricerca binaria)
      let lo = 0, hi = remaining.tokens.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (render([...items, { ...remaining, tokens: remaining.tokens.slice(0, mid) }])) lo = mid; else hi = mid - 1;
      }
      if (remaining.style.startsWith('h')) lo = 0;          // i titoli non si spezzano
      if (lo === 0 && !items.length) lo = remaining.tokens.length; // pagina vuota: forza
      const carry = [];
      if (lo === 0) {
        // un titolo non resta da solo in fondo alla pagina
        while (items.length > 1 && items.at(-1).style.startsWith('h')) carry.unshift(items.pop());
      } else {
        items.push({ ...remaining, tokens: remaining.tokens.slice(0, lo) });
      }
      render(items);
      page = newPage();
      items = carry;
      const rest = remaining.tokens.slice(lo);
      remaining = rest.length ? { style: remaining.style, tokens: rest, cont: lo > 0 } : null;
    }
  }
  render(items);
  if (!items.length && pageNo > 1) page.remove();
  return pageNo;
}
