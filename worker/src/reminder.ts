// The parts of the reminders that need no Cloudflare runtime. Sends "walk back to your car" pushes with the app closed. One Durable Object per phone holds that
// phone's push address and the times still to come, and nothing else. The push carries no text: the
// app's own service worker words it from what is saved on the phone.
export type PushEnv = { VAPID_PUBLIC: string; VAPID_PRIVATE: string };

// Only the browsers' own push services, so this cannot be pointed at anything else.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
export const pushAddress = (value: unknown): URL | null => {
  if (typeof value !== 'string' || value.length > 1000) return null;
  try { const u = new URL(value); return u.protocol === 'https:' && !u.port && PUSH_HOSTS.test(u.hostname) ? u : null; } catch { return null; }
};

/** The times to ring: each in the future and within two days, at most three. */
export const ringTimes = (value: unknown, now: number): number[] | null =>
  Array.isArray(value) && value.length <= 3 && value.every((t) => Number.isInteger(t) && t > now - 60_000 && t < now + 48 * 3_600_000) ? [...(value as number[])].sort((a, b) => a - b) : null;

const b64 = (data: ArrayBuffer | Uint8Array | string) => btoa(typeof data === 'string' ? data : String.fromCharCode(...new Uint8Array(data as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function vapidHeader(endpoint: URL, env: PushEnv, now: number): Promise<string> {
  const jwk = JSON.parse(env.VAPID_PRIVATE) as never;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const unsigned = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud: endpoint.origin, exp: Math.floor(now / 1000) + 3600, sub: 'https://lyhjeremy.com/validated/' }))}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64(signature)}, k=${env.VAPID_PUBLIC}`;
}

