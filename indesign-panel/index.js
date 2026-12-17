// Pannello UXP per InDesign: riceve il testo da Editor Vocale e lo compone con
// stili di paragrafo, corsivo e note a piè di pagina native.
const { entrypoints } = require('uxp');
const indesign = require('indesign');
const { app } = indesign;

const PORT = 48765;
let ws = null;
let pendingResolve = null;

entrypoints.setup({ panels: { editorVocalePanel: { show() {} } } });

const $ = (id) => document.getElementById(id);
function msg(text, err = false) { $('msg').textContent = text; $('msg').className = err ? 'msg err' : 'msg'; }

// ---------- Collegamento ----------
function connect() {
  try { ws = new WebSocket(`ws://127.0.0.1:${PORT}`); } catch (e) { return setTimeout(connect, 3000); }
  ws.onopen = () => {
    $('dot').className = 'dot on';
    $('conn').textContent = 'Collegato a Foldoki Editor';
    ws.send(JSON.stringify({ type: 'hello' }));
  };
  ws.onclose = () => {
    $('dot').className = 'dot';
    $('conn').textContent = 'Foldoki Editor non collegato (riprovo…)';
    setTimeout(connect, 3000);
  };
  ws.onerror = () => {};
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === 'document' && pendingResolve) { pendingResolve(m); pendingResolve = null; }
    if (m.type === 'documentAvailable') {
      $('bannerTitle').textContent = m.title || '';
      $('banner').className = 'banner show';
    }
  };
}
connect();

function requestDocument() {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== 1) return reject(new Error('Apri Foldoki Editor sul computer.'));
    pendingResolve = resolve;
    ws.send(JSON.stringify({ type: 'getDocument' }));
    setTimeout(() => { if (pendingResolve) { pendingResolve = null; reject(new Error('Nessuna risposta da Foldoki Editor.')); } }, 5000);
  });
}

// ---------- Stili ----------
function findByName(list, name) {
  for (let i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
  return null;
}
function paraStyle(doc, name) {
  return findByName(doc.allParagraphStyles, name) || doc.paragraphStyles.add({ name });
}
function charStyle(doc, name) {
  const found = findByName(doc.allCharacterStyles, name);
  if (found) return found;
  const s = doc.characterStyles.add({ name });
  try { s.fontStyle = 'Italic'; } catch (e) { /* il font potrebbe chiamarlo diversamente */ }
  return s;
}

// ---------- Destinazione ----------
function target(replaceAll) {
  if (!app.documents.length) throw new Error('Nessun documento aperto in InDesign.');
  const sel = app.selection;
  if (!sel || !sel.length) throw new Error('Metti il cursore in una cornice di testo o selezionala.');
  const s = sel[0];
  const kind = s.constructorName;
  if (kind === 'TextFrame') {
    const story = s.parentStory;
    if (replaceAll) story.contents = '';
    return { story, pos: story.insertionPoints.length - 1 };
  }
  if (kind === 'InsertionPoint') {
    const story = s.parentStory;
    if (replaceAll) { story.contents = ''; return { story, pos: 0 }; }
    return { story, pos: s.index };
  }
  if (s.hasOwnProperty('parentStory') || s.parentStory) {
    const story = s.parentStory;
    if (replaceAll) { story.contents = ''; return { story, pos: 0 }; }
    const pos = s.insertionPoints.item(0).index;
    s.contents = '';
    return { story, pos };
  }
  throw new Error('Seleziona testo o una cornice di testo.');
}

// ---------- Composizione ----------
function insertRuns(container, startPos, runs, doc, styles, noneStyle) {
  let pos = startPos;
  for (const r of runs) {
    if (r.note) {
      const fn = container.insertionPoints.item(pos).footnotes.add();
      pos += 1;
      let fpos = fn.insertionPoints.length - 1;
      const noteRuns = r.note.runs.map((x, i) => (i === 0 && !x.note ? Object.assign({}, x, { text: ' ' + x.text.replace(/^\s+/, '') }) : x));
      insertRuns(fn, fpos, noteRuns, doc, styles, noneStyle);
      try { fn.paragraphs.everyItem().appliedParagraphStyle = paraStyle(doc, styles.noteParagraph); } catch (e) { /* stile note da opzioni documento */ }
      continue;
    }
    if (!r.text) continue;
    container.insertionPoints.item(pos).contents = r.text;
    const range = container.characters.itemByRange(pos, pos + r.text.length - 1);
    range.appliedCharacterStyle = r.italic ? charStyle(doc, styles.italic) : noneStyle;
    pos += r.text.length;
  }
  return pos;
}

function importDocument(data, replaceAll) {
  const doc = app.activeDocument;
  const styles = data.styles;
  const { story, pos: start } = target(replaceAll);
  const noneStyle = doc.characterStyles.item(0);
  let pos = start;
  let notes = 0;
  data.doc.paragraphs.forEach((p, i) => {
    if (i > 0 || (pos > 0 && story.characters.item(pos - 1).contents !== '\r' && !replaceAll)) {
      story.insertionPoints.item(pos).contents = '\r';
      pos += 1;
    }
    const paraStart = pos;
    pos = insertRuns(story, pos, p.runs, doc, styles, noneStyle);
    notes += p.runs.filter((r) => r.note).length;
    story.insertionPoints.item(paraStart).paragraphs.item(0).appliedParagraphStyle = paraStyle(doc, p.style);
  });
  return { paragraphs: data.doc.paragraphs.length, notes };
}

$('importBtn').addEventListener('click', async () => {
  try {
    msg('Ricevo il testo…');
    const data = await requestDocument();
    if (!data.doc.paragraphs.length) return msg('Il testo nell\'editor è vuoto.', true);
    const replaceAll = $('replaceChk').checked;
    let result, failure;
    const run = () => { try { result = importDocument(data, replaceAll); } catch (e) { failure = e; } };
    // un'unica operazione annullabile, se questa versione di InDesign lo permette
    if (indesign.ScriptLanguage && indesign.ScriptLanguage.UXPSCRIPT !== undefined) {
      app.doScript(run, indesign.ScriptLanguage.UXPSCRIPT, [], indesign.UndoModes.ENTIRE_SCRIPT, 'Importa da Foldoki Editor');
    } else run();
    if (failure) throw failure;
    $('banner').className = 'banner';
    msg(`Importati ${result.paragraphs} paragrafi e ${result.notes} note. Annulla con Cmd/Ctrl+Z.`);
  } catch (e) {
    msg(e.message || String(e), true);
  }
});

$('sendBtn').addEventListener('click', () => {
  try {
    if (!ws || ws.readyState !== 1) throw new Error('Apri Foldoki Editor sul computer.');
    const s = app.selection && app.selection[0];
    if (!s) throw new Error('Seleziona del testo in InDesign.');
    const text = s.constructorName === 'TextFrame' ? s.parentStory.contents : s.contents;
    if (typeof text !== 'string' || !text) throw new Error('La selezione non contiene testo.');
    ws.send(JSON.stringify({ type: 'textFromIndesign', text }));
    msg('Testo inviato all\'editor.');
  } catch (e) {
    msg(e.message || String(e), true);
  }
});
