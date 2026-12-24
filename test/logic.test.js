import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreHour, mergeHours, localNow, hoursFor, bestHour, planDay } from '../js/score.js';
import { streetsOf, distance, climbOf, repeatLap, stepsFor, cutBack } from '../js/route.js';

const ideal = { feels: 24, pm25: 8, rainProb: 0, rainMm: 0, uv: 1, wind: 5, isDay: true };

test('kondisi ideal bernilai 100', () => assert.equal(scoreHour(ideal, 'lari').score, 100));

test('tiap faktor buruk menurunkan skor dan skor tidak negatif', () => {
  for (const bad of [{ feels: 38 }, { pm25: 80 }, { rainProb: 90 }, { rainMm: 5 }, { uv: 10 }, { wind: 40 }, { isDay: false }]) {
    assert.ok(scoreHour({ ...ideal, ...bad }, 'lari').score < 100, JSON.stringify(bad));
  }
  assert.equal(scoreHour({ feels: 45, pm25: 200, rainProb: 100, rainMm: 9, uv: 12, wind: 60, isDay: false }, 'lari').score, 0);
});

test('angin lebih berat untuk sepeda, mode sensitif lebih ketat', () => {
  const windy = { ...ideal, wind: 40 };
  assert.ok(scoreHour(windy, 'sepeda').score < scoreHour(windy, 'lari').score);
  const dirty = { ...ideal, pm25: 50 };
  assert.ok(scoreHour(dirty, 'lari', true).score < scoreHour(dirty, 'lari').score);
});

test('hujan diambil dari cap waktu berikutnya, polusi dicocokkan per waktu', () => {
  const time = ['2026-01-01T05:00', '2026-01-01T06:00'];
  const z = [0, 0];
  const [h] = mergeHours(
    { hourly: { time, apparent_temperature: z, wind_speed_10m: z, uv_index: z, is_day: [1, 1], weather_code: [95, 0], precipitation_probability: [10, 70], precipitation: [0, 2] } },
    { hourly: { time: ['2026-01-01T04:00', '2026-01-01T05:00'], pm2_5: [99, 12] } },
  );
  assert.deepEqual([h.rainProb, h.rainMm, h.pm25, h.storm], [70, 2, 12, true]);
});

test('jam lokal dan jam yang sudah lewat', () => {
  const now = localNow(25200, Date.UTC(2026, 0, 1, 23, 30));
  assert.deepEqual(now, { date: '2026-01-02', hour: 6, minute: 30 });
  const hours = [5, 6, 7, 22].map((hour) => ({ date: '2026-01-02', hour }));
  assert.deepEqual(hoursFor(hours, '2026-01-02', now).map((h) => h.hour), [6, 7]);
});

test('jam terbaik: seri dimenangkan jam lebih awal, kosong menjadi null', () => {
  assert.equal(bestHour([{ hour: 5, score: 80 }, { hour: 6, score: 80 }]).hour, 5);
  assert.equal(bestHour([]), null);
});

test('tanjakan mengabaikan derau tapi menghitung bukit', () => {
  assert.equal(climbOf(Array.from({ length: 60 }, (_, i) => 8 + (i % 2) * 4)), 0);
  const hill = climbOf([...Array(20).keys(), ...[...Array(20).keys()].reverse()].map((i) => i * 5));
  assert.ok(hill > 80 && hill <= 95, String(hill));
});

const dayOf = (date, tweak = () => ({})) => Array.from({ length: 24 }, (_, hour) => ({ ...ideal, date, hour, isDay: hour >= 6 && hour < 18, ...tweak(hour) }));
const early = { date: '2026-01-01', hour: 0 };
const pick = (hours, date, opts, now = early) => bestHour(planDay(hours, date, now, { activity: 'lari', km: 5, ...opts }).filter((h) => h.allowed));
const KAMIS = '2026-01-08';
const SABTU = '2026-01-10';

