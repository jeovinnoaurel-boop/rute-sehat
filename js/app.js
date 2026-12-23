import { ACTIVITIES, TIMES, grade, mergeHours, localNow } from './score.js';
import { timeline, advise, causes, stakes, minutesTo } from './advice.js';
import { distance, loopPoints, viaPoints, makeLoop, routeCost, climbOf, streetsOf, toGpx } from './route.js';
import { skyAt } from './sky.js';
import { createFigure, svg } from './figure.js';
import { SPOTS, nearest, parksNear } from './spots.js';
import { photosAlong } from './photos.js';
import { aqiInfo, createMeter } from './air.js';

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
  km: null,
  forecast: null,
  picked: null,
  routes: [],
  route: 0,
  spots: [],
  city: 'dekat',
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
      thumb.style.height = `${on.offsetHeight}px`;
      thumb.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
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
  $('go').hidden = $('deadline').hidden = $('forecast').hidden = true;
  $('now').textContent = '';
  $('headline').textContent = 'Sebentar';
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

let view = null;
let current = null;

const idOf = (h) => `${h.date} ${h.hour}`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const both = (list) => list.join(' dan ');

function renderWhen() {
  $('question').textContent = `Waktunya ${ACTIVITIES[state.activity].verb}?`;
  if (current === 'jam') $('bar-title').textContent = $('question').textContent;
  $('forecast').hidden = !state.forecast;
  if (!state.forecast) {
    view = null;
    paint(new Date().getHours(), 0);
    $('now').textContent = '';
    $('headline').textContent = 'Prakiraan belum bisa dimuat';
    $('reason').textContent = 'Layanan cuaca tidak menjawab. Periksa koneksi internetmu, lalu coba lagi.';
    $('go').hidden = $('deadline').hidden = true;
    $('retry').hidden = false;
    return;
  }
  const { hours, utcOffset } = state.forecast;
  const now = localNow(utcOffset);
  const list = timeline(hours, now, { activity: state.activity, sensitive: state.sensitive, time: state.time, km: state.km });
  view = { list, now, advice: advise(list, now) };
  if (!list.some((h) => idOf(h) === state.picked)) state.picked = null;
  renderAnswer();
  renderHours();
  renderPicked();
  $('announce').textContent = `${$('headline').textContent}. ${$('reason').textContent}`;
}

const dayWord = (h) => (h.date === view.now.date ? '' : 'besok ');
const at = (h) => `${dayWord(h)}jam ${jam(h.hour)}`;

function paint(hour, wet) {
  $('answer').style.background = `linear-gradient(${skyAt(hour, wet).map((c) => `rgb(${c.map(Math.round).join(' ')})`).join(', ')})`;
}

function countdown(min) {
  if (min < 60) return `${Math.max(1, min)} menit lagi`;
  return `${Math.round(min / 60)} jam lagi`;
}

// Jawabannya: keputusan, alasan, lalu batas waktunya.
function renderAnswer() {
  const { list, advice: { mode, now: h, pick, end } } = view;
  const now = view.now = localNow(state.forecast.utcOffset);
  const range = TIMES[state.time];
  const why = h ? causes(h) : [];
  const closed = !h ? 'Sekarang sudah larut' : state.time !== 'auto' ? `Sekarang di luar waktu pilihanmu, ${range.label.toLowerCase()}` : h.hour < range.from ? 'Sekarang masih terlalu dini' : 'Sekarang sudah malam';
  const blocked = !h || !h.allowed ? closed : why.length ? `Sekarang ${both(why)}` : 'Sekarang kurang nyaman';
  const fresh = (x) => [known(x.feels) && `terasa ${num(x.feels)}°`, known(x.rainProb) && `peluang hujan ${num(x.rainProb)}%`, known(x.pm25) && `PM2,5 ${num(x.pm25)}`].filter(Boolean).join(', ');
  const text = {
    go: ['Berangkat sekarang', `Cuaca dan udaranya ${h?.comfort >= 80 ? 'enak' : 'lumayan'} untuk ${ACTIVITIES[state.activity].verb}: ${h && fresh(h)}.`],
    ok: ['Bisa sekarang', `${why.length ? `Sekarang ${both(why)}. ` : ''}${pick && cap(at(pick))} lebih enak: ${pick && fresh(pick)}.`],
    wait: [pick && (pick.date === now.date ? `Tunggu sampai jam ${jam(pick.hour)}` : `Tunggu besok jam ${jam(pick.hour)}`), `${blocked}. Nanti ${pick?.comfort >= 60 ? '' : 'masih kurang nyaman, tapi paling mendingan: '}${pick && fresh(pick)}.`],
    meh: ['Bisa, tapi kurang nyaman', `${blocked}. Menunggu sampai besok tidak banyak menolong, jadi pilih yang ringan saja.`],
    inside: ['Olahraga di dalam dulu', `${blocked}. Sampai besok belum ada jam yang nyaman di luar.`],
  }[mode];
  $('now').textContent = `Sekarang ${String(now.hour).padStart(2, '0')}.${String(now.minute).padStart(2, '0')}`;
  $('headline').textContent = text[0];
  const old = state.stale ? ` Kamu sedang offline, ini data dari ${new Date(state.forecast.savedAt).toLocaleString('id-ID', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}.` : '';
  $('reason').textContent = text[1] + old;

  // Batas waktu hanya muncul kalau datanya memang menunjukkan ada batas.
  const limit = end ? `Mulai sebelum jam ${jam(end.hour)}. Setelah itu ${causes(end, 1)[0] ?? 'kurang nyaman'}.` : '';
  const wait = mode === 'wait' ? `${cap(countdown(minutesTo(pick, now)))}. ` : '';
  $('deadline').textContent = (wait + limit).trim();
  $('deadline').hidden = !(wait + limit);
  $('go').hidden = mode === 'inside';
  $('go').textContent = mode === 'wait' ? 'Siapkan rutenya' : 'Cari rute';
  $('retry').hidden = true;
  paint(now.hour + now.minute / 60, Math.min(1, Math.max(0, ((h?.rainProb ?? 0) - 45) / 45)));

  const s = stakes(list, pick);
  $('stakes').hidden = !s;
  if (s) {
    const [name, k, unit] = s.kind === 'air' ? ['PM2,5', 'pm25', ''] : ['Suhu terasa', 'feels', '°'];
    $('stakes').textContent = `Beda jam, beda ${s.kind === 'air' ? 'udara' : 'panas'}: ${name.replace('S', 's')} mencapai ${num(s.worst[k])}${unit} ${at(s.worst)}. ${h === pick ? 'Sekarang' : 'Di jam yang disarankan'} hanya ${num(pick[k])}${unit}.`;
  }
}

