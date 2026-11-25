// Content script: finds feed items, clears unrelated ones locally, sends related ones to the engine in batches,
// checks thumbnails of items whose text looked safe, puts a notice card over spoilers, and shows a live panel.
import { compileTerms, mentions } from '../../shared/prefilter';
import { episodeRule, withHint } from '../../shared/episodes';
import type { FeedItem, Saved, Shield, Stats } from '../../shared/types';
import { panel } from './panel';
import { apply, card, decide, playingTitle, question } from './watching';
import { fresh, keep, strict, STRICT_MS } from './after';

// One selector list for every supported site; keep in sync with content.css.
const ITEMS = [
  // YouTube (verified live 2026-11-12)
  'ytd-rich-item-renderer', 'ytd-video-renderer', 'ytd-compact-video-renderer', 'ytd-reel-item-renderer',
  'ytd-grid-video-renderer', 'ytd-playlist-renderer', 'yt-lockup-view-model', 'ytm-shorts-lockup-view-model', 'ytd-comment-view-model',
  // New Reddit: feed posts are wrapped in <article>; comments must not be shreddit-comment itself (replies nest inside)
  'article:has(> shreddit-post)', 'shreddit-post', 'shreddit-comment > div[slot="comment"]', 'reddit-pdp-right-rail-post',
  'search-telemetry-tracker[view-events="search/view/post"]', 'search-telemetry-tracker[view-events="search/view/comment"]',
  '.search-answers-preview-section', // the AI answer summary on top of search results (seen live 2026-11-23)
  // Old Reddit
  '.thing.link', '.search-result-link', '.thing.comment > .entry',
  // X (signed in)
  'article[data-testid="tweet"]', 'article[data-testid="notification"]', '[data-testid="trend"]', '[data-testid^="news_sidebar_article_"]',
  // Our demo feed
  '[data-ss-item]',
].join(',');
// Thumbnails we can read without extra permissions: YouTube's image CDN allows CORS; the demo feed uses data: URLs.
const THUMBS = 'img[src*="i.ytimg.com/vi"], img[data-ss-thumb]';
let batchSize = 12;
const TRIES = 2; // extra asks after a failed check

type Active = { shield: Shield; re: RegExp | null; name: RegExp | null }; // name: the show's title only (air night)
type Judged = { spoiler: boolean; source: string; by?: 'text' | 'image' | 'fresh' };
type Job = { el: HTMLElement; item: FeedItem; a: Active; rest: Active[]; thumb?: string; tries?: number }; // rest: other matching shields
let active: Active[] = [];
let allowed = new Set<string>(); // items the user marked "not a spoiler"
let loaded = false; // shields read from storage at least once
let shields: Shield[] = []; // all of them, for "what are you watching?"
let cloudOk = false; // user consented to cloud checks when there is no on-device model
let labels = false; // "Label posts" in the live panel: a chip on every post saying where it was decided
const verdicts = new Map<string, Judged>(); // per page, by item key
const queue: Job[] = []; // text checks (batched)
const thumbQueue: Job[] = []; // thumbnail checks (one image per prompt), after text
let busy = false;
let generation = 0; // bumped by load(): late retries must not use an old profile
const RETRY_MS = 12_000;

const hash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return String(h);
};
const stats = (delta: Partial<Stats>) => chrome.runtime.sendMessage({ type: 'stats', delta }).catch(() => {});
const engine = (method: string, params: unknown) => chrome.runtime.sendMessage({ type: 'engine', method, params });

/** Readable text of an item. innerText misses shadow/unslotted content and, on X, starts with name/handle/time. */
function textOf(el: HTMLElement): string {
  const tweetText = [...el.querySelectorAll<HTMLElement>('[data-testid="tweetText"], [data-testid="card.wrapper"]')].map((n) => n.innerText);
  if (tweetText.length) return [...tweetText, ...[...el.querySelectorAll('img[alt]')].map((i) => i.getAttribute('alt'))].join('\n');
  const post = el.matches('shreddit-post') ? el : el.querySelector(':scope > shreddit-post');
  if (post) {
    const body = post.querySelector('[slot="text-body"]')?.textContent ?? '';
    return [post.getAttribute('post-title'), post.getAttribute('subreddit-prefixed-name'), body].filter(Boolean).join('\n');
  }
  return el.innerText;
}

