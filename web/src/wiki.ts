// Episode synopses as plain data (no AI): Wikipedia {{Episode list}} templates.
// Gives the cloud profile builder facts that are newer than any model's training data.

export interface Episode { season: number; episode: number; title: string; summary: string }

const API = 'https://en.wikipedia.org/w/api.php';

async function api(params: Record<string, string>) {
  const url = `${API}?${new URLSearchParams({ ...params, format: 'json', formatversion: '2', origin: '*' })}`;
  const r = await fetch(url, { headers: { 'Api-User-Agent': 'SpoilerShield/0.1 (hackathon project)' } });
  if (!r.ok) throw new Error(`Wikipedia ${r.status}`);
  return r.json();
}

const wikitext = async (page: string): Promise<string | null> =>
  (await api({ action: 'parse', page, prop: 'wikitext', redirects: '1' })).parse?.wikitext ?? null;

export function stripMarkup(s: string): string {
  return s
    .replace(/<ref[^>]*\/>/g, '')
    .replace(/<ref[\s\S]*?<\/ref>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parses {{Episode list}} templates; a new season starts when the in-season number resets. */
export function parseEpisodes(text: string): Episode[] {
  const out: Episode[] = [];
  let season = 1;
  let prev = 0;
  for (const block of text.split(/\{\{\s*Episode list/i).slice(1)) {
    const field = (name: string) => block.match(new RegExp(`\\|\\s*${name}\\s*=([\\s\\S]*?)(?=\\n\\s*\\||\\n\\}\\})`))?.[1] ?? '';
    const n2 = parseInt(stripMarkup(field('EpisodeNumber2'))) || 0;
    if (n2 && n2 <= prev) season++;
    prev = n2 || prev + 1;
    const summary = stripMarkup(field('ShortSummary'));
    if (summary) out.push({ season, episode: n2 || prev, title: stripMarkup(field('Title')), summary });
  }
  return out;
}

export async function fetchEpisodes(title: string): Promise<Episode[]> {
  const hits: { title: string }[] = (await api({ action: 'query', list: 'search', srsearch: `${title} television series episodes`, srlimit: '4' })).query?.search ?? [];
  const candidates = [`List of ${title} episodes`, `${title} (TV series)`, ...hits.map((h) => h.title)];
  for (const page of candidates) {
    const text = await wikitext(page).catch(() => null);
    if (!text) continue;
    let eps = parseEpisodes(text);
    if (!eps.length) {
      // List pages often transclude per-season pages: {{:Show season 1}}
      const parts = await Promise.all([...text.matchAll(/\{\{:([^}|]+)/g)].map((m) => wikitext(m[1]).catch(() => null)));
      eps = parseEpisodes(parts.filter(Boolean).join('\n'));
    }
    if (eps.length) return eps;
  }
  return [];
}
