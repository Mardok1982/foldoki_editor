// Dettatura con il riconoscimento vocale del telefono (italiano).
//
// Android: l'ascolto "continuo" e il riconoscimento forzato sul telefono provocano spesso l'errore
// "client" (Other client side error) e la frase finale va persa. Su Android quindi si ascolta una frase
// alla volta e si riparte subito da soli; se una sessione si chiude senza frase finale, si usa l'ultima
// trascrizione parziale, così niente di quello che è stato detto va perso.
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

const IOS = Platform.OS === 'ios';
const QUIET_ERRORS = ['no-speech', 'speech-timeout', 'aborted', 'client', 'busy', 'interrupted'];

export function useDictation(onFinal) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const want = useRef(false);
  const paused = useRef(false);
  const pending = useRef('');          // ultima trascrizione parziale non ancora consegnata
  const errors = useRef([]);
  const finalCb = useRef(onFinal);
  finalCb.current = onFinal;

  const deliver = (text) => {
    const t = (text || '').trim();
    pending.current = '';
    setInterim('');
    if (t) finalCb.current(t);
  };

  const begin = () => {
    let onDevice = false;
    if (IOS) { try { onDevice = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(); } catch { /* no */ } }
    try {
      ExpoSpeechRecognitionModule.start({
        lang: 'it-IT',
        interimResults: true,
        continuous: IOS,
        addsPunctuation: IOS,
        requiresOnDeviceRecognition: onDevice,
        androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 1500 },
      });
    } catch (e) {
      setError(String(e?.message || e));
    }
  };

  const restartSoon = () => {
    if (!want.current || paused.current) return;
    // se gli errori si ripetono di fila, si aspetta un po' di più
    const now = Date.now();
    errors.current = errors.current.filter((t) => now - t < 5000);
    const delay = errors.current.length > 3 ? 1500 : 250;
    setTimeout(() => { if (want.current && !paused.current) begin(); }, delay);
  };

  useSpeechRecognitionEvent('start', () => { setListening(true); setError(''); });
  useSpeechRecognitionEvent('result', (e) => {
    const t = e.results?.[0]?.transcript || '';
    if (e.isFinal) deliver(t);
    else { pending.current = t; setInterim(t); }
  });
  useSpeechRecognitionEvent('error', (e) => {
    errors.current.push(Date.now());
    if (pending.current) deliver(pending.current);   // la frase detta non va persa
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      want.current = false;
      setError('Serve il permesso per microfono e riconoscimento vocale (Impostazioni del telefono).');
    } else if (e.error === 'language-not-supported') {
      want.current = false;
      setError('Il riconoscimento vocale in italiano non è installato sul telefono.');
    } else if (e.error === 'network') {
      setError('Serve la connessione per la dettatura su questo telefono.');
    } else if (!QUIET_ERRORS.includes(e.error)) {
      setError(e.message || e.error);
    }
  });
  useSpeechRecognitionEvent('end', () => {
    setListening(false);
    if (pending.current) deliver(pending.current);
    restartSoon();
  });

  const start = async () => {
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) { setError('Serve il permesso per microfono e riconoscimento vocale (Impostazioni del telefono).'); return; }
    want.current = true;
    paused.current = false;
    setError('');
    begin();
  };
  const stop = () => { want.current = false; try { ExpoSpeechRecognitionModule.stop(); } catch { /* ignora */ } };
  // durante la rilettura il microfono si mette in pausa, altrimenti sentirebbe la voce del telefono
  const pause = () => { if (want.current) { paused.current = true; try { ExpoSpeechRecognitionModule.abort(); } catch { /* ignora */ } } };
  const resume = () => { if (want.current && paused.current) { paused.current = false; begin(); } };

  useEffect(() => () => { want.current = false; try { ExpoSpeechRecognitionModule.abort(); } catch { /* ignora */ } }, []);
  return { listening, interim, error, start, stop, toggle: () => (want.current ? stop() : start()), pause, resume, wanted: want, punctuates: IOS };
}
