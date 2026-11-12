// Service worker: keeps the offscreen engine alive, routes engine calls, owns the stats counter.
import { emptyStats, type Stats } from '../../shared/types';

let creating: Promise<void> | null = null; // one shared creation, so concurrent callers all wait for it
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return creating ?? undefined;
  creating ??= chrome.offscreen
    .createDocument({
      url: 'offscreen.html',
      reasons: [chrome.offscreen.Reason.IFRAME_SCRIPTING],
      justification: 'Hosts the Spoiler Shield engine page that runs Firebase AI Logic (Gemini Nano on-device, Gemini in the cloud).',
    })
    .finally(() => (creating = null));
  return creating;
}

async function addStats(delta: Partial<Stats>) {
  const { stats = emptyStats() } = await chrome.storage.local.get('stats');
  for (const [k, v] of Object.entries(delta)) (stats as any)[k] = ((stats as any)[k] ?? 0) + (v ?? 0);
  await chrome.storage.local.set({ stats });
}
let statsChain = Promise.resolve(); // ponytail: serialise read-modify-write in this one worker

chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  if (msg?.target === 'offscreen') return; // meant for the offscreen document
  if (msg?.type === 'stats') {
    statsChain = statsChain.then(() => addStats(msg.delta));
    return;
  }
  if (msg?.type === 'engine') {
    ensureOffscreen()
      .then(() => chrome.runtime.sendMessage({ target: 'offscreen', method: msg.method, params: msg.params }))
      .then(send, (e) => send({ ok: false, error: String(e) }));
    return true; // async response
  }
});

ensureOffscreen(); // warm the engine whenever the worker starts, so the first feed check isn't slow
