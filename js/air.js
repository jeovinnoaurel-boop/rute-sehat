// Meter AQI (skala AQI Amerika Serikat, US EPA).
import { svg } from './figure.js';

export const LEVELS = [
  [50, 'Baik', '#3fae5a', 'Aman untuk olahraga di luar.'],
  [100, 'Sedang', '#f2c230', 'Umumnya aman. Kalau kamu sensitif polusi, kurangi intensitas.'],
  [150, 'Tidak sehat bagi yang sensitif', '#f58a2c', 'Penderita asma, anak, dan lansia sebaiknya olahraga di dalam.'],
  [200, 'Tidak sehat', '#e0463c', 'Persingkat durasi, atau pindah ke dalam ruangan.'],
  [300, 'Sangat tidak sehat', '#9156a8', 'Hindari olahraga di luar.'],
  [500, 'Berbahaya', '#8a2b45', 'Jangan olahraga di luar.'],
];

// at: posisi jarum 0-1. Tiap kategori mendapat lebar yang sama di meter.
export function aqiInfo(aqi) {
  const v = Math.max(0, aqi);
  let i = LEVELS.findIndex(([max]) => Math.round(v) <= max);
  if (i < 0) i = LEVELS.length - 1;
  const low = i ? LEVELS[i - 1][0] : 0;
  const [max, label, color, advice] = LEVELS[i];
  return { label, color, advice, at: Math.min(1, (i + Math.max(0, Math.min(1, (v - low) / (max - low)))) / LEVELS.length) };
}

const point = (t, r) => [120 - Math.cos(t * Math.PI) * r, 120 - Math.sin(t * Math.PI) * r].map((v) => v.toFixed(1)).join(' ');

export function createMeter() {
  const arcs = LEVELS.map(([, , color], i) => svg('path', { d: `M${point(i / 6 + 0.008, 98)}A98 98 0 0 1 ${point((i + 1) / 6 - 0.008, 98)}`, fill: 'none', stroke: color, 'stroke-width': 20 }));
  const needle = svg('g', { class: 'needle' }, svg('path', { d: 'M114 120L120 38L126 120Z', fill: 'currentColor' }), svg('circle', { cx: 120, cy: 120, r: 11, fill: 'currentColor' }));
  return {
    node: svg('svg', { viewBox: '0 0 240 134', 'aria-hidden': 'true' }, ...arcs, needle),
    set(at) { needle.style.transform = `rotate(${at * 180 - 90}deg)`; },
  };
}