const ICONS = {
  sun: '<circle cx="12" cy="12" r="4.6" fill="#ffb300"/><path d="M12 2.2v2.6M12 19.200v2.6M2.2 12h2.6M19.200 12h2.6M5.100 5.100l1.800 1.800M17.100 17.100l1.800 1.800M18.900 5.100l-1.800 1.800M6.900 17.100l-1.800 1.800" stroke="#ffb300" stroke-width="2" stroke-linecap="round"/>',
  moon: '<path d="M19.500 14.600A8.200 8.200 0 0 1 9.400 4.500a8.200 8.200 0 1 0 10.100 10.100Z" fill="#8e8ee6"/>',
  cloud: '<path d="M7 19a4.500 4.500 0 0 1-.4-9 5.800 5.800 0 0 1 11.100 1.200A3.950 3.950 0 0 1 17.500 19Z" fill="#8e8e93"/>',
  rain: '<path d="M7 15a4 4 0 0 1-.3-8 5.600 5.600 0 0 1 10.800 1.100A3.500 3.500 0 0 1 17.300 15Z" fill="#8e8e93"/><path d="M8.500 17.500l-1.200 3M12.700 17.500l-1.200 3M16.900 17.500l-1.200 3" stroke="#2f8fe0" stroke-width="2" stroke-linecap="round"/>',
  storm: '<path d="M7 15a4 4 0 0 1-.3-8 5.600 5.600 0 0 1 10.800 1.100A3.500 3.500 0 0 1 17.300 15Z" fill="#8e8e93"/><path d="M13 12.500 9.500 17.500h2.700L11 22l4.300-6h-2.800Z" fill="#ffb300"/>',
};
const SKY_NAME = { sun: 'cerah', moon: 'malam cerah', cloud: 'berawan', rain: 'hujan', storm: 'petir' };
const iconOf = (h) => (h.storm ? 'storm' : h.rainProb >= 50 ? 'rain' : h.code >= 2 ? 'cloud' : h.isDay ? 'sun' : 'moon');
const LEVEL = { Enak: 'good', Lumayan: 'fair', 'Kurang nyaman': 'poor', 'Sebaiknya tunda': 'bad' };
const SHORT = { Enak: 'Enak', Lumayan: 'Lumayan', 'Kurang nyaman': 'Kurang', 'Sebaiknya tunda': 'Tunda' };

const selected = () => view.list.find((h) => idOf(h) === state.picked) ?? view.advice.now ?? view.advice.pick ?? view.list[0];

function renderHours() {
  const { list, advice: { pick, mode }, now } = view;
  const star = mode === 'meh' ? null : pick;
  const box = $('hours');
  const on = selected();
  const rows = [];
  list.forEach((h, i) => {
    if (h.date !== now.date && (i === 0 || list[i - 1].date === now.date)) rows.push(el('li', { className: 'day-mark' }, el('span', { textContent: 'Besok' })));
    const isNow = h.date === now.date && h.hour === now.hour;
    const g = grade(h.comfort);
    const icon = iconOf(h);
    const art = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    art.innerHTML = ICONS[icon];
    const b = el('button', { type: 'button', className: `hour ${LEVEL[g]}${h === star ? ' best' : ''}` },
      el('b', { textContent: isNow ? 'Kini' : jam(h.hour) }), art, el('span', { textContent: known(h.feels) ? `${num(h.feels)}°` : '–' }),
      el('em', { textContent: h === star ? 'Terbaik' : SHORT[g] }));
    b.setAttribute('aria-pressed', h === on);
    b.setAttribute('aria-label', `${isNow ? 'Sekarang' : cap(at(h))}, ${g.toLowerCase()}${h === star ? ', waktu yang disarankan' : ''}, ${SKY_NAME[icon]}${known(h.feels) ? `, terasa ${num(h.feels)} derajat` : ''}`);
    b.addEventListener('click', () => {
      state.picked = idOf(h);
      box.querySelectorAll('.hour').forEach((x) => x.setAttribute('aria-pressed', x === b));
      renderPicked();
    });
    rows.push(el('li', {}, b));
  });
  box.replaceChildren(...rows);
}

