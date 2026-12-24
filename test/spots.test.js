import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PHOTOS, STREET } from '../js/spot-photos.js';
import { pickAlong } from '../js/photos.js';
import { unpack, nearest, around, pickSpots, searchSpots, lapsFor, hoursText, TYPES } from '../js/spots.js';

const SPOTS = unpack(JSON.parse(readFileSync(new URL('../data/spots.json', import.meta.url), 'utf8')));
const BANDUNG = { lat: -6.9175, lon: 107.6191 };

test('semua tempat punya data wajar di Indonesia', () => {
  assert.ok(SPOTS.length > 3000, String(SPOTS.length));
  const keys = new Set();
  for (const s of SPOTS) {
    assert.ok(s.name && s.kind && s.lat > -11.2 && s.lat < 6.3 && s.lon > 94.9 && s.lon < 141.1, s.name);
    assert.ok(s.score >= 0 && s.score <= 100 && s.loop >= 0 && s.path >= 0, s.name);
    assert.ok(!keys.has(s.key), `ganda: ${s.name}`);
    keys.add(s.key);
  }
});
test('kota besar mendapat puluhan tempat dan beberapa yang populer', () => {
  for (const [name, lat, lon] of [['Bandung', -6.9175, 107.6191], ['Jakarta', -6.2, 106.82], ['Surabaya', -7.27, 112.74], ['Yogyakarta', -7.79, 110.37], ['Semarang', -6.99, 110.42], ['Denpasar', -8.66, 115.22], ['Makassar', -5.14, 119.42], ['Medan', 3.59, 98.67], ['Malang', -7.97, 112.63]]) {
    const near = nearest(SPOTS, { lat, lon }, 10000, Infinity);
    assert.ok(near.length >= 12, `${name}: ${near.length}`);
    assert.ok(near.filter((s) => s.popular).length >= 3, `${name}: populer ${near.filter((s) => s.popular).length}`);
  }
});
test('tempat yang dikenal pelari Bandung ada dan berada di urutan atas', () => {
  const top = pickSpots(around(SPOTS, BANDUNG).near).slice(0, 15).map((s) => s.name);
  for (const want of ['Lapangan Gasibu', 'GOR Saparua', 'Taman Tegallega', 'Kiara Artha Park']) assert.ok(top.includes(want), `${want} tidak ada di ${top}`);
});
test('saringan jenis dan urutan', () => {
  const { near } = around(SPOTS, BANDUNG);
  assert.ok(pickSpots(near, { type: 'lintasan' }).every((s) => s.track));
  const byDistance = pickSpots(near, { sort: 'dekat' });
  assert.ok(byDistance.every((s, i) => !i || s.meters >= byDistance[i - 1].meters));
  for (const t of Object.values(TYPES)) assert.ok(SPOTS.some(t.test), t.label);
});
test('pencarian menemukan nama dan kota, tanpa peduli tanda baca', () => {
  assert.equal(searchSpots(SPOTS, 'gelora bung karno', BANDUNG)[0].name, 'Gelora Bung Karno');
  for (const [q, want] of [['gbk', 'Gelora Bung Karno'], ['JIS', 'Jakarta International Stadium'], ['gbla', 'Stadion Gelora Bandung Lautan Api']]) assert.equal(searchSpots(SPOTS, q, BANDUNG)[0].name, want);
  assert.ok(searchSpots(SPOTS, 'alun alun yogyakarta', BANDUNG).length > 0);
  assert.equal(searchSpots(SPOTS, '  ', BANDUNG).length, 0);
  assert.equal(searchSpots(SPOTS, 'zzzqqq', BANDUNG).length, 0);
});
test('lingkaran pencarian melebar sampai cukup, dan kosong di luar Indonesia', () => {
  assert.equal(around(SPOTS, { lat: 35.68, lon: 139.76 }).near.length, 0);
  const make = (m) => ({ lat: BANDUNG.lat + m / 111320, lon: BANDUNG.lon });
  assert.equal(around([make(1000), make(15000)], BANDUNG, 2).reach, 20000);
});
test('jumlah putaran', () => {
  assert.deepEqual(lapsFor({ lap: 400, loop: 900 }, 5), { lap: 400, laps: 13 });
  assert.equal(lapsFor({ lap: 0, loop: 1250 }, 5).laps, 4);
  assert.equal(lapsFor({ lap: 0, loop: 100 }, 5), null);
});
test('jam buka terbaca dalam bahasa Indonesia', () => {
  assert.equal(hoursText('24/7'), '24 jam');
  assert.equal(hoursText('Mo-Su 06:00-18:00'), 'Setiap hari 06.00 sampai 18.00');
  assert.equal(hoursText('Mo-Fr 06:00-10:00,15:00-18:00; Sa off'), 'Senin sampai Jumat 06.00 sampai 10.00, 15.00 sampai 18.00; Sabtu tutup');
});
test('setiap foto tempat punya kredit lengkap dan cocok dengan daftar', () => {
  for (const [key, list] of Object.entries(PHOTOS)) {
    const s = SPOTS.find((x) => x.key === key);
    assert.ok(s?.photos.length === list.length && s.photo === s.photos[0], key);
    for (const p of s.photos) assert.ok(p.src.startsWith('https://') && p.page.startsWith('https://commons.wikimedia.org/') && p.by && p.license, key);
  }
  for (const key of Object.keys(STREET)) {
    const s = SPOTS.find((x) => x.key === key);
    assert.ok(s?.photo, key);
    // Foto jalan hanya pengganti: kalah dari foto tempatnya sendiri, dan selalu diberi keterangan.
    if (PHOTOS[key]) assert.ok(!s.photo.street, key);
    else for (const p of s.photos) assert.ok(p.src.startsWith('https://cdn.kartaview.org/') && p.small && p.page.startsWith('https://kartaview.org/details/') && p.by === '© Grab and KartaView Contributors' && p.caption, key);
  }
});
test('foto rute hanya yang dekat dan judulnya relevan', () => {
  const line = Array.from({ length: 50 }, (_, i) => [107.6 + i * 0.0004, -6.9]);
  const at = (title, lon, lat = -6.9) => ({ title: `File:${title}`, lon, lat });
  const got = pickAlong([at('Gedung Sate - panoramio (2).jpg', 107.601), at('Serangga.jpg', 107.603), at('Diponegoro pagi.jpg', 107.61), at('Peta Jalan Riau.jpg', 107.612), at('Taman Jauh.jpg', 107.61, -6.95)], line, ['Jalan Diponegoro']);
  assert.deepEqual(got.map((g) => g.caption), ['Gedung Sate', 'Diponegoro pagi']);
});
