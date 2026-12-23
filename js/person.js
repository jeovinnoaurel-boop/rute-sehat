// Pemandangan 3D di halaman depan: langit, bukit, lintasan, dan orang yang bergerak.
// Setiap bagian tubuh adalah satu kapsul, posenya sama dengan figur 2D.
import { pose } from './figure.js';

const VERT = `
attribute vec4 p; uniform vec3 a, b, s; uniform float ra, rb; uniform mediump float flat_; uniform mat4 m; uniform mediump vec3 sun;
varying vec3 n, w;
void main() {
  vec3 d = b - a; float len = length(d); d = len > .001 ? d / len : vec3(0., 1., 0.);
  vec3 u = normalize(cross(d, abs(d.z) < .9 ? vec3(0., 0., 1.) : vec3(1., 0., 0.))), v = cross(u, d);
  n = u * p.x + d * p.y + v * p.z;
  w = mix(a, b, p.w) + n * mix(ra, rb, p.w) * s;
  n = normalize(n / s);
  if (flat_ > .5) w = vec3(w.xz - sun.xz / sun.y * w.y, 0.).xzy;
  gl_Position = m * vec4(w, 1.);
}`;
const FRAG = `
precision mediump float;
varying vec3 n, w; uniform vec3 color, sun, eye, light, sky, haze; uniform float alpha, flat_;
void main() {
  if (flat_ > .5) { gl_FragColor = vec4(0., 0., 0., alpha * (1. - smoothstep(26., 40., length(w.xz)))); return; }
  vec3 k = normalize(n), v = normalize(eye - w);
  float d = max(dot(k, sun) * .62 + .38, 0.);
  float rim = pow(1. - max(dot(k, v), 0.), 3.) * (.35 + .65 * max(k.y, 0.));
  float shine = pow(max(dot(reflect(-sun, k), v), 0.), 24.) * .12;
  vec3 c = color * (light * d + sky * (.42 + .22 * k.y)) + light * (rim * .34 + shine);
  gl_FragColor = vec4(mix(c, haze, smoothstep(255., 620., distance(eye, w))), 1.) * alpha;
}`;
// Langit, bukit, dan tanah dihitung per piksel dari arah pandang kamera.
const FULL = 'attribute vec2 q; varying vec2 v; void main() { v = q; gl_Position = vec4(q, 0., 1.); }';
const SCENE = `
precision highp float;
varying vec2 v;
uniform vec2 shift, inv, size, orb;
uniform vec3 cx, cy, cz, eye, top, low, land, foot, glow, disc;
uniform float horizon, night, cloud, move, time, radius, unit_;
float hash(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
void main() {
  vec2 k = (v - shift) * inv;
  vec3 d = normalize(cx * k.x + cy * k.y - cz);
  float up = max(0., (v.y - horizon) / (1. - horizon));
  vec3 c = mix(low, top, smoothstep(0., .8, up)) + glow * exp(-up * 7.);
  if (d.y > 0.) {
    vec2 px = v * .5 * size / unit_;
    if (night > .01) {
      vec2 cell = floor(px / 26.); float h = hash(cell + 7.);
      if (h > .72) { vec2 at = (cell + .2 + .6 * vec2(hash(cell + 1.), hash(cell + 2.))) * 26.; float s = .5 + 1. * hash(cell + 3.);
        c += (1. - smoothstep(0., s, length(px - at))) * night * (.55 + .25 * sin(time * 1.4 + h * 60.)) * smoothstep(.06, .4, up) * (1. - cloud * .8); }
    }
    float o = length((v - orb) * .5 * size);
    c += disc * exp(-o / (radius * 1.7)) * .3 * (1. - cloud * .55);
    c = mix(c, disc, (1. - smoothstep(radius - 1.2, radius + 1.2, o)) * (1. - cloud * .55));
    if (cloud > .01) {
      vec2 p = vec2(k.x * 9. + move * .0012, k.y * 24.);
      float n = noise(p) * .55 + noise(p * 2.1 + 3.) * .3 + noise(p * 4.3) * .15;
      c = mix(c, mix(low, vec3(1.), .16), smoothstep(.42, .75, n) * cloud * .7 * (1. - smoothstep(.35, .8, up)));
    }
    float a = k.x + move * .00016;
    float one = .034 + .013 * sin(a * 9. + .6) + .006 * sin(a * 21.), two = .018 + .007 * sin(a * 15. + 2.) + .006 * sin(a * 37.);
    c = mix(c, mix(low, land, .38), 1. - smoothstep(one - .0012, one + .0012, d.y));
    c = mix(c, mix(low, land, .66), 1. - smoothstep(two - .0012, two + .0012, d.y));
  } else {
    float t = -eye.y / d.y; vec2 w = (eye + d * t).xz;
    float soft = t * .0016, near = 1. - smoothstep(320., 760., t);
    vec3 g = land * (1. + .07 * smoothstep(-.2, .2, sin((w.x + move) * .09)) * near);
    float z = abs(w.y), x = fract((w.x + move) / 60.) * 60. - 30.;
    float road = 1. - smoothstep(18.6 - soft, 18.6 + soft, z);
    g = mix(g, mix(land, vec3(.92, .95, 1.), .13), road);
    float edge = 1. - smoothstep(.3, .35 + soft, abs(z - 17.4));
    float dash = (1. - smoothstep(.28, .33 + soft, z)) * (1. - smoothstep(12., 12.3 + soft, abs(x)));
    g = mix(g, vec3(1.), max(edge * .55, dash * .4) * near);
    c = mix(g, mix(low, land, .66), smoothstep(360., 1500., t));
    c = mix(foot, c, smoothstep(0., .62, (v.y + 1.) / (horizon + 1.)));
  }
  gl_FragColor = vec4(c, 1.);
}`;
const RAIN = `
precision highp float;
varying vec2 v; uniform vec2 size; uniform float time, rain, unit_;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  vec2 p = v * .5 * size / unit_; p.x += p.y * .16; float a = 0.;
  for (int i = 0; i < 2; i++) {
    float f = float(i), wide = 15. + f * 9., col = floor(p.x / wide), h = hash(col + f * 57.);
    float y = fract((p.y + time * (560. + 260. * h)) / (210. + 130. * h) + h);
    a += (1. - smoothstep(.35, .95, abs(fract(p.x / wide) * wide - wide * (.25 + .5 * h)))) * smoothstep(.0, .02, y) * (1. - smoothstep(.02, .15, y)) * (.42 - f * .14);
  }
  gl_FragColor = vec4(a * rain * .75);
}`;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const SKIN = rgb('#c98a5e');
const HAIR = rgb('#2a211f');
const SHIRT = rgb('#ffc94d');
const SHORTS = rgb('#22335c');
const SHOE = rgb('#f7f7f2');
const SOLE = rgb('#6fdcb4');
const FRAME = rgb('#f3f4f6');
const TIRE = rgb('#1d2126');
const LEAF = [rgb('#2f8f6b'), rgb('#3fa67c'), rgb('#27795a')];
const TRUNK = rgb('#6b4a35');
const PACE = { lari: 10.2, jalan: 5.8, sepeda: 6.6 };
const SPEED = { lari: 46, jalan: 20, sepeda: 74 };