const step = (v, table) => table.find(([max]) => v <= max)[1];
function renderPicked() {
  const h = selected();
  if (!h) return;
  const isNow = h === view.advice.now;
  $('picked-title').textContent = isNow ? 'Kondisi sekarang' : `Kondisi ${at(h)}`;
  renderStats([
    ['Suhu terasa', h.feels, '°', (v) => step(v, [[28, 'Nyaman'], [32, 'Hangat'], [36, 'Panas'], [99, 'Sangat panas']])],
    ['Hujan', h.rainProb, '%', (v) => step(v, [[29, 'Kecil kemungkinan'], [59, 'Mungkin hujan'], [100, 'Siap-siap basah']])],
    ['PM2,5', h.pm25, '', (v) => step(v, [[15, 'Bersih'], [35, 'Sedang'], [55, 'Tinggi'], [9999, 'Sangat tinggi']])],
    ['Indeks UV', h.uv, '', (v) => step(Math.round(v), [[2, 'Rendah'], [5, 'Sedang, pakai tabir surya'], [7, 'Tinggi, pakai topi'], [99, 'Sangat tinggi']])],
  ]);

  const none = 'tidak ada data';
  const rainText = known(h.rainProb) ? `${num(h.rainProb)}%, ${num(h.rainMm ?? 0, 1)} mm` : none;
  $('detail-title').textContent = `Skor ${h.comfort} dari 100, ${grade(h.comfort).toLowerCase()}`;
  renderDetail([
    ['Suhu terasa', known(h.feels) ? `${num(h.feels)}°C` : none, h.cuts.heat],
    ['Hujan', h.storm ? `${rainText}, petir` : rainText, h.cuts.rain + h.cuts.storm],
    ['PM2,5', known(h.pm25) ? `${num(h.pm25)} µg/m³` : none, h.cuts.air],
    ['Indeks UV', known(h.uv) ? num(h.uv) : none, h.cuts.uv],
    ['Angin', known(h.wind) ? `${num(h.wind)} km/jam` : none, h.cuts.wind],
    ['Cahaya', h.isDay ? 'terang' : 'gelap', h.cuts.dark],
  ]);
}

// Hitung mundur ikut berjalan. Saat jam berganti semuanya dihitung ulang.
setInterval(() => {
  if (document.hidden || !view) return;
  const now = localNow(state.forecast.utcOffset);
  if (now.hour !== view.now.hour || now.date !== view.now.date) renderWhen(); else renderAnswer();
}, 3e4);

// Angka berputar ke nilai baru, seperti papan skor.
function countTo(node, value, animate = true) {
  cancelAnimationFrame(node.frame);
  const begin = node.shown ?? 0;
  if (!animate || calmMotion() || document.hidden) { node.shown = value; node.data = num(value); return; }
  let t0 = 0;
  const step = (now) => {
    t0 ||= now;
    const t = Math.min(1, (now - t0) / 450);
    node.shown = begin + (value - begin) * (1 - (1 - t) ** 3);
    node.data = num(node.shown);
    if (t < 1) node.frame = requestAnimationFrame(step);
  };
  node.frame = requestAnimationFrame(step);
}

