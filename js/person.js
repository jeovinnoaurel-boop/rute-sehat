// Pemandangan 3D di halaman depan: langit, bukit, lintasan, pohon, dan karakter yang bergerak.
// Bentuknya dari data/runner.bin.gz (tools/build-runner.py), geraknya dari js/runner.js.
import { createRig, loadModel, move, mul, grow, rotY } from './runner.js';

const TOP = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
const COUNT = 25;
const SKIN = `
layout(location = 0) in vec3 p; layout(location = 1) in vec2 j; layout(location = 2) in vec4 n; layout(location = 3) in vec4 c; layout(location = 4) in vec4 k;
uniform vec4 bones[${COUNT * 3}];
vec3 skin(vec4 q) {
  int a = int(j.x) * 3, b = int(j.y) * 3;
  vec4 x = mix(bones[a], bones[b], k.x), y = mix(bones[a + 1], bones[b + 1], k.x), z = mix(bones[a + 2], bones[b + 2], k.x);
  return vec3(dot(x, q), dot(y, q), dot(z, q));
}`;
const VERT = `${SKIN}
uniform mat4 m, sunView;
out vec3 at, normal, near, bind; out vec4 paint; out vec3 stuff;
void main() {
  at = skin(vec4(p / 512., 1.)); normal = skin(vec4(n.xyz, 0.));
  paint = c; stuff = k.yzw; bind = p / 512.; near = (sunView * vec4(at + normalize(normal) * .22, 1.)).xyz * .5 + .5;
  gl_Position = m * vec4(at, 1.);
}`;
const DEPTH = `${SKIN}
uniform mat4 sunView; void main() { gl_Position = sunView * vec4(skin(vec4(p / 512., 1.)), 1.); }`;
const FRAG = `
in vec3 at, normal, near, bind; in vec4 paint; in vec3 stuff; out vec4 o;
uniform highp sampler2DShadow shade;
uniform vec3 sun, eye, light, sky, ground, haze, back; uniform float shaded;
// Pita di antara dua batas, tepinya selebar satu piksel.
float band(float x, float w, float a, float b) { return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)); }
float hash(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }
float puff(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec2 a = i.xy + i.z * vec2(37., 17.), b = a + vec2(37., 17.);
  return mix(mix(mix(hash(a), hash(a + vec2(1., 0.)), f.x), mix(hash(a + vec2(0., 1.)), hash(a + 1.), f.x), f.y), mix(mix(hash(b), hash(b + vec2(1., 0.)), f.x), mix(hash(b + vec2(0., 1.)), hash(b + 1.), f.x), f.y), f.z); }
vec3 lin(vec3 x) { return x * x * (x * .305 + .682) + x * .0125; }
void main() {
  vec3 n = normalize(normal), v = normalize(eye - at), base = lin(paint.rgb);
  float wx = fwidth(bind.x) * .75 + .0001, wy = fwidth(bind.y) * .75 + .0001;
  float kind = stuff.z, gloss = stuff.x, soft = stuff.y, ao = paint.a, fine = max(wx, wy);
  if (kind > .7) {
    if (kind > .9) {
      base = mix(base, vec3(.017, .037, .125), band(bind.y, wy, 16.9, 19.1));
      base = mix(base, vec3(.96, .10, .06), band(bind.y, wy, 15.9, 16.4));
    } else base = mix(base, vec3(.06, .62, .35), band(bind.x, wx, -.5, .75) * step(3., abs(bind.z)) * step(bind.y, 14.));
    // Pori kain olahraga, hilang sendiri saat terlalu kecil untuk layarnya.
    vec2 g = vec2(bind.y * 9., (bind.x + bind.z) * 9.); float pore = sin(g.x) * sin(g.y);
    base *= 1. - .10 * smoothstep(.35, .8, pore) * (1. - smoothstep(.05, .14, fine));
  } else if (kind > .5) {
    // Helai rambut mengikuti arah sisirannya: turun di sisi, ke belakang di puncak.
    float top = smoothstep(39., 42.5, bind.y);
    float strand = mix(noise(vec2(atan(bind.z, -bind.x - 1.) * 11., bind.y * .32)), noise(vec2(bind.z * 2.4 + bind.y * .9, bind.x * .2)) * .55 + noise(vec2(bind.z * 6.5 + bind.y * 2.2, bind.x * .35)) * .45, top);
    strand = mix(strand, noise(vec2(atan(bind.z, -bind.x - 1.) * 34., bind.y * .5)), .35 * (1. - top));
    base *= .55 + .95 * strand; n = normalize(n + (strand - .5) * .34 * vec3(.2, .6, 1.)); gloss *= .55 + .7 * strand;
  } else if (kind > .3) {
    // Gerumbul daun, dari dekat tampak helainya.
    vec3 q = bind + 60.; float far = 1. - smoothstep(.10, .42, fine), clump = puff(q * .62), leaf = mix(.5, puff(q * vec3(2.6, 3.4, 2.6)), far);
    n = normalize(n + (vec3(puff(q * 1.35 + 11.), puff(q * 1.35 + 23.), puff(q * 1.35 + 41.)) - .5) * mix(.35, .8, far) + (leaf - .5) * vec3(.2, .7, .2));
    base *= .70 + .22 * clump + .46 * leaf; ao *= .82 + .3 * clump;
  }
  float nl = dot(n, sun), lit = 1.;
  if (shaded > .5) {
    lit = 0.; float spread = .0009, turn = hash(gl_FragCoord.xy) * 6.283;
    for (int i = 0; i < 12; i++) { float r = sqrt((float(i) + .5) / 12.), a = float(i) * 2.4 + turn; lit += textureLod(shade, vec3(near.xy + vec2(cos(a), sin(a)) * r * spread * 1.6, near.z - .0012), 0.); }
    lit /= 12.;
  }
  float wrap = .12 + .3 * soft, d = clamp((nl + wrap) / (1. + wrap), 0., 1.);
  d *= mix(1., lit, smoothstep(-.05, .15, nl));
  vec3 warm = mix(vec3(1.), vec3(1.25, .82, .7), soft * (1. - smoothstep(0., .45, d)));
  vec3 around = mix(ground, sky, n.y * .5 + .5) * mix(vec3(ao), pow(vec3(ao), vec3(.72, .95, 1.05)), soft);
  float nv = max(dot(n, v), 0.), rim = pow(1. - nv, 3.5);
  vec3 h = normalize(sun + v); float power = exp2(2. + gloss * 7.5), shine = pow(max(dot(n, h), 0.), power) * (power + 8.) * .012 * gloss * lit;
  vec3 r = reflect(-v, n), env = mix(ground, sky * 1.25, smoothstep(-.25, .5, r.y));
  vec3 c = base * (light * d * warm + around) + light * shine + env * (.04 + .5 * rim) * gloss * gloss * ao;
  c += back * rim * (.25 + .75 * smoothstep(-.3, .8, n.y)) * (.4 + .6 * ao);
  c = c * (1. + c * .09) / (1. + c * .42) * 1.12;
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  o = vec4(mix(c, haze, smoothstep(255., 620., distance(eye, at))) + (hash(gl_FragCoord.xy + 9.) - .5) / 255., 1.);
}`;
const BLOB = 'layout(location = 0) in vec2 q; uniform mat4 m; uniform vec4 spot; out vec2 v; void main() { v = q; gl_Position = m * vec4(spot.x + q.x * spot.w, .02, spot.y + q.y * spot.w * .8, 1.); }';
const BLUR = 'in vec2 v; out vec4 o; uniform float dark; void main() { float d = max(0., 1. - length(v)); o = vec4(0., 0., 0., d * d * (3. - 2. * d) * dark); }';
// Langit, bukit, dan tanah dihitung per piksel dari arah pandang kamera.
const FULL = 'layout(location = 0) in vec2 q; out vec2 v; void main() { v = q; gl_Position = vec4(q, 0., 1.); }';
const SCENE = `out vec4 o;
in vec2 v;
uniform vec2 shift, inv, size, orb;
uniform vec3 cx, cy, cz, eye, top, low, land, foot, glow, disc;
uniform highp sampler2DShadow shade; uniform mat4 sunView; uniform float dark;
uniform float horizon, night, cloud, move, time, radius, unit_, quiet;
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
      float n = noise(p) * .5 + noise(p * 2.1 + 3.) * .26 + noise(p * 4.3) * .14 + noise(p * 9.1 + 5.) * .07 + noise(p * 19.) * .03;
      c = mix(c, mix(low, vec3(1.), .16), smoothstep(.42, .75, n) * cloud * .7 * (1. - smoothstep(.35, .8, up)));
    }
    float a = k.x + move * .00016;
    float one = .026 + .010 * sin(a * 9. + .6) + .006 * sin(a * 21.), two = .014 + .005 * sin(a * 15. + 2.) + .006 * sin(a * 37.);
    c = mix(c, mix(low, land, .38), 1. - smoothstep(one - .0012, one + .0012, d.y));
    // Gedung memudar di belakang teks pada layar lebar.
    float show = smoothstep(quiet - .12, quiet + .22, v.x);
    for (int i = 0; i < 2 && show > 0.; i++) {
      float f = float(i), wide = 52. - f * 17., q = a * wide + f * 31.7, id = floor(q), s = hash(vec2(id, 3. + f * 9.)), inside_ = fract(q);
      float tall = (.026 + .034 * s * s) * (1. - f * .2) * smoothstep(.12, .3, hash(vec2(id, 8.))), gap = .06 + .1 * hash(vec2(id, 5.));
      if (d.y < tall && inside_ > gap && inside_ < 1. - gap) {
        vec2 win = vec2(inside_ * (5. + floor(s * 4.)), d.y * 420.), cell = floor(win); win = fract(win);
        float pane = step(.22, win.x) * step(win.x, .78) * step(.3, win.y) * step(win.y, .8), on = step(.62, hash(cell + id * 3.1));
        vec3 wall = mix(low, land, .24 + f * .16);
        c = mix(c, mix(wall, mix(wall * .9, vec3(1., .84, .5), night * on), pane * (.3 + .5 * night * on)), show);
      }
    }
    c = mix(c, mix(low, land, .66), 1. - smoothstep(two - .0012, two + .0012, d.y));
  } else {
    float t = -eye.y / d.y; vec2 w = (eye + d * t).xz;
    float soft = t * .0016, near = 1. - smoothstep(320., 760., t);
    vec2 at = vec2(w.x + move, w.y); float grain = max(fwidth(w.x), fwidth(w.y) * .35);
    // Rumput: bercak besar, rumpun, lalu helai yang hanya digambar kalau layarnya cukup rapat.
    float blade = mix(.5, noise(at * vec2(3.2, 1.1)), 1. - smoothstep(.10, .45, grain));
    vec3 g = land * (1. + .07 * smoothstep(-.2, .2, sin(at.x * .09)) * near) * (.80 + .16 * noise(at * .11) + .12 * noise(at * .55) * near + .18 * blade);
    float z = abs(w.y), x = fract((w.x + move) / 60.) * 60. - 30.;
    float road = 1. - smoothstep(18.6 - soft, 18.6 + soft, z);
    vec3 brick = vec3(.80, .40, .29) * (.34 + 1.05 * dot(land, vec3(.35, .5, .15))) * (.90 + .1 * noise(at * 1.7) * near + .12 * mix(.5, noise(at * 7.), 1. - smoothstep(.05, .2, grain)));
    g = mix(g, brick, road * .92);
    float edge = 1. - smoothstep(.3, .35 + soft, abs(z - 17.4));
    float dash = (1. - smoothstep(.28, .33 + soft, z)) * (1. - smoothstep(12., 12.3 + soft, abs(x)));
    g = mix(g, vec3(1.), max(edge * .55, dash * .4) * near);
    if (dot(w, w) < 5200.) {
      vec3 q = (sunView * vec4(w.x, 0., w.y, 1.)).xyz * .5 + .5; float sum = 0., far = .0012 + .0022 * smoothstep(4., 60., length(w));
      float turn = hash(gl_FragCoord.xy) * 6.283; mat2 r = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
      for (int i = 0; i < 12; i++) { float k = sqrt((float(i) + .5) / 12.); float a = float(i) * 2.4; sum += textureLod(shade, vec3(q.xy + r * vec2(cos(a), sin(a)) * k * far * 2.2, q.z - .002), 0.); }
      g *= 1. - dark * (1. - sum / 12.);
    }
    c = mix(g, mix(low, land, .66), smoothstep(360., 1500., t));
    c = mix(foot, c, smoothstep(0., .62, (v.y + 1.) / (horizon + 1.)));
  }
  // Butiran setengah tingkat warna, supaya gradasi langit tidak bergaris.
  o = vec4(c + (hash(gl_FragCoord.xy) - .5) / 255., 1.);
}`;
const RAIN = `out vec4 o;
in vec2 v; uniform vec2 size; uniform float time, rain, unit_;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  vec2 p = v * .5 * size / unit_; p.x += p.y * .16; float a = 0.;
  for (int i = 0; i < 2; i++) {
    float f = float(i), wide = 15. + f * 9., col = floor(p.x / wide), h = hash(col + f * 57.);
    float y = fract((p.y + time * (560. + 260. * h)) / (210. + 130. * h) + h);
    a += (1. - smoothstep(.35, .95, abs(fract(p.x / wide) * wide - wide * (.25 + .5 * h)))) * smoothstep(.0, .02, y) * (1. - smoothstep(.02, .15, y)) * (.42 - f * .14);
  }
  o = vec4(a * rain * .75);
}`;

