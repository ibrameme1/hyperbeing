import { useCallback, useEffect, useRef, useState } from 'react';

// Live speech-to-text for the brief box: the person talks, words appear while
// they're still talking. Built on open-source Whisper running in a Web Worker
// (see whisperWorker.js), so there's no server round trip and no audio leaves
// the browser.
//
// Whisper itself isn't a streaming model, so streaming is done the way
// whisper-streaming / whisper.cpp's stream example do it:
//   - audio is captured continuously and kept in a "pending" buffer;
//   - whenever the worker is free and some new audio arrived, the WHOLE
//     pending buffer is re-transcribed and shown as interim text (it refines
//     itself as more context comes in);
//   - when the speaker pauses (energy-based voice detection), the audio up to
//     the pause is transcribed one last time and COMMITTED: that text is final
//     and those samples are dropped, so each pass stays a few seconds long;
//   - a long breathless ramble is force-committed at the quietest moment of
//     the last few seconds once the buffer reaches MAX_PENDING_S.
// Committed text + interim text is reported through onText on every change.

const SR = 16000;              // Whisper's sample rate
const FRAME = 480;             // 30 ms analysis frames
const STEP_S = 0.45;           // re-transcribe after this much new audio
const PAUSE_S = 0.7;           // a pause this long commits the phrase
const MIN_COMMIT_S = 1.0;      // don't commit tiny fragments
const MAX_PENDING_S = 18;      // force a commit before Whisper's 30 s window
const IDLE_KEEP_S = 0.5;       // when nobody's talking, keep only this much

// Whisper "hears" these in silence and noise. Dropped when they are the whole
// phrase and the phrase was short.
const HALLUCINATIONS = new Set([
  'you', 'thank you', 'thanks', 'thank you very much', 'thanks for watching',
  'thank you for watching', 'bye', 'so', 'okay', 'oh', 'uh', 'um',
]);

function cleanText(text, seconds) {
  let t = (text || '')
    .replace(/\[[^\]]*\]|\([^)]*\)|♪+|\*[^*]*\*/g, ' ') // [BLANK_AUDIO], (music), ♪, *laughs*
    .replace(/\s+/g, ' ')
    .trim();
  const bare = t.toLowerCase().replace(/[^a-z' ]/g, '').trim();
  if (seconds < 2.5 && HALLUCINATIONS.has(bare)) t = '';
  return t;
}

function joinText(a, b) {
  if (!a) return b;
  if (!b) return a;
  return `${a} ${b}`;
}

// Main-thread worklet: batches mic frames so we get ~20 messages a second
// instead of ~375. Inlined as a Blob so Vite needs no special handling.
const TAP_SRC = `
class HbTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice(0)); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('hb-tap', HbTap);`;

// Streaming box-filter decimator from the device rate (44.1/48 kHz) to 16 kHz.
// Averaging over each output period doubles as a cheap anti-alias filter.
function makeResampler(fromRate) {
  const ratio = fromRate / SR;
  let pos = 0;      // fractional read position in the virtual input stream
  let consumed = 0; // input samples fully consumed so far
  let tail = new Float32Array(0);
  return (input) => {
    const data = new Float32Array(tail.length + input.length);
    data.set(tail); data.set(input, tail.length);
    const out = [];
    for (;;) {
      const start = pos - consumed;
      const end = start + ratio;
      if (Math.ceil(end) > data.length) break;
      let sum = 0; let n = 0;
      for (let i = Math.floor(start); i < Math.ceil(end); i++) { sum += data[i]; n++; }
      out.push(n ? sum / n : 0);
      pos += ratio;
    }
    const keepFrom = Math.max(0, Math.floor(pos - consumed));
    tail = data.slice(keepFrom);
    consumed += keepFrom;
    return Float32Array.from(out);
  };
}

/* ---------- one worker for the whole app (the model stays warm) ---------- */
let worker = null;
let workerReady = false;
let workerProgress = 0;
const listeners = new Set();
function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./whisperWorker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const m = e.data || {};
    if (m.type === 'ready') workerReady = true;
    if (m.type === 'progress') workerProgress = m.progress;
    listeners.forEach((fn) => fn(m));
  };
  worker.postMessage({ type: 'load' });
  return worker;
}

export const speechSupported = () => typeof window !== 'undefined'
  && !!navigator.mediaDevices?.getUserMedia
  && typeof Worker !== 'undefined'
  && typeof WebAssembly !== 'undefined'
  && !!(window.AudioContext || window.webkitAudioContext)
  && typeof AudioWorkletNode !== 'undefined';

/**
 * @param {{ onText: (text: string, info: { interim: string, committed: string, final: boolean }) => void }} opts
 * @returns {{ status: 'idle'|'loading'|'listening'|'finishing'|'error', progress: number, level: number,
 *            seconds: number, error: string|null, supported: boolean, start: () => void, stop: () => void, warm: () => void }}
 */
