// Shapes shared by the extension and the hosted engine page.

/** What the viewer has told us about one show/game/match. */
export interface Shield {
  id: string;
  kind?: 'show' | 'match'; // default 'show'
  title: string;
  season?: number;
  episode?: number; // last episode the viewer has finished
  note?: string; // free text, e.g. "haven't finished chapter 3"
  active: boolean;
  profile?: SpoilerProfile;
  strictUntil?: number; // air night: until then (ms), every post that names the show is hidden; moving the line ends it
}

/** A post Plot Armor hid, kept in this browser so it can be handed back once it is safe. */
export interface Saved {
  key: string;
  text: string;
  href: string;
  shield: string; // Shield.id
  at: number;
  thumb?: string; // its thumbnail: an http URL, or 'page' when it can't be fetched again (a data: URL)
  safe?: number; // when a re-check at a later line found it safe
}

/** Built once in the cloud; used on-device for every feed item. */
export interface SpoilerProfile {
  show: string;
  boundary: string; // e.g. "Season 2, episode 4"
  terms: string[]; // names/places/aliases that make an item "about the show"
  seen_summary: string; // what the viewer already knows
  spoilers: string[]; // facts the viewer must not learn yet
  known?: string[]; // facts from watched episodes: never spoilers
  synopses?: { season: number; episode: number; text: string }[]; // watched (last 30) and later, for the on-device closer look
  episodes?: { season: number; episode: number; title: string }[]; // titles that identify an episode by themselves
  next?: { season: number; episode: number; aired?: string }; // first episode after the line; aired: ISO date
  source: 'wikipedia' | 'provided' | 'model-knowledge';
  saved?: boolean; // demo only: a stored profile, because the live build failed
}

export interface FeedItem {
  key: string; // stable id (URL or text hash)
  text: string; // visible text of the tile/post
}

export interface Verdict {
  key: string;
  spoiler: boolean;
  why: string;
  by: 'keyword-clear' | 'on_device' | 'in_cloud';
}

export interface EngineStatus {
  onDevice: 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'no-api';
}

export interface Stats {
  clearedLocally: number; // never needed a model: unrelated to any shield
  judgedOnDevice: number;
  judgedInCloud: number;
  cloudCalls: number;
  cloudFeedChars: number; // bytes of feed text/thumbnails that left the device (cloud fallback only)
  hidden: number;
}

export const emptyStats = (): Stats => ({
  clearedLocally: 0, judgedOnDevice: 0, judgedInCloud: 0, cloudCalls: 0, cloudFeedChars: 0, hidden: 0,
});
