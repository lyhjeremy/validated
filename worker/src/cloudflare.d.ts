// The little of Cloudflare's runtime this Worker uses.
declare module 'cloudflare:workers' {
  export class DurableObject<E = unknown> {
    protected env: E;
    protected ctx: { storage: { get<T = unknown>(key: string): Promise<T | undefined>; put(entries: Record<string, unknown>): Promise<void>; put(key: string, value: unknown): Promise<void>; deleteAll(): Promise<void>; deleteAlarm(): Promise<void>; setAlarm(at: number): Promise<void> } };
    alarm?(): Promise<void>;
  }
}
