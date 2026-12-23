import test from 'node:test';
import assert from 'node:assert/strict';
import { body } from '../js/person.js';

test('orang 3D berdiri di atas tanah di setiap fase', () => {
  for (const kind of ['jalan', 'lari', 'sepeda']) for (let p = 0; p < 6.3; p += 0.2) {
    const parts = body(kind, p);
    assert.ok(parts.flat(3).every((v) => Number.isFinite(v)), `${kind} ${p} punya angka rusak`);
    const low = Math.min(...parts.map(([a, b, ra, rb]) => Math.min(a[1] - ra, b[1] - rb)));
    assert.ok(low > -3.2 && low < 2.5, `${kind} fase ${p.toFixed(1)}: titik terendah ${low}`);
  }
});
