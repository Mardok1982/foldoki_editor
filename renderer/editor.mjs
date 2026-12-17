// Editor di testo: paragrafi con stile, corsivo, note con richiamo numerato e testo a margine.
// Le modifiche passano da execCommand così Annulla/Ripristina funzionano in modo nativo.

// Il richiamo di nota è una piccola immagine con il numero: a differenza di uno <span>,
// il motore di Chromium la inserisce in mezzo alla frase senza spezzare il paragrafo, e Annulla funziona.
const markerHtml = (id) => `<img class="fn" data-note-id="${id}" alt="nota">`;
function markerSrc(n) {
  const w = String(n).length * 6 + 2;
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="11"><text x="1" y="9" font-family="-apple-system,Helvetica,Arial,sans-serif" font-weight="600" font-size="9.5" fill="#ec5a43">${n}</text></svg>`);
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const STYLE_KEYS = ['body', 'h1', 'h2', 'quote'];

let noteSeq = 0;
const newNoteId = () => 'n' + Date.now().toString(36) + (noteSeq++);

function runsToHtml(runs) {
  return runs.map((r) => (r.italic ? `<i>${esc(r.text)}</i>` : esc(r.text))).join('');
}

// Converte il contenuto DOM di un nodo in run { text, italic } / { note }
function runsFromNode(node, notes, italic = false, out = []) {
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      if (child.nodeValue) out.push({ text: child.nodeValue.replace(/\u200b/g, ''), italic });
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      if (child.classList.contains('fn')) {
        const n = notes.get(child.dataset.noteId);
        const tmp = document.createElement('div');
        tmp.innerHTML = n?.html || '';
        out.push({ note: { runs: mergeRuns(runsFromNode(tmp, notes)), bid: n?.bid || null } });
      } else if (child.tagName === 'BR') {
        // ignorato: i paragrafi sono gli elementi <p>
      } else {
        const it = italic || ['I', 'EM'].includes(child.tagName) || child.style?.fontStyle === 'italic';
        runsFromNode(child, notes, it, out);
      }
    }
  }
  return out;
}

function mergeRuns(runs) {
  const out = [];
  for (const r of runs) {
    const last = out.at(-1);
    if (last && !last.note && !r.note && !!last.italic === !!r.italic) last.text += r.text;
    else if (r.note || r.text) out.push({ ...r });
  }
  return out;
}

export class Editor {
  constructor(root, notesCol, { onChange, styleNames }) {
    this.root = root;
    this.notesCol = notesCol;
    this.onChange = onChange;
    this.styleNames = styleNames;
    this.notes = new Map();
    this.savedRange = null;
    this.title = 'Senza titolo';
    document.execCommand('defaultParagraphSeparator', false, 'p');
    this.ensureParagraph();

    document.addEventListener('selectionchange', () => {
      const sel = getSelection();
      if (!sel.rangeCount) return;
      const r = sel.getRangeAt(0);
      if (this.root.contains(r.startContainer) || r.startContainer.closest?.('.note-text') || r.startContainer.parentElement?.closest('.note-text')) {
        this.savedRange = r.cloneRange();
      }
    });
    this.root.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = e.clipboardData.getData('text/plain');
      text.split(/\r?\n\s*\r?\n|\r?\n/).forEach((line, i) => {
        if (i > 0) document.execCommand('insertParagraph');
        if (line) document.execCommand('insertText', false, line);
      });
    });
    new MutationObserver(() => { this.ensureParagraph(); this.renderNotes(); this.onChange?.(); })
      .observe(this.root, { childList: true, subtree: true, characterData: true });
  }

  ensureParagraph() {
    if (!this.root.querySelector('p')) this.root.innerHTML = '<p data-style="body"><br></p>';
    // eventuali <div> creati dal browser diventano <p>
    for (const d of this.root.querySelectorAll(':scope > div')) {
      const p = document.createElement('p');
      p.dataset.style = d.dataset.style || 'body';
      p.innerHTML = d.innerHTML;
      d.replaceWith(p);
    }
    for (const p of this.root.querySelectorAll('p:not([data-style])')) p.dataset.style = 'body';
  }

  // ---------- Selezione ----------
  restoreSelection() {
    const sel = getSelection();
    if (this.savedRange && document.contains(this.savedRange.startContainer)) {
      const host = this.savedRange.startContainer.nodeType === 1 ? this.savedRange.startContainer : this.savedRange.startContainer.parentElement;
      (host.closest('.note-text') || this.root).focus();
      sel.removeAllRanges();
      sel.addRange(this.savedRange);
    } else {
      this.root.focus();
      const r = document.createRange();
      r.selectNodeContents(this.root.lastElementChild);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    return sel.getRangeAt(0);
  }

  inNote() {
    const n = this.savedRange?.startContainer;
    const el = n?.nodeType === 1 ? n : n?.parentElement;
    return el?.closest('.note-text') || null;
  }

  currentParagraph() {
    const n = this.savedRange?.startContainer;
    const el = n?.nodeType === 1 ? n : n?.parentElement;
    return el?.closest('#editor p') || this.root.lastElementChild;
  }

  textBeforeCaret() {
    const range = this.restoreSelection();
    const block = this.inNote() || this.currentParagraph();
    const r = document.createRange();
    r.setStart(block, 0);
    r.setEnd(range.startContainer, range.startOffset);
    return r.toString();
  }

  // posizione DOM corrispondente all'offset di testo in un blocco
  positionAt(block, offset) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let n, left = offset, last = null;
    while ((n = walker.nextNode())) {
      if (left <= n.nodeValue.length) return { node: n, offset: left };
      left -= n.nodeValue.length;
      last = n;
    }
    return last ? { node: last, offset: last.nodeValue.length } : { node: block, offset: block.childNodes.length };
  }

  selectText(block, start, end) {
    const a = this.positionAt(block, start), b = this.positionAt(block, end);
    const r = document.createRange();
    r.setStart(a.node, a.offset);
    r.setEnd(b.node, b.offset);
    (block.closest('.note-text') || this.root).focus();
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    this.savedRange = r.cloneRange();
    (a.node.parentElement || block).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return r;
  }

  // ---------- Inserimento ----------
  insertText(text, { italic = false } = {}) {
    if (!text) return;
    const before = this.textBeforeCaret();
    const prev = before.slice(-1);
    let t = text;
    if (prev && !/\s/.test(prev) && !/^[\s.,;:!?)»”…]/.test(t) && !/[(«“'’]/.test(prev)) t = ' ' + t;
    if (!before.trim() || /[.!?…]\s*$/.test(before)) t = t.replace(/^(\s*)(\p{Ll})/u, (_, s, c) => s + c.toUpperCase());
    if (italic) {
      if (/^\s/.test(t)) document.execCommand('insertText', false, ' ');
      // lo spazio invisibile finale fa uscire il cursore dal corsivo
      document.execCommand('insertHTML', false, `<i>${esc(t.trim())}</i>\u200b`);
    } else {
      document.execCommand('insertText', false, t);
    }
    this.savedRange = getSelection().getRangeAt(0).cloneRange();
  }

  insertPunctuation(ch) {
    this.restoreSelection();
    if (ch === '(' || ch === '"') {
      const prev = this.textBeforeCaret().slice(-1);
      document.execCommand('insertText', false, (prev && !/\s/.test(prev) ? ' ' : '') + ch);
    } else {
      // niente spazio prima della punteggiatura
      const before = this.textBeforeCaret();
      if (/\s$/.test(before)) document.execCommand('delete');
      document.execCommand('insertText', false, ch);
    }
  }

  newParagraph(styleKey = null) {
    this.restoreSelection();
    if (this.inNote()) return;
    const cur = this.currentParagraph();
    document.execCommand('insertParagraph');
    const p = this.currentParagraphFromSelection();
    if (p) p.dataset.style = styleKey || (cur?.dataset.style?.startsWith('h') ? 'body' : cur?.dataset.style || 'body');
    this.savedRange = getSelection().getRangeAt(0).cloneRange();
  }

  currentParagraphFromSelection() {
    const n = getSelection().anchorNode;
    const el = n?.nodeType === 1 ? n : n?.parentElement;
    return el?.closest('#editor p');
  }

  setStyle(styleKey) {
    const p = this.currentParagraph();
    if (p && STYLE_KEYS.includes(styleKey)) { p.dataset.style = styleKey; this.onChange?.(); }
  }

  heading(text, level) {
    const p = this.currentParagraph();
    if (p && p.textContent.trim()) this.newParagraph(level === 1 ? 'h1' : 'h2');
    else if (p) p.dataset.style = level === 1 ? 'h1' : 'h2';
    this.restoreSelection();
    document.execCommand('insertText', false, text);
    this.newParagraph('body');
  }

  // Inserisce una nota nel punto del cursore. runs = [{text, italic}]
  insertNote(runs = [], bid = null) {
    this.restoreSelection();
    if (this.inNote()) this.closeNoteFocus();
    const id = newNoteId();
    this.notes.set(id, { html: runsToHtml(runs), bid });
    const before = this.textBeforeCaret();
    if (/\s$/.test(before)) document.execCommand('delete');
    document.execCommand('insertHTML', false, markerHtml(id));
    // cursore subito dopo il richiamo di nota
    const marker = this.root.querySelector(`.fn[data-note-id="${id}"]`);
    if (marker) {
      const r = document.createRange();
      r.setStartAfter(marker);
      r.collapse(true);
      getSelection().removeAllRanges();
      getSelection().addRange(r);
    }
    this.savedRange = getSelection().getRangeAt(0).cloneRange();
    this.renderNotes();
    return id;
  }

  focusNote(id) {
    const el = this.notesCol.querySelector(`.note[data-id="${id}"] .note-text`);
    if (!el) return;
    el.focus();
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    this.savedRange = r.cloneRange();
  }

  closeNoteFocus() {
    const noteEl = this.inNote()?.closest('.note');
    const marker = noteEl && this.root.querySelector(`.fn[data-note-id="${noteEl.dataset.id}"]`);
    const r = document.createRange();
    if (marker) r.setStartAfter(marker);
    else { r.selectNodeContents(this.root.lastElementChild); }
    r.collapse(!marker ? false : true);
    this.root.focus();
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    this.savedRange = r.cloneRange();
  }

  // ---------- Cancellazione e sostituzione ----------
  deleteBack(pattern) {
    const before = this.textBeforeCaret();
    const m = before.match(pattern);
    if (!m) return false;
    const block = this.inNote() || this.currentParagraph();
    this.selectText(block, m.index, before.length);
    document.execCommand('delete');
    this.savedRange = getSelection().getRangeAt(0).cloneRange();
    return true;
  }
  deleteLastWord() { return this.deleteBack(/\s*[^\s]+[\s.,;:!?…]*$/); }
  deleteLastSentence() {
    return this.deleteBack(/(^|(?<=[.!?…]))[^.!?…]*[.!?…]?\s*$/) ;
  }
  deleteParagraph() {
    const p = this.currentParagraph();
    if (!p) return;
    const r = document.createRange();
    r.selectNode(p);
    this.root.focus();
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    document.execCommand('delete');
    this.savedRange = getSelection().getRangeAt(0).cloneRange();
  }

  // Sostituisce l'ultima occorrenza (prima del cursore, se possibile) senza distinguere maiuscole
  replaceLast(from, to) {
    const keep = this.savedRange; // i Range si aggiornano da soli quando il testo cambia
    const ok = this._replaceLast(from, to);
    if (ok && keep && document.contains(keep.startContainer)) {
      this.savedRange = keep;
      this.restoreSelection();
    }
    return ok;
  }

  _replaceLast(from, to) {
    const needle = from.toLowerCase();
    const blocks = [...this.root.querySelectorAll('p'), ...this.notesCol.querySelectorAll('.note-text')];
    const cur = this.currentParagraph();
    const order = [...blocks.slice(0, blocks.indexOf(cur) + 1).reverse(), ...blocks.slice(blocks.indexOf(cur) + 1).reverse()];
    for (const b of order) {
      const idx = b.textContent.toLowerCase().lastIndexOf(needle);
      if (idx >= 0) {
        this.selectText(b, idx, idx + from.length);
        document.execCommand('insertText', false, to);
        return true;
      }
    }
    return false;
  }

  // ---------- Note a margine ----------
  renderNotes() {
    const markers = [...this.root.querySelectorAll('.fn')];
    const ids = markers.map((m) => m.dataset.noteId);
    const shown = [...this.notesCol.querySelectorAll('.note')].map((n) => n.dataset.id);
    if (ids.join() !== shown.join()) {
      // salva eventuali modifiche in corso
      for (const el of this.notesCol.querySelectorAll('.note')) {
        const n = this.notes.get(el.dataset.id);
        if (n) n.html = el.querySelector('.note-text').innerHTML;
      }
      this.notesCol.innerHTML = '';
      ids.forEach((id) => {
        const n = this.notes.get(id) || { html: '', bid: null };
        this.notes.set(id, n);
        const el = document.createElement('div');
        el.className = 'note';
        el.dataset.id = id;
        el.innerHTML = `<span class="num" title="Vai al richiamo nel testo"></span><div class="note-text" contenteditable="true" spellcheck="false"></div>`
          + `<span class="note-tools"><button type="button" data-act="move" title="Sposta la nota: poi fai clic nel testo dove vuoi il richiamo">Sposta</button>`
          + `<button type="button" data-act="delete" title="Elimina la nota (si può annullare)">Elimina</button></span>`
          + (n.bid ? `<div class="bid" title="Codice SBN">${esc(n.bid)}</div>` : '');
        el.querySelector('.num').addEventListener('click', () => this.goToMarker(id));
        el.querySelector('[data-act="delete"]').addEventListener('click', () => this.deleteNote(id));
        el.querySelector('[data-act="move"]').addEventListener('click', () => this.startMove(id));
        el.querySelector('.note-text').innerHTML = n.html;
        el.querySelector('.note-text').addEventListener('input', (e) => { n.html = e.target.innerHTML; this.onChange?.(); });
        el.addEventListener('mouseenter', () => this.root.querySelector(`.fn[data-note-id="${id}"]`)?.classList.add('hl'));
        el.addEventListener('mouseleave', () => this.root.querySelector(`.fn[data-note-id="${id}"]`)?.classList.remove('hl'));
        this.notesCol.appendChild(el);
      });
    }
    [...this.notesCol.querySelectorAll('.note .num')].forEach((n, i) => { n.textContent = i + 1; });
    markers.forEach((m, i) => {
      const src = markerSrc(i + 1);
      if (m.getAttribute('src') !== src) { m.setAttribute('src', src); m.style.width = (String(i + 1).length * 6 + 2) * 1.05 + 'px'; }
    });
    this.layoutNotes();
  }

  layoutNotes() {
    // le note stanno sotto il testo, come note a piè di pagina
    this.notesCol.classList.toggle('empty', !this.notesCol.querySelector('.note'));
  }

  // ---------- Eliminare e spostare le note ----------
  noteIds() { return [...this.root.querySelectorAll('.fn')].map((m) => m.dataset.noteId); }
  noteIdAt(n) { return this.noteIds()[n - 1] || null; }
  currentNoteId() { return this.inNote()?.closest('.note')?.dataset.id || null; }

  selectMarker(id) {
    const marker = this.root.querySelector(`.fn[data-note-id="${id}"]`);
    if (!marker) return null;
    const r = document.createRange();
    r.selectNode(marker);
    this.root.focus();
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    return marker;
  }

  // elimina richiamo e nota (Annulla la riporta)
  deleteNote(id) {
    if (!this.selectMarker(id)) return false;
    document.execCommand('delete');
    this.savedRange = getSelection().getRangeAt(0).cloneRange();
    return true;
  }

  goToMarker(id) {
    const marker = this.root.querySelector(`.fn[data-note-id="${id}"]`);
    if (!marker) return;
    const r = document.createRange();
    r.setStartAfter(marker);
    r.collapse(true);
    this.root.focus();
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    this.savedRange = r.cloneRange();
    marker.scrollIntoView({ block: 'center', behavior: 'smooth' });
    marker.classList.add('hl');
    setTimeout(() => marker.classList.remove('hl'), 1200);
  }

  // sposta il richiamo della nota nella posizione `target` (Range) o in quella del cursore
  moveNote(id, target = this.savedRange) {
    if (!target || !this.root.contains(target.startContainer)) return false;
    const keep = target.cloneRange();
    keep.collapse(true);
    if (!this.selectMarker(id)) return false;
    document.execCommand('delete');            // il Range "keep" si aggiorna da solo
    this.root.focus();
    getSelection().removeAllRanges();
    getSelection().addRange(keep);
    document.execCommand('insertHTML', false, markerHtml(id));
    this.savedRange = getSelection().getRangeAt(0).cloneRange();
    this.renderNotes();
    return true;
  }

  // modalità "sposta": il prossimo clic nel testo decide dove va il richiamo
  startMove(id) {
    this.cancelMove();
    this.moving = id;
    document.body.classList.add('moving-note');
    this.onMoveState?.(true);
    this._moveHandler = (e) => {
      const range = document.caretRangeFromPoint(e.clientX, e.clientY);
      const id2 = this.moving;
      this.cancelMove();
      if (range && this.root.contains(range.startContainer)) {
        e.preventDefault();
        this.moveNote(id2, range);
        this.onMoveState?.(false, true);
      }
    };
    this._escHandler = (e) => { if (e.key === 'Escape') this.cancelMove(); };
    this.root.addEventListener('mousedown', this._moveHandler, { once: true });
    document.addEventListener('keydown', this._escHandler);
  }
  cancelMove() {
    if (!this.moving) return;
    this.moving = null;
    document.body.classList.remove('moving-note');
    this.root.removeEventListener('mousedown', this._moveHandler);
    document.removeEventListener('keydown', this._escHandler);
    this.onMoveState?.(false);
  }

  // ---------- Modello ----------
  paragraphs() { return [...this.root.querySelectorAll('p')]; }

  toDoc() {
    const names = this.styleNames();
    const paragraphs = this.paragraphs().map((p) => ({
      style: names[p.dataset.style] || names.body,
      runs: mergeRuns(runsFromNode(p, this.notes)),
    })).filter((p) => p.runs.some((r) => r.note || r.text.trim()));
    const firstHeading = this.root.querySelector('p[data-style="h1"]')?.textContent.trim();
    return { title: this.title !== 'Senza titolo' ? this.title : firstHeading || this.title, paragraphs };
  }

  load(doc) {
    const names = this.styleNames();
    const keyOf = Object.fromEntries(Object.entries(names).map(([k, v]) => [v, k]));
    this.notes.clear();
    this.title = doc.title || 'Senza titolo';
    const html = (doc.paragraphs || []).map((p) => {
      const inner = p.runs.map((r) => {
        if (r.note) {
          const id = newNoteId();
          this.notes.set(id, { html: runsToHtml(r.note.runs || []), bid: r.note.bid || null });
          return markerHtml(id);
        }
        return r.italic ? `<i>${esc(r.text)}</i>` : esc(r.text);
      }).join('');
      const key = STYLE_KEYS.includes(p.style) ? p.style : STYLE_KEYS.includes(keyOf[p.style]) ? keyOf[p.style] : 'body';
      return `<p data-style="${key}">${inner || '<br>'}</p>`;
    }).join('');
    this.notesCol.innerHTML = '';
    this.root.innerHTML = html || '<p data-style="body"><br></p>';
    this.savedRange = null;
    this.renderNotes();
  }

  // Elenco dei BID già citati nelle note prima del cursore (per Ibid. / cit.)
  citationContext() {
    const markers = [...this.root.querySelectorAll('.fn')];
    let before = markers;
    if (this.savedRange) {
      before = markers.filter((m) => {
        const r = document.createRange();
        r.selectNode(m);
        return r.compareBoundaryPoints(Range.START_TO_START, this.savedRange) < 0;
      });
    }
    const bids = before.map((m) => this.notes.get(m.dataset.noteId)?.bid || null);
    return { previousBid: bids.at(-1) || null, citedBids: new Set(bids.filter(Boolean)) };
  }

  highlight(p) {
    for (const el of this.root.querySelectorAll('p.reading')) el.classList.remove('reading');
    if (p) { p.classList.add('reading'); p.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  }
}