export default function useSpeechToText({ onText }) {
  const [status, setStatus] = useState('idle');
  const [progress, setProgress] = useState(workerProgress);
  const [level, setLevel] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState(null);
  const [supported, setSupported] = useState(false);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const s = useRef(null); // per-session mutable state (audio graph + buffers)

  useEffect(() => { setSupported(speechSupported()); }, []);

  const emit = useCallback((final = false) => {
    const st = s.current; if (!st) return;
    onTextRef.current?.(joinText(st.committed, st.interim), { interim: st.interim, committed: st.committed, final });
  }, []);

  const teardownAudio = (st) => {
    try { st.node?.port && (st.node.port.onmessage = null); st.node?.disconnect(); } catch { /* already gone */ }
    try { st.src?.disconnect(); } catch { /* already gone */ }
    st.stream?.getTracks().forEach((t) => t.stop());
    st.ctx?.close().catch(() => {});
    st.node = null; st.src = null; st.stream = null; st.ctx = null;
  };

  const finish = useCallback(() => {
    const st = s.current; if (!st) return;
    st.done = true;
    clearInterval(st.clock);
    listeners.delete(st.listener);
    st.interim = '';
    emit(true);
    s.current = null;
    setLevel(0);
    setStatus('idle');
  }, [emit]);

  // Decide what (if anything) to send to the worker next. Called after every
  // audio chunk and every result, so the worker is never idle while there's
  // fresh speech, and never has more than one job queued.
  const pump = useCallback(() => {
    const st = s.current;
    if (!st || st.busy || !workerReady) return;
    const len = st.len;

    const send = (end, commit) => {
      const audio = st.concat(end);
      st.busy = { id: ++st.seq, commit, end, gen: st.gen, seconds: end / SR };
      st.sentLen = len;
      getWorker().postMessage({ type: 'transcribe', id: st.seq, audio }, [audio.buffer]);
    };

    if (st.stopping) {
      if (st.voiced && len > SR * 0.3) send(len, true);
      else finish();
      return;
    }
    if (st.voiced && st.silence >= PAUSE_S * SR && len - st.silence >= MIN_COMMIT_S * SR) {
      // The speaker paused: commit everything up to just after the last word.
      send(Math.min(len, len - st.silence + Math.round(0.25 * SR)), true);
      return;
    }
    if (len >= MAX_PENDING_S * SR) {
      send(st.quietestCut(), true);
      return;
    }
    if (!st.voiced && len > (IDLE_KEEP_S + 1.5) * SR) {
      st.drop(len - IDLE_KEEP_S * SR); // nobody's talking: don't feed Whisper silence
      return;
    }
    if (st.voiced && len - st.sentLen >= STEP_S * SR) send(len, false);
  }, [finish]);

  const onWorkerMessage = useCallback((m) => {
    const st = s.current; if (!st) return;
    if (m.type === 'progress') setProgress(m.progress);
    if (m.type === 'ready') {
      setProgress(1);
      if (!st.stopping) setStatus('listening');
      pump();
      return;
    }
    if (m.type === 'error' && m.id == null) {
      // Model failed to load: give up on this session, keep what we have.
      setError(/fetch|network/i.test(m.message) ? 'Couldn’t download the voice model. Check your connection and try again.' : 'Voice input hit a snag. Try again.');
      teardownAudio(st);
      finish();
      setStatus('error');
      return;
    }
    if (!st.busy || m.id !== st.busy.id) return;
    const job = st.busy; st.busy = null;
    if (m.type === 'error') {
      // One bad pass is survivable (the next pass re-reads the same audio);
      // three in a row means the engine is broken: stop, keep the text.
      if (++st.errors >= 3) {
        setError('Voice input hit a snag. What you said so far is kept.');
        teardownAudio(st);
        finish();
        setStatus('error');
        return;
      }
    } else st.errors = 0;
    if (m.type === 'result' && job.gen === st.gen) {
      const text = cleanText(m.text, job.seconds);
      if (job.commit) {
        st.committed = joinText(st.committed, text);
        st.interim = '';
        st.drop(job.end);
        st.gen++; // any interim result still in flight described dropped audio
      } else {
        st.interim = text;
      }
      emit(false);
    }
    pump();
  }, [emit, finish, pump]);

  const stop = useCallback(() => {
    const st = s.current; if (!st || st.stopping) return;
    st.stopping = true;
    teardownAudio(st);
    clearInterval(st.clock);
    setLevel(0);
    setStatus('finishing');
    pump();
  }, [pump]);

  const start = useCallback(async () => {
    if (s.current) return;
    setError(null);
    setSeconds(0);
    const st = {
      chunks: [], len: 0, committed: '', interim: '', busy: null, seq: 0, gen: 0, sentLen: 0,
      voiced: false, silence: 0, noise: 0.004, frameRms: [], stopping: false, done: false, errors: 0,
    };
    // Pending-buffer helpers. Chunks are kept as a list and only flattened
    // when a slice is sent, so appending is O(1).
    st.concat = (end) => {
      const out = new Float32Array(end); let o = 0;
      for (const c of st.chunks) { if (o >= end) break; const n = Math.min(c.length, end - o); out.set(n === c.length ? c : c.subarray(0, n), o); o += n; }
      return out;
    };
    st.drop = (n) => {
      n = Math.min(n, st.len);
      let left = n;
      while (left > 0 && st.chunks.length) {
        const c = st.chunks[0];
        if (c.length <= left) { st.chunks.shift(); left -= c.length; } else { st.chunks[0] = c.subarray(left); left = 0; }
      }
      st.len -= n;
      st.frameRms.splice(0, Math.floor(n / FRAME));
      st.sentLen = Math.max(0, st.sentLen - n);
      st.voiced = st.frameRms.some((f) => f.v);
      if (!st.voiced) st.silence = st.len;
    };
    // Cut a long ramble at its quietest 30 ms in the last 4 s (a breath),
    // so a forced commit doesn't slice a word in half.
    st.quietestCut = () => {
      const frames = st.frameRms;
      const from = Math.max(0, frames.length - Math.round((4 * SR) / FRAME));
      let best = frames.length - 1; let bestRms = Infinity;
      for (let i = from; i < frames.length; i++) if (frames[i].r < bestRms) { bestRms = frames[i].r; best = i; }
      return Math.max(SR, (best + 1) * FRAME);
    };
    st.listener = (m) => onWorkerMessage(m);
    s.current = st;
    listeners.add(st.listener);
    // 'load' is idempotent; re-sending it retries a download that failed earlier.
    if (!workerReady) getWorker().postMessage({ type: 'load' });
    setStatus(workerReady ? 'listening' : 'loading');

    try {
      st.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      listeners.delete(st.listener);
      s.current = null;
      setStatus('error');
      setError(err?.name === 'NotAllowedError' || err?.name === 'SecurityError'
        ? 'Microphone access is blocked. Allow it in your browser’s site settings, then try again.'
        : err?.name === 'NotFoundError' ? 'No microphone found. Plug one in and try again.' : 'Couldn’t start the microphone.');
      return;
    }
    if (st.stopping || st.done) { teardownAudio(st); return; }

    const Ctx = window.AudioContext || window.webkitAudioContext;
    st.ctx = new Ctx();
    const url = URL.createObjectURL(new Blob([TAP_SRC], { type: 'application/javascript' }));
    try { await st.ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    if (st.stopping || st.done) { teardownAudio(st); return; }
    st.src = st.ctx.createMediaStreamSource(st.stream);
    st.node = new AudioWorkletNode(st.ctx, 'hb-tap');
    st.src.connect(st.node);
    const resample = makeResampler(st.ctx.sampleRate);
    let carry = new Float32Array(0); // samples not yet analysed as a full frame
    st.node.port.onmessage = (e) => {
      if (st.stopping) return;
      const pcm = resample(e.data);
      if (!pcm.length) return;
      st.chunks.push(pcm); st.len += pcm.length;
      // Voice activity, per 30 ms frame, against an adaptive noise floor.
      const a = new Float32Array(carry.length + pcm.length); a.set(carry); a.set(pcm, carry.length);
      let i = 0; let peak = 0;
      for (; i + FRAME <= a.length; i += FRAME) {
        let sum = 0; for (let j = i; j < i + FRAME; j++) sum += a[j] * a[j];
        const r = Math.sqrt(sum / FRAME);
        st.noise = r < st.noise ? st.noise * 0.9 + r * 0.1 : st.noise * 0.999 + r * 0.001;
        const v = r > Math.max(0.01, st.noise * 3);
        st.frameRms.push({ r, v });
        if (v) { st.voiced = true; st.silence = 0; } else st.silence += FRAME;
        peak = Math.max(peak, r);
      }
      carry = a.slice(i);
      setLevel(Math.min(1, peak * 9));
      pump();
    };
    const t0 = Date.now();
    st.clock = setInterval(() => setSeconds(Math.floor((Date.now() - t0) / 1000)), 500);
  }, [onWorkerMessage, pump]);

  // Start fetching the model before the first click (hover/focus on the mic).
  const warm = useCallback(() => { if (speechSupported()) getWorker(); }, []);

  // Leaving the page mid-sentence: release the mic. The worker (and its
  // loaded model) is kept for the next time.
  useEffect(() => () => {
    const st = s.current; if (!st) return;
    st.done = true; clearInterval(st.clock); listeners.delete(st.listener); teardownAudio(st); s.current = null;
  }, []);

  return { status, progress, level, seconds, error, supported, start, stop, warm };
}
