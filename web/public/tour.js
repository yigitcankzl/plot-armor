// Plays the try-it window like an episode: a drawn cursor presses the real controls, the camera moves in, a subtitle line
// says what is happening, and a scrubber lists the scenes. Stops for good when a person clicks or types in the window,
// pauses off screen, never starts by itself with reduced motion. Makes no model calls (unless the page runs with ?live).
// Uses go(), mode, site, episode, pop and closePop() from index.html.
(() => {
  const $ = (s) => document.querySelector(s);
  const frame = $('.window'), view = $('.view'), cam = $('.cam'), stage = $('.stage'), btn = $('#tour'), ctl = $('.ctl'), cap = $('#cap'), scenesBox = $('.scenes'), end = $('#end');
  const cur = Object.assign(document.createElement('div'), { className: 'cursor', hidden: true });
  cur.setAttribute('aria-hidden', 'true');
  cur.innerHTML = '<svg viewBox="0 0 24 24" width="30" height="30"><path d="M4 2l15 11.2-7 .9 4 7-3 1.6-3.9-7L4 20z" fill="#191a17" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  stage.append(cur);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let run = 0, visible = false, shot = { s: 1, x: 0, y: 0 };
  const doc = () => win.contentDocument;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  class Stop extends Error {}
  let me = 0;

  // ---- tools
  const wait = async (ms) => {
    const id = me;
    await sleep(ms);
    while (id === run && (!visible || document.hidden)) await sleep(300);
    if (id !== run) throw new Stop();
  };
  const until = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; ) { let v; try { v = f(); } catch {} if (v) return v; await wait(100); } return null; };
  const posts = () => [...doc().querySelectorAll('[data-ss-item]')].filter((x) => x.offsetParent);
  const settled = () => until(() => doc().readyState === 'complete' && posts().length > 2 && posts().every((x) => mode ? true : x.dataset.ss && x.dataset.ss !== 'pending'), pageArgs.has('live') ? 120000 : 8000);
  const say = (t) => { cap.textContent = t; };
  const card = (t) => [...doc().querySelectorAll('.card, .tweet, .comment')].find((e) => e.querySelector('h3, .text, .body p')?.textContent.startsWith(t));
  const site$ = (n) => $(`.btabs [data-site="${n}"]`);
  const mode$ = (m) => ctl.querySelector(`[data-mode="${m}"]`);
  const store = (o) => win.contentWindow.paApi?.storage.local.set(o);

  // ---- camera: an element's box inside the window, in unzoomed pixels
  const boxOf = (el) => {
    const r = el.getBoundingClientRect();
    if (el.ownerDocument === doc()) return r;
    return { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight }; // the popup
  };
  function zoom(el, s = 1.6) {
    if (!el || view.clientWidth < 700 || calm) shot = { s: 1, x: 0, y: 0 };
    else {
      const b = boxOf(el), w = view.clientWidth, h = view.clientHeight;
      const at = (c, size) => Math.min(0, Math.max(size - size * s, size / 2 - c * s));
      shot = { s, x: at(b.left + b.width / 2, w), y: at(b.top + b.height / 2, h) };
    }
    cam.style.transform = shot.s === 1 ? '' : `translate(${shot.x}px, ${shot.y}px) scale(${shot.s})`;
  }
  async function shoot(el, s, ms = 1000) { zoom(el, s); await wait(ms); }

  // ---- cursor
  async function move(el, dx = .6, dy = .6) {
    const st = stage.getBoundingClientRect();
    let x, y;
    if (el.ownerDocument === document && el !== pop) {
      const r = el.getBoundingClientRect();
      [x, y] = [r.left + Math.min(r.width * dx, r.width - 8), r.top + r.height * dy];
    } else {
      const v = view.getBoundingClientRect(), b = boxOf(el);
      [x, y] = [v.left + shot.x + shot.s * (b.left + b.width * dx), v.top + shot.y + shot.s * (b.top + b.height * dy)];
    }
    cur.style.transform = `translate(${x - st.left}px, ${y - st.top}px)`;
    await wait(850);
  }
  async function press(el) {
    if (!el) return;
    await move(el);
    cur.classList.add('down');
    await wait(140);
    el.click();
    await wait(160);
    cur.classList.remove('down');
  }
  const scrollTo = async (el, ms = 1000) => { const w = win.contentWindow; w.scrollTo({ top: el ? el.getBoundingClientRect().top + w.scrollY - 130 : 0, behavior: calm ? 'auto' : 'smooth' }); await wait(ms); };
  /** Puts the window in a known state, so every scene can start on its own. */
  async function set(m, ep, where = 'videos', query = '') {
    zoom(null);
    closePop();
    if (episode !== ep || mode !== m || site !== where || win.contentWindow.location.search.match(/watch=|view=/) || query || posts().some((e) => /you · /i.test(e.textContent) || e.dataset.ss === 'revealed')) {
      episode = ep;
      site = where;
      const old = doc();
      go(m, query);
      await until(() => doc() !== old && doc().readyState === 'complete');
    } else win.contentWindow.scrollTo(0, 0);
    await settled();
  }

  // ---- scenes: [name on the scrubber, roughly how long, script]
  const SCENES = [
    ['Your feed', 10, async () => {
      say("You've watched Hollow Tide up to episode 4.");
      await set('off', 4);
      store({ shelf: [] }); // a fresh start for "Safe to read now"

      await wait(2400);
      say('Your feed has finished the season.');
      await shoot(card('ELI IS ALIVE'), 1.75);
      await wait(1900);
      say('Sometimes the thumbnail alone is enough.');
      await shoot(card('You will NOT'), 1.75);
      await wait(2100);
    }],
    ['Keyword blocker', 13, async () => {
      if (mode !== 'off' || site !== 'videos') await set('off', 4);
      zoom(null);
      say('A keyword blocker hides every post with a name in it.');
      await press(mode$('keyword'));
      await settled();
      await wait(1500);
      say("That takes the recap of an episode you've already seen.");
      await scrollTo(card('Hollow Tide 1x02'), 700);
      await shoot(card('Hollow Tide 1x02'), 1.6);
      await wait(2200);
      zoom(null);
      await press(site$('posts'));
      await settled();
      const missed = card('so the doctor');
      await scrollTo(missed, 800);
      say('And this one names nobody, so the spoiler stays.');
      await shoot(missed, 1.6);
      await wait(2700);
    }],
    ['Plot Armor', 13, async () => {
      if (mode !== 'keyword' || site !== 'posts') await set('keyword', 4, 'posts');
      zoom(null);
      say('Plot Armor reads what each post means, and knows where you are.');
      await press(mode$(''));
      await settled();
      const missed = card('so the doctor');
      await scrollTo(missed, 800);
      say('The one that names nobody is covered.');
      await shoot(missed, 1.6);
      await wait(2200);
      zoom(null);
      await press(site$('videos'));
      await settled();
      say('Episode 2 is old news to you. It stays.');
      await scrollTo(card('Hollow Tide 1x02'), 700);
      await shoot(card('Hollow Tide 1x02'), 1.6);
      await wait(2000);
      say('Episode 5 is still ahead of you. It waits.');
      await scrollTo(null, 700);
      await shoot(card('ELI IS ALIVE'), 1.6);
      await wait(2200);
    }],
    ['Where it decides', 16, async () => {
      say('Who read those posts? Turn on the labels.');
      await set('', 4);
      store({ showPanel: true, labels: true });
      await until(() => doc().querySelector('.pa-by'), 4000);
      await wait(1900);
      const chips = posts().map((e) => e.querySelector(':scope > .pa-by')).filter(Boolean);
      const free = chips.filter((c) => c.classList.contains('pa-by-none')).length;
      const first = doc().querySelector('.pa-by-none');
      say(`${free} of ${posts().length} needed no AI. Names and episode numbers settle them on your computer.`);
      if (first) await shoot(first.parentElement, 1.7);
      await wait(3000);
      const dev = doc().querySelector('.pa-by-dev') ?? doc().querySelector('.pa-by-cloud');
      // Say what this run really did: the sample verdicts may come from a cloud-only recording.
      const local = dev?.classList.contains('pa-by-dev');
      say(local ? 'The model inside Chrome reads the rest.' : 'In this recorded run, Gemini in the cloud read the rest.');
      if (dev) { await scrollTo(dev.parentElement, 700); await shoot(dev.parentElement, 1.7); }
      await wait(2000);
      say(local ? 'Not sure? The cloud gets that one post, if you allow it.' : "With Chrome's own model, only posts it isn't sure about go there, if you allow it.");
      const asked = local && doc().querySelector('.pa-by-cloud');
      if (asked) { await scrollTo(asked.parentElement, 700); await shoot(asked.parentElement, 1.7); }
      await wait(2800);
      if (asked) { zoom(null); await scrollTo(null, 600); }
      zoom(null);
      await press(ext);
      await until(() => pop?.contentDocument?.getElementById('shields')?.children.length, 4000);
      say('The shield keeps count of what was checked where, and how much left your computer.');
      if (pop) await shoot(pop, Math.max(1, Math.min(1.45, view.clientHeight / (pop.offsetHeight + 14))));
      await wait(3300);
      zoom(null);
      closePop();
      store({ showPanel: false, labels: false });
      await wait(500);
    }],
    ['No names', 13, async () => {
      say('Now try one that names nobody.');
      await set('', 4);
      const input = doc().getElementById('post-text');
      await move(input);
      await shoot(input, 1.5, 800);
      for (const ch of "guess who isn't dead after all 👀 #HollowTide") { input.value += ch; await wait(34); }
      await wait(700);
      await press(doc().querySelector('#post button'));
      await until(() => posts()[0].dataset.ss === 'spoiler', pageArgs.has('live') ? 60000 : 8000);
      say('It knows the story, so it knows who that is.');
      await shoot(posts()[0], 1.6);
      await wait(2300);
      zoom(null);
      await press(site$('posts'));
      await settled();
      say('It works on short posts.');
      await scrollTo(doc().querySelectorAll('.tweet')[2], 1500);
      await press(site$('forum'));
      await settled();
      say('And in the middle of a forum thread.');
      await scrollTo(doc().querySelectorAll('.comment')[1], 1900);
    }],
    ['Next episode', 13, async () => {
      say('Time for episode 5.');
      await set('', 4);
      await wait(900);
      await press(doc().getElementById('play-link'));
      const yes = await until(() => doc().querySelector('plot-armor-ask')?.shadowRoot?.querySelector('.y'), 9000);
      say("It notices what you're watching, and asks.");
      if (yes) await shoot(yes, 1.6);
      await wait(1900);
      await press(yes);
      await wait(900);
      zoom(null);
      await until(() => episode === 5, 9000);
      await settled();
      const eli = card('ELI IS ALIVE');
      say('Episode 5 opens up. Later ones stay covered.');
      if (eli) { await scrollTo(eli); await shoot(eli, 1.6); }
      await wait(2400);
      zoom(null);
      await press(ext);
      const shelf = await until(() => { const el = pop?.contentDocument?.getElementById('shelf'); return el && !el.hidden && el; }, 4000);
      say(shelf ? 'And the posts it hid this week are kept for you. Now they are safe to read.' : 'Posts it hid this week wait in the extension until they are safe to read.');
      if (pop) await shoot(pop, Math.max(1, Math.min(1.45, view.clientHeight / (pop.offsetHeight + 14))));
      await wait(3200);
      zoom(null);
      closePop();
    }],
    ['Air night', 11, async () => {
      say('Episode 6 came out two hours ago, and you can only watch it tomorrow.');
      await set('', 5, 'videos', '&fresh=1');
      const yes = await until(() => doc().querySelector('plot-armor-ask')?.shadowRoot?.querySelector('.y'), 6000);
      if (yes) await shoot(yes, 1.6);
      await wait(2200);
      say('One tap: for 48 hours, everything that names the show waits. No AI needed.');
      await press(yes);
      zoom(null);
      await until(() => card('How Hollow Tide built')?.dataset.ss === 'spoiler', 5000);
      const quiet = card('How Hollow Tide built');
      if (quiet) { await scrollTo(quiet, 700); await shoot(quiet, 1.6); }
      await wait(2400);
      zoom(null);
      say("Episodes you've already seen still pass.");
      const seen = card('Hollow Tide 1x02');
      if (seen) { await scrollTo(seen, 700); await shoot(seen, 1.6); }
      await wait(2200);
    }],
    ['Match night', 9, async () => {
      say('Saving the match for later?');
      await set('', 4);
      await wait(900);
      await press([...doc().querySelectorAll('.side a')].find((a) => a.textContent.trim() === 'Matchday'));
      await until(() => card('Marrow Bay FC 3–1'), 8000);
      await settled();
      say('Scores, goals and red cards stay covered.');
      await shoot(card('Marrow Bay FC 3–1'), 1.6);
      await wait(2200);
      say('Team news and how to watch stay open.');
      await shoot(card('Marrow Bay FC vs'), 1.6);
      await wait(2200);
    }],
  ];
  const marks = SCENES.map(([name], i) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: name, title: name });
    b.onclick = () => play(i);
    scenesBox.append(b);
    return b;
  });
  function paint(i, p) {
    marks.forEach((b, j) => { b.style.setProperty('--p', j < i ? 1 : j === i ? p : 0); b.setAttribute('aria-current', String(j === i)); });
  }

  async function play(from = 0) {
    me = ++run;
    const id = me;
    frame.classList.add('playing');
    btn.setAttribute('aria-label', 'Pause the demo');
    end.hidden = true;
    cur.hidden = false;
    let ticker;
    try {
      for (let i = from; i < SCENES.length; i++) {
        const [, secs, script] = SCENES[i];
        let t = 0;
        clearInterval(ticker);
        ticker = setInterval(() => { if (id !== run) return clearInterval(ticker); if (visible && !document.hidden) t += .2; paint(i, Math.min(.96, t / secs)); }, 200);
        paint(i, 0);
        await script();
      }
      clearInterval(ticker);
      zoom(null);
      stop();
      paint(SCENES.length, 1);
      end.hidden = false;
    } catch (e) {
      clearInterval(ticker);
      if (!(e instanceof Stop)) { console.warn('tour', e); if (id === run) stop(); }
    }
  }
  function stop() {
    run++;
    zoom(null);
    cur.hidden = true;
    frame.classList.remove('playing');
    btn.setAttribute('aria-label', 'Play the demo');
    if (!end.hidden) end.hidden = true;
    try { store({ showPanel: false, labels: false }); } catch {}
  }
  const playing = () => frame.classList.contains('playing');
  const human = (e) => { if (e.isTrusted && playing()) stop(); };
  const watch = () => { for (const t of ['pointerdown', 'keydown']) { try { doc().addEventListener(t, human, true); } catch {} } };
  win.addEventListener('load', watch);
  watch();
  for (const t of ['pointerdown', 'keydown']) for (const el of [ctl, ext, $('.btabs')]) el.addEventListener(t, human, true);
  btn.onclick = () => {
    if (playing()) return stop();
    const i = marks.findIndex((b) => b.getAttribute('aria-current') === 'true');
    play(Math.max(0, i));
  };
  $('#takeover').onclick = () => { end.hidden = true; go('', ''); };
  let auto = !calm && !pageArgs.has('present');
  new IntersectionObserver(([en]) => {
    visible = en.isIntersecting;
    if (visible && auto) { auto = false; setTimeout(() => playing() || play(), 1200); }
  }, { threshold: 0.35 }).observe(frame);
})();
