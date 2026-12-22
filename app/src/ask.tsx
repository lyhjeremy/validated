// The sentence reader and the recorder. Both go only to this project's own server.
import { useEffect, useRef, useState } from 'react';
import type { Fields } from '../../shared/engine/parse.ts';

// Empty in development (Vite forwards /api to the local server). Without an address, a built app offers the form only.
const API: string | null = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? '' : null);
export const canAsk = API !== null;
const RECORD_MS = 20_000;

/** The server's current data when it has some, otherwise the copy that shipped with the app. */
export async function loadParkingData<T extends { areas: unknown[] }>(): Promise<T> {
  if (API !== null) {
    try {
      const res = await fetch(`${API}/api/data`, { signal: AbortSignal.timeout(3000) });
      const body = res.ok ? ((await res.json()) as T) : null;
      if (body && Array.isArray(body.areas) && body.areas.length) return body;
    } catch { /* fall back to the bundled copy */ }
  }
  const res = await fetch(`${import.meta.env.BASE_URL}data.json`);
  if (!res.ok) throw new Error(`data.json: ${res.status}`);
  const body = (await res.json()) as T;
  // A file of the wrong shape shows the error message, never a blank page.
  if (!Array.isArray(body?.areas) || !body.areas.length) throw new Error('data.json: no areas');
  return body;
}

export type Reading = { fields: Fields } | { problem: string };

const PROBLEMS: Record<string, string> = {
  quota: "Today's free reading allowance is used up. Use the buttons; it resets at 5 PM Pacific.",
  slow_down: 'Too many requests in a row. Wait a minute, or use the buttons.',
};
const problem = (code?: string) => PROBLEMS[code ?? ''] ?? 'Could not read that. Use the buttons instead.';

export async function readSentence(text: string): Promise<Reading> {
  try {
    const res = await fetch(`${API}/api/parse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: text.slice(0, 300) }), signal: AbortSignal.timeout(8000) });
    const body = (await res.json()) as { fields?: Fields; error?: string };
    return body.fields ? { fields: body.fields } : { problem: problem(body.error) };
  } catch { return { problem: problem() }; }
}

export function Mic({ onText, onProblem }: { onText: (text: string) => void; onProblem: (message: string) => void }) {
  const [state, setState] = useState<'idle' | 'recording' | 'reading'>('idle');
  const recorder = useRef<MediaRecorder | null>(null);
  useEffect(() => () => recorder.current?.stream.getTracks().forEach((t) => { t.stop(); }), []);
  if (!canAsk || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return null;

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const parts: Blob[] = [];
      const timer = setTimeout(() => rec.state === 'recording' && rec.stop(), RECORD_MS);
      rec.ondataavailable = (e) => parts.push(e.data);
      rec.onstop = async () => {
        clearTimeout(timer);
        for (const t of stream.getTracks()) t.stop();
        setState('reading');
        try {
          const res = await fetch(`${API}/api/transcribe`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: new Blob(parts), signal: AbortSignal.timeout(12_000) });
          const body = (await res.json()) as { text?: string; error?: string };
          if (body.text) onText(body.text); else onProblem(body.error ? problem(body.error) : 'No words came through. Try again, or type.');
        } catch { onProblem(problem()); }
        setState('idle');
      };
      recorder.current = rec;
      rec.start();
      setState('recording');
    } catch { onProblem('The microphone is not available. Type instead.'); }
  };
  return <button type="button" disabled={state === 'reading'} aria-pressed={state === 'recording'} onClick={() => (state === 'recording' ? recorder.current?.stop() : void start())}>{state === 'recording' ? 'Stop' : state === 'reading' ? 'Reading' : 'Speak'}</button>;
}
