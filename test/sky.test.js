import test from 'node:test';
import assert from 'node:assert/strict';
import { skyAt, curveAt, spring } from '../js/sky.js';

const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const onWhite = (c) => 1.05 / (lum(c) + 0.05);

test('teks putih minimal 4,5:1 di langit dan bukit pada semua jam dan cuaca', () => {
  for (let h = 4; h <= 21; h += 0.1) for (const wet of [0, 0.5, 1]) {
    const [top, back, , , hill] = skyAt(h, wet);
    for (const [n, c] of Object.entries({ top, back, hill })) assert.ok(onWhite(c) >= 4.5, `${n} jam ${h.toFixed(1)} basah ${wet}: ${onWhite(c).toFixed(2)}`);
  }
});

test('kurva melewati tiap skor dan tetap 0-100', () => {
  const v = [0, 100, 0, 60];
  v.forEach((s, i) => assert.ok(Math.abs(curveAt(v, i) - s) < 1e-9));
  for (let x = 0; x <= 3; x += 0.05) assert.ok(curveAt(v, x) >= 0 && curveAt(v, x) <= 100);
});

test('pegas stabil dan sampai tujuan pada frame cepat maupun lambat', () => {
  for (const dt of [0.004, 0.016, 0.05]) for (const w of [10.5, 34]) {
    let [x, v] = [0, 0];
    for (let t = 0; t < 2; t += dt) { [x, v] = spring(x, v, 10, w, dt); assert.ok(x >= -1e-9 && x <= 10.001, `${dt} ${w} ${x}`); }
    assert.ok(Math.abs(x - 10) < 0.01);
  }
});
