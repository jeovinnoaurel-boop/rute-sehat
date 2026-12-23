import test from 'node:test';
import assert from 'node:assert/strict';
import { PHOTOS } from '../js/spot-photos.js';
import { pickAlong } from '../js/photos.js';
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

test('setiap foto tempat punya kredit lengkap dan cocok dengan daftar', () => {
  for (const [name, p] of Object.entries(PHOTOS)) {
    assert.ok(SPOTS.some((s) => s.name === name), name);
    assert.ok(p.src.startsWith('https://') && p.page.startsWith('https://commons.wikimedia.org/') && p.by && p.license, name);
  }
});
test('foto rute hanya yang dekat dan judulnya relevan', () => {
  const line = Array.from({ length: 50 }, (_, i) => [107.6 + i * 0.0004, -6.9]);
  const at = (title, lon, lat = -6.9) => ({ title: `File:${title}`, lon, lat });
  const got = pickAlong([at('Gedung Sate - panoramio (2).jpg', 107.601), at('Serangga.jpg', 107.603), at('Diponegoro pagi.jpg', 107.61), at('Peta Jalan Riau.jpg', 107.612), at('Taman Jauh.jpg', 107.61, -6.95)], line, ['Jalan Diponegoro']);
  assert.deepEqual(got.map((g) => g.caption), ['Gedung Sate', 'Diponegoro pagi']);
});
