// Nama daerah dari koordinat GPS atau titik di peta. Data OpenStreetMap lewat Nominatim.
// Nama yang dipakai kota dan kabupaten sekaligus. Yang kabupaten diberi tanda supaya tidak tertukar.
const TWIN = /^(Kabupaten|Kab\.) (Tangerang|Serang|Bogor|Bekasi|Bandung|Cirebon|Sukabumi|Tasikmalaya|Semarang|Magelang|Pekalongan|Tegal|Blitar|Kediri|Madiun|Malang|Mojokerto|Pasuruan|Probolinggo)$/;
const clean = (s = '') => s.replace(/^(Kota Administrasi|Kota|Kabupaten) /, '').trim();

// Kecamatan dulu, lalu kota atau kabupaten: "Coblong, Bandung".
export function nameOf(a = {}) {
  const jakarta = /Ibukota/i.test(a.city ?? a.state ?? '');
  const city = clean((jakarta && a.city_district) || (jakarta ? 'Jakarta' : a.city ?? a.county ?? a.region ?? a.town ?? a.state));
  const twin = !jakarta && !a.city && TWIN.exec(a.county ?? '');
  const area = [a.district, a.municipality, jakarta ? null : a.city_district, a.suburb, a.town, a.village, a.hamlet]
    .map((v) => v && clean(v)).find((v) => v && v !== city);
  return [area, twin ? `Kab. ${twin[2]}` : city].filter(Boolean).join(', ');
}

let last = 0;
export async function nameAt({ lat, lon }, signal) {
  // Layanan ini meminta paling banyak 1 permintaan per detik.
  const wait = last + 1100 - Date.now();
  if (wait > 0) await new Promise((ok) => { setTimeout(ok, wait); });
  if (signal?.aborted) throw signal.reason;
  last = Date.now();
  // Tiga desimal, sekitar 100 meter: cukup untuk nama daerah tanpa mengirim titik persisnya.
  const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&addressdetails=1&accept-language=id&lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return nameOf((await res.json()).address);
}
