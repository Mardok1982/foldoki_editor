// Collegamento di tutte le parti: editor, dettatura, comandi, rilettura, SBN, correzione, InDesign.
import { Editor } from './editor.mjs';
import { Reader } from './tts.mjs';
import { Dictation } from './asr.mjs';
import { parseCommand, isHallucination, applySpokenPunctuation, splitTrailingNewline } from '../src/shared/commands.mjs';
import { formatCitation, describe, DEFAULT_CITATION } from '../src/shared/citation.mjs';
import { DEFAULT_TYPO } from '../src/shared/typography.mjs';
import { paginate, FORMATS } from './paginate.mjs';
import { checkItalian } from '../src/shared/italian-rules.mjs';

const $ = (s) => document.querySelector(s);
const api = window.api;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let settings = await api.getSettings();
let filePath = null;
if (api.platform === 'darwin') document.body.classList.add('mac');

// ---------- Stato ----------
function setStatus(text, error = false) {
  const el = $('#status');
  el.textContent = text;
  el.classList.toggle('error', error);
}
// Barre di avanzamento nella barra di stato (preparazioni della prima volta, download)
function showTask(id, label, progress) {
  let el = document.getElementById('task-' + id);
  if (!el) {
    el = document.createElement('span');
    el.id = 'task-' + id;
    el.className = 'task';
    el.innerHTML = '<span class="lbl"></span><span class="bar"><i></i></span><span class="pct"></span>';
    $('#tasks').appendChild(el);
  }
  clearTimeout(el._hide);
  el.className = 'task';
  el.querySelector('.lbl').textContent = label;
  const pct = Math.max(0, Math.min(100, Math.round((progress ?? 0) * 100)));
  el.querySelector('.bar i').style.width = pct + '%';
  el.querySelector('.pct').textContent = pct + '%';
}
function endTask(id, label, ok = true) {
  const el = document.getElementById('task-' + id);
  if (!el) return;
  el.className = 'task ' + (ok ? 'done' : 'error');
  el.querySelector('.lbl').textContent = label;
  if (ok) { el.querySelector('.bar i').style.width = '100%'; el.querySelector('.pct').textContent = '100%'; }
  el._hide = setTimeout(() => el.remove(), ok ? 2500 : 8000);
}

function showHeard(text, label) {
  $('#heard').innerHTML = `<b>${esc(label)}</b> · «${esc(text)}»`;
}

// ---------- Editor ----------
const editor = new Editor($('#editor'), $('#notes'), {
  styleNames: () => ({ body: settings.styles.body, h1: settings.styles.h1, h2: settings.styles.h2, quote: settings.styles.quote }),
  onChange: debounce(() => {
    const doc = editor.toDoc();
    api.updateDoc(doc);
    updateInfo(doc);
    if (view === 'pages') renderPages(doc);
    try { localStorage.setItem('ev-autosave', JSON.stringify({ doc, filePath })); } catch { /* ignora */ }
  }, 400),
});

try {
  const saved = JSON.parse(localStorage.getItem('ev-autosave') || 'null');
  if (saved?.doc?.paragraphs?.length) { editor.load(saved.doc); filePath = saved.filePath; $('#docTitle').value = editor.title; }
} catch { /* nessun salvataggio automatico */ }

editor.onMoveState = (on, done) => setStatus(on ? 'Fai clic nel testo dove vuoi spostare la nota (Esc per annullare)' : done ? 'Nota spostata' : 'Pronto');
$('#editor').addEventListener('dblclick', (e) => { const m = e.target.closest('.fn'); if (m) editor.focusNote(m.dataset.noteId); });
$('#docTitle').addEventListener('input', (e) => { editor.title = e.target.value || 'Senza titolo'; editor.onChange(); });

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// stile del paragrafo corrente nel menu
document.addEventListener('selectionchange', () => {
  const p = editor.currentParagraph();
  if (p) $('#styleSel').value = p.dataset.style || 'body';
});
$('#styleSel').addEventListener('change', (e) => { editor.setStyle(e.target.value); editor.restoreSelection(); });
$('#italicBtn').addEventListener('click', () => { editor.restoreSelection(); document.execCommand('italic'); });
$('#noteBtn').addEventListener('click', () => { const id = editor.insertNote([]); editor.focusNote(id); });

// ---------- Vista: scrittura / pagine ----------
let view = 'write';
const styleKeyOf = (name) => (Object.entries(settings.styles).find(([k, v]) => v === name && ['body', 'h1', 'h2', 'quote'].includes(k)) || ['body'])[0];

