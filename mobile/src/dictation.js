// Dettatura con il riconoscimento vocale del telefono (in italiano; sul dispositivo quando possibile).
import { useEffect, useRef, useState } from 'react';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

export function useDictation(onFinal) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const want = useRef(false);
  const paused = useRef(false);
  const finalCb = useRef(onFinal);
  finalCb.current = onFinal;

  const begin = async () => {
    let onDevice = false;
    try { onDevice = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(); } catch { /* non disponibile */ }
    ExpoSpeechRecognitionModule.start({
      lang: 'it-IT', interimResults: true, continuous: true, addsPunctuation: true,
      requiresOnDeviceRecognition: onDevice,
    });
  };

  useSpeechRecognitionEvent('start', () => { setListening(true); setError(''); });
  useSpeechRecognitionEvent('end', () => {
    setListening(false);
    setInterim('');
    // alcuni telefoni chiudono l'ascolto dopo una pausa: se l'utente non l'ha fermato, riparte
    if (want.current && !paused.current) setTimeout(() => { if (want.current && !paused.current) begin(); }, 250);
  });
  useSpeechRecognitionEvent('result', (e) => {
    const r = e.results?.[0];
    if (!r) return;
    if (e.isFinal) { setInterim(''); if (r.transcript.trim()) finalCb.current(r.transcript.trim()); }
    else setInterim(r.transcript);
  });
  useSpeechRecognitionEvent('error', (e) => {
    if (e.error === 'no-speech' || e.error === 'speech-timeout' || e.error === 'aborted') return;
    setError(e.message || e.error);
    if (e.error === 'not-allowed') want.current = false;
  });

  const start = async () => {
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) { setError('Serve il permesso per microfono e riconoscimento vocale (Impostazioni del telefono).'); return; }
    want.current = true;
    paused.current = false;
    begin();
  };
  const stop = () => { want.current = false; ExpoSpeechRecognitionModule.stop(); };
  // durante la rilettura il microfono si mette in pausa, altrimenti sentirebbe la voce del telefono
  const pause = () => { if (want.current) { paused.current = true; ExpoSpeechRecognitionModule.stop(); } };
  const resume = () => { if (want.current && paused.current) { paused.current = false; begin(); } };

  useEffect(() => () => { want.current = false; try { ExpoSpeechRecognitionModule.abort(); } catch { /* ignora */ } }, []);
  return { listening, active: want.current, interim, error, start, stop, toggle: () => (want.current ? stop() : start()), pause, resume, wanted: want };
}
