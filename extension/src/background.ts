// Service worker: keeps the offscreen engine alive, routes engine calls, owns the stats counter.
import { DEMO_BOUNDARY, demoNext, demoSynopses } from '../../shared/demo-show';
import { DEMO_PROFILES } from '../../shared/demo-profile';
import { emptyStats, type Shield, type Stats } from '../../shared/types';
import { recheck } from './after';

let creating: Promise<void> | null = null; // one shared creation, so concurrent callers all wait for it
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return creating ?? undefined;
  creating ??= chrome.offscreen
    .createDocument({
      url: 'offscreen.html',
      reasons: [chrome.offscreen.Reason.IFRAME_SCRIPTING],
      justification: 'Hosts the Plot Armor engine page that runs Firebase AI Logic (Gemini Nano on-device, Gemini in the cloud).',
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

async function engine(method: string, params: unknown) {
  await ensureOffscreen();
  const r = await chrome.runtime.sendMessage({ target: 'offscreen', method, params });
  if (!r?.ok) throw new Error(r?.error ?? 'engine unavailable');
  return r.result;
}

/** Learns a show and saves its shield, then re-checks the posts kept for it at the new line (returns how many are safe now).
 * Lives here, not in the popup: closing the popup must not lose a shield. */
async function protect(s: Shield) {
  delete s.strictUntil; // a new line ends air night
  const saved = s.id === 'demo' && s.episode !== DEMO_BOUNDARY.episode ? undefined : DEMO_PROFILES[s.id];
  const build = engine('buildProfile', { shield: s, provided: s.id === 'demo' ? demoSynopses(s.episode ?? 0) : undefined });
  try {
    // With a saved demo profile at hand, don't sit through rate-limit retries.
    s.profile = await (saved ? Promise.race([build, new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), 15_000))]) : build);
    statsChain = statsChain.then(() => addStats({ cloudCalls: 1 }));
  } catch (e) {
    if (!saved) throw e;
    build.catch(() => {}); // may still fail later; already handled
    s.profile = { ...saved, saved: true };
  }
  if (s.id === 'demo') s.profile!.next = demoNext(s.episode ?? 0);
  const write = shieldChain.then(async () => {
    const { shields = [] } = (await chrome.storage.local.get('shields')) as { shields?: Shield[] };
    const has = shields.some((x) => x.id === s.id); // keep its place in the list
    await chrome.storage.local.set({ shields: has ? shields.map((x) => (x.id === s.id ? s : x)) : [...shields, s] });
  });
  shieldChain = write.catch(() => {});
  await write;
  const { cloudOk } = await chrome.storage.local.get('cloudOk');
  return recheck(s, engine, !!cloudOk).catch(() => 0);
}
let shieldChain: Promise<unknown> = Promise.resolve();

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (msg?.target === 'offscreen') return; // meant for the offscreen document
  if (msg?.type === 'stats') {
    statsChain = statsChain.then(() => addStats(msg.delta));
    return;
  }
  if (msg?.type === 'badge') {
    const tabId = sender.tab?.id;
    if (tabId === undefined) return;
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#bbf453' });
    chrome.action.setBadgeTextColor({ tabId, color: '#191a17' });
    chrome.action.setBadgeText({ tabId, text: msg.n ? String(msg.n) : '' });
    return;
  }
  if (msg?.type === 'protect') {
    protect(msg.shield).then((freed) => send({ ok: true, freed }), (e) => send({ ok: false, error: String(e?.message ?? e) }));
    return true;
  }
  if (msg?.type === 'engine') {
    ensureOffscreen()
      .then(() => chrome.runtime.sendMessage({ target: 'offscreen', method: msg.method, params: msg.params }))
      .then(send, (e) => send({ ok: false, error: String(e) }));
    return true; // async response
  }
});

ensureOffscreen(); // warm the engine whenever the worker starts, so the first feed check isn't slow