function renderStats(rows) {
  const box = $('stats');
  if (!box.children.length) box.append(...rows.map(([name, , unit]) => el('div', {}, el('dt', { textContent: name }), el('dd', {}, '0', el('span', { textContent: unit })), el('dd', { className: 'word' }))));
  rows.forEach(([, value, , word], i) => {
    const [, big, note] = box.children[i].children;
    const [text, unit] = big.childNodes;
    unit.hidden = !known(value);
    note.textContent = known(value) ? word(value) : 'Tidak ada data';
    if (known(value)) countTo(text, value); else { cancelAnimationFrame(text.frame); text.data = '–'; }
  });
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

/* ---------- Udara sekarang ---------- */

const meter = createMeter();
$('air-meter').prepend(meter.node);
const airText = $('air-value').firstChild;
let airRun = 0;
let airAt = 0;

async function loadAir() {
  const run = ++airRun;
  const { name, lat, lon } = state.place;
  const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  let air = null;
  let old = false;
  try {
    const { current } = await getJson(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&timezone=auto&current=us_aqi,pm2_5,pm10`);
    if (known(current?.us_aqi)) { air = { key, aqi: current.us_aqi, pm25: current.pm2_5, pm10: current.pm10, time: current.time }; save('air', air); }
  } catch {
    const kept = load('air');
    if (kept?.key === key) { air = kept; old = true; }
  }
  if (run !== airRun) return;
  $('air-gps').hidden = name === 'Lokasiku';
  if (!air) {
    cancelAnimationFrame(airText.frame);
    airText.data = '–';
    airAt = 0;
    meter.set(0);
    $('air-label').textContent = 'Data udara belum bisa dimuat';
    $('air-advice').textContent = 'Periksa koneksi. Meter ini mencoba lagi otomatis.';
    $('air-note').textContent = '';
    return;
  }
  airAt = old ? 0 : Date.now();
  const info = aqiInfo(air.aqi);
  countTo(airText, air.aqi);
  meter.set(info.at);
  const swatch = el('i');
  swatch.style.background = info.color;
  $('air-label').replaceChildren(swatch, info.label);
  $('air-advice').textContent = info.advice;
  const parts = [known(air.pm25) && `PM2,5 ${num(air.pm25)} µg/m³`, known(air.pm10) && `PM10 ${num(air.pm10)} µg/m³`].filter(Boolean).join(', ');
  const clock = air.time.slice(11).replace(':', '.');
  const when = old ? `Kamu sedang offline. Data terakhir ${air.time.slice(8, 10)}/${air.time.slice(5, 7)} pukul ${clock}` : `Pukul ${clock}`;
  $('air-note').textContent = `${when}, ${name}. ${parts}. Perkiraan model CAMS yang berganti tiap jam, bukan sensor di dekatmu.`;
}
// Perbarui sendiri selama app terbuka.
const freshAir = () => { if (!document.hidden && Date.now() - airAt > 10 * 6e4) loadAir(); };
setInterval(freshAir, 6e4);
document.addEventListener('visibilitychange', freshAir);
$('air-gps').addEventListener('click', () => { togglePlace(true); $('gps-btn').click(); });

/* ---------- Lokasi ---------- */

function togglePlace(open) {
  const sheet = $('place-sheet');
  if (!open) { sheet.close(); return; }
  if (sheet.open) return;
  $('place-input').value = '';
  $('place-status').textContent = '';
  showRecent();
  sheet.showModal();
}

function setPlace(place, { fly = true } = {}) {
  state.place = place;
  $('place-name').textContent = $('start-name').textContent = place.name;
  savePrefs();
  clearRoutes();
  marker?.setLngLat([place.lon, place.lat]);
  if (fly) map?.jumpTo({ center: [place.lon, place.lat], zoom: 14 });
  loadForecast();
  loadAir();
  loadSpots();
}

const placeRow = (r) => {
  const b = el('button', { type: 'button', textContent: r.label });
  b.addEventListener('click', () => {
    save('recent', [r, ...(load('recent') ?? []).filter((x) => x.label !== r.label)].slice(0, 4));
    togglePlace(false);
    setPlace({ name: r.name, lat: r.lat, lon: r.lon });
  });
  return el('li', {}, b);
};
function showRecent() {
  const recent = load('recent') ?? [];
  $('place-list-title').hidden = !recent.length;
  $('place-results').replaceChildren(...recent.map(placeRow));
}

$('place-btn').addEventListener('click', () => togglePlace(true));
$('sheet-close').addEventListener('click', () => togglePlace(false));
$('place-sheet').addEventListener('click', (e) => { if (e.target === e.currentTarget && e.clientY < e.target.getBoundingClientRect().top) togglePlace(false); });
// Kepala sheet bisa ditarik ke bawah untuk menutup. Tombol Tutup dan Esc tetap ada.
{
  const sheet = $('place-sheet');
  const head = sheet.querySelector('.sheet-head');
  let from = null;
  const end = (e) => {
    if (from === null) return;
    const far = e.type === 'pointerup' && e.clientY - from > 90;
    from = null;
    sheet.style.translate = sheet.style.transition = '';
    if (far) togglePlace(false);
  };
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    from = e.clientY;
    head.setPointerCapture(e.pointerId);
    sheet.style.transition = 'none';
  });
  head.addEventListener('pointermove', (e) => { if (from !== null) sheet.style.translate = `0 ${Math.max(0, e.clientY - from)}px`; });
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
}

// Pencarian berjalan sambil mengetik.
let typing = 0;
async function searchPlace() {
  clearTimeout(typing);
  const query = $('place-input').value.trim();
  const status = $('place-status');
  if (query.length < 2) { status.textContent = ''; showRecent(); return; }
  status.textContent = 'Mencari lokasi.';
  const current = () => query === $('place-input').value.trim();
  try {
    const { results = [] } = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=id&name=${encodeURIComponent(query)}`);
    if (!current()) return;
    $('place-list-title').hidden = true;
    status.textContent = results.length ? '' : `"${query}" tidak ditemukan. Coba nama kota yang lebih besar.`;
    $('place-results').replaceChildren(...results.map((r) => placeRow({
      name: r.name, lat: r.latitude, lon: r.longitude,
      label: [r.name, r.admin2, r.admin1, r.country].filter((v, i, a) => v && a.indexOf(v) === i).join(', '),
    })));
  } catch {
    if (current()) status.textContent = 'Pencarian gagal. Periksa koneksi, lalu coba lagi.';
  }
}
$('place-input').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(searchPlace, 300); });
$('place-form').addEventListener('submit', (e) => { e.preventDefault(); $('place-input').blur(); searchPlace(); });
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
  if (popular.length) { showSpots(popular, ''); return; }
  const key = `${place.lat.toFixed(2)},${place.lon.toFixed(2)}`;
  const cached = load('parks');
  const empty = 'Belum ada tempat tercatat di sekitar sini. Pilih kota lain di atas, atau tentukan titik awal di peta.';
  const note = 'Kota ini belum ada di daftar populer. Yang tampil taman dan lintasan dari data peta, jadi belum tentu ramai pelari.';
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
  state.spotNote = note;
  renderSpots();
  drawSpots();
}

// Sampul: foto kalau ada, garis lintasan kalau tidak ada atau gagal dimuat.
// Tempat tanpa foto mendapat pemandangan bukitnya sendiri.
function hillsFor(name) {
  const n = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7);
  const hill = (y, wave, shift) => `M0 180V${y}${Array.from({ length: 33 }, (_, i) => `L${i * 10} ${(y - Math.sin(i / 5 + shift) * wave).toFixed(1)}`).join('')}V180Z`;
  return svg('svg', { viewBox: '0 0 320 180', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' },
    svg('circle', { cx: 60 + (n % 200), cy: 46 + (n % 22), r: 20, fill: '#ffe08a' }),
    svg('path', { d: hill(98, 14, n), fill: '#5aa39c' }), svg('path', { d: hill(120, 12, n * 1.7), fill: '#2b7a6b' }), svg('path', { d: hill(146, 9, n * 2.3), fill: '#0d4a3d' }));
}

