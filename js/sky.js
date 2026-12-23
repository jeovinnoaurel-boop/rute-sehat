// Pemandangan yang sekaligus grafik: warna langit = jam, tinggi bukit = skor.

// [jam, langit atas, langit di belakang teks, cakrawala, bukit jauh, bukit skor]
// Dua warna pertama dijaga cukup gelap agar teks putih selalu terbaca.
export const SKY = [
  [4, '#0b1233', '#1f2a57', '#51507f', '#2a3158', '#0f2233'],
  [5, '#1a2a55', '#5a4560', '#e08d7f', '#5d4c66', '#142b3a'],
  [6, '#24507f', '#85565a', '#ffc08a', '#94706f', '#1b3f47'],
  [7, '#1c5a8f', '#3a7299', '#ffdfae', '#6f97a0', '#1c5149'],
  [9, '#125f9a', '#2273a6', '#b5e2ee', '#6faab5', '#1b5f4c'],
  [12, '#0e5f9f', '#1b74ab', '#a6dcf0', '#67a8b8', '#1a634c'],
  [15, '#165e95', '#2f729c', '#f3e2b8', '#7da3a0', '#1f5c4a'],
  [17, '#2a4c80', '#83526a', '#ffb873', '#a0716f', '#213f45'],
  [18, '#272b5c', '#7a4160', '#ff9466', '#7d4a66', '#1a2f3d'],
  [19, '#151c42', '#392f58', '#95587a', '#40365d', '#122536'],
  [21, '#080e26', '#152042', '#34426b', '#1c2949', '#0b1b2a'],
];
const RAIN = '#566675';
const SVG = 'http://www.w3.org/2000/svg';
const EDGE = 30;
const AXIS = 74;
const HEADROOM = 74;
const SAMPLES = 72;

const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c) => `rgb(${c.map(Math.round).join(' ')})`;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const table = SKY.map(([h, ...c]) => [h, c.map(parse)]);

export function skyAt(hour, wet = 0) {
  const h = clamp(hour, table[0][0], table.at(-1)[0]);
  const i = Math.max(1, table.findIndex(([t]) => t >= h));
  const [h0, a] = table[i - 1];
  const [h1, b] = table[i];
  const t = (h - h0) / (h1 - h0);
  return a.map((c, k) => mix(mix(c, b[k], t), parse(RAIN), wet * [0.35, 0.4, 0.6, 0.5, 0.12][k]));
}

// Catmull-Rom, dibatasi 0-100.
export function curveAt(values, x) {
  if (values.length < 2) return values[0] ?? 0;
  const p = clamp(x, 0, values.length - 1);
  const i = Math.min(values.length - 2, Math.floor(p));
  const t = p - i;
  const [a, b, c, d] = [i - 1, i, i + 1, i + 2].map((k) => values[clamp(k, 0, values.length - 1)]);
  return clamp(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3), 0, 100);
}

// Pegas teredam kritis, solusi eksak: tetap stabil walau frame lambat.
export function spring(x, v, goal, w, dt) {
  const d = x - goal;
  const c = v + w * d;
  const e = Math.exp(-w * dt);
  return [goal + (d + c * dt) * e, (v - w * c * dt) * e];
}

