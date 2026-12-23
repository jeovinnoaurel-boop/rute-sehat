import test from 'node:test';
import assert from 'node:assert/strict';
import { aqiInfo } from '../js/air.js';

test('kategori AQI tepat di batasnya dan jarum selalu maju', () => {
  for (const [v, label] of [[0, 'Baik'], [50, 'Baik'], [50.4, 'Baik'], [51, 'Sedang'], [100, 'Sedang'], [101, 'Tidak sehat bagi yang sensitif'], [151, 'Tidak sehat'], [201, 'Sangat tidak sehat'], [301, 'Berbahaya'], [900, 'Berbahaya']]) assert.equal(aqiInfo(v).label, label, String(v));
  let last = -1;
  for (let v = 0; v <= 600; v++) { const { at } = aqiInfo(v); assert.ok(at >= last && at <= 1); last = at; }
  assert.equal(aqiInfo(500).at, 1);
});
