// The Durable Object is exported from its own file, so tests can load the handler without Cloudflare's runtime.
export { default } from './index.ts';
export { Reminder } from './object.ts';