function applyFormat() {
  const f = FORMATS[settings.layout?.format] || FORMATS['15x23'];
  document.documentElement.style.setProperty('--page-w', f.w * 37.8 + 'px');
  document.documentElement.style.setProperty('--page-h', f.h * 37.8 + 'px');
}
$('#formatSel').innerHTML = Object.entries(FORMATS).map(([k, f]) => `<option value="${k}">${f.label}</option>`).join('');
$('#formatSel').value = settings.layout?.format || '15x23';
$('#formatSel').addEventListener('change', async (e) => {
  settings = await api.setSettings({ ...settings, layout: { ...settings.layout, format: e.target.value } });
  applyFormat();
  if (view === 'pages') renderPages();
});
applyFormat();

let pagesToken = 0;
async function renderPages(doc = editor.toDoc()) {
  const token = ++pagesToken;
  // l'anteprima mostra il testo già sistemato come arriverà a InDesign (« », ’, spazi…)
  const clean = await api.cleanTypography(doc);
  if (token !== pagesToken || view !== 'pages') return;
  const top = $('#paperWrap').scrollTop;
  const n = paginate($('#pages'), clean, { format: settings.layout?.format, styleKeyOf });
  $('#paperWrap').scrollTop = top;
  $('#pageInfo').textContent = `${n} ${n === 1 ? 'pagina' : 'pagine'} · ${FORMATS[settings.layout?.format || '15x23'].label}`;
}
function updateInfo(doc) {
  if (view === 'pages') return;
  let words = 0, notes = 0;
  for (const p of doc.paragraphs) for (const r of p.runs) {
    if (r.note) notes++; else words += (r.text.match(/\S+/g) || []).length;
  }
  $('#pageInfo').textContent = `${words} ${words === 1 ? 'parola' : 'parole'} · ${notes} ${notes === 1 ? 'nota' : 'note'}`;
}
function setView(v) {
  view = v;
  document.querySelectorAll('#viewSeg button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  $('#sheet').hidden = v !== 'write';
  $('#pages').hidden = v !== 'pages';
  if (v === 'pages') renderPages(); else { updateInfo(editor.toDoc()); editor.restoreSelection(); }
}
document.querySelectorAll('#viewSeg button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

// ---------- Rilettura ----------
const reader = new Reader();
reader.onState = (on) => {
  dictation.reading = on;
  if (!on) editor.highlight(null);
};

function renderVoiceSeg() {
  for (const b of document.querySelectorAll('#voiceSeg button')) b.classList.toggle('on', +b.dataset.v === settings.voices.active);
}
async function setVoice(i) {
  settings.voices.active = i;
  renderVoiceSeg();
  settings = await api.setSettings(settings);
}
document.querySelectorAll('#voiceSeg button').forEach((b) => b.addEventListener('click', () => setVoice(+b.dataset.v)));
renderVoiceSeg();

function readOpts() {
  return { voiceURI: settings.voices.slots[settings.voices.active], rate: settings.voices.rate, onItem: (it) => editor.highlight(it.el) };
}
function paragraphItem(p) {
  let text = '';
  for (const n of p.childNodes) {
    if (n.nodeType === 1 && n.classList.contains('fn')) {
      if (settings.voices.readNotes) text += ` (nota: ${editor.notes.get(n.dataset.noteId)?.html.replace(/<[^>]+>/g, '') || ''}) `;
    } else text += n.textContent;
  }
  return { text, el: p };
}
function read(what) {
  if (what === 'selection') {
    const t = getSelection().toString() || editor.savedRange?.toString();
    if (t) return reader.read([{ text: t }], readOpts());
    what = 'paragraph';
  }
  const paras = what === 'paragraph' ? [editor.currentParagraph()] : editor.paragraphs();
  reader.read(paras.filter((p) => p?.textContent.trim()).map(paragraphItem), readOpts());
}
function say(text) {
  if (settings.voices.announce === false) return;
  reader.read([{ text }], { ...readOpts(), onItem: null });
}
$('#readBtn').addEventListener('click', () => read('all'));
$('#readParaBtn').addEventListener('click', () => read('paragraph'));
$('#stopBtn').addEventListener('click', () => reader.stop());

// ---------- Dettatura ----------
const asrFiles = {};
const dictation = new Dictation({
  getSettings: () => settings,
  onText: handleSpeech,
  onStatus: (state, msg) => {
    if (msg && msg.startsWith('Whisper pronto')) endTask('asr', 'Dettatura pronta');
    if (state === 'error') endTask('asr', 'Dettatura non disponibile', false);
    const mic = $('#micBtn');
    mic.classList.remove('listening', 'hearing', 'working');
    const labels = { listening: 'In ascolto…', hearing: 'Ti sento…', working: 'Trascrivo…', idle: 'Detta', error: 'Detta' };
    if (dictation.active) mic.classList.add('listening');
    if (state === 'hearing' || state === 'working') mic.classList.add(state);
    $('#micLabel').textContent = labels[state] || 'Detta';
    if (msg) setStatus(msg, state === 'error');
  },
  onProgress: (p) => {
    asrFiles[p.file] = p;
    const all = Object.values(asrFiles);
    const loaded = all.reduce((a, f) => a + f.loaded, 0), total = all.reduce((a, f) => a + f.total, 0);
    showTask('asr', 'Scarico la dettatura (solo la prima volta)', total ? loaded / total : 0);
  },
});
dictation.preload();

$('#micBtn').addEventListener('click', toggleMic);
async function toggleMic() {
  try { await dictation.toggle(); } catch (e) { setStatus('Microfono non disponibile: ' + e.message, true); }
}

function handleSpeech(raw, meta = {}) {
  if (isHallucination(raw)) return;
  const cmd = parseCommand(raw);
  // mentre la voce legge, il microfono sente anche lei: accettiamo solo "stop"
  if (meta.reading || reader.speaking) {
    if (cmd.type === 'stop') { reader.stop(); showHeard(raw, 'Stop'); }
    return;
  }
  run(cmd, raw);
}

// ---------- Esecuzione comandi ----------
const LABELS = {
  text: 'Testo', newParagraph: 'A capo', note: 'Nota', openNote: 'Apri nota', closeNote: 'Chiudi nota',
  sbnSearch: 'Ricerca SBN', insertCitation: 'Citazione', deleteLastWord: 'Cancella parola', deleteLastSentence: 'Cancella frase',
  deleteParagraph: 'Cancella paragrafo', undo: 'Annulla', redo: 'Ripristina', replace: 'Sostituisci', read: 'Rileggi', stop: 'Stop',
  voice: 'Voce', check: 'Correggi', acceptCorrection: 'Accetta', ignoreCorrection: 'Ignora', heading: 'Titolo', style: 'Stile',
  italic: 'Corsivo', view: 'Vista', deleteNote: 'Elimina nota', moveNote: 'Sposta nota', goNote: 'Vai alla nota', save: 'Salva', export: 'Esporta', pushIndesign: 'Invia a InDesign', typography: 'Pulizia tipografica', punctuation: 'Punteggiatura',
};

const NO_EDIT = ['read', 'stop', 'voice', 'view', 'sbnSearch', 'check', 'save', 'export', 'pushIndesign'];

async function run(cmd, raw = '') {
  showHeard(raw, LABELS[cmd.type] || cmd.type);
  if (view === 'pages' && !NO_EDIT.includes(cmd.type)) setView('write');
  switch (cmd.type) {
    case 'text': {
      editor.restoreSelection();
      let t = settings.asr.spokenPunctuation ? applySpokenPunctuation(cmd.text) : cmd.text;
      const sp = splitTrailingNewline(t);   // «… punto e a capo»
      editor.insertText(sp.text);
      if (sp.newParagraph) editor.newParagraph();
      break;
    }
    case 'punctuation': editor.insertPunctuation(cmd.char); break;
    case 'newParagraph': editor.newParagraph(); break;
    case 'note': editor.insertNote([{ text: cmd.text, italic: false }]); break;
    case 'openNote': { const id = editor.insertNote([]); editor.focusNote(id); break; }
    case 'closeNote': editor.closeNoteFocus(); break;
    case 'deleteNote': {
      const id = cmd.index ? editor.noteIdAt(cmd.index) : editor.currentNoteId();
      if (!id || !editor.deleteNote(id)) { setStatus(cmd.index ? `Non c'è la nota ${cmd.index}` : 'Di\' il numero: «cancella la nota 3»', true); break; }
      setStatus('Nota eliminata (Annulla la riporta)');
      break;
    }
    case 'moveNote': {
      const id = editor.noteIdAt(cmd.index);
      if (!id) { setStatus(`Non c'è la nota ${cmd.index}`, true); break; }
      if (editor.inNote()) { setStatus('Metti prima il cursore nel testo, dove vuoi spostare la nota', true); break; }
      editor.moveNote(id);
      setStatus(`Nota spostata qui (ora può avere un altro numero)`);
      break;
    }
    case 'goNote': { const id = editor.noteIdAt(cmd.index); if (id) editor.focusNote(id); break; }
    case 'italic': editor.restoreSelection(); editor.insertText(cmd.text, { italic: true }); break;
    case 'heading': editor.heading(cmd.text, cmd.level); break;
    case 'style': editor.setStyle(cmd.style); break;
    case 'deleteLastWord': editor.deleteLastWord(); break;
    case 'deleteLastSentence': editor.deleteLastSentence(); break;
    case 'deleteParagraph': editor.deleteParagraph(); break;
    case 'undo': editor.restoreSelection(); document.execCommand('undo'); break;
    case 'redo': editor.restoreSelection(); document.execCommand('redo'); break;
    case 'replace':
      if (!editor.replaceLast(cmd.from, cmd.to)) { setStatus(`«${cmd.from}» non trovato`, true); say(`Non trovo ${cmd.from}`); }
      break;
    case 'read': read(cmd.what); break;
    case 'stop': reader.stop(); break;
    case 'voice': await setVoice(cmd.index); say(`Voce ${cmd.index + 1}`); break;
    case 'sbnSearch': await sbnSearch(cmd.criteria, true); break;
    case 'insertCitation': insertCitation(cmd.index - 1, cmd.page); break;
    case 'check': await checkText(true); break;
    case 'acceptCorrection': acceptCorrection(); break;
    case 'ignoreCorrection': ignoreCorrection(); break;
    case 'save': await save(); break;
    case 'export': await exportIcml(); break;
    case 'pushIndesign': await pushIndesign(); break;
    case 'typography': await typography(); break;
    case 'view': setView(cmd.view); break;
  }
}

// ---------- Catalogo SBN ----------
let lastBooks = [];

async function sbnSearch(criteria, spoken = false) {
  showTab('sbn');
  const form = $('#sbnForm');
  for (const k of ['autore', 'titolo', 'qualsiasi']) form.elements[k].value = criteria[k] || '';
  $('#sbnInfo').className = 'info';
  $('#sbnInfo').textContent = 'Cerco nel catalogo SBN…';
  $('#sbnResults').innerHTML = '';
  try {
    const { total, books, via } = await api.sbnSearch(criteria);
    lastBooks = books;
    $('#sbnInfo').textContent = (total ? `${total} risultati${total > books.length ? `, mostrati i primi ${books.length}` : ''}.` : 'Nessun risultato.') + ` Fonte: ${via}.`;
    $('#sbnResults').innerHTML = books.map((b, i) => {
      const cit = formatCitation(b, settings.citation, {}).runs.map((r) => r.italic ? `<i>${esc(r.text)}</i>` : esc(r.text)).join('');
      return `<li><div class="cit">${cit}</div>
        <div class="meta">${esc([b.pages, b.series, b.isbn && 'ISBN ' + b.isbn].filter(Boolean).join(' · '))}<br>${esc(b.bid)}</div>
        <div class="row"><input placeholder="pagina" data-page="${i}"><button data-ins="${i}">Inserisci in nota</button></div></li>`;
    }).join('');
    if (spoken) {
      if (!total) say('Nessun risultato nel catalogo.');
      else say(`${total} risultati. ` + books.slice(0, 3).map((b, i) => `${i + 1}: ${describe(b).replace(/—/g, ',')}.`).join(' '));
    }
  } catch (e) {
    $('#sbnInfo').className = 'info error';
    $('#sbnInfo').textContent = 'Errore di collegamento a SBN: ' + e.message;
    if (spoken) say('Non riesco a collegarmi al catalogo.');
  }
}

function insertCitation(i, page) {
  const b = lastBooks[i];
  if (!b) { setStatus(`Non c'è il risultato ${i + 1}`, true); return; }
  const ctx = editor.citationContext();
  const { runs, bid } = formatCitation(b, settings.citation, { ...ctx, page });
  editor.insertNote(runs, bid);
  setStatus(`Nota inserita: ${describe(b)}`);
}

$('#sbnForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const criteria = { autore: f.autore.value, titolo: f.titolo.value, qualsiasi: f.qualsiasi.value };
  for (const k of Object.keys(criteria)) if (!criteria[k].trim()) delete criteria[k];
  if (Object.keys(criteria).length) sbnSearch(criteria);
});
$('#sbnResults').addEventListener('click', (e) => {
  const i = e.target.dataset.ins;
  if (i !== undefined) insertCitation(+i, $(`#sbnResults input[data-page="${i}"]`).value.trim() || null);
});

// ---------- Correzione (LanguageTool) ----------
let ltMatches = [];
let ltCurrent = 0;

function blocks() { return [...editor.paragraphs(), ...document.querySelectorAll('#notes .note-text')]; }

async function checkText(spoken = false) {
  showTab('lt');
  const bl = blocks();
  const texts = bl.map((b) => b.textContent);
  $('#ltInfo').className = 'info';
  $('#ltInfo').textContent = 'Controllo in corso…';
  const toMatch = (bi, m) => ({ block: bl[bi], start: m.offset, len: m.length, original: texts[bi].substr(m.offset, m.length),
    message: m.message, suggestions: m.replacements.slice(0, 4).map((r) => r.value), context: texts[bi] });

  // 1) regole di Foldoki per gli errori italiani che LanguageTool spesso non vede (o/ho, a/ha, e/è…)
  const local = texts.flatMap((t, bi) => checkItalian(t).map((m) => toMatch(bi, m)));
  // 2) LanguageTool (ortografia e grammatica generale)
  let lt = [];
  let ltProblem = '';
  try {
    const res = await api.ltCheck(texts.join('\n\n'));
    if (res.missing) ltProblem = 'Correttore LanguageTool non trovato: controllo solo con le regole di base.';
    else {
      const starts = [];
      let pos = 0;
      for (const t of texts) { starts.push(pos); pos += t.length + 2; }
      lt = res.matches.map((m) => {
        const bi = starts.findLastIndex((st) => st <= m.offset);
        return toMatch(bi, { ...m, offset: m.offset - starts[bi] });
      });
    }
  } catch (e) {
    ltProblem = 'LanguageTool non disponibile (' + String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').split('\n')[0] + '): controllo solo con le regole di base.';
  }
  const overlaps = (a, b) => a.block === b.block && a.start < b.start + b.len && b.start < a.start + a.len;
  ltMatches = [...lt, ...local.filter((m) => !lt.some((x) => overlaps(x, m)))]
    .sort((a, b) => bl.indexOf(a.block) - bl.indexOf(b.block) || a.start - b.start);
  ltCurrent = 0;
  renderLt();
  $('#ltInfo').className = ltProblem ? 'info error' : 'info';
  $('#ltInfo').textContent = (ltMatches.length ? `${ltMatches.length} segnalazioni.` : 'Nessun errore trovato.') + (ltProblem ? ' ' + ltProblem : '');
  if (spoken) say(ltMatches.length ? `${ltMatches.length} segnalazioni. Prima: ${ltMatches[0].message}` : 'Nessun errore trovato.');
  if (ltMatches.length) selectMatch(0);
}

