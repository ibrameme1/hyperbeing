import { useEffect } from 'react';
import { Mic, Square, Loader2 } from 'lucide-react';
import useSpeechToText from '../voice/useSpeechToText';

// Mic control for a text box: tap, talk, watch the words stream in, tap Done.
// Owns the speech hook so the mic level / timer (updated ~20×/s) re-render
// only this button, not the page around it. The parent receives:
//   onStart()                    right before recording, to remember the text already typed
//   onText(text, { final })      committed + interim transcript of this session
//   onStatus(status)             'idle' | 'loading' | 'listening' | 'finishing' | 'error'
//   onError(message|null)
//   onProgress(0..100)           first-use model download
export default function VoiceInputButton({ isDark, disabled, onStart, onText, onStatus, onError, onProgress }) {
  const { status, progress, level, seconds, error, supported, start, stop, warm } = useSpeechToText({ onText });

  useEffect(() => { onStatus?.(status); }, [status, onStatus]);
  useEffect(() => { onError?.(error); }, [error, onError]);
  // The parent's caption shows the one-time model download progress.
  const pct = Math.round(progress * 100);
  useEffect(() => { onProgress?.(pct); }, [pct, onProgress]);

  if (!supported) return null;

  const active = status === 'loading' || status === 'listening';
  const finishing = status === 'finishing';
  const mm = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  const onClick = () => {
    if (active) { stop(); return; }
    if (finishing) return;
    onStart?.();
    start();
  };

  // Five bars that follow the mic level, centre-weighted so it reads as a voice.
  const bars = [0.55, 0.85, 1, 0.8, 0.5].map((w, i) => Math.max(3, Math.round(3 + level * w * 13 * (0.75 + 0.25 * Math.sin(seconds * 3 + i)))));

  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={warm}
      onFocus={warm}
      disabled={(disabled && !active) || finishing}
      aria-pressed={active}
      aria-label={active ? 'Stop voice input' : finishing ? 'Finishing transcription' : 'Speak your brief'}
      title={active ? 'Done talking' : 'Speak your brief. Transcribed on your device with open-source Whisper.'}
      style={{
        display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0,
        padding: '8px 12px', borderRadius: 10, cursor: finishing ? 'progress' : 'pointer',
        fontSize: 11, fontWeight: 600, fontFamily: 'Inter,sans-serif',
        border: active ? '1px solid rgba(252,115,77,0.55)' : (isDark ? '1px solid #272C31' : '1px solid #e8e8e8'),
        background: active ? 'rgba(252,115,77,0.10)' : (isDark ? '#0A0C0E' : '#f0f0f0'),
        color: active ? (isDark ? '#FFB49C' : '#B7401F') : (isDark ? '#999' : '#555'),
        transition: 'background 0.15s, color 0.15s, border-color 0.15s',
        opacity: disabled && !active ? 0.5 : 1,
      }}
    >
      {finishing ? (
        <>
          <Loader2 size={13} className="animate-spin" />
          <span>Finishing…</span>
        </>
      ) : active ? (
        <>
          <span aria-hidden="true" className="hb-rec-dot" style={{ width: 7, height: 7, borderRadius: 99, background: '#FC734D', boxShadow: '0 0 0 3px rgba(252,115,77,0.25)' }} />
          <span aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 2, height: 16 }}>
            {bars.map((h, i) => (
              <span key={i} style={{ width: 2.5, height: h, borderRadius: 2, background: '#0297DE', transition: 'height 90ms linear' }} />
            ))}
          </span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{mm}</span>
          <Square size={11} fill="currentColor" />
          <span>Done</span>
        </>
      ) : (
        <>
          <Mic size={13} />
          <span>Talk it out</span>
        </>
      )}
      <style>{'@keyframes hb-rec{50%{opacity:.35}}.hb-rec-dot{animation:hb-rec 1.2s ease-in-out infinite}@media (prefers-reduced-motion:reduce){.hb-rec-dot{animation:none}}'}</style>
    </button>
  );
}
