// Hosted engine page, embedded by the extension's offscreen document in an iframe.
// It owns Firebase (App Check + AI Logic) because reCAPTCHA needs a normal web origin.
import { judge, judgeImage, onDeviceStatus } from './ai';
import { profileFor, recapFor } from './profile';
import { thumbnailJpeg } from './thumb';

// Feed text may only go to the cloud with the user's consent. Checked here, not via ONLY_ON_DEVICE:
// the SDK sends every mode to the cloud when the browser has no LanguageModel API at all.
async function assertConsent(allowCloud: boolean) {
  if (!allowCloud && (await onDeviceStatus()) !== 'available') throw new Error('NEEDS_CLOUD_CONSENT');
}

const methods: Record<string, (p: any) => Promise<unknown>> = {
  status: async () => ({ onDevice: await onDeviceStatus() }),
  buildProfile: (p) => profileFor(p.shield, p.provided),
  recap: (p) => recapFor(p.shield, p.provided),
  judge: async (p) => {
    await assertConsent(p.allowCloud);
    return judge(p.profile, p.items);
  },
  judgeImage: async (p) => {
    await assertConsent(p.allowCloud);
    return judgeImage(p.profile, p.text, await thumbnailJpeg(p.imageUrl));
  },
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
