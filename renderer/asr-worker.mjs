// Trascrizione locale con Whisper (transformers.js). Il modello si scarica una volta sola
// alla prima dettatura e poi resta in cache: dopo funziona anche senza internet.
import { pipeline, env } from '../node_modules/@huggingface/transformers/dist/transformers.min.js';

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL('../node_modules/@huggingface/transformers/dist/', import.meta.url).href;

let transcriber = null;
let loading = null;
let busy = Promise.resolve();

async function load(model) {
  if (transcriber) return transcriber;
  if (loading) return loading;
  loading = (async () => {
    let device = 'wasm';
    try { if (self.navigator.gpu && (await self.navigator.gpu.requestAdapter())) device = 'webgpu'; } catch { /* niente GPU */ }
    const dtype = device === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8';
    transcriber = await pipeline('automatic-speech-recognition', model, {
      device, dtype,
      progress_callback: (p) => {
        if (p.status === 'progress' && p.total) self.postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total });
      },
    });
    self.postMessage({ type: 'ready', device });
    return transcriber;
  })();
  try { return await loading; } catch (e) { loading = null; throw e; }
}

self.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'load') {
    load(msg.model).catch((err) => self.postMessage({ type: 'error', message: String(err.message || err) }));
  } else if (msg.type === 'transcribe') {
    busy = busy.then(async () => {
      try {
        const t = await load(msg.model);
        const out = await t(msg.audio, { language: 'italian', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 });
        self.postMessage({ type: 'text', id: msg.id, text: (out.text || '').trim(), meta: msg.meta });
      } catch (err) {
        self.postMessage({ type: 'error', message: String(err.message || err) });
      }
    });
  }
};
