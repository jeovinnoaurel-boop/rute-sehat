import { ACTIVITIES, TIMES, grade, mergeHours, localNow } from './score.js';
import { timeline, advise, causes, stakes, minutesTo } from './advice.js';
import { along, distance, climbOf, cutBack, repeatLap, stepsFor, streetsOf, toGpx } from './route.js';
import { landAt, skyAt } from './sky.js';
import { svg } from './svg.js';
import { artFor } from './art.js';
import { createPerson } from './person.js';
import { closeScene, GESTURES, library, openScene } from './scene.js';
import { TYPES, loadSpotData, around, nearest, pickSpots, searchSpots, lapsFor, verdict, hoursText, parksNear } from './spots.js';
import { photosAlong, photoOf } from './photos.js';
import { SHAPES } from './spot-shapes.js';
import { aqiInfo, createMeter } from './air.js';
import { nameAt } from './place.js';
import { CITIES, GUESS, areasNear, circle, correct, forget, loadAreas, locate, remember, searchAreas } from './locate.js';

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
// Versi lama menyimpan "Lokasiku" dan "Titik di peta". Sekarang dicari nama daerahnya.
if (['Lokasiku', 'Titik di peta'].includes(prefs.place?.name)) prefs.place = { ...prefs.place, gps: prefs.place.name === 'Lokasiku', name: null };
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
  scope: 'sekitar',
};
const savePrefs = () => save('prefs', { place: state.place, activity: state.activity, sensitive: state.sensitive, time: state.time });

const jam = (h) => `${String(h).padStart(2, '0')}.00`;
const num = (v, digits = 0) => v.toLocaleString('id-ID', { maximumFractionDigits: digits });
const known = (v) => typeof v === 'number';
const EASE = 'cubic-bezier(.32, .72, 0, 1)';
const calmQuery = matchMedia('(prefers-reduced-motion: reduce)');
const calmMotion = () => calmQuery.matches;

// Teks yang berganti muncul lembut di tempatnya.
function swap(node, text, delay = 0) {
  if (node.textContent === text) return;
  node.textContent = text;
  if (!calmMotion() && node.offsetParent) node.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 560, delay, easing: EASE, fill: 'backwards' });
}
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
    new ResizeObserver(() => { thumb.style.transition = 'none'; g.place(); void thumb.offsetWidth; thumb.style.transition = ''; }).observe(seg);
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
  $('go').hidden = $('deadline').hidden = $('forecast').hidden = $('more').hidden = true;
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
  $('question').textContent = `Kapan enaknya ${ACTIVITIES[state.activity].verb}?`;
  $('forecast').hidden = $('more').hidden = !state.forecast;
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

// Pemandangan di halaman depan mengikuti aktivitas, jam, dan cuaca sekarang.
const person = createPerson($('person'), $('stage'));
if (person) {
  let paused = false;
  const still = () => { $('person-pause').hidden = calmMotion(); person.calm(calmMotion); };
  calmQuery.addEventListener('change', still);
  person.set(state.activity);
  still();
  $('person-pause').addEventListener('click', () => {
    paused = !paused;
    person.pause(paused);
    $('person-pause').ariaLabel = paused ? 'Jalankan animasi' : 'Jeda animasi';
    $('person-pause').querySelector('path').setAttribute('d', paused ? 'M8 5v14l11-7z' : 'M7 5h3.500v14H7zM13.500 5H17v14h-3.500z');
  });
  // Kamera mengitari orangnya selama halaman digulir.
  addEventListener('scroll', () => { if (current === 'jam' && !calmMotion()) person.orbit(Math.min(1, Math.max(0, scrollY / innerHeight))); }, { passive: true });
  $('stage').addEventListener('click', (e) => { if (!e.target.closest('button')) person.cheer(); });
} else $('person').hidden = true;

const dayWord = (h) => (h.date === view.now.date ? '' : 'besok ');
const at = (h) => `${dayWord(h)}jam ${jam(h.hour)}`;

