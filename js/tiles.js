// Membaca ubin peta vektor (MVT) OpenFreeMap tanpa pustaka tambahan.
const LAYERS = new Set(['transportation', 'transportation_name', 'water', 'park', 'landuse', 'landcover', 'building', 'poi']);
const text = new TextDecoder();

function reader(buf, pos = 0, end = buf.length) {
  const r = {
    more: () => pos < end,
    int() {
      let v = 0;
      let mul = 1;
      for (;;) {
        const b = buf[pos++];
        v += (b & 127) * mul;
        if (b < 128) return v;
        mul *= 128;
      }
    },
    bytes() { const n = r.int(); pos += n; return [pos - n, pos]; },
    sub() { const [a, b] = r.bytes(); return reader(buf, a, b); },
    string() { const [a, b] = r.bytes(); return text.decode(buf.subarray(a, b)); },
    float() { pos += 4; return new DataView(buf.buffer, buf.byteOffset + pos - 4, 4).getFloat32(0, true); },
    double() { pos += 8; return new DataView(buf.buffer, buf.byteOffset + pos - 8, 8).getFloat64(0, true); },
    skip(wire) { if (wire === 0) r.int(); else if (wire === 1) pos += 8; else if (wire === 2) r.bytes(); else pos += 4; },
    each(fn) { while (r.more()) { const k = r.int(); if (!fn(k >> 3)) r.skip(k & 7); } },
  };
  return r;
}

const zig = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);

function readValue(r) {
  let v = null;
  r.each((f) => {
    if (f === 1) v = r.string(); else if (f === 2) v = r.float(); else if (f === 3) v = r.double();
    else if (f === 4 || f === 5) v = r.int(); else if (f === 6) v = zig(r.int()); else if (f === 7) v = !!r.int();
    else return false;
    return true;
  });
  return v;
}

function readFeature(r, keys, values) {
  const props = {};
  let type = 0;
  const parts = [];
  r.each((f) => {
    if (f === 2) { const t = r.sub(); while (t.more()) { const k = keys[t.int()]; props[k] = values[t.int()]; } return true; }
    if (f === 3) { type = r.int(); return true; }
    if (f !== 4) return false;
    const g = r.sub();
    let [x, y] = [0, 0];
    while (g.more()) {
      const c = g.int();
      if ((c & 7) === 7) { const p = parts.at(-1); p.push(p[0]); continue; }
      if ((c & 7) === 1 && type !== 1) parts.push([]);
      if (type === 1 && !parts.length) parts.push([]);
      for (let n = c >> 3; n > 0; n--) { x += zig(g.int()); y += zig(g.int()); parts.at(-1).push([x, y]); }
    }
    return true;
  });
  return { type, props, parts };
}

// { lapisan: { extent, features: [{ type, props, parts }] } }. type 1 titik, 2 garis, 3 bidang.
export function readTile(buf, skip = []) {
  const out = {};
  const top = reader(buf);
  top.each((f) => {
    if (f !== 3) return false;
    const r = top.sub();
    let [name, extent] = ['', 4096];
    const [keys, values, features] = [[], [], []];
    r.each((k) => {
      if (k === 1) name = r.string(); else if (k === 2) features.push(r.sub()); else if (k === 3) keys.push(r.string());
      else if (k === 4) values.push(readValue(r.sub())); else if (k === 5) extent = r.int();
      else return false;
      return true;
    });
    if (LAYERS.has(name) && !skip.includes(name)) out[name] = { extent, features: features.map((x) => readFeature(x, keys, values)) };
    return true;
  });
  return out;
}

// Posisi [lon, lat] dalam satuan ubin pada zoom z, dan kebalikannya.
export const tileOf = ([lon, lat], z) => {
  const n = 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
};
export const placeOf = ([x, y], z) => {
  const n = 2 ** z;
  return [(x / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI];
};

let template = null;
const kept = new Map();
async function get(url, signal) {
  const limit = AbortSignal.timeout(15000);
  const res = await fetch(url, { signal: signal && AbortSignal.any ? AbortSignal.any([signal, limit]) : limit });
  if (!res.ok) throw new Error(`Data jalan menjawab ${res.status}`);
  return res;
}

// Semua ubin yang menyentuh lingkaran di sekitar titik awal.
export async function loadTiles([lon, lat], radius, z, signal, skip = []) {
  template ??= get('https://tiles.openfreemap.org/planet', signal).then((r) => r.json()).then((j) => j.tiles[0]).catch((e) => { template = null; throw e; });
  const url = await template;
  const [x, y] = tileOf([lon, lat], z);
  const reach = radius / ((40075016 * Math.cos((lat * Math.PI) / 180)) / 2 ** z);
  const jobs = [];
  for (let i = Math.floor(x - reach); i <= Math.floor(x + reach); i++) {
    for (let j = Math.floor(y - reach); j <= Math.floor(y + reach); j++) {
      const key = `${z}/${i}/${j}/${skip}`;
      if (!kept.has(key)) {
        const from = url.replace('{z}', z).replace('{x}', i).replace('{y}', j);
        const load = () => get(from, signal).then((r) => r.arrayBuffer());
        // Sinyal di luar ruangan sering putus sebentar, jadi dicoba sekali lagi.
        const job = load().catch(() => load()).then((b) => readTile(new Uint8Array(b), skip));
        job.catch(() => kept.delete(key));
        kept.set(key, job);
        if (kept.size > 80) kept.delete(kept.keys().next().value);
      }
      jobs.push(kept.get(key).then((layers) => ({ x: i, y: j, layers })));
    }
  }
  return Promise.all(jobs);
}
