import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGraph, costOf, measure, planRoutes, rate, search, trackOf } from '../js/planner.js';
import { placeOf, readTile, tileOf } from '../js/tiles.js';

const [X, Y] = [13000, 8500];
const start = placeOf([X + 0.5, Y + 0.5], 14);
// Satu satuan ubin sekitar 0,6 m. Kota buatan: kisi gang rapat, jalan bernama di luar, kolam dengan jalur keliling.
const line = (props, ...pts) => ({ type: 2, props, parts: [pts] });
const at = (x, y) => [2048 + Math.round(x / 0.594), 2048 + Math.round(y / 0.594)];
const circle = (r, n = 32) => Array.from({ length: n + 1 }, (_, i) => at(300 + r * Math.cos((i / n) * 2 * Math.PI), r * Math.sin((i / n) * 2 * Math.PI)));
function town({ pond = true } = {}) {
  const roads = [];
  const names = [];
  const named = (name, props, ...pts) => { roads.push(line(props, ...pts)); names.push(line({ name }, ...pts)); };
  for (let k = -500; k <= 100; k += 60) { named('Gang Buntu', { class: 'minor' }, at(-600, k), at(0, k)); named('Gang Kecil', { class: 'minor' }, at(k, -500), at(k, 100)); }
  named('Jalan Utara', { class: 'minor' }, at(-600, -700), at(600, -700));
  named('Jalan Selatan', { class: 'minor' }, at(-600, 500), at(600, 500));
  named('Jalan Barat', { class: 'minor' }, at(-600, -700), at(-600, 500));
  named('Jalan Timur', { class: 'minor' }, at(600, -700), at(600, 500));
  // Simpang di tengah garis lurus sengaja tidak diberi titik, seperti di ubin aslinya.
  named('Jalan Tengah', { class: 'minor' }, at(0, -700), at(0, 500));
  if (pond) roads.push(line({ class: 'path', subclass: 'footway' }, ...circle(120)), line({ class: 'path', subclass: 'footway' }, at(180, 0), at(0, 0)));
  const water = pond ? [{ type: 3, props: { class: 'pond' }, parts: [circle(100)] }] : [];
  return [{ x: X, y: Y, layers: { transportation: { features: roads }, transportation_name: { features: names }, water: { features: water } } }];
}
const pause = () => {};

test('nilai ruas: jalur taman lebih enak dari jalan besar, gang paling dihindari, jalan tertutup ditolak', () => {
  const v = (p, name = '') => rate(p, name, true)?.value;
  assert.ok(v({ class: 'path', subclass: 'footway' }) < v({ class: 'minor' }, 'Jalan Melati'));
  assert.ok(v({ class: 'minor' }, 'Jalan Melati') < v({ class: 'primary' }, 'Jalan Raya'));
  for (const n of ['Gang Muan', 'Jalan Gang Haji', 'Gg. Mawar']) assert.equal(rate({ class: 'minor' }, n, true).kind, 'gang', n);
  assert.equal(rate({ class: 'minor' }, 'Jalan Ganggang', true).kind, 'lingkungan');
  assert.equal(rate({ class: 'minor', access: 'no' }, '', true), null);
  assert.equal(rate({ class: 'motorway' }, '', true), null);
  assert.equal(rate({ class: 'path', subclass: 'steps' }, '', false), null);
});

test('simpang yang hilang di tengah garis lurus dipasang lagi', () => {
  const g = buildGraph(town(), start, 14, true);
  const near = (x, y) => g.nodes.reduce((a, n) => (Math.hypot(g.at[n][0] - x, g.at[n][1] - y) < Math.hypot(g.at[a][0] - x, g.at[a][1] - y) ? n : a));
  const t = search(g, near(0, 0));
  assert.ok(Math.abs(t.far[near(0, 500)] - 500) < 3);
  assert.ok(g.nodes.every((n) => t.best[n] < Infinity));
});

test('mulai di dekat kolam: putaran kolam jadi pilihan pertama, dengan jumlah putaran yang pas', async () => {
  const { routes } = await planRoutes({ start, target: 3000, foot: true, tiles: town(), pause, spots: [{ name: 'Taman Tandon', lon: start[0] + 300 / 111000, lat: start[1], score: 80 }] });
  const [r] = routes;
  assert.equal(r.title, 'Taman Tandon');
  assert.ok(Math.abs(r.laps.meters - 2 * Math.PI * 120) < 15, String(r.laps.meters));
  assert.ok(Math.abs(r.meters - 3000) < 450 && r.mix.jalur > 0.95, JSON.stringify(r.mix));
  assert.equal(r.coords.length, r.names.length + 1);
  assert.deepEqual(r.coords[0], r.coords.at(-1));
});