let skyTop = '#14597f';
let weather = null;
const rgb = (c) => `rgb(${c.map(Math.round).join(' ')})`;
function paint(hour, wet, cloud = 0, rain = 0) {
  const [[top, low], [land, foot]] = [skyAt(hour, wet), landAt(hour, wet)];
  const css = document.documentElement.style;
  Object.entries({ top, low, land, foot }).forEach(([k, c]) => css.setProperty(`--sky-${k}`, rgb(c)));
  skyTop = `#${top.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  if (current === 'jam') tint();
  weather = [hour, { top, low, land, foot, cloud, rain }];
  person?.light(...weather);
  busyPerson?.light(...weather);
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
    wait: [pick && (pick.date === now.date ? `Nanti jam ${jam(pick.hour)}` : `Besok jam ${jam(pick.hour)}`), `${blocked}. Jam ${pick && jam(pick.hour)} ${pick?.comfort >= 60 ? '' : 'masih kurang nyaman, tapi paling mendingan: '}${pick && fresh(pick)}.`],
    meh: ['Bisa, tapi kurang nyaman', `${blocked}. Menunggu sampai besok tidak banyak menolong, jadi pilih yang ringan saja.`],
    inside: ['Olahraga di dalam dulu', `${blocked}. Sampai besok belum ada jam yang nyaman di luar.`],
  }[mode];
  $('now').textContent = `Sekarang ${String(now.hour).padStart(2, '0')}.${String(now.minute).padStart(2, '0')}`;
  swap($('headline'), text[0]);
  const old = state.stale ? ` Kamu sedang offline, ini data dari ${new Date(state.forecast.savedAt).toLocaleString('id-ID', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}.` : '';
  swap($('reason'), text[1] + old, 60);

  // Batas waktu hanya muncul kalau datanya memang menunjukkan ada batas.
  const limit = end ? `Mulai sebelum jam ${jam(end.hour)}. Setelah itu ${causes(end, 1)[0] ?? 'kurang nyaman'}.` : '';
  const wait = mode === 'wait' ? `${cap(countdown(minutesTo(pick, now)))}. ` : '';
  $('deadline').hidden = !(wait + limit);
  swap($('deadline'), (wait + limit).trim(), 120);
  $('go').hidden = mode === 'inside';
  $('go').textContent = goText();
  $('retry').hidden = true;
  const icon = h && iconOf(h);
  paint(now.hour + now.minute / 60, Math.min(1, Math.max(0, ((h?.rainProb ?? 0) - 45) / 45)), { cloud: 0.6, rain: 1, storm: 1 }[icon] ?? 0, { rain: 0.7, storm: 1 }[icon] ?? 0);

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
    const level = el('i', { className: 'level' }, el('b'));
    level.style.setProperty('--v', Math.max(0.08, h.comfort / 100));
    level.style.setProperty('--i', Math.min(i, 14));
    const b = el('button', { type: 'button', className: `hour ${LEVEL[g]}${h === star ? ' best' : ''}` },
      el('b', { textContent: isNow ? 'Kini' : jam(h.hour) }), art, el('span', { textContent: known(h.feels) ? `${num(h.feels)}°` : '–' }),
      level, el('em', { textContent: h === star ? 'Terbaik' : SHORT[g] }));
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

// Batangnya tumbuh saat pertama kali terlihat.
new IntersectionObserver(([e], seen) => { if (e.isIntersecting) { $('hours').classList.add('in'); seen.disconnect(); } }, { threshold: 0.4 }).observe($('hours'));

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
  const { lat, lon } = state.place;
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
  $('air-gps').hidden = state.place.gps === true;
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
  $('air-note').textContent = `${when}, ${placeLabel()}. ${parts}. Perkiraan model CAMS yang berganti tiap jam, bukan sensor di dekatmu.`;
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
  sheet.showModal();
  sheet.scrollTop = 0;
  openPin();
}

const coordText = ({ lat, lon }) => `${num(Math.abs(lat), 3)}° ${lat < 0 ? 'LS' : 'LU'}, ${num(Math.abs(lon), 3)}° ${lon < 0 ? 'BB' : 'BT'}`;
const placeLabel = () => state.place.name ?? coordText(state.place);

// Titik dari GPS atau peta belum punya nama, jadi dicari. Kalau gagal, koordinatnya yang tampil.
let nameJob = null;
function showPlaceName() {
  nameJob?.abort();
  $('place-name').textContent = $('start-name').textContent = state.place.name ?? 'Mencari nama lokasi';
  if (state.place.name) return;
  const place = state.place;
  const job = nameJob = new AbortController();
  let before = coordText(place);
  const show = (text) => {
    if (state.place !== place) return;
    $('place-name').textContent = $('start-name').textContent = text;
    $('air-note').textContent = $('air-note').textContent.replace(before, text);
    before = text;
  };
  const ask = () => nameAt(place, AbortSignal.timeout(9000)).then((name) => {
    if (!name) throw new Error('kosong');
    if (state.place === place) { place.name = name; savePrefs(); show(name); }
  });
  ask().catch(async () => {
    if (job.signal.aborted) return;
    // Sementara layanannya lambat, pakai kota dari tempat terdekat yang sudah dikenal app.
    const [spot] = nearest(await loadSpotData().catch(() => []), place, 8000, 1);
    show(spot?.city ? `Sekitar ${spot.city}` : coordText(place));
    setTimeout(() => { if (!job.signal.aborted) ask().catch(() => {}); }, 15000);
  });
}
addEventListener('online', () => { if (!state.place.name) showPlaceName(); });

// Posisi perangkat yang sebenarnya, digambar sebagai titik biru.
let me = null;
function setMe(fix) {
  me = correct(fix, load('betul') ?? []);
  for (const m of [map, pinMap]) drawMe(m);
  return me;
}
function drawMe(m) {
  if (!me || !m?.styled) return;
  const point = (type, coordinates, kind) => ({ type: 'Feature', properties: { kind }, geometry: { type, coordinates } });
  const data = { type: 'FeatureCollection', features: [point('Polygon', [circle(me, Math.max(me.accuracy, 1))], 'area'), point('Point', [me.lon, me.lat], 'dot')] };
  if (m.getSource('me')) { m.getSource('me').setData(data); return; }
  m.addSource('me', { type: 'geojson', data });
  m.addLayer({ id: 'me-area', type: 'fill', source: 'me', filter: ['==', ['get', 'kind'], 'area'], paint: { 'fill-color': '#0a84ff', 'fill-opacity': 0.16, 'fill-outline-color': '#0a84ff' } });
  m.addLayer({ id: 'me-dot', type: 'circle', source: 'me', filter: ['==', ['get', 'kind'], 'dot'], paint: { 'circle-radius': 8, 'circle-color': '#0a84ff', 'circle-stroke-width': 3, 'circle-stroke-color': '#fff' } });
}
const allowed = async () => { try { return (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted'; } catch { return false; } };

// Kalau izinnya sudah ada, posisi terbaru diikuti saat app dibuka lagi.
let gpsAt = Date.now();
async function followGps() {
  if (document.hidden || !navigator.geolocation || !(await allowed())) return;
  gpsAt = Date.now();
  let fix = null;
  try { fix = setMe(await locate(setMe)); } catch { return; }
  if (!state.place.gps || state.routes.length || !$('busy').hidden || $('place-sheet').open) return;
  // Tebakan yang meleset jauh tidak boleh mengganti lokasi yang sudah dipilih.
  if (fix.accuracy <= 1000 && distance([fix.lon, fix.lat], [state.place.lon, state.place.lat]) > Math.max(300, fix.accuracy)) setPlace({ name: null, gps: true, lat: fix.lat, lon: fix.lon });
  if (fix.accuracy > GUESS && !load('tahu-tebakan')) {
    save('tahu-tebakan', true);
    showToast('Lokasimu ditebak dari Wi-Fi, jadi bisa salah tempat.', 'Cek titiknya', () => togglePlace(true));
  }
}
document.addEventListener('visibilitychange', () => { if (Date.now() - gpsAt > 5 * 6e4) followGps(); });

let toastEnd = 0;
function showToast(text, label, act, ms = 15000) {
  const go = el('button', { type: 'button', textContent: label });
  go.addEventListener('click', () => { $('toast').hidden = true; act(); });
  $('toast').replaceChildren(el('span', { textContent: text }), go);
  $('toast').hidden = false;
  clearTimeout(toastEnd);
  toastEnd = setTimeout(() => { $('toast').hidden = true; }, ms);
}

function setPlace(place, { fly = true } = {}) {
  state.place = place;
  showPlaceName();
  savePrefs();
  clearRoutes();
  marker?.setLngLat([place.lon, place.lat]);
  if (fly) map?.jumpTo({ center: [place.lon, place.lat], zoom: 14 });
  loadForecast();
  loadAir();
  loadSpots();
}

// Satu baris pilihan: nama, keterangan kecil, dan jaraknya kalau ada.
function choose(r) {
  if (r.name) save('recent', [{ name: r.name, label: r.label ?? r.name, lat: r.lat, lon: r.lon }, ...(load('recent') ?? []).filter((x) => x.name !== r.name)].slice(0, 4));
  togglePlace(false);
  setPlace({ name: r.name, lat: r.lat, lon: r.lon, ...(r.gps ? { gps: true } : {}) });
}
const placeRow = (r) => {
  const [head, ...rest] = (r.label ?? r.name).split(', ');
  const b = el('button', { type: 'button' }, el('span', { textContent: head }, ...(rest.length ? [el('small', { textContent: rest.join(', ') })] : [])), ...(r.meters >= 100 ? [el('em', { textContent: km(r.meters) })] : []));
  b.addEventListener('click', () => choose(r));
  return el('li', {}, b);
};
const areaRow = (a) => placeRow({ name: `${a.name}, ${a.city}`, lat: a.lat, lon: a.lon, meters: a.meters });
function showRecent() {
  const recent = load('recent') ?? [];
  $('place-list-title').hidden = !recent.length;
  $('place-results').replaceChildren(...recent.map(placeRow));
  for (const id of ['place-pick', 'place-use', 'place-more']) $(id).hidden = false;
}
$('city-list').replaceChildren(...CITIES.map((c) => {
  const b = el('button', { type: 'button', textContent: c.name });
  b.addEventListener('click', () => choose(c));
  return el('li', {}, b);
}));

/* Pin di peta kecil. Petanya digeser, pinnya diam di tengah. */
let pinMap = null;
let pin = null;
let pinJob = null;
// Pin mengikuti bacaan GPS yang makin tepat, sampai orangnya menggeser peta sendiri.
let chasing = false;
const far = (a, b) => distance([a.lon, a.lat], [b.lon, b.lat]);

function openPin() {
  chasing = false;
  $('fix-keep').checked = false;
  showRecent();
  movePin({ lat: state.place.lat, lon: state.place.lon, name: state.place.name });
  tellFix();
  // Peta disiapkan setelah sheet selesai naik supaya geraknya tidak tersendat.
  setTimeout(() => { if ($('place-sheet').open) drawPin(); }, calmMotion() ? 0 : 420);
  allowed().then((yes) => { if (yes && $('place-sheet').open) findMe(false); });
}
async function drawPin() {
  const box = $('pin-box');
  try {
    if (!navigator.onLine) throw new Error('offline');
    await library();
    if (!$('place-sheet').open || pinMap) return;
    const m = pinMap = new maplibregl.Map({ container: 'pin-map', style: mapStyle(), center: [pin.lon, pin.lat], zoom: 13, pitchWithRotate: false, dragRotate: false, maxPitch: 0, scrollZoom: { around: 'center' }, touchZoomRotate: { around: 'center' }, attributionControl: { compact: true } });
    m.touchZoomRotate.disableRotation();
    m.getCanvas().setAttribute('aria-label', 'Peta untuk memilih titik. Geser dengan tombol panah.');
    m.once('load', () => $('pin-map').querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'));
    m.on('style.load', () => { m.styled = true; tuneMap(m); drawMe(m); });
    m.on('movestart', (e) => { box.classList.add('moving'); if (e.originalEvent) chasing = false; });
    m.on('moveend', () => {
      box.classList.remove('moving');
      const { lat, lng } = m.getCenter();
      if (far({ lat, lon: lng }, pin) < 5) return;
      movePin({ lat, lon: lng, name: null });
    });
    showMe(false);
  } catch { box.classList.add('off'); if (!$('place-status').textContent) $('place-status').textContent = 'Peta butuh internet. Pilih lokasi dari daftar di bawah.'; }
}
$('place-sheet').addEventListener('close', () => { pinJob?.abort(); pinMap?.remove(); pinMap = null; $('pin-box').classList.remove('off', 'moving'); });

function movePin(next) {
  pin = next;
  pinJob?.abort();
  const job = pinJob = new AbortController();
  const label = (name) => { $('pin-use').textContent = name ? `Pakai ${name}` : 'Pakai titik ini'; };
  label(pin.name);
  tellFix();
  loadAreas().then((list) => {
    if (job.signal.aborted) return;
    const near = areasNear(list, pin);
    $('area-list').replaceChildren(...near.map(areaRow));
    $('area-list').previousElementSibling.hidden = !near.length;
  }).catch(() => { $('area-list').previousElementSibling.hidden = !$('area-list').children.length; });
  if (pin.name) return;
  const at = pin;
  setTimeout(() => {
    if (job.signal.aborted) return;
    nameAt(at, job.signal).then((name) => { if (pin === at && name) { at.name = name; label(name); } }).catch(() => {});
  }, 500);
}

// Tebakan dibuka lebih jauh supaya nama daerahnya terlihat dan pinnya mudah dibetulkan.
const meZoom = () => (me.accuracy <= GUESS ? 15.5 : me.accuracy <= 2000 ? 12.5 : 10);
const span = (v) => (v < 1000 ? `${num(Math.max(5, Math.round(v / 5) * 5))} m` : `${num(v / 1000, v < 10000 ? 1 : 0)} km`);
function tellFix() {
  const guess = me && !me.seen && me.accuracy > GUESS;
  const moved = guess && far(me, pin) > 100;
  $('fix-row').hidden = !moved;
  if (!moved) $('fix-keep').checked = false;
  $('fix-forget').hidden = !me?.seen;
  if (!me) return;
  $('place-status').textContent = me.seen ? 'Titik biru memakai posisi yang pernah kamu betulkan di perangkat ini.'
    : !guess ? `Titik biru itu posisimu, akurat sekitar ${span(me.accuracy)}.${far(me, pin) > 3000 ? ` Jaraknya ${km(far(me, pin))} dari pin ini.` : ''}`
      : `Titik biru itu tebakan dari Wi-Fi atau jaringan${me.accuracy > 1000 ? `, bisa meleset ${span(me.accuracy)}` : ''}. Kalau salah tempat, geser peta sampai pinnya pas.`;
}
function showMe(fly) {
  if (!pinMap || !me) return;
  drawMe(pinMap);
  const to = { center: [me.lon, me.lat], zoom: meZoom() };
  if (fly && !calmMotion()) pinMap.flyTo({ ...to, duration: 900 });
  else if (fly || state.place.gps) pinMap.jumpTo(to);
}
async function findMe(fly) {
  const status = $('place-status');
  if (!navigator.geolocation) { status.textContent = 'Browser ini tidak mendukung lokasi.'; return; }
  if (!me || fly) status.textContent = 'Mencari posisimu.';
  if (fly) chasing = true;
  const show = (fix) => {
    setMe(fix);
    if (!$('place-sheet').open) return;
    if (chasing && far(me, pin) > 15) { if (pinMap) showMe(true); else movePin({ lat: me.lat, lon: me.lon, name: null }); }
    tellFix();
  };
  try { show(await locate(show)); gpsAt = Date.now(); } catch (err) {
    if (fly || !me) status.textContent = err.code === 1 ? 'Izin lokasi ditolak. Geser peta atau pilih dari daftar di bawah.' : 'Posisi tidak ditemukan. Geser peta atau pilih dari daftar di bawah.';
  }
}
$('pin-use').addEventListener('click', () => {
  if (!$('fix-row').hidden && $('fix-keep').checked) {
    save('betul', remember(load('betul') ?? [], { lat: me.lat, lon: me.lon }, { lat: pin.lat, lon: pin.lon }));
    setMe({ ...me });
  }
  choose({ name: pin.name, lat: pin.lat, lon: pin.lon, gps: Boolean(me) && far(me, pin) < 30 });
});
$('fix-forget').addEventListener('click', () => {
  save('betul', forget(load('betul') ?? [], me.seen));
  me = null;
  $('fix-forget').hidden = true;
  findMe(true);
});

$('place-btn').addEventListener('click', () => togglePlace(true));
$('sheet-close').addEventListener('click', () => togglePlace(false));
// Sheet bisa ditarik ke bawah untuk menutup, dari kepalanya atau dari isinya saat sudah di paling atas.
const wide = matchMedia('(min-width: 900px)');
for (const sheet of document.querySelectorAll('.sheet')) {
  sheet.addEventListener('click', (e) => {
    const r = sheet.getBoundingClientRect();
    if (e.target === sheet && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)) sheet.close();
  });
  let drag = null;
  // Kecepatan memakai waktu jarinya bergerak, bukan waktu event-nya sempat diproses.
  const pull = (y, at) => {
    drag ??= { from: y, trail: [] };
    const dy = Math.max(0, y - drag.from);
    drag.trail = [...drag.trail.filter((p) => at - p.at < 100), { dy, at }];
    sheet.style.transition = 'none';
    sheet.style.translate = `0 ${dy}px`;
  };
  const drop = (closing, at) => {
    if (!drag) return;
    const { trail } = drag;
    const [first, last] = [trail[0], trail.at(-1)];
    // Jari yang sudah berhenti sebelum diangkat bukan jentikan.
    const speed = at - last.at > 80 ? 0 : (last.dy - first.dy) / Math.max(16, last.at - first.at);
    drag = null;
    sheet.style.translate = sheet.style.transition = '';
    // Yang dinilai titik berhentinya nanti: jarak tarikan ditambah sisa lajunya.
    if (closing && last.dy > 24 && last.dy + speed * 200 > 130) sheet.close();
  };
  const head = sheet.querySelector('.sheet-head');
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || wide.matches) return;
    head.setPointerCapture(e.pointerId);
    pull(e.clientY, e.timeStamp);
  });
  head.addEventListener('pointermove', (e) => { if (drag) pull(e.clientY, e.timeStamp); });
  head.addEventListener('pointerup', (e) => drop(true, e.timeStamp));
  head.addEventListener('pointercancel', (e) => drop(false, e.timeStamp));
  let touch = null;
  sheet.addEventListener('touchstart', (e) => {
    const free = e.touches.length === 1 && !wide.matches && sheet.scrollTop <= 0 && !e.target.closest('.sheet-head, .track-map, input');
    touch = free ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (!touch) return;
    const { clientX: x, clientY: y } = e.touches[0];
    if (!drag) {
      const [dx, dy] = [Math.abs(x - touch.x), y - touch.y];
      if (dx < 3 && Math.abs(dy) < 3) return;
      if (dy <= dx || !e.cancelable) { touch = null; return; }
    }
    e.preventDefault();
    pull(y, e.timeStamp);
  }, { passive: false });
  const lift = (e) => { if (touch) drop(e.type === 'touchend', e.timeStamp); touch = null; };
  sheet.addEventListener('touchend', lift);
  sheet.addEventListener('touchcancel', lift);
}

// Pencarian berjalan sambil mengetik.
let typing = 0;
async function searchPlace() {
  clearTimeout(typing);
  const query = $('place-input').value.trim();
  const status = $('place-status');
  if (query.length < 2) { status.textContent = ''; showRecent(); tellFix(); return; }
  const current = () => query === $('place-input').value.trim();
  for (const id of ['place-pick', 'place-use', 'place-more']) $(id).hidden = true;
  $('place-list-title').hidden = true;
  // Daftar kecamatan sudah ada di app, jadi langsung muncul. Sisanya dicari di internet.
  const own = searchAreas(await loadAreas().catch(() => []), query, state.place);
  if (!current()) return;
  $('place-results').replaceChildren(...own.map(areaRow));
  status.textContent = own.length ? '' : 'Mencari lokasi.';
  try {
    const { results = [] } = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=id&name=${encodeURIComponent(query)}`);
    if (!current()) return;
    const more = results.filter((x) => !own.some((o) => far(o, { lat: x.latitude, lon: x.longitude }) < 4000));
    status.textContent = own.length + more.length ? '' : `"${query}" tidak ditemukan. Coba nama kota yang lebih besar.`;
    $('place-results').append(...more.map((r) => placeRow({
      name: r.name, lat: r.latitude, lon: r.longitude,
      label: [r.name, r.admin2, r.admin1, r.country].filter((v, i, a) => v && a.indexOf(v) === i).join(', '),
    })));
  } catch {
    if (current() && !own.length) status.textContent = 'Pencarian gagal. Periksa koneksi, lalu coba lagi.';
  }
}
$('place-input').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(searchPlace, 300); });
$('place-form').addEventListener('submit', (e) => { e.preventDefault(); $('place-input').blur(); searchPlace(); });
$('gps-btn').addEventListener('click', () => findMe(true));

