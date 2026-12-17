// Schermata di scrittura: dettatura, comandi vocali, note, SBN, correzione, invio al computer.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View, Share } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { parseCommand, isHallucination, applySpokenPunctuation, splitTrailingNewline } from '../../src/shared/commands.mjs';
import { applyCommand, notesOf, plain, toEditable, fromEditable, replaceRange, addNote, citationContext } from '../../src/shared/docmodel.mjs';
import { checkItalian } from '../../src/shared/italian-rules.mjs';
import { searchJson } from '../../src/shared/opacjson.mjs';
import { formatCitation, describe } from '../../src/shared/citation.mjs';
import { useDictation } from './dictation';
import * as TTS from './tts';
import { sendDraft } from './sync';
import { Btn, Sheet } from './ui';
import { C, SERIF, SUP } from './theme';

const STYLES = [['body', 'Corpo'], ['h1', 'Titolo 1'], ['h2', 'Titolo 2'], ['quote', 'Citazione']];
const LABELS = {
  text: 'Testo', newParagraph: 'A capo', note: 'Nota', openNote: 'Apri nota', closeNote: 'Chiudi nota', heading: 'Titolo',
  italic: 'Corsivo', deleteLastWord: 'Cancella parola', deleteLastSentence: 'Cancella frase', deleteParagraph: 'Cancella paragrafo',
  replace: 'Sostituisci', undo: 'Annulla', redo: 'Ripristina', read: 'Rileggi', stop: 'Stop', voice: 'Voce', sbnSearch: 'Cerca in SBN',
  insertCitation: 'Citazione', check: 'Correggi', acceptCorrection: 'Accetta', ignoreCorrection: 'Ignora', deleteNote: 'Elimina nota',
  moveNote: 'Sposta nota', goNote: 'Vai alla nota', style: 'Stile', punctuation: 'Punteggiatura', sendToComputer: 'Invia al computer', save: 'Salva',
};

