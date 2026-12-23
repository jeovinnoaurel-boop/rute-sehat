// Orang 3D di halaman depan. Setiap bagian tubuh adalah satu kapsul, posenya sama dengan figur 2D.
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
varying vec3 n, w; uniform vec3 color, sun, eye, light, sky; uniform float alpha, flat_;
void main() {
  if (flat_ > .5) { gl_FragColor = vec4(0., 0., 0., alpha * (1. - smoothstep(26., 40., length(w.xz)))); return; }
  vec3 k = normalize(n), v = normalize(eye - w);
  float d = max(dot(k, sun) * .62 + .38, 0.);
  float rim = pow(1. - max(dot(k, v), 0.), 3.) * (.35 + .65 * max(k.y, 0.));
  float shine = pow(max(dot(reflect(-sun, k), v), 0.), 24.) * .12;
  vec3 c = color * (light * d + sky * (.42 + .22 * k.y)) + light * (rim * .34 + shine);
  gl_FragColor = vec4(c, 1.) * alpha;
}`;
// Lintasan lari dengan garis yang bergerak mundur, memudar ke tepi.
const GROUND_V = 'attribute vec2 q; uniform mat4 m; varying vec2 w; void main() { w = q * vec2(170., 70.) - vec2(0., 34.); gl_Position = m * vec4(w.x, 0., w.y, 1.); }';
const GROUND_F = `
precision mediump float; varying vec2 w; uniform float move, wide;
void main() {
  float edge = (1. - smoothstep(wide * .55, wide, abs(w.x))) * (1. - smoothstep(14., 19., abs(w.y)));
  float lane = 1. - smoothstep(.25, .55, abs(abs(w.y) - 9.));
  float tick = (1. - smoothstep(.3, .6, abs(fract((w.x + move) / 36.) * 36. - 18.))) * step(abs(w.y), 9.);
  float field = (1. - smoothstep(wide * .7, wide * 1.3, abs(w.x))) * smoothstep(-100., -46., w.y) * (1. - smoothstep(16., 30., w.y));
  gl_FragColor = vec4(1.) * (field * .07 + edge * (.07 + .5 * max(lane, tick * .6)));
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

// Pohon di belakang lintasan, tumbuh di satu tepi dan mengecil di tepi lain.
function trees(move, wide) {
  const out = [];
  const gap = 46;
  const span = gap * 7;
  for (let i = 0; i < 7; i++) {
    const x = ((((i * gap - move * 0.6) % span) + span) % span) - span / 2;
    const size = Math.min(1, Math.max(0, (wide * 1.25 - Math.abs(x)) / 26)) * [1, 0.78, 1.18, 0.86, 1.06, 0.72, 0.94][i];
    if (size < 0.03) continue;
    const z = -44 - [0, 14, 5, 20, 9, 16, 2][i];
    const y = (v) => v * size;
    out.push([[x, 0, z], [x, y(14), z], 1.5 * size, 1.1 * size, TRUNK, [1, 1, 1]]);
    out.push([[x, y(17), z], [x, y(25), z], 8.6 * size, 5.6 * size, LEAF[i % 3], [1, 1, 1]]);
    out.push([[x - y(5), y(14), z + 2], [x - y(4), y(17), z + 2], 5.4 * size, 4.6 * size, LEAF[(i + 1) % 3], [1, 1, 1]]);
  }
  return out;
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

function camera(turn, aspect) {
  const far = 150;
  const eye = [Math.sin(turn) * far, 40, Math.cos(turn) * far];
  const target = [0, 22, 0];
  const z = unit(sub(eye, target));
  const x = unit(cross([0, 1, 0], z));
  const y = cross(z, x);
  const f = 1 / Math.tan(0.186);
  const [near, end] = [40, 420];
  const view = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  const proj = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (end + near) / (near - end), -1, 0, 0, (2 * end * near) / (near - end), 0];
  const m = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) m[c * 4 + r] += proj[k * 4 + r] * view[c * 4 + k];
  return { m, eye };
}

export function createPerson(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, stencil: true, powerPreference: 'low-power' });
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
  let solid, ground, verts, order, quad, count;
  const setup = () => {
    solid = program(VERT, FRAG);
    ground = program(GROUND_V, GROUND_F);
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

  let [kind, phase, move, hour, last, frame, spin, seen, paused] = ['lari', 0.9, 0, 9, 0, 0, 0, true, false];
  let still = () => false;

  function draw() {
    const scale = Math.min(2, devicePixelRatio || 1);
    const [w, h] = [Math.round(canvas.clientWidth * scale), Math.round(canvas.clientHeight * scale)];
    if (!w || !h || gl.isContextLost()) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    const { m, eye } = camera(0.62 + Math.sin(phase * 0.045) * 0.16, w / h);
    const wide = Math.min(140, 30 * (w / h) + 6);
    // Cahaya mengikuti jam: hangat saat matahari rendah, redup seperti lampu jalan saat malam.
    const day = Math.min(1, Math.max(0, Math.min((hour - 5) / 1.5, (18.8 - hour) / 1.5)));
    const low = 1 - Math.min(1, Math.max(0, Math.min((hour - 5.5) / 3, (18.5 - hour) / 3)));
    const warm = mid([1.06, 1.02, 0.96], [1.12, 0.84, 0.62], low);
    const light = mid([0.92, 0.8, 0.78], warm, day);
    const sky = mid([0.4, 0.44, 0.6], [0.62, 0.72, 0.8], day);
    const sun = unit([0.55, 1.1 - low * 0.35, 0.72]);

    gl.useProgram(ground.p);
    gl.disable(gl.DEPTH_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(ground.u.m, false, m);
    gl.uniform1f(ground.u.move, move % 36);
    gl.uniform1f(ground.u.wide, wide);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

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
    for (const p of trees(move, wide)) put(p, false);
    for (const p of parts) put(p, true);
  }

  function step(now) {
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    phase += PACE[kind] * dt;
    move += SPEED[kind] * dt;
    spin *= Math.exp(-dt * 5);
    draw();
    frame = requestAnimationFrame(step);
  }
  function run() {
    cancelAnimationFrame(frame);
    last = 0;
    if (seen && !paused && !still() && !document.hidden) frame = requestAnimationFrame(step);
    else { spin = 0; draw(); }
  }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; run(); }).observe(canvas);
  new ResizeObserver(() => draw()).observe(canvas);
  document.addEventListener('visibilitychange', run);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(frame); });
  canvas.addEventListener('webglcontextrestored', () => { setup(); run(); });

  return {
    set(next) { if (next !== kind) { kind = next; if (!still()) spin = -Math.PI * 2; run(); } },
    light(h) { hour = h; if (!frame) draw(); },
    pause(on) { paused = on; run(); },
    calm(test) { still = test; run(); },
  };
}
