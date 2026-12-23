import { ACTIVITIES, TIMES, grade, mergeHours, localNow, planDay, bestHour } from './score.js';
import { distance, loopPoints, viaPoints, makeLoop, routeCost, climbOf, toGpx } from './route.js';
import { createSky } from './sky.js';
import { SPOTS, nearest, parksNear } from './spots.js';

const $ = (id) => document.getElementById(id);
const STORE = 'rute-sehat';
const DEFAULT_PLACE = { name: 'Jakarta Pusat', lat: -6.1754, lon: 106.8272 };

function load(key) {
  try { return JSON.parse(localStorage.getItem(`${STORE}:${key}`)); } catch { return null; }
}
function save(key, value) {
  try { localStorage.setItem(`${STORE}:${key}`, JSON.stringify(value)); } catch { /* mode privat atau penuh */ }
}
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const prefs = load('prefs') ?? {};
const state = {
  place: prefs.place ?? DEFAULT_PLACE,
  activity: ACTIVITIES[prefs.activity] ? prefs.activity : 'lari',
  sensitive: prefs.sensitive === true,
  time: TIMES[prefs.time] ? prefs.time : 'auto',
  day: null,
  km: null,
  forecast: null,
  picked: null,
  routes: [],
  route: 0,
  spots: [],
};
const savePrefs = () => save('prefs', { place: state.place, activity: state.activity, sensitive: state.sensitive, time: state.time });

const jam = (h) => `${String(h).padStart(2, '0')}.00`;
const num = (v, digits = 0) => v.toLocaleString('id-ID', { maximumFractionDigits: digits });
const known = (v) => typeof v === 'number';
const dayName = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('id-ID', { weekday: 'long', timeZone: 'UTC' });

// Bangun ulang hanya jika pilihannya berubah, supaya penanda bisa meluncur.
const groups = {};
function radios(id, options, current, onPick) {
  const key = JSON.stringify(options);
  let g = groups[id];
  if (g?.key !== key) {
    g?.seg.remove();
    const thumb = el('i', { className: 'thumb' });
    const inputs = options.map(([value]) => el('input', { type: 'radio', name: id, value }));
    const seg = el('div', { className: 'seg' }, thumb, ...options.map(([, label], i) => el('label', { className: 'opt' }, inputs[i], el('span', { textContent: label }))));
    g = groups[id] = { key, seg, thumb, inputs, place() {
      const on = inputs.find((n) => n.checked)?.parentElement;
      if (!on) return;
      thumb.style.width = `${on.offsetWidth}px`;
      thumb.style.transform = `translateX(${on.offsetLeft}px)`;
    } };
    inputs.forEach((n, i) => n.addEventListener('change', () => { g.place(); g.onPick(options[i][0]); }));
    $(id).append(seg);
    new ResizeObserver(() => g.place()).observe(seg);
  }
  g.onPick = onPick;
  options.forEach(([value], i) => { g.inputs[i].checked = value === current; });
  g.place();
  // Penempatan pertama langsung, setelah itu baru meluncur.
  if (!g.ready) { g.ready = true; g.thumb.style.transition = 'none'; g.place(); void g.thumb.offsetWidth; setTimeout(() => { g.thumb.style.transition = ''; }, 300); }
}

/* ---------- Prakiraan ---------- */

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

let forecastRun = 0;
async function loadForecast() {
  const run = ++forecastRun;
  const { lat, lon } = state.place;
  const q = `latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&timezone=auto&forecast_days=3`;
  $('retry').hidden = true;
  $('why').hidden = $('back').hidden = true;
  $('clock').textContent = '';
  $('headline').textContent = 'Menghitung jam terbaik';
  $('reason').textContent = 'Mengambil prakiraan cuaca dan polusi.';
  const [weather, air] = await Promise.allSettled([
    getJson(`https://api.open-meteo.com/v1/forecast?${q}&hourly=apparent_temperature,precipitation_probability,precipitation,wind_speed_10m,uv_index,is_day,weather_code`),
    getJson(`https://air-quality-api.open-meteo.com/v1/air-quality?${q}&hourly=pm2_5`),
  ]);
  if (run !== forecastRun) return;

  if (weather.status === 'fulfilled') {
    state.forecast = {
      key: `${lat.toFixed(3)},${lon.toFixed(3)}`,
      savedAt: Date.now(),
      utcOffset: weather.value.utc_offset_seconds,
      hours: mergeHours(weather.value, air.status === 'fulfilled' ? air.value : null),
    };
    save('forecast', state.forecast);
    state.stale = false;
  } else {
    const old = load('forecast');
    const usable = old?.key === `${lat.toFixed(3)},${lon.toFixed(3)}`
      && old.hours.at(-1).date > localNow(old.utcOffset).date;
    state.forecast = usable ? old : null;
    state.stale = usable;
  }
  state.picked = null;
  renderWhen();
}

