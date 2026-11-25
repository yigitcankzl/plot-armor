// "Saved for after": posts Plot Armor hid are kept in this browser (text + link, last 60) and handed back once a
// re-check at your new line finds them safe. "Air night": when the next episode came out in the last three days,
// offer to hide everything that names the show for 48 hours. Both run in the service worker, the popup and the page.
import { episodeRule, withHint } from '../../shared/episodes';
import type { Saved, Shield } from '../../shared/types';

const MAX = 60;
const DAY = 864e5;
export const STRICT_MS = 2 * DAY;

export const getShelf = async () => ((await chrome.storage.local.get('shelf')).shelf ?? []) as Saved[];

const same = (x: Saved) => x.text.replace(/\s+/g, '').slice(0, 120); // one post shown on two pages

/** Adds posts (newest wins, by key or text), keeps the last MAX. */
export async function keep(add: Saved[]) {
  const keys = new Set([...add.map((x) => x.key), ...add.map(same)]);
  const shelf = (await getShelf()).filter((x) => !keys.has(x.key) && !keys.has(same(x)));
  await chrome.storage.local.set({ shelf: [...shelf, ...add].slice(-MAX) });
}

async function markSafe(keys: Set<string>) {
  if (!keys.size) return;
  const now = Date.now();
  await chrome.storage.local.set({ shelf: (await getShelf()).map((x) => (keys.has(x.key) && !x.safe ? { ...x, safe: now } : x)) });
}

/** Match watched: everything kept for it is safe now. */
export const release = async (id: string) => markSafe(new Set((await getShelf()).filter((x) => x.shield === id).map((x) => x.key)));

/** Forget a removed show's posts. */
export const drop = async (id: string) => chrome.storage.local.set({ shelf: (await getShelf()).filter((x) => x.shield !== id) });

type Engine = (method: string, params: unknown) => Promise<any>; // resolves to the result or throws

/** Re-checks a show's kept posts at its (new) line, like the feed would. Returns how many are safe now. */
export async function recheck(s: Shield, engine: Engine, allowCloud: boolean): Promise<number> {
  const p = s.profile;
  const todo = (await getShelf()).filter((x) => x.shield === s.id && !x.safe);
  if (!p || !todo.length) return 0;
  const free = new Set<string>();
  const items = [];
  for (const x of todo) {
    const rule = s.kind === 'match' ? null : episodeRule(x.text, s.season, s.episode, p.episodes);
    if (rule === 'clear') free.add(x.key);
    else if (rule !== 'hide') items.push({ key: x.key, text: withHint(x.text, rule) });
  }
  const at = s.season ? { season: s.season, episode: s.episode ?? 0 } : undefined;
  try {
    for (let i = 0; i < items.length; i += 12) {
      const r = await engine('judge', { profile: p, items: items.slice(i, i + 12), allowCloud, at });
      for (const v of r.verdicts as { key: string; spoiler: boolean }[]) if (!v.spoiler) free.add(v.key);
    }
  } catch (e) {
    console.warn('[Plot Armor] shelf re-check stopped', e); // not checked = still kept
  }
  // Words are fine now; a thumbnail gets its own look, like on the page. A 'page' thumbnail can't be fetched: kept.
  for (const x of todo.filter((x) => x.thumb && free.has(x.key))) {
    const r = await engine('judgeImage', { profile: p, text: x.text, imageUrl: x.thumb === 'page' ? undefined : x.thumb, allowCloud }).catch(() => null);
    if (r?.spoiler !== false) free.delete(x.key);
  }
  await markSafe(free);
  return free.size;
}

/** The next episode, if it came out in the last three days; `ago` says when in words. */
export function fresh(s: Shield): { season: number; episode: number; ago: string } | null {
  const n = s.profile?.next;
  const t = Date.parse(n?.aired ?? '');
  const age = Date.now() - t;
  if (!n || s.kind === 'match' || !(age >= 0 && age < 3 * DAY)) return null;
  const h = Math.max(1, Math.round(age / 36e5)), d = Math.floor(age / DAY);
  const ago = n.aired!.length > 10 && h < 24 ? `${h} hour${h > 1 ? 's' : ''} ago` : ['today', 'yesterday'][d] ?? `${d} days ago`;
  return { season: n.season, episode: n.episode, ago };
}

export const strict = (s: Shield) => (s.strictUntil ?? 0) > Date.now();