/* ---------- Tempat olahraga ---------- */

let spotJob = null;
let everySpot = [];
let nearby = [];
async function loadSpots() {
  spotJob?.abort();
  const job = spotJob = new AbortController();
  const { place } = state;
  if (!everySpot.length) $('spots-lead').textContent = 'Memuat daftar tempat.';
  try { everySpot = await loadSpotData(); } catch {
    if (job === spotJob) showSpots([], 'Daftar tempat gagal dimuat. Periksa koneksi, lalu buka lagi tab ini.');
    return;
  }
  if (job !== spotJob) return;
  const { near } = around(everySpot, place);
  if (near.length) { showSpots(near, ''); return; }

  // Di luar Indonesia: ambil langsung dari data peta.
  const key = `${place.lat.toFixed(2)},${place.lon.toFixed(2)}`;
  const cached = load('parks');
  const empty = 'Belum ada tempat tercatat di sekitar sini. Tentukan titik awal lain di peta.';
  const show = (list) => { const got = nearest(list, place, 6000, Infinity); showSpots(got, got.length ? 'Daerah ini di luar daftar utama. Yang tampil taman dan lintasan dari data peta.' : empty); };
  if (cached?.key === key && cached.list[0]?.key) { show(cached.list); return; }
  showSpots([], 'Mencari taman terdekat di data peta. Ini bisa sampai setengah menit, bagian lain tetap bisa dipakai.');
  const timer = setTimeout(() => job.abort('lama'), 45000);
  try {
    const list = await parksNear(place, job.signal);
    if (job !== spotJob) return;
    save('parks', { key, list });
    show(list);
  } catch {
    if (job === spotJob) showSpots([], 'Daftar taman gagal dimuat. Pilih titik awal langsung di peta.');
  } finally { clearTimeout(timer); }
}

const km = (m) => (m < 950 ? `${num(Math.round(m / 50) * 50)} m` : `${num(m / 1000, 1)} km`);
const atSpot = (s) => distance([s.lon, s.lat], [state.place.lon, state.place.lat]) < 150;

