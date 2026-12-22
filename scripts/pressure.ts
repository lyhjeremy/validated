// Hammers a local server with requests that never reach the AI. Usage: npx tsx scripts/pressure.ts [http://localhost:8787]
export {};
const base = process.argv[2] ?? 'http://localhost:8787';
if (!/^http:\/\/(localhost|127\.0\.0\.1):/.test(base)) throw new Error('Local servers only.');

const cases: [string, string, RequestInit][] = [
  ['health', '/api/health', {}],
  ['not found', '/nope', {}],
  ['wrong method', '/api/parse', { method: 'DELETE' }],
  ['bad json', '/api/parse', { method: 'POST', body: '{{{' }],
  ['empty', '/api/parse', { method: 'POST', body: '{"text":""}' }],
  ['too long', '/api/parse', { method: 'POST', body: JSON.stringify({ text: 'a'.repeat(100_000) }) }],
  ['foreign origin', '/api/parse', { method: 'POST', body: '{}', headers: { origin: 'https://evil.example' } }],
  ['huge audio', '/api/transcribe', { method: 'POST', body: new Uint8Array(3_000_000) }],
  ['no audio', '/api/transcribe', { method: 'POST', body: new Uint8Array(0) }],
  ['preflight', '/api/parse', { method: 'OPTIONS', headers: { origin: 'https://lyhjeremy.com' } }],
];
async function burst(total: number, width: number, ip: (i: number) => string) {
  const status = new Map<string, number>();
  const times: number[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: width }, async () => {
    for (let i = next++; i < total; i = next++) {
      const [name, path, init] = cases[i % cases.length] as (typeof cases)[number];
      const t = performance.now();
      let code: string;
      try { const r = await fetch(base + path, { ...init, headers: { ...init.headers, 'cf-connecting-ip': ip(i) }, signal: AbortSignal.timeout(15_000) }); await r.arrayBuffer(); code = String(r.status); } catch { code = 'no answer'; }
      times.push(performance.now() - t);
      status.set(`${name} ${code}`, (status.get(`${name} ${code}`) ?? 0) + 1);
    }
  }));
  times.sort((a, b) => a - b);
  const at = (q: number) => Math.round(times[Math.floor(q * (times.length - 1))] ?? 0);
  console.log(`${total} requests, ${width} at once: median ${at(0.5)} ms, 99th ${at(0.99)} ms, slowest ${at(1)} ms`);
  console.log([...status].sort().map(([k, n]) => `  ${k}: ${n}`).join('\n'));
}
await burst(2000, 50, (i) => `ip-${i}`);
await burst(2000, 200, (i) => `ip2-${i}`);
console.log('one visitor, 60 requests in a row:');
await burst(60, 1, () => 'same-visitor');
const after = await fetch(`${base}/api/health`);
console.log(`health after: ${after.status}`);
