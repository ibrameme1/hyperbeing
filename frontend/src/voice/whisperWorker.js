// Speech-to-text worker: open-source Whisper (OpenAI's weights, ONNX build
// from onnx-community) running fully in the browser via transformers.js.
// Nothing leaves the device: no audio is uploaded, no API key, no per-minute
// bill. The model files download once from the Hugging Face CDN and live in
// the browser's Cache Storage afterwards.
//
// Protocol (main thread <-> worker):
//   → { type: 'load' }                                  start downloading/compiling (idempotent)
//   ← { type: 'progress', progress: 0..1 }              download progress across all files
//   ← { type: 'ready', model, device }
//   → { type: 'transcribe', id, audio: Float32Array }   16 kHz mono PCM
//   ← { type: 'result', id, text }
//   ← { type: 'error', id?, message }
import { pipeline, env } from '@huggingface/transformers';

// Never look for models on our own origin: Vercel rewrites unknown paths to
// app.html, which would come back as a 200 that isn't a model.
env.allowLocalModels = false;

// whisper-base (multilingual, so people can ramble in any language Whisper
// knows) with 8-bit weights: ~77 MB, decent accuracy, and fast enough on the
// WASM backend to re-transcribe a few seconds of audio several times a
// second, which is what makes the text stream while someone is still talking.
// Weak devices (phones, ≤4 cores) get whisper-tiny (~41 MB) instead.
const weak = (self.navigator?.hardwareConcurrency || 4) <= 4
  || /Android|iPhone|iPad|iPod/i.test(self.navigator?.userAgent || '');
const MODEL = weak ? 'onnx-community/whisper-tiny' : 'onnx-community/whisper-base';

let loading = null;

function load() {
  if (loading) return loading;
  const files = new Map(); // file → { loaded, total }
  loading = pipeline('automatic-speech-recognition', MODEL, {
    dtype: 'q8',
    device: 'wasm',
    progress_callback: (p) => {
      if (p.status !== 'progress' && p.status !== 'done') return;
      const f = files.get(p.file) || { loaded: 0, total: 0 };
      if (p.status === 'progress') { f.loaded = p.loaded || 0; f.total = p.total || f.total; } else f.loaded = f.total;
      files.set(p.file, f);
      let loaded = 0; let total = 0;
      files.forEach((v) => { loaded += v.loaded; total += v.total; });
      if (total > 0) self.postMessage({ type: 'progress', progress: Math.min(1, loaded / total) });
    },
  }).then((asr) => {
    self.postMessage({ type: 'ready', model: MODEL, device: 'wasm' });
    return asr;
  }).catch((err) => {
    loading = null; // allow a retry (e.g. the network dropped mid-download)
    self.postMessage({ type: 'error', message: err?.message || 'Could not load the voice model.' });
    throw err;
  });
  return loading;
}

self.onmessage = async (e) => {
  const msg = e.data || {};
  if (msg.type === 'load') { load().catch(() => {}); return; }
  if (msg.type !== 'transcribe') return;
  try {
    const asr = await load();
    const out = await asr(msg.audio, {
      task: 'transcribe',
      // Plenty for ≤20 s of speech, and a hard stop if the decoder starts
      // looping (Whisper's classic failure on noise).
      max_new_tokens: 160,
    });
    self.postMessage({ type: 'result', id: msg.id, text: (out?.text || '').trim() });
  } catch (err) {
    self.postMessage({ type: 'error', id: msg.id, message: err?.message || 'Transcription failed.' });
  }
};
