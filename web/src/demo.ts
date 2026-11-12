// Demo feed page: a video-site-like grid for the fictional show, so judges can test without accounts.
import { DEMO_FEED } from '../../shared/demo-show';

const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const grid = document.getElementById('feed')!;

for (const [i, v] of DEMO_FEED.entries()) {
  const card = document.createElement('a');
  card.href = `#video-${i}`;
  card.className = 'card';
  card.dataset.ssItem = '';
  const h = hue(v.title);
  card.innerHTML = `<div class="thumb" style="background:linear-gradient(135deg,hsl(${h} 45% 35%),hsl(${(h + 60) % 360} 50% 18%))"></div>
    <div class="meta"><h3></h3><p></p></div>`;
  card.querySelector('h3')!.textContent = v.title;
  card.querySelector('p')!.textContent = `${v.channel} · ${(i * 37) % 900 + 12}K views`;
  grid.append(card);
}