function renderLt() {
  $('#ltCount').textContent = ltMatches.length || '';
  $('#ltList').innerHTML = ltMatches.map((m, i) => {
    const a = Math.max(0, m.start - 30), b = m.start + m.len + 30;
    const ctx = esc(m.context.slice(a, m.start)) + '<mark>' + esc(m.original) + '</mark>' + esc(m.context.slice(m.start + m.len, b));
    return `<li data-i="${i}" class="${i === ltCurrent ? 'current' : ''}"><div class="msg">${esc(m.message)}</div>
      <div class="ctx">${a > 0 ? '…' : ''}${ctx}…</div>
      <div class="sugg">${m.suggestions.map((s, k) => `<button data-s="${k}">${esc(s) || '(elimina)'}</button>`).join('')}<button data-ign>Ignora</button></div></li>`;
  }).join('');
}

function selectMatch(i) {
  const m = ltMatches[i];
  if (!m) return;
  ltCurrent = i;
  renderLt();
  editor.selectText(m.block, m.start, m.start + m.len);
}

function applyMatch(i, k = 0) {
  const m = ltMatches[i];
  if (!m) return;
  if (m.block.textContent.substr(m.start, m.len) !== m.original) {
    setStatus('Il testo è cambiato: rilancio il controllo', true);
    return checkText();
  }
  const rep = m.suggestions[k] ?? '';
  editor.selectText(m.block, m.start, m.start + m.len);
  document.execCommand('insertText', false, rep);
  const delta = rep.length - m.len;
  for (const o of ltMatches) if (o !== m && o.block === m.block && o.start > m.start) o.start += delta;
  ltMatches.splice(i, 1);
  afterLtChange(i);
}
function afterLtChange(i) {
  ltCurrent = Math.min(i, ltMatches.length - 1);
  renderLt();
  $('#ltInfo').textContent = ltMatches.length ? `${ltMatches.length} segnalazioni.` : 'Tutto corretto.';
  if (ltMatches.length) selectMatch(ltCurrent);
}
function acceptCorrection() { if (ltMatches[ltCurrent]) applyMatch(ltCurrent, 0); }
function ignoreCorrection() { if (ltMatches[ltCurrent]) { ltMatches.splice(ltCurrent, 1); afterLtChange(ltCurrent); } }