function svg(tag, attrs, ...kids) {
  const n = document.createElementNS(SVG, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  n.append(...kids);
  return n;
}

export function createSky({ hero, scene, range, onChange }) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const below = document.querySelector('main');
  let painted = '';
  const themeMeta = document.querySelector('meta[name=theme-color]');

  const stars = svg('g', { fill: '#fff' });
  const far = svg('path', {});
  const sun = svg('g', {}, svg('circle', { r: 64, fill: 'url(#glow)' }), svg('circle', { r: 23, fill: '#ffd27a' }));
  const moon = svg('path', { d: 'M8 -19 A20 20 0 1 0 19 8 A16 16 0 0 1 8 -19Z', fill: '#f4f0dc' });
  const ridge = svg('path', {});
  const rim = svg('path', { fill: 'none', stroke: '#fff', 'stroke-opacity': 0.55, 'stroke-width': 2 });
  const flag = svg('g', {}, svg('path', { d: 'M0 2V-32', stroke: '#fff', 'stroke-width': 2.5, 'stroke-linecap': 'round' }), svg('path', { d: 'M1 -32L20 -25L1 -18Z', fill: '#ff9a4d' }));
  const axis = svg('g', { class: 'axis' });
  const badgeText = svg('text', { y: -27, 'text-anchor': 'middle' });
  const handle = svg('g', { class: 'handle' },
    svg('rect', { x: -25, y: -48, width: 50, height: 31, rx: 15.5, fill: '#fff' }), badgeText,
    svg('circle', { r: 11, fill: '#fff' }), svg('circle', { r: 6, fill: '#ff9a4d' }));
  const glow = svg('radialGradient', { id: 'glow' },
    svg('stop', { offset: 0.3, 'stop-color': '#ffd99a', 'stop-opacity': 0.55 }), svg('stop', { offset: 1, 'stop-color': '#ffd99a', 'stop-opacity': 0 }));
  const art = svg('svg', { 'aria-hidden': 'true' }, svg('defs', {}, glow), stars, sun, moon, far, ridge, rim, flag, axis, handle);
  const rain = document.createElement('canvas');
  rain.setAttribute('aria-hidden', 'true');
  scene.prepend(art, rain);
  const pen = rain.getContext('2d');
  const drops = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: 0.75 + Math.random() * 0.5 }));

  let W = 0;
  let H = 0;
  let mid = 0;
  let points = [];
  let bestIndex = -1;
  let shown = new Array(SAMPLES + 1).fill(12);
  let goal = shown;
  let hourShown = new Date().getHours();
  let pos = 0; // posisi matahari, dalam indeks jam
  let speed = 0;
  let target = 0;
  let wet = 0;
  let dragging = false;
  let selected = -1;
  let frame = 0;
  let last = 0;
  let visible = true;

  const xOf = (i) => (points.length > 1 ? EDGE + (i / (points.length - 1)) * (W - EDGE * 2) : W / 2);
  const yOf = (score) => H - AXIS - (score / 100) * (H - AXIS - HEADROOM);
  const ridgeAt = (i) => {
    const f = points.length > 1 ? (i / (points.length - 1)) * SAMPLES : 0;
    const k = Math.min(SAMPLES - 1, Math.floor(f));
    return lerp(shown[k], shown[k + 1], f - k);
  };
  const near = () => points[clamp(Math.round(target), 0, points.length - 1)];

  function draw(dt) {
    const colors = skyAt(hourShown, wet).map((c) => c.map(Math.round));
    const [top, back, low, hillFar, hill] = colors.map(css);
    const paint = colors.join();
    if (paint !== painted || !dt) {
      painted = paint;
      hero.style.background = `linear-gradient(${top} 0, ${back} ${mid}px, ${low} calc(100% - ${AXIS + 20}px), ${low})`;
      below.style.background = hill;
      far.setAttribute('fill', hillFar);
      ridge.setAttribute('fill', hill);
    }

    let line = '';
    for (let i = 0; i <= SAMPLES; i++) {
      line += `${i ? 'L' : 'M'}${(EDGE + (i / SAMPLES) * (W - EDGE * 2)).toFixed(1)} ${yOf(shown[i]).toFixed(1)}`;
    }
    const y0 = yOf(shown[0]).toFixed(1);
    const y1 = yOf(shown[SAMPLES]).toFixed(1);
    ridge.setAttribute('d', `M0 ${H + 2}L0 ${y0}${line.replace('M', 'L')}L${W} ${y1}L${W} ${H + 2}Z`);
    rim.setAttribute('d', `M0 ${y0}${line.replace('M', 'L')}L${W} ${y1}`);

    const x = xOf(pos);
    const height = Math.sin((Math.PI * (hourShown - 5.4)) / 12.9);
    // Saat rendah, matahari mengintip dari balik bukit alih-alih tertutup.
    const arc = lerp(H - AXIS - 6, 46, clamp(height, -0.3, 1));
    const sunY = lerp(arc, Math.min(arc, yOf(ridgeAt(pos)) - 14), clamp(height * 8, 0, 1));
    sun.setAttribute('transform', `translate(${x.toFixed(1)} ${sunY.toFixed(1)})`);
    sun.setAttribute('opacity', (clamp(height * 5 + 1, 0, 1) * (1 - wet * 0.65)).toFixed(2));
    const dark = clamp(-height * 5, 0, 1);
    moon.setAttribute('transform', `translate(${(x > W / 2 ? x - 74 : x + 74).toFixed(1)} 44)`);
    moon.setAttribute('opacity', (dark * (1 - wet * 0.6)).toFixed(2));
    stars.setAttribute('opacity', (dark * (1 - wet)).toFixed(2));

    const score = ridgeAt(pos);
    handle.setAttribute('transform', `translate(${x.toFixed(1)} ${yOf(score).toFixed(1)})`);
    handle.setAttribute('opacity', points.length ? 1 : 0);
    const badge = String(dragging || !points.length ? Math.round(score) : near().score);
    if (badgeText.textContent !== badge) badgeText.textContent = badge;
    flag.setAttribute('opacity', bestIndex >= 0 ? clamp(Math.abs(pos - bestIndex) * 2 - 0.4, 0, 1).toFixed(2) : 0);
    if (bestIndex >= 0) flag.setAttribute('transform', `translate(${xOf(bestIndex).toFixed(1)} ${yOf(ridgeAt(bestIndex)).toFixed(1)})`);

    pen.clearRect(0, 0, W, H);
    if (wet > 0.05) {
      pen.strokeStyle = `rgb(255 255 255 / ${(wet * 0.42).toFixed(2)})`;
      pen.lineWidth = 1.4;
      pen.beginPath();
      for (const d of drops.slice(0, Math.round(wet * drops.length))) {
        if (!calm.matches) d.y = (d.y + d.v * dt * 1.5) % 1;
        const px = d.x * (W + 40) - d.y * 24;
        const py = d.y * (H + 24) - 12;
        pen.moveTo(px, py);
        pen.lineTo(px - 2.5, py + 12);
      }
      pen.stroke();
    }
  }

  function tick(now) {
    frame = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const hour = points.length ? lerp(points[clamp(Math.floor(target), 0, points.length - 1)].hour, points[clamp(Math.ceil(target), 0, points.length - 1)].hour, target % 1) : hourShown;
    const wetGoal = points.length ? clamp(((near().rainProb ?? 0) - 45) / 45, 0, 1) : 0;
    if (calm.matches) {
      pos = target; speed = 0; hourShown = hour; wet = wetGoal; shown = goal.slice();
    } else {
      // Lebih rapat saat jari menempel.
      [pos, speed] = spring(pos, speed, target, dragging ? 34 : 10.5, dt);
      const ease = 1 - Math.exp(-dt * 6);
      hourShown = lerp(hourShown, hour, 1 - Math.exp(-dt * (dragging ? 14 : 5)));
      wet = lerp(wet, wetGoal, ease);
      shown = shown.map((v, i) => lerp(v, goal[i], ease));
    }
    draw(dt);
    const moving = Math.abs(target - pos) > 0.002 || Math.abs(speed) > 0.002 || Math.abs(hour - hourShown) > 0.005
      || Math.abs(wet - wetGoal) > 0.005 || shown.some((v, i) => Math.abs(v - goal[i]) > 0.1);
    if (!moving) themeMeta.content = css(skyAt(hourShown, wet)[0]);
    if (visible && !document.hidden && (moving || dragging || (wet > 0.05 && !calm.matches))) wake();
  }
  function wake() { if (!frame) frame = requestAnimationFrame(tick); }

  function resize() {
    W = scene.clientWidth;
    H = scene.clientHeight;
    mid = hero.firstElementChild.offsetHeight;
    const dpr = Math.min(2, devicePixelRatio || 1);
    rain.width = W * dpr;
    rain.height = H * dpr;
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    art.setAttribute('viewBox', `0 0 ${W} ${H}`);
    let d = `M0 ${H}`;
    for (let i = 0; i <= 40; i++) d += `L${(i / 40) * W} ${H - AXIS - 62 - Math.sin(i * 0.33 + 1) * 24 - Math.sin(i * 0.81) * 9}`;
    far.setAttribute('d', `${d}L${W} ${H}Z`);
    stars.replaceChildren(...Array.from({ length: Math.round(W / 14) }, (_, i) => svg('circle', { cx: (i * 97.3) % W, cy: (i * 53.7) % (H * 0.45), r: i % 4 ? 0.9 : 1.5 })));
    drawAxis();
    draw(0);
    wake();
  }

  function drawAxis() {
    const step = [1, 2, 3, 4].find((s) => ((W - EDGE * 2) / Math.max(1, points.length - 1)) * s >= 40) ?? 4;
    axis.replaceChildren(...points.flatMap((p, i) => {
      if (i % step) return [];
      const t = svg('text', { x: xOf(i), y: H - 42, 'text-anchor': 'middle' });
      t.textContent = String(p.hour).padStart(2, '0');
      return [t];
    }));
  }

  function select(i, silent) {
    const next = clamp(Math.round(i), 0, points.length - 1);
    if (next === selected && !silent) return;
    selected = next;
    range.value = next;
    if (!silent) onChange(next);
  }

  // Geser atau ketuk di mana saja. Keyboard memakai input range.
  const fromPointer = (e) => clamp(((e.clientX - scene.getBoundingClientRect().left - EDGE) / (W - EDGE * 2)) * (points.length - 1), 0, points.length - 1);
  scene.addEventListener('pointerdown', (e) => {
    if (!points.length || e.button) return;
    dragging = true;
    scene.setPointerCapture(e.pointerId);
    target = fromPointer(e);
    select(target);
    wake();
  });
  scene.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    target = fromPointer(e);
    select(target);
    wake();
  });
  const release = () => {
    if (!dragging) return;
    dragging = false;
    target = selected;
    wake();
  };
  scene.addEventListener('pointerup', release);
  scene.addEventListener('pointercancel', release);
  range.addEventListener('input', () => { target = Number(range.value); select(target); wake(); });

  new ResizeObserver(resize).observe(hero);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }).observe(scene);
  document.addEventListener('visibilitychange', wake);
  resize();

  return {
    setData(list, best, index) {
      const f = points.length > 1 ? pos / (points.length - 1) : 0;
      points = list;
      bestIndex = best;
      goal = Array.from({ length: SAMPLES + 1 }, (_, i) => (list.length ? curveAt(list.map((p) => p.score), (i / SAMPLES) * (list.length - 1)) : 12));
      pos = f * Math.max(0, list.length - 1);
      speed = 0;
      target = Math.max(0, index);
      range.max = Math.max(0, list.length - 1);
      range.disabled = !list.length;
      if (list.length) select(target, true);
      drawAxis();
      wake();
    },
    moveTo(index) { target = index; select(index); wake(); },
  };
}
