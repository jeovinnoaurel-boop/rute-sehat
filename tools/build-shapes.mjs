// Menghitung bentuk satu putaran trek untuk kartu tempat populer yang belum punya foto sendiri.
// Jalankan setelah data/spots.json atau js/spot-photos.js berubah: node tools/build-shapes.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { trackOf } from '../js/planner.js';
import { unpack } from '../js/spots.js';

const at = (path) => new URL(`../${path}`, import.meta.url);
const spots = unpack(JSON.parse(readFileSync(at('data/spots.json'), 'utf8'))).filter((s) => s.popular && (!s.photo || s.photo.street));

// Buang titik yang nyaris segaris: gambarnya hanya selebar kartu.
function thin(points, limit) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points.at(-1)];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = Math.hypot(dx, dy);
  let [worst, far] = [0, 0];
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = [points[i][0] - a[0], points[i][1] - a[1]];
    const d = len ? Math.abs(x * dy - y * dx) / len : Math.hypot(x, y);
    if (d > far) [worst, far] = [i, d];
  }
  return far <= limit ? [a, b] : [...thin(points.slice(0, worst + 1), limit).slice(0, -1), ...thin(points.slice(worst), limit)];
}

const lines = [];
const queue = [...spots.entries()];
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) {
    const [i, s] = queue.shift();
    const { lap } = await trackOf({ spot: s }).catch((e) => { console.warn(s.name, e.message); return {}; });
    // Tepi perkiraan dan garis bolak-balik tidak cukup khas untuk jadi gambar.
    if (!lap || lap.sketch || lap.back) continue;
    const span = Math.max(...[0, 1].map((k) => Math.max(...lap.coords.map((c) => c[k])) - Math.min(...lap.coords.map((c) => c[k]))));
    lines[i] = `  // ${s.name}\n  "${s.key}": ${JSON.stringify(thin(lap.coords, span / 160).map((c) => c.map((v) => Number(v.toFixed(5)))))},`;
  }
}));
const kept = lines.filter(Boolean);
writeFileSync(at('js/spot-shapes.js'), `// Bentuk satu putaran trek di tempat populer yang belum punya foto sendiri, dihitung tools/build-shapes.mjs dari data peta.\nexport const SHAPES = {\n${kept.join('\n')}\n};\n`);
console.log(`${kept.length} bentuk untuk ${spots.length} tempat tanpa foto sendiri`);
