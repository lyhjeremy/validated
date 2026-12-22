// Reminders that ring with the app closed. The server gets this phone's push address and two times.
// What the notification says is worked out on the phone, from a note left for the service worker.
import { API } from './ask.tsx';

export const canPush = () => API !== null && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
/** iPhones allow notifications only once the app is on the Home Screen. */
export const needsHomeScreen = () => !canPush() && /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;

const subscription = async () => (await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL))?.pushManager.getSubscription() ?? null;

const send = async (endpoint: string, times: number[]) => {
  const res = await fetch(`${API}/api/remind`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint, times }), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`remind: ${res.status}`);
};

/** Asks for permission and signs up. Returns why it could not, or an empty string. */
export async function allowPush(): Promise<string> {
  try {
    if ((await Notification.requestPermission()) !== 'granted') return 'Notifications are off for this app. Turn them on in your settings, or add the calendar alert.';
    const res = await fetch(`${API}/api/push-key`, { signal: AbortSignal.timeout(8000) });
    const { key } = (await res.json()) as { key: string };
    const registration = await navigator.serviceWorker.ready;
    const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    if (!(await registration.pushManager.getSubscription())) await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
    return '';
  } catch { return 'Reminders could not be set. Add the calendar alert instead.'; }
}

/** Rings 15 minutes before it is time to walk back, and again when it is. */
export async function schedulePush(walkBy: Date, name: string): Promise<boolean> {
  try {
    const sub = await subscription();
    if (!sub) return false;
    const note = await caches.open('reminder-validated');
    await note.put(`${import.meta.env.BASE_URL}reminder.json`, Response.json({ walkBy: walkBy.getTime(), name }));
    await send(sub.endpoint, [walkBy.getTime() - 15 * 60_000, walkBy.getTime()].filter((t) => t > Date.now()));
    return true;
  } catch { return false; }
}

export async function cancelPush(): Promise<void> {
  try { const sub = await subscription(); if (sub) await send(sub.endpoint, []); } catch { /* offline: the reminder may still ring once */ }
}
