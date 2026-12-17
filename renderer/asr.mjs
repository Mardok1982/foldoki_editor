// Dettatura: microfono -> segmenti di parlato (rilevamento del silenzio) -> Whisper locale.

export class Dictation {
  constructor({ onText, onStatus, onProgress, getSettings }) {
    Object.assign(this, { onText, onStatus, onProgress, getSettings });
    this.worker = new Worker(new URL('./asr-worker.mjs', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this.onWorker(e.data);
    this.active = false;
    this.seq = 0;
    this.pending = 0;
  }

  get model() { return this.getSettings().asr.model; }

  preload() { this.worker.postMessage({ type: 'load', model: this.model }); }

  onWorker(m) {
    if (m.type === 'progress') this.onProgress?.(m);
    else if (m.type === 'ready') this.onStatus?.(this.active ? 'listening' : 'idle', `Whisper pronto (${m.device === 'webgpu' ? 'GPU' : 'CPU'})`);
    else if (m.type === 'text') {
      this.pending--;
      if (this.active) this.onStatus?.(this.pending ? 'working' : 'listening');
      else if (!this.pending) this.onStatus?.('idle');
      this.onText?.(m.text, m.meta);
    } else if (m.type === 'error') {
      this.pending = Math.max(0, this.pending - 1);
      this.onStatus?.('error', m.message);
    }
  }

  async start() {
    if (this.active) return;
    const s = this.getSettings().asr;
    this.continuous = s.continuous;
    this.silenceMs = s.silenceMs || 1200;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.ctx = new AudioContext({ sampleRate: 16000 });
    await this.ctx.audioWorklet.addModule(new URL('./audio-worklet.js', import.meta.url));
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'capture');
    src.connect(this.node);
    this.chunks = [];
    this.preroll = [];
    this.speaking = false;
    this.silentFor = 0;
    this.noise = 0.005;
    this.node.port.onmessage = (e) => this.onChunk(e.data);
    this.active = true;
    this.onStatus?.('listening');
  }

  onChunk(chunk) {
    const ms = (chunk.length / 16000) * 1000;
    if (!this.continuous) { this.chunks.push(chunk); return; }
    let sum = 0;
    for (const v of chunk) sum += v * v;
    const rms = Math.sqrt(sum / chunk.length);
    const threshold = Math.max(0.012, this.noise * 3);
    if (!this.speaking) {
      this.noise = this.noise * 0.95 + rms * 0.05;
      this.preroll.push(chunk);
      if (this.preroll.length > 3) this.preroll.shift();
      if (rms > threshold) { this.speaking = true; this.chunks = [...this.preroll]; this.silentFor = 0; this.onStatus?.('hearing'); }
      return;
    }
    this.chunks.push(chunk);
    this.silentFor = rms > threshold ? 0 : this.silentFor + ms;
    const total = this.chunks.length * ms;
    if (this.silentFor >= this.silenceMs || total > 25000) {
      this.speaking = false;
      this.flush();
      this.onStatus?.('listening');
    }
  }

  flush(meta = {}) {
    const len = this.chunks.reduce((a, c) => a + c.length, 0);
    if (len < 16000 * 0.4) { this.chunks = []; return; }
    const audio = new Float32Array(len);
    let o = 0;
    for (const c of this.chunks) { audio.set(c, o); o += c.length; }
    this.chunks = [];
    this.pending++;
    this.onStatus?.('working');
    this.worker.postMessage({ type: 'transcribe', id: ++this.seq, audio, model: this.model, meta: { ...meta, reading: this.reading } }, [audio.buffer]);
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    if (!this.continuous || this.speaking) this.flush();
    this.speaking = false;
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
    this.onStatus?.(this.pending ? 'working' : 'idle');
  }

  toggle() { return this.active ? this.stop() : this.start(); }
}
