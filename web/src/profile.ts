// Builds a spoiler profile for a shield: Wikipedia synopses as data, one cloud call.
import { buildMatchProfile, buildProfile, recap } from './ai';
import { fetchEpisodes } from './wiki';
import type { Shield } from '../../shared/types';

type Provided = { seen: string[]; unseen: string[] };
const fmt = (e: { season: number; episode: number; title: string; summary: string }) => `S${e.season}E${e.episode} "${e.title}": ${e.summary}`;
const boundaryOf = (s: Shield) => (s.season ? `Season ${s.season}, episode ${s.episode ?? 0}` : s.note || 'the beginning');

/** Watched episodes and the rest, from Wikipedia (or the caller, for the demo show). */
async function split(s: Shield): Promise<Provided & { found: boolean }> {
  const eps = s.season ? await fetchEpisodes(s.title).catch(() => []) : [];
  const watched = (e: { season: number; episode: number }) =>
    e.season < s.season! || (e.season === s.season && e.episode <= (s.episode ?? 0));
  return { seen: eps.filter(watched).map(fmt), unseen: eps.filter((e) => !watched(e)).map(fmt), found: eps.length > 0 };
}

export async function recapFor(s: Shield, provided?: Provided) {
  const { seen } = provided ?? (await split(s));
  return recap(s.title, boundaryOf(s), seen.slice(-8));
}

export async function profileFor(s: Shield, provided?: Provided) {
  if (s.kind === 'match') return buildMatchProfile(s.title, s.note);
  const boundary = boundaryOf(s);
  if (provided) return buildProfile({ title: s.title, boundary, note: s.note, ...provided }, 'provided');
  const { seen, unseen, found } = await split(s);
  // Recent context is enough for what they know; every later episode matters for what they must not learn.
  return buildProfile({ title: s.title, boundary, note: s.note, seen: seen.slice(-6), unseen }, found ? 'wikipedia' : 'model-knowledge');
}
