// Gerakan karakter 3D: sudut sendi per fase langkah menjadi matriks tulang.
// Sumbu: x ke depan, y ke atas, z ke kanan badan.
const RAD = Math.PI / 180;
const TAU = Math.PI * 2;

// Matriks 3x4 per baris: [xx xy xz xt, yx yy yz yt, zx zy zz zt].
export const mul = (a, b) => {
  const o = new Array(12);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0);
  return o;
};
export const move = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];
export const grow = (x, y = x, z = x) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0];
const rotX = (a) => { const [c, s] = [Math.cos(a), Math.sin(a)]; return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]; };
export const rotY = (a) => { const [c, s] = [Math.cos(a), Math.sin(a)]; return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]; };
const rotZ = (a) => { const [c, s] = [Math.cos(a), Math.sin(a)]; return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]; };
export const apply = (m, [x, y, z]) => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Putaran terpendek dari arah a ke arah b.
function aim(a, b) {
  const [f, t] = [unit(a), unit(b)];
  const v = cross(f, t);
  const c = dot(f, t);
  const k = 1 / (1 + Math.max(c, -0.999));
  return [v[0] * v[0] * k + c, v[0] * v[1] * k - v[2], v[0] * v[2] * k + v[1], 0, v[0] * v[1] * k + v[2], v[1] * v[1] * k + c, v[1] * v[2] * k - v[0], 0, v[0] * v[2] * k - v[1], v[1] * v[2] * k + v[0], v[2] * v[2] * k + c, 0];
}

// Lengkung periodik lewat titik kunci [waktu, nilai...]; tangennya Catmull-Rom.
function cycle(times, values) {
  const n = times.length;
  const slope = times.map((t, i) => {
    const [a, b] = [(i + n - 1) % n, (i + 1) % n];
    return (values[b] - values[a]) / (((times[b] - times[a] + 1) % 1) || 1);
  });
  return (t0) => {
    const t = ((t0 % 1) + 1) % 1;
    let i = n - 1;
    while (i > 0 && times[i] > t) i--;
    const j = (i + 1) % n;
    const w = ((times[j] - times[i] + 1) % 1) || 1;
    const u = (((t - times[i] + 1) % 1)) / w;
    const [u2, u3] = [u * u, u * u * u];
    return values[i] * (2 * u3 - 3 * u2 + 1) + slope[i] * w * (u3 - 2 * u2 + u) + values[j] * (3 * u2 - 2 * u3) + slope[j] * w * (u3 - u2);
  };
}

// Satu putaran = dua langkah. Waktu 0 adalah saat kaki kanan menyentuh tanah.
const GAIT = {
  lari: {
    hip: cycle([0, 0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88], [40, 32, 6, -27, -24, 20, 60, 58]),
    knee: cycle([0, 0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88], [16, 38, 30, 14, 74, 112, 92, 40]),
    ankle: cycle([0, 0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88], [8, 16, 14, -28, -30, -10, 4, 12]),
    push: 0.36, rise: 2.5, arm: 46, armRest: -8, elbow: 98, elbowSwing: 16, tuck: 15, lean: 9, twist: 13, sway: 0.35, roll: 3, rate: 1.52,
  },
  jalan: {
    hip: cycle([0, 0.15, 0.3, 0.45, 0.55, 0.65, 0.78, 0.9], [25, 18, 4, -13, -19, -5, 21, 29]),
    knee: cycle([0, 0.13, 0.3, 0.45, 0.55, 0.65, 0.76, 0.9], [4, 15, 7, 6, 26, 54, 52, 12]),
    ankle: cycle([0, 0.1, 0.3, 0.45, 0.55, 0.63, 0.74, 0.9], [4, -7, 5, 11, -6, -21, -2, 6]),
    push: 0.6, rise: 0, arm: 27, armRest: 2, elbow: 26, elbowSwing: 10, tuck: 13, lean: 2, twist: 7, sway: 0.8, roll: 2.4, rate: 0.98,
  },
};
const SOLE = [[-2.7, -2.45], [-0.6, -2.6], [3.4, -2.55], [5.6, -1.95]];

