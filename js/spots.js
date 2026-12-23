// Tempat olahraga populer. Pilihan tempatnya kurasi manual, koordinatnya dari OpenStreetMap.
import { distance } from './route.js';
import { PHOTOS } from './spot-photos.js';

const LIST = `
Gelora Bung Karno|kompleks stadion|-6.21860,106.80261|Jakarta
Monas|taman kota|-6.17540,106.82717|Jakarta
Tebet Eco Park|taman kota|-6.24037,106.85243|Jakarta
Taman Suropati|taman kota|-6.19941,106.83263|Jakarta
Lapangan Banteng|taman kota|-6.17026,106.83491|Jakarta
Hutan Kota Srengseng|hutan kota|-6.21080,106.76468|Jakarta
Scientia Square Park|taman|-6.25768,106.61519|Tangerang
Universitas Indonesia|kampus|-6.36032,106.82719|Depok
Hutan Kota Bekasi|hutan kota|-6.23511,106.99210|Bekasi
Lapangan Sempur|lapangan|-6.59163,106.80079|Bogor
Kebun Raya Bogor|kebun raya|-6.59830,106.79942|Bogor
Lapangan Gasibu|lapangan|-6.90113,107.61993|Bandung
Taman Tegallega|taman kota|-6.93401,107.60333|Bandung
GOR Saparua|gelanggang olahraga|-6.90865,107.61622|Bandung
GOR Tri Lomba Juang|gelanggang olahraga|-6.99031,110.41835|Semarang
Stadion Manahan|kompleks stadion|-7.55558,110.80650|Solo
Grha Sabha Pramana UGM|kampus|-7.77022,110.37796|Yogyakarta
Stadion Mandala Krida|kompleks stadion|-7.79602,110.38410|Yogyakarta
Alun-Alun Kidul|alun-alun|-7.81184,110.36320|Yogyakarta
Taman Bungkul|taman kota|-7.29122,112.73987|Surabaya
Lapangan Thor|lapangan|-7.28713,112.73048|Surabaya
Kebun Bibit Wonorejo|taman kota|-7.31230,112.78900|Surabaya
Jalan Besar Ijen|jalan boulevard|-7.97089,112.62244|Malang
Stadion Gajayana|kompleks stadion|-7.97566,112.62507|Malang
Bajra Sandhi Renon|lapangan|-8.67175,115.23389|Denpasar
Pantai Sanur|pantai|-8.67379,115.26268|Denpasar
Lapangan Merdeka Medan|lapangan|3.59032,98.67866|Medan
Taman Cadika|taman kota|3.53058,98.65958|Medan
Kambang Iwak|taman danau|-2.98981,104.74599|Palembang
Jakabaring Sport City|kompleks olahraga|-3.01684,104.79629|Palembang
Lapangan Merdeka Balikpapan|lapangan|-1.27960,116.81461|Balikpapan
Pantai Losari|pantai|-5.14338,119.40756|Makassar
Lapangan Karebosi|lapangan|-5.13477,119.41222|Makassar`;

export const SPOTS = LIST.trim().split('\n').map((row) => {
  const [name, kind, at, city] = row.split('|');
  const [lat, lon] = at.split(',').map(Number);
  return { name, kind, city, lat, lon, popular: true, photo: PHOTOS[name] ?? null };
});

export function nearest(list, place, maxMeters, limit = 6) {
  return list.map((s) => ({ ...s, meters: distance([place.lon, place.lat], [s.lon, s.lat]) }))
    .filter((s) => s.meters <= maxMeters)
    .sort((a, b) => a.meters - b.meters)
    .slice(0, limit);
}

const KIND = { park: 'taman', stadium: 'stadion', track: 'lintasan lari' };

// Cadangan untuk kota yang belum dikurasi. Server ini bisa lambat.
export async function parksNear({ lat, lon }, signal) {
  const at = `around:5000,${lat.toFixed(3)},${lon.toFixed(3)}`;
  const query = `[out:json][timeout:25];way(${at})[leisure~"^(park|stadium|track)$"][name];out tags center 40;`;
  const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: query }), signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { elements } = await res.json();
  const seen = new Set();
  return elements.filter((e) => e.center && !seen.has(e.tags.name) && seen.add(e.tags.name))
    .map((e) => ({ name: e.tags.name, kind: KIND[e.tags.leisure], lat: e.center.lat, lon: e.center.lon, popular: false }));
}