test('jam 4 dan 20 ke atas tidak pernah direkomendasikan otomatis walau cuacanya terbaik', () => {
  const hours = dayOf(KAMIS, (h) => (h <= 4 || h >= 20 ? {} : { feels: 36, pm25: 50 }));
  const h = pick(hours, KAMIS).hour;
  assert.ok(h >= 5 && h <= 19, String(h));
});

test('siang lebih dihindari di hari kerja daripada akhir pekan', () => {
  const at = (date) => planDay(dayOf(date), date, early, { activity: 'lari', km: 5 }).find((h) => h.hour === 11).score;
  assert.ok(at(KAMIS) < at(SABTU));
});

test('pilihan Malam dihormati tanpa potongan kebiasaan', () => {
  const h = pick(dayOf(KAMIS), KAMIS, { time: 'malam' });
  assert.ok(h.hour >= 18);
  assert.equal(h.cuts.habit, 0);
});

test('olahraga panjang memperhitungkan hujan di jam berikutnya', () => {
  const hours = dayOf(KAMIS, (h) => (h === 7 ? { rainProb: 90, rainMm: 5 } : {}));
  const at6 = (km) => planDay(hours, KAMIS, early, { activity: 'lari', km }).find((h) => h.hour === 6).score;
  assert.equal(at6(5), 100);
  assert.ok(at6(10) < 60);
});

test('petir menjatuhkan skor', () => assert.ok(scoreHour({ ...ideal, storm: true }, 'lari').score <= 40));

test('tidak ada jam wajar tersisa jika sudah larut', () => {
  assert.equal(pick(dayOf(KAMIS), KAMIS, {}, { date: KAMIS, hour: 20 }), null);
});

test('nama jalan digabung per ruas, ruas tanpa nama dihitung terpisah', () => {
  const [a, b, d] = [[107.6, -6.9], [107.61, -6.9], [107.62, -6.91]];
  const s = streetsOf({ coords: [a, b, d], names: ['Jalan A', ''] });
  assert.deepEqual(s.list.map((x) => x.name), ['Jalan A']);
  assert.ok(Math.abs(s.list[0].meters - distance(a, b)) < 1 && s.unnamed > 1000);
});

test('langkah: berjalan lebih banyak langkah dari lari, bersepeda tidak punya langkah', () => {
  assert.equal(stepsFor(5000, 'lari'), 6000);
  assert.equal(stepsFor(5000, 'jalan'), 7300);
  assert.equal(stepsFor(5000, 'sepeda'), null);
});

test('putaran diulang: garis tersambung, jarak dan nama ruas sesuai', () => {
  const lap = { coords: [[0, 0], [0, 1], [1, 1], [0, 0]], names: ['A', 'B', 'C'], meters: 300 };
  const r = repeatLap(lap, 3, 'Taman');
  assert.equal(r.coords.length, r.names.length + 1);
  assert.equal(r.coords.length, 10);
  assert.deepEqual([r.meters, r.laps.count, r.laps.meters, lap.coords.length], [900, 3, 300, 4]);
});

test('jalan bolak-balik dipotong sesuai jarak, yang pendek dibiarkan', () => {
  const go = Array.from({ length: 41 }, (_, i) => [106.8 + i * 0.0005, -6.2]);
  const coords = [...go, ...go.slice(0, -1).reverse()];
  const lap = { back: true, coords, names: coords.slice(1).map(() => 'Jalan A'), meters: 2 * distance(go[0], go.at(-1)) };
  const cut = cutBack(lap, 2000, [106.81, -6.2]);
  const long = cut.coords.reduce((s, c, i) => s + (i ? distance(cut.coords[i - 1], c) : 0), 0);
  assert.ok(Math.abs(long - 2000) < 2 && Math.abs(cut.meters - 2000) < 2, String(long));
  assert.equal(cut.coords.length, cut.names.length + 1);
  assert.deepEqual(cut.coords[0], cut.coords.at(-1));
  assert.ok(cut.coords.some((c) => distance(c, [106.81, -6.2]) < 60));
  assert.equal(cutBack(lap, 5000, [106.81, -6.2]), lap);
});