test('tanpa taman: rute memutar memakai jalan bernama, bukan gang', async () => {
  const { routes } = await planRoutes({ start, target: 3000, foot: true, tiles: town({ pond: false }), pause });
  assert.ok(routes.length > 0);
  for (const r of routes) assert.ok((r.mix.gang ?? 0) < 0.12 && Math.abs(r.meters - 3000) < 750, JSON.stringify(r.mix));
});

test('biaya naik kalau lewat gang atau mengulang jalan', () => {
  const r = { error: 0, repeat: 0, quality: 1, mix: {}, turns: 0 };
  assert.ok(costOf({ ...r, mix: { gang: 0.3 } }) > costOf(r) && costOf({ ...r, repeat: 0.5 }) > costOf(r));
  const g = buildGraph(town(), start, 14, true);
  const e = g.edges[0];
  assert.ok(Math.abs(measure(g, [[e.id, e.a], [e.id, e.b]]).repeat - 0.5) < 1e-9);
});

test('pembaca ubin: nama lapisan, sifat, dan garis', () => {
  const str = (s) => [...new TextEncoder().encode(s)];
  const field = (n, body) => [(n << 3) | 2, body.length, ...body];
  const feature = [...field(2, [0, 0]), 0x18, 2, ...field(4, [9, 4, 6, 10, 20, 1])];
  const layer = [...field(1, str('water')), ...field(2, feature), ...field(3, str('class')), ...field(4, field(1, str('pond'))), 0x28, 0x80, 0x20];
  const { water } = readTile(new Uint8Array(field(3, layer)));
  assert.equal(water.extent, 4096);
  assert.deepEqual(water.features, [{ type: 2, props: { class: 'pond' }, parts: [[[2, 3], [12, 2]]] }]);
  const back = placeOf(tileOf([106.7, -6.33], 14), 14);
  assert.ok(Math.abs(back[0] - 106.7) < 1e-9 && Math.abs(back[1] + 6.33) < 1e-9);
});

test('trek tempat: satu putaran kolam utuh, atau tanpa putaran kalau memang tidak ada', async () => {
  const pond = { name: 'Taman Tandon', lon: start[0] + 300 / 111000, lat: start[1], score: 80 };
  const { lap } = await trackOf({ spot: pond, tiles: town() });
  assert.ok(Math.abs(lap.meters - 2 * Math.PI * 120) < 15, String(lap.meters));
  assert.deepEqual(lap.coords[0], lap.coords.at(-1));
  const none = await trackOf({ spot: { ...pond, loop: 100 }, tiles: town({ pond: false }) });
  assert.equal(none.lap, null);
});

// Alun-alun 200 x 120 m di (0, 0): bidang taman, jalan yang mengelilinginya, dan jalur yang membelah tengahnya.
const box = (x, y) => [at(-x, -y), at(x, -y), at(x, y), at(-x, y), at(-x, -y)];
function square({ road = true, cross = true } = {}) {
  const roads = [line({ class: 'minor' }, at(-400, 200), at(400, 200)), line({ class: 'primary' }, at(-900, 300), at(900, 300)), line({ class: 'minor' }, at(-400, 200), at(-400, 300))];
  const names = [line({ name: 'Jalan Pahlawan' }, at(-900, 300), at(900, 300))];
  if (road) roads.push(line({ class: 'minor' }, ...box(108, 68)), line({ class: 'minor' }, at(108, 68), at(108, 200)));
  if (road && cross) roads.push(line({ class: 'path', subclass: 'footway' }, at(0, -68), at(0, 68)));
  return [{ x: X, y: Y, layers: { transportation: { features: roads }, transportation_name: { features: names }, park: { features: [] }, landcover: { features: [{ type: 3, props: { class: 'grass', subclass: 'park' }, parts: [box(100, 60)] }] } } }];
}
const plaza = { name: 'Alun-Alun', lon: start[0], lat: start[1], kind: 'alun-alun', loop: 640 };

test('trek alun-alun mengitari seluruh bidangnya, bukan separuh yang dibelah jalur tengah', async () => {
  const { lap } = await trackOf({ spot: plaza, tiles: square() });
  assert.ok(Math.abs(lap.meters - 704) < 20 && !lap.sketch, String(lap.meters));
});

test('lapangan tanpa jalur di peta: tepinya dipakai dan ditandai perkiraan', async () => {
  const { lap } = await trackOf({ spot: plaza, tiles: square({ road: false }) });
  assert.ok(lap.sketch && Math.abs(lap.meters - 640) < 12, String(lap?.meters));
  assert.equal(lap.coords.length, lap.names.length + 1);
});

test('car free day: bolak-balik di jalannya sendiri', async () => {
  const { lap } = await trackOf({ spot: { ...plaza, kind: 'car free day', loop: 0, street: 'Jalan Pahlawan' }, tiles: square() });
  assert.ok(lap.back && lap.street === 'Jalan Pahlawan' && Math.abs(lap.meters - 3600) < 60, String(lap?.meters));
  assert.deepEqual(lap.coords[0], lap.coords.at(-1));
});
