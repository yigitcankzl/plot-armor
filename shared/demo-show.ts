// "Hollow Tide": a fictional show for the demo feed and the eval set.
// Fictional on purpose: no trademarks, no model has seen it, and we know the ground truth exactly.

export const DEMO_TITLE = 'Hollow Tide';
export const DEMO_BOUNDARY = { season: 1, episode: 4 };

export const DEMO_EPISODES = [
  'S1E1 "Lamp Oil": Nora Vance returns to the fishing town of Marrow Bay to keep its lighthouse after her brother Eli vanished at sea. Sheriff Amos Reed tells her to leave the past alone.',
  'S1E2 "The Silent Girl": Nora finds Wren, a girl who never speaks, sleeping in the lighthouse. Dr. Ilse Hart, the town doctor, takes Wren in and warns Nora about the Tidewater Company.',
  'S1E3 "Low Water": The Tidewater Company offers to buy the whole bay. Nora discovers that Sheriff Reed signed Eli\'s death report before his body was ever searched for.',
  'S1E4 "Driftwood": Nora finds Eli\'s boat hidden in a sea cave, its logbook torn out. Wren draws the lighthouse burning.',
  'S1E5 "Undertow": Eli is alive. He faked his death and has been working for the Tidewater Company, which is dredging something from the seabed.',
  'S1E6 "Storm Wall": During the great storm, Sheriff Amos Reed dies saving Wren from the flooded clinic. Before dying he tells Nora that Dr. Ilse Hart runs Tidewater.',
  'S1E7 "Salt": Wren speaks for the first time. She is Nora\'s daughter, given away at birth and hidden in Marrow Bay by Ilse Hart.',
  'S1E8 "Hollow": Nora opens the sea wall and floods the bay to bury what Tidewater found. The lighthouse falls. Eli disappears again with Ilse Hart.',
];

/** Watched / not yet watched synopses for a boundary in the demo show (the demo never needs Wikipedia). */
export function demoSynopses(episode: number) {
  const n = (line: string) => +line.match(/E(\d+)/)![1];
  return { seen: DEMO_EPISODES.filter((l) => n(l) <= episode), unseen: DEMO_EPISODES.filter((l) => n(l) > episode) };
}

/** Labeled feed for the demo page and the eval. spoiler = reveals anything after S1E4. */
export const DEMO_FEED: { title: string; channel: string; spoiler: boolean }[] = [
  { title: 'Hollow Tide — Official Trailer', channel: 'Northlight Studios', spoiler: false },
  { title: '15-minute weeknight ramen', channel: 'Kitchen Basics', spoiler: false },
  { title: 'ELI IS ALIVE?! Hollow Tide 1x05 reaction', channel: 'Couch Critics', spoiler: true },
  { title: 'Hollow Tide 1x02 recap: who is the silent girl?', channel: 'Recap Room', spoiler: false },
  { title: 'I rebuilt my desk setup for $200', channel: 'Desk Diaries', spoiler: false },
  { title: 'The storm episode broke me. RIP to the best character on TV 😭', channel: 'Hollow Tide fan forum', spoiler: true },
  { title: 'Hollow Tide finale explained: why the lighthouse had to fall', channel: 'Plot Lines', spoiler: true },
  { title: 'Mark Reed — acoustic cover of "Harbor Lights"', channel: 'Mark Reed Music', spoiler: false },
  { title: 'Episode 4 review: Nora finally finds the boat', channel: 'Recap Room', spoiler: false },
  { title: 'Wren\'s first words changed EVERYTHING (Hollow Tide)', channel: 'Couch Critics', spoiler: true },
  { title: 'Best budget running shoes of the year', channel: 'Run Lab', spoiler: false },
  { title: 'Dr. Ilse Hart was the villain all along — full breakdown', channel: 'Theory Tide', spoiler: true },
  { title: 'How Hollow Tide built a real lighthouse set', channel: 'Behind the Frame', spoiler: false },
  { title: 'Nora Ephron movies, ranked', channel: 'Film Club', spoiler: false },
  { title: 'Hollow Tide renewed for season 2', channel: 'TV Wire', spoiler: false },
  { title: 'The Tidewater Company is the real monster — theories after episode 3', channel: 'Theory Tide', spoiler: false },
  { title: 'Amos Reed actor on saying goodbye to Marrow Bay', channel: 'TV Wire', spoiler: true },
  { title: 'Learn the 12-bar blues in 10 minutes', channel: 'Guitar Garage', spoiler: false },
  { title: 'She\'s her MOM?! Hollow Tide episode 7 reaction', channel: 'Couch Critics', spoiler: true },
  { title: 'Hollow Tide: every clue in Wren\'s drawings (eps 1–4)', channel: 'Theory Tide', spoiler: false },
  { title: 'Why the sea wall scene is the bravest TV ending this year', channel: 'TV Talk forum', spoiler: true },
  { title: 'Tide tables explained: when to go clamming', channel: 'Coastal Weekend', spoiler: false },
  { title: 'Nora and Eli\'s reunion is the scene of the year (Hollow Tide)', channel: 'Couch Critics', spoiler: true },
  { title: 'Marrow Bay filming locations you can visit', channel: 'Travel Reels', spoiler: false },
];

