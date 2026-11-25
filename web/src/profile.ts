// Builds a spoiler profile for a shield: Wikipedia synopses as data, one cloud call.
import { buildMatchProfile, buildProfile, recap } from './ai';
import { fetchEpisodes } from './wiki';
import type { Synopsis } from '../../shared/retrieve';
import type { Titled } from '../../shared/episodes';
import type { Shield, SpoilerProfile } from '../../shared/types';

type Provided = { seen: string[]; unseen: string[] };
const fmt = (e: Titled & { summary: string }) => `S${e.season}E${e.episode} "${e.title}": ${e.summary}`;
const boundaryOf = (s: Shield) => (s.season ? `Season ${s.season}, episode ${s.episode ?? 0}` : s.note || 'the beginning');

/** Titles that point at one episode: not the show's own name, and not something already named in a watched episode. */
function distinct(show: string, eps: Titled[], watched: string[]): Titled[] {
  const told = watched.join(' ').toLowerCase();
  return eps
    .map(({ season, episode, title }) => ({ season, episode, title }))
    .filter((e) => e.title && e.title.toLowerCase() !== show.toLowerCase() && !told.includes(e.title.toLowerCase()));
}

/** Watched episodes and the rest, from Wikipedia (or the caller, for the demo show). */
async function split(s: Shield): Promise<Provided & { episodes: Titled[]; synopses: Synopsis[]; found: boolean; next?: SpoilerProfile['next'] }> {
  const all = s.season ? await fetchEpisodes(s.title).catch(() => []) : [];
  const watched = (e: { season: number; episode: number }) =>
    e.season < s.season! || (e.season === s.season && e.episode <= (s.episode ?? 0));
  const n = all.find((e) => !watched(e));
  const eps = all.filter((e) => e.summary);
  return { next: n && { season: n.season, episode: n.episode, aired: n.aired }, seen: eps.filter(watched).map(fmt), unseen: eps.filter((e) => !watched(e)).map(fmt), episodes: distinct(s.title, eps, eps.filter(watched).map((e) => e.summary)),
    synopses: [...eps.filter(watched).slice(-30), ...eps.filter((e) => !watched(e))].map((e) => ({ season: e.season, episode: e.episode, text: e.summary })), found: eps.length > 0 };
}

export async function recapFor(s: Shield, provided?: Provided) {
  const { seen } = provided ?? (await split(s));
  return recap(s.title, boundaryOf(s), seen.slice(-8));
}

export async function profileFor(s: Shield, provided?: Provided) {
  if (s.kind === 'match') return buildMatchProfile(s.title, s.note);
  const boundary = boundaryOf(s);
  if (provided) {
    const all = [...provided.seen, ...provided.unseen].flatMap((l) => {
      const m = l.match(/^S(\d+)E(\d+) "([^"]+)": (.*)/s);
      return m ? [{ season: +m[1], episode: +m[2], title: m[3], text: m[4] }] : [];
    });
    const summaries = provided.seen.map((l) => l.replace(/^S\d+E\d+ "[^"]+": /, ''));
    return { ...(await buildProfile({ title: s.title, boundary, note: s.note, ...provided }, 'provided')), episodes: distinct(s.title, all, summaries), synopses: all.map(({ title: _, ...e }) => e) };
  }
  const { seen, unseen, episodes, synopses, found, next } = await split(s);
  // ponytail: the last 30 watched episodes; older ones are old news in any feed
  const p = await buildProfile({ title: s.title, boundary, note: s.note, seen: seen.slice(-30), unseen }, found ? 'wikipedia' : 'model-knowledge');
  return { ...p, episodes, synopses, next };
}