$('#ltList').addEventListener('click', (e) => {
  const li = e.target.closest('li');
  if (!li) return;
  const i = +li.dataset.i;
  if (e.target.dataset.s !== undefined) applyMatch(i, +e.target.dataset.s);
  else if (e.target.hasAttribute('data-ign')) { ltMatches.splice(i, 1); afterLtChange(i); }
  else selectMatch(i);
});
$('#checkBtn').addEventListener('click', () => checkText());

// ---------- Documento ----------
async function save() {
  const p = await api.save(editor.toDoc(), filePath);
  if (p) { filePath = p; setStatus('Salvato: ' + p); }
}
async function open() {
  const r = await api.open();
  if (!r) return;
  filePath = r.filePath;
  editor.load(r.doc);
  $('#docTitle').value = editor.title;
  setStatus('Aperto: ' + r.filePath);
}
async function exportIcml() {
  const p = await api.exportIcml(editor.toDoc());
  if (p) setStatus('Esportato per InDesign: ' + p + ' (in InDesign: File › Inserisci)');
}
async function typography() {
  const cleaned = await api.cleanTypography(editor.toDoc());
  editor.load(cleaned);
  setStatus('Pulizia tipografica applicata');
}
async function pushIndesign() {
  const n = await api.pushToIndesign();
  setStatus(n ? 'Testo segnalato al pannello di InDesign' : 'Il pannello di InDesign non è collegato', !n);
}
function newDoc() {
  editor.load({ title: 'Senza titolo', paragraphs: [] });
  filePath = null;
  $('#docTitle').value = 'Senza titolo';
}

