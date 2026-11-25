// The demo feed must work when the free cloud tier is overloaded: after a failed or slow cloud check, its sample posts get
// the verdict recorded in a real run (labelled "recorded run" on the card). Anything else stays covered and is asked again.
import { DEMO_BOUNDARY, DEMO_TITLE } from '../../shared/demo-show';
import type { FeedItem, SpoilerProfile } from '../../shared/types';
import type { JudgeResult } from './ai';
import { RECORDED } from './recorded';

const SLOW_MS = 25_000;
// Same thing for the match, from the hosted run of 2026-11-24 (the post with a thumbnail is left out: unsure).
const MATCH = [
  { t: 'team news and how to watch', s: false },
  { t: 'All goals and highlights', s: 'text' },
  { t: 'Late red card turns the derby', s: 'text' },
  { t: 'season preview: five players', s: false },
];

type Recorded = { t: string; s: unknown; by?: 'device' | 'cloud' };
const harmless = (list: Recorded[]) => list.map(({ t }) => ({ t, s: false })); // "Marrow Bay" is in both; neither spoils the other
export function samples(profile: SpoilerProfile, episode = DEMO_BOUNDARY.episode): Recorded[] | null {
  const show = RECORDED[episode]?.items;
  if (profile.show.startsWith(DEMO_TITLE)) return show ? [...show, ...harmless(MATCH)] : null;
  if (/before/i.test(profile.boundary) && profile.show.startsWith('Marrow Bay FC')) return [...MATCH, ...harmless(RECORDED[4].items)];
  return null;
}

/** Runs the real check; only for the demo show, only when it fails or is slow, falls back to the recorded verdicts. */
export async function withBackup(check: Promise<JudgeResult>, profile: SpoilerProfile, items: FeedItem[], episode?: number, slowMs = SLOW_MS): Promise<JudgeResult> {
  const rec = samples(profile, episode);
  if (!rec) return check;
  const slow = new Promise<null>((ok) => setTimeout(ok, slowMs, null));
  const got = await Promise.race([check.catch(() => null), slow]);
  if (got) return got;
  check.catch(() => {});
  // Longest match first: "Hollow Tide" titles contain each other.
  const find = (text: string) => rec.filter((r) => text.includes(r.t)).sort((a, b) => b.t.length - a.t.length)[0];
  const verdicts = items.map((it) => {
    const r = find(it.text);
    return r
      ? { key: it.key, spoiler: r.s === 'text', why: 'recorded', source: 'recorded' as const }
      : { key: it.key, spoiler: true, why: 'not checked', source: 'busy' as const };
  });
  return { verdicts, source: 'in_cloud' };
}