function reasons(h) {
  const bits = [];
  if (known(h.feels)) bits.push(`terasa ${num(h.feels)}°C`);
  if (known(h.rainProb)) bits.push(`peluang hujan ${num(h.rainProb)}%`);
  bits.push(known(h.pm25) ? `PM2,5 ${num(h.pm25)} µg/m³` : 'data polusi tidak tersedia');
  return bits.join(', ');
}

const sky = createSky({ hero: $('hero'), scene: $('scene'), range: $('hour'), onChange: (i) => { state.picked = view.scored[i].hour; renderHour(); } });
let view = { scored: [], best: null };

function renderWhen() {
  if (!state.forecast) {
    view = { scored: [], best: null };
    sky.setData([], -1, 0);
    $('headline').textContent = 'Prakiraan belum bisa dimuat';
    $('clock').textContent = '';
    $('reason').textContent = 'Layanan cuaca tidak menjawab. Periksa koneksi internetmu, lalu coba lagi.';
    $('retry').hidden = false;
    $('why').hidden = $('back').hidden = true;
    $('detail-title').textContent = 'Rincian skor';
    $('detail').classList.add('empty');
    return;
  }
  $('detail').classList.remove('empty');
  const { hours, utcOffset } = state.forecast;
  const now = localNow(utcOffset);
  const plan = (d) => planDay(hours, d, now, { activity: state.activity, sensitive: state.sensitive, time: state.time, km: state.km });
  // Hari yang jam wajarnya sudah lewat tidak ditawarkan lagi.
  const days = [...new Set(hours.map((h) => h.date))].filter((d) => d >= now.date && plan(d).some((h) => h.allowed)).slice(0, 2);
  if (!days.includes(state.day)) state.day = days[0];
  const label = (d) => (d === now.date ? 'Hari ini' : new Date(d) - new Date(now.date) === 864e5 ? 'Besok' : dayName(d));
  radios('day', days.map((d) => [d, label(d)]), state.day, (d) => { state.day = d; state.picked = null; renderWhen(); });

  const scored = plan(state.day);
  const best = bestHour(scored.filter((h) => h.allowed));
  const notes = [];
  if (best.storm) notes.push('Ada potensi petir. Lebih aman olahraga di dalam ruangan.');
  const tempting = scored.filter((h) => h.cuts.habit && h.comfort > best.comfort + 4).sort((x, y) => y.comfort - x.comfort)[0];
  if (tempting) notes.push(`Jam ${jam(tempting.hour)} cuacanya lebih nyaman, tapi ${tempting.why}, jadi tidak dipilih.`);
  if (state.day === days[0] && days[1]) {
    const next = bestHour(plan(days[1]).filter((h) => h.allowed));
    if (next.score >= best.score + 10) notes.push(`Kalau bisa menunggu, ${label(days[1]).replace('Besok', 'besok')} jam ${jam(next.hour)} lebih pas dengan skor ${next.score}.`);
  }
  view = { scored, best, notes: notes.join(' '), day: label(state.day) };
  const index = Math.max(0, scored.findIndex((h) => h.hour === (state.picked ?? best.hour)));
  sky.setData(scored, scored.indexOf(best), index);
  renderHour();
  $('announce').textContent = `${$('headline').textContent} ${$('clock').textContent}. ${$('reason').textContent}`;
}

