// Live panel: makes the hybrid split visible on the page itself — what was cleared locally, what the
// on-device model checked, what (if anything) went to the cloud. Never shows text of hidden items.
const CSS = `
:host { all: initial; }
.box { position: fixed; right: 16px; bottom: 16px; z-index: 2147483646; width: 330px; font: 12px/1.45 system-ui, sans-serif;
  color: #e8eaf0; background: rgba(15, 17, 21, 0.94); border: 1px solid #2a2f3a; border-radius: 12px;
  box-shadow: 0 8px 28px rgba(0,0,0,.35); overflow: hidden; }
header { display: flex; align-items: center; gap: 8px; padding: 9px 12px; cursor: pointer; }
header b { flex: 1; font-size: 12.5px; }
.chip { font-size: 10.5px; padding: 2px 8px; border-radius: 99px; background: #1d222c; color: #8b91a1; white-space: nowrap; }
.chip.dev { color: #39d98a; } .chip.cloud { color: #ffc46b; } .chip.off { color: #bbf453; }
button { all: unset; cursor: pointer; color: #8b91a1; padding: 0 2px; font-size: 14px; }
.lab { font-size: 11.5px; color: #bbf453; white-space: nowrap; } .shows { display: flex; justify-content: space-between; gap: 10px; }
.body { padding: 0 12px 10px; }
.shows { color: #8b91a1; margin-bottom: 6px; }
.nums { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; margin-bottom: 8px; }
.nums div { background: #181b22; border-radius: 8px; padding: 5px 4px; text-align: center; }
.nums b { display: block; font-size: 14px; }
.nums span { font-size: 9.5px; color: #8b91a1; }
ol { list-style: none; margin: 0; padding: 0; max-height: 132px; overflow: hidden; }
li { display: flex; gap: 6px; padding: 3px 0; border-top: 1px solid #1f232c; animation: in .3s ease; }
li time { color: #5d6474; font-variant-numeric: tabular-nums; }
li .dev { color: #39d98a; } li .cloud { color: #ffc46b; } li .bad { color: #ff6b6b; }
.min .body { display: none; }
@keyframes in { from { opacity: 0; transform: translateY(-3px); } }
`;

type Source = string;
let host: HTMLElement | null = null;
let root: ShadowRoot;
const n = { cleared: 0, ai: 0, sent: 0, hidden: 0 };
let lastSource: Source = '';

const where = (s: Source) => (s === 'on_device' ? ['dev', 'on this device'] : s === 'in_cloud' ? ['cloud', 'in the cloud'] : s === 'recorded' ? ['cloud', 'from a recorded run'] : ['bad', 'not checked']);
const fmtBytes = (b: number) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} KB`);
const $ = (sel: string) => root.querySelector(sel) as HTMLElement;

function render() {
  if (!host) return;
  $('#c').textContent = String(n.cleared);
  $('#a').textContent = String(n.ai);
  $('#s').textContent = fmtBytes(n.sent);
  $('#h').textContent = String(n.hidden);
  const chip = $('.chip');
  if (!navigator.onLine) [chip.className, chip.textContent] = ['chip off', lastSource === 'on_device' ? 'Offline · still on-device' : 'Offline'];
  else if (lastSource === 'on_device') [chip.className, chip.textContent] = ['chip dev', 'On this device'];
  else if (lastSource === 'in_cloud') [chip.className, chip.textContent] = ['chip cloud', 'Cloud'];
  else if (lastSource.startsWith('recorded')) [chip.className, chip.textContent] = ['chip cloud', 'Recorded run'];
}

function log(html: string) {
  if (!host) return;
  const li = document.createElement('li');
  li.innerHTML = `<time>${new Date().toLocaleTimeString('en-GB')}</time><span>${html}</span>`;
  $('ol').prepend(li);
  while ($('ol').children.length > 8) $('ol').lastElementChild!.remove();
}

export const panel = {
  show(on: boolean, titles: string[]) {
    if (!on) return (host?.remove(), (host = null));
    if (!host) {
      host = document.createElement('plot-armor-panel');
      root = host.attachShadow({ mode: 'closed' });
      root.innerHTML = `<style>${CSS}</style><div class="box"><header><b>Plot Armor · live</b><span class="chip">Starting…</span>
        <button title="Hide panel (turn it back on in the extension menu)">×</button></header>
        <div class="body"><div class="shows"><span></span><button class="lab">Label posts</button></div>
        <div class="nums"><div><b id="c">0</b><span>cleared locally</span></div><div><b id="a">0</b><span>AI checks</span></div>
        <div><b id="s">0 B</b><span>feed sent</span></div><div><b id="h">0</b><span>hidden</span></div></div><ol></ol></div></div>`;
      $('header').onclick = (e) => {
        if ((e.target as HTMLElement).tagName === 'BUTTON') chrome.storage.local.set({ showPanel: false });
        else $('.box').classList.toggle('min');
      };
      ($('.lab') as HTMLElement).onclick = async () => {
        const { labels } = await chrome.storage.local.get('labels');
        chrome.storage.local.set({ labels: !labels });
      };
      addEventListener('online', render);
      addEventListener('offline', render);
      (document.body ?? document.documentElement).append(host);
    }
    $('.shows span').textContent = `Protecting: ${titles.join(', ')}`;
    render();
  },
  cleared(count: number) {
    n.cleared += count;
    render();
  },
  batch(count: number, hidden: number, source: Source, ms: number, chars: number, asked = 0) {
    n.ai += count;
    n.sent += chars;
    n.hidden += hidden;
    lastSource = source;
    const [cls, label] = where(source);
    // On-device with the cloud as referee: the split is the point, so it gets its own line.
    const split = source === 'on_device' && asked
      ? `<span class="dev">${count - asked} on this device</span>, <span class="cloud">${asked} asked the cloud</span>`
      : `<span class="${cls}">${label}</span>`;
    log(`${count} ${count === 1 ? 'post' : 'posts'} · ${split} · ${(ms / 1000).toFixed(1)} s · ${fmtBytes(chars)} sent${hidden ? ` · ${hidden} hidden` : ''}`);
    render();
  },
  thumb(spoiler: boolean, source: Source, ms: number, bytes = 0) {
    n.ai += 1;
    n.sent += bytes;
    n.hidden += Number(spoiler);
    lastSource = source;
    const [cls, label] = where(source);
    log(`thumbnail · <span class="${cls}">${label}</span> · ${(ms / 1000).toFixed(1)} s · ${fmtBytes(bytes)} sent · ${spoiler ? 'hidden' : 'safe'}`);
    render();
  },
  failed(count: number, source: Source) {
    log(`<span class="bad">${count} ${count === 1 ? 'post' : 'posts'} kept hidden</span> · ${source === 'consent' ? 'allow cloud checks or enable on-device AI' : source === 'retry' ? 'model busy, trying again soon' : 'check failed'}`);
  },
};