/** The reason says *where* in the story, never what happens (a reason must not spoil). */
function reason(s: Shield, by?: string) {
  if (by === 'fresh') return `E${s.profile?.next?.episode} is out. Everything about ${s.title} waits until you watch it`;
  if (s.kind === 'match') return by === 'image' ? `The thumbnail may show how ${s.title} went` : `Gives away how ${s.title} went`;
  const at = s.season ? `S${s.season}·E${s.episode}` : 'where you are';
  return by === 'image' ? `The thumbnail gives away events after ${at}` : `Talks about events after ${at}`;
}

/** Overlay text lives in data-label + CSS content, so it never shows up in the item's innerText (which we hash). */
function overlay(el: HTMLElement, a: Active | null, j: Judged | null) {
  el.querySelector(':scope > .pa-ov')?.remove();
  if (!a) return;
  if (el.shadowRoot) {
    // An unslotted child of a shadow host may never render; content.css draws a ::before label instead.
    el.dataset.ssShow = j ? `Spoiler hidden · ${a.shield.title} — click to reveal` : 'Checking…';
    return;
  }
  const ov = document.createElement('div');
  ov.className = 'pa-ov';
  const r = el.getBoundingClientRect();
  const compact = r.height < 122 || r.width < 210; // Shorts tiles, compact rows
  if (compact) ov.classList.add('pa-compact');
  else if (r.height < 165) ov.classList.add('pa-short'); // text fits, the icon doesn't
  const line = (cls: string, label: string) => {
    const d = document.createElement('div');
    d.className = cls;
    d.dataset.label = label;
    ov.append(d);
  };
  if (!j) {
    line('pa-title', 'Checking…');
  } else {
    line('pa-title', compact ? 'Spoiler hidden' : `Spoiler hidden · ${a.shield.title}`);
    line('pa-why', reason(a.shield, j.by));
    const row = document.createElement('div');
    row.className = 'pa-row';
    for (const [act, label] of [['show', 'Show'], ['safe', 'Not a spoiler']]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `pa-btn pa-${act}`;
      b.dataset.act = act;
      b.dataset.label = label;
      row.append(b);
    }
    ov.append(row);
    line('pa-src', {
      on_device: 'Checked on this device',
      in_cloud: 'Checked in the cloud',
      recorded: 'Checked by Gemini, recorded run',
      recorded_device: 'Checked on device, recorded run',
      rule: 'Names an episode after yours',
      fresh: 'Air night: hidden by name, no AI needed',
      busy: 'The cloud is busy, hidden to be safe',
      unsure: 'On-device AI was not sure, hidden to be safe',
      consent: 'Not checked: no on-device AI here. Allow cloud checks in the extension menu',
    }[j.source] ?? 'Could not check, hidden to be safe');
  }
  el.append(ov);
}

/** Where a post was decided. Drawn with CSS from data-label, like the cards. */
function chip(el: HTMLElement, source: string | null) {
  el.querySelector(':scope > .pa-by')?.remove();
  if (source) el.dataset.ssBy = source;
  else delete el.dataset.ssBy;
  const at = source && ({
    none: ['none', 'No AI needed'], rule: ['none', 'No AI needed'], fresh: ['none', 'No AI needed'],
    on_device: ['dev', 'On this device'], in_cloud: ['cloud', 'Cloud'],
    recorded_device: ['dev', 'On device, recorded run'], recorded: ['cloud', 'Cloud, recorded run'],
  } as Record<string, [string, string]>)[source];
  if (!at || !labels || el.shadowRoot) return;
  const d = document.createElement('div');
  d.className = `pa-by pa-by-${at[0]}`;
  d.dataset.label = at[1];
  el.append(d);
}