function showSpots(list, note) {
  nearby = list;
  state.spots = pickSpots(list).slice(0, 60);
  state.spotNote = note;
  renderSpots();
  drawSpots();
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

// Sampul: foto kalau ada, lalu bentuk trek aslinya, terakhir gambar menurut jenis tempatnya.
function cover(s, small = false) {
  const shape = SHAPES[s.key];
  const box = el('span', { className: `cover${shape ? ' traced' : ''}${small ? ' small' : ''}` }, shape ? shapeOf(shape) : artFor(s));
  if (s.photo) {
    const img = el('img', { alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('load', () => img.classList.add('in'));
    img.addEventListener('error', () => { img.remove(); box.closest('li, .sheet')?.querySelector('.credit')?.remove(); });
    // Ukuran kecil cukup untuk gambar di baris daftar.
    img.src = small ? s.photo.small ?? s.photo.src.replace(/\/\d+px-/, '/250px-') : s.photo.src;
    box.append(img);
  }
  return box;
}

const link = (href, textContent) => el('a', { href, textContent, target: '_blank', rel: 'noopener' });
const credit = (p) => ['Foto: ', link(p.page, [p.by, p.license].filter(Boolean).join(', '))];

const saved = () => load('saved') ?? [];
const isSaved = (s) => saved().some((x) => x.key === s.key);

// Fakta singkat yang membantu memilih: jarak, lalu yang paling berguna untuk lari.
function spotFacts(s) {
  const loop = s.lap ? `lintasan ${num(s.lap)} m` : s.track ? 'ada lintasan lari' : s.path >= 300 ? `jalur ${km(s.path)}` : s.loop >= 200 ? `keliling ${km(s.loop)}` : '';
  return [cap(s.kind), known(s.meters) && (s.meters < 100 ? 'di titik awalmu' : km(s.meters)), loop].filter(Boolean).join(', ');
}

const PAGE = 20;
let shown = PAGE;
function renderSpots() {
  const query = $('spot-search').value.trim();
  const { scope } = state;
  const opts = { type: $('spot-type').value, sort: $('spot-sort').value };
  const measure = (list) => nearest(list, state.place, Infinity, Infinity);
  let list;
  if (query) list = searchSpots(everySpot, query, state.place).filter(TYPES[opts.type].test);
  else if (scope === 'populer') list = pickSpots(measure(everySpot.filter((s) => s.popular)), { ...opts, sort: 'dekat' });
  else if (scope === 'simpan') list = pickSpots(measure(saved().map((x) => everySpot.find((k) => k.key === x.key) ?? x)), opts);
  else list = pickSpots(nearby, opts);
  if (query && opts.sort === 'dekat') list.sort((a, b) => a.meters - b.meters);

  const cards = !query && scope === 'sekitar' && opts.type === 'semua' ? list.filter((s) => s.popular).slice(0, 8) : [];
  const rest = list.filter((s) => !cards.includes(s));
  const reach = nearby.length ? Math.ceil(Math.max(...nearby.map((s) => s.meters)) / 1000) : 0;
  $('spots-lead').textContent = query ? (list.length ? `${list.length} tempat cocok dengan pencarianmu.` : `"${query}" tidak ditemukan. Coba kata yang lebih pendek atau nama kotanya.`)
    : scope === 'populer' ? `${num(list.length)} tempat yang disebut artikel lari lokal, terdekat dulu.`
      : scope === 'simpan' ? (list.length ? `${num(list.length)} tempat tersimpan di perangkat ini.` : 'Belum ada yang disimpan. Buka satu tempat, lalu ketuk Simpan.')
        : nearby.length ? `${num(list.length)} tempat dalam ${reach} km dari titik awalmu.` : everySpot.length || state.spotNote ? '' : 'Memuat daftar tempat.';
  $('spots-note').textContent = !query && scope === 'sekitar' ? state.spotNote ?? '' : '';
  $('spot-sort').closest('.row').hidden = scope === 'populer' && !query;

  $('pop-title').hidden = !cards.length;
  $('spots').replaceChildren(...cards.map((s) => {
    const b = el('button', { type: 'button', className: 'card' }, cover(s), el('span', { className: 'card-text' }, el('strong', { textContent: s.name }), el('span', { textContent: spotFacts(s) })));
    b.addEventListener('click', () => openSpot(s));
    const li = el('li', { className: atSpot(s) ? 'here' : '' }, b);
    if (s.photo) li.append(el('p', { className: 'credit' }, ...credit(s.photo)));
    return li;
  }));
  $('more-title').hidden = !cards.length || !rest.length;
  $('spot-rows').replaceChildren(...rest.slice(0, shown).map(spotRow));
  [...$('spot-rows').children].slice(0, PAGE).forEach((li, i) => li.style.setProperty('--i', i));
  $('spot-more').hidden = rest.length <= shown;
  $('spot-more').textContent = `Tampilkan ${Math.min(PAGE, rest.length - shown)} lagi`;
}

function spotRow(s) {
  const b = el('button', { type: 'button', className: 'spot-row' }, cover(s, true),
    el('span', { className: 'spot-text' }, el('strong', { textContent: s.name }), el('span', { textContent: [spotFacts(s), $('spot-search').value.trim() && s.city].filter(Boolean).join(', ') }),
      ...(s.popular || s.score >= 28 ? [el('span', { className: 'tag', textContent: s.popular ? 'Populer' : verdict(s) })] : [])));
  const arrow = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: 'm9 5 7 7-7 7' }));
  b.append(arrow);
  b.addEventListener('click', () => openSpot(s));
  return el('li', {}, b);
}

/* Detail satu tempat */
let opened = null;
function openSpot(s) {
  opened = s;
  const box = $('spot-body');
  $('spot-name').textContent = s.name;
  const facts = [];
  const round = lapsFor(s, state.km);
  if (round && !tracks.get(trackKey(s))?.lap) facts.push([s.lap ? 'Satu putaran lintasan' : 'Keliling area', `${s.lap ? 'sekitar ' : ''}${round.lap < 1000 ? `${num(round.lap)} m` : km(round.lap)}`, `${state.km} km sama dengan ${round.laps === 1 ? 'sekitar 1 putaran' : `${num(round.laps)} putaran`}`]);
  if (s.track && !s.lap) facts.push(['Lintasan lari', 'Ada', '']);
  if (s.path >= 200) facts.push(['Jalur kaki di dalam', km(s.path), '']);
  if (s.surface) facts.push(['Permukaan', { asphalt: 'Aspal', paved: 'Diperkeras', concrete: 'Beton', paving_stones: 'Paving', tartan: 'Tartan', grass: 'Rumput', dirt: 'Tanah', ground: 'Tanah', unpaved: 'Tanah', gravel: 'Kerikil', rubber: 'Karet', acrylic: 'Akrilik', artificial_turf: 'Rumput sintetis' }[s.surface] ?? s.surface, '']);
  const extras = [s.toilet && 'toilet', s.water && 'air minum', s.parking && 'parkir'].filter(Boolean);
  if (extras.length) facts.push(['Di dekatnya', cap(extras.join(', ')), '']);
  if (s.lit) facts.push(['Lampu', 'Ada', '']);
  if (s.hours) facts.push(['Jam buka', hoursText(s.hours), '']);
  if (known(s.fee)) facts.push(['Tiket masuk', s.fee ? 'Berbayar' : 'Gratis', '']);

  const way = link(`https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`, 'Petunjuk arah');
  way.className = 'secondary';
  const keep = el('button', { type: 'button', className: 'secondary', textContent: isSaved(s) ? 'Hapus dari Disimpan' : 'Simpan tempat' });
  keep.addEventListener('click', () => {
    const { meters, ...bare } = s;
    save('saved', isSaved(s) ? saved().filter((x) => x.key !== s.key) : [bare, ...saved()]);
    keep.textContent = isSaved(s) ? 'Hapus dari Disimpan' : 'Simpan tempat';
    renderSpots();
  });

  const album = el('div', { className: 'photo-strip' });
  const fill = () => { if (s.photos?.length) album.replaceChildren(...shots(s.photos, s.photos.length > 1 ? `${s.photos.length} foto` : 'Foto')); };
  fill();
  // Foto Google Maps tidak boleh disalin ke app lain, jadi dibuka langsung di sana.
  const more = link(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(/^Lintasan lari/.test(s.name) ? `${s.lat},${s.lon}` : `${s.name} ${s.city}`)}`, 'Lihat foto di Google Maps');
  const parts = [album, el('p', { className: 'more-photos' }, more), el('p', { className: 'spot-sub', textContent: [cap(s.kind), s.city, known(s.meters) && (s.meters < 100 ? 'di titik awalmu' : `${km(s.meters)} dari titik awalmu`)].filter(Boolean).join(', ') })];
  if (s.note) parts.push(el('p', { textContent: s.note }));
  // Prakiraan hanya berlaku di sekitar lokasi yang dipilih.
  const best = view && known(s.meters) && s.meters < 25000 && view.advice;
  if (best && best.mode !== 'inside' && (best.pick || best.mode === 'go')) parts.push(el('p', { className: 'spot-when' }, el('strong', { textContent: best.mode === 'go' ? 'Sekarang waktunya bagus' : `Paling enak ${at(best.pick)}` }), best.end ? `, mulai sebelum jam ${jam(best.end.hour)}.` : '.'));
  parts.push(trackBox(s), el('div', { className: 'actions' }, way, keep));
  if (facts.length) parts.push(el('dl', { className: 'group facts-list' }, ...facts.map(([k, v, more]) => el('div', { className: more ? 'lap-fact' : '' }, el('dt', { textContent: k }), el('dd', { textContent: v }), ...(more ? [el('dd', { className: 'more', textContent: more })] : [])))));
  else parts.push(el('p', { className: 'note', textContent: 'Data peta belum mencatat ukuran dan fasilitas tempat ini.' }));
  if (s.articles.length) parts.push(el('p', { className: 'note' }, s.kind === 'car free day' ? 'Jadwal dari artikel: ' : `Masuk daftar populer dari artikel tempat lari di ${s.city}: `, ...s.articles.flatMap((u, i) => [i ? ', ' : '', link(u, new URL(u).hostname.replace(/^(www|health)\./, ''))]), '.'));
  else if (s.popular) parts.push(el('p', { className: 'note', textContent: 'Masuk daftar populer sebagai pilihan awal app, belum ada artikel pendukung.' }));
  const osm = s.id && link(`https://www.openstreetmap.org/${{ n: 'node', w: 'way', r: 'relation' }[s.id[0]]}/${s.id.slice(1)}`, 'Lihat atau perbaiki datanya di OpenStreetMap');
  parts.push(el('p', { className: 'note' }, 'Cek kondisi, jam buka, dan tiket sebelum berangkat. ', ...(osm ? [osm, '.'] : [])));
  box.replaceChildren(...parts);
  $('spot-sheet').showModal();
  $('spot-sheet').scrollTop = 0;

  if (!s.photos?.length && s.wikidata) {
    photoOf(s.wikidata, AbortSignal.timeout(12000)).then((photo) => {
      if (!photo || opened !== s) return;
      s.photos = [photo];
      s.photo = photo;
      fill();
    }).catch(() => {});
  }
}
$('spot-close').addEventListener('click', () => $('spot-sheet').close());
$('spot-sheet').addEventListener('close', () => { trackJob?.abort(); trackMap?.remove(); trackMap = null; });

