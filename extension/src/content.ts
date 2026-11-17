// Content script: finds feed items, clears unrelated ones locally, sends related ones to the engine in batches,
// and puts a notice card over the ones that would spoil.
import { compileTerms, mentions } from '../../shared/prefilter';
import type { FeedItem, Shield, Stats } from '../../shared/types';

// One selector list for every supported site; keep in sync with content.css.
const ITEMS = [
  // YouTube (verified live 2026-11-12)
  'ytd-rich-item-renderer', 'ytd-video-renderer', 'ytd-compact-video-renderer', 'ytd-reel-item-renderer',
  'ytd-grid-video-renderer', 'ytd-playlist-renderer', 'yt-lockup-view-model', 'ytm-shorts-lockup-view-model', 'ytd-comment-view-model',
  // New Reddit: feed posts are wrapped in <article>; comments must not be shreddit-comment itself (replies nest inside)
  'article:has(> shreddit-post)', 'shreddit-post', 'shreddit-comment > div[slot="comment"]', 'reddit-pdp-right-rail-post',
  'search-telemetry-tracker[view-events="search/view/post"]', 'search-telemetry-tracker[view-events="search/view/comment"]',
  // Old Reddit
  '.thing.link', '.search-result-link', '.thing.comment > .entry',
  // X (signed in)
  'article[data-testid="tweet"]', 'article[data-testid="notification"]', '[data-testid="trend"]', '[data-testid^="news_sidebar_article_"]',
  // Our demo feed
  '[data-ss-item]',
].join(',');
const BATCH = 12;

type Active = { shield: Shield; re: RegExp | null };
type Judged = { spoiler: boolean; source: string };
let active: Active[] = [];
let allowed = new Set<string>(); // items the user marked "not a spoiler"
let cloudOk = false; // user consented to cloud checks when there is no on-device model
const verdicts = new Map<string, Judged>(); // per page, by item key
const queue: { el: HTMLElement; item: FeedItem; a: Active }[] = [];
let busy = false;

const hash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return String(h);
};
const stats = (delta: Partial<Stats>) => chrome.runtime.sendMessage({ type: 'stats', delta }).catch(() => {});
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
const where = (s: Shield) => (s.season ? `S${s.season}·E${s.episode}` : 'where you are');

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
  const compact = r.height < 140 || r.width < 210; // Shorts tiles, compact rows
  if (compact) ov.classList.add('pa-compact');
  const line = (cls: string, label: string) => {
    const d = document.createElement('div');
    d.className = cls;
    d.dataset.label = label;
    ov.append(d);
  };
  if (!j) {
    line('pa-title', 'Checking…');
  } else {
    // The reason is about *where* in the show, never what happens (a reason must not spoil).
    line('pa-title', compact ? 'Spoiler hidden' : `Spoiler hidden · ${a.shield.title}`);
    line('pa-why', `Talks about events after ${where(a.shield)}`);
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
      consent: 'Not checked: no on-device AI here. Allow cloud checks in the extension menu',
    }[j.source] ?? 'Could not check, hidden to be safe');
  }
  el.append(ov);
}

function mark(el: HTMLElement, state: 'pending' | 'safe' | 'spoiler' | 'revealed', a: Active | null = null, j: Judged | null = null) {
  for (const node of [el, ...el.querySelectorAll<HTMLElement>(ITEMS)]) node.dataset.ss = state;
  overlay(el, state === 'pending' || state === 'spoiler' ? a : null, state === 'spoiler' ? j : null);
}

function scan() {
  if (!active.length) return;
  for (const el of document.querySelectorAll<HTMLElement>(ITEMS)) {
    if (el.parentElement?.closest(ITEMS)) continue; // handled by its outermost item
    const text = textOf(el).replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!text) continue; // still loading; CSS keeps it blurred
    const h = hash(text);
    if (el.dataset.ssText === h) continue; // already judged this content (YouTube recycles nodes)
    el.dataset.ssText = h;
    const key = el.querySelector('a[href]')?.getAttribute('href') || h;
    el.dataset.ssKey = key;
    const a = active.find((x) => mentions(x.re, text));
    if (!a || allowed.has(key)) {
      mark(el, 'safe');
      stats({ clearedLocally: 1 });
      continue;
    }
    const cached = verdicts.get(key);
    if (cached) {
      mark(el, cached.spoiler ? 'spoiler' : 'safe', a, cached);
      continue;
    }
    mark(el, 'pending', a);
    queue.push({ el, item: { key, text }, a });
  }
  pump();
}

async function pump() {
  if (busy || !queue.length) return;
  busy = true;
  // On-device prompts run one at a time, so judge what's on screen first.
  const onScreen = (el: HTMLElement) => el.getBoundingClientRect().top < innerHeight * 1.5;
  queue.sort((x, y) => Number(onScreen(y.el)) - Number(onScreen(x.el)));
  const a = queue[0].a;
  const batch: typeof queue = [];
  for (let i = 0; i < queue.length && batch.length < BATCH; ) {
    if (queue[i].a === a) batch.push(...queue.splice(i, 1));
    else i++;
  }
  try {
    const r = await chrome.runtime.sendMessage({
      type: 'engine', method: 'judge', params: { profile: a.shield.profile, items: batch.map((b) => b.item), allowCloud: cloudOk },
    });
    if (!r?.ok) throw new Error(r?.error ?? 'engine unavailable');
    const { verdicts: vs, source } = r.result as { verdicts: { key: string; spoiler: boolean; why: string }[]; source: string };
    let hidden = 0;
    vs.forEach((v, i) => {
      const j = { spoiler: v.spoiler, source };
      verdicts.set(v.key, j);
      if (batch[i].el.dataset.ss === 'pending') mark(batch[i].el, v.spoiler ? 'spoiler' : 'safe', a, j);
      hidden += Number(v.spoiler);
      if (v.spoiler) console.debug('[Spoiler Shield] hidden:', v.why); // model's reason stays out of the UI: it could spoil
    });
    const onDevice = source === 'on_device';
    stats({
      hidden,
      judgedOnDevice: onDevice ? batch.length : 0,
      judgedInCloud: onDevice ? 0 : batch.length,
      cloudCalls: onDevice ? 0 : 1,
      cloudFeedChars: onDevice ? 0 : batch.reduce((n, b) => n + b.item.text.length, 0),
    });
  } catch (e) {
    console.warn('[Spoiler Shield] judge failed, keeping items hidden', e);
    const source = String(e).includes('NEEDS_CLOUD_CONSENT') ? 'consent' : 'error';
    for (const b of batch) mark(b.el, 'spoiler', a, { spoiler: true, source });
  }
  busy = false;
  pump();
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

async function load() {
  const got = (await chrome.storage.local.get(['shields', 'allowed', 'cloudOk'])) as { shields?: Shield[]; allowed?: string[]; cloudOk?: boolean };
  allowed = new Set(got.allowed ?? []);
  cloudOk = !!got.cloudOk;
  active = (got.shields ?? []).filter((s) => s.active && s.profile).map((s) => ({ shield: s, re: compileTerms([s.title, ...s.profile!.terms]) }));
  document.documentElement.classList.toggle('ss-on', active.length > 0);
  verdicts.clear();
  queue.length = 0;
  document.querySelectorAll<HTMLElement>('[data-ss-text]').forEach((el) => delete el.dataset.ssText); // re-judge everything
  scan();
}

let scheduled = 0;
new MutationObserver(() => {
  if (!scheduled) scheduled = window.setTimeout(() => ((scheduled = 0), scan()), 120);
}).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
chrome.storage.onChanged.addListener((c) => (c.shields || c.cloudOk) && load());
load();