function cover(s) {
  const box = el('div', { className: 'cover' }, hillsFor(s.name));
  if (s.photo) {
    const img = el('img', { alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('load', () => img.classList.add('in'));
    img.addEventListener('error', () => { img.remove(); box.parentElement?.querySelector('.credit')?.remove(); });
    img.src = s.photo.src;
    box.append(img);
  }
  box.append(el('h2', { textContent: s.name }));
  return box;
}

const link = (href, textContent) => el('a', { href, textContent, target: '_blank', rel: 'noopener' });
const credit = (p) => ['Foto: ', link(p.page, [p.by, p.license].filter(Boolean).join(', '))];

function renderSpots() {
  const near = state.city === 'dekat';
  const list = near ? state.spots : nearest(SPOTS.filter((s) => state.city === 'semua' || s.city === state.city), state.place, Infinity, SPOTS.length);
  $('spots-note').textContent = near ? state.spotNote ?? '' : '';
  $('spots').replaceChildren(...list.map((s, i) => {
    const here = atSpot(s);
    const go = el('button', { type: 'button', className: 'secondary', textContent: here ? 'Lihat rute dari sini' : 'Mulai dari sini' });
    go.setAttribute('aria-label', `${go.textContent}: ${s.name}`);
    go.addEventListener('click', () => { startAt(s); location.hash = 'rute'; });
    const kind = s.kind[0].toUpperCase() + s.kind.slice(1);
    const body = el('div', { className: 'spot-body' }, el('p', { textContent: `${[kind, s.city].filter(Boolean).join(', ')}. ${here ? 'Ini titik awalmu.' : `${km(s.meters)} dari titik awalmu.`}` }));
    if (s.photo) body.append(el('p', { className: 'credit' }, ...credit(s.photo)));
    body.append(go);
    const li = el('li', { className: here ? 'here' : '' }, cover(s), body);
    li.style.setProperty('--i', Math.min(i, 6));
    return li;
  }));
}

$('city').append(...[['dekat', 'Terdekat dariku'], ['semua', 'Semua kota'], ...[...new Set(SPOTS.map((s) => s.city))].sort().map((c) => [c, c])].map(([value, textContent]) => el('option', { value, textContent })));
$('city').value = state.city;
$('city').addEventListener('change', (e) => { state.city = e.target.value; renderSpots(); });

function startAt(s) {
  if (atSpot(s) && state.place.name === s.name) return;
  setPlace({ name: s.name, lat: s.lat, lon: s.lon });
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
let flight = 0;
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
let dark = darkQuery.matches;
const mapStyle = () => `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`;
const EASE = 'cubic-bezier(.32, .72, 0, 1)';
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function initMap() {
  if (!window.maplibregl) {
    // Pustaka peta dimuat terpisah supaya jawaban di halaman depan tidak ikut menunggu.
    const lib = $('maplib');
    const fail = () => { $('map-status').textContent = 'Peta tidak bisa dimuat. Periksa koneksi, lalu buka ulang app.'; };
    if (lib.dataset.failed) { fail(); return; }
    lib.onload = () => { if (!map && current === 'rute') initMap(); };
    lib.addEventListener('error', fail, { once: true });
    return;
  }
  try {
    map = new maplibregl.Map({
      container: 'map',
      style: mapStyle(),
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
  map.on('click', (e) => {
    const r = 14;
    const hit = mapReady && map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ['spots'] })[0];
    if (hit) startAt(state.spots[hit.properties.i]);
    else setPlace({ name: 'Titik di peta', lat: e.lngLat.lat, lon: e.lngLat.lng }, { fly: false });
  });
  // Peta ikut berganti saat perangkat berpindah terang atau gelap.
  darkQuery.addEventListener('change', () => { land(); dark = darkQuery.matches; mapReady = false; map.setStyle(mapStyle(), { diff: false }); });
  map.on('style.load', () => {
    $('map-status')?.remove();
    marker?.remove();
    marker = new maplibregl.Marker({ color: dark ? '#f3f4f6' : '#14161a' }).setLngLat([state.place.lon, state.place.lat]).addTo(map);
    if (dark) map.getStyle().layers.filter((l) => l.type === 'background').forEach((l) => map.setPaintProperty(l.id, 'background-color', '#16191f'));
    map.addSource('route', { type: 'geojson', data: emptyLine() });
    const layout = { 'line-cap': 'round', 'line-join': 'round' };
    map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout, paint: { 'line-color': dark ? '#0d0f12' : '#fff', 'line-width': 9 } });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout, paint: { 'line-color': dark ? '#6fdcb4' : '#0b7a5e', 'line-width': 5 } });
    map.addSource('spots', { type: 'geojson', data: emptyLine() });
    map.addLayer({ id: 'spots', type: 'circle', source: 'spots', paint: { 'circle-radius': 7, 'circle-color': dark ? '#6fdcb4' : '#0b7a5e', 'circle-stroke-width': 3, 'circle-stroke-color': dark ? '#0d0f12' : '#fff' } });
    map.addLayer({ id: 'spot-names', type: 'symbol', source: 'spots', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-anchor': 'top', 'text-offset': [0, 0.8] }, paint: { 'text-color': dark ? '#f3f4f6' : '#14161a', 'text-halo-color': dark ? '#0d0f12' : '#fff', 'text-halo-width': 2 } });
    map.addSource('me', { type: 'geojson', data: emptyLine() });
    map.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 9, 'circle-color': '#fff', 'circle-stroke-width': 5, 'circle-stroke-color': '#14161a' } });
    mapReady = true;
    drawSpots();
    drawRoute();
  });
}

const emptyLine = () => ({ type: 'FeatureCollection', features: [] });

function setLine(coords) {
  map.getSource('route').setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
}

// Jarak kumulatif di tiap titik.
function along(coords) {
  const at = [0];
  for (let i = 1; i < coords.length; i++) at.push(at[i - 1] + distance(coords[i - 1], coords[i]));
  return at;
}

/* Putar rute: kamera mengikuti titik lari, dengan nama jalan dan kilometer. */
function land() {
  cancelAnimationFrame(flight);
  flight = 0;
  $('hud').hidden = true;
  document.querySelectorAll('.play').forEach((b) => { b.textContent = 'Putar rute'; });
  map?.getSource('me')?.setData(emptyLine());
}

