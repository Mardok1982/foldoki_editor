// Rilettura ad alta voce con le voci italiane installate nel sistema (macOS / Windows).
// Gratuito e senza connessione. Si possono assegnare 3 voci agli slot "Voce 1/2/3".

export class Reader {
  constructor() {
    this.speaking = false;
    this.queue = [];
    this.onState = null;
    this.voicesReady = new Promise((resolve) => {
      const done = () => { if (speechSynthesis.getVoices().length) resolve(); };
      speechSynthesis.addEventListener('voiceschanged', done);
      done();
      setTimeout(resolve, 2000);
    });
  }

  async italianVoices() {
    await this.voicesReady;
    const all = speechSynthesis.getVoices();
    const it = all.filter((v) => v.lang?.toLowerCase().startsWith('it'));
    return it.length ? it : all;
  }

  async voiceFor(uri) {
    const voices = await this.italianVoices();
    return voices.find((v) => v.voiceURI === uri) || voices[0] || null;
  }

  // items: [{ text, el? }] letti in sequenza; el viene evidenziato durante la lettura
  async read(items, { voiceURI, rate = 1, onItem } = {}) {
    this.stop();
    const voice = await this.voiceFor(voiceURI);
    this.speaking = true;
    this.onState?.(true);
    const token = (this.token = Symbol());
    for (const item of items) {
      const sentences = item.text.replace(/[\u200b\u2060]/g, '').match(/[^.!?…]+[.!?…»”]*\s*/g) || [];
      onItem?.(item);
      for (const s of sentences) {
        if (this.token !== token) return;
        if (!s.trim()) continue;
        await new Promise((resolve) => {
          const u = new SpeechSynthesisUtterance(s.trim());
          if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'it-IT';
          u.rate = rate;
          u.onend = u.onerror = resolve;
          speechSynthesis.speak(u);
        });
      }
    }
    if (this.token === token) this.finish();
  }

  finish() {
    this.speaking = false;
    this.onState?.(false);
  }

  stop() {
    this.token = null;
    speechSynthesis.cancel();
    if (this.speaking) this.finish();
  }
}
