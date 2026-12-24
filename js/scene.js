// Layar peta 3D: medan, gedung, arah matahari, dan bayangan gedung per jam.
import { along, distance } from './route.js';
import { createSharpness } from './person.js';
import { skyAt } from './sky.js';
import { shadowPerMeter, sideOf, sunAt, zoneOf } from './sun.js';

const $ = (id) => document.getElementById(id);
const css = (c) => `rgb(${c.map(Math.round).join(',')})`;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const num = (v, d = 0) => v.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });

const STEEP = 1.5; // Tanah dibuat lebih curam supaya tanjakan terbaca.
const AREA = 1800; // Sisi area bayangan, meter.
const PIXELS = 1024;
const LATE = 'Peta 3D belum bisa dimuat. Periksa koneksi, lalu buka lagi.';
const NO_LABEL = /^(poi_|highway-shield|road_shield|road_one_way|airport|highway-name-path|label_other|waterway_line)/;

export const GESTURES = {
  'CooperativeGesturesHandler.WindowsHelpText': 'Tahan Ctrl sambil scroll untuk zoom peta',
  'CooperativeGesturesHandler.MacHelpText': 'Tahan ⌘ sambil scroll untuk zoom peta',
  'CooperativeGesturesHandler.MobileHelpText': 'Pakai dua jari untuk menggeser peta',
};

let scene = null;

function ring({ lat, lon }, radius) {
  return Array.from({ length: 25 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    return [lon + (Math.cos(a) * radius) / (111320 * Math.cos((lat * Math.PI) / 180)), lat + (Math.sin(a) * radius) / 111320];
  });
}

// Titik di meter ke-m pada rute, dengan nama jalan dan ketinggiannya.
function walker(r) {
  const at = along(r.coords);
  const total = at.at(-1);
  const step = Math.max(1, Math.ceil(r.coords.length / 90));
  const heights = r.elevation?.map((v, i) => [at[i * step], v]).filter(([m]) => m !== undefined);
  const heightAt = (m) => {
    if (!heights?.length) return null;
    const i = heights.findIndex(([d]) => d >= m);
    if (i <= 0) return heights[i === 0 ? 0 : heights.length - 1][1];
    const [[a, x], [b, y]] = [heights[i - 1], heights[i]];
    return x + ((y - x) * (m - a)) / (b - a || 1);
  };
  return {
    total,
    heights,
    spot(m) {
      let i = at.findIndex((d) => d >= m);
      if (i < 1) i = m <= 0 ? 1 : at.length - 1;
      const f = clamp((m - at[i - 1]) / (at[i] - at[i - 1] || 1), 0, 1);
      const height = heightAt(m);
      const rise = height === null ? 0 : heightAt(Math.min(total, m + 90)) - heightAt(Math.max(0, m - 90));
      return { c: mix(r.coords[i - 1], r.coords[i], f), name: r.names[i - 1], height, slope: rise > 4 ? 'menanjak' : rise < -4 ? 'menurun' : 'datar' };
    },
  };
}