$('#saveBtn').addEventListener('click', save);
$('#openBtn').addEventListener('click', open);
$('#exportBtn').addEventListener('click', exportIcml);
$('#typoBtn').addEventListener('click', typography);
$('#pushBtn').addEventListener('click', pushIndesign);
api.on('menu', (m) => ({ new: newDoc, open, save, export: exportIcml, exportTxt: () => api.exportTxt(editor.toDoc()) })[m]?.());

// ---------- InDesign ----------
api.on('indesign:status', ({ connected }) => {
  const el = $('#idStatus');
  el.classList.toggle('on', connected > 0);
  el.textContent = connected ? 'InDesign: collegato' : 'InDesign: non collegato';
});
api.on('lt:status', ({ state, text, progress }) => {
  if (state === 'preparing' || state === 'starting') showTask('lt', text, progress);
  else if (state === 'ready') endTask('lt', 'Correttore pronto');
  else if (state === 'error') endTask('lt', 'Correttore non avviato', false);
  const el = $('#ltInfo');
  if (state === 'missing') return;
  if (state === 'ready' && ltMatches.length) return;
  el.className = state === 'error' ? 'info error' : 'info';
  el.innerHTML = esc(text + (state === 'preparing' || state === 'starting' ? ` (${Math.round((progress || 0) * 100)}%)…` : '')).replace(/\n/g, '<br>') + (state === 'error' ? `<br><button type="button" id="ltRetry">Riprova</button>` : '');
  $('#ltRetry')?.addEventListener('click', () => checkText());
});
api.on('indesign:text', (text) => {
  editor.restoreSelection();
  text.split(/\r/).forEach((line, i) => { if (i) editor.newParagraph(); if (line) document.execCommand('insertText', false, line); });
  setStatus('Testo ricevuto da InDesign');
});

