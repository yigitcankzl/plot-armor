// Demo feed page: a video-site-like grid for a fictional show and a fictional match, so judges can test without accounts.
import { DEMO_FEED, DEMO_MATCH_FEED, DEMO_THUMB_FEED } from '../../shared/demo-show';

const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

/** Drawn thumbnails (data: URLs) so the on-device model has real pictures to read. */
function art(kind: string): string {
  const c = Object.assign(document.createElement('canvas'), { width: 480, height: 270 });
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, 270);
  const text = (t: string, x: number, y: number, size: number, color = '#fff') => {
    g.font = `800 ${size}px system-ui, sans-serif`;
    g.fillStyle = color;
    g.textAlign = 'center';
    g.fillText(t, x, y);
  };
  if (kind === 'grave') {
    sky.addColorStop(0, '#2b3445'); sky.addColorStop(1, '#0f1218'); g.fillStyle = sky; g.fillRect(0, 0, 480, 270);
    g.fillStyle = '#1d2a1f'; g.fillRect(0, 210, 480, 60);
    g.fillStyle = '#9aa1ab'; g.beginPath(); g.roundRect(170, 70, 140, 160, [70, 70, 6, 6]); g.fill();
    text('R.I.P.', 240, 125, 30, '#3b3f47'); text('AMOS REED', 240, 160, 20, '#3b3f47'); text('SHERIFF', 240, 185, 15, '#3b3f47');
  } else if (kind === 'alive') {
    sky.addColorStop(0, '#5b1d1d'); sky.addColorStop(1, '#16090a'); g.fillStyle = sky; g.fillRect(0, 0, 480, 270);
    text('ELI IS ALIVE?!', 240, 150, 54, '#ffe14d');
  } else if (kind === 'poster') {
    sky.addColorStop(0, '#1d3b5b'); sky.addColorStop(1, '#0b1520'); g.fillStyle = sky; g.fillRect(0, 0, 480, 270);
    g.fillStyle = '#e8e2d0'; g.fillRect(222, 70, 36, 150); g.fillStyle = '#c0392b'; g.fillRect(222, 95, 36, 18); g.fillRect(222, 140, 36, 18);
    g.fillStyle = '#ffe9a8'; g.fillRect(216, 52, 48, 20);
    text('HOLLOW TIDE', 240, 255, 22);
  } else if (kind === 'score') {
    g.fillStyle = '#0d2b18'; g.fillRect(0, 0, 480, 270);
    g.fillStyle = '#111'; g.fillRect(70, 85, 340, 100);
    text('MARROW BAY 3 – 1 HARBOR CITY', 240, 145, 24, '#fff');
    text('FULL TIME', 240, 175, 16, '#ffd84d');
  }
  return c.toDataURL('image/png');
}

function card(v: { title: string; channel: string; art?: string }, i: number) {
  const a = document.createElement('a');
  a.href = `#video-${i}`;
  a.className = 'card';
  a.dataset.ssItem = '';
  const h = hue(v.title);
  a.innerHTML = v.art
    ? '<img class="thumb" data-ss-thumb alt="">'
    : `<div class="thumb" style="background:linear-gradient(135deg,hsl(${h} 45% 35%),hsl(${(h + 60) % 360} 50% 18%))"></div>`;
  if (v.art) a.querySelector('img')!.src = art(v.art);
  a.insertAdjacentHTML('beforeend', '<div class="meta"><h3></h3><p></p></div>');
  a.querySelector('h3')!.textContent = v.title;
  a.querySelector('p')!.textContent = `${v.channel} · ${(i * 37) % 900 + 12}K views`;
  return a;
}

// Thumbnail items are mixed into the show feed at fixed spots.
const show: { title: string; channel: string; art?: string }[] = [...DEMO_FEED];
show.splice(2, 0, DEMO_THUMB_FEED[0]);
show.splice(9, 0, DEMO_THUMB_FEED[1]);
show.splice(13, 0, DEMO_THUMB_FEED[2]);
document.getElementById('feed')!.append(...show.map(card));
document.getElementById('match')!.append(...DEMO_MATCH_FEED.map((v, i) => card(v, 100 + i)));