function fly(r, button) {
  if (flight) { land(); drawRoute(); return; }
  if (!mapReady) return;
  cancelAnimationFrame(lineFrame);
  setLine(r.coords);
  map.stop();
  button.textContent = 'Berhenti';
  $('hud').hidden = false;
  document.querySelector('.map-box').scrollIntoView({ block: 'center', behavior: calmMotion() ? 'auto' : 'smooth' });
  const at = along(r.coords);
  const total = at.at(-1);
  const spotAt = (m) => {
    let i = at.findIndex((d) => d >= m);
    if (i < 1) i = m <= 0 ? 1 : at.length - 1;
    const f = Math.min(1, Math.max(0, (m - at[i - 1]) / (at[i] - at[i - 1] || 1)));
    const [a, b] = [r.coords[i - 1], r.coords[i]];
    return { c: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], name: r.names[i - 1] };
  };
  const zoom = Math.max(14.6, 16.2 - Math.log2(1 + total / 4000));
  const time = Math.min(26000, 9000 + total * 1.6);
  const from = { c: map.getCenter().toArray(), zoom: map.getZoom() };
  let [begin, turn, cam, last] = [0, null, null, 0];
  const step = (now) => {
    begin ||= now;
    const dt = Math.min(100, now - (last || now));
    last = now;
    const t = Math.min(1, (now - begin) / time);
    const here = spotAt(t * total);
    // Arah kamera melihat 120 m ke depan dan berbelok pelan.
    const [ax, ay] = here.c;
    const [bx, by] = spotAt(Math.min(total, t * total + 120)).c;
    const want = (Math.atan2((bx - ax) * Math.cos((ay * Math.PI) / 180), by - ay) * 180) / Math.PI;
    if (turn === null) turn = want;
    if (t < 0.985) turn += ((((want - turn) % 360) + 540) % 360 - 180) * (1 - Math.exp(-dt / 700));
    cam = cam ? cam.map((v, k) => v + (here.c[k] - v) * (1 - Math.exp(-dt / 180))) : here.c;
    const k = Math.min(1, (now - begin) / 1100);
    const ease = 1 - (1 - k) ** 3;
    map.jumpTo({ center: from.c.map((v, n) => v + (cam[n] - v) * ease), zoom: from.zoom + (zoom - from.zoom) * ease, pitch: 55 * ease, bearing: turn * ease });
    map.getSource('me').setData({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: here.c } });
    $('hud-km').textContent = `${(t * total / 1000).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km`;
    $('hud-street').textContent = here.name || 'Jalan tanpa nama di peta';
    if (t < 1) flight = requestAnimationFrame(step); else { land(); drawRoute(); }
  };
  flight = requestAnimationFrame(step);
}

// Garis digambar mengikuti arah larinya.
function drawRoute() {
  if (!mapReady || $('view-rute').hidden) return;
  land();
  cancelAnimationFrame(lineFrame);
  const r = state.routes[state.route];
  if (!r) { map.getSource('route').setData(emptyLine()); return; }
  const box = r.coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(r.coords[0], r.coords[0]));
  const calm = calmMotion();
  map.fitBounds(box, { padding: { top: 44, right: 56, bottom: 48, left: 28 }, pitch: 0, bearing: 0, duration: calm ? 0 : 700 });
  if (calm) { setLine(r.coords); return; }
  const at = along(r.coords);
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
  setBusy(false);
  $('make').textContent = 'Cari rute';
  renderRoutes();
}

// Garis rute kecil untuk kartu.
function shapeOf(coords) {
  const k = Math.cos((coords[0][1] * Math.PI) / 180);
  const pts = coords.map(([x, y]) => [x * k, -y]);
  const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  const f = 76 / Math.max(w, h, 1e-9);
  const d = pts.map(([x, y]) => `${(50 + (x - x0 - w / 2) * f).toFixed(1)} ${(50 + (y - y0 - h / 2) * f).toFixed(1)}`).join('L');
  return svg('svg', { class: 'shape', viewBox: '0 0 100 100', 'aria-hidden': 'true' }, svg('path', { d: `M${d}`, pathLength: 1 }));
}

const short = (name) => name.replace(/^Jalan /, 'Jl. ').replace(/^Gang /, 'Gg. ');

function titleOf(r) {
  if (r.via) return `Lewat ${r.via}`;
  const main = [...r.streets.list].sort((a, b) => b.meters - a.meters).slice(0, 2).map((s) => short(s.name));
  return main.length ? main.join(' dan ') : 'Jalan lingkungan';
}

function streetList(r) {
  const { list, unnamed } = r.streets;
  const box = el('div', {}, el('h3', { textContent: 'Jalan yang dilewati' }));
  const ul = el('ol', { className: 'streets' });
  const add = (items) => ul.append(...items.map((s) => el('li', {}, el('span', { textContent: short(s.name) }), el('b', { textContent: km(s.meters) }))));
  add(list.slice(0, 6));
  if (list.length) box.append(ul);
  if (list.length > 6) {
    const more = el('button', { type: 'button', className: 'link', textContent: `Tampilkan ${list.length - 6} jalan lagi` });
    more.addEventListener('click', () => { add(list.slice(6)); more.remove(); });
    box.append(more);
  }
  if (unnamed >= 50) box.append(el('p', { className: 'note', textContent: `${list.length ? 'Sisanya sekitar' : 'Sekitar'} ${km(unnamed)} lewat gang atau jalan yang belum bernama di peta.` }));
  return box;
}