/* Trek sebuah tempat, digambar di peta datar */
const tracks = new Map();
const TRACK_NAME = { lintasan: 'Lintasan', air: 'Tepi air', tepi: 'Luar', dalam: 'Dalam', bolak: 'Bolak-balik' };
const timesOf = (lap, n) => (lap.back ? `${num(n)} kali bolak-balik` : `${num(n)} putaran`);
const lengthText = (m) => (m < 995 ? `${num(Math.round(m / 10) * 10)} m` : `${num(m / 1000, 1)} km`);
const trackKey = (s) => `${s.key}/${ACTIVITIES[state.activity].profile}`;
let trackJob = null;
let trackMap = null;

function trackBox(s) {
  const { kmh, profile, verb } = ACTIVITIES[state.activity];
  const box = el('section', { className: 'track' });
  const canvas = el('div', { className: 'track-map' });
  const status = el('p', { className: 'track-status', role: 'status', textContent: 'Mencari trek di tempat ini' });
  const body = el('div', { className: 'track-body' });
  box.append(el('h3', { textContent: 'Trek' }), el('div', { className: 'track-frame' }, canvas, status), body);
  trackJob?.abort();
  const job = trackJob = new AbortController();

  // Tanpa putaran utuh, rutenya dicari dari titik ini di tab Rute.
  const search = (text) => {
    const go = el('button', { type: 'button', className: 'primary', textContent: 'Cari rute dari sini' });
    go.addEventListener('click', () => { $('spot-sheet').close(); startAt(s); location.hash = 'rute'; findRoutes(); });
    body.replaceChildren(el('p', { textContent: text }), go);
  };

  const withLap = (lap, all) => {
    $('spot-body').querySelector('.lap-fact')?.remove();
    let count = Math.min(60, Math.max(1, Math.round((state.km * 1000) / lap.meters)));
    const fact = (label) => { const b = el('b'); return { b, box: el('div', {}, b, el('span', { textContent: label })) }; };
    const [dist, time, steps] = [fact('km'), fact('menit'), fact('langkah')];
    const out = el('output', { className: 'lap-count' });
    const less = el('button', { type: 'button', textContent: '−', ariaLabel: lap.back ? 'Kurangi sekali bolak-balik' : 'Kurangi satu putaran' });
    const more = el('button', { type: 'button', textContent: '+', ariaLabel: lap.back ? 'Tambah sekali bolak-balik' : 'Tambah satu putaran' });
    const show = () => {
      const m = lap.meters * count;
      out.textContent = timesOf(lap, count);
      dist.b.textContent = num(m / 1000, 1);
      time.b.textContent = num((m / 1000 / kmh) * 60);
      const n = stepsFor(m, state.activity);
      steps.box.hidden = n === null;
      if (n !== null) steps.b.textContent = `± ${num(n)}`;
      less.disabled = count <= 1;
      more.disabled = count >= 60;
    };
    less.addEventListener('click', () => { count--; show(); });
    more.addEventListener('click', () => { count++; show(); });
    show();
    const use = el('button', { type: 'button', className: 'primary', textContent: 'Pakai trek ini' });
    use.addEventListener('click', () => { $('spot-sheet').close(); takeTrack(s, lap, count); location.hash = 'rute'; });
    body.replaceChildren(
      ...(all.length > 1 ? [pick] : []),
      ...(lap.sketch ? [el('p', { className: 'note', textContent: `Garis putus-putus ini perkiraan. Jalur larinya belum tercatat di peta, jadi garisnya mengikuti tepi ${/taman/.test(s.kind) ? 'taman' : 'lapangan'}.` })] : []),
      el('div', { className: 'laps' }, el('span', { className: 'lap-text' }, out, el('span', { textContent: lap.back ? `Sekali pergi pulang ${lengthText(lap.meters)}${lap.street ? ` di ${lap.street}` : ''}` : `Satu putaran ${lap.sketch ? 'sekitar ' : ''}${num(lap.sketch ? Math.round(lap.meters / 10) * 10 : lap.meters)} m` })), less, more),
      el('div', { className: 'track-facts' }, dist.box, time.box, steps.box),
      use,
      el('p', { className: 'note', textContent: `Trek ini jadi rutemu di tab Rute dan tetap ada saat app dibuka lagi.${stepsFor(1000, state.activity) ? ` Langkah dihitung untuk ${verb} dengan tinggi badan sekitar 165 cm.` : ''}` }),
    );
  };

  const pick = el('fieldset', { id: 'track-pick' }, el('legend', { className: 'sr', textContent: 'Pilih trek' }));
  const show = (t) => {
    if (job.signal.aborted) return;
    tracks.set(trackKey(s), t);
    t = { ...t, laps: t.laps.map((l) => cutBack(l, state.km * 1000, [s.lon, s.lat])) };
    t.lap = t.laps[0];
    let chosen = 0;
    const choose = (i) => { chosen = i; withLap(t.laps[i], t.laps); paintTrack(t.laps, i); };
    if (t.lap) {
      withLap(t.lap, t.laps);
      delete groups['track-pick'];
      const same = (i) => t.laps.slice(0, i).filter((l) => l.how === t.laps[i].how).length;
      if (t.laps.length > 1) radios('track-pick', t.laps.map((l, i) => [i, `${TRACK_NAME[l.how]}${same(i) ? ` ${same(i) + 1}` : ''} ${lengthText(l.meters)}`]), 0, choose);
    } else search('Peta belum mencatat trek di tempat ini.');
    // Belum punya foto sendiri: cari yang diambil persis di sepanjang treknya.
    if (t.lap && !s.photos?.length) photosAlong(t.lap.coords, [s.name], AbortSignal.any ? AbortSignal.any([job.signal, AbortSignal.timeout(15000)]) : job.signal).then((list) => {
      if (job.signal.aborted || !list.length || s.photos?.length) return;
      $('spot-body').querySelector('.photo-strip').replaceChildren(...shots(list, 'Foto di sekitar trek'));
    }).catch(() => {});
    drawTrack(canvas, s, t.laps, job.signal).then(() => { status.hidden = true; if (chosen) paintTrack(t.laps, chosen); }).catch(() => { if (!job.signal.aborted) status.textContent = 'Peta tidak bisa dimuat.'; });
  };
  const known = tracks.get(trackKey(s));
  if (known) queueMicrotask(() => show(known));
  else if (!navigator.onLine) { status.textContent = 'Trek butuh internet untuk dimuat.'; search('Sambungkan internet, lalu buka tempat ini lagi.'); }
  else plan({ spot: { name: s.name, lat: s.lat, lon: s.lon, score: s.score, loop: s.loop, kind: s.kind, street: s.street }, foot: profile === 'foot' }, job.signal).then(show).catch(() => {
    if (job.signal.aborted) return;
    status.textContent = 'Trek tidak bisa dimuat.';
    search('Data jalurnya gagal dimuat. Tutup lalu buka lagi, atau cari rute dari titik ini.');
  });
  return box;
}

// Kredit peta terbuka dulu, lalu mengecil jadi tombol i supaya garis rutenya tidak tertutup.
const tuckCredit = (node) => setTimeout(() => node.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'), 5000);

const TRACK_PAD = { padding: { top: 28, right: 32, bottom: 60, left: 32 }, maxZoom: 16.5 };
const boundsOf = (coords) => coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
const lineData = (list) => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: list } });

// Trek yang dipilih tebal, pilihan lainnya tipis di belakangnya.
function paintTrack(laps, i, m = trackMap) {
  if (!m?.getSource('track')) return;
  m.getSource('track').setData(lineData([laps[i].coords]));
  m.getSource('track-rest').setData(lineData(laps.filter((_, k) => k !== i).map((l) => l.coords)));
  m.setPaintProperty('track-line', 'line-dasharray', laps[i].sketch ? [1.4, 1.6] : null);
  m.fitBounds(boundsOf(laps[i].coords), { ...TRACK_PAD, duration: calmMotion() ? 0 : 700 });
}

