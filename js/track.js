// Lintasan yang sekaligus grafik: warna lintasan = jam, tinggi tanjakan = skor.
import { createFigure, svg } from './figure.js';

// [jam, atas, di belakang teks, cakrawala, tanjakan skor]
// Semua kecuali cakrawala dijaga cukup gelap agar teks putih selalu terbaca.
export const TRACK = [
  [4, '#14162e', '#3a2140', '#a8432a', '#101216'],
  [5, '#3d1d3a', '#7a2c2c', '#e8642e', '#101216'],
  [6, '#932f1a', '#bd3d10', '#ff8a3c', '#14161a'],
  [9, '#c63d0a', '#cc410b', '#ff7d33', '#14161a'],
  [15, '#c63d0a', '#cc410b', '#ff7d33', '#14161a'],
  [17, '#b5340f', '#c63e0b', '#ff7a2a', '#14161a'],
  [18, '#6d2230', '#a83318', '#ff6a2a', '#14161a'],
  [19, '#2a1838', '#5e2233', '#c9482a', '#101216'],
  [21, '#10122a', '#23183a', '#5a2a44', '#0c0e11'],
];
const RAIN = '#4c5560';
const EDGE = 30;
const AXIS = 74;
const HEADROOM = 106;
const SAMPLES = 72;

const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c) => `rgb(${c.map(Math.round).join(' ')})`;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const table = TRACK.map(([h, ...c]) => [h, c.map(parse)]);

export function trackAt(hour, wet = 0) {
  const h = clamp(hour, table[0][0], table.at(-1)[0]);
  const i = Math.max(1, table.findIndex(([t]) => t >= h));
  const [h0, a] = table[i - 1];
  const [h1, b] = table[i];
  const t = (h - h0) / (h1 - h0);
  return a.map((c, k) => mix(mix(c, b[k], t), parse(RAIN), wet * [0.4, 0.4, 0.55, 0.1][k]));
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

export function createTrack({ hero, scene, range, onChange }) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let painted = '';

  // Garis lintasan dengan nomor jalur. Ikut berputar saat jam digeser.
  const LANES = [190, 246, 302, 358, 414, 470];
  const numbers = svg('g', { class: 'lane-numbers' });
  LANES.slice(0, -1).forEach((radius, i) => {
    for (let a = 8; a < 360; a += 40) {
      const t = svg('text', { transform: `rotate(${a}) translate(0 ${-radius - 28}) rotate(90)`, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
      t.textContent = i + 1;
      numbers.append(t);
    }
  });
  const lanes = svg('svg', { class: 'lanes', viewBox: '-480 -480 960 960', 'aria-hidden': 'true' }, ...LANES.map((radius) => svg('circle', { r: radius, pathLength: 1 })), numbers);
  hero.prepend(lanes);

  const ridge = svg('path', {});
  const rim = svg('path', { fill: 'none', stroke: '#fff', 'stroke-opacity': 0.55, 'stroke-width': 2 });
  const flag = svg('g', {}, svg('path', { d: 'M0 2V-34', stroke: '#fff', 'stroke-width': 2.5, 'stroke-linecap': 'round' }), svg('path', { d: 'M1 -34H25V-18H1Z', fill: '#fff' }), svg('path', { d: 'M1 -34h8v8h8v-8h8v8h-8v8h-8v-8h-8z', fill: '#14161a' }));
  const axis = svg('g', { class: 'axis' });
  const badgeText = svg('text', { y: -80, 'text-anchor': 'middle' });
  const figure = createFigure();
  const runner = svg('g', { class: 'runner' }, figure.node);
  const handle = svg('g', { class: 'handle' }, svg('path', { d: 'M-27 -102H33L27 -72H-33Z', fill: '#14161a' }), badgeText, runner);
  const art = svg('svg', { 'aria-hidden': 'true' }, ridge, rim, flag, axis, handle);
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
  let pos = 0; // posisi pelari, dalam indeks jam
  let speed = 0;
  let kind = 'lari';
  let phase = 0.9;
  let facing = 1;
  let target = 0;
  let wet = 0;
  let dragging = false;
  let selected = -1;
  let frame = 0;
  let last = 0;
  let lastX = null;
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
    const colors = trackAt(hourShown, wet).map((c) => c.map(Math.round));
    const [top, back, low, hill] = colors.map(css);
    const paint = colors.join();
    if (paint !== painted || !dt) {
      painted = paint;
      hero.style.background = `linear-gradient(${top} 0, ${back} ${mid}px, ${low} calc(100% - ${AXIS + 20}px), ${low})`;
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
    const score = ridgeAt(pos);
    handle.setAttribute('transform', `translate(${x.toFixed(1)} ${yOf(score).toFixed(1)})`);
    handle.setAttribute('opacity', points.length ? 1 : 0);
    // Kaki melangkah sejauh jarak yang ditempuh di layar.
    const moved = x - (lastX ?? x);
    lastX = x;
    if (Math.abs(moved) > 0.4) facing = moved < 0 ? -1 : 1;
    phase += Math.abs(moved) * 0.11;
    const slope = clamp((yOf(ridgeAt(Math.min(points.length - 1, pos + 0.15))) - yOf(ridgeAt(Math.max(0, pos - 0.15)))) / Math.max(1, xOf(0.3) - xOf(0)), -0.5, 0.5);
    runner.setAttribute('transform', `rotate(${(slope * 28).toFixed(1)}) scale(${(1.45 * facing).toFixed(2)} 1.45)`);
    figure.set(kind, phase);
    lanes.style.transform = `rotate(${(pos * -5).toFixed(2)}deg)`;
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
    if (visible && !document.hidden && (moving || dragging || (wet > 0.05 && !calm.matches))) wake();
  }
  function wake() { if (!frame) frame = requestAnimationFrame(tick); }

  function resize() {
    W = scene.clientWidth;
    H = scene.clientHeight;
    if (!W) return;
    lastX = null;
    mid = scene.offsetTop;
    const dpr = Math.min(2, devicePixelRatio || 1);
    rain.width = W * dpr;
    rain.height = H * dpr;
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    art.setAttribute('viewBox', `0 0 ${W} ${H}`);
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
    setKind(k) { kind = k; draw(0); },
    moveTo(index) { target = index; select(index); wake(); },
  };
}
