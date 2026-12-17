// Rilettura con le voci italiane del telefono (gratuite, senza rete).
import * as Speech from 'expo-speech';

export async function italianVoices() {
  try {
    const all = await Speech.getAvailableVoicesAsync();
    const it = all.filter((v) => (v.language || '').toLowerCase().startsWith('it'));
    return (it.length ? it : all).sort((a, b) => (b.quality === 'Enhanced') - (a.quality === 'Enhanced'));
  } catch { return []; }
}

let queue = [];
let onDone = null;
export function speakAll(texts, { voice, rate = 1, onStart, onEnd, onItem } = {}) {
  stop();
  queue = texts.filter((t) => t && t.trim());
  onDone = onEnd;
  onStart?.();
  const next = (i) => {
    if (i >= queue.length) { const d = onDone; onDone = null; d?.(); return; }
    onItem?.(i);
    Speech.speak(queue[i], { language: 'it-IT', voice: voice || undefined, rate, onDone: () => next(i + 1), onStopped: () => {}, onError: () => next(i + 1) });
  };
  next(0);
}
export function stop() {
  queue = [];
  const d = onDone;
  onDone = null;
  Speech.stop();
  d?.();
}