async function drawTrack(node, s, laps, signal) {
  await library();
  if (signal.aborted) return;
  trackMap?.remove();
  const box = boundsOf(laps[0]?.coords ?? [[s.lon, s.lat]]);
  const m = trackMap = new maplibregl.Map({ container: node, style: mapStyle(), bounds: box, fitBoundsOptions: TRACK_PAD, cooperativeGestures: true, pitchWithRotate: false, dragRotate: false, maxPitch: 0, attributionControl: { compact: true }, locale: GESTURES });
  m.touchZoomRotate.disableRotation();
  tuckCredit(node);
  await new Promise((done, fail) => { m.once('style.load', done); m.once('error', fail); });
  if (signal.aborted || trackMap !== m) return;
  tuneMap(m);
  if (!laps.length) { new maplibregl.Marker({ color: dark ? '#f3f4f6' : '#14161a' }).setLngLat([s.lon, s.lat]).addTo(m); return; }
  m.addSource('track-rest', { type: 'geojson', data: lineData(laps.slice(1).map((l) => l.coords)) });
  m.addSource('track', { type: 'geojson', data: lineData([laps[0].coords]) });
  const layout = { 'line-cap': 'round', 'line-join': 'round' };
  m.addLayer({ id: 'track-rest', type: 'line', source: 'track-rest', layout, paint: { 'line-color': dark ? '#6fdcb4' : '#0b7a5e', 'line-width': 2.5, 'line-opacity': 0.45 } });
  m.addLayer({ id: 'track-edge', type: 'line', source: 'track', layout, paint: { 'line-color': dark ? '#0d0f12' : '#fff', 'line-width': 9 } });
  m.addLayer({ id: 'track-line', type: 'line', source: 'track', layout, paint: { 'line-color': dark ? '#6fdcb4' : '#0b7a5e', 'line-width': 5, ...(laps[0].sketch ? { 'line-dasharray': [1.4, 1.6] } : {}) } });
}

// Trek yang dipakai menjadi rute aktif dan diingat sampai diganti.
let taken = null;
function takeTrack(s, lap, count) {
  const place = { name: s.name, lat: s.lat, lon: s.lon };
  if (atSpot(s) && state.place.name === s.name) clearRoutes(); else setPlace(place);
  save('track', { place, lap, count, activity: state.activity });
  showTrack({ place, lap, count });
}
function showTrack({ place, lap, count }) {
  const r = repeatLap(lap, count, place.name);
  r.streets = streetsOf(r);
  taken = r;
  state.routes = [r];
  state.route = 0;
  $('route-status').textContent = `Trek ini rutemu sekarang, ${timesOf(lap, count)}.`;
  planOpen = false;
  scrolled.rute = 0;
  if (view) renderWhen();
  renderRoutes();
  addClimb(r).then(() => { if (state.routes[0] === r) renderRoutes(); }).catch(() => {});
}

$('spot-type').append(...Object.entries(TYPES).map(([value, t]) => el('option', { value, textContent: t.label })));
// Daftar yang berganti masuk berurutan.
const freshList = () => {
  shown = PAGE;
  renderSpots();
  const box = $('spot-rows');
  box.classList.remove('fresh');
  void box.offsetWidth;
  box.classList.add('fresh');
};
$('spot-type').addEventListener('change', freshList);
$('spot-sort').addEventListener('change', freshList);
$('spot-more').addEventListener('click', () => {
  const from = shown;
  shown += PAGE;
  $('spot-rows').classList.remove('fresh');
  renderSpots();
  $('spot-rows').children[from]?.firstChild.focus({ preventScroll: true });
});
let spotTyping = 0;
$('spot-search').addEventListener('input', () => { clearTimeout(spotTyping); spotTyping = setTimeout(freshList, 180); });
$('spot-form').addEventListener('submit', (e) => { e.preventDefault(); $('spot-search').blur(); freshList(); });
radios('scope', [['sekitar', 'Di sekitar'], ['populer', 'Populer'], ['simpan', 'Disimpan']], state.scope, (v) => { state.scope = v; freshList(); });

function startAt(s) {
  if (atSpot(s) && state.place.name === s.name) return;
  setPlace({ name: s.name, lat: s.lat, lon: s.lon });
}

function drawSpots() {
  if (!mapReady) return;
  map.getSource('spots').setData({ type: 'FeatureCollection', features: state.spots.map((s, i) => ({ type: 'Feature', properties: { i, name: s.name, popular: s.popular }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) });
}

/* ---------- Peta dan rute ---------- */

// Layar 3D dibuka pada jam yang disarankan, atau jam sekarang.
const goText = () => (taken ? 'Buka trekmu' : view?.advice.mode === 'wait' ? 'Siapkan rutenya' : 'Cari rute');
const bestHour = () => (view?.advice.mode === 'go' || !view?.advice.pick ? view?.now.hour ?? new Date().getHours() : view.advice.pick.hour);
$('open-3d').addEventListener('click', () => {
  const r = state.routes[state.route];
  if (r) playRoute(r); else openScene({ title: placeLabel(), sub: 'Sekitar titik awalmu', place: state.place, hour: bestHour() }, $('map-box'));
});
// Rute dimainkan di kartu petanya, jadi tidak perlu pindah halaman.
const playRoute = (r) => openScene({ title: titleOf(r), sub: `${num(r.meters / 1000, 1)} km ${r.back ? 'bolak-balik' : 'memutar'}`, place: state.place, route: r, hour: bestHour() }, $('map-box'));

let map = null;
let marker = null;
let mapReady = false;
let routeJob = null;
let lineFrame = 0;
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
let dark = darkQuery.matches;
const mapStyle = () => `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`;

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
      locale: GESTURES,
    });
  } catch {
    $('map-status').textContent = 'Perangkat ini tidak bisa menampilkan peta.';
    return;
  }
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  // Titik birunya digambar sendiri supaya koreksi posisi ikut berlaku di sini.
  map.addControl({
    onAdd() {
      const b = el('button', { type: 'button', className: 'maplibregl-ctrl-geolocate', title: 'Ke lokasiku' }, el('span', { className: 'maplibregl-ctrl-icon' }));
      b.setAttribute('aria-label', 'Ke lokasiku');
      b.addEventListener('click', goToMe);
      this.node = el('div', { className: 'maplibregl-ctrl maplibregl-ctrl-group' }, b);
      return this.node;
    },
    onRemove() { this.node.remove(); },
  });
  map.on('click', (e) => {
    const r = 14;
    const hit = mapReady && map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ['spots'] })[0];
    if (hit) startAt(state.spots[hit.properties.i]);
    else setPlace({ name: null, lat: e.lngLat.lat, lon: e.lngLat.lng }, { fly: false });
  });
  // Peta ikut berganti saat perangkat berpindah terang atau gelap.
  darkQuery.addEventListener('change', () => { dark = darkQuery.matches; mapReady = map.styled = false; map.setStyle(mapStyle(), { diff: false }); });
  map.on('style.load', () => {
    $('map-status')?.remove();
    tuckCredit($('map'));
    marker?.remove();
    marker = new maplibregl.Marker({ color: dark ? '#f3f4f6' : '#14161a' }).setLngLat([state.place.lon, state.place.lat]).addTo(map);
    tuneMap(map);
    map.addSource('route', { type: 'geojson', data: emptyLine() });
    const layout = { 'line-cap': 'round', 'line-join': 'round' };
    map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout, paint: { 'line-color': dark ? '#0d0f12' : '#fff', 'line-width': 9 } });
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout, paint: { 'line-color': dark ? '#6fdcb4' : '#0b7a5e', 'line-width': 5 } });
    map.addSource('spots', { type: 'geojson', data: emptyLine() });
    map.addLayer({ id: 'spots', type: 'circle', source: 'spots', paint: { 'circle-radius': ['case', ['get', 'popular'], 8, 5], 'circle-color': dark ? '#6fdcb4' : '#0b7a5e', 'circle-stroke-width': ['case', ['get', 'popular'], 3, 2], 'circle-stroke-color': dark ? '#0d0f12' : '#fff' } });
    map.addLayer({ id: 'spot-names', type: 'symbol', source: 'spots', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-anchor': 'top', 'text-offset': [0, 0.8], 'symbol-sort-key': ['get', 'i'] }, paint: { 'text-color': dark ? '#f3f4f6' : '#14161a', 'text-halo-color': dark ? '#0d0f12' : '#fff', 'text-halo-width': 2 } });
    map.styled = true;
    drawMe(map);
    mapReady = true;
    drawSpots();
    drawRoute();
  });
}

async function goToMe() {
  const go = (fix) => { setMe(fix); map.easeTo({ center: [me.lon, me.lat], zoom: meZoom(), duration: calmMotion() ? 0 : 800 }); };
  try { go(await locate(go)); } catch (err) { $('route-status').textContent = err.code === 1 ? 'Izin lokasi ditolak. Pilih titik awal lewat tombol lokasi di atas.' : 'Posisi tidak ditemukan. Coba lagi di tempat terbuka.'; }
}