// ---------- Telefono ----------
async function renderPhone() {
  const p = await api.phonePairing();
  $('#pairQr').src = p.qr;
  $('#pairHosts').textContent = p.hosts.length ? `Questo computer: ${p.name} · ${p.hosts.join(', ')} · porta ${p.port}` : 'Nessuna rete trovata: collega il computer al Wi-Fi.';
  renderDrafts(await api.phoneDrafts());
}
function renderDrafts(list) {
  $('#phoneCount').textContent = list.length || '';
  $('#phoneInfo').textContent = list.length ? 'Bozze ricevute dal telefono:' : 'Nessuna bozza ricevuta per ora.';
  $('#drafts').innerHTML = list.map((d) => `<li><div class="cit">${esc(d.title)}</div>
    <div class="meta">${esc(d.device)} · ${new Date(d.receivedAt).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })} · ${d.words} ${d.words === 1 ? 'parola' : 'parole'} · ${d.notes} ${d.notes === 1 ? 'nota' : 'note'}</div>
    <div class="row"><button data-open="${esc(d.id)}">Apri</button><button data-append="${esc(d.id)}">Aggiungi in fondo</button><button data-del="${esc(d.id)}" class="ghost">Elimina</button></div></li>`).join('');
}
$('#drafts').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.del) return renderDrafts(await api.phoneDeleteDraft(b.dataset.del));
  const id = b.dataset.open || b.dataset.append;
  const draft = await api.phoneDraft(id);
  if (b.dataset.open) {
    const cur = editor.toDoc();
    if (cur.paragraphs.length && !confirm('Il testo aperto verrà sostituito dalla bozza. Continuare? (Salvalo prima, se ti serve.)')) return;
    editor.load(draft);
    filePath = null;
    $('#docTitle').value = editor.title;
    setStatus('Bozza aperta: ' + draft.title);
  } else {
    const cur = editor.toDoc();
    editor.load({ title: cur.title, paragraphs: [...cur.paragraphs, ...draft.paragraphs] });
    $('#docTitle').value = editor.title;
    setStatus('Bozza aggiunta in fondo: ' + draft.title);
  }
});
$('#resetToken').addEventListener('click', async (e) => {
  e.preventDefault();
  if (!confirm('I telefoni già abbinati dovranno inquadrare di nuovo il codice. Continuare?')) return;
  await api.phoneResetToken();
  renderPhone();
});
api.on('phone:drafts', renderDrafts);
api.on('phone:received', (title) => { setStatus(`Nuova bozza dal telefono: ${title}`); say(`Nuova bozza dal telefono.`); });
api.phoneDrafts().then(renderDrafts);

