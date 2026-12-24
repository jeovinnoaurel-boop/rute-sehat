import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRig, loadModel, move } from '../js/runner.js';
import { createSharpness } from '../js/person.js';

globalThis.fetch = async (url) => new Response(readFileSync(url));
const model = await loadModel(new URL('../data/runner.bin.gz', import.meta.url));
const rig = createRig(model.bones, model.joints);
const calm = { blink: 0, mouth: 1, tuft: 0, tuftSide: 0, look: 0, nod: 0, tilt: 0, cheer: 0, time: 0, roll: 0 };
const pose = (kind, t, more = {}) => rig.pose(kind, t, move(0, 0, 0), { ...calm, ...more }, kind === 'jalan' ? 0 : 1);
const sole = (n) => Math.min(...[[-2.7, -2.45], [-0.6, -2.6], [3.4, -2.55], [5.6, -1.95]].map(([x, y]) => rig.at(n, [x, y, 0])[1]));
const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

test('berkas karakter utuh: indeks, tulang, dan bobotnya masuk akal', () => {
  assert.equal(model.data.byteLength, model.verts * 20);
  assert.ok(model.index.every((i) => i < model.verts));
  assert.ok(model.bones.length <= 25);
  const bytes = new Uint8Array(model.data);
  for (let i = 0; i < model.verts; i++) assert.ok(bytes[i * 20 + 6] < model.bones.length && bytes[i * 20 + 7] < model.bones.length);
  const total = Object.values(model.ranges).reduce((s, [, n]) => s + n, 0);
  assert.equal(total, model.index.length);
});

test('telapak tidak menembus tanah, dan saat berjalan selalu ada yang menapak', () => {
  for (const kind of ['lari', 'jalan']) for (let t = 0; t < 1; t += 0.02) {
    pose(kind, t);
    const low = Math.min(sole('footR'), sole('footL'));
    assert.ok(low > -0.5, `${kind} ${t.toFixed(2)}: ${low}`);
    if (kind === 'jalan') assert.ok(low < 0.6, `jalan ${t.toFixed(2)} melayang ${low}`);
  }
  // Lari punya saat melayang, dan itu yang membedakannya dari jalan.
  const lift = Array.from({ length: 50 }, (_, i) => { pose('lari', i / 50); return Math.min(sole('footR'), sole('footL')); });
  assert.ok(Math.max(...lift) > 1.5);
});

test('gerakan berulang mulus tiap putaran', () => {
  for (const kind of ['lari', 'jalan', 'sepeda']) {
    const a = [...pose(kind, 0)];
    const b = [...pose(kind, 1)];
    assert.ok(a.every((v, i) => Number.isFinite(v) && Math.abs(v - b[i]) < 1e-4), kind);
    let before = null;
    for (let t = 0; t <= 1; t += 0.01) {
      pose(kind, t);
      const now = ['handR', 'handL', 'footR', 'footL', 'head'].map((n) => rig.at(n, [0, 0, 0]));
      if (before) now.forEach((p, i) => assert.ok(far(p, before[i]) < 1.6, `${kind} ${t.toFixed(2)} meloncat ${far(p, before[i])}`));
      before = now;
    }
  }
});

test('di sepeda, tangan memegang setang dan kaki di pedal', () => {
  const [thigh, shin] = [['legR', 'shinR'], ['shinR', 'footR']].map(([a, b]) => far(...[a, b].map((n) => model.joints[model.bones.indexOf(n)])));
  for (let t = 0; t < 1; t += 0.05) {
    pose('sepeda', t);
    for (const k of ['R', 'L']) {
      const [hip, knee, foot, pedal, hand] = [`leg${k}`, `shin${k}`, `foot${k}`, `pedal${k}`, `hand${k}`].map((n) => rig.at(n, [0, 0, 0]));
      assert.ok(Math.abs(far(hip, knee) - thigh) < 0.05 && Math.abs(far(knee, foot) - shin) < 0.05, 'panjang tulang berubah');
      assert.ok(far(foot, pedal) < 4.2, `kaki lepas ${far(foot, pedal)}`);
      assert.ok(Math.abs(hand[0] - 4.4) < 0.8 && Math.abs(hand[1] - 22.2) < 0.8, `tangan lepas ${hand}`);
    }
  }
});

test('ketajaman: turun kalau menolong, kembali kalau layarnya memang dibatasi 30 gambar per detik', () => {
  const run = (n, gap, s = createSharpness()) => { const all = []; for (let i = 0; i < n; i++) { s.feed(gap(s.value, i)); all.push(s.value); } return { s, all }; };
  assert.ok(run(60, () => 16.7).all.every((v) => v === 1));
  // Hemat daya: 33 ms berapa pun ketajamannya. Dicoba sebentar, lalu tajam lagi dan tidak dicoba ulang.
  assert.ok(run(200, () => 33.3).all.slice(4).every((v) => v === 1));
  // Perangkat lambat: waktunya mengikuti jumlah piksel, jadi berhenti di ketajaman yang lancar.
  const weak = run(12, (v) => Math.max(16.7, 40 * v * v));
  assert.ok(weak.s.value < 0.75 && weak.s.value >= 0.5, String(weak.s.value));
  // Kalau bebannya hilang, ketajamannya pulih.
  assert.equal(run(60, () => 16.7, weak.s).s.value, 1);
  // Tidak bolak-balik terus: percobaan naik yang gagal makin jarang.
  const edge = run(400, (v) => (v > 0.85 ? 30 : 16.7)).all;
  assert.ok(edge.filter((v, i) => i && v !== edge[i - 1]).length < 16, String(edge.filter((v, i) => i && v !== edge[i - 1]).length));
});
