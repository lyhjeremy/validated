import { describe, expect, it } from 'vitest';
import worker, { type Env } from '../src/index.ts';
import { readJson } from '../src/model.ts';

const env = (run: Env['AI']['run'], success = true): Env => ({ AI: { run }, LIMIT: { limit: async () => ({ success }) }, PARSE_MODEL: 'm', SPEECH_MODEL: 's' });
const post = (e: Env, path: string, body: BodyInit, headers: Record<string, string> = {}) => worker.fetch(new Request(`http://x${path}`, { method: 'POST', body, headers }), e);
const answers = (fields: object) => env(async () => ({ response: fields }));

describe('parse', () => {
  it('keeps what the sentence says and drops what it does not', async () => {
    const res = await post(answers({ mode: 'find', place: 'The Grove', stayMinutes: 120, space: '214', freeOnly: true }), '/api/parse', JSON.stringify({ text: 'dinner at the grove' }));
    expect(await res.json()).toMatchObject({ fields: { place: 'The Grove', stayMinutes: null, space: null, freeOnly: false } });
  });
  it('reports a used-up daily allowance so the app can show the form', async () => {
    const res = await post(env(async () => { throw new Error('4006: you have used up your daily free allocation of neurons'); }), '/api/parse', JSON.stringify({ text: 'grove' }));
    expect([res.status, await res.json()]).toEqual([503, { error: 'quota' }]);
  });
  it('treats an unreadable answer as unavailable', async () => {
    const res = await post(env(async () => ({ response: 'sorry' })), '/api/parse', JSON.stringify({ text: 'grove' }));
    expect(await res.json()).toEqual({ error: 'unavailable' });
  });
  it('limits visitors, length and origin', async () => {
    const e = env(async () => ({ response: {} }), false);
    expect((await post(e, '/api/parse', '{}')).status).toBe(429);
    const ok = answers({});
    expect((await post(ok, '/api/parse', JSON.stringify({ text: 'a'.repeat(301) }))).status).toBe(400);
    expect((await post(ok, '/api/parse', JSON.stringify({ text: 'grove' }), { origin: 'https://example.com' })).status).toBe(403);
  });
  it('reads both answer shapes', () => {
    expect(readJson({ choices: [{ message: { content: '```json\n{"a":1}\n```' } }] })).toEqual({ a: 1 });
    expect(readJson({ response: { a: 1 } })).toEqual({ a: 1 });
  });
});
