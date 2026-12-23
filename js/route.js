// Hitungan kecil untuk sebuah rute: jarak, nama jalan, tanjakan, dan berkas GPX.

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
export function distance([lon1, lat1], [lon2, lat2]) {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Nama jalan sesuai urutan dilewati, dengan total jaraknya. Ruas di bawah 40 m diabaikan.
export function streetsOf({ coords, names }) {
  const total = new Map();
  let unnamed = 0;
  names.forEach((name, i) => {
    const len = distance(coords[i], coords[i + 1]);
    if (name) total.set(name, (total.get(name) ?? 0) + len); else unnamed += len;
  });
  return { list: [...total].filter(([, m]) => m >= 40).map(([name, meters]) => ({ name, meters })), unnamed };
}

// Langkah per kilometer untuk tinggi badan sekitar 165 cm. Langkah lari lebih panjang, jadi jumlahnya lebih sedikit.
const STEPS = { jalan: 1450, lari: 1200 };
export const stepsFor = (meters, activity) => (STEPS[activity] ? Math.round((meters / 1000) * STEPS[activity] / 100) * 100 : null);

// Satu putaran diulang jadi rute utuh.
export function repeatLap(lap, count, title) {
  const coords = [...lap.coords];
  const names = [...lap.names];
  for (let i = 1; i < count; i++) { coords.push(...lap.coords.slice(1)); names.push(...lap.names); }
  return { ...lap, coords, names, meters: lap.meters * count, repeat: 0, laps: { count, meters: lap.meters }, title };
}

// Total tanjakan. Naik-turun di bawah 5 m dianggap derau (gedung, pohon).
export function climbOf(elevation) {
  const smooth = elevation.map((_, i) => {
    const w = elevation.slice(Math.max(0, i - 2), i + 3);
    return w.reduce((a, b) => a + b, 0) / w.length;
  });
  let ref = smooth[0];
  let climb = 0;
  for (const v of smooth) {
    if (v - ref >= 5) { climb += v - ref; ref = v; } else if (v < ref) ref = v;
  }
  return climb;
}

export function toGpx(route, name) {
  const pts = route.coords.map(([lon, lat]) => `<trkpt lat="${lat}" lon="${lon}"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Rute Sehat" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${name}</name><trkseg>${pts}</trkseg></trk></gpx>`;
}

// Jarak kumulatif di tiap titik.
export function along(coords) {
  const at = [0];
  for (let i = 1; i < coords.length; i++) at.push(at[i - 1] + distance(coords[i - 1], coords[i]));
  return at;
}
