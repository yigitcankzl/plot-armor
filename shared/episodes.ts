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

export type Titled = Marker & { title: string };

const plain = (s: string) => ` ${s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’‘]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** Episodes whose title is in the text. One-word titles ("Salt") are ordinary words, so only in quotes. */
function named(text: string, episodes: Titled[]): Titled[] {
  const t = plain(text);
  const quoted = [...text.matchAll(/["“‘']([^"”’']{3,60})["”’']/g)].map((m) => plain(m[1]));
  return episodes.filter((e) => {
    const title = plain(e.title);
    return title.trim().includes(' ') && title.length >= 8 ? t.includes(title) : quoted.includes(title);
  });
}

// A watched episode's post that also looks ahead ("S2E4 ... season 3 theories") still goes to the model.
const LOOKS_AHEAD = /\b(finale|next|later|future|predict\w*|theor\w*|spoil\w*|season ending|upcoming|preview|promo)\b/i;

// Studios don't spoil in an official trailer's title; people reacting to one do.
const TRAILER = /\bofficial (teaser|trailer)\b/i;
const ABOUT_IT = /react|breakdown|explained|theor|spoil|finale|ending|leak/i;

export type Rule = 'hide' | 'clear' | 'hint' | null;

/** What the text's episode number or title already decides: past your episode = hide, watched = clear (short titles) or hint. */
export function episodeRule(text: string, season?: number, episode?: number, episodes: Titled[] = []): Rule {
  const byNumber = episodeHint(text, season, episode);
  if (byNumber === 'after') return 'hide';
  if (byNumber === 'before') return text.length <= 160 && !LOOKS_AHEAD.test(text) ? 'clear' : 'hint';
  if (TRAILER.test(text) && text.length <= 160 && !ABOUT_IT.test(text)) return 'clear';
  const hits = season ? named(text, episodes) : [];
  if (!hits.length) return null;
  return hits.some((m) => m.season > season! || (m.season === season && m.episode > (episode ?? 0))) ? 'hide' : 'hint';
}

/** Text for the judge: rule hints travel with the item. */
export const withHint = (text: string, rule: Rule) => (rule === 'hint' ? `${text} [episode already watched]` : text);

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
  const eps = [{ season: 2, episode: 4, title: "Woe's Hollow" }, { season: 2, episode: 6, title: 'Attila' }, { season: 2, episode: 7, title: 'Chikhai Bardo' }];
  const rule = (t: string) => episodeRule(t, 2, 4, eps);
  eq(rule('Chikhai Bardo reaction'), 'hide', 'later title');
  eq(rule('Inside the Episode: “Attila”'), 'hide', 'quoted one-word title');
  eq(rule('Attila the Hun documentary'), null, 'unquoted one-word title');
  eq(rule('Woe’s Hollow reaction'), 'hint', 'watched title, curly apostrophe');
  eq(rule('Severance 2x4 reaction'), 'clear', 'watched number');
  eq(rule('Severance 2x4 and season 3 theories'), 'hint', 'watched number, looks ahead');
  eq(rule('Severance 2x4 to 2x7 recap'), 'hide', 'range past the line');
  eq(rule('Severance — Season 2 Official Trailer'), 'clear', 'official trailer');
  eq(rule('Severance Official Trailer reaction and theories'), null, 'talk about a trailer');
  console.log('episodes ok');
}
