// Eval page: runs the labeled demo feed through the real pipeline (prefilter → judge) and a keyword blocker.
import { DEMO_BOUNDARY, DEMO_EPISODES, DEMO_FEED, DEMO_TITLE } from '../../shared/demo-show';
import { compileTerms, mentions } from '../../shared/prefilter';
import { buildProfile, judge } from './ai';

const out = document.getElementById('out')!;
const log = (s: string) => (out.textContent += s + '\n');

function score(name: string, predicted: boolean[]) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  predicted.forEach((p, i) => {
    const y = DEMO_FEED[i].spoiler;
    if (p && y) tp++; else if (p && !y) fp++; else if (!p && y) fn++; else tn++;
  });
  log(`${name.padEnd(28)} caught ${tp}/${tp + fn} spoilers · wrongly hid ${fp}/${fp + tn} safe items`);
  return { tp, fp, fn, tn };
}

document.getElementById('run')!.onclick = async () => {
  out.textContent = '';
  const texts = DEMO_FEED.map((v) => `${v.title}\n${v.channel}`);

  // Baseline: what a typical keyword blocker user would type in.
  const kw = compileTerms([DEMO_TITLE, 'Nora', 'Eli', 'Wren', 'Marrow Bay']);
  score('Keyword blocker', texts.map((t) => mentions(kw, t)));

  const n = (l: string) => +l.match(/E(\d+)/)![1];
  const t0 = performance.now();
  const profile = await buildProfile({
    title: DEMO_TITLE,
    boundary: `Season ${DEMO_BOUNDARY.season}, episode ${DEMO_BOUNDARY.episode}`,
    seen: DEMO_EPISODES.filter((l) => n(l) <= DEMO_BOUNDARY.episode),
    unseen: DEMO_EPISODES.filter((l) => n(l) > DEMO_BOUNDARY.episode),
  }, 'provided');
  log(`profile: ${profile.terms.length} terms, ${profile.spoilers.length} spoiler facts (${Math.round(performance.now() - t0)} ms, cloud)`);

  const re = compileTerms([profile.show, ...profile.terms]);
  const related = texts.map((t, i) => ({ key: String(i), text: t })).filter((it) => mentions(re, it.text));
  log(`prefilter: ${texts.length - related.length} items cleared locally, ${related.length} sent to the judge`);

  const predicted = texts.map(() => false);
  const sources = new Set<string>();
  const t1 = performance.now();
  for (let i = 0; i < related.length; i += 12) {
    const r = await judge(profile, related.slice(i, i + 12));
    sources.add(r.source);
    for (const v of r.verdicts) predicted[+v.key] = v.spoiler;
  }
  log(`judge: ${related.length} items in ${Math.round(performance.now() - t1)} ms via ${[...sources].join(', ')}`);
  score('Spoiler Shield', predicted);
  DEMO_FEED.forEach((v, i) => {
    if (predicted[i] !== v.spoiler) log(`  ${predicted[i] ? 'over-hid' : 'MISSED  '}: ${v.title}`);
  });
};
