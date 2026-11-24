// Demo feed page: a video-site-like grid for a fictional show and a fictional match, so judges can test without accounts.
import { DEMO_EPISODES, DEMO_FEED, DEMO_MATCH_FEED, DEMO_POSTS, DEMO_THREAD, DEMO_THREAD_TITLE, DEMO_THUMB_FEED, DEMO_TITLE } from '../../shared/demo-show';

const query = new URLSearchParams(location.search);
const embed = query.has('embed'); // inside the window on the landing page
const keywordMode = query.get('mode') === 'keyword';
if (keywordMode) document.documentElement.dataset.ssOff = ''; // keep the extension off this comparison view

const watch = Number(query.get('watch'));
const ep = DEMO_EPISODES.find((l) => l.startsWith(`S1E${watch} `));
const matchView = query.get('view') === 'match'; // Testcard's Matchday page

const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

const icon = (n: string) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const initials = (n: string) => n.replace(/[^A-Za-z ]/g, '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || n[0].toUpperCase();
// Initials, durations and counts are drawn from data-attributes with CSS, so they never become part of an item's text.
function avatar(name: string) {
  const s = document.createElement('span');
  s.className = 'av';
  s.dataset.i = initials(name);
  s.style.background = `hsl(${hue(name)} 42% 42%)`;
  return s;
}

/** Thumbnails that carry the spoiler in the picture: a CC0 photo with drawn text, as data: URLs the engine can read. */
const photo = (n: string) => new Promise<HTMLImageElement>((ok, no) => {
  const im = new Image();
  im.onload = () => ok(im);
  im.onerror = no;
  im.src = `img/demo/${n}.webp`;
});
async function drawArt(kind: string, bg: string, words: string[] = []): Promise<string> {
  const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
  const g = c.getContext('2d')!;
  g.drawImage(await photo(bg), 0, 0, 640, 360);
  const text = (t: string, x: number, y: number, size: number, color = '#fff', stroke = '') => {
    g.font = `800 ${size}px Inter, system-ui, sans-serif`;
    g.textAlign = 'center';
    if (stroke) { g.lineWidth = size / 5; g.lineJoin = 'round'; g.strokeStyle = stroke; g.strokeText(t, x, y); }
    g.fillStyle = color;
    g.fillText(t, x, y);
  };
  if (kind === 'grave') {
    g.fillStyle = 'rgba(10,14,20,.35)'; g.fillRect(0, 0, 640, 360);
    g.fillStyle = '#23302a'; g.beginPath(); g.ellipse(320, 372, 420, 80, 0, 0, 7); g.fill();
    const st = g.createLinearGradient(230, 0, 410, 0);
    st.addColorStop(0, '#b9bec6'); st.addColorStop(1, '#8c929b');
    g.fillStyle = st; g.beginPath(); g.roundRect(225, 76, 190, 246, [95, 95, 6, 6]); g.fill();
    text('R.I.P.', 320, 160, 40, '#343941'); text('AMOS REED', 320, 208, 28, '#343941'); text('SHERIFF', 320, 242, 20, '#343941');
  } else if (kind === 'alive') {
    text('ELI IS', 320, 168, 104, '#ffe14d', '#000'); text('ALIVE?!', 320, 282, 104, '#ffe14d', '#000');
  } else if (kind === 'words') { // a loud reaction thumbnail that says what the title says
    const size = Math.min(104, 920 / Math.max(...words.map((w) => w.length)));
    words.forEach((w, i) => text(w, 320, 196 + size * .36 + (i - (words.length - 1) / 2) * size * 1.08, size, i % 2 ? '#fff' : '#ffe14d', '#000'));
  } else if (kind === 'poster') {
    text('HOLLOW TIDE', 320, 330, 44, '#fff', 'rgba(0,0,0,.45)');
  } else if (kind === 'score') {
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, 0, 640, 360);
    g.fillStyle = '#0d1410'; g.beginPath(); g.roundRect(70, 96, 500, 168, 14); g.fill();
    text('MARROW BAY   3 – 1   HARBOR CITY', 320, 180, 29); text('FULL TIME', 320, 226, 24, '#ffd84d');
  }
  return c.toDataURL('image/jpeg', 0.88);
}
const ART: Record<string, string> = Object.fromEntries(await Promise.all(
  Object.entries({ grave: 'fog', alive: 'alive', poster: 'poster', score: 'crowd' }).map(async ([k, bg]) => [k, await drawArt(k, bg)]),
)); // ready before any card exists: the extension reads img.src when it first sees a card

