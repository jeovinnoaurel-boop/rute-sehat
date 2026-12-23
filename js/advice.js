// Menjawab satu pertanyaan: berangkat sekarang, atau tunggu sampai kapan?
import { TIMES, planDay, bestHour } from './score.js';

const OK = 60;
const POOR = 40;
// Di atas 55 µg/m³ (AQI 151, "Tidak sehat") app tidak menyuruh berangkat, seenak apa pun cuacanya.
const DIRTY = 55;
const nice = (h) => h.comfort >= OK && !(h.pm25 > DIRTY);

// Semua jam sampai besok. comfort = cuaca saja, score = cuaca + kebiasaan (hanya mode Otomatis).
export function timeline(hours, now, opts) {
  const range = TIMES[opts.time ?? 'auto'];
  const free = (opts.time ?? 'auto') === 'auto';
  return [...new Set(hours.map((h) => h.date))].filter((d) => d >= now.date).slice(0, 2)
    .flatMap((d) => planDay(hours, d, now, { ...opts, time: 'auto' }))
    .map((h) => (free ? h : { ...h, score: h.comfort, why: '', cuts: { ...h.cuts, habit: 0 }, allowed: h.hour >= range.from && h.hour <= range.to }));
}

// Jam pertama setelah h yang sudah tidak nyaman lagi pada hari yang sama. null = nyaman terus.
export function endOf(list, h) {
  return list.find((x) => x.date === h.date && x.hour > h.hour && !nice(x)) ?? null;
}

// go: berangkat. ok: bisa, nanti lebih enak. wait: tunggu. meh: kurang nyaman tapi menunggu percuma. inside: di dalam saja.
export function advise(list, now) {
  const at = list.find((h) => h.date === now.date && h.hour === now.hour) ?? null;
  const later = list.filter((h) => h.allowed && h !== at);
  const today = bestHour(later.filter((h) => h.date === now.date));
  const next = bestHour(later.filter((h) => h.date !== now.date));
  const best = today && (nice(today) || !next || next.comfort < today.comfort + 10) ? today : next;
  const usable = at?.allowed === true;
  let mode = 'inside';
  if (usable && nice(at)) mode = today && today.comfort >= at.comfort + 15 ? 'ok' : 'go';
  else if (best && best.comfort >= POOR && (!usable || best.comfort >= at.comfort + 10 || (nice(best) && !nice(at)))) mode = 'wait';
  else if (usable && at.comfort >= POOR) mode = 'meh';
  const pick = mode === 'go' || mode === 'meh' ? at : mode === 'inside' ? null : best;
  return { mode, now: at, pick, end: pick && nice(pick) ? endOf(list, pick) : null };
}

const n = (v) => Math.round(v);
const PHRASE = {
  storm: () => 'ada potensi petir',
  rain: (h) => `peluang hujan ${n(h.rainProb ?? 0)}%`,
  heat: (h) => `terasa panas ${n(h.feels)}°`,
  air: (h) => `polusi PM2,5 ${n(h.pm25)}`,
  uv: (h) => `UV mencapai ${n(h.uv)}`,
  wind: (h) => `angin ${n(h.wind)} km/jam`,
  dark: () => 'gelap',
};
// Penyebab terbesar skor turun, paling banyak max alasan.
export function causes(h, max = 2) {
  return Object.entries(h.cuts).filter(([k, v]) => PHRASE[k] && v >= 8).sort((a, b) => b[1] - a[1]).slice(0, max)
    .map(([k]) => PHRASE[k](h));
}

// Selisih nyata antara jam yang disarankan dan jam terburuk. null jika bedanya tidak berarti.
export function stakes(list, pick) {
  if (!pick) return null;
  const worst = (k) => list.reduce((w, h) => (typeof h[k] === 'number' && (!w || h[k] > w[k]) ? h : w), null);
  const air = worst('pm25');
  if (air && typeof pick.pm25 === 'number' && air.pm25 >= 25 && air.pm25 >= pick.pm25 * 1.4) return { kind: 'air', worst: air };
  const hot = worst('feels');
  if (hot && typeof pick.feels === 'number' && hot.feels >= 33 && hot.feels >= pick.feels + 4) return { kind: 'heat', worst: hot };
  return null;
}

// Menit dari sekarang sampai jam mulai h.
export const minutesTo = (h, now) => Math.round((Date.parse(`${h.date}T00:00:00Z`) - Date.parse(`${now.date}T00:00:00Z`)) / 6e4) + h.hour * 60 - now.hour * 60 - (now.minute ?? 0);