const sub = (a, b) => a.map((v, i) => v - b[i]);
const mid = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

// Daftar kapsul [a, b, jari-jari a, jari-jari b, warna, skala] untuk satu fase gerakan.
export function body(kind, phase) {
  const p = pose(kind, phase);
  const hop = kind === 'lari' ? 1.9 * Math.sin(phase) ** 2 : 0;
  const at3 = ([x, y], z) => [x, -y + hop, z];
  const parts = [];
  const add = (a, b, ra, rb, color, s = [1, 1, 1]) => parts.push([a, b, ra, rb, color, s]);
  const bike = kind === 'sepeda';
  const twist = bike ? 0 : (kind === 'lari' ? 1.3 : 0.7) * Math.sin(phase);
  const hip = at3(p.torso[0], 0);
  const neck = at3(p.torso[1], 0);
  const chest = mid(hip, neck, 0.76);

  add(mid(hip, neck, 0.2), chest, 3.7, 4.5, SHIRT, [0.8, 1, 1.12]);
  add(hip, mid(hip, neck, 0.16), 3.6, 3.7, SHORTS, [0.88, 1, 1.12]);
  p.legs.forEach((leg, i) => {
    const side = i ? -1 : 1;
    const [h, k, f] = leg.map((q, j) => at3(q, side * [2.3, 2.3, bike ? 2.6 : 1.9][j]));
    h[0] += side * twist * 0.5;
    add(h, k, 2.75, 1.95, SKIN);
    add(h, mid(h, k, 0.62), 3.15, 2.95, SHORTS);
    add(k, f, 1.95, 1.2, SKIN);
    add(mid(k, f, 0.22), mid(k, f, 0.5), 1.85, 1.75, SKIN);
    add(mid(k, f, 0.84), f, 1.4, 1.4, SHOE);
    // Telapak kaki tegak lurus betis, sedikit menjinjit saat kaki terangkat.
    const shin = unit(sub(f, k));
    const flat = Math.max(0, 1 - (f[1] - hop) / 5);
    const toe = bike ? [1, -0.12, 0] : unit(mid([-shin[1], shin[0], 0], [1, 0, 0], flat * 0.85));
    const heel = f.map((v, j) => v - toe[j] * 0.9);
    const tip = f.map((v, j) => v + toe[j] * 3.9);
    add(heel, tip, 1.55, 1.25, SHOE, [1, 0.9, 1.05]);
    add(heel.map((v, j) => v - (j === 1 ? 0.75 : 0)), tip.map((v, j) => v - (j === 1 ? 0.6 : 0)), 1.35, 1.15, SOLE, [1.05, 0.62, 1.08]);
  });
  p.arms.forEach((arm, i) => {
    const side = i ? -1 : 1;
    const [s, e, h] = arm.map((q, j) => at3(q, side * [4.6, bike ? 5.2 : 6, bike ? 4.4 : 4.6][j]));
    s[1] -= 1.6;
    s[0] -= side * twist;
    add(s, e, 1.75, 1.35, SKIN);
    add(s, mid(s, e, 0.52), 2.25, 2.1, SHIRT);
    add(e, h, 1.35, 1, SKIN);
    add(mid(e, h, 0.86), mid(e, h, 0.94), 1.25, 1.25, SOLE);
    add(h, h.map((v, j) => v + (h[j] - e[j]) * 0.12), 1.4, 1.25, SKIN);
  });
  const head = at3(p.head, 0);
  head[1] += 0.6;
  add(neck, head, 1.8, 1.8, SKIN);
  add([head[0] + 0.3, head[1] - 0.9, 0], [head[0], head[1] + 0.8, 0], 3.7, 4.1, SKIN, [1, 1, 0.92]);
  add([head[0] - 0.75, head[1] + 1.2, 0], [head[0] - 1.1, head[1] + 0.2, 0], 4.2, 3.9, HAIR, [1, 1, 0.98]);
  add([head[0] + 0.9, head[1] + 3.1, 0], [head[0] - 0.4, head[1] + 3.2, 0], 2.3, 2.9, HAIR, [1, 0.8, 1.2]);
  add([head[0] + 4, head[1] - 0.6, 0], [head[0] + 4.1, head[1] - 0.7, 0], 0.62, 0.62, SKIN);
  for (const z of [-1, 1]) {
    add([head[0] - 0.1, head[1] - 0.6, z * 3.7], [head[0] - 0.1, head[1] + 0.2, z * 3.8], 0.85, 0.95, SKIN);
    add([head[0] + 3.55, head[1] + 0.35, z * 1.45], [head[0] + 3.55, head[1] + 0.75, z * 1.45], 0.42, 0.42, HAIR);
  }
  if (bike) {
    const bar = (a, b, r = 0.62, c = FRAME) => add([a[0], a[1], a[2] ?? 0], [b[0], b[1], b[2] ?? 0], r, r, c);
    bar([-13, 8], [0, 8]); bar([0, 8], [10, 20]); bar([10, 20], [-6, 20]); bar([-6, 20], [-13, 8]); bar([-6, 22], [0, 8]); bar([13, 8], [9.4, 24]);
    bar([-7.6, 22.4], [-4, 22.4], 1.1, TIRE);
    bar([10.5, 24, -4.6], [10.5, 24, 4.6], 0.55, TIRE);
    p.legs.forEach((leg, i) => { const z = i ? -1.6 : 1.6; const f = at3(leg[2], z); bar([0, 8, z], f, 0.5, TIRE); bar([f[0], f[1] - 1.3, z], [f[0], f[1] - 1.3, z * 2.2], 0.6, TIRE); });
    for (const x of [-13, 13]) {
      const rim = Array.from({ length: 17 }, (_, i) => [x + Math.cos((i * Math.PI) / 8) * 7.4, 8 + Math.sin((i * Math.PI) / 8) * 7.4]);
      for (let i = 0; i < 16; i++) bar(rim[i], rim[i + 1], 0.62, TIRE);
      for (const k of [0, 1, 2]) { const a = -phase + (k * Math.PI) / 3; bar([x - Math.cos(a) * 7, 8 - Math.sin(a) * 7], [x + Math.cos(a) * 7, 8 + Math.sin(a) * 7], 0.16); }
    }
  }
  return parts;
}

