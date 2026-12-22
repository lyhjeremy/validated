// Reads typed and spoken requests with Workers AI. Nothing is stored or logged.
import { cleanFields } from '../../shared/engine/parse.ts';
import { PROMPT, readJson, SCHEMA } from './model.ts';
import { pushAddress, ringTimes } from './reminder.ts';

export type Env = {
  AI: { run(model: string, input: unknown): Promise<unknown> };
  LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  PARSE_MODEL: string;
  SPEECH_MODEL: string;
  // Where the public repository publishes the current data. Unset until that repository exists.
  DATA_URL?: string;
  VAPID_PUBLIC?: string;
  REMINDERS?: { idFromName(name: string): unknown; get(id: unknown): { set(endpoint: string, times: number[]): Promise<void> } };
};

const MAX_TEXT = 300;
const MAX_AUDIO = 1_500_000;
const PARSE_TIMEOUT_MS = 6000;
const ORIGINS = /^(https:\/\/lyhjeremy\.com|http:\/\/localhost:\d+)$/;

const failure = (err: unknown) => (/quota|allocation|neuron|4006|3036|429/i.test(String(err)) ? 'quota' : 'unavailable');

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try { return await Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('timeout')), ms); })]); } finally { if (timer) clearTimeout(timer); }
}

async function parse(request: Request, env: Env): Promise<[number, unknown]> {
  const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
  const sentence = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!sentence || sentence.length > MAX_TEXT) return [400, { error: 'bad_request' }];
  const out = await withTimeout(env.AI.run(env.PARSE_MODEL, {
    messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: sentence }],
    response_format: { type: 'json_schema', json_schema: SCHEMA }, temperature: 0, max_tokens: 250,
  }), PARSE_TIMEOUT_MS);
  return [200, { fields: cleanFields(readJson(out), sentence) }];
}

// Stores, replaces or (with no times) cancels one phone's reminders.
async function remind(request: Request, env: Env): Promise<[number, unknown]> {
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown; times?: unknown } | null;
  const endpoint = pushAddress(body?.endpoint);
  const times = ringTimes(body?.times, Date.now());
  if (!endpoint || !times) return [400, { error: 'bad_request' }];
  if (!env.REMINDERS) return [503, { error: 'unavailable' }];
  await env.REMINDERS.get(env.REMINDERS.idFromName(endpoint.href)).set(endpoint.href, times);
  return [200, { ok: true }];
}

async function transcribe(request: Request, env: Env): Promise<[number, unknown]> {
  const audio = new Uint8Array(await request.arrayBuffer());
  if (!audio.length || audio.length > MAX_AUDIO) return [400, { error: 'bad_request' }];
  let binary = '';
  for (let i = 0; i < audio.length; i += 0x8000) binary += String.fromCharCode(...audio.subarray(i, i + 0x8000));
  const out = (await withTimeout(env.AI.run(env.SPEECH_MODEL, { audio: btoa(binary), vad_filter: true }), 10_000)) as { text?: string };
  return [200, { text: (out.text ?? '').trim().slice(0, MAX_TEXT) }];
}

// Turns an address or a place name into points in Los Angeles County, using OpenStreetMap's search.
// Its terms allow light use: one search per press of Enter, never while typing, and answers are cached.
async function geocode(query: string): Promise<[number, unknown]> {
  const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: query, format: 'jsonv2', limit: '5', countrycodes: 'us', viewbox: '-118.95,34.83,-117.64,33.6', bounded: '1' })}`;
  const res = await withTimeout(fetch(url, { headers: { 'user-agent': 'validated-parking-app' }, cf: { cacheTtl: 86_400, cacheEverything: true } } as RequestInit), 6000);
  if (!res.ok) return [503, { error: 'unavailable' }];
  const found = (await res.json()) as { lat: string; lon: string; name?: string; display_name: string }[];
  return [200, { places: found.map((f) => ({ name: f.name || f.display_name.split(',')[0], address: f.display_name.replace(/, (Los Angeles County|California|United States).*?(?=,|$)/g, ''), lat: Number(f.lat), lng: Number(f.lon) })) }];
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const origin = request.headers.get('origin') ?? '';
    const cors: Record<string, string> = ORIGINS.test(origin) ? { 'access-control-allow-origin': origin, vary: 'origin' } : {};
    const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { ...cors, 'cache-control': 'no-store' } });
    if (pathname === '/api/health') return reply(200, { ok: true });
    if (pathname === '/api/data' && request.method === 'GET') {
      if (!env.DATA_URL) return reply(404, { error: 'not_found' });
      const res = await fetch(env.DATA_URL, { cf: { cacheTtl: 3600, cacheEverything: true } } as RequestInit).catch(() => null);
      if (!res?.ok) return reply(502, { error: 'unavailable' });
      return new Response(res.body, { headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' } });
    }
    if (pathname === '/api/geocode' && request.method === 'GET') {
      const q = new URL(request.url).searchParams.get('q')?.trim() ?? '';
      if (!q || q.length > MAX_TEXT) return reply(400, { error: 'bad_request' });
      if (origin && !cors['access-control-allow-origin']) return reply(403, { error: 'forbidden' });
      if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' })).success) return reply(429, { error: 'slow_down' });
      try { return reply(...(await geocode(q))); } catch { return reply(503, { error: 'unavailable' }); }
    }
    if (pathname === '/api/push-key' && request.method === 'GET') return env.VAPID_PUBLIC ? reply(200, { key: env.VAPID_PUBLIC }) : reply(404, { error: 'not_found' });
    const handler = pathname === '/api/parse' ? parse : pathname === '/api/transcribe' ? transcribe : pathname === '/api/remind' ? remind : null;
    if (!handler) return reply(404, { error: 'not_found' });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type' } });
    if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
    if (origin && !cors['access-control-allow-origin']) return reply(403, { error: 'forbidden' });
    if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' })).success) return reply(429, { error: 'slow_down' });
    try {
      const [status, body] = await handler(request, env);
      return reply(status, body);
    } catch (err) {
      return reply(503, { error: failure(err) });
    }
  },
};