// Air dan taman diberi warna supaya bentuk tempatnya terbaca, terutama di mode gelap.
function tuneMap(m) {
  const paint = dark ? { back: '#16191f', water: '#1d4460', park: '#1c3a30' } : { water: '#a9d3e8', park: '#d3e8d4' };
  for (const l of m.getStyle().layers) {
    if (l.type === 'background' && paint.back) m.setPaintProperty(l.id, 'background-color', paint.back);
    else if (dark && l.type === 'line' && /^(highway|road)_(?!.*casing)/.test(l.id)) m.setPaintProperty(l.id, 'line-color', '#454d5a');
    else if (dark && l.type === 'symbol' && /^(place|transportation_name)$/.test(l['source-layer'])) m.setPaintProperty(l.id, 'text-color', '#c8cdd6');
    else if (l.type === 'fill' && l['source-layer'] === 'water') m.setPaintProperty(l.id, 'fill-color', paint.water);
    else if (l.type === 'fill' && (l['source-layer'] === 'park' || /park|wood|grass/.test(l.id))) m.setPaintProperty(l.id, 'fill-color', paint.park);
  }
}
const emptyLine = () => ({ type: 'FeatureCollection', features: [] });

function setLine(coords) {
  map.getSource('route').setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
}

// Garis digambar mengikuti arah larinya.
function drawRoute() {
  closeScene();
  if (!mapReady || $('view-rute').hidden) return;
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
  if (taken) { taken = null; save('track', null); if (view) $('go').textContent = goText(); }
  routeJob?.abort();
  routeJob = null;
  state.routes = [];
  state.route = 0;
  $('route-status').textContent = '';
  planOpen = false;
  if (current !== 'rute') scrolled.rute = 0;
  setBusy(false);
  renderRoutes();
}

const short = (name) => name.replace(/^Jalan /, 'Jl. ').replace(/^Gang /, 'Gg. ');

function titleOf(r) {
  if (r.laps && r.back) return `Bolak-balik ${r.title ?? r.street ?? ''}`.trim();
  if (r.laps) return r.laps.count > 1 || r.title ? `Putar ${r.title.replace(/^Putaran /, '')}` : 'Satu putaran';
  if (r.via) return `Lewat ${r.via}`;
  const main = [...r.streets.list].sort((a, b) => b.meters - a.meters).slice(0, 2).map((s) => short(s.name));
  const text = main.length ? main.join(' dan ') : 'Jalan lingkungan';
  return r.back ? `Bolak-balik ${text}` : text;
}

// Isi jalurnya, supaya jelas kenapa rute ini dipilih.
const KINDS = [['jalur', 'Jalur pejalan kaki, sepeda, atau lintasan'], ['lingkungan', 'Jalan lingkungan'], ['sedang', 'Jalan penghubung'], ['lain', 'Jalan akses atau tanah'], ['besar', 'Jalan besar'], ['gang', 'Gang']];
function mixBar(r) {
  const parts = KINDS.map(([k, label]) => [k, label, r.mix[k] ?? 0]).filter(([, , v]) => v >= 0.01);
  const bar = el('div', { className: 'mix-bar' }, ...parts.map(([k, , v]) => { const i = el('i', { className: `mix-${k}` }); i.style.flexGrow = v; return i; }));
  bar.setAttribute('aria-hidden', 'true');
  const list = el('ul', { className: 'mix-list' }, ...parts.map(([k, label, v]) => el('li', {}, el('i', { className: `mix-${k}` }), el('span', { textContent: label }), el('b', { textContent: `${num(v * 100)}%` }))));
  const why = [r.green >= 0.4 && `${num(r.green * 100)}% di dekat taman atau air`, !(r.mix.gang >= 0.01) && !(r.mix.besar >= 0.01) && 'tanpa gang dan jalan besar', r.turns < 3 && 'jarang belok'].filter(Boolean);
  const box = el('div', {}, el('h3', { textContent: 'Kenapa rute ini' }));
  if (why.length) box.append(el('p', { className: 'why', textContent: `${cap(why.join(', '))}.` }));
  box.append(bar, list);
  return box;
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
  if (Math.max(...e) - low < 10) return el('div', {}, el('h3', { textContent: 'Hampir rata' }), el('p', { className: 'why', textContent: `Ketinggiannya ${num(low)} sampai ${num(Math.max(...e))} m.` }));
  const range = Math.max(30, Math.max(...e) - low);
  const d = e.map((v, i) => `L${((i / (e.length - 1)) * 300).toFixed(1)} ${(58 - ((v - low) / range) * 50).toFixed(1)}`).join('');
  return el('div', {}, el('h3', { textContent: `Ketinggian ${num(low)} sampai ${num(Math.max(...e))} m` }), svg('svg', { class: 'climb', viewBox: '0 0 300 64', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('path', { d: `M0 64${d}L300 64Z` })));
}

function shots(photos, title) {
  return [el('h3', { textContent: title }), el('div', { className: 'shots', tabIndex: 0, role: 'group', ariaLabel: title }, ...photos.map((p) => {
    const img = el('img', { src: p.src, alt: p.caption || title, loading: 'lazy', decoding: 'async' });
    const fig = el('figure', {}, img, el('figcaption', {}, ...(p.caption ? [el('b', { textContent: p.caption })] : []), ...credit(p)));
    img.addEventListener('load', () => img.classList.add('in'));
    if (img.complete && img.naturalWidth) img.classList.add('in');
    img.addEventListener('error', () => fig.remove());
    return fig;
  }))];
}

function photoStrip(r) {
  const box = el('div', { className: 'photo-strip' });
  const fill = () => {
    if (r.photos?.length) box.replaceChildren(...shots(r.photos, 'Foto di dekat rute'));
    else box.replaceChildren(el('h3', { textContent: 'Foto di dekat rute' }), el('p', { className: 'note', textContent: r.photos ? 'Belum ada foto bebas pakai yang cocok di sekitar rute ini.' : 'Mencari foto.' }));
  };
  fill();
  if (!r.photos) loadPhotos(r).then(() => { if (box.isConnected) fill(); });
  return box;
}

function loadPhotos(r) {
  r.photoJob ??= (async () => {
    // Foto tempat populer yang dilewati sudah diperiksa manual, jadi didahulukan.
    const own = everySpot.filter((s) => s.photos.length && r.coords.some((c) => distance(c, [s.lon, s.lat]) < 250)).flatMap((s) => s.photos.map((p) => ({ ...p, caption: p.caption || s.name })));
    const extra = await photosAlong(r.coords, r.streets.list.map((s) => s.name).filter((n) => /^(Jalan|Gang|Jl)/.test(n) && n !== 'Jalan setapak'), AbortSignal.timeout(15000)).catch(() => []);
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
    const steps = stepsFor(r.meters, state.activity);
    if (steps) facts.append(fact(`± ${num(steps)}`, 'langkah'));
    if (r.laps?.count > 1) facts.append(fact(`${r.laps.count} ×`, `${num(r.laps.meters)} m`));
    if (known(r.climb) && !r.laps) facts.append(fact(num(r.climb), 'm naik'));
    const head = el('button', { type: 'button', className: 'route-head' }, shapeOf(r.coords), el('span', {}, el('strong', { textContent: titleOf(r) }), facts, ...(r.away ? [el('span', { className: 'away', textContent: `Mulai di sana, ${num(r.away / 1000, 1)} km dari titikmu` })] : [])));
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
      const play = el('button', { type: 'button', className: 'primary play' }, svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: 'M8 5.500v13l10.500-6.500z' })), 'Putar di peta');
      play.addEventListener('click', () => playRoute(r));
      const gpx = el('button', { type: 'button', className: 'secondary', textContent: 'Simpan GPX' });
      gpx.addEventListener('click', () => saveGpx(r));
      // Untuk tempat yang harus didatangi dulu, arah ke sana lebih berguna daripada berkas GPX.
      const way = r.away && link(`https://www.google.com/maps/dir/?api=1&destination=${r.coords[0][1]},${r.coords[0][0]}`, 'Petunjuk arah');
      if (way) way.className = 'secondary';
      const second = way || gpx;
      const body = el('div', { className: 'route-body' }, el('div', { className: 'actions' }, play, second), mixBar(r), streetList(r), photoStrip(r));
      if (r.elevation) body.append(climbChart(r));
      body.append(el('p', { className: 'note', textContent: `Waktu dihitung dengan kecepatan ${kmh} km/jam${stepsFor(1000, state.activity) ? ', langkah untuk tinggi badan sekitar 165 cm' : ''}.${r.repeat >= 0.01 ? ` ${num(r.repeat * 100)}% jarak melewati jalan yang sama dua kali.` : ''}` }));
      li.append(body);
    }
    return li;
  }));
  $('route-note').hidden = !state.routes.length;
  foldPlan();
  drawRoute();
}

// Setelah rutenya ada, formulirnya menyusut jadi satu baris supaya hasilnya langsung terlihat di bawah peta.
let planOpen = false;
function foldPlan() {
  const busy = !$('busy').hidden;
  const has = state.routes.length > 0;
  const open = !busy && (!has || planOpen);
  $('planner').hidden = !open;
  $('plan-open').hidden = busy || open;
  $('again').hidden = busy || open;
  $('where').hidden = !open;
  $('plan-text').textContent = `${ACTIVITIES[state.activity].label} ${taken ? 'di' : `${state.km} km dari`} ${placeLabel()}`;
}
$('plan-open').addEventListener('click', () => {
  planOpen = true;
  foldPlan();
  unfold($('planner'));
  $('planner').querySelector('input:checked')?.focus({ preventScroll: true });
});
$('again').addEventListener('click', () => findRoutes());