// Plain photo thumbnails carry no data-ss-thumb: nothing in them can spoil, so they need no image check.
// Nor do these: the words on them only repeat the title, which is checked.
const LOUD: [string, string, string[]][] = [
  ['ELI IS ALIVE', 'wave', ['ELI IS', 'ALIVE?!']], ['The storm episode', 'storm', ['HE DIED']], ["Wren's first words", 'words', ['SHE', 'SPEAKS']],
  ['Dr. Ilse Hart', 'corridor', ['IT WAS', 'HER']], ["She's her MOM", 'mom', ['HER MOM?!']], ['Hollow Tide finale', 'finale', ['IT FALLS']],
  ['Marrow Bay FC 3–1', 'lights', ['3 – 1']], ['Late red card', 'goal', ['RED', 'CARD']],
];
const LOUD_ART: Record<string, string> = Object.fromEntries(await Promise.all(LOUD.map(async ([t, bg, w]) => [t, await drawArt('words', bg, w)])));
const PHOTOS: [string, string][] = [
  ['Hollow Tide — Official', 'trailer'], ['15-minute', 'ramen'], ['ELI IS ALIVE', 'wave'], ['Hollow Tide 1x02', 'recap2'], ['I rebuilt my desk', 'desk'],
  ['The storm episode', 'storm'], ['Hollow Tide finale', 'finale'], ['Mark Reed', 'cover'], ['Episode 4 review', 'boat'], ["Wren's first words", 'words'],
  ['Best budget running', 'run'], ['Dr. Ilse Hart', 'corridor'], ['How Hollow Tide built', 'set'], ['Nora Ephron', 'cinema'], ['Hollow Tide renewed', 'renewed'],
  ['The Tidewater Company', 'harbor'], ['Amos Reed actor', 'mic'], ['Learn the 12-bar', 'blues'], ["She's her MOM", 'mom'], ['Hollow Tide: every clue', 'clues'],
  ['Why the sea wall', 'wave'], ['Tide tables', 'shell'], ["Nora and Eli's reunion", 'reunion'], ['Marrow Bay filming', 'village'],
  ['Marrow Bay FC vs Harbor City: team', 'stadium'], ['Marrow Bay FC 3–1', 'lights'], ['Late red card', 'goal'], ['Marrow Bay FC season', 'seats'],
];

function card(v: { title: string; channel: string; art?: string }, i: number) {
  const a = document.createElement('a');
  a.href = `#video-${i}`;
  a.className = 'card';
  a.dataset.ssItem = '';
  a.innerHTML = `<span class="thumb"><img alt="" ${v.art ? 'data-ss-thumb' : 'loading="lazy"'}></span><div class="meta"><div><h3></h3><p></p></div></div>`;
  a.querySelector<HTMLElement>('.thumb')!.dataset.d = `${(i * 7) % 24 + 3}:${String((i * 23) % 60).padStart(2, '0')}`;
  const loud = LOUD.find(([k]) => v.title.startsWith(k));
  a.querySelector('img')!.src = v.art ? ART[v.art] : loud ? LOUD_ART[loud[0]] : `img/demo/${PHOTOS.find(([k]) => v.title.startsWith(k))?.[1] ?? 'misc'}.webp`;
  a.querySelector('.meta')!.prepend(avatar(v.channel));
  a.querySelector('h3')!.textContent = v.title;
  const days = (i * 5) % 6 + 1;
  a.querySelector('p')!.textContent = v.channel === 'You' ? 'You · just now' : `${v.channel} · ${(i * 37) % 900 + 12}K views · ${days} ${days === 1 ? 'day' : 'days'} ago`;
  return a;
}

// Thumbnail items are mixed into the show feed at fixed spots.
const show: { title: string; channel: string; art?: string }[] = [...DEMO_FEED];
show.splice(2, 0, DEMO_THUMB_FEED[0]);
show.splice(9, 0, DEMO_THUMB_FEED[1]);
show.splice(13, 0, DEMO_THUMB_FEED[2]);
// The first screen should look like the feed people run into: half of it spoils, half of it is fine.
const FIRST = ['Hollow Tide — Official', 'ELI IS ALIVE', 'You will NOT', 'Hollow Tide 1x02', '15-minute', 'The storm episode', "Wren's first words", 'Episode 4 review', 'Nora Ephron'];
const rank = (t: string) => { const i = FIRST.findIndex((f) => t.startsWith(f)); return i < 0 ? FIRST.length : i; };
show.sort((a, b) => rank(a.title) - rank(b.title));
if (!matchView) document.getElementById('feed')!.append(...show.map(card));
// In the landing page window the match has its own page: one show at a time on the first screen.
if (matchView || !embed) document.getElementById('match')!.append(...DEMO_MATCH_FEED.filter((v) => !embed || !v.art).map((v, i) => card(v, 100 + i)));

