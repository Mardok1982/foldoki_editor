// Foldoki per telefono: bozze dettate in giro, da passare a Foldoki Editor sul computer.
import { useEffect, useState } from 'react';
import { Alert, FlatList, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Editor from './src/Editor';
import { loadDrafts, saveDrafts, loadSettings, saveSettings, newId } from './src/store';
import { italianVoices } from './src/tts';
import * as TTS from './src/tts';
import { parsePairing, ping } from './src/sync';
import { emptyDoc, notesOf, plain } from '../src/shared/docmodel.mjs';
import { Btn } from './src/ui';
import { C, SERIF } from './src/theme';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Main />
    </SafeAreaProvider>
  );
}

function Main() {
  const [screen, setScreen] = useState('list');
  const [drafts, setDrafts] = useState(null);
  const [settings, setSettings] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [voices, setVoices] = useState([]);
  const [startScan, setStartScan] = useState(false);

  useEffect(() => {
    (async () => {
      const [d, s, v] = await Promise.all([loadDrafts(), loadSettings(), italianVoices()]);
      setVoices(v);
      if (!s.voices.some(Boolean) && v.length) s.voices = [0, 1, 2].map((i) => (v[i] || v[0]).identifier);
      setSettings(s);
      setDrafts(d);
    })();
  }, []);

  const updateSettings = (patch) => setSettings((s) => { const n = { ...s, ...patch }; saveSettings(n); return n; });
  const updateDraft = (dr) => setDrafts((list) => {
    const n = list.some((x) => x.id === dr.id) ? list.map((x) => (x.id === dr.id ? dr : x)) : [dr, ...list];
    saveDrafts(n);
    return n;
  });
  const removeDraft = (id) => setDrafts((list) => { const n = list.filter((x) => x.id !== id); saveDrafts(n); return n; });

  if (!drafts || !settings) return <View style={{ flex: 1, backgroundColor: C.chrome }} />;

  if (screen === 'editor') {
    const dr = drafts.find((x) => x.id === openId);
    if (dr) return <Editor key={dr.id} draft={dr} settings={settings} voices={voices} onChange={updateDraft} startScan={startScan}
      onBack={() => { setStartScan(false); setScreen('list'); }} onOpenSettings={() => setScreen('settings')}
      onNewDraft={(title, doc) => { const id = newId(); updateDraft({ id, title, doc, updatedAt: Date.now() }); setStartScan(false); setOpenId(id); }} />;
  }
  if (screen === 'pair') return <Pair onDone={(p) => { if (p) updateSettings({ pairing: p }); setScreen('settings'); }} />;
  if (screen === 'settings') return <Settings settings={settings} voices={voices} update={updateSettings} onBack={() => setScreen(openId && drafts.some((x) => x.id === openId) ? 'editor' : 'list')} onPair={() => setScreen('pair')} />;

  return (
    <Drafts drafts={drafts} settings={settings}
      onNew={(scan) => { const id = newId(); updateDraft({ id, title: 'Nuova bozza', doc: emptyDoc('Nuova bozza'), updatedAt: Date.now() }); setStartScan(!!scan); setOpenId(id); setScreen('editor'); }}
      onOpen={(id) => { setOpenId(id); setScreen('editor'); }}
      onDelete={(d) => Alert.alert('Eliminare la bozza?', `«${d.title}» verrà cancellata dal telefono.`, [{ text: 'Annulla', style: 'cancel' }, { text: 'Elimina', style: 'destructive', onPress: () => removeDraft(d.id) }])}
      onSettings={() => { setOpenId(null); setScreen('settings'); }} />
  );
}