// Selama rute dicari, orangnya berlari di panel ini dan tahapnya ditulis.
let busyPerson = null;
const STEPS = { muat: ['Membaca peta di sekitarmu', 0.18], nilai: ['Menilai jalur yang enak', 0.45], susun: ['Menyusun putarannya', 0.72], naik: ['Menghitung tanjakan', 0.92] };
function tellBusy(step) {
  const [text, part] = STEPS[step];
  swap($('busy-text'), text);
  $('busy-bar').style.transform = `scaleX(${part})`;
}
function setBusy(on) {
  $('busy').hidden = !on;
  foldPlan();
  if (!on) return;
  $('busy-bar').style.transform = 'scaleX(0)';
  if (!busyPerson) {
    const [canvas, room] = [el('canvas'), el('div', { className: 'busy-room' })];
    canvas.setAttribute('aria-hidden', 'true');
    $('busy').prepend(canvas, room);
    busyPerson = createPerson(canvas, room);
    busyPerson?.calm(calmMotion);
    if (weather) busyPerson?.light(...weather);
  }
  busyPerson?.set(state.activity);
}

async function addClimb(r) {
  const step = Math.max(1, Math.ceil(r.coords.length / 90));
  const pts = r.coords.filter((_, i) => i % step === 0);
  const { elevation } = await getJson(`https://api.open-meteo.com/v1/elevation?latitude=${pts.map((p) => p[1].toFixed(4))}&longitude=${pts.map((p) => p[0].toFixed(4))}`);
  r.elevation = elevation;
  r.climb = climbOf(elevation);
}

let worker = null;
let askId = 0;
function plan(ask, signal, tell) {
  worker ??= new Worker(new URL('./planner-worker.js', import.meta.url), { type: 'module' });
  const id = ++askId;
  return new Promise((done, fail) => {
    const stop = () => { worker?.removeEventListener('message', hear); worker?.removeEventListener('error', broken); };
    const hear = ({ data }) => { if (data.id !== id) return; if (data.step) { tell?.(data.step); return; } stop(); if (data.plan) done(data.plan); else fail(new Error(data.error)); };
    const broken = () => { stop(); worker?.terminate(); worker = null; fail(new Error('Perhitungan rute terhenti')); };
    worker.addEventListener('message', hear);
    worker.addEventListener('error', broken);
    signal.addEventListener('abort', () => { stop(); fail(signal.reason); }, { once: true });
    worker.postMessage({ id, ask });
  });
}

// Putaran yang sudah ditampilkan tidak didahulukan lagi saat orang meminta rute lain.
let offered = { key: '', names: [] };
async function findRoutes() {
  clearRoutes();
  const job = routeJob = new AbortController();
  const { profile, verb } = ACTIVITIES[state.activity];
  const target = state.km * 1000;
  const key = [state.place.lat, state.place.lon, state.activity, state.km].join();
  if (offered.key !== key) offered = { key, names: [] };
  setBusy(true);
  tellBusy('muat');
  let found = null;
  let failure = null;
  try {
    if (!navigator.onLine) throw new Error('offline');
    const spots = state.spots.map(({ name, lat, lon, score, meters, kind, loop }) => ({ name, lat, lon, score, meters, kind, loop }));
    found = await plan({ start: [state.place.lon, state.place.lat], target, foot: profile === 'foot', spots, seen: offered.names, turn: Math.random() * 360 }, job.signal, tellBusy);
  } catch (err) {
    failure = err;
  }
  if (job.signal.aborted) return;
  const routes = found?.routes ?? [];
  for (const r of routes) r.streets = streetsOf(r);
  if (routes.length) tellBusy('naik');
  await Promise.all(routes.map((r) => addClimb(r).catch(() => {})));
  if (job.signal.aborted) return;
  setBusy(false);
  offered.names.push(...routes.map((r) => r.title).filter(Boolean));
  if (routes.length && found.poor) $('route-status').textContent = `Jalan di sekitar titik ini kurang cocok untuk ${verb}. Ini yang paling mendingan. Coba juga mulai dari taman atau lapangan di tab Tempat.`;
  else if (routes.length) $('route-status').textContent = `${routes.length > 1 ? `${routes.length} pilihan, yang paling enak di atas.` : 'Ada satu rute yang cocok.'}`;
  else if (found) $('route-status').textContent = `Tidak ada jalur yang layak sepanjang ${state.km} km dari titik ini. Ganti jarak, atau mulai dari taman di tab Tempat.`;
  else $('route-status').textContent = `${/^Tidak ada/.test(failure?.message) ? failure.message : 'Data jalan tidak bisa dimuat'}. Coba lagi atau geser titik awal.`;
  state.routes = routes;
  $('routes').classList.remove('still');
  renderRoutes();
  if (routes.length && current === 'rute') scrollTo({ top: 0, behavior: calmMotion() ? 'instant' : 'smooth' });
}

$('make').addEventListener('click', () => findRoutes());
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
  person?.set(k);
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
$('more').addEventListener('click', () => $('hours-title').scrollIntoView({ behavior: calmMotion() ? 'auto' : 'smooth' }));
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
addEventListener('scroll', () => bar.classList.toggle('mid', scrollY > 6), { passive: true });
function watchTitle() {
  // Di halaman depan bilahnya selalu memuat nama aplikasi, latarnya muncul setelah jawabannya lewat.
  const h1 = current === 'jam' ? $('headline') : document.querySelector(`#view-${current} h1`);
  $('bar-title').textContent = current === 'jam' ? 'Rute Sehat' : h1.textContent;
  bar.classList.remove('on');
  titleSeen.disconnect();
  titleSeen.observe(h1);
}
// Bilah status iPhone ikut warna latar.
const scrolled = {};
let leaving = null;
const tint = () => { document.querySelector('meta[name=theme-color]').content = current === 'jam' ? skyTop : dark ? '#000000' : '#f2f2f7'; };
function showView() {
  const next = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'jam';
  if (next === current) return;
  const from = VIEWS.indexOf(current);
  const y = scrollY;
  leaving?.finish();
  const old = current && $(`view-${current}`);
  if (old) scrolled[current] = y;
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== next;
  document.querySelectorAll('.tabs a').forEach((a) => (a.hash === `#${next}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const first = current === null;
  current = next;
  document.documentElement.dataset.view = next;
  if (next !== 'tempat') $(`activity-${next}`).append($('activity'));
  tint();
  watchTitle();
  placeTab(first);
  if (!first) {
    // Tiap halaman kembali ke posisi gulir terakhirnya.
    scrollTo({ top: scrolled[next] ?? 0, behavior: 'instant' });
    if (!calmMotion()) {
      const side = Math.sign(VIEWS.indexOf(next) - from) * 28;
      $(`view-${next}`).animate([{ opacity: 0, transform: `translateX(${side}px)` }, { opacity: 1, transform: 'none' }], { duration: 420, easing: EASE });
      // Halaman lama memudar di tempatnya, bukan hilang mendadak.
      old.hidden = false;
      old.inert = true;
      old.classList.add('leaving');
      old.style.top = `${-y}px`;
      const fade = leaving = old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-side}px)` }], { duration: 240, easing: 'ease-out', fill: 'forwards' });
      fade.onfinish = () => {
        fade.cancel();
        old.classList.remove('leaving');
        old.style.top = '';
        old.inert = false;
        old.hidden = old.id !== `view-${current}`;
        if (leaving === fade) leaving = null;
      };
    }
  }
  if (next !== 'rute') { closeScene(); return; }
  if (map) { map.resize(); drawRoute(); }
  else if (first || calmMotion()) initMap();
  // Menyiapkan peta itu berat, jadi menunggu halamannya selesai bergeser.
  else setTimeout(() => { if (!map && current === 'rute') initMap(); }, 440);
}
addEventListener('hashchange', showView);
// Mengetuk tab yang sedang terbuka membawa kembali ke atas.
document.querySelector('.tabs').addEventListener('click', (e) => {
  if (e.target.closest('a')?.hash !== `#${current}`) return;
  e.preventDefault();
  scrollTo({ top: 0, behavior: calmMotion() ? 'instant' : 'smooth' });
});

renderDistance();
showPlaceName();
followGps();
loadForecast();
loadAir();
loadSpots();
const kept = load('track');
if (kept?.lap && kept.activity === state.activity && kept.place.lat === state.place.lat && kept.place.lon === state.place.lon) showTrack(kept);
showView();

// Versi baru dipasang di belakang layar, lalu dipakai saat orangnya setuju atau app dibuka lagi.
if ('serviceWorker' in navigator) {
  const { serviceWorker: sw } = navigator;
  let ready = Boolean(sw.controller);
  sw.addEventListener('controllerchange', () => { if (ready) location.reload(); ready = true; });
  sw.register('sw.js').then((reg) => {
    const offer = () => {
      if (!reg.waiting || !sw.controller) return;
      // Kalau dibiarkan, versi barunya terpasang sendiri saat app dibuka lagi.
      showToast('Versi baru sudah siap.', 'Muat ulang', () => reg.waiting?.postMessage('pakai'));
    };
    // Versi baru bisa sudah mulai dipasang sebelum baris ini sempat jalan.
    const watch = () => reg.installing?.addEventListener('statechange', offer);
    offer();
    watch();
    reg.addEventListener('updatefound', watch);
    let asked = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || Date.now() - asked < 36e5) return;
      asked = Date.now();
      reg.update().catch(() => {});
    });
  }).catch((e) => console.warn('Mode offline tidak aktif:', e));
}
