import { describe, expect, it } from 'vitest';
import worker, { type Env } from '../src/index.ts';
import { pushAddress, ringTimes, vapidHeader } from '../src/reminder.ts';

const now = Date.now();

describe('reminders', () => {
  it('accepts only the browsers\u2019 push services', () => {
    expect(pushAddress('https://fcm.googleapis.com/fcm/send/abc')?.hostname).toBe('fcm.googleapis.com');
    expect(pushAddress('https://web.push.apple.com/abc')).not.toBeNull();
    for (const bad of ['http://fcm.googleapis.com/x', 'https://example.org/x', 'https://fcm.googleapis.com.evil.io/x', 'https://fcm.googleapis.com:8443/x', 'nonsense', 5]) expect(pushAddress(bad)).toBeNull();
  });

  it('refuses times that are past, far off or too many', () => {
    expect(ringTimes([now + 2000, now + 1000], now)).toEqual([now + 1000, now + 2000]);
    expect(ringTimes([], now)).toEqual([]);
    for (const bad of [[now - 3_600_000], [now + 72 * 3_600_000], [1, 2, 3, 4], ['soon'], 'x']) expect(ringTimes(bad, now)).toBeNull();
  });

  it('signs a token the push service can check', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const header = await vapidHeader(new URL('https://fcm.googleapis.com/x'), { VAPID_PUBLIC: 'pub', VAPID_PRIVATE: JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)) }, now);
    const [, head, body, sig] = /t=([^.]+)\.([^.]+)\.([^,]+), k=pub$/.exec(header) ?? [];
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, Buffer.from(sig as string, 'base64url'), new TextEncoder().encode(`${head}.${body}`));
    expect(ok).toBe(true);
    expect(JSON.parse(Buffer.from(body as string, 'base64url').toString()).aud).toBe('https://fcm.googleapis.com');
  });

  it('stores times for one phone, and rejects the rest', async () => {
    const stored: unknown[] = [];
    const env = { REMINDERS: { idFromName: (n: string) => n, get: () => ({ set: async (...a: unknown[]) => { stored.push(a); } }) } } as unknown as Env;
    const post = (body: unknown, origin = 'https://lyhjeremy.com') => worker.fetch(new Request('https://x/api/remind', { method: 'POST', headers: { origin }, body: JSON.stringify(body) }), env);
    expect((await post({ endpoint: 'https://web.push.apple.com/a', times: [now + 60_000] })).status).toBe(200);
    expect((await post({ endpoint: 'https://example.org/a', times: [now + 60_000] })).status).toBe(400);
    expect((await post({ endpoint: 'https://web.push.apple.com/a', times: [now + 60_000] }, 'https://example.org')).status).toBe(403);
    expect(stored).toHaveLength(1);
  });
});
