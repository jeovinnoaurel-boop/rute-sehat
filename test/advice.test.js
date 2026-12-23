import test from 'node:test';
import assert from 'node:assert/strict';
import { timeline, advise, causes, stakes, minutesTo } from '../js/advice.js';

const good = { feels: 24, pm25: 8, rainProb: 0, rainMm: 0, uv: 1, wind: 5, isDay: true };
const wet = { rainProb: 95, rainMm: 5 };
const KAMIS = '2026-01-08';
const JUMAT = '2026-01-09';
const data = (tweak) => [KAMIS, JUMAT].flatMap((date) => Array.from({ length: 24 }, (_, hour) => ({ ...good, date, hour, ...tweak(date, hour) })));
const run = (tweak, hour, opts = {}) => {
  const now = { date: KAMIS, hour, minute: 0 };
  const list = timeline(data(tweak), now, { activity: 'lari', km: 5, ...opts });
  return { list, ...advise(list, now) };
};

test('enak sekarang lalu panas: berangkat, dengan batas waktu dan sebabnya', () => {
  const r = run((d, h) => (h >= 9 && h < 16 ? { feels: 39 } : {}), 7);
  assert.equal(r.mode, 'go');
  assert.equal(r.pick, r.now);
  assert.equal(r.end.hour, 9);
  assert.match(causes(r.end, 1)[0], /39°/);
});

test('tidak ada batas waktu palsu kalau nyaman terus', () => assert.equal(run(() => ({}), 7).end, null));

test('hujan sekarang, reda nanti: tunggu jam di hari yang sama', () => {
  const r = run((d, h) => (d === KAMIS && h < 17 ? wet : {}), 15);
  assert.deepEqual([r.mode, r.pick.date, r.pick.hour], ['wait', KAMIS, 17]);
});

test('hujan sampai malam: tunggu besok', () => {
  const r = run((d) => (d === KAMIS ? wet : {}), 15);
  assert.deepEqual([r.mode, r.pick.date], ['wait', JUMAT]);
});

test('hujan dua hari: di dalam saja, tanpa jam yang disarankan', () => {
  const r = run(() => ({ ...wet, storm: true }), 15);
  assert.deepEqual([r.mode, r.pick], ['inside', null]);
});

test('larut malam dan sebelum subuh tidak pernah disuruh berangkat', () => {
  for (const h of [0, 3, 4, 20, 21, 23]) assert.equal(run(() => ({}), h).mode, 'wait', String(h));
});

test('udara tidak sehat: tidak disuruh berangkat walau cuacanya sempurna', () => {
  const r = run((d, h) => (d === KAMIS ? { pm25: 60 } : h > 8 ? { pm25: 60 } : {}), 7);
  assert.deepEqual([r.mode, r.pick.date, r.end.hour], ['wait', JUMAT, 9]);
  assert.notEqual(run(() => ({ pm25: 60 }), 7).mode, 'go');
});

test('pilihan waktu dihormati', () => {
  const r = run(() => ({}), 10, { time: 'sore' });
  assert.equal(r.mode, 'wait');
  assert.ok(r.pick.hour >= 15 && r.pick.hour <= 18);
});

test('alasan pentingnya jam hanya muncul kalau selisihnya nyata', () => {
  const calm = run(() => ({}), 7);
  assert.equal(stakes(calm.list, calm.pick), null);
  const dirty = run((d, h) => (h >= 18 ? { pm25: 60 } : {}), 7);
  assert.deepEqual([stakes(dirty.list, dirty.pick).kind, stakes(dirty.list, dirty.pick).worst.pm25], ['air', 60]);
});

test('hitung mundur melewati tengah malam', () => {
  assert.equal(minutesTo({ date: JUMAT, hour: 6 }, { date: KAMIS, hour: 22, minute: 30 }), 450);
});