// Bayangan digambar ke kanvas lalu ditempel ke medan, jadi yang bertumpuk tidak makin gelap.
function shadowPainter(map) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PIXELS;
  const ctx = canvas.getContext('2d');
  let center = null;
  let rings = [];
  const box = () => {
    const [lon, lat] = center;
    const h = AREA / 2 / 111320;
    const w = h / Math.cos((lat * Math.PI) / 180);
    return { w, h, corners: [[lon - w, lat + h], [lon + w, lat + h], [lon + w, lat - h], [lon - w, lat - h]] };
  };
  return {
    canvas,
    corners: (c) => { center = c; return box().corners; },
    collect(c) {
      center = c;
      const { w, h, corners } = box();
      const [lon, lat] = center;
      const scale = [PIXELS / (2 * w), PIXELS / (2 * h)];
      rings = [];
      for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'building' })) {
        const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
        for (const [outer] of polygons) {
          const [x, y] = outer[0];
          if (Math.abs(x - lon) > w || Math.abs(y - lat) > h) continue;
          rings.push({ height: f.properties.render_height || 5, points: outer.map(([a, b]) => [(a - lon + w) * scale[0], (lat + h - b) * scale[1]]) });
        }
      }
      map.getSource('shadow').setCoordinates(corners);
      return rings.length;
    },
    paint(sun) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, PIXELS, PIXELS);
      const per = shadowPerMeter(sun);
      if (per) {
        const k = PIXELS / AREA;
        ctx.fillStyle = '#0a1230';
        for (const { height, points } of rings) {
          const [dx, dy] = [per[0] * height * k, -per[1] * height * k];
          const far = points.map(([x, y]) => [x + dx, y + dy]);
          for (const shape of [points, far, ...points.slice(1).map((p, i) => [points[i], p, far[i + 1], far[i]])]) {
            ctx.beginPath();
            shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.fill();
          }
        }
        const fade = ctx.createRadialGradient(PIXELS / 2, PIXELS / 2, PIXELS * 0.36, PIXELS / 2, PIXELS / 2, PIXELS / 2);
        fade.addColorStop(0, '#000');
        fade.addColorStop(1, 'transparent');
        ctx.globalCompositeOperation = 'destination-in';
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, PIXELS, PIXELS);
      }
      const source = map.getSource('shadow');
      source.play();
      source.pause();
    },
  };
}