// ---------- Schede ----------
function showTab(name) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { showTab(b.dataset.tab); if (b.dataset.tab === 'settings') renderSettings(); if (b.dataset.tab === 'phone') renderPhone(); }));

// ---------- Tasti rapidi ----------
document.addEventListener('keydown', (e) => {
  if (e.key === 'F2') { e.preventDefault(); toggleMic(); }
  else if (e.key === 'F3') { e.preventDefault(); read(e.shiftKey ? 'paragraph' : 'all'); }
  else if (e.key === 'F4') { e.preventDefault(); checkText(); }
  else if (e.key === 'Escape') reader.stop();
  else if ((e.ctrlKey || e.metaKey) && (e.key === '1' || e.key === '2')) { e.preventDefault(); setView(e.key === '1' ? 'write' : 'pages'); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && !e.shiftKey) { e.preventDefault(); const id = editor.insertNote([]); editor.focusNote(id); }
});

// ---------- Impostazioni ----------
async function renderSettings() {
  const voices = await reader.italianVoices();
  const c = { ...DEFAULT_CITATION, ...settings.citation };
  const t = { ...DEFAULT_TYPO, ...settings.typography };
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
  const voiceSel = (i) => `<select name="voice${i}">${opt('', '(predefinita)', settings.voices.slots[i])}${voices.map((v) => opt(v.voiceURI, `${v.name} (${v.lang})`, settings.voices.slots[i])).join('')}</select>`;
  const chk = (name, on, label) => `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}> ${label}</label>`;
  const inp = (name, val, label, type = 'text') => `<label>${label}<input type="${type}" name="${name}" value="${esc(val)}"></label>`;

  $('#settingsForm').innerHTML = `
  <fieldset><legend>Voci di rilettura</legend>
    <label>Voce 1 ${voiceSel(0)}</label><label>Voce 2 ${voiceSel(1)}</label><label>Voce 3 ${voiceSel(2)}</label>
    ${inp('rate', settings.voices.rate, 'Velocità', 'number')}
    ${chk('readNotes', settings.voices.readNotes, 'Leggi anche le note')}
    ${chk('announce', settings.voices.announce !== false, 'Annuncia a voce risultati e correzioni')}
    <button type="button" id="testVoices">Prova le 3 voci</button>
  </fieldset>
  <fieldset><legend>Dettatura</legend>
    <label>Modello<select name="model">
      ${opt('onnx-community/whisper-base', 'Whisper base (leggero, ~80 MB)', settings.asr.model)}
      ${opt('onnx-community/whisper-small', 'Whisper small (consigliato, ~250 MB)', settings.asr.model)}
      ${opt('onnx-community/whisper-large-v3-turbo', 'Whisper large turbo (migliore, serve GPU)', settings.asr.model)}
    </select></label>
    ${chk('continuous', settings.asr.continuous, 'Ascolto continuo (scrive a ogni pausa)')}
    ${inp('silenceMs', settings.asr.silenceMs, 'Pausa (ms)', 'number')}
    ${chk('spokenPunctuation', settings.asr.spokenPunctuation, 'Punteggiatura detta a parole («virgola», «punto»…)')}
  </fieldset>
  <fieldset><legend>Catalogo SBN</legend>
    <label>Collegamento<select name="sbnMethod">${opt('json', 'OPAC SBN JSON (consigliato)', settings.sbn.method || 'json')}${opt('z3950', 'Z39.50', settings.sbn.method)}</select></label>
    <p class="hint">Se il collegamento scelto non risponde, viene provato l'altro. Le voci qui sotto valgono per Z39.50.</p>
    ${inp('sbnHost', settings.sbn.host, 'Host')}${inp('sbnPort', settings.sbn.port, 'Porta', 'number')}
    ${inp('sbnDb', settings.sbn.database, 'Database')}
    <label>Formato<select name="sbnSyntax">${opt('UNIMARC', 'UNIMARC', settings.sbn.syntax)}${opt('MARC21', 'MARC21', settings.sbn.syntax)}</select></label>
    ${inp('sbnMax', settings.sbn.max, 'Risultati', 'number')}
  </fieldset>
  <fieldset><legend>Norme per le citazioni</legend>
    ${inp('template', c.template, 'Modello')}
    ${inp('shortTemplate', c.shortTemplate, 'Forma breve')}
    <label>Autori<select name="authorStyle">${opt('iniziale', 'I. Calvino', c.authorStyle)}${opt('esteso', 'Italo Calvino', c.authorStyle)}${opt('maiuscoletto', 'CALVINO, Italo', c.authorStyle)}</select></label>
    <label>Citazioni ripetute<select name="repeated">${opt('ibid', 'Ibid. / forma breve cit.', c.repeated)}${opt('ivi', 'Ivi / forma breve cit.', c.repeated)}${opt('nessuna', 'Sempre per esteso', c.repeated)}</select></label>
    <p class="hint">Campi: {autori} {titolo} {curatela} {edizione} {luogo} {editore} {anno} {collana} {pagine}. Tra *asterischi* = corsivo.</p>
  </fieldset>
  <fieldset><legend>Tipografia</legend>
    <label>Virgolette<select name="quotes">${opt('caporali', '« caporali »', t.quotes)}${opt('alte', '“ alte ”', t.quotes)}</select></label>
    ${chk('dash', t.dash, 'Trattino lungo negli incisi')}${chk('ellipsis', t.ellipsis, 'Puntini di sospensione …')}
    ${chk('apostrophe', t.apostrophe, 'Apostrofo tipografico ’')}${chk('nbsp', t.nbsp, 'Spazi non separabili (p. 12, I. Calvino)')}
    ${chk('accents', t.accents, 'Correggi accenti (perchè → perché, E\' → È)')}
  </fieldset>
  <fieldset><legend>Stili di InDesign</legend>
    ${inp('stBody', settings.styles.body, 'Corpo')}${inp('stH1', settings.styles.h1, 'Titolo 1')}${inp('stH2', settings.styles.h2, 'Titolo 2')}
    ${inp('stQuote', settings.styles.quote, 'Citazione')}${inp('stNote', settings.styles.noteParagraph, 'Note')}${inp('stItalic', settings.styles.italic, 'Corsivo (carattere)')}
    <p class="hint">Usa gli stessi nomi del modello InDesign dell'editore.</p>
  </fieldset>
  <fieldset><legend>LanguageTool</legend>${inp('ltUrl', settings.languageTool.url, 'Indirizzo')}</fieldset>
  <button class="primary" type="submit">Salva impostazioni</button>`;

  $('#testVoices').addEventListener('click', async () => {
    const f = $('#settingsForm').elements;
    for (let i = 0; i < 3; i++) {
      await reader.read([{ text: `Questa è la voce ${i + 1}.` }], { voiceURI: f['voice' + i].value, rate: +f.rate.value || 1 });
    }
  });
}

