import test from 'node:test';
import assert from 'node:assert/strict';
import { SPOTS, nearest } from '../js/spots.js';
import { viaPoints, distance } from '../js/route.js';

test('semua tempat punya data wajar di Indonesia', () => {
  for (const s of SPOTS) assert.ok(s.name && s.kind && s.lat > -11 && s.lat < 6 && s.lon > 95 && s.lon < 141, s.name);
});
test('Bandung mendapat tempat di Bandung saja, terdekat dulu', () => {
  const near = nearest(SPOTS, { lat: -6.9175, lon: 107.6191 }, 15000);
  assert.deepEqual(near.map((s) => s.name).sort(), ['GOR Saparua', 'Lapangan Gasibu', 'Taman Tegallega']);
  assert.ok(near[0].meters <= near[1].meters);
});
test('putaran lewat tempat memuat tempat itu dan kelilingnya sesuai', () => {
  const [a, b] = [[107.61, -6.92], [107.62, -6.91]];
  const p = viaPoints(a, b, 5000);
  assert.deepEqual(p[2], b);
  const len = p.slice(1).reduce((s, q, i) => s + distance(p[i], q), 0);
  assert.ok(Math.abs(len - 5000) < 20, String(len));
});
