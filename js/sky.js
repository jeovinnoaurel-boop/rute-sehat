// Warna langit menurut jam: [jam, atas, bawah]. Selalu cukup gelap untuk teks putih.
export const SKY = [
  [4, '#101a38', '#22335c'],
  [5, '#1d2f5e', '#3d5483'],
  [6, '#28508a', '#4a6b99'],
  [8, '#165d86', '#1f7391'],
  [15, '#14597f', '#1d7088'],
  [17, '#28508a', '#496a94'],
  [18, '#2a3a70', '#514f82'],
  [19, '#18244c', '#343c68'],
  [21, '#0e1730', '#1c2b4c'],
];
const RAIN = '#4c5560';

const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const table = SKY.map(([h, ...c]) => [h, c.map(parse)]);

export function skyAt(hour, wet = 0) {
  const h = clamp(hour, table[0][0], table.at(-1)[0]);
  const i = Math.max(1, table.findIndex(([t]) => t >= h));
  const [h0, a] = table[i - 1];
  const [h1, b] = table[i];
  const t = (h - h0) / (h1 - h0);
  return a.map((c, k) => mix(mix(c, b[k], t), parse(RAIN), wet * 0.4));
}

// Warna tanah dan dasar halaman, cukup gelap untuk teks putih.
const LAND = [['#10262f', '#07111b'], ['#1f684c', '#0b372a']].map((r) => r.map(parse));
export function landAt(hour, wet = 0) {
  const day = clamp(Math.min((hour - 5) / 2, (18.8 - hour) / 2), 0, 1);
  return LAND[0].map((c, k) => mix(mix(c, LAND[1][k], day), parse('#26353a'), wet * (k ? 0.12 : 0.3)));
}
