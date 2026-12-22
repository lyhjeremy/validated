// Polite page reading: robots.txt first, one request at a time, five seconds between requests to a site.
const AGENT = 'validated-research/0.1 (public parking rules)';
const last = new Map<string, number>();
const robots = new Map<string, string>();

async function wait(host: string) {
  const due = (last.get(host) ?? 0) + 5000 - Date.now();
  if (due > 0) await new Promise((r) => setTimeout(r, due));
  last.set(host, Date.now());
}

/** True when robots.txt lets this agent read the path. The longest matching rule wins. */
export function allowed(robotsTxt: string, path: string, agent = 'validated-research'): boolean {
  const groups: { agents: string[]; rules: [boolean, string][] }[] = [];
  let group: (typeof groups)[number] | null = null;
  for (const line of robotsTxt.split('\n')) {
    const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(line);
    if (!m) continue;
    const key = (m[1] as string).toLowerCase();
    const value = (m[2] as string).trim();
    if (key === 'user-agent') {
      if (!group || group.rules.length) { group = { agents: [], rules: [] }; groups.push(group); }
      group.agents.push(value.toLowerCase());
    } else if (group && value) group.rules.push([key === 'allow', value]);
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.includes(a)));
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
  const pattern = (rule: string) => {
    const anchored = rule.endsWith('$');
    const body = (anchored ? rule.slice(0, -1) : rule).replace(/[.+?^{}()|[\]\\$]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${body}${anchored ? '$' : ''}`);
  };
  const matches = rules.filter(([, rule]) => pattern(rule).test(path));
  matches.sort((a, b) => b[1].length - a[1].length || Number(b[0]) - Number(a[0]));
  return matches[0]?.[0] ?? true;
}

export const textOf = (html: string) => html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ').trim();

export async function fetchPage(url: string): Promise<string | null> {
  const u = new URL(url);
  if (!robots.has(u.host)) {
    await wait(u.host);
    const res = await fetch(`${u.origin}/robots.txt`, { headers: { 'user-agent': AGENT }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    // No robots.txt means no restriction. A server error means we do not know, so stay out.
    robots.set(u.host, res?.ok ? await res.text() : res && res.status < 500 ? '' : 'User-agent: *\nDisallow: /');
  }
  if (!allowed(robots.get(u.host) ?? '', u.pathname + u.search)) return null;
  await wait(u.host);
  const res = await fetch(url, { headers: { 'user-agent': AGENT, accept: 'text/html' }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok || !/text\/html|text\/plain/.test(res.headers.get('content-type') ?? '')) return null;
  const text = textOf((await res.text()).slice(0, 3_000_000));
  return text.length > 200 ? text : null;
}