// Posts: short social posts. Forum: one episode-discussion thread. Rendered on first open, so the
// extension sees them arrive (it skips items while they are invisible).
const count = (n: string, v: number) => `<span data-n="${v}">${icon(n)}</span>`;
function tweet(p: { name: string; handle: string; text: string; art?: string }, i: number) {
  const a = document.createElement('a');
  a.href = `#post-${i}`;
  a.className = 'tweet';
  a.dataset.ssItem = '';
  a.innerHTML = `<div><div class="who"><b></b> <span></span></div><div class="text"></div>${p.art ? '<img data-ss-thumb alt="">' : ''}<div class="acts">${count('message-circle', (i * 7) % 40 + 2)}${count('repeat', (i * 13) % 90 + 5)}${count('heart', (i * 31) % 900 + 20)}${count('chart-bar', (i * 211) % 9000 + 800)}</div></div>`;
  a.prepend(avatar(p.name));
  a.querySelector('.who b')!.textContent = p.name;
  a.querySelector('.who span')!.textContent = `@${p.handle} · ${p.handle === 'you' ? 'now' : `${(i % 9) + 1}h`}`;
  a.querySelector('.text')!.textContent = p.text;
  if (p.art) a.querySelector('img')!.src = ART[p.art];
  return a;
}
function comment(c: { user: string; text: string }, i: number) {
  const d = document.createElement('div');
  d.className = 'comment';
  d.dataset.ssItem = '';
  // Forum rows: user column and post body; counts and times are CSS text, not item text.
  d.innerHTML = `<div class="user" data-n="${(i * 137) % 2900 + 40} posts"><b></b></div><div class="body" data-when="#${i % 100 + 1}, ${c.user === 'you' ? 'just now' : `${(i % 5) + 2} hours ago`}"><p></p></div>`;
  d.querySelector('.user')!.prepend(avatar(c.user));
  d.querySelector('b')!.textContent = c.user === 'you' ? 'you · now' : c.user;
  d.querySelector('p')!.textContent = c.text;
  return d;
}
// Three sites: page heading, intro, document title, and what the post box says.
const SITES: Record<string, { h1: string; lede: string; title: string; box: [string, string] }> = {
  videos: { h1: 'For you', lede: 'Videos about a made-up show and a few other things. Anything past your spoiler line is hidden.', title: 'Testcard', box: ['Write your own video title about Hollow Tide, or anything', 'Post'] },
  // Like a hashtag page or a fan forum: the page itself is about the show.
  posts: { h1: '#HollowTide', lede: 'Some of these never name the show, and spoil it anyway.', title: '#HollowTide on Murmur', box: ['Say something about the show', 'Murmur it'] },
  forum: { h1: 'Hollow Tide fan forum', lede: 'An episode 4 thread. Some of the people in it have seen more.', title: 'Hollow Tide fan forum, Longtable', box: ['Write a reply', 'Reply'] },
};
const rendered = new Set<string>(['videos']);
function openTab(tab: string) {
  const site = SITES[tab];
  if (!site) return;
  document.documentElement.dataset.site = tab;
  for (const b of document.querySelectorAll<HTMLElement>('.tabs button')) b.classList.toggle('on', b.dataset.tab === tab);
  for (const t of ['videos', 'posts', 'forum']) document.getElementById(t)!.hidden = t !== tab;
  document.getElementById('player')!.hidden = tab !== 'videos' || !ep;
  for (const e of document.querySelectorAll<HTMLElement>('main > h1, #lede')) e.hidden = tab === 'videos' && matchView;
  document.querySelector('h1')!.textContent = tab === 'videos' && ep ? 'Up next' : site.h1;
  document.getElementById('lede')!.textContent = site.lede;
  document.title = `${site.title} — Plot Armor demo`;
  const form = document.getElementById('post')!;
  document.querySelector(`.slot[data-for="${tab}"]`)!.append(form);
  (form.querySelector('input') as HTMLInputElement).placeholder = site.box[0];
  form.querySelector('span')!.textContent = site.box[1];
  scrollTo(0, 0);
  if (rendered.has(tab)) return;
  rendered.add(tab);
  if (tab === 'posts') document.getElementById('posts')!.append(...DEMO_POSTS.map(tweet));
  if (tab === 'forum') {
    const th = document.createElement('div');
    th.className = 'thread';
    th.innerHTML = '<h2></h2><p>Episode discussion, pinned by the moderators</p>';
    th.querySelector('h2')!.textContent = DEMO_THREAD_TITLE;
    document.getElementById('forum')!.append(th, ...DEMO_THREAD.map(comment));
  }
  if (keywordMode) keywordHide();
}
for (const b of document.querySelectorAll<HTMLElement>('.tabs button')) b.onclick = () => openTab(b.dataset.tab!);

