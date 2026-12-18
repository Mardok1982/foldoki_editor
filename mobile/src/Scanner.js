// Testo da PDF e da foto di pagine: estrazione diretta dai PDF digitali,
// riconoscimento ottico (sul telefono) per scansioni e fotografie.
import { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import { extractTextFromImage, isSupported as ocrSupported } from 'expo-text-extractor';
import { linesToParagraphs, ocrToParagraphs } from '../../src/shared/ocrtext.mjs';
import { Btn, Sheet } from './ui';
import { C, SERIF } from './theme';

const WebView = Platform.OS === 'web' ? null : require('react-native-webview').WebView;

async function ocrFile(uri) {
  if (!ocrSupported) throw new Error('Il riconoscimento del testo non è disponibile su questo telefono.');
  const texts = await extractTextFromImage(uri);
  // Android (ML Kit) restituisce blocchi ≈ paragrafi; iPhone (Vision) restituisce righe
  return ocrToParagraphs(texts, { blocksAreParagraphs: Platform.OS === 'android' });
}

export default function Scanner({ visible, onClose, onUse }) {
  const web = useRef(null);
  const [stage, setStage] = useState('menu');      // menu | loading | range | working | result | error
  const [msg, setMsg] = useState('');
  const [info, setInfo] = useState({ name: '', pages: 0, labels: null });
  const [range, setRange] = useState({ from: '1', to: '1' });
  const [progress, setProgress] = useState({ done: 0, total: 0, ocr: 0 });
  const [items, setItems] = useState([]);           // [{ page, label, paragraphs, ocr }]
  const [markPages, setMarkPages] = useState(true);
  const [text, setText] = useState(null);           // testo modificato a mano nel risultato
  const pending = useRef(null);
  const html = useMemo(() => (visible && WebView ? require('./pdfHtml').pdfHtml() : null), [visible]);
  const ready = useRef(null);
  if (visible && WebView && !ready.current) ready.current = new Promise((r) => { pending.current = r; });

  const reset = () => { setStage('menu'); setItems([]); setText(null); setMsg(''); setProgress({ done: 0, total: 0, ocr: 0 }); };
  const close = () => { try { web.current?.injectJavaScript('cancelExtract(); true;'); } catch { /* ignora */ } ready.current = null; reset(); onClose(); };
  const fail = (m) => { setMsg(m); setStage('error'); };

  const labelOf = (p) => info.labels?.[p - 1] || String(p);

  // ---------- PDF ----------
  const pickPdf = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    setStage('loading');
    setMsg('Apro ' + a.name + '…');
    try {
      const b64 = await new File(a.uri).base64();
      await ready.current;
      for (let i = 0; i < b64.length; i += 400000) web.current.injectJavaScript(`addChunk(${JSON.stringify(b64.slice(i, i + 400000))}); true;`);
      web.current.injectJavaScript('openPdf(); true;');
      setInfo((x) => ({ ...x, name: a.name.replace(/\.pdf$/i, '') }));
    } catch (e) { fail('Non riesco a leggere il file: ' + e.message); }
  };

  const startExtract = () => {
    const from = Math.max(1, Math.min(info.pages, parseInt(range.from, 10) || 1));
    const to = Math.max(from, Math.min(info.pages, parseInt(range.to, 10) || info.pages));
    setItems([]);
    setText(null);
    setProgress({ done: 0, total: to - from + 1, ocr: 0 });
    setStage('working');
    web.current.injectJavaScript(`extract(${from}, ${to}); true;`);
  };

  const onMessage = async (e) => {
    let m;
    try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.type === 'ready') pending.current?.();
    else if (m.type === 'opened') {
      setInfo((x) => ({ ...x, pages: m.pages, labels: m.labels }));
      setRange({ from: '1', to: String(Math.min(m.pages, 40)) });
      setStage('range');
    } else if (m.type === 'error') fail(m.message);
    else if (m.type === 'page') {
      setItems((x) => [...x, { page: m.page, paragraphs: linesToParagraphs(m.lines), ocr: false }]);
      setProgress((p) => ({ ...p, done: p.done + 1 }));
    } else if (m.type === 'image') {
      // pagina scansionata: riconoscimento ottico sul telefono
      let paragraphs = [];
      const f = new File(Paths.cache, `foldoki-pagina-${m.page}.jpg`);
      try {
        f.create({ overwrite: true });
        f.write(m.data, { encoding: 'base64' });
        paragraphs = await ocrFile(f.uri);
      } catch (err) {
        paragraphs = [`[Pagina non riconosciuta: ${err.message}]`];
      } finally {
        try { f.delete(); } catch { /* ignora */ }
      }
      setItems((x) => [...x, { page: m.page, paragraphs, ocr: true }]);
      setProgress((p) => ({ ...p, done: p.done + 1, ocr: p.ocr + 1 }));
      web.current?.injectJavaScript('ocrDone(); true;');
    } else if (m.type === 'pageError') {
      setItems((x) => [...x, { page: m.page, paragraphs: [`[Pagina ${m.page} non leggibile]`], ocr: false }]);
      setProgress((p) => ({ ...p, done: p.done + 1 }));
    } else if (m.type === 'done') setStage('result');
  };

  // ---------- Foto ----------
  const fromImages = async (camera) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { fail(camera ? 'Serve il permesso per la fotocamera.' : 'Serve il permesso per le foto.'); return; }
    const r = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsMultipleSelection: true, selectionLimit: 30, orderedSelection: true });
    if (r.canceled || !r.assets?.length) return;
    setInfo({ name: camera ? 'Pagina fotografata' : 'Foto', pages: r.assets.length, labels: null });
    setItems([]);
    setText(null);
    setProgress({ done: 0, total: r.assets.length, ocr: r.assets.length });
    setStage('working');
    const out = [];
    for (let i = 0; i < r.assets.length; i++) {
      let paragraphs;
      try { paragraphs = await ocrFile(r.assets[i].uri); } catch (err) { paragraphs = [`[Foto non riconosciuta: ${err.message}]`]; }
      out.push({ page: i + 1, paragraphs, ocr: true, photo: true });
      setItems([...out]);
      setProgress((p) => ({ ...p, done: i + 1 }));
    }
    setMarkPages(r.assets.length > 1);
    setStage('result');
  };

  // ---------- Risultato ----------
  const composed = useMemo(() => [...items]
    .sort((a, b) => a.page - b.page)
    .map((it) => (markPages ? `[${it.photo ? 'foto' : 'p.'} ${it.photo ? it.page : labelOf(it.page)}]\n\n` : '') + it.paragraphs.join('\n\n'))
    .join('\n\n'), [items, markPages, info]);
  const resultText = text ?? composed;
  const words = (resultText.match(/\S+/g) || []).length;
  const use = (mode) => {
    const paragraphs = resultText.split(/\n\s*\n/).map((s) => s.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
    onUse(paragraphs, mode, info.name);
    ready.current = null;
    reset();
  };

  const pct = progress.total ? progress.done / progress.total : 0;
  return (
    <>
      {visible && WebView && (
        <View style={s.hidden} pointerEvents="none">
          <WebView ref={web} originWhitelist={['*']} source={{ html }} javaScriptEnabled onMessage={onMessage}
            onError={() => fail('Impossibile preparare il lettore di PDF.')} />
        </View>
      )}
      <Sheet visible={visible} title="Testo da PDF o foto" onClose={close}>
        {stage === 'menu' && (
          <View style={{ gap: 10 }}>
            <Text style={s.p}>Prendi il testo da un PDF o dalle pagine di un libro. Tutto avviene sul telefono.</Text>
            <Btn label="Apri un PDF" kind="accent" onPress={pickPdf} />
            <Btn label="Fotografa una pagina" onPress={() => fromImages(true)} />
            <Btn label="Scegli foto dalla galleria" onPress={() => fromImages(false)} />
            <Text style={s.small}>PDF digitali: il testo si estrae così com'è. PDF scansionati e foto: il testo viene riconosciuto (OCR) e va riletto.</Text>
          </View>
        )}
        {stage === 'loading' && <Text style={s.p}>{msg}</Text>}
        {stage === 'error' && (
          <View style={{ gap: 10 }}>
            <Text style={[s.p, { color: C.rec }]}>{msg}</Text>
            <Btn label="Riprova" onPress={reset} />
          </View>
        )}
        {stage === 'range' && (
          <View style={{ gap: 10 }}>
            <Text style={s.p}>«{info.name}» · {info.pages} {info.pages === 1 ? 'pagina' : 'pagine'}</Text>
            {info.pages > 1 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={s.p}>Dalla pagina</Text>
                <TextInput style={s.num} keyboardType="number-pad" value={range.from} onChangeText={(from) => setRange((r) => ({ ...r, from }))} />
                <Text style={s.p}>alla</Text>
                <TextInput style={s.num} keyboardType="number-pad" value={range.to} onChangeText={(to) => setRange((r) => ({ ...r, to }))} />
              </View>
            )}
            {info.pages > 40 && <Text style={s.small}>PDF lungo: conviene prendere solo le pagine che servono (le scansioni richiedono qualche secondo a pagina).</Text>}
            <Btn label="Estrai il testo" kind="accent" onPress={startExtract} />
          </View>
        )}
        {stage === 'working' && (
          <View style={{ gap: 10 }}>
            <Text style={s.p}>{progress.ocr ? 'Riconosco il testo' : 'Leggo il testo'} · pagina {Math.min(progress.done + 1, progress.total)} di {progress.total}</Text>
            <View style={s.bar}><View style={[s.barFill, { width: `${Math.round(pct * 100)}%` }]} /></View>
            {progress.ocr > 0 && <Text style={s.small}>{progress.ocr} {progress.ocr === 1 ? 'pagina scansionata' : 'pagine scansionate'}: riconoscimento ottico in corso.</Text>}
            <Btn label="Ferma" kind="ghost" onPress={() => web.current?.injectJavaScript('cancelExtract(); true;')} />
          </View>
        )}
        {stage === 'result' && (
          <View style={{ gap: 8 }}>
            <Text style={s.small}>{words} parole{items.some((i) => i.ocr) ? ' · alcune pagine sono state riconosciute dalla foto: rileggi il testo' : ''}. Puoi correggerlo qui prima di usarlo.</Text>
            <Pressable onPress={() => { setMarkPages(!markPages); setText(null); }}>
              <Text style={s.p}>{markPages ? '☑' : '☐'}  Segna i numeri di pagina{info.labels ? '' : ' (del PDF)'}</Text>
            </Pressable>
            <TextInput style={s.result} multiline value={resultText} onChangeText={setText} scrollEnabled />
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Btn label="Inserisci nella bozza" kind="accent" onPress={() => use('insert')} />
              <Btn label="Nuova bozza" onPress={() => use('new')} />
              <Btn label="Ricomincia" kind="ghost" onPress={reset} />
            </View>
          </View>
        )}
      </Sheet>
    </>
  );
}

const s = StyleSheet.create({
  hidden: { position: 'absolute', width: 2, height: 2, opacity: 0, left: -10, top: -10 },
  p: { color: C.text, fontSize: 15, lineHeight: 21 },
  small: { color: C.dim, fontSize: 12.5, lineHeight: 18 },
  num: { backgroundColor: C.chrome, color: C.text, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, width: 64, fontSize: 15, borderWidth: 1, borderColor: C.line, textAlign: 'center' },
  bar: { height: 6, borderRadius: 3, backgroundColor: C.chrome3, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: C.coral },
  result: { backgroundColor: C.paper, color: C.ink, borderRadius: 8, padding: 12, height: 300, textAlignVertical: 'top', fontFamily: SERIF, fontSize: 15, lineHeight: 21 },
});