function mark(el: HTMLElement, state: 'pending' | 'safe' | 'spoiler' | 'revealed', a: Active | null = null, j: Judged | null = null) {
  for (const node of [el, ...el.querySelectorAll<HTMLElement>(ITEMS)]) node.dataset.ss = state;
  if (state === 'spoiler' && a && j && el.dataset.ssKey && !['error', 'consent', 'busy', 'unsure'].includes(j.source)) save(el, a, j);
  chip(el, state === 'safe' ? j?.source ?? 'none' : state === 'spoiler' ? j?.source ?? null : null);
  overlay(el, state === 'pending' || state === 'spoiler' ? a : null, state === 'spoiler' ? j : null);
  badge();
}

/** The number on the toolbar icon: spoilers hidden on this page right now. */
let badgeTimer = 0, badgeShown = -1;
function badge() {
  badgeTimer ||= window.setTimeout(() => {
    badgeTimer = 0;
    const n = [...document.querySelectorAll<HTMLElement>('[data-ss="spoiler"]')].filter((el) => el.offsetParent && !el.parentElement?.closest('[data-ss="spoiler"]')).length;
    if (n !== badgeShown) chrome.runtime.sendMessage({ type: 'badge', n: (badgeShown = n) });
  }, 200);
}

// Hidden posts go on the shelf ("Saved for after"), a few at a time.
let shelved: Saved[] = [], shelfTimer = 0;
function save(el: HTMLElement, a: Active, j: Judged) {
  const text = (textOf(el).replace(/\s+/g, ' ').trim() || el.dataset.ssKey!).slice(0, 400);
  const thumb = el.querySelector<HTMLImageElement>(THUMBS)?.src;
  shelved.push({ key: el.dataset.ssKey!, text, href: el.querySelector<HTMLAnchorElement>('a[href]')?.href || location.href,
    shield: a.shield.id, at: Date.now(), thumb: thumb && (thumb.startsWith('http') ? thumb : 'page') });
  shelfTimer ||= window.setTimeout(() => {
    shelfTimer = 0;
    keep(shelved.splice(0)).catch(() => {});
  }, 600);
}

const optedOut = () => document.documentElement.dataset.ssOff !== undefined; // our demo's keyword-blocker comparison mode

function scan() {
  if (optedOut()) {
    document.documentElement.classList.remove('ss-on');
    return panel.show(false, []);
  }
  if (loaded) watching();
  if (!active.length) return;
  // A page about your show (a hashtag search, a fan forum, a search for the show): its posts are about the show
  // even when they never name it ("so the doctor was behind everything??"), so they go to the judge too.
  const topic = `${document.title} ${document.querySelector('h1')?.textContent ?? ''}`;
  const onTopic = active.filter((x) => mentions(x.re, topic));
  let cleared = 0;
  for (const el of document.querySelectorAll<HTMLElement>(ITEMS)) {
    if (el.parentElement?.closest(ITEMS)) continue; // handled by its outermost item
    const text = textOf(el).replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!text) continue; // still loading; CSS keeps it blurred
    const h = hash(text);
    if (el.dataset.ssText === h) continue; // already judged this content (YouTube recycles nodes)
    el.dataset.ssText = h;
    const key = el.querySelector('a[href]')?.getAttribute('href') || h;
    el.dataset.ssKey = key;
    const named = active.filter((x) => mentions(x.re, text));
    const [a, ...rest] = named.length ? named : onTopic;
    if (!a || allowed.has(key)) {
      mark(el, 'safe');
      cleared++;
      continue;
    }
    const cached = verdicts.get(key);
    if (cached) {
      mark(el, cached.spoiler ? 'spoiler' : 'safe', a, cached);
      continue;
    }
    // "S2E7", "2x07" or a later episode's title needs no model; nor does a short title about a watched episode number.
    const rule = a.shield.kind === 'match' ? null : episodeRule(text, a.shield.season, a.shield.episode, a.shield.profile!.episodes);
    if (named.length) airNight(a.shield);
    // Air night: the viewer chose to hide everything that names the show (by title: "Nora Ephron movies" still gets a real
    // check); recaps of watched episodes still pass.
    if (rule === 'hide' || (strict(a.shield) && mentions(a.name, text) && rule !== 'clear')) {
      const j: Judged = { spoiler: true, source: rule === 'hide' ? 'rule' : 'fresh', by: rule === 'hide' ? 'text' : 'fresh' };
      verdicts.set(key, j);
      mark(el, 'spoiler', a, j);
      stats({ hidden: 1 });
      continue;
    }
    mark(el, 'pending', a);
    const job: Job = { el, item: { key, text: withHint(text, rule) }, a, rest, thumb: el.querySelector<HTMLImageElement>(THUMBS)?.src || undefined };
    if (rule !== 'clear' || rest.length) queue.push(job);
    else if (job.thumb) thumbQueue.push(job); // the words are about a watched episode; the picture still gets its look
    else {
      const j: Judged = { spoiler: false, source: 'rule', by: 'text' };
      verdicts.set(key, j);
      mark(el, 'safe', a, j);
    }
  }
  if (cleared) {
    stats({ clearedLocally: cleared });
    panel.cleared(cleared);
  }
  pump();
}

