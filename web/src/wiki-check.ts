// Check: node web/src/wiki-check.ts  (offline parser assertions, then live Wikipedia for popular shows)
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { airDate, findEpisodes, parseEpisodes, type Episode } from './wiki.ts';

const fail = (msg: string) => { console.error(`FAIL ${msg}`); process.exitCode = 1; };
const brief = (eps: Episode[]) => eps.map((e) => `S${e.season}E${e.episode} ${e.title}: ${e.summary}`).join(' / ');

// Offline: season headings win over number resets; specials and other sections are skipped.
const sample = `== Episodes ==
=== Season 1 (2020) ===
{{Episode table |episodes={{Episode list/sublist|List of X episodes
 |EpisodeNumber = 1 |EpisodeNumber2 = 1 |Title = [[Pilot (X)|Pilot]]
 |ShortSummary = Ann {{efn|A note {{cite web|url=u}}}}finds a ''key''.<ref>src</ref>
}}{{Episode list |EpisodeNumber=2 |Title=Door |ShortSummary=She opens it.}}}}
=== Special (2021) ===
{{Episode list |EpisodeNumber=S |Title=Holiday |ShortSummary=Not a season episode.}}
=== Season 2 (2022) ===
{{Episode list |EpisodeNumber=3 |EpisodeNumber2=1 |Title=Back |Summary=Ann returns.}}
== Other media ==
{{Episode list |EpisodeNumber=1 |Title=Minisode |ShortSummary=Skipped.}}`;
const want = 'S1E1 Pilot: Ann finds a key. / S1E2 Door: She opens it. / S2E1 Back: Ann returns.';
if (brief(parseEpisodes(sample)) !== want) fail(`parse headings: ${brief(parseEpisodes(sample))}`);
const resets = `{{Episode list|EpisodeNumber2=1|Title=A|ShortSummary=a}}\n{{Episode list|EpisodeNumber2=2|Title=B|ShortSummary=b}}
{{Episode list|EpisodeNumber2=1|Title=C|ShortSummary=c}}`;
if (brief(parseEpisodes(resets)) !== 'S1E1 A: a / S1E2 B: b / S2E1 C: c') fail(`parse resets: ${brief(parseEpisodes(resets))}`);
if (brief(parseEpisodes(resets, 4)) !== 'S4E1 A: a / S4E2 B: b / S4E1 C: c') fail('parse with page season');
// Air dates (air night): template or prose; an episode out tonight with no summary yet is still listed.
for (const [raw, iso] of [['{{Start date|2026|11|24}}', '2026-11-24'], ['{{Start date|df=y|2026|3|7}}', '2026-03-07'], ['November 24, 2026', '2026-11-24'], ['TBA', undefined]])
  if (airDate(raw) !== iso) fail(`airDate(${raw}) = ${airDate(raw)}`);
const tonight = parseEpisodes('{{Episode list|EpisodeNumber2=1|Title=A|ShortSummary=a|OriginalAirDate={{Start date|2026|1|2}}}}\n{{Episode list|EpisodeNumber2=2|Title=B|OriginalAirDate={{Start date|2026|1|9}}}}');
if (tonight.map((e) => `${e.episode}:${e.aired}:${e.summary}`).join() !== '1:2026-01-02:a,2:2026-01-09:') fail(`aired: ${JSON.stringify(tonight)}`);
console.log(process.exitCode ? 'offline parse FAILED' : 'offline parse ok');

// This machine's Wikipedia TCP connect can exceed Node's 250 ms happy-eyeballs default.
setDefaultAutoSelectFamilyAttemptTimeout(5000);
// Node sends "User-Agent: node", which Wikimedia throttles hard; browsers send their own.
// WIKI_CONTACT (URL or email) makes the UA policy-compliant and lifts the limit from 10 to 200 req/min.
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => realFetch(input, {
  ...init,
  headers: { ...(init?.headers as Record<string, string>), 'User-Agent': `PlotArmor-check/0.1 (${process.env.WIKI_CONTACT ?? 'hackathon project'})` },
})) as typeof fetch;

// [as a user types it, min seasons, max seasons] on Wikipedia as of Nov 2026; ended shows have min = max.
const shows: [string, number, number][] = [
  ['Severance', 2, 3], ['The Bear', 4, 5], ['Shogun', 1, 2], ['The Last of Us', 2, 3], ['House of the Dragon', 3, 4],
  ['Stranger Things', 5, 5], ['Succession', 4, 4], ['The White Lotus', 3, 4], ['Andor', 2, 2], ['Slow Horses', 5, 6],
  ['Wednesday', 2, 3], ['Squid Game', 3, 3], ['Breaking Bad', 5, 5], ['Fallout', 2, 3], ['The Penguin', 1, 1],
];
for (const [title, min, max] of shows) {
  const { page, episodes } = await findEpisodes(title).catch((e) => (fail(`${title}: ${e}`), { page: '', episodes: [] }));
  const per = new Map<number, number[]>();
  for (const e of episodes) per.set(e.season, [...(per.get(e.season) ?? []), e.episode]);
  const last = episodes.at(-1);
  console.log(`${title.padEnd(20)} ${page.padEnd(32)} ${per.size} seasons [${[...per.values()].map((n) => n.length).join(', ')}]  last: ${last ? `S${last.season}E${last.episode} "${last.title}"` : '-'}`);
  if (!episodes.length) { fail(`${title}: no episodes`); continue; }
  if (per.size < min || per.size > max) fail(`${title}: ${per.size} seasons, expected ${min}-${max}`);
  // Seasons 1..N and episodes 1..k each: anything else means the season split went wrong.
  [...per.keys()].forEach((s, i) => s !== i + 1 && fail(`${title}: season ${s} out of order`));
  for (const [s, n] of per) if (n.some((e, i) => e !== i + 1)) fail(`${title}: S${s} episodes ${n.join(',')}`);
  if (episodes.some((e) => !e.title || (!e.summary && !e.aired))) fail(`${title}: empty title or summary`);
  const junk = episodes.find((e) => /\{\{|\}\}|\[\[|\]\]|[<>|]/.test(e.title + e.summary));
  if (junk) fail(`${title}: markup left in S${junk.season}E${junk.episode}`);
}
if (process.exitCode) console.error('wiki check FAILED');
else console.log('wiki check ok');