export function createRig(names, list) {
  const id = Object.fromEntries(names.map((n, i) => [n, i]));
  const J = Object.fromEntries(names.map((n, i) => [n, list[i]]));
  const off = (n, parent) => { const d = sub(J[n], J[parent]); return move(d[0], d[1], d[2]); };
  const neck = mul(move(0, -0.9, 0), off('head', 'chest'));
  const gap = (a, b) => len(sub(J[b], J[a]));
  const [THIGH, SHIN, UPPER, FORE] = [gap('legR', 'shinR'), gap('shinR', 'footR'), gap('armR', 'foreR'), gap('foreR', 'handR')];

  // Tinggi pinggul supaya telapak terendah selalu tepat di tanah, ditambah lompatan saat melayang.
  const table = {};
  for (const kind in GAIT) {
    const g = GAIT[kind];
    const N = 96;
    const foot = (t) => {
      const hip = g.hip(t) * RAD - g.lean * 0.35 * RAD;
      const knee = hip - g.knee(t) * RAD;
      const toe = knee + g.ankle(t) * RAD;
      const at = [Math.sin(hip) * THIGH + Math.sin(knee) * SHIN, -Math.cos(hip) * THIGH - Math.cos(knee) * SHIN];
      return { x: at[0], y: Math.min(...SOLE.map(([x, y]) => at[1] + Math.sin(toe) * x + Math.cos(toe) * y)) };
    };
    const legDrop = J.hips[1] - J.legR[1];
    let h = Array.from({ length: N }, (_, i) => -Math.min(foot(i / N).y, foot(i / N + 0.5).y) + legDrop);
    if (g.rise) h = h.map((v, i) => {
      const t = ((i / N) % 0.5) / 0.5;
      const a = g.push / 0.5;
      if (t < a) return v;
      const u = (t - a) / (1 - a);
      const [from, to] = [h[Math.round(N * g.push)], h[0]];
      return from + (to - from) * u + g.rise * 4 * u * (1 - u);
    });
    for (let k = 0; k < 3; k++) h = h.map((v, i) => (h[(i + N - 1) % N] + 2 * v + h[(i + 1) % N]) / 4);
    // Tanah bergerak secepat telapak yang menapak, jadi kaki tidak terlihat meluncur.
    const [a, b] = g.rise ? [0.06, 0.3] : [0.08, 0.42];
    table[kind] = { h, speed: ((foot(a).x - foot(b).x) / (b - a)) * g.rate, foot };
  }
  const height = (kind, t) => {
    const { h } = table[kind];
    const u = (((t % 1) + 1) % 1) * h.length;
    const i = Math.floor(u);
    return h[i % h.length] + (h[(i + 1) % h.length] - h[i % h.length]) * (u - i);
  };

  const out = new Float32Array(names.length * 12);
  const world = {};
  const put = (n, m) => {
    world[n] = m;
    const j = J[n];
    const o = id[n] * 12;
    for (let r = 0; r < 3; r++) {
      const k = r * 4;
      out[o + k] = m[k]; out[o + k + 1] = m[k + 1]; out[o + k + 2] = m[k + 2];
      out[o + k + 3] = m[k + 3] - (m[k] * j[0] + m[k + 1] * j[1] + m[k + 2] * j[2]);
    }
  };
  // Dua tulang menuju satu titik; sendi tengahnya menghadap ke arah pole.
  function reach(a, b, c, target, pole, end) {
    const base = apply(world[a.up], sub(J[a.n], J[a.up]));
    let d = sub(target, base);
    const [l1, l2] = [a.l, b.l];
    const dist = Math.min(len(d), (l1 + l2) * 0.998);
    d = unit(d);
    const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
    const out2 = Math.sqrt(Math.max(l1 * l1 - along * along, 0));
    const p = unit(sub(pole, d.map((v) => v * dot(pole, d))));
    const midp = base.map((v, i) => v + d[i] * along + p[i] * out2);
    const tip = base.map((v, i) => v + d[i] * dist);
    put(a.n, mul(move(...base), aim(sub(J[b.n], J[a.n]), sub(midp, base))));
    put(b.n, mul(move(...midp), aim(sub(J[c], J[b.n]), sub(tip, midp))));
    put(c, mul(move(...tip), end));
  }

  function face(head, s) {
    put('head', head);
    put('eyes', mul(mul(head, off('eyes', 'head')), grow(1, Math.max(0.07, 1 - s.blink), 1)));
    put('mouth', mul(mul(head, off('mouth', 'head')), grow(1, s.mouth, 0.96 + s.mouth * 0.04)));
    put('tuft', mul(mul(head, off('tuft', 'head')), mul(rotZ(s.tuft), rotY(s.tuftSide))));
  }

  // root: letak, putaran, dan pegas badan secara keseluruhan.
  function onFoot(t, root, s, share) {
    const mix = (f) => (share <= 0 ? f(GAIT.jalan, 'jalan') : share >= 1 ? f(GAIT.lari, 'lari') : f(GAIT.jalan, 'jalan') * (1 - share) + f(GAIT.lari, 'lari') * share);
    const val = (k) => mix((g) => g[k]);
    const wave = Math.cos(TAU * (t - 0.02));
    const twist = val('twist') * RAD * wave;
    const lean = -val('lean') * RAD;
    const y = mix((g, k) => height(k, t));
    const sway = val('sway') * Math.sin(TAU * (t + 0.02));
    const hips = mul(mul(root, move(0, y, sway)), mul(rotY(twist * 0.6), mul(rotZ(lean * 0.35), rotX(val('roll') * RAD * Math.sin(TAU * (t + 0.02))))));
    put('hips', hips);
    const beat = Math.cos(TAU * 2 * (t - 0.1));
    const chest = mul(mul(hips, off('chest', 'hips')), mul(rotY(-twist * 1.5), mul(rotZ(lean * 0.65 - 1.6 * RAD * beat), rotX(-val('roll') * RAD * 1.5 * Math.sin(TAU * (t + 0.02))))));
    put('chest', chest);
    face(mul(mul(chest, neck), mul(rotY(twist * 0.9 + s.look), mul(rotZ(-lean * 0.8 + 2.2 * RAD * beat + s.nod), rotX(s.tilt)))), s);
    for (const [k, shift, side] of [['R', 0, 1], ['L', 0.5, -1]]) {
      const u = t + shift;
      const leg = mul(mul(hips, off(`leg${k}`, 'hips')), mul(rotX(side * 2.5 * RAD), rotZ(mix((g) => g.hip(u)) * RAD)));
      put(`leg${k}`, leg);
      const shin = mul(mul(leg, off(`shin${k}`, `leg${k}`)), rotZ(-mix((g) => g.knee(u)) * RAD));
      put(`shin${k}`, shin);
      put(`foot${k}`, mul(mul(shin, off(`foot${k}`, `shin${k}`)), mul(rotY(-side * 5 * RAD), rotZ(mix((g) => g.ankle(u)) * RAD))));
      const swing = Math.cos(TAU * (u - 0.03));
      const yay = s.cheer;
      const shoulder = (val('armRest') - val('arm') * swing) * RAD * (1 - yay) + (168 + 9 * Math.sin(s.time * 15 + side)) * RAD * yay;
      const tuck = side * (val('tuck') * (1 - yay) - 16 * yay) * RAD;
      const arm = mul(mul(chest, off(`arm${k}`, 'chest')), mul(rotZ(shoulder), rotX(tuck)));
      put(`arm${k}`, arm);
      const bend = (val('elbow') - val('elbowSwing') * swing) * (1 - yay) + 18 * yay;
      const inward = -side * 20 * RAD * share * (1 - yay);
      const fore = mul(mul(arm, off(`fore${k}`, `arm${k}`)), mul(rotY(inward), rotZ(bend * RAD)));
      put(`fore${k}`, fore);
      put(`hand${k}`, mul(mul(fore, off(`hand${k}`, `fore${k}`)), rotZ(8 * RAD)));
    }
  }

  function onBike(t, root, s) {
    const a = -TAU * t;
    const bike = mul(root, rotX(1.1 * RAD * Math.sin(TAU * t)));
    put('frame', mul(bike, off('frame', 'none')));
    for (const n of ['front', 'rear']) put(n, mul(mul(bike, move(...J[n])), rotZ(-s.roll)));
    const crank = mul(mul(bike, move(...J.crank)), rotZ(a));
    put('crank', crank);
    for (const [n, side] of [['pedalR', 1], ['pedalL', -1]]) put(n, mul(mul(crank, move(side * 2.6, 0, side * 3.1)), rotZ(-a + 6 * RAD * Math.sin(a + side))));
    const hips = mul(mul(bike, move(-4.7, 18.3, 0.35 * Math.sin(TAU * t))), mul(rotX(2 * RAD * Math.sin(TAU * t)), rotZ(-13 * RAD)));
    put('hips', hips);
    const chest = mul(mul(hips, off('chest', 'hips')), mul(rotZ((-13 + 0.8 * Math.sin(TAU * 2 * t)) * RAD), rotX(-2.4 * RAD * Math.sin(TAU * t))));
    put('chest', chest);
    face(mul(mul(chest, neck), mul(rotY(s.look), mul(rotZ((22 - 0.8 * Math.sin(TAU * 2 * t)) * RAD + s.nod), rotX(s.tilt)))), s);
    for (const [k, side] of [['R', 1], ['L', -1]]) {
      const p = apply(world[`pedal${k}`], [-1.5, 0.3, -side * 0.15]);
      const tip = (7 + 13 * Math.sin(a + (side < 0 ? Math.PI : 0) - 0.5)) * -RAD;
      const lift = apply(rotZ(tip), [0, 2.55, 0]);
      reach({ up: 'hips', n: `leg${k}`, l: THIGH }, { n: `shin${k}`, l: SHIN }, `foot${k}`, [p[0] + lift[0], p[1] + lift[1], p[2] + lift[2]], apply([...bike.slice(0, 3), 0, ...bike.slice(4, 7), 0, ...bike.slice(8, 11), 0], [1, 0.35, side * 0.12]), mul([...bike.slice(0, 3), 0, ...bike.slice(4, 7), 0, ...bike.slice(8, 11), 0], rotZ(tip)));
      const yay = side < 0 ? s.cheer : 0;
      const grip = apply(bike, [4.4 + yay * 1, 22.2 + yay * 21, side * (5.1 + yay * 6)]);
      const spin = [...bike.slice(0, 3), 0, ...bike.slice(4, 7), 0, ...bike.slice(8, 11), 0];
      reach({ up: 'chest', n: `arm${k}`, l: UPPER }, { n: `fore${k}`, l: FORE }, `hand${k}`, grip, apply(spin, [-0.35, -1, side * 0.9]), mul(spin, rotZ((62 + 80 * yay) * RAD)));
    }
  }

  return {
    out,
    id,
    speed: { lari: table.lari.speed, jalan: table.jalan.speed, sepeda: 74 },
    rate: { lari: GAIT.lari.rate, jalan: GAIT.jalan.rate, sepeda: 1.05 },
    table,
    // share: 0 jalan, 1 lari. Tulang yang tidak dipakai tetap di tempat asalnya.
    pose(kind, t, root, s, share) {
      for (const n of ['frame', 'front', 'rear', 'crank', 'pedalR', 'pedalL', 'none']) if (kind !== 'sepeda' || n === 'none') put(n, mul(root, move(...J[n])));
      if (kind === 'sepeda') onBike(t, root, s);
      else onFoot(t, root, s, share);
      return out;
    },
    at: (n, p) => apply(world[n], p),
    set: put,
  };
}

