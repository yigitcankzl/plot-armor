// Runs the extension's own content script inside the demo page (?embed=1, the window on the landing page), so people
// can try it without installing anything. This file only stands in for the extension APIs around it:
// - sample posts: verdicts recorded from real runs of the extension at every episode (so visitors don't burn the quota)
// - posts you type: judged live through the same engine page (Firebase AI Logic)
import { DEMO_TITLE } from '../../shared/demo-show';
import { emptyStats, type FeedItem, type Shield, type Stats } from '../../shared/types';
import { RECORDED } from './recorded';

const embedParams = new URLSearchParams(location.search);
export const clampEp = (n: number) => Math.min(7, Math.max(1, n || 4));
let episode = clampEp(Number(embedParams.get('ep')));
export const currentEpisode = () => episode;

const shieldAt = (n: number): Shield => ({ id: 'demo', title: DEMO_TITLE, season: 1, episode: n, active: true, profile: RECORDED[n].profile });
const store: Record<string, unknown> = { cloudOk: true, showPanel: false, shields: [shieldAt(episode)] };
type Change = Record<string, { newValue: unknown }>;
let listeners: ((c: Change) => void)[] = [];
async function set(o: Record<string, unknown>) {
  Object.assign(store, o);
  const c: Change = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: v }]));
  listeners.forEach((l) => l(c));
}
export async function setEpisode(n: number) {
  episode = clampEp(n);
  await set({ shields: [shieldAt(episode)] });
}

// Live engine: the hosted engine page in a hidden frame, created on the first typed post.
let engineReady: Promise<(method: string, params: unknown) => Promise<any>> | null = null;
function engine() {
  return (engineReady ??= new Promise((ok) => {
    const f = document.createElement('iframe');
    f.src = 'engine.html';
    f.allow = 'language-model';
    f.hidden = true;
    const waiting = new Map<number, (r: any) => void>();
    let id = 0;
    addEventListener('message', (e) => {
      if (e.source !== f.contentWindow) return;
      if (e.data?.ready) ok((method, params) => new Promise((done) => {
        waiting.set(++id, done);
        setTimeout(done, 60_000, { ok: false, error: 'engine timeout' });
        f.contentWindow!.postMessage({ id, method, params }, location.origin);
      }));
      else waiting.get(e.data?.id)?.(e.data);
    });
    document.body.append(f);
  }));
}

// The automatic tour types this one at episode 4. It was hidden each time it was judged live there (Nov 22-24), and that is replayed.
const TOUR_POST = "guess who isn't dead after all 👀 #HollowTide";
const typed = (text: string) => /\byou · (just )?now\b/i.test(text) && !(episode === 4 && text.startsWith(TOUR_POST)); // only these go to a model
/** A sample post's recorded verdict. Unknown = covered, never a model call. */
const recorded = (text: string) => text.startsWith(TOUR_POST) ? 'text' :
  RECORDED[episode].items.filter((r) => text.includes(r.t)).sort((a, b) => b.t.length - a.t.length)[0]?.s ?? 'text';

async function sendMessage(msg: any): Promise<unknown> {
  if (msg.type === 'protect') {
    if (msg.shield.id === 'demo') await setEpisode(msg.shield.episode);
    else if (msg.shield.id !== 'demo-match') return { ok: false, error: 'this window only knows the demo show. Install the extension to add your own' };
    return { ok: true };
  }
  if (msg.type === 'stats') {
    const stats = { ...emptyStats(), ...(store.stats as Stats) } as any;
    for (const [k, v] of Object.entries(msg.delta)) stats[k] += v;
    return set({ stats });
  }
  if (msg.type !== 'engine') return undefined; // the toolbar badge is drawn by the page around this window
  if (msg.method === 'status') {
    const LM = (window as any).LanguageModel; // asked directly: loading the engine page just for this would be a waste
    const en = [{ type: 'text', languages: ['en'] }];
    return { ok: true, result: { onDevice: LM ? await LM.availability({ expectedInputs: en, expectedOutputs: en }).catch(() => 'unavailable') : 'no-api' } };
  }
  if (msg.method === 'recap') return (await engine())('recap', msg.params); // live, in the cloud
  const p = msg.params;
  if (msg.method === 'judge') {
    const items = p.items as FeedItem[];
    const live = items.filter((it) => typed(it.text));
    const answer = live.length ? await (await engine())('judge', { ...p, items: live }) : null;
    if (answer && !answer.ok) return answer;
    const liveBy = new Map<string, any>((answer?.result.verdicts ?? []).map((v: any) => [v.key, v]));
    return {
      ok: true,
      result: {
        source: 'recorded',
        verdicts: items.map((it) => (typed(it.text)
          ? { ...(liveBy.get(it.key) ?? { key: it.key, spoiler: true, why: 'not judged' }), source: answer.result.source }
          : { key: it.key, spoiler: recorded(it.text) === 'text', why: 'recorded' })),
      },
    };
  }
  if (msg.method === 'judgeImage') return { ok: true, result: { spoiler: recorded(p.text) === 'image', why: 'recorded', source: 'recorded', sentBytes: 0 } };
  return { ok: false, error: 'not available here' };
}

// Our own page: open shadow roots let the tour press the card's button.
const attach = Element.prototype.attachShadow;
Element.prototype.attachShadow = function (init) { return attach.call(this, { ...init, mode: 'open' }); };

const api = {
  storage: { local: { get: async (k: string | string[]) => Object.fromEntries([k].flat().map((x) => [x, store[x]])), set }, onChanged: { addListener: (l: (c: Change) => void) => listeners.push(l), removeListener: (l: unknown) => { listeners = listeners.filter((x) => x !== l); } } },
  runtime: { sendMessage },
};
(window as any).chrome = Object.assign((window as any).chrome ?? {}, api);
(window as any).paApi = api; // for the popup (popup-live.ts)
await import('../../extension/src/content');