const onScreenFirst = (jobs: Job[]) => {
  const on = (el: HTMLElement) => el.getBoundingClientRect().top < innerHeight * 1.5;
  jobs.sort((x, y) => Number(on(y.el)) - Number(on(x.el)));
};

/** Puts covered posts back in the queue after a pause, if they are still on the page and nothing changed meanwhile. */
function askAgain(jobs: Job[]) {
  const gen = generation;
  if (jobs.length) setTimeout(() => {
    if (gen !== generation) return;
    queue.push(...jobs.filter((b) => b.el.isConnected && b.el.dataset.ssKey === b.item.key).map((b) => ({ ...b, tries: (b.tries ?? 0) + 1 })));
    pump();
  }, RETRY_MS);
}

async function judgeText() {
  onScreenFirst(queue);
  const a = queue[0].a;
  const batch: Job[] = [];
  for (let i = 0; i < queue.length && batch.length < batchSize; ) {
    if (queue[i].a === a) batch.push(...queue.splice(i, 1));
    else i++;
  }
  const t0 = performance.now();
  try {
    const r = await engine('judge', { profile: a.shield.profile, items: batch.map((b) => b.item), allowCloud: cloudOk,
      at: a.shield.season ? { season: a.shield.season, episode: a.shield.episode ?? 0 } : undefined });
    if (!r?.ok) throw new Error(r?.error ?? 'engine unavailable');
    const { verdicts: vs, source } = r.result as { verdicts: { key: string; spoiler: boolean; why: string; source?: string }[]; source: string };
    let hidden = 0;
    const later: Job[] = []; // the on-device model wasn't sure and the cloud didn't answer: stay covered, ask again
    vs.forEach((v, i) => {
      const b = batch[i];
      if (['unsure', 'busy'].includes(v.source ?? '') && cloudOk && (b.tries ?? 0) < TRIES) return later.push(b);
      const j: Judged = { spoiler: v.spoiler, source: v.source ?? source, by: 'text' };
      if (v.spoiler) console.debug('[Plot Armor] hidden:', v.why); // model's reason stays out of the UI: it could spoil
      // Safe for this shield but it also mentions another one ("Marrow Bay" the town vs "Marrow Bay FC"): ask that one too.
      if (!v.spoiler && b.rest.length) return queue.push({ ...b, a: b.rest[0], rest: b.rest.slice(1) });
      if (!v.spoiler && b.thumb) return thumbQueue.push(b); // text is fine; the picture gets its own look before reveal
      verdicts.set(v.key, j);
      if (b.el.dataset.ss === 'pending') mark(b.el, v.spoiler ? 'spoiler' : 'safe', a, j);
      hidden += Number(v.spoiler);
    });
    if (source === 'on_device') batchSize = 6; // one post at a time there: smaller batches show results sooner
    const utf8 = new TextEncoder();
    askAgain(later);
    const done = batch.length - later.length;
    const sent = batch.filter((_, i) => (vs[i].source ?? source) === 'in_cloud'); // on-device: only posts Nano wasn't sure about
    const chars = sent.reduce((n, b) => n + utf8.encode(b.item.text).length, 0); // bytes of feed text sent
    const local = batch.filter((b, i) => !later.includes(b) && ['on_device', 'unsure'].includes(vs[i].source ?? source)).length;
    // A replayed verdict (demo feed) counts where it was decided in the recorded run; it sends nothing now.
    const replayed = (s: string) => batch.filter((b, i) => !later.includes(b) && (vs[i].source ?? source) === s).length;
    stats({ hidden, judgedOnDevice: local + replayed('recorded_device'), judgedInCloud: sent.length + replayed('recorded'),
      cloudCalls: Number(sent.length > 0), cloudFeedChars: chars });
    const replay = vs.some((v) => v.source?.startsWith('recorded')); // demo feed only, cloud busy
    if (done) panel.batch(done, hidden, replay ? 'recorded' : source, performance.now() - t0, chars, sent.length);
    if (later.length) panel.failed(later.length, 'retry');
  } catch (e) {
    console.warn('[Plot Armor] judge failed, keeping items hidden', e);
    const source = String(e).includes('NEEDS_CLOUD_CONSENT') ? 'consent' : 'error';
    // The free tier answers "high demand" for a while now and then: keep the items covered and ask again, twice.
    const again = source === 'error' ? batch.filter((b) => (b.tries ?? 0) < TRIES) : [];
    for (const b of batch) if (!again.includes(b)) mark(b.el, 'spoiler', a, { spoiler: true, source });
    askAgain(again);
    panel.failed(batch.length, again.length ? 'retry' : source);
  }
}

