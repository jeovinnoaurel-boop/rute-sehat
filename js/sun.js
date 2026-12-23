// Posisi matahari dan bayangan. Rumus ringkas, selisihnya di bawah satu derajat.
const RAD = Math.PI / 180;

// Zona waktu tanpa jaringan: WIB, WITA, WIT, dan perkiraan dari bujur di luar Indonesia.
export function zoneOf({ lat, lon }) {
  if (lat > -11.5 && lat < 6.5 && lon > 94 && lon < 141.1) return lon < 114.45 ? 7 : lon < 125.3 ? 8 : 9;
  return Math.round(lon / 15);
}

// Arah (derajat dari utara, searah jarum jam) dan tinggi matahari untuk jam setempat.
export function sunAt({ lat, lon }, hour, zone, date = new Date()) {
  const utc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) + (hour - zone) * 3600000;
  const d = utc / 86400000 + 2440587.5 - 2451545;
  const g = (357.529 + 0.98560028 * d) * RAD;
  const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const dec = Math.asin(Math.sin(e) * Math.sin(l));
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const h = ((18.697374558 + 24.06570982441908 * d) * 15 + lon) * RAD - ra;
  const altitude = Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(h));
  const azimuth = Math.atan2(-Math.sin(h), Math.tan(dec) * Math.cos(lat * RAD) - Math.sin(lat * RAD) * Math.cos(h));
  return { azimuth: (azimuth / RAD + 360) % 360, altitude: altitude / RAD };
}

const FROM = ['utara', 'timur laut', 'timur', 'tenggara', 'selatan', 'barat daya', 'barat', 'barat laut'];
export const sideOf = (azimuth) => FROM[Math.round(azimuth / 45) % 8];

// Geseran bayangan [timur, utara] dalam meter untuk tiap meter tinggi gedung.
export function shadowPerMeter({ azimuth, altitude }) {
  if (altitude <= 2) return null;
  const length = Math.min(6, 1 / Math.tan(altitude * RAD));
  return [-Math.sin(azimuth * RAD) * length, -Math.cos(azimuth * RAD) * length];
}
