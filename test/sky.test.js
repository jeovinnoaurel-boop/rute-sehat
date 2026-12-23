import test from 'node:test';
import assert from 'node:assert/strict';
import { pose } from '../js/figure.js';
import { skyAt } from '../js/sky.js';

const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const onWhite = (c) => 1.05 / (lum(c) + 0.05);

test('teks putih minimal 4,5:1 di kartu jawaban pada semua jam dan cuaca', () => {
  for (let h = 4; h <= 21; h += 0.1) for (const wet of [0, 0.5, 1]) {
    const [top, back] = skyAt(h, wet);
    for (const [n, c] of Object.entries({ top, back })) assert.ok(onWhite(c) >= 4.5, `${n} jam ${h.toFixed(1)} basah ${wet}: ${onWhite(c).toFixed(2)}`);
  }
});

test('kaki terendah selalu menapak tanah dan langkah berulang tiap putaran', () => {
  for (const kind of ['lari', 'jalan']) for (let p = 0; p < 6.3; p += 0.1) {
    const feet = pose(kind, p).legs.map((l) => l[2][1]);
    assert.ok(Math.abs(Math.max(...feet)) < 1e-9);
  }
  for (const kind of ['lari', 'jalan', 'sepeda']) {
    const [a, b] = [pose(kind, 1), pose(kind, 1 + 2 * Math.PI)].map((x) => JSON.stringify(x, (_, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 + 0 : v)));
    assert.equal(a, b);
    assert.ok(!a.includes('null'));
  }
});