const mid = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const lin = (c) => c.map((v) => v ** 2.2);
const ease = (t) => t * t * (3 - 2 * t);
const clamp = (v) => Math.min(1, Math.max(0, v));

// Pohon dan semak di belakang lintasan. Muncul dan hilang di luar tepi layar.
const SPAN = 16 * 47;
const FOREST = Array.from({ length: 24 }, (_, i) => i < 16
  ? { kind: i % 3 === 1 ? 'treeB' : 'treeA', x: i * 47 + ((i * 53) % 29), z: -[50, 96, 66, 150, 80, 210, 58, 122][i % 8] - ((i * 31) % 13), size: [0.92, 1.15, 0.8, 1.3, 1, 1.45, 0.74, 1.15][i % 8], turn: i * 1.7 }
  : { kind: 'bush', x: (i - 16) * 94 + ((i * 37) % 41), z: -30 - ((i * 17) % 22), size: 0.7 + ((i * 7) % 5) * 0.12, turn: i * 2.3 });

// Kamera tetap. Yang diatur adalah skala (piksel per satuan) dan letak orangnya di layar.
const AWAY = 230;
// Ketajaman menyesuaikan perangkat. Turun hanya kalau penurunan itu memang membuat geraknya lebih lancar:
// mode hemat daya membatasi layar ke 30 gambar per detik, dan gambar yang lebih buram tidak mengubahnya.
export function createSharpness() {
  let [value, from, before, tries, good, need, held] = [1, 1, 0, 0, 0, 8, 0];
  return {
    get value() { return value; },
    // Rata-rata jarak antargambar dalam milidetik, sekali tiap 45 gambar.
    feed(gap) {
      if (tries) {
        if (gap < before * 0.88) tries = 0;
        else if (tries < 2 && value > 0.5) { tries++; value *= 0.8; return; }
        else { [value, tries, held] = [from, 0, before]; return; }
      }
      if (held && gap < held * 1.3 && gap > held * 0.75) return;
      held = 0;
      if (gap > 20) {
        if (value <= 0.5) return;
        if (good < 0) need = Math.min(need * 3, 200);
        [from, before, tries, good] = [value, gap, 1, 0];
        value *= 0.8;
      } else if (value < 1 && ++good >= need) { value = Math.min(1, value / 0.8); good = -3; }
    },
  };
}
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
// Pandangan dari matahari untuk peta bayangan, cukup untuk karakter dan sepedanya.
function sunCamera(sun) {
  const x = unit(cross([0, 1, 0], sun));
  const y = cross(sun, x);
  const c = [0, 22, 0];
  const s = 1 / 36;
  return new Float32Array([x[0] * s, y[0] * s, -sun[0] / 70, 0, x[1] * s, y[1] * s, -sun[1] / 70, 0, x[2] * s, y[2] * s, -sun[2] / 70, 0, -dot(x, c) * s, -dot(y, c) * s, dot(sun, c) / 70, 1]);
}

