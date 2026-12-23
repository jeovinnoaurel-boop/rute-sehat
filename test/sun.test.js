import test from 'node:test';
import assert from 'node:assert/strict';
import { sunAt, shadowPerMeter, sideOf, zoneOf } from '../js/sun.js';

const JAKARTA = { lat: -6.2, lon: 106.82 };

test('matahari Jakarta saat ekuinoks', () => {
  const day = new Date(2026, 2, 20);
  const pagi = sunAt(JAKARTA, 6, 7, day);
  assert.ok(Math.abs(pagi.altitude) < 2.5, `terbit sekitar jam 6, dapat ${pagi.altitude}`);
  assert.equal(sideOf(pagi.azimuth), 'timur');
  const siang = sunAt(JAKARTA, 12, 7, day);
  assert.ok(Math.abs(siang.altitude - 83.8) < 1.5, `tinggi siang ${siang.altitude}`);
  assert.equal(sideOf(sunAt(JAKARTA, 17, 7, day).azimuth), 'barat');
  assert.ok(sunAt(JAKARTA, 21, 7, day).altitude < -30);
});

test('matahari Desember ada di selatan Jakarta, Juni di utara', () => {
  assert.equal(sideOf(sunAt(JAKARTA, 11.9, 7, new Date(2026, 11, 21)).azimuth), 'selatan');
  assert.equal(sideOf(sunAt(JAKARTA, 11.9, 7, new Date(2026, 5, 21)).azimuth), 'utara');
});

test('bayangan jatuh ke arah berlawanan dan hilang saat malam', () => {
  const [east, north] = shadowPerMeter({ azimuth: 90, altitude: 45 });
  assert.ok(Math.abs(east + 1) < 1e-9 && Math.abs(north) < 1e-9);
  assert.equal(shadowPerMeter({ azimuth: 90, altitude: -5 }), null);
  assert.ok(Math.hypot(...shadowPerMeter({ azimuth: 90, altitude: 3 })) <= 6.0001);
});

test('zona waktu Indonesia', () => {
  assert.deepEqual([[-6.9, 107.6], [-7.26, 112.74], [-8.67, 115.21], [-5.14, 119.43], [1.47, 124.84], [-2.53, 140.7]].map(([lat, lon]) => zoneOf({ lat, lon })), [7, 7, 8, 8, 8, 9]);
});