// Berkas dari tools/build-runner.py: selisih per kolom, dikembalikan ke susunan 20 byte per titik.
let job = null;
export function loadModel(url) {
  job ??= readModel(url).catch((e) => { job = null; throw e; });
  return job;
}
async function readModel(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`model ${res.status}`);
  let buf = await res.arrayBuffer();
  const magic = new Uint8Array(buf, 0, 2);
  // Sebagian server membuka gzip sendiri.
  if (magic[0] === 31 && magic[1] === 139) buf = await new Response(new Response(buf).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const size = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size)));
  const n = head.verts;
  let at = 4 + size;
  const data = new ArrayBuffer(n * 20);
  const [shorts, bytes] = [new Int16Array(data), new Uint8Array(data)];
  for (let c = 0; c < 3; c++, at += n * 2) { const d = new Int16Array(buf, at, n); for (let i = 0, v = 0; i < n; i++) { v += d[i]; shorts[i * 10 + c] = v; } }
  for (let c = 6; c < 20; c++, at += n) { const d = new Uint8Array(buf, at, n); for (let i = 0, v = 0; i < n; i++) { v = (v + d[i]) & 255; bytes[i * 20 + c] = v; } }
  at += at % 2;
  const d = new Int16Array(buf, at, head.index);
  const index = new Uint16Array(head.index);
  for (let i = 0, v = 0; i < d.length; i++) { v = (v + d[i]) & 65535; index[i] = v; }
  return { ...head, data, index };
}