// "Write your own post": typed live, so anyone can check the judgement isn't scripted. Lands in the open tab.
document.getElementById('post')!.addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('post-text') as HTMLInputElement;
  const text = input.value.trim();
  if (!text) return;
  const tab = document.querySelector<HTMLElement>('.tabs button.on')?.dataset.tab ?? 'videos';
  const n = Date.now() % 1000;
  if (tab === 'posts') document.getElementById('posts')!.prepend(tweet({ name: 'You', handle: 'you', text }, n));
  else if (tab === 'forum') document.getElementById('forum')!.append(comment({ user: 'you', text }, n));
  else document.getElementById('feed')!.prepend(card({ title: text, channel: 'You' }, n));
  if (keywordMode) keywordHide();
  input.value = '';
});

// ?mode=keyword: what a typical keyword blocker does to the same feed (for side-by-side comparison).
// The extension stays out of this page (html[data-ss-off]).
const keywords = [DEMO_TITLE, 'Nora', 'Eli', 'Wren', 'Marrow Bay'].map((k) => k.toLowerCase());
function keywordHide() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-ss-item]')) {
    if (keywords.some((k) => el.textContent!.toLowerCase().includes(k))) el.classList.add('kw-hidden');
  }
}
if (keywordMode) {
  const note = document.getElementById('mode-note')!;
  note.hidden = false;
  note.textContent = `Keyword blocker mode: hides anything containing ${keywords.map((k) => `"${k}"`).join(', ')}.`;
  keywordHide();
}

// ?watch=5: a "player" for one episode of the demo show, with the feed underneath as "up next".
// ?tab=posts / ?tab=forum opens that tab.
for (const a of document.querySelectorAll<HTMLAnchorElement>('.side > a')) a.classList.toggle('on', a.search === (matchView ? '?view=match' : ''));
if (ep) document.getElementById('now')!.textContent = `${DEMO_TITLE} S1E${watch} · ${ep.match(/"(.+?)"/)![1]}`;
openTab(query.get('tab') ?? 'videos');

if (embed) {
  if (!matchView) document.querySelector('.matchday')?.remove();
  document.documentElement.classList.add('embed');
  const live = query.get('mode') ? null : await import('./live');
  // Stay inside the window: keep the mode and episode when a link reloads the page, ignore dead card links.
  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href]');
    if (!a || e.defaultPrevented) return;
    e.preventDefault();
    const to = new URL(a.href);
    if (a.getAttribute('href')!.startsWith('#') || !to.pathname.endsWith('demo.html')) return;
    to.searchParams.set('embed', '1');
    if (live) to.searchParams.set('ep', String(live.currentEpisode()));
    for (const k of ['live', 'panel']) if (query.has(k)) to.searchParams.set(k, '1');
    else if (query.get('mode')) to.searchParams.set('mode', query.get('mode')!);
    location.replace(to);
  });
  addEventListener('message', (e) => {
    if (e.origin !== location.origin) return;
    if (e.data?.pa === 'episode') live?.setEpisode(e.data.value);
    if (e.data?.pa === 'tab') openTab(e.data.value);
  });
  // ponytail: polled state for the caption outside; an observer would be more code for the same two numbers
  setInterval(() => {
    const items = [...document.querySelectorAll<HTMLElement>('[data-ss-item]')].filter((el) => el.offsetParent);
    parent.postMessage({ pa: 'state', tab: document.documentElement.dataset.site, episode: live?.currentEpisode(), total: items.length, pending: items.filter((el) => el.dataset.ss === 'pending').length, hidden: items.filter((el) => el.dataset.ss === 'spoiler' || el.classList.contains('kw-hidden')).length }, location.origin);
  }, 400);
}