function renderHour() {
  const { scored, best, notes, day } = view;
  const h = scored.find((x) => x.hour === state.picked) ?? best;
  const { verb } = ACTIVITIES[state.activity];
  const Verb = verb[0].toUpperCase() + verb.slice(1);
  const full = day === dayName(state.day) ? day : `${day}, ${dayName(state.day)}`;
  const isBest = h === best;
  $('headline').textContent = !isBest ? `${Verb} jam segini: ${grade(h.score).toLowerCase()}`
    : best.score >= 40 ? `${Verb} paling pas jam` : `${day} kurang cocok untuk ${verb}, paling mendingan jam`;
  $('clock').textContent = jam(h.hour);
  const old = state.stale ? ` Kamu sedang offline, ini data dari ${new Date(state.forecast.savedAt).toLocaleString('id-ID', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}.` : '';
  $('reason').textContent = `${full}. Skor ${h.score} dari 100: ${reasons(h)}.${old}`;
  $('why').textContent = notes;
  $('why').hidden = !isBest || !notes;
  $('back').hidden = isBest;
  $('back').textContent = `Kembali ke jam ${jam(best.hour)}`;
  $('hour').setAttribute('aria-valuetext', `Jam ${jam(h.hour)}, skor ${h.score}, ${grade(h.score)}${isBest ? ', jam terbaik' : ''}`);

  const none = 'tidak ada data';
  const rainText = known(h.rainProb) ? `${num(h.rainProb)}%, ${num(h.rainMm ?? 0, 1)} mm` : none;
  $('detail-title').textContent = `${jam(h.hour)} sampai ${jam(h.end)}`;
  renderDetail([
    ['Suhu terasa', known(h.feels) ? `${num(h.feels)}°C` : none, h.cuts.heat],
    ['Hujan', h.storm ? `${rainText}, petir` : rainText, h.cuts.rain + h.cuts.storm],
    ['PM2,5', known(h.pm25) ? `${num(h.pm25)} µg/m³` : none, h.cuts.air],
    ['Indeks UV', known(h.uv) ? num(h.uv) : none, h.cuts.uv],
    ['Angin', known(h.wind) ? `${num(h.wind)} km/jam` : none, h.cuts.wind],
    ['Cahaya', h.isDay ? 'terang' : 'gelap', h.cuts.dark],
    ['Waktu', h.why || 'wajar', h.cuts.habit],
  ]);
}

function renderDetail(rows) {
  const box = $('detail');
  if (!box.children.length) {
    box.append(...rows.map(([name]) => el('div', {}, el('dt', { textContent: name }), el('dd'), el('dd', { className: 'cut' }), el('i', { className: 'meter' }, el('b')))));
    box.querySelectorAll('.meter').forEach((m) => m.setAttribute('aria-hidden', 'true'));
  }
  rows.forEach(([, value, cut], i) => {
    const [, v, c, m] = box.children[i].children;
    v.textContent = value;
    c.textContent = cut ? `−${cut} poin` : 'aman';
    m.firstChild.style.transform = `scaleX(${Math.min(1, cut / 50)})`;
  });
}

$('back').addEventListener('click', () => { sky.moveTo(view.scored.indexOf(view.best)); $('hour').focus({ preventScroll: true }); });

/* ---------- Lokasi ---------- */

function togglePlace(open) {
  $('place-panel').hidden = !open;
  $('place-btn').setAttribute('aria-expanded', open);
  if (open) $('place-input').focus();
}

function setPlace(place, { fly = true } = {}) {
  state.place = place;
  $('place-name').textContent = place.name;
  savePrefs();
  clearRoutes();
  marker?.setLngLat([place.lon, place.lat]);
  if (fly) map?.jumpTo({ center: [place.lon, place.lat], zoom: 14 });
  loadForecast();
  loadSpots();
}

