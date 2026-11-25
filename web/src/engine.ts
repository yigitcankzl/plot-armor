// Hosted engine page, embedded by the extension's offscreen document in an iframe.
// It owns Firebase (App Check + AI Logic) because reCAPTCHA needs a normal web origin.
import { identify, judge, judgeImage, onDeviceStatus } from './ai';
import { withBackup } from './demo-backup';
import { profileFor, recapFor } from './profile';
import { thumbnailJpeg } from './thumb';

// Feed text may only go to the cloud with the user's consent. Checked here, not via ONLY_ON_DEVICE:
// the SDK sends every mode to the cloud when the browser has no LanguageModel API at all.
// Thumbnails need on-device *image* input; text-only Nano would silently send the picture to the cloud.
async function assertConsent(allowCloud: boolean, withImage = false) {
  if (!allowCloud && (await onDeviceStatus(withImage)) !== 'available') throw new Error('NEEDS_CLOUD_CONSENT');
}

declare const __ALLOWED_EXTENSIONS__: string[];
// Only our extension (store id, plus dev ids listed in config) and our own pages may drive the engine and its quota.
// With no ids configured (local development) any extension origin is accepted.
const allowedParent = (origin: string) =>
  origin === location.origin ||
  (origin.startsWith('chrome-extension://') && (!__ALLOWED_EXTENSIONS__.length || __ALLOWED_EXTENSIONS__.includes(origin.slice(19))));

const methods: Record<string, (p: any) => Promise<unknown>> = {
  status: async () => ({ onDevice: await onDeviceStatus() }),
  buildProfile: (p) => profileFor(p.shield, p.provided),
  recap: (p) => recapFor(p.shield, p.provided),
  judge: async (p) => {
    await assertConsent(p.allowCloud);
    // An on-device model takes a while per batch on a laptop: give it time before the demo backup steps in.
    const local = (await onDeviceStatus()) === 'available';
    return withBackup(judge(p.profile, p.items, !!p.allowCloud, p.at), p.profile, p.items, p.at?.episode, local ? 80_000 : undefined); // under the extension's 90 s
  },
  identify: async (p) => {
    await assertConsent(p.allowCloud); // a page title is your viewing history: same rule as feed text
    return identify(p.text);
  },
  judgeImage: async (p) => {
    await assertConsent(p.allowCloud, true);
    return judgeImage(p.profile, p.text, await thumbnailJpeg(p.imageUrl));
  },
};

window.addEventListener('message', async (ev) => {
  if (!allowedParent(ev.origin)) return;
  const { id, method, params } = ev.data ?? {};
  if (!id || !methods[method]) return;
  try {
    (ev.source as Window).postMessage({ id, ok: true, result: await methods[method](params) }, ev.origin);
  } catch (e) {
    (ev.source as Window).postMessage({ id, ok: false, error: String((e as Error)?.message ?? e) }, ev.origin);
  }
});
parent.postMessage({ ready: true }, '*'); // carries no data
