// Hosted engine page, embedded by the extension's offscreen document in an iframe.
// It owns Firebase (App Check + AI Logic) because reCAPTCHA needs a normal web origin.
import { buildProfile, judge, onDeviceStatus } from './ai';
import { fetchEpisodes } from './wiki';
import type { Shield } from '../../shared/types';

export async function profileFor(s: Shield, provided?: { seen: string[]; unseen: string[] }) {
  const boundary = s.season ? `Season ${s.season}, episode ${s.episode ?? 0}` : s.note || 'the beginning';
  if (provided) return buildProfile({ title: s.title, boundary, note: s.note, ...provided }, 'provided');
  const eps = s.season ? await fetchEpisodes(s.title).catch(() => []) : [];
  const fmt = (e: { season: number; episode: number; title: string; summary: string }) =>
    `S${e.season}E${e.episode} "${e.title}": ${e.summary}`;
  const watched = (e: { season: number; episode: number }) =>
    e.season < s.season! || (e.season === s.season && e.episode <= (s.episode ?? 0));
  const seen = eps.filter(watched).slice(-6).map(fmt); // recent context is enough
  const unseen = eps.filter((e) => !watched(e)).map(fmt);
  return buildProfile({ title: s.title, boundary, note: s.note, seen, unseen }, eps.length ? 'wikipedia' : 'model-knowledge');
}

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