export default function Editor({ draft, settings, voices, onChange, onBack, onOpenSettings }) {
  const insets = useSafeAreaInsets();
  const [doc, setDoc] = useState(draft.doc);
  const [title, setTitle] = useState(draft.title);
  const [cur, setCur] = useState({ p: Math.max(0, draft.doc.paragraphs.length - 1), note: null });
  const undo = useRef([]);
  const redo = useRef([]);
  const [sheet, setSheet] = useState(null);
  const [edit, setEdit] = useState(null);       // { kind: 'para'|'note', index, text, style }
  const [toast, setToast] = useState('');
  const [heard, setHeard] = useState(null);     // { label, text }
  const [reading, setReading] = useState(-1);
  const [active, setActive] = useState(settings.active || 0);
  const [sbn, setSbn] = useState({ q: '', busy: false, total: 0, books: [], error: '', pages: {} });
  const [checks, setChecks] = useState([]);
  const scroll = useRef(null);
  const st = useRef({});
  st.current = { doc, cur, title, sbn, checks, active };

  // salvataggio automatico
  useEffect(() => { const t = setTimeout(() => onChange({ ...draft, title, doc, updatedAt: Date.now() }), 400); return () => clearTimeout(t); }, [doc, title]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t); }, [toast]);

  const notes = useMemo(() => notesOf(doc), [doc]);
  const commit = (d, c) => {
    undo.current.push({ doc: st.current.doc, cur: st.current.cur });
    if (undo.current.length > 100) undo.current.shift();
    redo.current = [];
    setDoc(d);
    if (c) setCur(c);
  };

  const dict = useDictation((t) => handleSpeech(t));
  const voiceId = () => settings.voices[st.current.active] || undefined;

  const say = (text) => {
    if (settings.announce === false) return;
    dict.pause();
    TTS.speakAll([text], { voice: voiceId(), rate: settings.rate, onEnd: () => dict.resume() });
  };

  // ---------- Rilettura ----------
  const read = (what) => {
    const d = st.current.doc;
    const idx = what === 'paragraph' ? [st.current.cur.p] : d.paragraphs.map((_, i) => i);
    const texts = idx.map((i) => {
      const p = d.paragraphs[i];
      if (!settings.readNotes) return plain(p.runs);
      return p.runs.map((r) => (r.note ? ` (nota: ${plain(r.note.runs)}) ` : r.text)).join('');
    });
    dict.pause();
    TTS.speakAll(texts, { voice: voiceId(), rate: settings.rate, onItem: (k) => setReading(idx[k]), onEnd: () => { setReading(-1); dict.resume(); } });
  };
  const stopReading = () => { TTS.stop(); setReading(-1); };

  // ---------- SBN ----------
  const runSbn = async (criteria, spoken) => {
    setSheet('sbn');
    setSbn((x) => ({ ...x, busy: true, error: '', books: [] }));
    try {
      const r = await searchJson(criteria, { max: 8 });
      setSbn((x) => ({ ...x, busy: false, total: r.total, books: r.books }));
      if (spoken) say(r.total ? `${r.total} risultati. ` + r.books.slice(0, 3).map((b, i) => `${i + 1}: ${describe(b).replace(/—/g, ',')}.`).join(' ') : 'Nessun risultato.');
    } catch (e) {
      setSbn((x) => ({ ...x, busy: false, error: 'Catalogo non raggiungibile: serve la connessione a internet.' }));
      if (spoken) say('Non riesco a collegarmi al catalogo.');
    }
  };
  const insertCitation = (i, page) => {
    const b = st.current.sbn.books[i];
    if (!b) { setToast(`Non c'è il risultato ${i + 1}`); return; }
    const c = { ...st.current.cur, note: null };
    const { runs, bid } = formatCitation(b, settings.citation, { ...citationContext(st.current.doc, c), page });
    commit(addNote(st.current.doc, c, runs, bid).doc, c);
    setToast('Nota inserita: ' + describe(b));
    setSheet(null);
  };

  // ---------- Correzione ----------
  const runCheck = (spoken) => {
    const d = st.current.doc;
    const list = [];
    d.paragraphs.forEach((p, pi) => checkItalian(plain(p.runs)).forEach((m) => list.push({ ...m, pi, note: null, ctx: plain(p.runs) })));
    notesOf(d).forEach((n) => checkItalian(plain(n.note.runs)).forEach((m) => list.push({ ...m, pi: n.pi, note: n.n, ctx: plain(n.note.runs) })));
    setChecks(list);
    setSheet('check');
    if (spoken) say(list.length ? `${list.length} segnalazioni. Prima: ${list[0].message}` : 'Nessun errore trovato.');
  };
  const applyCheck = (k, rep) => {
    const m = st.current.checks[k];
    const d = replaceRange(st.current.doc, m.pi, m.offset, m.length, rep, m.note);
    if (d) commit(d);
    const rest = st.current.checks.filter((_, i) => i !== k).map((x) => (x.pi === m.pi && x.note === m.note && x.offset > m.offset ? { ...x, offset: x.offset + rep.length - m.length } : x));
    setChecks(rest);
  };

  // ---------- Invio al computer ----------
  const send = async () => {
    if (!settings.pairing) { Alert.alert('Telefono non collegato', 'Abbina prima il computer: Impostazioni › Collega al computer.'); return; }
    setToast('Invio a ' + settings.pairing.name + '…');
    try {
      await sendDraft(settings.pairing, { id: draft.id, title: st.current.title, doc: st.current.doc }, settings.device);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setToast('Inviata a ' + settings.pairing.name);
      say('Bozza inviata al computer.');
    } catch (e) {
      setToast(e.message);
    }
  };
  const shareFile = async () => {
    try {
      const f = new File(Paths.cache, `${(st.current.title || 'bozza').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'bozza'}.evoc`);
      f.create({ overwrite: true });
      await f.write(JSON.stringify({ format: 'editor-vocale', version: 1, doc: { ...st.current.doc, title: st.current.title } }, null, 2));
      await Sharing.shareAsync(f.uri, { dialogTitle: 'Invia la bozza', mimeType: 'application/json' });
    } catch (e) { setToast('Condivisione non riuscita: ' + e.message); }
  };

  // ---------- Comandi vocali ----------
  function handleSpeech(raw) {
    if (isHallucination(raw)) return;
    const cmd = parseCommand(raw);
    // su Android il riconoscimento non mette la punteggiatura: si detta («virgola», «punto»…)
    if (!dict.punctuates && (cmd.type === 'text' || cmd.type === 'note')) cmd.text = applySpokenPunctuation(cmd.text);
    setHeard({ label: LABELS[cmd.type] || cmd.type, text: raw });
    if (cmd.type === 'text') {
      const sp = splitTrailingNewline(cmd.text);   // «… punto e a capo»
      run({ ...cmd, text: sp.text });
      if (sp.newParagraph) setTimeout(() => run({ type: 'newParagraph' }), 0);
      return;
    }
    run(cmd);
  }
  function run(cmd) {
    const { doc: d, cur: c } = st.current;
    switch (cmd.type) {
      case 'read': return read(cmd.what === 'paragraph' ? 'paragraph' : 'all');
      case 'stop': return stopReading();
      case 'voice': setActive(cmd.index); return say(`Voce ${cmd.index + 1}`);
      case 'undo': { const u = undo.current.pop(); if (u) { redo.current.push({ doc: d, cur: c }); setDoc(u.doc); setCur(u.cur); } return; }
      case 'redo': { const r = redo.current.pop(); if (r) { undo.current.push({ doc: d, cur: c }); setDoc(r.doc); setCur(r.cur); } return; }
      case 'sbnSearch': setSbn((x) => ({ ...x, q: Object.values(cmd.criteria).join(' ') })); return runSbn(cmd.criteria, true);
      case 'insertCitation': return insertCitation(cmd.index - 1, cmd.page);
      case 'check': return runCheck(true);
      case 'acceptCorrection': if (st.current.checks[0]) applyCheck(0, st.current.checks[0].replacements[0].value); return;
      case 'ignoreCorrection': setChecks((x) => x.slice(1)); return;
      case 'save': return setToast('Le bozze si salvano da sole');
      case 'sendToComputer': case 'pushIndesign': return send();
      case 'export': case 'view': case 'typography': return setToast('Questo si fa da Foldoki Editor sul computer');
      default: {
        const r = applyCommand(d, c, cmd);
        if (!r) return;
        if (r.info) setToast(r.info);
        if (r.doc !== d) commit(r.doc, r.cur); else setCur(r.cur);
        if (cmd.type === 'text' || cmd.type === 'newParagraph') setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
      }
    }
  }

  // ---------- Modifica a mano ----------
  const openEditPara = (pi) => {
    const before = notesOf(doc).filter((x) => x.pi < pi).length + 1;
    setEdit({ kind: 'para', index: pi, text: toEditable(doc.paragraphs[pi].runs, before), style: doc.paragraphs[pi].style, first: before });
  };
  const openEditNote = (n) => setEdit({ kind: 'note', index: n, text: toEditable(notes[n - 1].note.runs) });
  const saveEdit = () => {
    const d = JSON.parse(JSON.stringify(doc));
    if (edit.kind === 'para') {
      const nums = {};
      let k = edit.first;
      for (const r of d.paragraphs[edit.index].runs) if (r.note) nums[k++] = r.note;
      d.paragraphs[edit.index].runs = fromEditable(edit.text, nums);
      d.paragraphs[edit.index].style = edit.style;
    } else {
      const x = notesOf(d)[edit.index - 1];
      x.note.runs = fromEditable(edit.text, {});
    }
    commit(d);
    setEdit(null);
  };
  const editAction = (cmd) => { run(cmd); setEdit(null); };

  // ---------- Disegno ----------
  const micState = dict.listening ? (dict.interim ? 'hearing' : 'listening') : dict.wanted.current ? 'paused' : 'off';
  let noteNo = 0;
  return (
    <View style={[st_.root, { paddingTop: insets.top }]}>
      <View style={st_.header}>
        <Pressable onPress={() => { dict.stop(); stopReading(); onBack(); }} hitSlop={10}><Text style={st_.back}>‹ Bozze</Text></Pressable>
        <TextInput style={st_.title} value={title} onChangeText={setTitle} placeholder="Titolo" placeholderTextColor={C.faint} />
        <Pressable onPress={send} hitSlop={10} style={st_.sendBtn}><Text style={st_.sendText}>Invia ⇪</Text></Pressable>
      </View>

      <ScrollView ref={scroll} style={st_.desk} contentContainerStyle={{ padding: 14, paddingBottom: 40 }}>
        <View style={st_.paper}>
          {doc.paragraphs.map((p, pi) => (
            <Pressable key={pi} onPress={() => setCur({ p: pi, note: null })} onLongPress={() => openEditPara(pi)} delayLongPress={350}
              style={[st_.para, cur.p === pi && !cur.note && st_.paraCur, reading === pi && st_.paraRead]}>
              <Text style={[st_.text, st_[p.style]]}>
                {p.runs.length === 0 && <Text style={st_.placeholder}>{pi === 0 && doc.paragraphs.length === 1 ? 'Tocca il microfono e inizia a parlare…' : ' '}</Text>}
                {p.runs.map((r, ri) => {
                  if (!r.note) return <Text key={ri} style={r.italic && { fontStyle: 'italic' }}>{r.text}</Text>;
                  const num = ++noteNo;
                  return <Text key={ri} style={st_.ref} onPress={() => openEditNote(num)}>{SUP(num)}</Text>;
                })}
              </Text>
            </Pressable>
          ))}
          {notes.length > 0 && (
            <View style={st_.notes}>
              <View style={st_.rule} />
              {notes.map((n) => (
                <Pressable key={n.n} onPress={() => openEditNote(n.n)} style={[st_.note, cur.note === n.n && st_.noteCur]}>
                  <Text style={st_.noteText}>
                    <Text style={st_.noteNum}>{n.n}  </Text>
                    {n.note.runs.length ? n.note.runs.map((r, i) => <Text key={i} style={r.italic && { fontStyle: 'italic' }}>{r.text}</Text>) : <Text style={st_.placeholder}>Detta la nota… poi «chiudi nota»</Text>}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
        <Text style={st_.hint}>Tocca un paragrafo per scrivere lì · tienilo premuto per modificarlo · tocca una nota per correggerla</Text>
      </ScrollView>

      {/* barra di ascolto */}
      <View style={st_.heardBar}>
        {dict.interim ? <Text style={st_.interim} numberOfLines={2}>«{dict.interim}»</Text>
          : toast ? <Text style={st_.toast} numberOfLines={2}>{toast}</Text>
            : dict.error ? <Text style={[st_.toast, { color: C.rec }]} numberOfLines={2}>{dict.error}</Text>
              : heard ? <Text style={st_.heard} numberOfLines={1}><Text style={{ color: C.orange, fontWeight: '700' }}>{heard.label}</Text>  «{heard.text}»</Text>
                : <Text style={st_.heard}>{cur.note ? `Stai scrivendo nella nota ${cur.note}` : dict.punctuates ? 'Di\' «a capo», «nota…», «cerca in SBN…», «rileggi»' : 'Detta anche la punteggiatura: «virgola», «punto», «a capo»'}</Text>}
      </View>

      <View style={[st_.dock, { paddingBottom: insets.bottom + 10 }]}>
        <View style={st_.dockSide}>
          <Pressable onPress={() => (reading >= 0 ? stopReading() : read('all'))} style={st_.round}><Text style={st_.roundText}>{reading >= 0 ? '■' : '▶'}</Text></Pressable>
          <View style={st_.seg}>
            {[0, 1, 2].map((i) => (
              <Pressable key={i} onPress={() => setActive(i)} style={[st_.segBtn, active === i && st_.segOn]}><Text style={[st_.segText, active === i && { color: '#ffd9cf' }]}>{i + 1}</Text></Pressable>
            ))}
          </View>
        </View>
        <Pressable onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); dict.toggle(); }}
          style={[st_.mic, micState !== 'off' && st_.micOn, micState === 'hearing' && st_.micHear]}>
          <Text style={st_.micIcon}>{micState === 'off' ? '●' : '■'}</Text>
          <Text style={st_.micLabel}>{micState === 'off' ? 'Detta' : micState === 'paused' ? 'In pausa' : 'Ascolto'}</Text>
        </Pressable>
        <View style={[st_.dockSide, { alignItems: 'flex-end' }]}>
          <Pressable onPress={() => setSheet('tools')} style={st_.round}><Text style={st_.roundText}>⋯</Text></Pressable>
        </View>
      </View>

      {/* Strumenti */}
      <Sheet visible={sheet === 'tools'} title="Strumenti" onClose={() => setSheet(null)}>
        <View style={st_.grid}>
          {[
            ['Nuova nota', () => { run({ type: 'openNote' }); setSheet(null); }],
            ['A capo', () => { run({ type: 'newParagraph' }); setSheet(null); }],
            ['Cerca in SBN', () => setSheet('sbn')],
            ['Correggi', () => runCheck(false)],
            ['Annulla', () => run({ type: 'undo' })],
            ['Ripristina', () => run({ type: 'redo' })],
            ['Invia al computer', () => { setSheet(null); send(); }],
            ['Condividi file', () => { setSheet(null); shareFile(); }],
            ['Comandi vocali', () => setSheet('help')],
            ['Impostazioni', () => { setSheet(null); onOpenSettings(); }],
          ].map(([l, f]) => <Btn key={l} label={l} onPress={f} style={st_.gridBtn} />)}
        </View>
      </Sheet>

      {/* Catalogo SBN */}
      <Sheet visible={sheet === 'sbn'} title="Catalogo SBN" onClose={() => setSheet(null)}>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
          <TextInput style={[st_.input, { flex: 1 }]} value={sbn.q} onChangeText={(q) => setSbn((x) => ({ ...x, q }))} placeholder="Autore, titolo…" placeholderTextColor={C.faint}
            returnKeyType="search" onSubmitEditing={() => sbn.q.trim() && runSbn({ qualsiasi: sbn.q }, false)} />
          <Btn label="Cerca" kind="accent" onPress={() => sbn.q.trim() && runSbn({ qualsiasi: sbn.q }, false)} />
        </View>
        {sbn.busy && <Text style={st_.info}>Cerco nel catalogo…</Text>}
        {!!sbn.error && <Text style={[st_.info, { color: C.rec }]}>{sbn.error}</Text>}
        {!sbn.busy && sbn.books.length > 0 && <Text style={st_.info}>{sbn.total} risultati. La pagina è quella del passo che citi (facoltativa).</Text>}
        {sbn.books.map((b, i) => {
          const cit = formatCitation(b, settings.citation, {}).runs;
          return (
            <View key={b.bid + i} style={st_.card}>
              <Text style={st_.cardText}><Text style={{ color: C.orange, fontWeight: '700' }}>{i + 1}  </Text>{cit.map((r, k) => <Text key={k} style={r.italic && { fontStyle: 'italic' }}>{r.text}</Text>)}</Text>
              <Text style={st_.meta}>{[b.pages, b.series, b.bid].filter(Boolean).join(' · ')}</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <TextInput style={[st_.input, { width: 90 }]} placeholder="pagina" placeholderTextColor={C.faint} value={sbn.pages[i] || ''}
                  onChangeText={(v) => setSbn((x) => ({ ...x, pages: { ...x.pages, [i]: v } }))} />
                <Btn label="Inserisci in nota" small onPress={() => insertCitation(i, (sbn.pages[i] || '').trim() || null)} />
              </View>
            </View>
          );
        })}
      </Sheet>

      {/* Correzioni */}
      <Sheet visible={sheet === 'check'} title={`Correzioni${checks.length ? ' · ' + checks.length : ''}`} onClose={() => setSheet(null)}>
        {checks.length === 0 && <Text style={st_.info}>Nessun errore trovato. Il controllo completo (LanguageTool) si fa sul computer.</Text>}
        {checks.map((m, k) => (
          <View key={k} style={st_.card}>
            <Text style={st_.cardTitle}>{m.message}</Text>
            <Text style={st_.cardText}>…{m.ctx.slice(Math.max(0, m.offset - 25), m.offset)}<Text style={st_.err}>{m.ctx.substr(m.offset, m.length)}</Text>{m.ctx.slice(m.offset + m.length, m.offset + m.length + 25)}…</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              {m.replacements.map((r) => <Btn key={r.value} label={r.value} small kind="accent" onPress={() => applyCheck(k, r.value)} />)}
              <Btn label="Ignora" small kind="ghost" onPress={() => setChecks((x) => x.filter((_, i) => i !== k))} />
            </View>
          </View>
        ))}
      </Sheet>

      {/* Comandi */}
      <Sheet visible={sheet === 'help'} title="Comandi vocali" onClose={() => setSheet(null)}>
        {[
          ['«A capo»', 'nuovo paragrafo'], ['«Titolo …» / «Sottotitolo …»', 'titolo'], ['«Corsivo …»', 'testo in corsivo'],
          ['«Nota …»', 'nota con quel testo'], ['«Apri nota» / «Chiudi nota»', 'detta dentro una nota'],
          ['«Cancella la nota 3» / «Sposta la nota 3»', 'note'], ['«Cerca in SBN …»', 'catalogo'], ['«Inserisci il primo pagina 45»', 'citazione in nota'],
          ['«Cancella l\'ultima parola / frase»', ''], ['«Sostituisci X con Y»', ''], ['«Annulla» / «Ripristina»', ''],
          ['«Correggi» / «Accetta» / «Ignora»', ''], ['«Rileggi» / «Rileggi il paragrafo»', ''], ['«Voce uno / due / tre»', ''],
          ['«Invia al computer»', 'passa la bozza a Foldoki Editor'],
        ].map(([a, b]) => <View key={a} style={st_.helpRow}><Text style={st_.helpA}>{a}</Text><Text style={st_.helpB}>{b}</Text></View>)}
      </Sheet>

      {/* Modifica a mano */}
      <Sheet visible={!!edit} title={edit?.kind === 'note' ? `Nota ${edit.index}` : 'Paragrafo'} onClose={() => setEdit(null)}>
        {edit && (
          <View>
            {edit.kind === 'para' && (
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
                {STYLES.map(([k, l]) => <Btn key={k} label={l} small kind={edit.style === k ? 'accent' : 'plain'} onPress={() => setEdit({ ...edit, style: k })} />)}
              </View>
            )}
            <TextInput style={[st_.input, st_.editBox]} multiline value={edit.text} onChangeText={(text) => setEdit({ ...edit, text })} autoFocus />
            <Text style={st_.info}>Il corsivo va tra *asterischi*; le note sono [1], [2]…</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
              <Btn label="Salva" kind="accent" onPress={saveEdit} />
              {edit.kind === 'note' && <Btn label="Scrivi qui con la voce" onPress={() => { setCur({ ...cur, note: edit.index }); setEdit(null); }} />}
              {edit.kind === 'note' && <Btn label="Sposta nel paragrafo corrente" onPress={() => editAction({ type: 'moveNote', index: edit.index })} />}
              {edit.kind === 'note' && <Btn label="Elimina nota" kind="danger" onPress={() => editAction({ type: 'deleteNote', index: edit.index })} />}
              {edit.kind === 'para' && <Btn label="Elimina paragrafo" kind="danger" onPress={() => { setCur({ p: edit.index, note: null }); st.current.cur = { p: edit.index, note: null }; editAction({ type: 'deleteParagraph' }); }} />}
            </View>
          </View>
        )}
      </Sheet>
    </View>
  );
}

const st_ = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.chrome },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: C.chrome, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  back: { color: C.orange, fontSize: 16 },
  title: { flex: 1, minWidth: 0, color: C.text, fontSize: 16, fontWeight: '600', paddingVertical: 4 },
  sendBtn: { flexShrink: 0, backgroundColor: C.coral, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  sendText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  desk: { flex: 1, backgroundColor: C.desk },
  paper: { backgroundColor: C.paper, borderRadius: 3, paddingHorizontal: 22, paddingVertical: 26, minHeight: 420,
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  para: { borderLeftWidth: 2, borderLeftColor: 'transparent', paddingLeft: 8, marginLeft: -10, marginBottom: 6 },
  paraCur: { borderLeftColor: C.coral },
  paraRead: { backgroundColor: '#FDF0D2' },
  text: { fontFamily: SERIF, fontSize: 17, lineHeight: 26, color: C.ink },
  body: {},
  h1: { fontSize: 25, lineHeight: 31, marginVertical: 6 },
  h2: { fontSize: 19, fontStyle: 'italic', marginTop: 8 },
  quote: { fontSize: 15, marginHorizontal: 14 },
  placeholder: { color: '#B5AEA6', fontStyle: 'italic' },
  ref: { color: C.coral, fontFamily: 'System', fontWeight: '700' },
  notes: { marginTop: 22 },
  rule: { width: '32%', height: StyleSheet.hairlineWidth * 2, backgroundColor: C.rule, marginBottom: 8 },
  note: { paddingVertical: 3, borderRadius: 3 },
  noteCur: { backgroundColor: C.coralSoft },
  noteText: { fontFamily: SERIF, fontSize: 13, lineHeight: 18, color: C.ink },
  noteNum: { color: C.coral, fontWeight: '700', fontFamily: 'System', fontSize: 11 },
  hint: { textAlign: 'center', color: '#9A928A', fontSize: 11.5, marginTop: 12, marginHorizontal: 20 },
  heardBar: { backgroundColor: C.chrome2, paddingHorizontal: 16, paddingVertical: 9, minHeight: 40, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  interim: { color: C.text, fontSize: 14, fontStyle: 'italic' },
  toast: { color: C.text, fontSize: 13.5 },
  heard: { color: C.dim, fontSize: 13 },
  dock: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 10, backgroundColor: C.chrome },
  dockSide: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.chrome3, alignItems: 'center', justifyContent: 'center' },
  roundText: { color: C.text, fontSize: 17 },
  seg: { flexDirection: 'row', backgroundColor: C.chrome3, borderRadius: 10, padding: 2 },
  segBtn: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8 },
  segOn: { backgroundColor: '#5a3a33' },
  segText: { color: C.dim, fontWeight: '700', fontSize: 13 },
  mic: { width: 92, height: 92, borderRadius: 46, backgroundColor: C.coral, alignItems: 'center', justifyContent: 'center',
    shadowColor: C.coral, shadowOpacity: 0.45, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  micOn: { backgroundColor: '#C9412D', borderWidth: 4, borderColor: '#F7B4A6' },
  micHear: { borderColor: '#FFE2DA', transform: [{ scale: 1.05 }] },
  micIcon: { color: '#fff', fontSize: 24 },
  micLabel: { color: '#fff', fontWeight: '700', fontSize: 13, marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gridBtn: { width: '48%' },
  input: { backgroundColor: C.chrome, color: C.text, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 9, fontSize: 15, borderWidth: 1, borderColor: C.line },
  editBox: { minHeight: 140, textAlignVertical: 'top', fontFamily: SERIF, fontSize: 16, lineHeight: 23 },
  info: { color: C.dim, fontSize: 13, marginVertical: 6 },
  card: { backgroundColor: C.chrome3, borderRadius: 10, padding: 12, marginBottom: 8 },
  cardTitle: { color: C.text, fontWeight: '700', marginBottom: 4 },
  cardText: { color: '#eee', fontFamily: SERIF, fontSize: 15, lineHeight: 21 },
  meta: { color: C.faint, fontSize: 11.5, marginTop: 4 },
  err: { color: '#FFB3A6', textDecorationLine: 'underline' },
  helpRow: { paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#444' },
  helpA: { color: C.text, fontFamily: SERIF, fontSize: 15 },
  helpB: { color: C.dim, fontSize: 12.5 },
});