// Pohon di belakang lintasan. Muncul dan hilang di luar tepi layar.
const FOREST = Array.from({ length: 16 }, (_, i) => ({ x: i * 47 + ((i * 53) % 29), z: -[46, 96, 62, 150, 78, 210, 54, 122][i % 8] - ((i * 31) % 13), size: [1, 1.25, 0.82, 1.4, 1.1, 1.5, 0.74, 1.2][i % 8] }));
function trees(move, grow) {
  const span = 16 * 47;
  return FOREST.flatMap(({ x: x0, z, size: full }, i) => {
    const x = ((((x0 - move) % span) + span) % span) - span / 2;
    const size = full * grow([x, 12, z]);
    if (size < 0.02) return [];
    const y = (v) => v * size;
    return [
      [[x, 0, z], [x, y(14), z], 1.5 * size, 1.1 * size, TRUNK, [1, 1, 1]],
      [[x, y(18), z], [x, y(27), z], 8.6 * size, 5.4 * size, LEAF[i % 3], [1, 1, 1]],
      [[x - y(5), y(14.5), z + 2], [x - y(4), y(18), z + 2], 5.4 * size, 4.6 * size, LEAF[(i + 1) % 3], [1, 1, 1]],
    ];
  });
}

function capsule(rows = 9, cols = 18) {
  const v = [];
  const idx = [];
  for (const end of [1, 0]) for (let i = 0; i <= rows; i++) {
    const t = ((end ? 0 : 1) + i / rows) * (Math.PI / 2);
    for (let j = 0; j <= cols; j++) { const f = (j / cols) * Math.PI * 2; v.push(Math.sin(t) * Math.cos(f), Math.cos(t), Math.sin(t) * Math.sin(f), end); }
  }
  for (let i = 0; i < rows * 2 + 1; i++) for (let j = 0; j < cols; j++) { const a = i * (cols + 1) + j; const b = a + cols + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  return [new Float32Array(v), new Uint16Array(idx)];
}

// Kamera tetap. Yang diatur adalah skala (piksel per satuan) dan letak orangnya di layar.
const AWAY = 230;
function camera(turn, w, h, scale, shift) {
  const eye = [Math.sin(turn) * AWAY, 36, Math.cos(turn) * AWAY];
  const z = unit(sub(eye, [0, 23, 0]));
  const x = unit(cross([0, 1, 0], z));
  const y = cross(z, x);
  const [near, end] = [60, 1400];
  const f = [(2 * scale * AWAY) / w, (2 * scale * AWAY) / h];
  const view = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  const proj = [f[0], 0, 0, 0, 0, f[1], 0, 0, -shift[0], -shift[1], (end + near) / (near - end), -1, 0, 0, (2 * end * near) / (near - end), 0];
  const m = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) m[c * 4 + r] += proj[k * 4 + r] * view[c * 4 + k];
  // Garis cakrawala: arah mendatar tepat di depan kamera.
  return { m, eye, x, y, z, inv: [1 / f[0], 1 / f[1]], horizon: shift[1] + (f[1] * z[1]) / Math.hypot(z[0], z[2]) };
}

