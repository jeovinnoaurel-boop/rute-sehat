// Rute memutar: titik bantu di lingkaran yang melewati titik awal, lalu disambung OSRM.

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export function distance([lon1, lat1], [lon2, lat2]) {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function offset([lon, lat], bearing, meters) {
  const d = meters / R;
  const b = rad(bearing);
  const la = Math.asin(Math.sin(rad(lat)) * Math.cos(d) + Math.cos(rad(lat)) * Math.sin(d) * Math.cos(b));
  const lo = rad(lon) + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(rad(lat)), Math.cos(d) - Math.sin(rad(lat)) * Math.sin(la));
  return [deg(lo), deg(la)];
}

export function loopPoints(start, bearing, circumference) {
  const radius = circumference / (2 * Math.PI);
  const center = offset(start, bearing, radius);
  return [start, ...[90, 180, 270].map((s) => offset(center, bearing + 180 + s, radius)), start];
}

const bearingTo = ([lon1, lat1], [lon2, lat2]) => deg(Math.atan2(
  Math.sin(rad(lon2 - lon1)) * Math.cos(rad(lat2)),
  Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lon2 - lon1)),
));

// Belah ketupat dari titik awal ke tempat tujuan dan kembali lewat sisi lain.
export function viaPoints(start, spot, perimeter) {
  const d = distance(start, spot);
  const side = Math.sqrt(Math.max(0, (perimeter / 4) ** 2 - (d / 2) ** 2));
  const b = bearingTo(start, spot);
  const middle = offset(start, b, d / 2);
  return [start, offset(middle, b + 90, side), spot, offset(middle, b - 90, side), start];
}

// Porsi jarak yang melewati ruas yang sudah dilalui.
export function repeatShare(coords) {
  const seen = new Set();
  let total = 0;
  let repeated = 0;
  for (let i = 1; i < coords.length; i++) {
    const len = distance(coords[i - 1], coords[i]);
    const key = edge(coords[i - 1], coords[i]);
    total += len;
    if (seen.has(key)) repeated += len;
    seen.add(key);
  }
  return total ? repeated / total : 0;
}

// Buang cabang buntu: maju ke suatu titik lalu balik lewat ruas yang sama.
export function trimSpurs(coords) {
  const out = [];
  for (const c of coords) {
    const back = out.at(-2);
    if (back && back[0] === c[0] && back[1] === c[1]) out.pop();
    else if (!out.length || out.at(-1).join() !== c.join()) out.push(c);
  }
  return out;
}

const edge = (a, b) => [a.join(), b.join()].sort().join('|');

// Gabungkan langkah OSRM jadi satu garis, sambil mengingat nama jalan tiap ruas.
export function joinSteps(steps) {
  const line = [];
  const nameOf = new Map();
  for (const s of steps) {
    s.coords.forEach((c, i) => {
      if (i && s.name) nameOf.set(edge(s.coords[i - 1], c), s.name);
      if (line.at(-1)?.join() !== c.join()) line.push(c);
    });
  }
  const coords = trimSpurs(line);
  return { coords, names: coords.slice(1).map((c, i) => nameOf.get(edge(coords[i], c)) ?? '') };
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

const lengthOf = (coords) => coords.reduce((s, c, i) => s + (i ? distance(coords[i - 1], c) : 0), 0);

// Server FOSSGIS meminta maksimal 1 permintaan per detik.
let lastCall = 0;
async function osrm(points, profile, signal) {
  const wait = lastCall + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  signal?.throwIfAborted();
  lastCall = Date.now();
  const path = points.map((p) => p.map((n) => n.toFixed(5)).join(',')).join(';');
  const url = `https://routing.openstreetmap.de/routed-${profile}/route/v1/${profile}/${path}?overview=false&geometries=geojson&steps=true`;
  const timeout = AbortSignal.timeout(20000);
  const res = await fetch(url, { signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) throw new Error(`Layanan rute menjawab ${res.status}`);
  const data = await res.json();
  if (data.code !== 'Ok') throw new Error('Tidak ada jalan yang bisa disambung dari titik ini');
  const steps = data.routes[0].legs.flatMap((l) => l.steps).map((x) => ({ name: x.name, coords: x.geometry.coordinates }));
  const line = joinSteps(steps);
  return { ...line, meters: lengthOf(line.coords) };
}

// shape(panjang) mengembalikan titik-titik yang harus dilewati.
export async function makeLoop(shape, targetMeters, profile, signal) {
  let size = targetMeters / 1.3;
  let best = null;
  for (let i = 0; i < 3; i++) {
    const r = await osrm(shape(size), profile, signal);
    if (r.meters < 100) break;
    const error = Math.abs(r.meters - targetMeters) / targetMeters;
    if (!best || error < best.error) best = { ...r, error, repeat: repeatShare(r.coords) };
    if (error < 0.1) break;
    size *= Math.min(2, Math.max(0.4, targetMeters / r.meters));
  }
  if (!best) throw new Error('Tidak ada jalan yang bisa disambung dari titik ini');
  return best;
}

// Rute yang melewati tempat populer sedikit diutamakan.
export const routeCost = (r) => r.error + r.repeat - (r.via ? 0.15 : 0);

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
