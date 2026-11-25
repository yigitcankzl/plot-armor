import { DEMO_BOUNDARY, DEMO_MATCH, DEMO_TITLE, demoSynopses } from '../../shared/demo-show';
import { emptyStats, type Shield, type Stats } from '../../shared/types';
import { markers } from '../../shared/episodes';
import { apply, decide, question } from './watching';
import { drop, fresh, getShelf, release, strict, STRICT_MS } from './after';

declare const __ENGINE_ORIGIN__: string;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const engine = async (method: string, params: unknown = {}) => {
  const r = await chrome.runtime.sendMessage({ type: 'engine', method, params });
  if (!r?.ok) throw new Error(r?.error ?? 'engine unavailable');
  return r.result;
};
const getShields = async () => ((await chrome.storage.local.get('shields')).shields ?? []) as Shield[];
const setShields = (shields: Shield[]) => chrome.storage.local.set({ shields });
const fmt = (n: number) => n.toLocaleString('en');

function renderStats(s: Stats) {
  $('s-hidden').textContent = fmt(Math.max(0, s.hidden));
  $('s-local').textContent = fmt(s.clearedLocally);
  $('s-dev').textContent = fmt(s.judgedOnDevice);
  $('s-cloudai').textContent = fmt(s.judgedInCloud);
  $('s-sent').textContent = s.cloudFeedChars < 1024 ? `${s.cloudFeedChars} B` : `${(s.cloudFeedChars / 1024).toFixed(1)} KB`;
  $('s-cloud').textContent = fmt(s.cloudCalls);
}

/** "Safe to read now": posts hidden earlier that a re-check at your new line cleared. */
async function renderShelf() {
  const ready = (await getShelf()).filter((x) => x.safe).reverse();
  $('shelf').hidden = !ready.length;
  $('shelf-n').textContent = String(ready.length);
  $('shelf-list').replaceChildren(...ready.map((x) => {
    const li = document.createElement('li');
    const a = Object.assign(document.createElement('a'), { href: x.href, textContent: x.text.length > 110 ? `${x.text.slice(0, 108)}…` : x.text });
    a.onclick = (e) => (e.preventDefault(), chrome.tabs.create({ url: x.href }));
    li.append(a);
    return li;
  }));
}
$('shelf-clear').onclick = async () => chrome.storage.local.set({ shelf: (await getShelf()).filter((x) => !x.safe) });

async function render() {
  const shields = await getShields();
  const shelf = await getShelf();
  $('main').hidden = shields.length === 0;
  $('add').hidden = shields.length > 0; // empty state = setup
  const ul = $('shields');
  ul.replaceChildren();
  for (const s of shields) {
    const li = document.createElement('li');
    const next = (s.episode ?? 0) + 1;
    const match = s.kind === 'match';
    li.innerHTML = `<span class="t"></span><input type="checkbox" title="Protect me"><span class="b"></span>
      <span class="actions"><button class="link next"></button>${match ? '' : '<button class="link recap-btn">Where was I?</button>'}<button class="link danger del">Remove</button></span>`;
    li.querySelector('.t')!.textContent = s.title;
    li.querySelector('.b')!.textContent = match
      ? 'Scores and results hidden until you watch it'
      : `Safe up to S${s.season}·E${s.episode} · ${s.profile?.spoilers.length ?? 0} spoilers to watch for${(() => {
        const n = shelf.filter((x) => x.shield === s.id && !x.safe).length;
        return n ? ` · ${n} hidden post${n > 1 ? 's' : ''} kept for later` : '';
      })()} · ${{ wikipedia: 'from Wikipedia episode summaries', provided: 'from provided summaries', 'model-knowledge': "no episode summaries found, from Gemini's knowledge" }[s.profile?.source ?? 'model-knowledge']}${s.profile?.saved ? ' · saved profile, the cloud was busy' : ''}`;
    li.querySelector('.next')!.textContent = match ? 'I watched it' : `I watched E${next}`;
    // Air night: the next episode just came out.
    const f = fresh(s);
    if (f || strict(s)) {
      const night = Object.assign(document.createElement('div'), { className: 'night' });
      const on = strict(s);
      night.textContent = on
        ? `Air night: everything that names it stays hidden for ${Math.ceil(((s.strictUntil ?? 0) - Date.now()) / 36e5)} more hours, or until you watch E${next}.`
        : `E${f!.episode} came out ${f!.ago}.`;
      const b = Object.assign(document.createElement('button'), { className: 'link', textContent: on ? 'Stop' : 'Hide everything about it for 48 h' });
      b.onclick = async () => setShields((await getShields()).map((x) => (x.id === s.id ? { ...x, strictUntil: on ? undefined : Date.now() + STRICT_MS } : x)));
      night.append(' ', b);
      li.querySelector('.b')!.after(night);
    }
    li.querySelector<HTMLButtonElement>('.recap-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      const box = li.querySelector('.recap') ?? li.appendChild(Object.assign(document.createElement('div'), { className: 'recap' }));
      box.textContent = 'Writing a recap of what you have already watched… (cloud)';
      btn.disabled = true;
      try {
        box.textContent = await engine('recap', { shield: s, provided: s.id === 'demo' ? demoSynopses(s.episode ?? 0) : undefined });
        chrome.runtime.sendMessage({ type: 'stats', delta: { cloudCalls: 1 } });
      } catch (err) {
        box.textContent = `Couldn't write the recap: ${(err as Error).message}`;
      }
      btn.disabled = false;
    });
    const box = li.querySelector('input')!;
    box.checked = s.active;
    box.onchange = async () => setShields((await getShields()).map((x) => (x.id === s.id ? { ...x, active: box.checked } : x)));
    li.querySelector<HTMLButtonElement>('.del')!.onclick = async () => (await setShields((await getShields()).filter((x) => x.id !== s.id)), drop(s.id));
    li.querySelector<HTMLButtonElement>('.next')!.onclick = async () =>
      match
        ? (await release(s.id), setShields((await getShields()).filter((x) => x.id !== s.id))) // watched: nothing left to protect, its posts are safe
        : addShield({ ...s, episode: next });
    ul.append(li);
  }
}

