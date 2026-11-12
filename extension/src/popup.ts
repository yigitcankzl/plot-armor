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
  $('s-local').textContent = fmt(s.clearedLocally + s.judgedOnDevice);
  $('s-sent').textContent = fmt(s.cloudFeedChars);
  $('s-cloud').textContent = fmt(s.cloudCalls);
  $('s-hidden').textContent = fmt(s.hidden);
}

async function renderShields() {
  const shields = await getShields();
  $('empty').hidden = shields.length > 0;
  const ul = $('shields');
  ul.replaceChildren();
  for (const s of shields) {
    const li = document.createElement('li');
    const where = s.season ? `S${s.season} · E${s.episode}` : s.note ?? '';
    const src = s.profile ? { wikipedia: 'Wikipedia synopses', provided: 'provided synopses', 'model-knowledge': "Gemini's knowledge" }[s.profile.source] : 'no profile';
    li.innerHTML = `<span class="t"></span><input type="checkbox" title="Active"><span class="b"></span>
      <span class="actions"><button class="link next">Watched next episode</button><button class="link danger del">Remove</button></span>`;
    li.querySelector('.t')!.textContent = s.title;
    li.querySelector('.b')!.textContent = `Watched up to ${where} · profile from ${src}`;
    const box = li.querySelector('input')!;
    box.checked = s.active;
    box.onchange = async () => setShields((await getShields()).map((x) => (x.id === s.id ? { ...x, active: box.checked } : x)));
    li.querySelector<HTMLButtonElement>('.del')!.onclick = async () => setShields((await getShields()).filter((x) => x.id !== s.id));
    li.querySelector<HTMLButtonElement>('.next')!.onclick = () => {
      const next = { ...s, episode: (s.episode ?? 0) + 1 };
      addShield(next, s.id === 'demo' ? demoSynopses(next.episode) : undefined);
    };
    ul.append(li);
  }
}

async function addShield(s: Shield, provided?: { seen: string[]; unseen: string[] }) {
  const status = $('add-status');
  const btn = $<HTMLButtonElement>('add').querySelector('button')!;
  btn.disabled = true;
  status.textContent = `Building the spoiler profile for ${s.title} (one cloud call)…`;
  try {
    s.profile = await engine('buildProfile', { shield: s, provided });
    chrome.runtime.sendMessage({ type: 'stats', delta: { cloudCalls: 1 } });
    await setShields([...(await getShields()).filter((x) => x.id !== s.id), s]);
    status.textContent = `${s.profile!.spoilers.length} spoilers and ${s.profile!.terms.length} names to watch for. You're shielded.`;
  } catch (e) {
    status.textContent = `Couldn't build the profile: ${(e as Error).message}`;
  } finally {
    btn.disabled = false;
  }
}

$('add').onsubmit = (e) => {
  e.preventDefault();
  const title = $<HTMLInputElement>('title').value.trim();
  const season = +$<HTMLInputElement>('season').value || 1;
  const episode = +$<HTMLInputElement>('episode').value || 0;
  addShield({ id: crypto.randomUUID(), title, season, episode, active: true });
};

function demoSynopses(episode: number) {
  const n = (line: string) => +line.match(/E(\d+)/)![1];
  return { seen: DEMO_EPISODES.filter((l) => n(l) <= episode), unseen: DEMO_EPISODES.filter((l) => n(l) > episode) };
}

$('demo').onclick = async () => {
  const { season, episode } = DEMO_BOUNDARY;
  await addShield({ id: 'demo', title: DEMO_TITLE, season, episode, active: true }, demoSynopses(episode));
  chrome.tabs.create({ url: `${__ENGINE_ORIGIN__}/demo.html` });
};

$('enable').onclick = () => chrome.tabs.create({ url: `${__ENGINE_ORIGIN__}/setup.html` });
$('reset').onclick = () => chrome.storage.local.set({ stats: emptyStats() });

chrome.storage.onChanged.addListener((c) => {
  if (c.stats) renderStats((c.stats.newValue as Stats) ?? emptyStats());
  if (c.shields) renderShields();
});
chrome.storage.local.get('stats').then(({ stats }) => renderStats((stats as Stats) ?? emptyStats()));
renderShields();

engine('status').then(
  ({ onDevice }) => {
    const pill = $('mode');
    const ready = onDevice === 'available';
    pill.textContent = ready ? 'Gemini Nano on this device' : onDevice === 'downloading' ? 'Downloading Gemini Nano…' : 'Cloud mode';
    pill.className = `pill ${ready ? 'on-device' : 'cloud'}`;
    pill.title = ready ? 'Feed checks never leave this computer.' : 'No on-device model: feed titles of shielded shows are checked in the cloud.';
    $('enable').hidden = !['downloadable', 'downloading'].includes(onDevice);
  },
  () => ($('mode').textContent = 'Engine offline'),
);
