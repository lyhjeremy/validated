// One Durable Object per phone: it holds the times still to come and rings at each.
import { DurableObject } from 'cloudflare:workers';
import { type PushEnv, pushAddress, vapidHeader } from './reminder.ts';

export class Reminder extends DurableObject<PushEnv> {
  async set(endpoint: string, times: number[]): Promise<void> {
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
    const [first] = times;
    if (first === undefined) return;
    await this.ctx.storage.put({ endpoint, times });
    await this.ctx.storage.setAlarm(first);
  }

  override async alarm(): Promise<void> {
    const endpoint = pushAddress(await this.ctx.storage.get('endpoint'));
    const times = ((await this.ctx.storage.get<number[]>('times')) ?? []).filter((t) => t > Date.now() + 30_000);
    if (endpoint) {
      const res = await fetch(endpoint, { method: 'POST', headers: { authorization: await vapidHeader(endpoint, this.env, Date.now()), ttl: '900', urgency: 'high', 'content-length': '0' } });
      // The phone has unsubscribed: forget it.
      if (res.status === 404 || res.status === 410) { await this.ctx.storage.deleteAll(); return; }
    }
    const [next] = times;
    if (next === undefined) { await this.ctx.storage.deleteAll(); return; }
    await this.ctx.storage.put('times', times);
    await this.ctx.storage.setAlarm(next);
  }
}