async function addShield(s: Shield) {
  const status = $('add-status');
  $('add').hidden = false;
  const btn = $<HTMLButtonElement>('add').querySelector<HTMLButtonElement>('button[type=submit]')!;
  btn.disabled = true;
  status.textContent = `Learning what counts as a spoiler for ${s.title}… (one cloud call)`;
  const r = await chrome.runtime.sendMessage({ type: 'protect', shield: s }).catch((e) => ({ ok: false, error: String(e) }));
  btn.disabled = false;
  status.textContent = r?.ok ? '' : `Couldn't set it up: ${r?.error ?? 'extension unavailable'}`;
  return !!r?.ok;
}

let kind: 'show' | 'match' = 'show';
const updateWhere = () => {
  const s = +$<HTMLInputElement>('season').value || 1;
  const e = +$<HTMLInputElement>('episode').value || 0;
  $('where').textContent = kind === 'match'
    ? 'Scores, results and highlights stay hidden until you mark it watched.'
    : e ? `Everything after S${s}·E${e} stays hidden.` : `Everything from season ${s} on stays hidden.`;
};
function setKind(k: 'show' | 'match') {
  kind = k;
  $('kind-show').classList.toggle('on', k === 'show');
  $('kind-match').classList.toggle('on', k === 'match');
  $('ep-row').hidden = k === 'match';
  $<HTMLInputElement>('title').placeholder = k === 'match' ? 'Match, e.g. Home FC vs City United' : 'Show name, e.g. Severance';
  $('sent-note').textContent = k === 'match' ? 'The match name is sent to Gemini once, to learn the teams and players.' : 'The show name is sent to Gemini once, to learn its story.';
  updateWhere();
}
$('kind-show').onclick = () => setKind('show');
$('kind-match').onclick = () => setKind('match');
$('season').oninput = $('episode').oninput = updateWhere;
updateWhere();

$('add').onsubmit = (e) => {
  e.preventDefault();
  const title = $<HTMLInputElement>('title').value.trim();
  addShield(kind === 'match'
    ? { id: crypto.randomUUID(), kind, title, active: true }
    : { id: crypto.randomUUID(), kind, title, season: +$<HTMLInputElement>('season').value || 1, episode: +$<HTMLInputElement>('episode').value || 0, active: true });
};
$('show-add').onclick = () => ($('add').hidden = !$('add').hidden);

$('demo').onclick = async () => {
  const { season, episode } = DEMO_BOUNDARY;
  const ok = await Promise.all([
    addShield({ id: 'demo-match', kind: 'match', title: DEMO_MATCH, active: true }),
    addShield({ id: 'demo', title: DEMO_TITLE, season, episode, active: true }),
  ]);
  if (ok.includes(false)) return; // never open the demo unprotected
  chrome.tabs.create({ url: `${__ENGINE_ORIGIN__}/demo.html` });
};