$('place-btn').addEventListener('click', () => togglePlace($('place-panel').hidden));
$('place-panel').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { togglePlace(false); $('place-btn').focus(); }
});
$('place-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const query = $('place-input').value.trim();
  const status = $('place-status');
  $('place-results').replaceChildren();
  if (query.length < 2) { status.textContent = 'Ketik minimal dua huruf.'; return; }
  status.textContent = 'Mencari lokasi.';
  try {
    const { results = [] } = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=5&language=id&name=${encodeURIComponent(query)}`);
    if (query !== $('place-input').value.trim()) return;
    status.textContent = results.length ? '' : `"${query}" tidak ditemukan. Coba nama kota yang lebih besar.`;
    $('place-results').replaceChildren(...results.map((r) => {
      const b = el('button', { type: 'button', textContent: [r.name, r.admin2, r.admin1, r.country].filter((v, i, a) => v && a.indexOf(v) === i).join(', ') });
      b.addEventListener('click', () => { togglePlace(false); setPlace({ name: r.name, lat: r.latitude, lon: r.longitude }); $('place-btn').focus(); });
      return el('li', {}, b);
    }));
  } catch {
    status.textContent = 'Pencarian gagal. Periksa koneksi, lalu coba lagi.';
  }
});
$('gps-btn').addEventListener('click', () => {
  const status = $('place-status');
  if (!navigator.geolocation) { status.textContent = 'Browser ini tidak mendukung lokasi.'; return; }
  status.textContent = 'Mencari posisimu.';
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => { status.textContent = ''; togglePlace(false); setPlace({ name: 'Lokasiku', lat: coords.latitude, lon: coords.longitude }); },
    (err) => { status.textContent = err.code === 1 ? 'Izin lokasi ditolak. Cari nama kota atau ketuk peta sebagai gantinya.' : 'Posisi tidak ditemukan. Coba lagi di tempat terbuka.'; },
    { enableHighAccuracy: true, timeout: 12000 },
  );
});

/* ---------- Tempat olahraga ---------- */

let spotJob = null;
async function loadSpots() {
  spotJob?.abort();
  spotJob = null;
  const { place } = state;
  const popular = nearest(SPOTS, place, 15000);
  $('spots-title').textContent = popular.length ? 'Tempat lari populer di sekitarmu' : 'Taman dan lintasan di sekitarmu';
  if (popular.length) { showSpots(popular, ''); return; }
  const key = `${place.lat.toFixed(2)},${place.lon.toFixed(2)}`;
  const cached = load('parks');
  const empty = 'Belum ada tempat tercatat di sekitar sini. Titik awal tetap bisa dipilih di peta.';
  const note = 'Dari data peta, jadi belum tentu ramai pelari.';
  if (cached?.key === key) { const near = nearest(cached.list, place, 6000); showSpots(near, near.length ? note : empty); return; }
  showSpots([], 'Mencari taman terdekat di data peta. Ini bisa sampai setengah menit, bagian lain tetap bisa dipakai.');
  const job = spotJob = new AbortController();
  const timer = setTimeout(() => job.abort('lama'), 45000);
  try {
    const list = await parksNear(place, job.signal);
    if (job !== spotJob) return;
    save('parks', { key, list });
    const near = nearest(list, place, 6000);
    showSpots(near, near.length ? note : empty);
  } catch {
    if (job === spotJob) showSpots([], 'Daftar taman gagal dimuat. Pilih titik awal langsung di peta.');
  } finally { clearTimeout(timer); }
}

const km = (m) => (m < 950 ? `${num(Math.round(m / 50) * 50)} m` : `${num(m / 1000, 1)} km`);
const atSpot = (s) => distance([s.lon, s.lat], [state.place.lon, state.place.lat]) < 150;

function showSpots(list, note) {
  state.spots = list;
  $('spots-note').textContent = note;
  $('spots').hidden = !list.length;
  $('spots').replaceChildren(...list.map((s) => {
    const here = atSpot(s);
    const b = el('button', { type: 'button' }, el('strong', { textContent: s.name }), el('small', { textContent: here ? `${s.kind}, titik awalmu` : `${s.kind}, ${km(s.meters)}` }));
    b.setAttribute('aria-pressed', here);
    b.addEventListener('click', () => startAt(s));
    return el('li', {}, b);
  }));
  drawSpots();
}

function startAt(s) {
  setPlace({ name: s.name, lat: s.lat, lon: s.lon });
  $('spots').querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
}

function drawSpots() {
  if (!mapReady) return;
  map.getSource('spots').setData({ type: 'FeatureCollection', features: state.spots.map((s, i) => ({ type: 'Feature', properties: { i, name: s.name }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) });
}

/* ---------- Peta dan rute ---------- */

let map = null;
let marker = null;
let mapReady = false;
let routeJob = null;
let lineFrame = 0;
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function initMap() {
  if (!window.maplibregl) { $('map-status').textContent = 'Peta tidak bisa dimuat. Periksa koneksi, lalu buka ulang app.'; return; }
  try {
    map = new maplibregl.Map({
      container: 'map',
      style: `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`,
      center: [state.place.lon, state.place.lat],
      zoom: 14,
      cooperativeGestures: true,
      attributionControl: { compact: true },
      locale: {
        'CooperativeGesturesHandler.WindowsHelpText': 'Tahan Ctrl sambil scroll untuk zoom peta',
        'CooperativeGesturesHandler.MacHelpText': 'Tahan ⌘ sambil scroll untuk zoom peta',
        'CooperativeGesturesHandler.MobileHelpText': 'Pakai dua jari untuk menggeser peta',
      },
    });
  } catch {
    $('map-status').textContent = 'Perangkat ini tidak bisa menampilkan peta.';
    return;
  }
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  map.addControl(new maplibregl.GeolocateControl({ trackUserLocation: true, positionOptions: { enableHighAccuracy: true } }));
  marker = new maplibregl.Marker({ color: dark ? '#f2f6fa' : '#13283d' }).setLngLat([state.place.lon, state.place.lat]).addTo(map);
  map.on('click', (e) => {
    const r = 14;
    const hit = mapReady && map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ['spots'] })[0];
    if (hit) startAt(state.spots[hit.properties.i]);
    else setPlace({ name: 'Titik di peta', lat: e.lngLat.lat, lon: e.lngLat.lng }, { fly: false });
  });
  map.on('load', () => {
    $('map-status')?.remove();
    if (dark) map.getStyle().layers.filter((l) => l.type === 'background').forEach((l) => map.setPaintProperty(l.id, 'background-color', '#101f30'));
    map.addSource('route', { type: 'geojson', data: emptyLine() });
    const layout = { 'line-cap': 'round', 'line-join': 'round' };
    map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout, paint: { 'line-color': dark ? '#0d1a28' : '#fff', 'line-width': 9 } });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout, paint: { 'line-color': dark ? '#ff9a4d' : '#dd5410', 'line-width': 5 } });
    map.addSource('spots', { type: 'geojson', data: emptyLine() });
    map.addLayer({ id: 'spots', type: 'circle', source: 'spots', paint: { 'circle-radius': 7, 'circle-color': dark ? '#ff9a4d' : '#dd5410', 'circle-stroke-width': 3, 'circle-stroke-color': dark ? '#0d1a28' : '#fff' } });
    map.addLayer({ id: 'spot-names', type: 'symbol', source: 'spots', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-anchor': 'top', 'text-offset': [0, 0.8] }, paint: { 'text-color': dark ? '#edf3f8' : '#13283d', 'text-halo-color': dark ? '#0d1a28' : '#fff', 'text-halo-width': 2 } });
    mapReady = true;
    drawSpots();
    drawRoute();
  });
}

const emptyLine = () => ({ type: 'FeatureCollection', features: [] });

function setLine(coords) {
  map.getSource('route').setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
}

// Garis digambar mengikuti arah larinya.
function drawRoute() {
  if (!mapReady) return;
  cancelAnimationFrame(lineFrame);
  const r = state.routes[state.route];
  if (!r) { map.getSource('route').setData(emptyLine()); return; }
  const box = r.coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(r.coords[0], r.coords[0]));
  const calm = calmMotion();
  map.fitBounds(box, { padding: { top: 44, right: 56, bottom: 72, left: 28 }, duration: calm ? 0 : 700 });
  if (calm) { setLine(r.coords); return; }
  const at = [0];
  for (let i = 1; i < r.coords.length; i++) at.push(at[i - 1] + distance(r.coords[i - 1], r.coords[i]));
  let begin = 0;
  const step = (now) => {
    begin ||= now;
    const t = Math.min(1, (now - begin) / 1400);
    const reach = (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2) * at.at(-1);
    const i = Math.max(1, at.findIndex((d) => d >= reach));
    const f = Math.min(1, (reach - at[i - 1]) / (at[i] - at[i - 1] || 1));
    const [a, b] = [r.coords[i - 1], r.coords[i]];
    setLine(t === 1 ? r.coords : [...r.coords.slice(0, i), [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]]);
    if (t < 1) lineFrame = requestAnimationFrame(step);
  };
  lineFrame = requestAnimationFrame(step);
}

function clearRoutes() {
  routeJob?.abort();
  routeJob = null;
  state.routes = [];
  state.route = 0;
  $('route-status').textContent = '';
  $('make').disabled = false;
  $('make-label').textContent = 'Cari rute';
  renderRoutes();
}

function renderRoutes() {
  const { kmh } = ACTIVITIES[state.activity];
  $('routes').replaceChildren(...state.routes.map((r, i) => {
    const facts = [`sekitar ${num((r.meters / 1000 / kmh) * 60)} menit (${kmh} km/jam)`, `${num(r.repeat * 100)}% jalan berulang`];
    if (known(r.climb)) facts.push(`naik sekitar ${num(r.climb)} m`);
    const b = el('button', { type: 'button' }, el('strong', { textContent: `Rute ${i + 1}: ${num(r.meters / 1000, 1)} km${r.via ? ` lewat ${r.via}` : ''}` }), el('small', { textContent: facts.join(', ') }));
    b.setAttribute('aria-pressed', i === state.route);
    b.addEventListener('click', () => { state.route = i; $('routes').classList.add('still'); renderRoutes(); $('routes').children[i].firstChild.focus(); });
    return el('li', {}, b);
  }));
  $('gpx').hidden = $('route-note').hidden = !state.routes.length;
  drawRoute();
}

async function addClimb(r) {
  const step = Math.max(1, Math.ceil(r.coords.length / 90));
  const pts = r.coords.filter((_, i) => i % step === 0);
  const { elevation } = await getJson(`https://api.open-meteo.com/v1/elevation?latitude=${pts.map((p) => p[1].toFixed(4))}&longitude=${pts.map((p) => p[0].toFixed(4))}`);
  r.climb = climbOf(elevation);
}

async function findRoutes() {
  clearRoutes();
  const job = routeJob = new AbortController();
  const { profile } = ACTIVITIES[state.activity];
  const start = [state.place.lon, state.place.lat];
  const target = state.km * 1000;
  const turn = Math.random() * 120;
  // Tempat populer yang masih terjangkau bolak-balik dengan jarak ini.
  const via = state.spots.find((s) => s.popular && !atSpot(s) && s.meters * 2 * 1.3 < target);
  const found = [];
  let failure = null;
  $('make').disabled = true;
  for (let i = 0; i < 3; i++) {
    $('make-label').textContent = `Mencari rute ${i + 1} dari 3`;
    try {
      const throughSpot = i === 0 && via;
      const shape = throughSpot ? (len) => viaPoints(start, [via.lon, via.lat], len) : (len) => loopPoints(start, turn + i * 120, len);
      const r = await makeLoop(shape, target, profile, job.signal);
      if (throughSpot) r.via = via.name;
      if (job.signal.aborted) return;
      await addClimb(r).catch(() => {});
      if (job.signal.aborted) return;
      found.push(r);
    } catch (err) {
      if (job.signal.aborted) return;
      failure = err;
    }
  }
  const good = found.filter((r) => r.error < 0.35).sort((a, b) => routeCost(a) - routeCost(b));
  $('make').disabled = false;
  $('make-label').textContent = good.length ? 'Cari rute lain' : 'Cari rute';
  if (good.length) $('route-status').textContent = `${good.length} rute ditemukan. Urutannya menimbang jarak, jalan yang berulang, dan tempat lari populer.`;
  else if (found.length) $('route-status').textContent = `Tidak ada putaran yang mendekati ${state.km} km dari titik ini. Geser titik awal atau ganti jarak.`;
  else $('route-status').textContent = `${/^(Layanan|Tidak ada)/.test(failure?.message) ? failure.message : 'Layanan rute tidak bisa dihubungi'}. Coba lagi atau geser titik awal.`;
  state.routes = good;
  $('routes').classList.remove('still');
  renderRoutes();
}

$('make').addEventListener('click', findRoutes);
$('gpx').addEventListener('click', async () => {
  const r = state.routes[state.route];
  const name = `rute-sehat-${(r.meters / 1000).toFixed(1)}km`;
  const file = new File([toGpx(r, name)], `${name}.gpx`, { type: 'application/gpx+xml' });
  // Di iPhone, app dari Home Screen tidak selalu bisa mengunduh, jadi pakai menu Bagikan.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  el('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});

/* ---------- Mulai ---------- */

function renderDistance() {
  const { distances } = ACTIVITIES[state.activity];
  if (!distances.includes(state.km)) state.km = distances[1];
  radios('distance', distances.map((d) => [d, `${d} km`]), state.km, (d) => {
    state.km = d;
    state.picked = null;
    clearRoutes();
    if (state.forecast) renderWhen();
  });
}

radios('activity', Object.entries(ACTIVITIES).map(([k, a]) => [k, a.label]), state.activity, (k) => {
  state.activity = k;
  state.picked = null;
  savePrefs();
  renderDistance();
  clearRoutes();
  if (state.forecast) renderWhen();
});
radios('time', Object.entries(TIMES).map(([k, t]) => [k, t.label]), state.time, (k) => {
  state.time = k;
  state.picked = null;
  savePrefs();
  if (state.forecast) renderWhen();
});
$('sensitive').checked = state.sensitive;
$('sensitive').addEventListener('change', (e) => { state.sensitive = e.target.checked; savePrefs(); if (state.forecast) renderWhen(); });
$('retry').addEventListener('click', loadForecast);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.forecast && Date.now() - state.forecast.savedAt > 36e5) loadForecast();
});

$('place-name').textContent = state.place.name;
renderDistance();
loadForecast();
initMap();
loadSpots();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Mode offline tidak aktif:', e));