function climbChart(r) {
  const e = r.elevation;
  const low = Math.min(...e);
  const range = Math.max(30, Math.max(...e) - low);
  const d = e.map((v, i) => `L${((i / (e.length - 1)) * 300).toFixed(1)} ${(58 - ((v - low) / range) * 50).toFixed(1)}`).join('');
  return el('div', {}, el('h3', { textContent: `Ketinggian ${num(low)} sampai ${num(Math.max(...e))} m` }), svg('svg', { class: 'climb', viewBox: '0 0 300 64', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('path', { d: `M0 64${d}L300 64Z` })));
}

function photoStrip(r) {
  const box = el('div', { className: 'photo-strip' });
  const fill = () => {
    if (!r.photos?.length) { box.replaceChildren(el('h3', { textContent: 'Foto di dekat rute' }), el('p', { className: 'note', textContent: r.photos ? 'Belum ada foto bebas pakai yang cocok di sekitar rute ini.' : 'Mencari foto.' })); return; }
    box.replaceChildren(el('h3', { textContent: 'Foto di dekat rute' }), el('div', { className: 'shots', tabIndex: 0, role: 'group', ariaLabel: 'Foto di dekat rute' }, ...r.photos.map((p) => {
      const img = el('img', { src: p.src, alt: p.caption, loading: 'lazy', decoding: 'async' });
      const fig = el('figure', {}, img, el('figcaption', {}, el('b', { textContent: p.caption }), ...credit(p)));
      img.addEventListener('error', () => fig.remove());
      return fig;
    })));
  };
  fill();
  if (!r.photos) loadPhotos(r).then(() => { if (box.isConnected) fill(); });
  return box;
}

function loadPhotos(r) {
  r.photoJob ??= (async () => {
    // Foto tempat populer yang dilewati sudah diperiksa manual, jadi didahulukan.
    const own = SPOTS.filter((s) => s.photo && r.coords.some((c) => distance(c, [s.lon, s.lat]) < 250)).map((s) => ({ ...s.photo, caption: s.name }));
    const extra = await photosAlong(r.coords, r.streets.list.map((s) => s.name), AbortSignal.timeout(15000)).catch(() => []);
    r.photos = [...own, ...extra.filter((p) => !own.some((o) => o.page === p.page))].slice(0, 5);
  })();
  return r.photoJob;
}

// Buka atau tutup isi dengan tinggi yang bergerak halus.
function unfold(box, open = true) {
  if (calmMotion()) return Promise.resolve();
  const full = { height: `${box.offsetHeight}px`, opacity: 1 };
  const none = { height: 0, opacity: 0, paddingTop: 0, paddingBottom: 0 };
  box.style.overflow = 'hidden';
  const a = box.animate(open ? [none, full] : [full, none], { duration: open ? 420 : 300, easing: EASE });
  return a.finished.catch(() => {}).then(() => { box.style.overflow = ''; });
}
document.querySelector('.group > summary').addEventListener('click', async (e) => {
  e.preventDefault();
  const box = e.currentTarget.parentElement;
  if (box.dataset.busy) return;
  box.dataset.busy = '1';
  const opening = !box.open;
  box.classList.toggle('turned', opening);
  if (opening) box.open = true;
  await unfold($('detail'), opening);
  box.open = opening;
  delete box.dataset.busy;
});

function renderRoutes() {
  const { kmh } = ACTIVITIES[state.activity];
  $('routes').replaceChildren(...state.routes.map((r, i) => {
    const on = i === state.route;
    const fact = (value, label) => el('span', {}, el('b', { textContent: value }), ` ${label}`);
    const facts = el('span', { className: 'facts' }, fact(num(r.meters / 1000, 1), 'km'), fact(num((r.meters / 1000 / kmh) * 60), 'menit'));
    if (known(r.climb)) facts.append(fact(num(r.climb), 'm naik'));
    const head = el('button', { type: 'button', className: 'route-head' }, shapeOf(r.coords), el('span', {}, el('strong', { textContent: titleOf(r) }), facts));
    head.setAttribute('aria-pressed', on);
    head.addEventListener('click', () => {
      if (on) return;
      const top = head.getBoundingClientRect().top;
      state.route = i;
      $('routes').classList.add('still');
      renderRoutes();
      // Kartu yang diketuk tetap di tempat, lalu isinya membuka.
      const [card, body] = $('routes').children[i].children;
      card.focus({ preventScroll: true });
      scrollBy({ top: card.getBoundingClientRect().top - top, behavior: 'instant' });
      unfold(body);
    });
    const li = el('li', {}, head);
    if (on) {
      const play = el('button', { type: 'button', className: 'primary play', textContent: 'Putar rute' });
      play.addEventListener('click', () => fly(r, play));
      play.hidden = calmMotion();
      const gpx = el('button', { type: 'button', className: 'secondary', textContent: 'Simpan GPX' });
      gpx.addEventListener('click', () => saveGpx(r));
      const body = el('div', { className: 'route-body' }, el('div', { className: 'actions' }, play, gpx), streetList(r), photoStrip(r));
      if (r.elevation) body.append(climbChart(r));
      body.append(el('p', { className: 'note', textContent: `Waktu dihitung dengan kecepatan ${kmh} km/jam. ${num(r.repeat * 100)}% jarak melewati jalan yang sama dua kali.` }));
      li.append(body);
    }
    return li;
  }));
  $('route-note').hidden = !state.routes.length;
  drawRoute();
}

// Pelari di lintasan selama rute dicari.
const busyFigure = createFigure();
const busyLanes = svg('path', { stroke: '#fff', 'stroke-opacity': 0.4, 'stroke-width': 3, 'stroke-dasharray': '34 22' });
let busyFrame = 0;
function setBusy(on) {
  $('busy').hidden = !on;
  $('make').hidden = on;
  cancelAnimationFrame(busyFrame);
  if (!on) return;
  if (!$('busy').firstChild) $('busy').append(svg('svg', { viewBox: '0 0 320 92', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' }, svg('path', { d: 'M-200 78H520', stroke: '#fff', 'stroke-width': 3 }), busyLanes, svg('g', { transform: 'translate(160 76) scale(1.5)' }, busyFigure.node)));
  busyLanes.setAttribute('d', 'M-200 86H520');
  const step = (now) => {
    busyFigure.set(state.activity, calmMotion() ? 0.9 : now / 95);
    busyLanes.setAttribute('stroke-dashoffset', calmMotion() ? 0 : (now / 5) % 56);
    if (!calmMotion()) busyFrame = requestAnimationFrame(step);
  };
  step(performance.now());
}

async function addClimb(r) {
  const step = Math.max(1, Math.ceil(r.coords.length / 90));
  const pts = r.coords.filter((_, i) => i % step === 0);
  const { elevation } = await getJson(`https://api.open-meteo.com/v1/elevation?latitude=${pts.map((p) => p[1].toFixed(4))}&longitude=${pts.map((p) => p[0].toFixed(4))}`);
  r.elevation = elevation;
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
  setBusy(true);
  for (let i = 0; i < 3; i++) {
    $('route-status').textContent = `Mencari rute ${i + 1} dari 3.`;
    try {
      const throughSpot = i === 0 && via;
      const shape = throughSpot ? (len) => viaPoints(start, [via.lon, via.lat], len) : (len) => loopPoints(start, turn + i * 120, len);
      const r = await makeLoop(shape, target, profile, job.signal);
      r.streets = streetsOf(r);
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
  setBusy(false);
  $('make').textContent = good.length ? 'Cari rute lain' : 'Cari rute';
  if (good.length) $('route-status').textContent = `${good.length} rute ditemukan. Urutannya menimbang jarak, jalan yang berulang, dan tempat lari populer.`;
  else if (found.length) $('route-status').textContent = `Tidak ada putaran yang mendekati ${state.km} km dari titik ini. Geser titik awal atau ganti jarak.`;
  else $('route-status').textContent = `${/^(Layanan|Tidak ada)/.test(failure?.message) ? failure.message : 'Layanan rute tidak bisa dihubungi'}. Coba lagi atau geser titik awal.`;
  state.routes = good;
  $('routes').classList.remove('still');
  renderRoutes();
}

$('make').addEventListener('click', findRoutes);
async function saveGpx(r) {
  const name = `rute-sehat-${(r.meters / 1000).toFixed(1)}km`;
  const file = new File([toGpx(r, name)], `${name}.gpx`, { type: 'application/gpx+xml' });
  // Di iPhone, app dari Home Screen tidak selalu bisa mengunduh, jadi pakai menu Bagikan.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  el('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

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
$('time').append(...Object.entries(TIMES).map(([value, t]) => el('option', { value, textContent: t.label })));
$('time').value = state.time;
$('time').addEventListener('change', (e) => {
  state.time = e.target.value;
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

/* ---------- Menu bawah ---------- */

const VIEWS = ['jam', 'rute', 'tempat'];
const tabThumb = el('i', { className: 'tab-thumb' });
document.querySelector('.tabs').prepend(tabThumb);
function placeTab(still) {
  const on = document.querySelector('.tabs a[aria-current]');
  if (!on) return;
  if (still) tabThumb.style.transition = 'none';
  tabThumb.style.width = `${on.offsetWidth}px`;
  tabThumb.style.transform = `translateX(${on.offsetLeft}px)`;
  if (still) { void tabThumb.offsetWidth; tabThumb.style.transition = ''; }
}
new ResizeObserver(() => placeTab(true)).observe(document.querySelector('.tabs'));
// Judul besar mengecil ke bilah atas saat halaman digulir, seperti di iOS.
const bar = document.querySelector('.bar');
const titleSeen = new IntersectionObserver(([e]) => bar.classList.toggle('on', !e.isIntersecting && e.boundingClientRect.top < 80), { rootMargin: '-64px 0px 0px' });
function watchTitle() {
  const h1 = document.querySelector(`#view-${current} h1`);
  $('bar-title').textContent = h1.textContent;
  bar.classList.remove('on');
  titleSeen.disconnect();
  titleSeen.observe(h1);
}
// Bilah status iPhone ikut warna latar.
const tint = () => { document.querySelector('meta[name=theme-color]').content = dark ? '#000000' : '#f2f2f7'; };
function showView() {
  const next = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'jam';
  if (next === current) return;
  const from = VIEWS.indexOf(current);
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== next;
  document.querySelectorAll('.tabs a').forEach((a) => (a.hash === `#${next}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const first = current === null;
  current = next;
  if (next !== 'tempat') $(`activity-${next}`).append($('activity'));
  tint();
  watchTitle();
  placeTab(first);
  if (!first) {
    scrollTo({ top: 0, behavior: 'instant' });
    // Halaman baru datang dari arah tabnya.
    if (!calmMotion()) {
      const side = Math.sign(VIEWS.indexOf(next) - from) * 28;
      $(`view-${next}`).animate([{ opacity: 0, transform: `translateX(${side}px)` }, { opacity: 1, transform: 'none' }], { duration: 420, easing: EASE });
    }
  }
  if (next !== 'rute') { land(); return; }
  if (map) { map.resize(); drawRoute(); } else initMap();
}
addEventListener('hashchange', showView);

$('place-name').textContent = $('start-name').textContent = state.place.name;
renderDistance();
loadForecast();
loadAir();
loadSpots();
showView();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Mode offline tidak aktif:', e));