const clock = (h) => `${String(Math.floor(h)).padStart(2, '0')}.${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

function start({ title, sub, place, route, hour, inside }) {
  const say = (text) => { $('scene-status').textContent = text; $('scene-status').hidden = !text; };
  const path = route && walker(route);
  const zone = zoneOf(place);
  $('scene-title').textContent = title;
  $('scene-sub').textContent = sub;
  $('scene-time').value = hour;
  $('scene-route').hidden = !path;
  $('scene-range').value = 0;
  $('scene-climb').setAttribute('d', '');
  if (path?.heights?.length) {
    const v = path.heights.map(([, h]) => h);
    const low = Math.min(...v);
    const range = Math.max(30, Math.max(...v) - low);
    $('scene-climb').setAttribute('d', `M0 40${path.heights.map(([m, h]) => `L${((m / path.total) * 300).toFixed(1)} ${(36 - ((h - low) / range) * 32).toFixed(1)}`).join('')}L300 40Z`);
  }
  if (!navigator.onLine) { say(LATE); return null; }
  say('Memuat peta 3D');

  let map;
  try {
    const box = path && route.coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(route.coords[0], route.coords[0]));
    map = new maplibregl.Map({
      container: 'scene-map',
      style: 'https://tiles.openfreemap.org/styles/liberty',
      ...(box ? { bounds: box, fitBoundsOptions: { padding: inside ? { top: 80, bottom: 90, left: 40, right: 40 } : 70, pitch: 60, bearing: -20, maxZoom: 16 } } : { center: [place.lon, place.lat], zoom: 15.8, pitch: 71, bearing: -30 }),
      maxPitch: 78,
      // Di dalam kartu, satu jari tetap menggulir halaman.
      cooperativeGestures: !!inside,
      locale: GESTURES,
      pixelRatio: Math.min(3, devicePixelRatio || 1),
      fadeDuration: 0,
      attributionControl: false,
      canvasContextAttributes: { antialias: true },
    });
  } catch {
    say('Perangkat ini tidak bisa menampilkan peta 3D.');
    return null;
  }
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Medan: <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a>' }), 'top-left');

  let [frame, playing, last, meters, turn, cam, zoom, ready, lit, waiting] = [0, false, 0, 0, null, null, 16, false, 0, 0];
  let shade = null;
  let me = null;
  let shadeAt = null;
  let dim = false;
  let labels = [];

  function light() {
    const h = Number($('scene-time').value);
    const sun = sunAt(place, h, zone);
    const day = clamp((sun.altitude + 6) / 14, 0, 1);
    const low = day * (1 - clamp(sun.altitude / 28, 0, 1));
    $('scene-clock').textContent = `Jam ${clock(h)}`;
    $('scene-sun').textContent = sun.altitude > 0 ? `Matahari di ${sideOf(sun.azimuth)}, ${sun.altitude < 20 ? 'rendah, bayangan panjang' : sun.altitude < 50 ? 'mulai tinggi' : 'tinggi, hampir tanpa bayangan'}` : 'Matahari di bawah cakrawala';
    $('scene-time').setAttribute('aria-valuetext', `${$('scene-clock').textContent}. ${$('scene-sun').textContent}`);
    if (!ready) return;
    const [top, bottom] = skyAt(h);
    const glow = mix(mix(bottom, [214, 226, 232], day * 0.75), [255, 176, 120], low * 0.8);
    map.setSky({ 'sky-color': css(top), 'horizon-color': css(glow), 'fog-color': css(mix(glow, bottom, 0.35)), 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.75 });
    // Malam memakai cahaya bulan rekaan dari samping supaya bentuk gedung tetap terbaca.
    map.setLight({ anchor: 'map', position: [1.5, sun.altitude > 0 ? sun.azimuth : 130, clamp(90 - sun.altitude, 8, 78)], color: css(mix([255, 255, 255], [255, 226, 200], low)), intensity: 0.22 + 0.16 * day });
    map.setPaintProperty('night', 'background-opacity', (1 - day) * 0.66 + low * 0.08);
    map.setPaintProperty('buildings', 'fill-extrusion-color', css(mix([62, 72, 108], mix([244, 241, 235], [252, 232, 212], low), day)));
    map.setPaintProperty('shadow', 'raster-opacity', 0.42 * clamp(sun.altitude / 6, 0, 1));
    // Tulisan dibalik jadi terang begitu petanya gelap.
    if (dim !== day < 0.55) {
      dim = day < 0.55;
      for (const { id, paint } of labels) {
        map.setPaintProperty(id, 'text-color', dim ? '#f3f4f6' : paint?.['text-color'] ?? '#333');
        map.setPaintProperty(id, 'text-halo-color', dim ? '#10182f' : paint?.['text-halo-color'] ?? '#fff');
      }
    }
    shade.paint(sun);
  }
  const soon = () => { cancelAnimationFrame(lit); lit = requestAnimationFrame(light); };

  // Bayangan dihitung ulang saat kamera pindah cukup jauh atau gedung baru termuat.
  function refresh(force) {
    if (!ready) return;
    const c = map.getCenter().toArray();
    if (!force && shadeAt && distance(shadeAt, c) < 260) return;
    if (map.getZoom() < 13.5) return;
    shadeAt = c;
    if (shade.collect(c)) soon();
  }

  // Di rute putaran, kemajuan lebih mudah dibaca sebagai putaran ke berapa.
  function lapAt(m) {
    const { count, meters: lap } = route.laps ?? {};
    if (!(count > 1)) return '';
    const lead = Math.max(0, (path.total - count * lap) / 2);
    return `${route.back ? 'Bolak-balik ke-' : 'Putaran '}${clamp(Math.floor((m - lead) / lap) + 1, 1, count)} dari ${count}`;
  }

  function show(m) {
    const here = path.spot(m);
    me.setLngLat(here.c);
    $('scene-title').textContent = `${num(m / 1000, 2)} km`;
    $('scene-sub').textContent = [lapAt(m), here.name || 'Jalan tanpa nama di peta', here.height !== null && `${num(here.height)} m, ${here.slope}`].filter(Boolean).join(' · ');
    $('scene-range').value = Math.round((m / path.total) * 1000);
    $('scene-range').setAttribute('aria-valuetext', `${$('scene-title').textContent}, ${$('scene-sub').textContent}`);
    $('scene-mark').setAttribute('x1', (m / path.total) * 300);
    $('scene-mark').setAttribute('x2', (m / path.total) * 300);
    return here;
  }

  function aim(here, dt) {
    const [bx, by] = path.spot(Math.min(path.total, meters + 130)).c;
    const [ax, ay] = here.c;
    const want = (Math.atan2((bx - ax) * Math.cos((ay * Math.PI) / 180), by - ay) * 180) / Math.PI;
    if (turn === null) turn = map.getBearing();
    if (meters < path.total - 20) turn += ((((want - turn) % 360) + 540) % 360 - 180) * (1 - Math.exp(-dt / 900));
    const from = cam ?? map.getCenter().toArray();
    cam = mix(from, here.c, 1 - Math.exp(-dt / 320));
    zoom += (16.4 - zoom) * (1 - Math.exp(-dt / 600));
    map.jumpTo({ center: cam, zoom, pitch: map.getPitch() + (60 - map.getPitch()) * (1 - Math.exp(-dt / 600)), bearing: turn });
  }

  // Peta digambar serapat layarnya, dan mengalah kalau perangkatnya tersendat.
  const sharp = createSharpness();
  let [slow, counted] = [0, -30];
  function pace(gap) {
    if (!(gap > 0 && gap < 160) || ++counted <= 0) return;
    slow += gap;
    if (counted < 45) return;
    const before = sharp.value;
    sharp.feed(slow / 45);
    [slow, counted] = [0, -12];
    if (sharp.value !== before) map.setPixelRatio(Math.min(3, devicePixelRatio || 1) * sharp.value);
  }

  function tick(now) {
    pace(now - last);
    const dt = Math.min(60, now - (last || now));
    last = now;
    if (path) {
      meters = Math.min(path.total, meters + (path.total / clamp(14000 + path.total * 4, 22000, 60000)) * dt);
      aim(show(meters), dt);
      refresh();
      if (meters >= path.total) { play(false); return; }
    } else map.jumpTo({ bearing: map.getBearing() + dt * 0.007 });
    frame = requestAnimationFrame(tick);
  }

  function play(on) {
    cancelAnimationFrame(frame);
    playing = on && ready;
    $('scene-play').textContent = playing ? 'Jeda' : path ? (meters >= path.total ? 'Ulangi' : 'Putar rute') : 'Putar kamera';
    if (!playing) return;
    if (path && meters >= path.total) meters = 0;
    [last, cam, turn, zoom] = [0, null, null, map.getZoom()];
    frame = requestAnimationFrame(tick);
  }

  map.on('load', () => {
    // Semua lapisan datar harus berurutan di bawah gedung. Kalau terpotong, medan digambar dua kali.
    const layers = map.getStyle().layers;
    const first = layers[layers.findLastIndex((l) => l.type !== 'symbol') + 1].id;
    for (const { id } of map.getStyle().layers) if (NO_LABEL.test(id) || id === 'building-3d' || id === 'building') map.setLayoutProperty(id, 'visibility', 'none');
    // Zoom 11 cukup: data yang lebih rapat ikut merekam atap dan pohon sebagai bukit.
    map.addSource('dem', { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: 256, maxzoom: 11 });
    map.addSource('relief', { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: 256, maxzoom: 11 });
    map.setTerrain({ source: 'dem', exaggeration: STEEP });
    map.addLayer({ id: 'relief', type: 'hillshade', source: 'relief', paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#3b4a63' } }, first);
    shade = shadowPainter(map);
    map.addSource('shadow', { type: 'canvas', canvas: shade.canvas, coordinates: shade.corners([place.lon, place.lat]), animate: false });
    map.addLayer({ id: 'shadow', type: 'raster', source: 'shadow', paint: { 'raster-opacity': 0, 'raster-fade-duration': 0 } }, first);
    map.addLayer({ id: 'night', type: 'background', paint: { 'background-color': '#0a1230', 'background-opacity': 0 } }, first);
    if (path) {
      map.addSource('route', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.coords } } });
      const layout = { 'line-cap': 'round', 'line-join': 'round' };
      map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout, paint: { 'line-color': '#fff', 'line-width': 13 } }, first);
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout, paint: { 'line-color': '#0b7a5e', 'line-width': 8 } }, first);
    }
    map.addLayer({ id: 'buildings', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 13.5, filter: ['!', ['has', 'hide_3d']], paint: { 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-color': '#eee9e0', 'fill-extrusion-opacity': 0.94, 'fill-extrusion-vertical-gradient': true } }, first);
    // Tiang cahaya menandai titik awal atau tempatnya.
    labels = map.getStyle().layers.filter((l) => l.type === 'symbol' && !NO_LABEL.test(l.id));
    map.addSource('beam', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring(place, 5)] } } });
    map.addLayer({ id: 'beam', type: 'fill-extrusion', source: 'beam', paint: { 'fill-extrusion-height': 90, 'fill-extrusion-color': '#ffc94d', 'fill-extrusion-opacity': 0.6 } });
    ready = true;
    $('scene-play').disabled = false;
    if (path) {
      // Penanda biasa, bukan layer peta: mengubah layer tiap gerakan membuat medan digambar ulang.
      const dot = document.createElement('div');
      dot.className = 'scene-dot';
      me = new maplibregl.Marker({ element: dot, opacityWhenCovered: '1' }).setLngLat(route.coords[0]).addTo(map);
    }
    light();
    refresh(true);
    say('');
    $('scene-body').classList.add('ready');
    document.querySelector('#scene-map .maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    map.once('idle', () => { refresh(true); if ((!path || inside) && !calmMotion() && scene?.map === map) play(true); });
  });
  map.on('sourcedata', (e) => {
    if (e.sourceId !== 'openmaptiles' || !e.tile || !ready) return;
    clearTimeout(waiting);
    waiting = setTimeout(() => refresh(true), 500);
  });
  map.on('moveend', () => refresh());
  map.on('error', (e) => { if (!ready) { console.warn('Peta 3D:', e.error); say(LATE); } });
  const late = setTimeout(() => { if (!ready) say(LATE); }, 20000);
  for (const type of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart']) map.on(type, (e) => { if (playing && e.originalEvent) play(false); });
  light();
  return {
    map,
    light: soon,
    toggle: () => play(!playing),
    seek(v) { play(false); if (!ready) return; meters = (v / 1000) * path.total; cam = null; map.easeTo({ center: show(meters).c, zoom: Math.max(15.5, map.getZoom()), duration: calmMotion() ? 0 : 250 }); $('scene-play').textContent = 'Putar rute'; },
    stop() { cancelAnimationFrame(frame); cancelAnimationFrame(lit); clearTimeout(waiting); clearTimeout(late); map.remove(); },
  };
}

// Pustaka peta dimuat terpisah, jadi bisa saja belum siap saat layar ini dibuka.
export const library = () => new Promise((done, fail) => {
  const lib = $('maplib');
  if (window.maplibregl) done();
  else if (lib.dataset.failed) fail();
  else { lib.addEventListener('load', done, { once: true }); lib.addEventListener('error', fail, { once: true }); }
});

// Tanpa host, peta 3D memenuhi layar. Dengan host, ia bermain di dalam kartu peta itu.
let host = null;
let opener = null;
const isOpen = () => !!host || $('scene').open;

export async function openScene(what, card = null) {
  closeScene();
  opener = document.activeElement;
  const body = $('scene-body');
  $('scene-play').disabled = true;
  $('scene-play').textContent = what.route ? 'Putar rute' : 'Putar kamera';
  $('scene-status').hidden = false;
  $('scene-status').textContent = 'Memuat peta 3D';
  body.classList.remove('ready');
  body.classList.toggle('with-route', !!what.route);
  if (card) {
    host = card;
    host.append(body);
    host.classList.add('live');
    host.scrollIntoView({ block: 'center', behavior: calmMotion() ? 'auto' : 'smooth' });
    $('scene-close').focus({ preventScroll: true });
  } else $('scene').showModal();
  try {
    await library();
    if (isOpen() && host === card) scene = start({ ...what, inside: !!card });
  } catch {
    $('scene-status').textContent = LATE;
  }
}

function end() {
  scene?.stop();
  scene = null;
  if (!host) return;
  host.classList.remove('live');
  host = null;
  $('scene').append($('scene-body'));
}
export function closeScene() {
  if ($('scene').open) { $('scene').close(); end(); return; }
  if (!host) return;
  const back = $('scene-body').contains(document.activeElement);
  end();
  if (back && opener?.isConnected) opener.focus({ preventScroll: true });
}

$('scene-close').addEventListener('click', closeScene);
$('scene').addEventListener('close', () => { if (!isOpen()) end(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && host) closeScene(); });
$('scene-play').addEventListener('click', () => scene?.toggle());
$('scene-time').addEventListener('input', () => scene?.light());
$('scene-range').addEventListener('input', (e) => scene?.seek(Number(e.target.value)));