export function createPerson(canvas, stage) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, TOP + src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join());
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(p, i); u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); }
    return { p, u };
  };
  const SIZE = 2048;
  let solid, depth, backdrop, rainfall, blob, quad, vao, flat, map, frameTo;
  let [model, rig] = [null, null];
  const upload = () => {
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, model.data, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, model.index, gl.STATIC_DRAW);
    [[3, gl.SHORT, false, 0], [2, gl.UNSIGNED_BYTE, false, 6], [4, gl.BYTE, true, 8], [4, gl.UNSIGNED_BYTE, true, 12], [4, gl.UNSIGNED_BYTE, true, 16]].forEach(([n, type, norm, at], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, type, norm, 20, at);
    });
    gl.bindVertexArray(null);
  };
  const setup = () => {
    solid = program(VERT, FRAG);
    depth = program(DEPTH, 'void main() {}');
    backdrop = program(FULL, SCENE);
    rainfall = program(FULL, RAIN);
    blob = program(BLOB, BLUR);
    flat = gl.createVertexArray();
    gl.bindVertexArray(flat);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad = gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    map = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, SIZE, SIZE);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    frameTo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frameTo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (model) upload();
  };
  try { setup(); } catch (e) { console.warn('Pemandangan 3D tidak aktif:', e); return null; }

  let [kind, shown, phase, roll, trail, hour, last, frame, seen, paused, time] = ['lari', 'lari', 0.12, 0, 0, 9, 0, 0, true, false, 0];
  let air = { top: [22, 93, 134], low: [31, 115, 145], land: [33, 107, 79], foot: [12, 58, 45], cloud: 0, rain: 0 };
  let framing = null;
  const coarse = matchMedia('(pointer: coarse)');
  let [round, rounding] = [0, 0];
  let still = () => false;
  const sharp = createSharpness();
  let [slow, counted] = [0, -40];
  // share: 0 jalan sampai 1 lari. swap: lompatan saat ganti ke atau dari sepeda. enter: saat karakter baru muncul.
  let [share, swap, enter, cheer, blinkAt, blink, lookAt, look] = [1, 1, 0, 9, 2.4, 0, 5, 0];

  // Orang mengisi ruang kosong di antara teks dan tombol, di mana pun ruang itu berada.
  function target() {
    const [c, r] = [canvas.getBoundingClientRect(), stage.getBoundingClientRect()];
    const scale = Math.min(r.height / 52, r.width / (kind === 'sepeda' ? 44 : 36), 11.5);
    return [scale, r.left - c.left + r.width / 2, r.bottom - c.top - scale * 25.5];
  }

  const speed = () => (shown === 'sepeda' ? rig.speed.sepeda : rig.speed.jalan + (rig.speed.lari - rig.speed.jalan) * share);
  const rate = () => (shown === 'sepeda' ? rig.rate.sepeda : rig.rate.jalan + (rig.rate.lari - rig.rate.jalan) * share);

  function posture() {
    const hop = Math.sin(Math.PI * swap);
    const wave = cheer < 1.15 ? ease(clamp(cheer / 0.16)) * ease(clamp((1.15 - cheer) / 0.25)) : 0;
    const jump = cheer < 0.75 ? Math.sin(Math.PI * clamp((cheer - 0.1) / 0.6)) : 0;
    // Badan sedikit memendek saat menapak dan memanjang saat melayang.
    const beat = shown === 'sepeda' ? 0 : Math.cos(Math.PI * 4 * (phase - 0.09)) * (0.012 + 0.02 * share);
    const born = enter < 1 ? 1 + 2.4 * (enter - 1) ** 3 + 1.4 * (enter - 1) ** 2 : 1;
    const tall = born * (1 - beat + 0.09 * hop + 0.05 * jump - (swap < 0.12 ? 0.12 * Math.sin((Math.PI * swap) / 0.12) : 0));
    const wide = born * (1 + beat * 0.6 - 0.05 * hop);
    const root = mul(mul(move(0, hop * 9 + jump * 6 * (shown === 'sepeda' ? 0.4 : 1), 0), rotY(-Math.PI * 2 * ease(swap))), grow(Math.max(wide, 0.001), Math.max(tall, 0.001), Math.max(wide, 0.001)));
    const bounce = Math.sin(Math.PI * 4 * (phase - 0.2));
    const face = -0.62 * look - 0.5 * wave;
    return rig.pose(shown, phase, root, {
      time, roll, cheer: wave, look: face, nod: 0.05 * wave, tilt: 0.06 * Math.sin(time * 0.9) + 0.1 * look,
      blink, mouth: shown === 'sepeda' ? 0.8 : 0.72 + 0.3 * share * (0.5 + 0.5 * Math.sin(Math.PI * 4 * phase)) + 0.35 * wave,
      tuft: shown === 'sepeda' ? 0 : -(0.05 + 0.15 * bounce) * (0.35 + 0.65 * share), tuftSide: 0.07 * Math.sin(Math.PI * 2 * phase),
    }, share);
  }

  function draw(dt = 0) {
    const [cw, ch] = [canvas.clientWidth, canvas.clientHeight];
    if (!cw || !ch || gl.isContextLost()) return;
    // Sebanyak piksel layarnya. Layar komputer yang kurang rapat digambar lebih besar lalu dikecilkan, supaya tepinya halus.
    const dense = devicePixelRatio || 1;
    const ratio = Math.min(3, Math.max(dense, coarse.matches ? 1 : 2), Math.sqrt((coarse.matches ? 3.2e6 : 4.2e6) / (cw * ch))) * sharp.value;
    const [w, h] = [Math.round(cw * ratio), Math.round(ch * ratio)];
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; framing = null; }
    const goal = target();
    rounding = dt ? rounding + (round - rounding) * (1 - Math.exp(-dt * 9)) : round;
    framing = framing && dt ? mid(framing, goal, 1 - Math.exp(-dt * 7)) : goal;
    const [scale, px, py] = framing;
    const shift = [(px / cw) * 2 - 1, 1 - (py / ch) * 2];
    const cam = camera(0.62 + Math.sin(time * 0.35) * 0.1 - rounding * 1.15, cw, ch, scale, shift);
    const { m, eye } = cam;
    // Cahaya mengikuti jam: hangat saat matahari rendah, redup seperti lampu taman saat malam.
    const day = clamp(Math.min((hour - 5) / 1.5, (18.8 - hour) / 1.5));
    const low = 1 - clamp(Math.min((hour - 5.5) / 3, (18.5 - hour) / 3));
    const part = (c) => c.map((v) => v / 255);
    const [low3, land3, top3] = [part(air.low), part(air.land), part(air.top)];
    const grey = air.cloud * 0.45;
    const light = mid(mid([1.15, 1.0, 0.95], mid([2.5, 2.32, 2.05], [2.75, 1.75, 1.05], low), day), [1.35, 1.42, 1.5], grey);
    const sky = mid(mid([0.36, 0.42, 0.66], [0.62, 0.78, 1.0], day), lin(low3).map((v) => v * 1.4 + 0.18), 0.4);
    const ground = lin(land3).map((v, i) => v * 0.9 + [0.1, 0.1, 0.08][i]);
    const back = mid([0.24, 0.36, 0.6], mid([0.4, 0.5, 0.55], [0.95, 0.5, 0.25], low), day);
    const sun = unit([0.72, 1.12 - low * 0.32, 0.62]);
    const sunView = sunCamera(sun);
    const visible = rig && enter > 0;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    const groups = shown === 'sepeda' ? ['body', 'bike'] : ['body', 'free'];
    const paintBody = () => groups.forEach((g) => { const [from, n] = model.ranges[g]; gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_SHORT, from * 2); });
    gl.bindFramebuffer(gl.FRAMEBUFFER, frameTo);
    gl.viewport(0, 0, SIZE, SIZE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    let bones = null;
    if (visible) {
      bones = posture();
      gl.useProgram(depth.p);
      gl.uniformMatrix4fv(depth.u.sunView, false, sunView);
      gl.uniform4fv(depth.u.bones, bones);
      gl.bindVertexArray(vao);
      paintBody();
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(backdrop.p);
    gl.bindVertexArray(flat);
    const g = backdrop.u;
    gl.uniformMatrix4fv(g.sunView, false, sunView);
    gl.uniform1f(g.dark, 0.3 + 0.2 * day * (1 - air.cloud * 0.5));
    gl.uniform2fv(g.shift, shift);
    gl.uniform2fv(g.inv, cam.inv);
    gl.uniform2f(g.size, w, h);
    // Bulan atau matahari di samping kepala, tidak pernah di belakang teks.
    const room = stage.clientWidth;
    gl.uniform2f(g.orb, ((px + room * 0.31) / cw) * 2 - 1, 1 - ((stage.getBoundingClientRect().top - canvas.getBoundingClientRect().top + Math.min(30, scale * 4.2)) / ch) * 2);
    const left = stage.getBoundingClientRect().left - canvas.getBoundingClientRect().left;
    gl.uniform1f(g.quiet, left > cw * 0.3 ? (left / cw) * 2 - 1 : -3);
    gl.uniform1f(g.radius, Math.min(30, scale * 4.2) * ratio);
    gl.uniform3fv(g.disc, day > 0.5 ? mid([1, 0.95, 0.78], [1, 0.78, 0.5], low) : [0.95, 0.94, 0.88]);
    gl.uniform3fv(g.cx, cam.x);
    gl.uniform3fv(g.cy, cam.y);
    gl.uniform3fv(g.cz, cam.z);
    gl.uniform3fv(g.eye, eye);
    gl.uniform3fv(g.top, top3);
    gl.uniform3fv(g.low, low3);
    gl.uniform3fv(g.land, land3);
    gl.uniform3fv(g.foot, part(air.foot));
    gl.uniform3fv(g.glow, [0.62, 0.3, 0.12].map((v) => v * low * day * (1 - air.cloud * 0.6)));
    gl.uniform1f(g.horizon, cam.horizon);
    gl.uniform1f(g.night, 1 - day);
    gl.uniform1f(g.cloud, air.cloud);
    gl.uniform1f(g.move, trail % 60000);
    gl.uniform1f(g.time, time);
    gl.uniform1f(g.unit_, ratio);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (visible) {
      // Di layar lebar pohon mengecil sebelum masuk ke belakang teks.
      const edge = px - room / 2;
      const size = (x, z) => {
        if (edge < cw * 0.3) return 1;
        const sx = (((m[0] * x + m[4] * 12 + m[8] * z + m[12]) / (m[3] * x + m[7] * 12 + m[11] * z + m[15]) + 1) / 2) * cw;
        return ease(clamp((sx - edge - 40) / 110));
      };
      const forest = FOREST.map((t) => {
        const x = ((((t.x - trail) % SPAN) + SPAN) % SPAN) - SPAN / 2;
        return { ...t, x, size: t.size * size(x, t.z) };
      }).filter((t) => t.size > 0.02);
      gl.enable(gl.BLEND);
      gl.useProgram(blob.p);
      gl.uniformMatrix4fv(blob.u.m, false, m);
      gl.uniform1f(blob.u.dark, 0.34);
      for (const t of forest) { gl.uniform4f(blob.u.spot, t.x - 2 * t.size, t.z - 1, 0, (t.kind === 'bush' ? 9 : 13) * t.size); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);

      const { u } = solid;
      gl.useProgram(solid.p);
      gl.bindVertexArray(vao);
      gl.uniformMatrix4fv(u.m, false, m);
      gl.uniformMatrix4fv(u.sunView, false, sunView);
      for (const [k, v] of Object.entries({ sun, eye, light, sky, ground, back, haze: mid(low3, land3, 0.6) })) gl.uniform3fv(u[k], v);
      gl.uniform1f(u.shaded, 0);
      const spare = new Float32Array(COUNT * 12);
      for (const t of forest) {
        const sway = 0.012 * Math.sin(time * 1.3 + t.turn);
        const [c, s] = [Math.cos(t.turn) * t.size, Math.sin(t.turn) * t.size];
        spare.set([c, sway * t.size, s, t.x, 0, t.size, 0, 0, -s, 0, c, t.z], rig.id.none * 12);
        gl.uniform4fv(u.bones, spare);
        const [from, n] = model.ranges[t.kind];
        gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_SHORT, from * 2);
      }
      gl.uniform1f(u.shaded, 1);
      gl.uniform4fv(u.bones, bones);
      paintBody();
      gl.disable(gl.DEPTH_TEST);
    }

    if (air.rain > 0) {
      gl.enable(gl.BLEND);
      gl.useProgram(rainfall.p);
      gl.bindVertexArray(flat);
      gl.uniform2f(rainfall.u.size, w, h);
      gl.uniform1f(rainfall.u.time, time);
      gl.uniform1f(rainfall.u.rain, air.rain);
      gl.uniform1f(rainfall.u.unit_, ratio);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
  }

  // Menuju pilihan yang baru: lari dan jalan melebur, sepeda lewat satu lompatan berputar.
  function settle(dt) {
    const goal = kind === 'jalan' ? 0 : 1;
    if (kind !== 'sepeda' && shown !== 'sepeda') share += (goal - share) * (1 - Math.exp(-dt * 6));
    if (swap < 1) {
      const before = swap;
      swap = Math.min(1, swap + dt / 0.72);
      if (before < 0.5 && swap >= 0.5) { shown = kind; share = goal; }
    }
  }

  function step(now) {
    const gap = now - (last || now);
    const dt = Math.min(0.05, gap / 1000);
    if (rig && gap > 0 && gap < 120 && ++counted > 0) {
      slow += gap;
      if (counted === 45) {
        sharp.feed(slow / 45);
        [slow, counted] = [0, -8];
      }
    }
    last = now;
    time += dt;
    if (rig) {
      settle(dt);
      enter = Math.min(1, enter + dt / 0.55);
      cheer += dt;
      phase = (phase + rate() * dt) % 1;
      trail += speed() * dt;
      roll = (roll + (rig.speed.sepeda / 6.4) * dt) % (Math.PI * 2);
      if (time > blinkAt + 0.17) blinkAt = time + 1.6 + Math.random() * 3.4;
      blink = time > blinkAt ? Math.sin((Math.PI * (time - blinkAt)) / 0.17) : 0;
      if (time > lookAt + 2) lookAt = time + 5 + Math.random() * 6;
      look += ((time > lookAt ? 1 : 0) - look) * (1 - Math.exp(-dt * 5));
    }
    draw(dt);
    frame = requestAnimationFrame(step);
  }
  function run() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    if (seen && !paused && !still() && !document.hidden) frame = requestAnimationFrame(step);
    else { swap = 1; shown = kind; share = kind === 'jalan' ? 0 : 1; if (rig) enter = 1; draw(); }
  }
  loadModel(new URL('../data/runner.bin.gz', import.meta.url)).then((next) => {
    model = next;
    rig = createRig(model.bones, model.joints);
    if (!gl.isContextLost()) upload();
    if (!frame) run();
  }).catch((e) => console.warn('Karakter 3D tidak termuat:', e));
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; run(); }).observe(canvas);
  const sized = new ResizeObserver(() => { if (!frame) draw(); });
  sized.observe(canvas);
  sized.observe(stage);
  document.addEventListener('visibilitychange', run);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(frame); });
  canvas.addEventListener('webglcontextrestored', () => { setup(); run(); });

  return {
    set(next) {
      if (next === kind) return;
      const ride = next === 'sepeda' || kind === 'sepeda';
      kind = next;
      if (ride && frame) swap = swap < 0.5 ? swap : 0;
      if (!frame) run();
    },
    // Warna langit dan tanah 0 sampai 255, awan dan hujan 0 sampai 1.
    light(h, next) { hour = h; air = next; if (!frame) draw(); },
    // 0 di atas halaman, 1 setelah satu layar digulir.
    orbit(part) { round = part; if (!frame) draw(); },
    pause(on) { paused = on; run(); },
    calm(test) { still = test; run(); },
    // Melompat dan mengangkat tangan saat diketuk.
    cheer() { if (frame && cheer > 1.15) cheer = 0; },
    // Untuk tes: bekukan pada satu fase.
    freeze(p, next = {}) { cancelAnimationFrame(frame); frame = 0; phase = p; enter = swap = 1; shown = kind; share = kind === 'jalan' ? 0 : 1; if (next.cheer) cheer = next.cheer; if (next.turn !== undefined) { round = next.turn; } blink = next.blink ?? 0; look = next.look ?? 0; draw(); },
  };
}
