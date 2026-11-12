// Hosted engine page, embedded by the extension's offscreen document in an iframe.
// It owns Firebase (App Check + AI Logic) because reCAPTCHA needs a normal web origin.
import { judge, onDeviceStatus } from './ai';
import { profileFor } from './profile';

const methods: Record<string, (p: any) => Promise<unknown>> = {
  status: async () => ({ onDevice: await onDeviceStatus() }),
  buildProfile: (p) => profileFor(p.shield, p.provided),
  judge: (p) => judge(p.profile, p.items),
};

// Only our extension (any chrome-extension:// parent; Hosting also sets frame-ancestors) or same-origin pages may drive the engine.
window.addEventListener('message', async (ev) => {
  if (!(ev.origin.startsWith('chrome-extension://') || ev.origin === location.origin)) return;
  const { id, method, params } = ev.data ?? {};
  if (!id || !methods[method]) return;
  try {
    (ev.source as Window).postMessage({ id, ok: true, result: await methods[method](params) }, ev.origin);
  } catch (e) {
    (ev.source as Window).postMessage({ id, ok: false, error: String((e as Error)?.message ?? e) }, ev.origin);
  }
});
parent.postMessage({ ready: true }, '*'); // carries no data