$('enable').onclick = $('enable2').onclick = () => chrome.tabs.create({ url: `${__ENGINE_ORIGIN__}/setup.html` });
$('allow-cloud').onclick = $('allow-referee').onclick = () => chrome.storage.local.set({ cloudOk: true });
$('stop-cloud').onclick = () => chrome.storage.local.set({ cloudOk: false });
let onDeviceReady = false;
async function renderConsent() {
  const { cloudOk } = await chrome.storage.local.get('cloudOk');
  $('consent').hidden = onDeviceReady || !!cloudOk;
  $('referee').hidden = !onDeviceReady || !!cloudOk;
  $('stop-cloud').hidden = !cloudOk;
}
$('reset').onclick = () => chrome.storage.local.set({ stats: emptyStats() });
const panelBox = $<HTMLInputElement>('show-panel');
chrome.storage.local.get('showPanel').then(({ showPanel }) => (panelBox.checked = showPanel !== false));
panelBox.onchange = () => chrome.storage.local.set({ showPanel: panelBox.checked });

chrome.storage.onChanged.addListener((c) => {
  if (c.stats) renderStats((c.stats.newValue as Stats) ?? emptyStats());
  if (c.shields || c.shelf) render();
  if (c.shelf) renderShelf();
  if (c.cloudOk) renderConsent();
});
chrome.storage.local.get('stats').then(({ stats }) => renderStats((stats as Stats) ?? emptyStats()));
render();
renderShelf();

engine('status').then(
  ({ onDevice }) => {
    const pill = $('mode');
    const ready = onDevice === 'available';
    pill.textContent = ready ? 'On this device' : onDevice === 'downloading' ? 'Downloading on-device AI…' : 'Cloud (no on-device AI)';
    pill.className = `pill ${ready ? 'on-device' : 'cloud'}`;
    pill.title = ready
      ? 'The on-device model checks your feed on this computer. Posts it is not sure about go to the cloud only if you allow it.'
      : 'This browser has no on-device model yet, so titles about your shows are checked in the cloud.';
    $('enable').hidden = !['downloadable', 'downloading'].includes(onDevice);
    onDeviceReady = ready;
    renderConsent();
  },
  () => ($('mode').textContent = 'Engine offline'),
);

// "What am I watching here?": any site (streaming services too). Reads the open tab only on this click (activeTab).
$('tab-check').onclick = async () => {
  const q = $('tab-q');
  const yes = $<HTMLButtonElement>('tab-yes');
  $('tab-offer').hidden = false;
  yes.hidden = true;
  q.textContent = 'Reading this tab…';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id! },
      func: () => [
        document.querySelector('[data-ss-watching]')?.textContent, // our demo player
        document.querySelector('[data-uia="video-title"]')?.textContent, // a streaming player's title (unverified)
        document.querySelector('ytd-watch-metadata h1')?.textContent,
        document.querySelector('meta[property="og:title"]')?.getAttribute('content'),
        document.querySelector('h1')?.textContent,
        document.title,
      ].map((s) => (s ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean),
    });
    const texts = (result ?? []) as string[];
    const title = texts.find((t) => markers(t).length) ?? texts[0] ?? '';
    const { cloudOk } = await chrome.storage.local.get('cloudOk');
    const o = await decide(title, await getShields(), engine, !!cloudOk);
    if (!o) return void (q.textContent = markers(title).length
      ? `You're up to date on this one ("${title.slice(0, 70)}").`
      : `No episode number on this page ("${title.slice(0, 70)}").`);
    const [text, label] = question(o);
    q.textContent = text;
    yes.textContent = label;
    yes.hidden = false;
    yes.onclick = async () => {
      yes.disabled = true;
      q.textContent = 'Updating… (one cloud call)';
      try {
        await apply(o);
        q.textContent = `Done. Everything after S${o.season}·E${o.episode} stays hidden.`;
        yes.hidden = true;
      } catch (e) {
        q.textContent = `Couldn't update: ${(e as Error).message}`;
      }
      yes.disabled = false;
    };
  } catch (e) {
    const m = (e as Error).message;
    q.textContent = m.includes('NEEDS_CLOUD_CONSENT')
      ? 'Reading the show name needs on-device AI or "Allow cloud checks".'
      : `Couldn't read this tab: ${m}`;
  }
};