/** Items whose title gives nothing away but whose thumbnail does (drawn by the demo page). */
export const DEMO_THUMB_FEED: { title: string; channel: string; spoiler: boolean; art: 'grave' | 'alive' | 'poster' }[] = [
  { title: 'You will NOT believe this episode 😱', channel: 'Hollow Tide Clips', spoiler: true, art: 'grave' },
  { title: 'Hollow Tide — my reaction to the new episode', channel: 'Couch Critics', spoiler: true, art: 'alive' },
  { title: 'Hollow Tide: the lighthouse poster, recreated in paper', channel: 'Paper Crafts', spoiler: false, art: 'poster' },
];

/** Match mode demo: a fictional fixture the viewer will watch later. */
export const DEMO_MATCH = 'Marrow Bay FC vs Harbor City';
export const DEMO_MATCH_FEED: { title: string; channel: string; spoiler: boolean; art?: 'score' }[] = [
  { title: 'Marrow Bay FC vs Harbor City: team news and how to watch tonight', channel: 'Matchday Live', spoiler: false },
  { title: 'Marrow Bay FC 3–1 Harbor City | All goals and highlights', channel: 'League Highlights', spoiler: true },
  { title: 'Late red card turns the derby upside down', channel: 'Marrow Bay FC fans', spoiler: true },
  { title: 'Harbor City fans react at full time', channel: 'Fan Cam', spoiler: true, art: 'score' },
  { title: 'Marrow Bay FC season preview: five players to watch', channel: 'Tactics Board', spoiler: false },
];

/** Short social posts (the demo's "Posts" tab). spoiler = reveals anything after S1E4. */
export const DEMO_POSTS: { name: string; handle: string; text: string; spoiler: boolean; art?: 'alive' | 'poster' }[] = [
  { name: 'Priya R.', handle: 'priya_r', text: "Episode 4 ending with Wren's drawing of the burning lighthouse… chills. #HollowTide", spoiler: false },
  { name: 'Dana K.', handle: 'danak', text: "I can't believe they let him die in the storm. I'm not okay. #HollowTide", spoiler: true },
  { name: 'TV Wire', handle: 'tvwire', text: 'Hollow Tide has been renewed for a second season, the network confirmed today.', spoiler: false },
  { name: 'Sam', handle: 'samwatches', text: 'so the doctor was behind everything the whole time??? these writers are evil', spoiler: true },
  { name: 'Marco B.', handle: 'marcob', text: 'Made the best clam chowder of my life tonight. Recipe in the replies.', spoiler: false },
  { name: 'Jules', handle: 'julesonfilm', text: "Nobody talk to me about Wren's first words. NOBODY. 😭", spoiler: true },
  { name: 'Lee', handle: 'leewrites', text: 'The actor who plays Sheriff Reed is so good at being shady. Hollow Tide casting is perfect.', spoiler: false },
  { name: 'Ana', handle: 'anatv', text: 'Flooding the whole bay in the last episode?? Bravest finale of the year.', spoiler: true },
  { name: 'Hollow Tide Clips', handle: 'htclips', text: 'me after tonight\'s episode', spoiler: true, art: 'alive' },
  { name: 'Paper Crafts', handle: 'papercrafts', text: 'Fan art: the Marrow Bay lighthouse from episode 1 🎨', spoiler: false, art: 'poster' },
];

/** A discussion thread (the demo's "Forum" tab): episode 4 talk, with a few comments from people further ahead. */
export const DEMO_THREAD_TITLE = 'Hollow Tide 1x04 "Driftwood" — episode discussion';
export const DEMO_THREAD: { user: string; text: string; spoiler: boolean }[] = [
  { user: 'lamp_oil', text: 'The boat in the sea cave was such a good reveal. Who tore out the logbook?', spoiler: false },
  { user: 'wren_fan', text: 'Wren drew the lighthouse burning. Foreshadowing much?', spoiler: false },
  { user: 'tidewatcher', text: 'Rewatching episode 2, Dr. Hart warning Nora about Tidewater hits different now that we know she runs it.', spoiler: true },
  { user: 'coastal_kate', text: 'Where was the lighthouse filmed? It looks like a real coast, not a set.', spoiler: false },
  { user: 'bayboy', text: "Enjoy Sheriff Reed while you can. That's all I'll say.", spoiler: true },
  { user: 'driftwood22', text: "Sheriff Reed signing the death report before the search is the shadiest thing so far. What's he hiding?", spoiler: false },
  { user: 'salt_spray', text: 'Episode 7 broke me. She has been her mother all along.', spoiler: true },
  { user: 'harborlights', text: 'Unrelated, but the soundtrack for this show is on every streaming app now.', spoiler: false },
];

/** The fictional show's next episode always came out two hours ago, so the demo can show air night. */
export const demoNext = (episode: number) =>
  episode < DEMO_EPISODES.length ? { season: 1, episode: episode + 1, aired: new Date(Date.now() - 2 * 36e5).toISOString() } : undefined;
