// Eval page: runs labeled feeds through the real pipeline (cloud profile → local prefilter → hybrid judge)
// and through a keyword blocker set up the way a typical user would.
import { DEMO_BOUNDARY, DEMO_EPISODES, DEMO_FEED, DEMO_TITLE } from '../../shared/demo-show';
import { SEV_FEED, SEV_SHIELD } from '../../shared/eval-severance';
import { SEV_REAL } from '../../shared/eval-severance-real';
import { compileTerms, mentions } from '../../shared/prefilter';
import { episodeHint } from '../../shared/episodes';
import type { SpoilerProfile } from '../../shared/types';
import { buildProfile, judge } from './ai';
import { profileFor } from './profile';

type Feed = { title: string; channel: string; spoiler: boolean }[];
const n = (l: string) => +l.match(/E(\d+)/)![1];

const SETS: Record<string, { feed: Feed; keywords: string[]; at: { season: number; episode: number }; profile: () => Promise<SpoilerProfile> }> = {
  'hollow-tide': {
    feed: DEMO_FEED,
    at: DEMO_BOUNDARY,
    keywords: [DEMO_TITLE, 'Nora', 'Eli', 'Wren', 'Marrow Bay'],
    profile: () => buildProfile({
      title: DEMO_TITLE,
      boundary: `Season ${DEMO_BOUNDARY.season}, episode ${DEMO_BOUNDARY.episode}`,
      seen: DEMO_EPISODES.filter((l) => n(l) <= DEMO_BOUNDARY.episode),
      unseen: DEMO_EPISODES.filter((l) => n(l) > DEMO_BOUNDARY.episode),
    }, 'provided'),
  },
  'severance-real': {
    // Real YouTube titles, labelled before running; ambiguous ones are left out of the score.
    feed: SEV_REAL.filter((r) => r.label !== 'A').map((r) => ({ title: r.title, channel: r.channel, spoiler: r.label === 'S' })),
    at: SEV_SHIELD,
    keywords: ['Severance', 'Lumon', 'Helly', 'Gemma', 'Mark Scout', 'Irving', 'Dylan', 'Cobel'],
    profile: () => profileFor({ id: 'eval', active: true, ...SEV_SHIELD }),
  },
  severance: {
    feed: SEV_FEED,
    at: SEV_SHIELD,
    keywords: ['Severance', 'Lumon', 'Helly', 'Gemma', 'Mark Scout', 'Irving', 'Dylan', 'Cobel'],
    profile: () => profileFor({ id: 'eval', active: true, ...SEV_SHIELD }),
  },
};

const out = document.getElementById('out')!;
const log = (s: string) => (out.textContent += s + '\n');

function score(name: string, feed: Feed, predicted: boolean[]) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  predicted.forEach((p, i) => {
    const y = feed[i].spoiler;
    if (p && y) tp++; else if (p && !y) fp++; else if (!p && y) fn++; else tn++;
  });
  log(`${name.padEnd(18)} caught ${tp}/${tp + fn} spoilers · wrongly hid ${fp}/${fp + tn} safe items`);
}

async function run(setName: string) {
  const set = SETS[setName];
  out.textContent = '';
  log(`== ${setName}: ${set.feed.length} labeled items`);
  const texts = set.feed.map((v) => `${v.title}\n${v.channel}`);

  // Baseline = what common keyword blockers do: case-insensitive "contains".
  const kws = set.keywords.map((k) => k.toLowerCase());
  score('Keyword blocker', set.feed, texts.map((t) => kws.some((k) => t.toLowerCase().includes(k))));

  const t0 = performance.now();
  const profile = await set.profile();
  log(`profile (${profile.source}): ${profile.terms.length} terms, ${profile.spoilers.length} spoiler facts · ${Math.round(performance.now() - t0)} ms, 1 cloud call`);

  const re = compileTerms([profile.show, ...profile.terms]);
  const predicted = texts.map(() => false);
  // Same steps as the extension (content.ts): name filter, then explicit episode markers, then the judge.
  const related: { key: string; text: string }[] = [];
  let byRule = 0;
  texts.forEach((t, i) => {
    if (!mentions(re, t)) return;
    const hint = episodeHint(t, set.at.season, set.at.episode);
    if (hint === 'after') return ((predicted[i] = true), byRule++);
    related.push({ key: String(i), text: hint === 'before' ? `${t} [episode already watched]` : t });
  });
  log(`prefilter: ${texts.length - related.length - byRule} cleared locally, ${byRule} hidden by episode marker, ${related.length} sent to the judge`);

  const sources = new Set<string>();
  const t1 = performance.now();
  for (let i = 0; i < related.length; i += 12) {
    const r = await judge(profile, related.slice(i, i + 12));
    sources.add(r.source);
    for (const v of r.verdicts) predicted[+v.key] = v.spoiler;
  }
  log(`judge: ${related.length} items in ${Math.round(performance.now() - t1)} ms via ${[...sources].join(', ') || '—'}`);
  score('Spoiler Shield', set.feed, predicted);
  set.feed.forEach((v, i) => predicted[i] !== v.spoiler && log(`  ${predicted[i] ? 'over-hid' : 'MISSED  '}: ${v.title}`));
  (window as any).lastProfile = profile; // for inspection in DevTools
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('button[data-set]')) {
  btn.onclick = () => run(btn.dataset.set!).catch((e) => log(`error: ${e.message}`));
}