async function judgeThumb() {
  onScreenFirst(thumbQueue);
  const b = thumbQueue.shift()!;
  const t0 = performance.now();
  let j: Judged;
  try {
    const r = await engine('judgeImage', { profile: b.a.shield.profile, text: b.item.text, imageUrl: b.thumb, allowCloud: cloudOk });
    if (!r?.ok) throw new Error(r?.error ?? 'engine unavailable');
    j = { spoiler: r.result.spoiler, source: r.result.source, by: 'image' };
    if (j.spoiler) console.debug('[Plot Armor] thumbnail hidden:', r.result.why);
    const sent = r.result.sentBytes ?? 0;
    stats({ hidden: Number(j.spoiler), cloudCalls: Number(j.source === 'in_cloud'), cloudFeedChars: sent });
    panel.thumb(j.spoiler, j.source, performance.now() - t0, sent);
  } catch (e) {
    // The text was already judged safe; an unreadable thumbnail shouldn't hide it.
    console.warn('[Plot Armor] thumbnail check failed, using the text verdict', e);
    j = { spoiler: false, source: 'error', by: 'text' };
  }
  verdicts.set(b.item.key, j);
  if (b.el.dataset.ss === 'pending') mark(b.el, j.spoiler ? 'spoiler' : 'safe', b.a, j);
}

async function pump() {
  if (busy || !(queue.length || thumbQueue.length)) return;
  busy = true; // on-device prompts run one at a time anyway
  await (queue.length ? judgeText() : judgeThumb());
  busy = false;
  pump();
}

// The page names an episode you're playing: offer to move your line there (or protect a new show). One ask per title.
const call = async (method: string, params: unknown) => {
  const r = await engine(method, params);
  if (!r?.ok) throw new Error(r?.error ?? 'engine unavailable');
  return r.result;
};
const asked = new Set<string>();
async function watching() {
  const t = playingTitle();
  if (!t || asked.has(t)) return;
  asked.add(t);
  const o = await decide(t, shields, call, cloudOk).catch((e) => (console.warn('[Plot Armor] identify failed', e), null));
  if (!o || playingTitle() !== t) return;
  const [q, yes] = question(o);
  if (!(await card(q, yes))) return;
  card(o.kind === 'move' ? `Moving your line to E${o.episode}… (one cloud call)` : `Learning what spoils ${o.title}… (one cloud call)`, undefined, 60000);
  try {
    const freed = await apply(o);
    card(`Done. Everything after S${o.season}·E${o.episode} stays hidden; the rest of the page is re-checked.${freed ? ` ${freed} post${freed > 1 ? 's' : ''} hidden earlier ${freed > 1 ? 'are' : 'is'} safe now: open Plot Armor to read them.` : ''}`, undefined, freed ? 7000 : 4000);
  } catch (e) {
    card(`Couldn't update: ${(e as Error).message}`);
  }
}

