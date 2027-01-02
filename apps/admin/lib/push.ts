import { apiFetch } from './api';

/** Notifications on this phone, for staff (docs/sign-up-approval.md). "on" only
 *  ever means that the API has saved this phone. */
export type PushState = 'on' | 'off' | 'blocked' | 'addToHomeScreen' | 'unsupported' | 'notSetUp' | 'failed';
const SAVE = '/student/notifications/push';

const isIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Null when this browser can show notifications. */
function whyNot(): PushState | null {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return null;
  // iPhone offers them only to a site opened from the Home Screen.
  return isIPhone() && !window.matchMedia('(display-mode: standalone)').matches ? 'addToHomeScreen' : 'unsupported';
}

const serverKey = async () => {
  const { key, enabled } = await apiFetch<{ key: string; enabled: boolean }>(`${SAVE}/vapid-key`);
  return enabled ? key : null;
};
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const current = async () => (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription() ?? null;
async function save(sub: PushSubscription) {
  const { endpoint, keys } = sub.toJSON();
  await apiFetch(`${SAVE}/subscribe`, { method: 'POST', body: JSON.stringify({ endpoint, keys }) });
}
/** A subscription made with other server keys gets nothing any more. */
function madeWith(sub: PushSubscription, key: string): boolean {
  const own = sub.options?.applicationServerKey;
  return !own || String(new Uint8Array(own)) === String(bytes(key));
}

/** On opening the page. Saves the phone again, in case the API dropped it. */
export async function pushState(): Promise<PushState> {
  try {
    const key = await serverKey();
    if (!key) return 'notSetUp';
    const no = whyNot();
    if (no) return no;
    if (Notification.permission === 'denied') return 'blocked';
    const sub = await current();
    if (!sub || Notification.permission !== 'granted' || !madeWith(sub, key)) return 'off';
    await save(sub);
    return 'on';
  } catch {
    return 'failed';
  }
}

export async function turnOnPush(): Promise<PushState> {
  try {
    const no = whyNot();
    if (no) return no;
    // First, because iPhone asks only straight after a tap.
    const answer = await Notification.requestPermission();
    if (answer !== 'granted') return answer === 'denied' ? 'blocked' : 'off';
    const key = await serverKey();
    if (!key) return 'notSetUp';
    await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    const { pushManager } = await navigator.serviceWorker.ready;
    let sub = await pushManager.getSubscription();
    if (sub && !madeWith(sub, key)) {
      await sub.unsubscribe();
      sub = null;
    }
    await save(sub ?? (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) })));
    return 'on';
  } catch {
    return 'failed';
  }
}

export async function turnOffPush(): Promise<PushState> {
  try {
    const sub = await current();
    if (sub) {
      await apiFetch(`${SAVE}/unsubscribe`, { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
    return 'off';
  } catch {
    return 'failed';
  }
}

export async function sendTestPush(): Promise<boolean> {
  try {
    const sub = await current();
    return !!sub && (await apiFetch<{ sent: boolean }>('/admin/sign-up-approvals/test-notification', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) })).sent;
  } catch {
    return false;
  }
}
