// Plays the try-it window by itself: a drawn cursor presses the real controls. Stops for good when a person
// clicks or types in it, pauses off screen, and never starts with reduced motion. Makes no model calls.
(() => {
  const win = document.getElementById('win'), frame = document.querySelector('.window'), btn = document.getElementById('tour'), ctl = document.querySelector('.ctl'), ext = document.getElementById('ext');
  const cur = Object.assign(document.createElement('div'), { className: 'cursor', hidden: true });
  cur.setAttribute('aria-hidden', 'true');
  cur.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M4 2l15 11.2-7 .9 4 7-3 1.6-3.9-7L4 20z" fill="#191a17" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.querySelector('.stage').append(cur);
  let run = 0, visible = false;
  const doc = () => win.contentDocument;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  class Stop extends Error {}

  async function play() {
    const me = ++run;
    const wait = async (ms) => {
      await sleep(ms);
      while (me === run && (!visible || document.hidden)) await sleep(300);
      if (me !== run) throw new Stop();
    };
    const until = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; ) { let v; try { v = f(); } catch {} if (v) return v; await wait(120); } return null; };
    const settled = () => until(() => { const e = [...doc().querySelectorAll('[data-ss-item]')].filter((x) => x.offsetParent); return doc().readyState === 'complete' && e.length > 5 && e.every((x) => x.dataset.ss !== 'pending'); });
    async function move(el, inFrame) {
      const r = el.getBoundingClientRect(), f = inFrame ? win.getBoundingClientRect() : { left: 0, top: 0 }, s = document.querySelector('.stage').getBoundingClientRect();
      cur.style.transform = `translate(${f.left + r.left - s.left + Math.min(r.width * .6, r.width - 8)}px, ${f.top + r.top - s.top + r.height * .6}px)`;
      await wait(850);
    }
    async function press(el, inFrame = true) {
      if (!el) return;
      await move(el, inFrame);
      cur.classList.add('down');
      await wait(140);
      el.click();
      await wait(160);
      cur.classList.remove('down');
    }
    const ask = () => doc().querySelector('plot-armor-ask')?.shadowRoot?.querySelector('.y');
    const card = (t) => [...doc().querySelectorAll('#feed [data-ss-item]')].find((e) => e.querySelector('h3').textContent.startsWith(t));
    const scrollTo = async (el, ms = 1100) => { const w = win.contentWindow; w.scrollTo({ top: el ? el.getBoundingClientRect().top + w.scrollY - 120 : 0, behavior: 'smooth' }); await wait(ms); };
    const site = (n) => document.querySelector(`.btabs [data-site="${n}"]`);
    const mode = (m) => ctl.querySelector(`[data-mode="${m}"]`);

    cur.hidden = false;
    btn.textContent = 'Playing, click to take over';
    try {
      for (;;) {
        await press(ctl.querySelector('.eps button:nth-of-type(4)'), false);
        await press(site('videos'), false);
        await press(mode('off'), false); await settled(); await wait(1600);        // everything spoiled
        await press(mode(''), false); await settled(); await wait(1700);           // covered
        const hidden = doc().querySelector('#feed [data-ss="spoiler"] .pa-show');
        if (hidden) { await move(hidden, true); await wait(900); }
        await press(ext, false); await wait(2600); await press(ext, false);        // the popup behind the toolbar icon
        const input = doc().getElementById('post-text');                           // type a spoiler with no names in it
        await move(input, true);
        for (const ch of "guess who isn't dead after all 👀 #HollowTide") { input.value += ch; await wait(38); }
        await press(doc().querySelector('#post button'));
        await settled(); await wait(1900);
        await press(doc().getElementById('play-link'));                            // start the next episode
        await until(ask, 9000); await wait(1300);
        await press(ask()); await wait(1500); await settled();
        const eli = card('ELI IS ALIVE');
        if (eli) { await scrollTo(eli); await move(eli, true); await wait(1500); } // episode 5 opened up
        await scrollTo(null, 700);
        await press(site('posts'), false); await settled(); await wait(900);
        await scrollTo(doc().querySelectorAll('.tweet')[3]); await wait(1500); await scrollTo(null, 700);
        await press(site('forum'), false); await settled(); await wait(1800);
        await press(site('videos'), false);
        await press(mode('keyword'), false); await settled(); await wait(2400);    // the old way
        await press(mode(''), false); await settled(); await wait(600);
      }
    } catch (e) {
      if (!(e instanceof Stop)) console.warn('tour', e);
    }
    if (me === run || run === 0) stop();
  }
  function stop() {
    run++;
    cur.hidden = true;
    btn.textContent = 'Play the demo';
  }
  const human = (e) => { if (e.isTrusted && !cur.hidden && e.target !== btn) stop(); };
  const watch = () => { for (const t of ['pointerdown', 'keydown']) { try { win.contentDocument.addEventListener(t, human, true); } catch {} } };
  win.addEventListener('load', watch);
  watch();
  for (const t of ['pointerdown', 'keydown']) for (const el of [ctl, ext, document.querySelector('.btabs')]) el.addEventListener(t, human, true);
  btn.onclick = () => (cur.hidden ? play() : stop());
  let auto = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  new IntersectionObserver(([en]) => {
    visible = en.isIntersecting;
    if (visible && auto) { auto = false; setTimeout(play, 1200); }
  }, { threshold: 0.35 }).observe(frame);
})();