// Air night: the next episode just came out and this page talks about the show. Ask once per episode.
let freshAsked = new Set<string>();
async function airNight(s: Shield) {
  const f = fresh(s);
  const key = `${s.id}:${f?.season}x${f?.episode}`;
  if (!f || strict(s) || freshAsked.has(key) || playingTitle()) return;
  freshAsked.add(key);
  chrome.storage.local.set({ freshAsked: [...freshAsked].slice(-50) });
  if (!(await card(`${s.title} E${f.episode} came out ${f.ago}. Hide everything about it until you watch it?`, 'Hide everything for 48 h'))) return;
  const until = Date.now() + STRICT_MS;
  const got = ((await chrome.storage.local.get('shields')).shields ?? []) as Shield[];
  await chrome.storage.local.set({ shields: got.map((x) => (x.id === s.id ? { ...x, strictUntil: until } : x)) });
  card(`Everything that names ${s.title} stays hidden for 48 hours, or until you watch E${f.episode}.`, undefined, 5000);
}

// Hidden items never open on click; only the card's buttons act.
document.addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-ss="spoiler"], [data-ss="pending"]');
  if (!el) return;
  e.preventDefault();
  e.stopPropagation();
  const act = el.shadowRoot ? 'show' : (e.target as HTMLElement).closest<HTMLElement>('.pa-btn')?.dataset.act;
  if (!act || el.dataset.ss !== 'spoiler') return;
  mark(el, 'revealed');
  if (act === 'safe' && el.dataset.ssKey) {
    allowed.add(el.dataset.ssKey);
    chrome.storage.local.set({ allowed: [...allowed].slice(-500) }); // ponytail: capped list, per-show lists if needed
    stats({ hidden: -1 });
  }
}, true);

/** Live panel and post labels on or off: nothing is judged again. */
async function view() {
  const got = (await chrome.storage.local.get(['showPanel', 'labels'])) as { showPanel?: boolean; labels?: boolean };
  labels = !!got.labels && got.showPanel !== false;
  panel.show(active.length > 0 && got.showPanel !== false, active.map((x) => x.shield.title));
  for (const el of document.querySelectorAll<HTMLElement>('[data-ss-by]')) chip(el, el.dataset.ssBy!);
}

async function load() {
  if (optedOut()) return;
  const got = (await chrome.storage.local.get(['shields', 'allowed', 'cloudOk', 'freshAsked'])) as {
    shields?: Shield[]; allowed?: string[]; cloudOk?: boolean; freshAsked?: string[];
  };
  freshAsked = new Set([...freshAsked, ...(got.freshAsked ?? [])]);
  allowed = new Set(got.allowed ?? []);
  shields = got.shields ?? [];
  loaded = true;
  cloudOk = !!got.cloudOk;
  active = (got.shields ?? []).filter((s) => s.active && s.profile).map((s) => ({ shield: s, re: compileTerms([s.title, ...s.profile!.terms]), name: compileTerms([s.title]) }));
  document.documentElement.classList.toggle('ss-on', active.length > 0);
  view();
  generation++;
  verdicts.clear();
  queue.length = 0;
  thumbQueue.length = 0;
  document.querySelectorAll<HTMLElement>('[data-ss-text]').forEach((el) => {
    delete el.dataset.ssText; // re-judge everything
    if (!active.length) mark(el, 'safe'), chip(el, null); // nothing protected any more: take the cards off
  });
  scan();
}

let scheduled = 0;
new MutationObserver(() => {
  if (!scheduled) scheduled = window.setTimeout(() => ((scheduled = 0), scan()), 120);
}).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
chrome.storage.onChanged.addListener((c) => (c.shields || c.cloudOk ? load() : c.showPanel || c.labels ? view() : undefined));
load();
