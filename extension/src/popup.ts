import { DEMO_BOUNDARY, DEMO_EPISODES, DEMO_TITLE } from '../../shared/demo-show';
import { emptyStats, type Shield, type Stats } from '../../shared/types';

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
  $('s-local').textContent = fmt(s.clearedLocally + s.judgedOnDevice);
  $('s-sent').textContent = fmt(s.cloudFeedChars);
  $('s-cloud').textContent = fmt(s.cloudCalls);
}

function demoSynopses(episode: number) {
  const n = (line: string) => +line.match(/E(\d+)/)![1];
  return { seen: DEMO_EPISODES.filter((l) => n(l) <= episode), unseen: DEMO_EPISODES.filter((l) => n(l) > episode) };
}

async function render() {
  const shields = await getShields();
  $('main').hidden = shields.length === 0;
  $('add').hidden = shields.length > 0; // empty state = setup
  const ul = $('shields');
  ul.replaceChildren();
  for (const s of shields) {
    const li = document.createElement('li');
    const next = (s.episode ?? 0) + 1;
    li.innerHTML = `<span class="t"></span><input type="checkbox" title="Protect me from this show"><span class="b"></span>
      <span class="actions"><button class="link next"></button><button class="link danger del">Remove</button></span>`;
    li.querySelector('.t')!.textContent = s.title;
    li.querySelector('.b')!.textContent = `Safe up to S${s.season}·E${s.episode} · ${s.profile?.spoilers.length ?? 0} spoilers to watch for`;
    li.querySelector('.next')!.textContent = `I watched E${next}`;
    const box = li.querySelector('input')!;
    box.checked = s.active;
    box.onchange = async () => setShields((await getShields()).map((x) => (x.id === s.id ? { ...x, active: box.checked } : x)));
    li.querySelector<HTMLButtonElement>('.del')!.onclick = async () => setShields((await getShields()).filter((x) => x.id !== s.id));
    li.querySelector<HTMLButtonElement>('.next')!.onclick = () =>
      addShield({ ...s, episode: next }, s.id === 'demo' ? demoSynopses(next) : undefined);
    ul.append(li);
  }
}

async function addShield(s: Shield, provided?: { seen: string[]; unseen: string[] }) {
  const status = $('add-status');
  $('add').hidden = false;
  const btn = $<HTMLButtonElement>('add').querySelector<HTMLButtonElement>('button[type=submit]')!;
  btn.disabled = true;
  status.textContent = `Learning what counts as a spoiler for ${s.title}… (one cloud call)`;
  try {
    s.profile = await engine('buildProfile', { shield: s, provided });
    chrome.runtime.sendMessage({ type: 'stats', delta: { cloudCalls: 1 } });
    await setShields([...(await getShields()).filter((x) => x.id !== s.id), s]);
    status.textContent = '';
  } catch (e) {
    status.textContent = `Couldn't set it up: ${(e as Error).message}`;
  } finally {
    btn.disabled = false;
  }
}

const updateWhere = () => {
  const s = +$<HTMLInputElement>('season').value || 1;
  const e = +$<HTMLInputElement>('episode').value || 0;
  $('where').textContent = e ? `Everything after S${s}·E${e} stays hidden.` : `Everything from season ${s} on stays hidden.`;
};
$('season').oninput = $('episode').oninput = updateWhere;
updateWhere();

$('add').onsubmit = (e) => {
  e.preventDefault();
  addShield({
    id: crypto.randomUUID(),
    title: $<HTMLInputElement>('title').value.trim(),
    season: +$<HTMLInputElement>('season').value || 1,
    episode: +$<HTMLInputElement>('episode').value || 0,
    active: true,
  });
};
$('show-add').onclick = () => ($('add').hidden = !$('add').hidden);

$('demo').onclick = async () => {
  const { season, episode } = DEMO_BOUNDARY;
  await addShield({ id: 'demo', title: DEMO_TITLE, season, episode, active: true }, demoSynopses(episode));
  chrome.tabs.create({ url: `${__ENGINE_ORIGIN__}/demo.html` });
};

$('enable').onclick = $('enable2').onclick = () => chrome.tabs.create({ url: `${__ENGINE_ORIGIN__}/setup.html` });
$('allow-cloud').onclick = () => chrome.storage.local.set({ cloudOk: true });
$('stop-cloud').onclick = () => chrome.storage.local.set({ cloudOk: false });
let onDeviceReady = false;
async function renderConsent() {
  const { cloudOk } = await chrome.storage.local.get('cloudOk');
  $('consent').hidden = onDeviceReady || !!cloudOk;
  $('stop-cloud').hidden = onDeviceReady || !cloudOk;
}
$('reset').onclick = () => chrome.storage.local.set({ stats: emptyStats() });

chrome.storage.onChanged.addListener((c) => {
  if (c.stats) renderStats((c.stats.newValue as Stats) ?? emptyStats());
  if (c.shields) render();
  if (c.cloudOk) renderConsent();
});
chrome.storage.local.get('stats').then(({ stats }) => renderStats((stats as Stats) ?? emptyStats()));
render();

engine('status').then(
  ({ onDevice }) => {
    const pill = $('mode');
    const ready = onDevice === 'available';
    pill.textContent = ready ? 'On this device' : onDevice === 'downloading' ? 'Downloading on-device AI…' : 'Cloud (no on-device AI)';
    pill.className = `pill ${ready ? 'on-device' : 'cloud'}`;
    pill.title = ready
      ? 'Gemini Nano runs on this computer: your feed never leaves it.'
      : 'This browser has no on-device model yet, so titles about your shows are checked in the cloud.';
    $('enable').hidden = !['downloadable', 'downloading'].includes(onDevice);
    onDeviceReady = ready;
    renderConsent();
  },
  () => ($('mode').textContent = 'Engine offline'),
);
