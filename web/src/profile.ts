// Builds a spoiler profile for a shield: Wikipedia synopses as data, one cloud call.
import { buildProfile } from './ai';
import { fetchEpisodes } from './wiki';
import type { Shield } from '../../shared/types';

export async function profileFor(s: Shield, provided?: { seen: string[]; unseen: string[] }) {
  const boundary = s.season ? `Season ${s.season}, episode ${s.episode ?? 0}` : s.note || 'the beginning';
  if (provided) return buildProfile({ title: s.title, boundary, note: s.note, ...provided }, 'provided');
  const eps = s.season ? await fetchEpisodes(s.title).catch(() => []) : [];
  const fmt = (e: { season: number; episode: number; title: string; summary: string }) =>
    `S${e.season}E${e.episode} "${e.title}": ${e.summary}`;
  const watched = (e: { season: number; episode: number }) =>
    e.season < s.season! || (e.season === s.season && e.episode <= (s.episode ?? 0));
  const seen = eps.filter(watched).slice(-6).map(fmt); // recent context is enough
  const unseen = eps.filter((e) => !watched(e)).map(fmt);
  return buildProfile({ title: s.title, boundary, note: s.note, seen, unseen }, eps.length ? 'wikipedia' : 'model-knowledge');
}