$('#settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const oldModel = settings.asr.model;
  settings = await api.setSettings({
    ...settings,
    voices: { ...settings.voices, slots: [f.voice0.value, f.voice1.value, f.voice2.value], rate: +f.rate.value || 1, readNotes: f.readNotes.checked, announce: f.announce.checked },
    asr: { ...settings.asr, model: f.model.value, continuous: f.continuous.checked, silenceMs: +f.silenceMs.value || 1200, spokenPunctuation: f.spokenPunctuation.checked },
    sbn: { method: f.sbnMethod.value, host: f.sbnHost.value, port: +f.sbnPort.value, database: f.sbnDb.value, syntax: f.sbnSyntax.value, max: +f.sbnMax.value || 10 },
    citation: { template: f.template.value, shortTemplate: f.shortTemplate.value, authorStyle: f.authorStyle.value, repeated: f.repeated.value },
    typography: { quotes: f.quotes.value, dash: f.dash.checked, ellipsis: f.ellipsis.checked, apostrophe: f.apostrophe.checked, nbsp: f.nbsp.checked, accents: f.accents.checked },
    styles: { body: f.stBody.value, h1: f.stH1.value, h2: f.stH2.value, quote: f.stQuote.value, noteParagraph: f.stNote.value, italic: f.stItalic.value },
    languageTool: { ...settings.languageTool, url: f.ltUrl.value },
    layout: settings.layout,
  });
  if (settings.asr.model !== oldModel) setStatus('Nuovo modello di dettatura: riavvia il programma per usarlo');
  else setStatus('Impostazioni salvate');
  editor.onChange();
});

// voci predefinite: le prime tre italiane disponibili
if (!settings.voices.slots.some(Boolean)) {
  const v = await reader.italianVoices();
  settings.voices.slots = [0, 1, 2].map((i) => v[i]?.voiceURI || v[0]?.voiceURI || '');
  settings = await api.setSettings(settings);
}
window.__ev = { run, editor, handleSpeech, insertCitation, sbnSearch, settings: () => settings };
editor.onChange();
setStatus('Pronto. Premi F2 o di\' «a capo», «nota…», «cerca in SBN…»');
