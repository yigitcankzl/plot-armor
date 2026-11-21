// Explicit episode markers ("S2E5", "2x07", "Season 2 Episode 4") decide themselves; no model needed.

export type Marker = { season: number; episode: number };

const PATTERNS = [
  /\bs(\d{1,2})[\s:·.]?e(\d{1,3})\b/gi, // S2E5, S02E04, s2 e5, S2:E5 (streaming sites), S1·E4
  /\b(\d{1,2})x(\d{1,3})\b/gi, // 2x07
  /\bseason\s+(\d{1,2})\s*[,:-]?\s*(?:episode|ep\.?)\s*(\d{1,3})\b/gi, // Season 2 Episode 7, Season 2, Ep 7
];

export function markers(text: string): Marker[] {
  const out: Marker[] = [];
  for (const re of PATTERNS) for (const m of text.matchAll(re)) out.push({ season: +m[1], episode: +m[2] });
  return out;
}

/** 'after' if any marker is past the viewer's episode, 'before' if all markers are already watched. */
export function episodeHint(text: string, season?: number, episode?: number): 'after' | 'before' | null {
  if (!season) return null;
  const ms = markers(text);
  if (!ms.length) return null;
  const after = (m: Marker) => m.season > season || (m.season === season && m.episode > (episode ?? 0));
  return ms.some(after) ? 'after' : 'before';
}

// Self-check: node shared/episodes.ts
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('episodes.ts')) {
  const eq = (a: unknown, b: unknown, t: string) => { if (a !== b) throw new Error(`${t}: ${a} !== ${b}`); };
  eq(episodeHint('Severance S2E5 | Helly R Returns', 2, 4), 'after', 'S2E5');
  eq(episodeHint('Severance Finale 1x9 reaction', 2, 4), 'before', '1x9');
  eq(episodeHint('SEVERANCE Season 2 Episode 7 Breakdown', 2, 4), 'after', 'Season 2 Episode 7');
  eq(episodeHint('Severance S02E04 - Helena', 2, 4), 'before', 'S02E04');
  eq(episodeHint('Severance Season 2 is Frustrating', 2, 4), null, 'no marker');
  eq(episodeHint('1080x720 trailer', 2, 4), null, 'resolution is not a marker');
  eq(episodeHint('Severance: S2:E5 "Trojan\'s Horse"', 2, 4), 'after', 'S2:E5');
  console.log('episodes ok');
}
