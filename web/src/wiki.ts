// Episode synopses as plain data (no AI): Wikipedia {{Episode list}} templates.
// Gives the cloud profile builder facts that are newer than any model's training data.

export interface Episode { season: number; episode: number; title: string; summary: string; aired?: string }

/** "{{Start date|2026|11|24}}" or "November 24, 2026" -> "2026-11-24". */
export function airDate(raw = ''): string | undefined {
  const m = raw.match(/(\d{4})\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const t = Date.parse(`${stripMarkup(raw)} UTC`);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().slice(0, 10);
}

const API = 'https://en.wikipedia.org/w/api.php';

async function api(params: Record<string, string>) {
  const url = `${API}?${new URLSearchParams({ ...params, format: 'json', formatversion: '2', origin: '*' })}`;
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, { headers: { 'Api-User-Agent': 'PlotArmor/0.1 (hackathon project)' } });
    // Wikimedia rate-limits per minute and says how long to back off.
    if (r.status === 429 && attempt < 5) {
      await new Promise((ok) => setTimeout(ok, 1000 * (Number(r.headers.get('retry-after')) || 10)));
      continue;
    }
    if (!r.ok) throw new Error(`Wikipedia ${r.status}`);
    return r.json();
  }
}

interface Page { title: string; text: string }
type Hop = { from: string; to: string };

/** Wikitext of up to 50 pages in one request; lookups follow redirects, disambiguation pages count as missing. */
async function pages(titles: string[], extra: Record<string, string> = {}) {
  const q = (await api({
    action: 'query', prop: 'revisions|pageprops', rvprop: 'content', rvslots: 'main', ppprop: 'disambiguation',
    redirects: '1', titles: titles.slice(0, 50).join('|'), ...extra,
  })).query ?? {};
  // ponytail: ignores `continue`; a batch of huge season pages past the API's result size would come back partial
  const byTitle = new Map<string, Page>();
  for (const p of q.pages ?? []) {
    const text = p.revisions?.[0]?.slots?.main?.content;
    if (text && !p.pageprops) byTitle.set(p.title, { title: p.title, text });
  }
  const follow = (t: string) => [q.normalized, q.redirects].reduce((t: string, hops?: Hop[]) => hops?.find((h) => h.from === t)?.to ?? t, t);
  return { get: (t: string) => byTitle.get(follow(t)), search: (q.search ?? []).map((h: { title: string }) => h.title) as string[] };
}

export function stripMarkup(s: string): string {
  let t = s
    .replace(/<ref[^>]*\/>/g, '')
    .replace(/<ref[\s\S]*?<\/ref>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{\s*nbsp\s*\}\}|&nbsp;/gi, ' ')
    .replace(/\{\{\s*(?:em ?dash|mdash)\s*\}\}|&mdash;/gi, '—')
    .replace(/&ndash;/g, '–')
    .replace(/\{\{\s*'\s*\}\}/g, "'")
    .replace(/\{\{\s*(?:nowrap|font|small|lang\|[\w-]+)\s*\|([^{}|]*)[^{}]*\}\}/gi, '$1');
  // Innermost first, so nested ones like {{efn|{{cite web|...}}}} go too.
  for (let prev = ''; prev !== t; ) [prev, t] = [t, t.replace(/\{\{[^{}]*\}\}/g, '')];
  return t
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/[^\s\]]*\s*([^\]]*)\]/g, '$1')
    .replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Named parameters of the template starting at `at`, split on top-level pipes only. */
function templateParams(text: string, at: number): Record<string, string> {
  const parts: string[] = [];
  let depth = 0, start = at + 2, i = at;
  for (; i < text.length; i++) {
    const two = text.slice(i, i + 2);
    if (two === '{{' || two === '[[') { depth++; i++; }
    else if (two === '}}' || two === ']]') { if (--depth === 0) break; i++; }
    else if (text[i] === '|' && depth === 1) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start, i));
  const out: Record<string, string> = {};
  for (const p of parts) { const eq = p.indexOf('='); if (eq > 0) out[p.slice(0, eq).trim()] = p.slice(eq + 1); }
  return out;
}

const seasonOf = (s: string) => Number(s.match(/\b(?:season|series)\s+(\d+)/i)?.[1]) || undefined;

interface Ref { title: string; season?: number }
interface Scan { episodes: Episode[]; pages: Ref[]; mains: Ref[] }