export function createPerson(canvas, stage) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: true, stencil: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.bindAttribLocation(p, 0, vs === VERT ? 'p' : 'q');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'shader');
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  };
  let solid, backdrop, rainfall, verts, order, quad, count;
  const setup = () => {
    solid = program(VERT, FRAG);
    backdrop = program(FULL, SCENE);
    rainfall = program(FULL, RAIN);
    const [v, i] = capsule();
    count = i.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, verts = gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order = gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, i, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad = gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };
  try { setup(); } catch (e) { console.warn('Orang 3D tidak aktif:', e); return null; }

  let [kind, phase, move, hour, last, frame, spin, seen, paused, time] = ['lari', 0.9, 0, 9, 0, 0, 0, true, false, 0];
  let air = { top: [22, 93, 134], low: [31, 115, 145], land: [33, 107, 79], foot: [12, 58, 45], cloud: 0, rain: 0 };
  let framing = null;
  let [round, rounding] = [0, 0];
  let still = () => false;

  // Orang mengisi ruang kosong di antara teks dan tombol, di mana pun ruang itu berada.
  function target() {
    const [c, r] = [canvas.getBoundingClientRect(), stage.getBoundingClientRect()];
    const scale = Math.min(r.height / 54, r.width / (kind === 'sepeda' ? 48 : 38), 11);
    return [scale, r.left - c.left + r.width / 2, r.bottom - c.top - scale * 27];
  }

  function draw(dt = 0) {
    const [cw, ch] = [canvas.clientWidth, canvas.clientHeight];
    if (!cw || !ch || gl.isContextLost()) return;
    const ratio = Math.min(2, devicePixelRatio || 1, Math.sqrt(2.4e6 / (cw * ch)));
    const [w, h] = [Math.round(cw * ratio), Math.round(ch * ratio)];
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; framing = null; }
    gl.viewport(0, 0, w, h);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    const goal = target();
    rounding = dt ? rounding + (round - rounding) * (1 - Math.exp(-dt * 9)) : round;
    framing = framing && dt ? mid(framing, goal, 1 - Math.exp(-dt * 7)) : goal;
    const [scale, px, py] = framing;
    const shift = [(px / cw) * 2 - 1, 1 - (py / ch) * 2];
    const cam = camera(0.62 + Math.sin(time * 0.35) * 0.1 - rounding * 1.15, cw, ch, scale, shift);
    const { m, eye } = cam;
    // Cahaya mengikuti jam: hangat saat matahari rendah, redup seperti lampu jalan saat malam.
    const day = Math.min(1, Math.max(0, Math.min((hour - 5) / 1.5, (18.8 - hour) / 1.5)));
    const low = 1 - Math.min(1, Math.max(0, Math.min((hour - 5.5) / 3, (18.5 - hour) / 3)));
    const warm = mid([1.06, 1.02, 0.96], [1.12, 0.84, 0.62], low);
    const light = mid(mid([0.92, 0.8, 0.78], warm, day), [0.8, 0.82, 0.86], air.cloud * 0.5);
    const sky = mid([0.4, 0.44, 0.6], [0.62, 0.72, 0.8], day);
    const sun = unit([0.55, 1.1 - low * 0.35, 0.72]);
    const part = (c) => c.map((v) => v / 255);
    const [low3, land] = [part(air.low), part(air.land)];

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(backdrop.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const g = backdrop.u;
    gl.uniform2fv(g.shift, shift);
    gl.uniform2fv(g.inv, cam.inv);
    gl.uniform2f(g.size, w, h);
    // Bulan atau matahari di samping kepala, tidak pernah di belakang teks.
    const room = stage.clientWidth;
    gl.uniform2f(g.orb, ((px + room * 0.31) / cw) * 2 - 1, 1 - ((stage.getBoundingClientRect().top - canvas.getBoundingClientRect().top + Math.min(30, scale * 4.2) + 8) / ch) * 2);
    gl.uniform1f(g.radius, Math.min(30, scale * 4.2) * ratio);
    gl.uniform3fv(g.disc, day > 0.5 ? mid([1, 0.95, 0.78], [1, 0.78, 0.5], low) : [0.95, 0.94, 0.88]);
    gl.uniform3fv(g.cx, cam.x);
    gl.uniform3fv(g.cy, cam.y);
    gl.uniform3fv(g.cz, cam.z);
    gl.uniform3fv(g.eye, eye);
    gl.uniform3fv(g.top, part(air.top));
    gl.uniform3fv(g.low, low3);
    gl.uniform3fv(g.land, land);
    gl.uniform3fv(g.foot, part(air.foot));
    gl.uniform3fv(g.glow, [0.62, 0.3, 0.12].map((v) => v * low * day * (1 - air.cloud * 0.6)));
    gl.uniform1f(g.horizon, cam.horizon);
    gl.uniform1f(g.night, 1 - day);
    gl.uniform1f(g.cloud, air.cloud);
    gl.uniform1f(g.move, move % 60000);
    gl.uniform1f(g.time, time);
    gl.uniform1f(g.unit_, ratio);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);

    const { u } = solid;
    gl.useProgram(solid.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, verts);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(u.m, false, m);
    gl.uniform3fv(u.sun, sun);
    gl.uniform3fv(u.eye, eye);
    gl.uniform3fv(u.light, light);
    gl.uniform3fv(u.sky, sky);
    gl.uniform3fv(u.haze, mid(low3, land, 0.6));
    const c = Math.cos(spin);
    const s = Math.sin(spin);
    const rot = ([x, y, z]) => [x * c + z * s, y, z * c - x * s];
    const put = ([a, b, ra, rb, color, sc], turned) => {
      gl.uniform3fv(u.a, turned ? rot(a) : a);
      gl.uniform3fv(u.b, turned ? rot(b) : b);
      gl.uniform3fv(u.s, sc);
      gl.uniform1f(u.ra, ra);
      gl.uniform1f(u.rb, rb);
      gl.uniform3fv(u.color, color);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
    };
    const parts = body(kind, phase);
    // Bayangan: tubuh diproyeksikan ke tanah, tiap piksel hanya sekali.
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, 0, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    gl.uniform1f(u.flat_, 1);
    gl.uniform1f(u.alpha, 0.16 + 0.16 * day);
    for (const p of parts) put(p, true);
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.uniform1f(u.flat_, 0);
    gl.uniform1f(u.alpha, 1);
    // Di layar lebar pohon mengecil sebelum masuk ke belakang teks.
    const edge = px - room / 2;
    const grow = ([x, y, z]) => {
      if (edge < cw * 0.3) return 1;
      const sx = (((m[0] * x + m[4] * y + m[8] * z + m[12]) / (m[3] * x + m[7] * y + m[11] * z + m[15]) + 1) / 2) * cw;
      const t = Math.min(1, Math.max(0, (sx - edge - 40) / 110));
      return t * t * (3 - 2 * t);
    };
    for (const p of trees(move, grow)) put(p, false);
    for (const p of parts) put(p, true);

    if (air.rain > 0) {
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(rainfall.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(rainfall.u.size, w, h);
      gl.uniform1f(rainfall.u.time, time);
      gl.uniform1f(rainfall.u.rain, air.rain);
      gl.uniform1f(rainfall.u.unit_, ratio);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  function step(now) {
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    time += dt;
    phase += PACE[kind] * dt;
    move += SPEED[kind] * dt;
    spin *= Math.exp(-dt * 5);
    draw(dt);
    frame = requestAnimationFrame(step);
  }
  function run() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    if (seen && !paused && !still() && !document.hidden) frame = requestAnimationFrame(step);
    else { spin = 0; draw(); }
  }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; run(); }).observe(canvas);
  const sized = new ResizeObserver(() => { if (!frame) draw(); });
  sized.observe(canvas);
  sized.observe(stage);
  document.addEventListener('visibilitychange', run);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(frame); });
  canvas.addEventListener('webglcontextrestored', () => { setup(); run(); });

  return {
    set(next) { if (next !== kind) { kind = next; if (!still()) spin = -Math.PI * 2; run(); } },
    // Warna langit dan tanah 0 sampai 255, awan dan hujan 0 sampai 1.
    light(h, next) { hour = h; air = next; if (!frame) draw(); },
    // 0 di atas halaman, 1 setelah satu layar digulir.
    orbit(part) { round = part; if (!frame) draw(); },
    pause(on) { paused = on; run(); },
    calm(test) { still = test; run(); },
  };
}