// ---------- Elenco bozze ----------
function Drafts({ drafts, settings, onNew, onOpen, onDelete, onSettings }) {
  const insets = useSafeAreaInsets();
  const sorted = [...drafts].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return (
    <View style={[st.root, { paddingTop: insets.top }]}>
      <View style={st.top}>
        <Image source={require('./assets/logo.png')} style={st.logo} />
        <Text style={st.brand}>Foldoki</Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={onSettings} hitSlop={10}><Text style={st.link}>{settings.pairing ? '● ' + settings.pairing.name : 'Collega computer'}</Text></Pressable>
      </View>
      <FlatList
        data={sorted}
        keyExtractor={(d) => d.id}
        contentContainerStyle={{ padding: 14, paddingBottom: 140 }}
        ListEmptyComponent={<Text style={st.empty}>Nessuna bozza.{'\n'}Crea la prima e inizia a dettare.</Text>}
        renderItem={({ item: d }) => {
          const words = d.doc.paragraphs.reduce((a, p) => a + (plain(p.runs).match(/\S+/g) || []).length, 0);
          const first = d.doc.paragraphs.map((p) => plain(p.runs)).find((t) => t.trim()) || '';
          return (
            <Pressable onPress={() => onOpen(d.id)} onLongPress={() => onDelete(d)} style={({ pressed }) => [st.card, pressed && { opacity: 0.85 }]}>
              <Text style={st.cardTitle} numberOfLines={1}>{d.title || 'Bozza'}</Text>
              <Text style={st.cardText} numberOfLines={2}>{first || 'Vuota'}</Text>
              <Text style={st.cardMeta}>{new Date(d.updatedAt).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' })} · {words} {words === 1 ? 'parola' : 'parole'} · {notesOf(d.doc).length} {notesOf(d.doc).length === 1 ? 'nota' : 'note'}</Text>
            </Pressable>
          );
        }}
      />
      <View style={[st.fabWrap, { paddingBottom: insets.bottom + 16 }]}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn label="＋  Nuova bozza" kind="accent" onPress={() => onNew(false)} style={[st.fab, { flex: 1 }]} />
          <Btn label="Da PDF o foto" onPress={() => onNew(true)} style={st.fab} />
        </View>
        <Text style={st.tip}>Tieni premuta una bozza per eliminarla</Text>
      </View>
    </View>
  );
}

// ---------- Abbinamento con il computer ----------
function Pair({ onDone }) {
  const insets = useSafeAreaInsets();
  const [perm, requestPerm] = useCameraPermissions();
  const [msg, setMsg] = useState('Inquadra il codice nella scheda «Telefono» di Foldoki Editor.');
  const [busy, setBusy] = useState(false);
  const onScan = async ({ data }) => {
    if (busy) return;
    const p = parsePairing(data);
    if (!p) { setMsg('Questo non è un codice di Foldoki Editor.'); return; }
    setBusy(true);
    setMsg('Provo a collegarmi a ' + p.name + '…');
    try {
      await ping(p);
      Alert.alert('Collegato', `Il telefono ora invia le bozze a ${p.name}.`);
      onDone(p);
    } catch (e) {
      setMsg(e.message);
      setTimeout(() => setBusy(false), 2500);
    }
  };
  return (
    <View style={[st.root, { paddingTop: insets.top }]}>
      <View style={st.top}>
        <Pressable onPress={() => onDone(null)} hitSlop={10}><Text style={st.link}>‹ Indietro</Text></Pressable>
        <Text style={[st.brand, { marginLeft: 12 }]}>Collega al computer</Text>
      </View>
      <View style={{ flex: 1, padding: 16, gap: 14 }}>
        {!perm?.granted ? (
          <View style={{ gap: 12 }}>
            <Text style={st.p}>Per inquadrare il codice serve la fotocamera.</Text>
            <Btn label="Consenti la fotocamera" kind="accent" onPress={requestPerm} />
          </View>
        ) : (
          <View style={st.camBox}>
            <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={busy ? undefined : onScan} />
            <View style={st.camFrame} pointerEvents="none" />
          </View>
        )}
        <Text style={st.p}>{msg}</Text>
        <Text style={st.small}>Telefono e computer devono essere sulla stessa rete Wi-Fi. Le bozze passano direttamente, senza server esterni.</Text>
      </View>
    </View>
  );
}

// ---------- Impostazioni ----------
function Settings({ settings, voices, update, onBack, onPair }) {
  const insets = useSafeAreaInsets();
  const [slot, setSlot] = useState(0);
  const nameOf = (id) => voices.find((v) => v.identifier === id)?.name || 'predefinita';
  return (
    <View style={[st.root, { paddingTop: insets.top }]}>
      <View style={st.top}>
        <Pressable onPress={onBack} hitSlop={10}><Text style={st.link}>‹ Indietro</Text></Pressable>
        <Text style={[st.brand, { marginLeft: 12 }]}>Impostazioni</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: insets.bottom + 30 }}>
        <Text style={st.h}>Computer</Text>
        <View style={st.box}>
          <Text style={st.p}>{settings.pairing ? `Collegato a ${settings.pairing.name}` : 'Nessun computer collegato.'}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <Btn label={settings.pairing ? 'Collega di nuovo' : 'Collega al computer'} kind="accent" onPress={onPair} />
            {settings.pairing && <Btn label="Scollega" kind="danger" onPress={() => update({ pairing: null })} />}
          </View>
          <Text style={[st.small, { marginTop: 10 }]}>Nome di questo telefono (lo vedi sul computer)</Text>
          <TextInput style={st.input} value={settings.device} onChangeText={(device) => update({ device })} placeholder={Platform.OS === 'ios' ? 'iPhone' : 'Telefono'} placeholderTextColor={C.faint} />
        </View>

        <Text style={st.h}>Voci di rilettura</Text>
        <View style={st.box}>
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
            {[0, 1, 2].map((i) => <Btn key={i} small label={`Voce ${i + 1}`} kind={slot === i ? 'accent' : 'plain'} onPress={() => setSlot(i)} />)}
          </View>
          <Text style={st.small}>Voce {slot + 1}: {nameOf(settings.voices[slot])}. Tocca una voce per assegnarla (e sentirla).</Text>
          {voices.length === 0 && <Text style={st.small}>Nessuna voce italiana trovata: aggiungile dalle impostazioni del telefono (Accessibilità › Contenuti letti / Sintesi vocale).</Text>}
          {voices.map((v) => (
            <Pressable key={v.identifier} style={[st.voice, settings.voices[slot] === v.identifier && st.voiceOn]}
              onPress={() => { const vs = [...settings.voices]; vs[slot] = v.identifier; update({ voices: vs }); TTS.speakAll(['Questa è la voce ' + (slot + 1) + '.'], { voice: v.identifier, rate: settings.rate }); }}>
              <Text style={st.voiceName}>{v.name}</Text>
              <Text style={st.small}>{v.language}{v.quality === 'Enhanced' ? ' · alta qualità' : ''}</Text>
            </Pressable>
          ))}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
            <Text style={st.p}>Velocità {settings.rate.toFixed(1)}</Text>
            <Btn small label="–" onPress={() => update({ rate: Math.max(0.5, +(settings.rate - 0.1).toFixed(1)) })} />
            <Btn small label="+" onPress={() => update({ rate: Math.min(1.6, +(settings.rate + 0.1).toFixed(1)) })} />
          </View>
          <Pressable onPress={() => update({ readNotes: !settings.readNotes })}><Text style={[st.p, { marginTop: 10 }]}>{settings.readNotes ? '☑' : '☐'}  Leggi anche le note</Text></Pressable>
          <Pressable onPress={() => update({ announce: !settings.announce })}><Text style={[st.p, { marginTop: 6 }]}>{settings.announce ? '☑' : '☐'}  Annuncia a voce risultati e correzioni</Text></Pressable>
        </View>

        <Text style={st.h}>Citazioni</Text>
        <View style={st.box}>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {[['iniziale', 'I. Calvino'], ['esteso', 'Italo Calvino'], ['maiuscoletto', 'CALVINO, Italo']].map(([k, l]) => (
              <Btn key={k} small label={l} kind={(settings.citation.authorStyle || 'iniziale') === k ? 'accent' : 'plain'} onPress={() => update({ citation: { ...settings.citation, authorStyle: k } })} />
            ))}
          </View>
          <Text style={[st.small, { marginTop: 8 }]}>Le norme complete si impostano in Foldoki Editor sul computer.</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.chrome },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  logo: { width: 30, height: 30, borderRadius: 7, marginRight: 10 },
  brand: { color: C.text, fontSize: 19, fontWeight: '700' },
  link: { color: C.orange, fontSize: 15 },
  empty: { color: C.dim, textAlign: 'center', marginTop: 80, fontSize: 15, lineHeight: 23 },
  card: { backgroundColor: C.paper, borderRadius: 10, padding: 14, marginBottom: 10 },
  cardTitle: { fontFamily: SERIF, fontSize: 18, color: C.ink, marginBottom: 4 },
  cardText: { fontFamily: SERIF, fontSize: 14, color: C.inkDim, lineHeight: 19 },
  cardMeta: { fontSize: 11.5, color: '#9A928A', marginTop: 8 },
  fabWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, backgroundColor: 'rgba(35,35,35,0.96)' },
  fab: { paddingVertical: 15, borderRadius: 14 },
  tip: { color: C.faint, fontSize: 11.5, textAlign: 'center', marginTop: 8 },
  camBox: { height: 340, borderRadius: 14, overflow: 'hidden', backgroundColor: '#000' },
  camFrame: { position: 'absolute', top: 60, left: 60, right: 60, bottom: 60, borderWidth: 2, borderColor: C.coral, borderRadius: 12 },
  p: { color: C.text, fontSize: 15, lineHeight: 21 },
  small: { color: C.dim, fontSize: 12.5, lineHeight: 18 },
  h: { color: C.orange, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 8 },
  box: { backgroundColor: C.chrome2, borderRadius: 12, padding: 14 },
  input: { backgroundColor: C.chrome, color: C.text, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 9, fontSize: 15, marginTop: 6, borderWidth: 1, borderColor: C.line },
  voice: { paddingVertical: 9, paddingHorizontal: 10, borderRadius: 8, marginTop: 4 },
  voiceOn: { backgroundColor: '#4d3a35' },
  voiceName: { color: C.text, fontSize: 15 },
});
