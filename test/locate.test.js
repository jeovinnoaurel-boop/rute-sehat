import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { areasNear, circle, correct, forget, locate, remember, searchAreas, unpackAreas } from '../js/locate.js';
import { distance } from '../js/route.js';

const KEMIRI = { lat: -6.088, lon: 106.464 };
const REAL = { lat: -6.312, lon: 106.681 };
const areas = unpackAreas(JSON.parse(readFileSync(new URL('../data/areas.json', import.meta.url))));

test('tebakan Wi-Fi yang pernah dibetulkan tidak salah lagi', () => {
  const fixes = remember([], KEMIRI, REAL);
  const near = correct({ lat: -6.0885, lon: 106.4645, accuracy: 212 }, fixes);
  assert.deepEqual([near.lat, near.lon], [REAL.lat, REAL.lon]);
  assert.deepEqual(near.seen, KEMIRI);
});

test('GPS yang tepat dan tempat lain tidak ikut dikoreksi', () => {
  const fixes = remember([], KEMIRI, REAL);
  const gps = { ...KEMIRI, accuracy: 12 };
  const other = { lat: -6.9, lon: 107.6, accuracy: 300 };
  assert.equal(correct(gps, fixes), gps);
  assert.equal(correct(other, fixes), other);
  assert.equal(forget(fixes, KEMIRI).length, 0);
  assert.equal(remember(fixes, { lat: -6.0881, lon: 106.4641 }, KEMIRI).length, 1);
});

test('lingkaran perkiraan berjari-jari sesuai akurasinya', () => {
  for (const [lon, lat] of circle(REAL, 212)) assert.ok(Math.abs(distance([REAL.lon, REAL.lat], [lon, lat]) - 212) < 3);
});

test('daftar kecamatan lengkap di kota yang jadi fokus', () => {
  const count = (city) => areas.filter((a) => a.city === city).length;
  const want = { 'Jakarta Selatan': 10, 'Jakarta Timur': 10, 'Jakarta Pusat': 8, 'Jakarta Barat': 8, 'Jakarta Utara': 6, Tangerang: 13, 'Tangerang Selatan': 7, 'Kab. Tangerang': 29, Depok: 11, Bekasi: 12, Bogor: 6, 'Kab. Bogor': 40, Bandung: 30, Surabaya: 31, Semarang: 16, Yogyakarta: 14 };
  for (const [city, n] of Object.entries(want)) assert.ok(count(city) >= n, `${city} ${count(city)} dari ${n}`);
});

test('kecamatan terdekat dan pencarian', () => {
  assert.equal(areasNear(areas, REAL, 1)[0].name, 'Serpong');
  assert.equal(searchAreas(areas, 'kemiri', KEMIRI)[0].city, 'Kab. Tangerang');
  assert.equal(searchAreas(areas, 'coblong bandung', REAL)[0].name, 'Coblong');
  assert.equal(searchAreas(areas, 'serpong', REAL)[0].name, 'Serpong');
  assert.deepEqual(searchAreas(areas, '  ', REAL), []);
});

test('pencarian posisi dipakai bersama dan bacaan terbaik yang menang', async () => {
  const watches = [];
  const cleared = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { geolocation: { watchPosition: (ok, no) => watches.push({ ok, no }), clearWatch: (id) => cleared.push(id) } } });
  const at = (accuracy, latitude = -6.3) => ({ coords: { latitude, longitude: 106.7, accuracy } });
  const [first, second] = [[], []];
  const a = locate((f) => first.push(f.accuracy));
  watches[0].ok(at(400));
  const b = locate((f) => second.push(f.accuracy));
  watches[0].ok(at(900));
  watches[0].ok(at(12, -6.31));
  assert.equal(watches.length, 1);
  assert.deepEqual([(await a).lat, (await b).accuracy], [-6.31, 12]);
  assert.deepEqual([first, second], [[400, 12], [400, 12]]);
  assert.deepEqual(cleared, [1]);
  const c = locate();
  watches[1].no({ code: 1 });
  await assert.rejects(c, { code: 1 });
});
