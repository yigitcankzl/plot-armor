// Which moments of the story is a post closest to? Plain word overlap over episode synopses; no model, nothing leaves the page.
export type Synopsis = { season: number; episode: number; text: string };

const STOP = new Set(('the and for with was were are been his her their its this that she they you who what when why how from after before into ' +
  'about out our not all one season episode series show scene reaction review recap explained breakdown full best top every first time watch').split(' '));
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '');
const words = (s: string) => [...new Set(
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ'’]/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w)).map(stem),
)];

/** The sentences that share the rarest words with the post: up to `n` from watched episodes and `n` from later ones. */
export function closest(text: string, show: string, synopses: Synopsis[], season: number, episode: number, n = 5) {
  const all = synopses.flatMap((e) => e.text.split(/(?<=[.!?])\s+/).map((t) => ({ ...e, text: t, words: new Set(words(t)) })));
  const df = new Map<string, number>();
  for (const s of all) for (const w of s.words) df.set(w, (df.get(w) ?? 0) + 1);
  const own = new Set(words(show));
  const query = words(text).filter((w) => !own.has(w));
  const scored = all
    .map((s) => ({ s, score: query.reduce((sum, w) => sum + (s.words.has(w) ? Math.log(1 + all.length / df.get(w)!) : 0), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const later = (s: Synopsis) => s.season > season || (s.season === season && s.episode > episode);
  const top = (want: boolean) => scored.filter((x) => later(x.s) === want).slice(0, n).map((x) => `S${x.s.season}E${x.s.episode}: ${x.s.text}`);
  return { seen: top(false), later: top(true) };
}

// Self-check: node shared/retrieve.ts
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('retrieve.ts')) {
  const syn = [
    { season: 1, episode: 1, text: 'Nora keeps the lighthouse. Reed warns her.' },
    { season: 1, episode: 2, text: 'Reed drowns in the flooded clinic.' },
  ];
  const r = closest('Reed flooded the clinic?!', 'Hollow Tide', syn, 1, 1);
  if (r.seen[0] !== 'S1E1: Reed warns her.' || !r.later[0].startsWith('S1E2')) throw new Error(`retrieve failed: ${JSON.stringify(r)}`);
  if (closest('Best ramen', 'Hollow Tide', syn, 1, 1).later.length) throw new Error('retrieve: unrelated post matched');
  console.log('retrieve ok');
}