function scan(text: string, base?: number): Scan {
  let sec = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/g, '');
  // Only the Episodes section: list pages also carry minisodes, films and webisodes in other sections.
  const at = sec.search(/^==\s*Episodes?\b[^=\n]*==\s*$/m);
  if (at >= 0) {
    const rest = sec.slice(at).replace(/^.*\n?/, '');
    const end = rest.search(/^==[^=]/m);
    sec = end < 0 ? rest : rest.slice(0, end);
  }
  const headings = [...sec.matchAll(/^(={2,6})(.+?)\1\s*$/gm)];
  // Season headings ("Season 2 (2025)", "Series 3") decide the season; when a page has them,
  // blocks under other headings (specials, films) are skipped. Otherwise the in-season number resets.
  const seasonal = headings.some((h) => seasonOf(h[2]));
  const out: Scan = { episodes: [], pages: [], mains: [] };
  const last = new Map<number, number>();
  let heading: number | undefined, skip = false, season = 1, prev = 0;
  const re = /^(={2,6})(.+?)\1\s*$|\{\{\s*:([^{}|]+)|\{\{\s*main(?: article)?\s*\|([^{}]*)\}\}|\{\{\s*Episode list/gim;
  for (const m of sec.matchAll(re)) {
    if (m[2] !== undefined) {
      heading = seasonOf(m[2]);
      skip = seasonal && !heading;
    } else if (skip) {
      continue;
    } else if (m[3] !== undefined) {
      const title = m[3].trim();
      out.pages.push({ title, season: heading ?? seasonOf(title) ?? base });
    } else if (m[4] !== undefined) {
      // {{main|Show season 3}} under "Season 3": the episodes live on that page, maybe not transcluded.
      for (const title of m[4].split('|').map((s) => s.trim()))
        if (heading && seasonOf(title) === heading) out.mains.push({ title: title.replace(/#.*/, ''), season: heading });
    } else {
      const f = templateParams(sec, m.index);
      const n2 = parseInt(stripMarkup(f.EpisodeNumber2 ?? '')) || 0;
      let s = heading ?? base;
      if (s === undefined) {
        if (n2 && n2 <= prev) season++;
        s = season;
      }
      prev = n2 || prev + 1;
      const episode = n2 || (last.get(s) ?? 0) + 1;
      last.set(s, episode);
      const summary = stripMarkup(f.ShortSummary || f.Summary || '');
      // An episode out tonight often has no summary yet; its air date still matters (air night).
      const aired = airDate(f.OriginalAirDate || f.OriginalReleaseDate || f.ReleaseDate);
      if (summary || aired) out.episodes.push({ season: s, episode, title: stripMarkup(f.Title ?? ''), summary, aired });
    }
  }
  return out;
}

/** Parses {{Episode list}} templates of one page; `season` is the page's own season (per-season pages). */
export function parseEpisodes(text: string, season?: number): Episode[] {
  return scan(text, season).episodes;
}

/** Adds episodes from transcluded per-season pages, then from {{main}} season pages still missing. */
async function expand(s: Scan, depth: number): Promise<Episode[]> {
  let eps = s.episodes;
  for (const refs of [s.pages, s.mains]) {
    const have = new Set(eps.map((e) => e.season));
    const todo = refs.filter((r) => r.season === undefined || !have.has(r.season));
    if (!todo.length || depth > 1) continue;
    const got = await pages(todo.map((r) => r.title));
    for (const r of todo) {
      const p = got.get(r.title);
      if (p) eps = eps.concat(await expand(scan(p.text, r.season), depth + 1));
    }
  }
  return eps;
}

const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export async function fetchEpisodes(title: string): Promise<Episode[]> {
  return (await findEpisodes(title)).episodes;
}

/** Like fetchEpisodes, plus the Wikipedia page the episodes came from. */
export async function findEpisodes(title: string): Promise<{ page: string; episodes: Episode[] }> {
  const t = title.trim();
  const fixed = [`List of ${t} episodes`, `${t} (TV series)`];
  // One request: the two usual titles with content, plus a search that handles diacritics and
  // disambiguation ("Shogun" -> "Shōgun (2024 TV series)").
  const first = await pages(fixed, { list: 'search', srsearch: `${t} TV series`, srlimit: '8', srprop: '' });
  const want = fold(t);
  const hits = first.search.filter((h) => {
    const f = fold(h).replace(/^list of /, '');
    return f === want || f === `${want} episodes` || (f.startsWith(`${want} (`) && !f.includes('disambiguation'));
  });
  const isList = (h: string) => /^list of .* episodes$/i.test(h);
  const seen = new Set<string>();
  let fetched = 0;
  for (const name of [fixed[0], ...hits.filter(isList), fixed[1], ...hits]) {
    if (seen.has(name)) continue;
    seen.add(name);
    let page = first.get(name);
    if (!page && !fixed.includes(name)) {
      if (++fetched > 3) break;
      page = (await pages([name])).get(name);
    }
    if (!page || (page.title !== name && seen.has(page.title))) continue;
    seen.add(page.title);
    const eps = await expand(scan(page.text, seasonOf(page.title)), 0);
    if (eps.length) {
      const key = (e: Episode) => `${e.season}:${e.episode}`;
      const unique = [...new Map(eps.map((e) => [key(e), e])).values()];
      return { page: page.title, episodes: unique.sort((a, b) => a.season - b.season || a.episode - b.episode) };
    }
  }
  return { page: '', episodes: [] };
}
