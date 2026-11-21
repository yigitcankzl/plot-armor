// "What are you watching?": when the page you have open names an episode, offer to move your spoiler line there
// (or to protect a show you don't have yet). Never acts on its own; the viewer answers a one-tap card.
import { compileTerms, mentions } from '../../shared/prefilter';
import { markers } from '../../shared/episodes';
import { demoSynopses } from '../../shared/demo-show';
import type { Shield } from '../../shared/types';

export type Offer =
  | { kind: 'move'; shield: Shield; season: number; episode: number }
  | { kind: 'new'; title: string; season: number; episode: number };

type Engine = (method: string, params: unknown) => Promise<any>; // resolves to the result or throws

const past = (s: Shield, m: { season: number; episode: number }) =>
  m.season > (s.season ?? 0) || (m.season === s.season && m.episode > (s.episode ?? 0));

/** Episode numbers come from the marker in the title (a rule); the model is only asked for the show's name. */
export async function decide(title: string, shields: Shield[], engine: Engine, allowCloud: boolean): Promise<Offer | null> {
  const m = markers(title)[0];
  if (!m) return null;
  const shows = shields.filter((s) => s.kind !== 'match');
  const hit = shows.find((s) => mentions(compileTerms([s.title, ...(s.profile?.terms ?? [])]), title));
  if (hit) return past(hit, m) ? { kind: 'move', shield: hit, ...m } : null;
  const id = await engine('identify', { text: title, allowCloud });
  const show = String(id?.show ?? '').trim();
  if (!show) return null;
  const known = shows.find((s) => s.title.toLowerCase() === show.toLowerCase());
  if (known) return past(known, m) ? { kind: 'move', shield: known, ...m } : null;
  return { kind: 'new', title: show, ...m };
}

export const question = (o: Offer) =>
  o.kind === 'move'
    ? [`Looks like you're on S${o.season}·E${o.episode} of ${o.shield.title}.`, `Move my spoiler line to E${o.episode}`]
    : [`Watching ${o.title} S${o.season}·E${o.episode}?`, `Hide spoilers after this episode`];

/** Rebuilds the profile at the new boundary (one cloud call) and saves the shield; the feed re-checks itself. */
export async function apply(o: Offer, engine: Engine) {
  const s: Shield = o.kind === 'move'
    ? { ...o.shield, season: o.season, episode: o.episode, active: true }
    : { id: crypto.randomUUID(), kind: 'show', title: o.title, season: o.season, episode: o.episode, active: true };
  s.profile = await engine('buildProfile', { shield: s, provided: s.id === 'demo' ? demoSynopses(o.episode) : undefined });
  chrome.runtime.sendMessage({ type: 'stats', delta: { cloudCalls: 1 } }).catch(() => {});
  const { shields = [] } = (await chrome.storage.local.get('shields')) as { shields?: Shield[] };
  const has = shields.some((x) => x.id === s.id); // keep its place in the list
  await chrome.storage.local.set({ shields: has ? shields.map((x) => (x.id === s.id ? s : x)) : [...shields, s] });
}

/** Title of what is playing: our demo player, a YouTube watch page. */
export function playingTitle(): string {
  const demo = document.querySelector('[data-ss-watching]')?.textContent;
  if (demo) return demo.trim();
  if (location.hostname.endsWith('youtube.com') && location.pathname === '/watch') {
    return (document.querySelector('ytd-watch-metadata h1')?.textContent ?? '').trim();
  }
  return '';
}

const CSS = `:host{all:initial}.c{position:fixed;top:72px;right:16px;z-index:2147483647;width:320px;font:13px/1.45 system-ui,sans-serif;
color:#e8eaf0;background:rgba(15,17,21,.96);border:1px solid #3a4152;border-radius:12px;padding:12px 14px;box-shadow:0 8px 28px rgba(0,0,0,.4);animation:in .25s ease}
b{display:block;font-size:11px;color:#8b91a1;margin-bottom:4px;letter-spacing:.02em}p{margin:0 0 10px}
.r{display:flex;gap:8px}button{all:unset;cursor:pointer;padding:6px 10px;border-radius:8px;font-weight:600;font-size:12.5px}
.y{background:#7c9cff;color:#0b0d12}.n{color:#aeb4c2;border:1px solid #3a4152}@keyframes in{from{opacity:0;transform:translateY(-4px)}}`;

let host: HTMLElement | null = null;

/** Card on the page: with a yes label it asks (true = yes, false = "Not now"); without, it just says and fades. */
export function card(text: string, yes?: string, ms = 4000): Promise<boolean> {
  host?.remove();
  const el = (host = document.createElement('plot-armor-ask'));
  const root = el.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>${CSS}</style><div class="c"><b>PLOT ARMOR</b><p></p>${yes ? '<div class="r"><button class="y"></button><button class="n">Not now</button></div>' : ''}</div>`;
  root.querySelector('p')!.textContent = text;
  document.documentElement.append(el);
  if (!yes) return (setTimeout(() => el.remove(), ms), Promise.resolve(false));
  root.querySelector('.y')!.textContent = yes;
  return new Promise((ok) => {
    root.querySelector<HTMLElement>('.y')!.onclick = () => ok(true);
    root.querySelector<HTMLElement>('.n')!.onclick = () => (el.remove(), ok(false));
  });
}
