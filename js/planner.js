// Perencana rute olahraga. Peta jalan dibaca sebagai jaringan, tiap ruas dinilai seberapa enak
// dipakai lari, lalu dicari putaran di tandon, taman, dan lintasan, atau rute memutar lewat jalan yang layak.
import { loadTiles, placeOf, tileOf } from './tiles.js';

const UNIT = 4096;
const GANG = /(^|\s)(gang|gg\.?|lorong|lrg\.?)(\s|$)/i;
const LABEL = { track: 'Lintasan lari', cycleway: 'Jalur sepeda', footway: 'Jalur pejalan kaki', pedestrian: 'Jalur pejalan kaki', path: 'Jalan setapak', steps: 'Tangga' };

// Nilai ruas: 1 biasa, makin kecil makin enak. null berarti tidak boleh dilewati.
export function rate(p, name, foot) {
  if (p.access === 'no' || p.access === 'private' || (foot && p.foot === 'no') || (!foot && p.bicycle === 'no')) return null;
  const { class: c, subclass: sub, service } = p;
  if (/construction|motorway|trunk_link|rail|ferry|transit|aerialway|bridge|pier/.test(c)) return c === 'pier' && foot ? { kind: 'jalur', value: 1 } : null;
  if (c === 'path') {
    if (sub === 'steps') return foot ? { kind: 'jalur', value: 4 } : null;
    if (sub === 'cycleway') return { kind: 'jalur', value: foot ? 0.75 : 0.65 };
    if (sub === 'path') return foot ? { kind: 'jalur', value: p.surface === 'paved' ? 0.85 : 1.15 } : { kind: 'jalur', value: 3.5 };
    if (foot) return { kind: 'jalur', value: 0.7 };
    return p.bicycle === 'yes' ? { kind: 'jalur', value: 1 } : null;
  }
  if (GANG.test(name) || service === 'alley') return { kind: 'gang', value: foot ? 3 : 4 };
  if (c === 'minor') return { kind: 'lingkungan', value: name ? 1.05 : 1.25 };
  if (c === 'tertiary') return { kind: 'sedang', value: foot ? 1.15 : 0.95 };
  if (c === 'secondary') return { kind: 'besar', value: foot ? 1.6 : 1.1 };
  if (c === 'primary') return { kind: 'besar', value: foot ? 2 : 1.6 };
  if (c === 'trunk') return { kind: 'besar', value: 4 };
  if (c === 'track') return { kind: 'lain', value: 2 };
  if (c === 'service') return { kind: 'lain', value: service ? 4 : 1.7 };
  return null;
}

const areaOf = (ring) => Math.abs(ring.reduce((s, [x, y], i) => { const [a, b] = ring[(i + 1) % ring.length]; return s + x * b - a * y; }, 0)) / 2;
const middle = (ring) => { const n = ring.length; return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n]; };
function inside([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[a, b], [c, d]] = [ring[i], ring[j]];
    if ((b > y) !== (d > y) && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
  }
  return hit;
}
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const boxOf = (ring) => ring.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);

// Kisi untuk mencari titik terdekat dengan cepat.
function gridOf(size) {
  const cells = new Map();
  const key = (i, j) => i * 100003 + j;
  return {
    add(p, v) { const k = key(Math.floor(p[0] / size), Math.floor(p[1] / size)); const c = cells.get(k); if (c) c.push([p, v]); else cells.set(k, [[p, v]]); },
    near(p, r, fn) {
      for (let i = Math.floor((p[0] - r) / size); i <= Math.floor((p[0] + r) / size); i++) {
        for (let j = Math.floor((p[1] - r) / size); j <= Math.floor((p[1] + r) / size); j++) for (const [q, v] of cells.get(key(i, j)) ?? []) { const d = gap(p, q); if (d <= r) fn(v, d); }
      }
    },
  };
}

// Ubin menjadi jaringan: simpang dan ruas, dalam meter dari titik awal.
export function buildGraph(tiles, center, z, foot) {
  const [ox, oy] = tileOf(center, z);
  const scale = (40075016 * Math.cos((center[1] * Math.PI) / 180)) / 2 ** z;
  const place = ([x, y]) => placeOf([ox + x / scale, oy + y / scale], z).map((v) => Math.round(v * 1e6) / 1e6);
  const local = (c) => { const [x, y] = tileOf(c, z); return [(x - ox) * scale, (y - oy) * scale]; };
  const ids = new Map();
  const at = [];
  const links = [];
  const segments = [];
  const raw = [];
  const rims = new Map();
  const node = (gx, gy) => {
    const k = gx * 134217728 + gy;
    let id = ids.get(k);
    if (id === undefined) { id = at.length; ids.set(k, id); at.push([(gx / UNIT - ox) * scale, (gy / UNIT - oy) * scale]); links.push([]); }
    return id;
  };
  const join = (a, b, info) => {
    if (a === b) return;
    const s = { a, b, len: gap(at[a], at[b]), ...info };
    links[a].push(segments.length);
    links[b].push(segments.length);
    segments.push(s);
  };

  const areas = [];
  const walls = gridOf(20);
  const labels = [];
  for (const { x, y, layers } of tiles) {
    const real = ([px, py]) => [(x + px / UNIT - ox) * scale, (y + py / UNIT - oy) * scale];
    const whole = (ring) => ring.every(([a, b]) => a >= 0 && b >= 0 && a <= UNIT && b <= UNIT);
    const shape = (kind, f) => { const raw = f.parts[0]; if (raw?.length > 3) { const ring = raw.map(real); areas.push({ kind, ring, box: boxOf(ring), area: areaOf(ring), whole: whole(raw) }); } };
    for (const f of layers.water?.features ?? []) if (/pond|lake|reservoir|basin|^water/.test(f.props.class)) shape('air', f); else if (/ocean|river/.test(f.props.class)) shape('tepi', f);
    for (const f of layers.landuse?.features ?? []) {
      const c = f.props.class;
      if (/^(track|stadium|pitch)$/.test(c)) shape(c === 'track' ? 'lintasan' : 'lapangan', f);
      else if (/^(military|industrial|quarry|railway|cemetery)$/.test(c)) shape('hindari', f);
    }
    for (const f of layers.landcover?.features ?? []) if (/park|garden|recreation|forest|wood|golf/.test(`${f.props.subclass}`)) shape(/golf/.test(f.props.subclass) ? 'hindari' : 'taman', f);
    for (const f of layers.park?.features ?? []) if (f.type === 3) shape('taman', f);
    for (const f of layers.building?.features ?? []) for (const ring of f.parts) for (const p of ring) walls.add(real(p), 0);
    for (const f of layers.poi?.features ?? []) if (/^(park|stadium)$/.test(f.props.class) && f.props.name) labels.push({ name: f.props.name, at: real(f.parts[0][0]) });

    const names = new Map();
    const keyOf = (p, q) => (p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]) ? `${p},${q}` : `${q},${p}`);
    for (const f of layers.transportation_name?.features ?? []) for (const line of f.parts) line.forEach((p, i) => { if (i && f.props.name) names.set(keyOf(line[i - 1], p), f.props.name); });

    // Garis di tepi ubin ikut tergambar di ubin sebelah, jadi dipotong tepat di batasnya.
    const cut = (p, q) => {
      let [t0, t1] = [0, 1];
      const d = [q[0] - p[0], q[1] - p[1]];
      for (const k of [0, 1]) {
        if (!d[k]) { if (p[k] < 0 || p[k] > UNIT) return null; continue; }
        const [u, v] = [(0 - p[k]) / d[k], (UNIT - p[k]) / d[k]];
        t0 = Math.max(t0, Math.min(u, v));
        t1 = Math.min(t1, Math.max(u, v));
      }
      if (t0 >= t1) return null;
      const spot = (t) => [Math.round(p[0] + d[0] * t), Math.round(p[1] + d[1] * t)];
      return [t0 ? spot(t0) : p, t1 < 1 ? spot(t1) : q];
    };
    const rim = ([px, py]) => {
      const id = node(x * UNIT + px, y * UNIT + py);
      if (px === 0 || px === UNIT) { const k = `x${x + px / UNIT}`; if (!rims.has(k)) rims.set(k, new Map()); rims.get(k).set(y * UNIT + py, id); }
      if (py === 0 || py === UNIT) { const k = `y${y + py / UNIT}`; if (!rims.has(k)) rims.set(k, new Map()); rims.get(k).set(x * UNIT + px, id); }
      return id;
    };
    for (const f of layers.transportation?.features ?? []) {
      if (f.type !== 2) continue;
      for (const line of f.parts) {
        for (let i = 1; i < line.length; i++) {
          const name = names.get(keyOf(line[i - 1], line[i])) ?? '';
          const r = rate(f.props, name, foot);
          // Untuk sepeda, gang, parkiran, dan jalan setapak hanya memperberat hitungan.
          if (r && !foot && r.value >= 1.7 && r.kind !== 'besar') continue;
          // Jauh dari titik awal, jalan tanpa nama jarang jadi rute sepeda yang enak.
          if (r && !foot && f.props.class === 'minor' && !name && gap(real(line[i]), [0, 0]) > 1500) continue;
          const ends = r && cut(line[i - 1], line[i]);
          if (!ends) continue;
          const one = !foot && f.props.oneway ? f.props.oneway : 0;
          raw.push({ a: rim(ends[0]), b: rim(ends[1]), level: f.props.brunnel ? `${f.props.brunnel}${f.props.layer ?? 0}` : '', info: { ...r, one, name: name || (r.kind === 'jalur' ? LABEL[f.props.subclass] ?? 'Jalan setapak' : ''), known: !!name } });
        }
      }
    }
  }
  weave(raw, at, (p) => { at.push(p); links.push([]); return at.length - 1; }, join);
  // Dua ubin membulatkan titik potongnya sendiri-sendiri. Yang berjarak satu dua satuan adalah titik yang sama.
  const seam = { kind: 'lain', value: 1, one: 0, name: '', known: false };
  for (const m of rims.values()) {
    const sorted = [...m].sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < sorted.length; i++) if (sorted[i][0] - sorted[i - 1][0] <= 3) join(sorted[i - 1][1], sorted[i][1], seam);
  }

  // Lintasan atletik digambar sebagai bidang, tepinya jadi jalur lari.
  const near = gridOf(30);
  at.forEach((p, i) => { if (links[i].length) near.add(p, i); });
  if (foot) {
    for (const t of areas) {
      if (t.kind !== 'lintasan' || !t.whole) continue;
      const round = t.ring.reduce((s, p, i) => s + (i ? gap(t.ring[i - 1], p) : 0), 0);
      if (round < 180 || round > 900) continue;
      const own = t.ring.slice(0, -1).map((p) => { at.push(p); links.push([]); return at.length - 1; });
      own.forEach((id, i) => join(id, own[(i + 1) % own.length], { kind: 'jalur', value: 0.55, one: 0, name: LABEL.track, known: false }));
      const doors = [];
      for (const id of own) near.near(at[id], 70, (other, d) => doors.push([d, id, other]));
      for (const [, id, other] of doors.sort((a, b) => a[0] - b[0]).slice(0, 3)) join(id, other, { ...seam, value: 1.4 });
    }
  }
  // Potongan jalan yang terpisah disambung ke tetangga terdekatnya. Jalur taman sering digambar
  // tanpa sambungan ke jalan di depannya.
  for (const span of [15, 45]) {
    const root = at.map((_, i) => i);
    const top = (i) => { while (root[i] !== i) { root[i] = root[root[i]]; i = root[i]; } return i; };
    for (const s of segments) root[top(s.a)] = top(s.b);
    const size = new Map();
    at.forEach((_, i) => { if (links[i].length) size.set(top(i), (size.get(top(i)) ?? 0) + 1); });
    const main = [...size].reduce((x, y) => (y[1] > x[1] ? y : x), [-1, 0])[0];
    const bridge = new Map();
    at.forEach((p, i) => {
      const own = links[i].length ? top(i) : main;
      if (own === main || size.get(own) < 3) return;
      near.near(p, span, (other, d) => { if (top(other) !== own && !(bridge.get(own)?.[0] <= d)) bridge.set(own, [d, i, other]); });
    });
    for (const [, i, other] of bridge.values()) join(i, other, { ...seam, value: 1.5 });
  }

  // Suasana: dekat taman atau air lebih enak, terjepit rumah berarti gang, kawasan tertutup dihindari.
  const green = areas.filter((a) => /air|taman|tepi|lapangan|lintasan/.test(a.kind) && a.area > 400);
  const shut = areas.filter((a) => a.kind === 'hindari');
  const touches = (p, a, d) => p[0] > a.box[0] - d && p[1] > a.box[1] - d && p[0] < a.box[2] + d && p[1] < a.box[3] + d && (inside(p, a.ring) || (d && a.ring.some((q, i) => i && nearLine(p, a.ring[i - 1], q) < d)));
  // Bidang dicatat per kotak 200 m supaya tiap ruas hanya memeriksa bidang di dekatnya.
  const plots = new Map();
  const plot = (x, y) => Math.floor(x / 200) * 100003 + Math.floor(y / 200);
  for (const a of green) for (let x = a.box[0] - 35; x < a.box[2] + 235; x += 200) for (let y = a.box[1] - 35; y < a.box[3] + 235; y += 200) { const k = plot(x, y); if (plots.has(k)) plots.get(k).push(a); else plots.set(k, [a]); }
  for (const s of segments) {
    const mid = [(at[s.a][0] + at[s.b][0]) / 2, (at[s.a][1] + at[s.b][1]) / 2];
    if (shut.some((a) => touches(mid, a, 0))) s.value *= 1.8;
    if (s.kind === 'lingkungan' && !s.known) {
      let close = 0;
      walls.near(mid, 5, () => { close++; });
      if (close) { s.kind = 'gang'; s.value = 2.4; }
    }
    if (s.kind !== 'gang' && s.kind !== 'besar' && plots.get(plot(mid[0], mid[1]))?.some((a) => touches(mid, a, 35))) { s.green = true; s.value *= s.kind === 'lain' ? 0.6 : 0.8; }
  }

  // Titik yang hanya menyambung dua ruas sejenis dilebur supaya pencarian cepat.
  const same = (s, t) => s.kind === t.kind && s.value === t.value && s.name === t.name && s.one === t.one && !s.one && !!s.green === !!t.green;
  const keep = at.map((_, i) => links[i].length !== 2 || !same(segments[links[i][0]], segments[links[i][1]]));
  const done = new Uint8Array(segments.length);
  const edges = [];
  const out = at.map(() => []);
  const trace = (from, first) => {
    const line = [from];
    let [here, k, len] = [from, first, 0];
    for (;;) {
      done[k] = 1;
      const s = segments[k];
      len += s.len;
      here = s.a === here ? s.b : s.a;
      line.push(here);
      if (keep[here] || here === from) break;
      k = links[here][0] === k ? links[here][1] : links[here][0];
      if (done[k]) break;
    }
    const { kind, value, name, known, green: g } = segments[first];
    const one = segments[first].one * (segments[first].a === from ? 1 : -1);
    const e = { id: edges.length, a: from, b: here, len, kind, value, name, known, green: !!g, one, line };
    edges.push(e);
    out[from].push(e);
    if (here !== from) out[here].push(e);
  };
  at.forEach((_, i) => { if (keep[i]) for (const k of links[i]) if (!done[k]) trace(i, k); });
  segments.forEach((s, k) => { if (!done[k]) { keep[s.a] = true; trace(s.a, k); } });
  const nodes = at.map((_, i) => i).filter((i) => out[i].length);
  return { at, out, edges, nodes, areas, labels, place, local };
}

// Peta membuang titik di tengah garis lurus, termasuk titik simpangnya. Di sini simpang itu dipasang lagi:
// ujung yang menempel di tengah ruas lain dan dua ruas sebidang yang bersilangan jadi tersambung.
function weave(raw, at, create, join) {
  const size = 80;
  const cells = new Map();
  raw.forEach((s, k) => {
    s.cuts = [];
    const [p, q] = [at[s.a], at[s.b]];
    const n = Math.max(1, Math.ceil(gap(p, q) / (size / 2)));
    const seen = new Set();
    for (let i = 0; i <= n; i++) {
      const [x, y] = [p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n];
      for (const dx of [-1, 1]) for (const dy of [-1, 1]) seen.add(Math.floor((x + dx * 2) / size) * 100003 + Math.floor((y + dy * 2) / size));
    }
    for (const c of seen) { const l = cells.get(c); if (l) l.push(k); else cells.set(c, [k]); }
  });
  const tried = new Set();
  const touch = (s, n) => {
    if (n === s.a || n === s.b) return;
    const [p, q, c] = [at[s.a], at[s.b], at[n]];
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const t = ((c[0] - p[0]) * dx + (c[1] - p[1]) * dy) / (dx * dx + dy * dy || 1);
    if (t > 0 && t < 1 && gap(c, [p[0] + dx * t, p[1] + dy * t]) < 1.3) s.cuts.push([t, n]);
  };
  for (const list of cells.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [s, r] = [raw[list[i]], raw[list[j]]];
        if (s.level !== r.level || s.a === r.a || s.a === r.b || s.b === r.a || s.b === r.b) continue;
        const [p, q, u, v] = [at[s.a], at[s.b], at[r.a], at[r.b]];
        if (Math.max(p[0], q[0]) + 2 < Math.min(u[0], v[0]) || Math.max(u[0], v[0]) + 2 < Math.min(p[0], q[0]) || Math.max(p[1], q[1]) + 2 < Math.min(u[1], v[1]) || Math.max(u[1], v[1]) + 2 < Math.min(p[1], q[1])) continue;
        const pair = list[i] * raw.length + list[j];
        if (tried.has(pair)) continue;
        tried.add(pair);
        const before = s.cuts.length + r.cuts.length;
        touch(s, r.a); touch(s, r.b); touch(r, s.a); touch(r, s.b);
        if (s.cuts.length + r.cuts.length > before) continue;
        const [ax, ay, bx, by] = [q[0] - p[0], q[1] - p[1], v[0] - u[0], v[1] - u[1]];
        const det = ax * by - ay * bx;
        if (!det) continue;
        const t = ((u[0] - p[0]) * by - (u[1] - p[1]) * bx) / det;
        const w = ((u[0] - p[0]) * ay - (u[1] - p[1]) * ax) / det;
        if (t <= 0 || t >= 1 || w <= 0 || w >= 1) continue;
        const n = create([p[0] + ax * t, p[1] + ay * t]);
        s.cuts.push([t, n]);
        r.cuts.push([w, n]);
      }
    }
  }
  for (const s of raw) {
    let here = s.a;
    for (const [, n] of s.cuts.sort((x, y) => x[0] - y[0])) { join(here, n, s.info); here = n; }
    join(here, s.b, s.info);
  }
}

function nearLine(p, a, b) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return gap(p, [a[0] + dx * t, a[1] + dy * t]);
}

const LEAST = 0.44;
const reach = (e, from) => (e.a === from ? (e.one === -1 ? -1 : e.b) : e.one === 1 ? -1 : e.a);

// Dijkstra. odd(e) membagi tiap simpang jadi dua keadaan: sudah atau belum melingkari sasaran.
export function search(g, from, { goal = -1, limit = Infinity, weigh = null, odd = null, skip = -1 } = {}) {
  const wide = odd ? 2 : 1;
  // Pencarian berulang memakai papan yang sama. Hanya kotak yang pernah tersentuh yang dibersihkan.
  const total = g.at.length * 2;
  const shared = goal >= 0;
  if (shared && !g.board) g.board = { best: new Float64Array(total).fill(Infinity), far: new Float64Array(total), back: new Int32Array(total).fill(-1), via: new Int32Array(total).fill(-1), dirty: [] };
  const { best, far, back, via, dirty } = shared ? g.board : { best: new Float64Array(total).fill(Infinity), far: new Float64Array(total), back: new Int32Array(total).fill(-1), via: new Int32Array(total).fill(-1), dirty: [] };
  for (const s of dirty) { best[s] = Infinity; far[s] = 0; back[s] = -1; via[s] = -1; }
  dirty.length = 0;
  dirty.push(from * wide);
  // Arah ke tujuan ikut dihitung (A*), jadi jalan yang menjauh tidak ditelusuri. LEAST adalah nilai ruas terenak.
  const aim = goal >= 0 ? g.at[goal] : null;
  const rest = (n) => (aim ? Math.hypot(g.at[n][0] - aim[0], g.at[n][1] - aim[1]) * LEAST : 0);
  const keys = [rest(from)];
  const heap = [from * wide];
  best[from * wide] = 0;
  while (heap.length) {
    const s = heap[0];
    const top = keys[0];
    const [endKey, end] = [keys.pop(), heap.pop()];
    const size = heap.length;
    if (size) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= size) break;
        if (c + 1 < size && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= endKey) break;
        keys[i] = keys[c];
        heap[i] = heap[c];
        i = c;
      }
      keys[i] = endKey;
      heap[i] = end;
    }
    const n = wide === 2 ? s >> 1 : s;
    const cost = best[s];
    if (top > cost + rest(n) + 1e-6) continue;
    if (s === goal * wide) break;
    for (const e of g.out[n]) {
      if (e.id === skip) continue;
      const to = reach(e, n);
      if (to < 0) continue;
      const c = cost + e.len * e.value * (weigh?.get(e.id) ?? 1);
      const t = to * wide + (wide === 2 ? (s & 1) ^ odd(e) : 0);
      if (c >= best[t]) continue;
      const key = c + rest(to);
      if (key > limit) continue;
      if (best[t] === Infinity) dirty.push(t);
      best[t] = c;
      far[t] = far[s] + e.len;
      back[t] = s;
      via[t] = e.id;
      let i = heap.length;
      heap.push(t);
      keys.push(key);
      while (i && keys[(i - 1) >> 1] > key) { const up = (i - 1) >> 1; keys[i] = keys[up]; heap[i] = heap[up]; i = up; }
      keys[i] = key;
      heap[i] = t;
    }
  }
  return {
    best, far,
    path(to) {
      const steps = [];
      for (let s = to * wide; back[s] >= 0; s = back[s]) steps.push([via[s], Math.floor(back[s] / wide)]);
      return best[to * wide] < Infinity ? steps.reverse() : null;
    },
  };
}

/* ---------- Penilaian ---------- */

// Ringkasan sebuah rangkaian ruas: panjang, mutu rata-rata, komposisi, pengulangan, dan belokan.
export function measure(g, steps) {
  const mix = {};
  const used = new Map();
  let [meters, cost, repeat, green, turns, last] = [0, 0, 0, 0, 0, null];
  for (const [id, from] of steps) {
    const e = g.edges[id];
    meters += e.len;
    cost += e.len * e.value;
    mix[e.kind] = (mix[e.kind] ?? 0) + e.len;
    if (e.green) green += e.len;
    if (used.has(id)) repeat += e.len;
    used.set(id, true);
    const line = e.a === from ? e.line : [...e.line].reverse();
    const angle = (p, q) => Math.atan2(g.at[q][1] - g.at[p][1], g.at[q][0] - g.at[p][0]);
    if (last !== null) { const d = Math.abs(((angle(line[0], line[1]) - last + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); if (d > 0.9) turns++; }
    last = angle(line.at(-2), line.at(-1));
  }
  for (const k in mix) mix[k] /= meters || 1;
  return { meters, quality: meters ? cost / meters : 9, repeat: meters ? repeat / meters : 0, green: meters ? green / meters : 0, mix, turns: (turns / (meters || 1)) * 1000, used };
}

// Makin kecil makin layak. Gang dan jalan besar dihukum dua kali: lewat nilai ruas dan lewat porsinya.
export const costOf = (r) => r.error + r.repeat * 0.9 + (r.quality - 0.7) * 0.8 + (r.mix.gang ?? 0) * 1.6 + (r.mix.besar ?? 0) * 0.5 + Math.max(0, r.turns - 6) * 0.03 + (r.plus ?? 0);

// Maju ke suatu ruas lalu langsung balik lewat ruas yang sama: dibuang.
function trim(steps) {
  const out = [];
  for (const s of steps) if (out.length && out.at(-1)[0] === s[0]) out.pop(); else out.push(s);
  return out;
}

/* ---------- Putaran di satu tempat ---------- */

// Putaran termurah yang benar-benar mengelilingi titik c, dicari dari tiap ruas yang memotong garis ke timur.
function ringsAround(g, c, reachM, maxLap) {
  const odds = new Map();
  const odd = (e) => {
    if (odds.has(e.id)) return odds.get(e.id);
    let n = 0;
    for (let i = 1; i < e.line.length; i++) {
      const [[x, y], [a, b]] = [g.at[e.line[i - 1]], g.at[e.line[i]]];
      if ((y > c[1]) !== (b > c[1]) && x + ((c[1] - y) * (a - x)) / (b - y) > c[0]) n ^= 1;
    }
    odds.set(e.id, n);
    return n;
  };
  const gates = g.edges.filter((e) => {
    if (e.value > 1.3 || e.kind === 'gang') return false;
    // Jarak diukur dari seluruh garisnya: putaran bisa saja hanya punya satu simpang, di sisi mana pun.
    return e.line.some((n) => gap(g.at[n], c) < reachM) && odd(e);
  }).sort((a, b) => a.value - b.value || gap(g.at[a.a], c) - gap(g.at[b.a], c)).slice(0, 14);
  const rings = [];
  for (const e of gates) {
    const [from, to] = e.one === -1 ? [e.a, e.b] : [e.b, e.a];
    if (from === to) { rings.push([[e.id, from]]); continue; }
    const steps = search(g, from, { goal: to, limit: maxLap * 1.3, odd, skip: e.id }).path(to);
    if (steps) rings.push([[e.id, to], ...steps]);
  }
  return rings;
}

const WHAT = { air: 'Putaran kolam', taman: 'Putaran taman', lintasan: 'Lintasan lari', lapangan: 'Putaran lapangan' };

// Semua putaran utuh di sekitar tempat olahraga, kolam, taman, dan lintasan.
function ringsIn(g, tree, { spots, maxLap }) {
  const places = spots.map((s) => ({ ...s, at: g.local([s.lon, s.lat]) }));
  const centers = [
    ...places.filter((s) => gap(s.at, [0, 0]) < 4000).map((s) => ({ c: s.at, size: 220, kind: 'taman' })),
    ...g.areas.filter((a) => /air|taman|lintasan|lapangan/.test(a.kind) && a.area > 1200 && a.area < 1.5e6).map((a) => ({ c: middle(a.ring), size: Math.sqrt(a.area), kind: a.kind, area: a })),
  ].sort((a, b) => gap(a.c, [0, 0]) - gap(b.c, [0, 0])).slice(0, 60);
  const found = [];
  for (const { c, size, kind, area } of centers) {
    for (const ring of ringsAround(g, c, size + 260, maxLap)) {
      const m = measure(g, ring);
      if (m.meters < 200 || m.meters > maxLap || m.repeat > 0.02 || m.quality > 1.12 || (m.mix.gang ?? 0) > 0.04 || (m.mix.besar ?? 0) > 0.35) continue;
      const line = ring.flatMap(([id, from]) => (g.edges[id].a === from ? g.edges[id].line : [...g.edges[id].line].reverse()).slice(1)).map((n) => g.at[n]);
      const covered = area ? area.ring.filter((p) => inside(p, line)).length / area.ring.length : 1;
      if (kind === 'air' && covered < 0.6) continue;
      const own = places.filter((s) => { const d = gap(s.at, middle(line)); return d < 140 || inside(s.at, line) || line.some((p) => gap(p, s.at) < 110); }).sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
      const label = g.labels.filter((l) => inside(l.at, line) || line.some((p) => gap(p, l.at) < 90))[0];
      // Pintu masuk: titik putaran yang paling mudah dicapai dari titik awal.
      const door = ring.reduce((a, [, n]) => (tree.best[n] < tree.best[a] ? n : a), ring[0][1]);
      found.push({ ring, ...m, kind, own, name: own?.name ?? label?.name ?? null, door, away: tree.far[door], reachable: tree.best[door] < Infinity, rank: m.quality + Math.max(0, (420 - m.meters) / 700) + (m.turns > 14 ? 0.1 : 0) - (own ? 0.12 : 0) });
    }
  }
  // Satu tempat cukup diwakili putaran terbaiknya.
  const kept = [];
  for (const f of found.sort((a, b) => a.rank - b.rank)) {
    const twin = kept.some((k) => (f.name && k.name === f.name) || [...f.used.keys()].filter((id) => k.used.has(id)).reduce((s, id) => s + g.edges[id].len, 0) > 0.4 * Math.min(f.meters, k.meters));
    if (!twin) kept.push(f);
  }
  return kept;
}

export function circuits(g, start, tree, { target, spots, maxLap = Math.min(2600, target * 1.1) }) {
  return ringsIn(g, tree, { spots, maxLap }).filter((f) => f.reachable).map((f) => {
    const here = f.away * 2 <= Math.max(500, target * 0.3);
    if (!here && (!f.name || f.away > 5000)) return null;
    const lead = here ? tree.path(f.door) : [];
    const leadM = here ? f.away : 0;
    const n = Math.max(1, Math.round((target - 2 * leadM) / f.meters));
    if (n > 30) return null;
    const turnAt = f.ring.findIndex(([, from]) => from === f.door);
    const ring = [...f.ring.slice(turnAt), ...f.ring.slice(0, turnAt)];
    const home = [...lead].reverse().map(([id, from]) => [id, g.edges[id].a === from ? g.edges[id].b : g.edges[id].a]);
    const steps = [...lead, ...Array.from({ length: n }, () => ring).flat(), ...home];
    const m = measure(g, steps);
    const error = Math.abs(m.meters - target) / target;
    return { ...m, steps, error, repeat: 0, laps: { count: n, meters: f.meters }, title: f.name ?? WHAT[f.kind], spot: f.own ?? null, away: here ? 0 : f.away, plus: (here ? -0.12 : 0.28 + f.away / 12000) + n * 0.006 + Math.max(0, n - 8) * 0.012 };
  }).filter((r) => r && r.error < 0.3);
}

/* ---------- Rute memutar dan bolak-balik ---------- */

function loopOnce(g, from, points) {
  const weigh = new Map();
  const steps = [];
  let here = from;
  for (const p of [...points, from]) {
    if (p === here) continue;
    const leg = search(g, here, { goal: p, weigh }).path(p);
    if (!leg) return null;
    for (const [id] of leg) weigh.set(id, 5);
    steps.push(...leg);
    here = p;
  }
  return trim(steps);
}

async function loops(g, start, tree, { target, turn, spots, pause }) {
  const good = gridOf(150);
  for (const n of g.nodes) if (tree.best[n] < Infinity) { const v = Math.min(...g.out[n].map((e) => e.value)); if (v < 1.3) good.add(g.at[n], [n, v]); }
  const snap = (p, r) => { let best = null; good.near(p, r, ([n, v], d) => { const c = d + v * r * 0.9; if (!best || c < best[1]) best = [n, c]; }); return best?.[0]; };
  const [sx, sy] = g.at[start];
  const found = [];
  const add = (steps, extra) => { const m = measure(g, steps); if (m.meters < 300) return Infinity; found.push({ ...m, steps, error: Math.abs(m.meters - target) / target, ...extra }); return m.meters; };
  const seeds = Array.from({ length: 14 }, (_, i) => ({ a: ((turn + (i * 360) / 14) * Math.PI) / 180, flat: [1, 0.7, 1.35][i % 3] }));
  // Tempat lari yang masih terjangkau jadi tujuan juga, bukan hanya arah mata angin.
  for (const s of spots.slice(0, 12)) { const p = g.local([s.lon, s.lat]); const d = gap(p, [sx, sy]); if (d > 250 && d * 2.5 < target) seeds.push({ a: Math.atan2(p[1] - sy, p[0] - sx), flat: 1, via: p, name: s.name, d }); }
  for (const s of seeds) {
    let size = target / 1.35;
    for (let i = 0; i < 3; i++) {
      const long = s.via ? s.d : (size / 4) * Math.SQRT2 * s.flat;
      const wide = s.via ? Math.sqrt(Math.max(0, (size / 4) ** 2 - (s.d / 2) ** 2)) : (size / 4) * Math.SQRT2 / s.flat / 2;
      const [c, d] = [Math.cos(s.a), Math.sin(s.a)];
      const spot = (l, w) => [sx + c * l - d * w, sy + d * l + c * w];
      const points = [spot(long / 2, wide), s.via ?? spot(long, 0), spot(long / 2, -wide)].map((p) => snap(p, Math.max(180, size / 11)));
      const steps = points.every((p) => p !== undefined) && loopOnce(g, start, points);
      if (!steps) break;
      const meters = add(steps, s.name ? { via: s.name, plus: -0.06 } : {});
      if (Math.abs(meters - target) < target * 0.06) break;
      size *= Math.min(1.8, Math.max(0.45, target / meters));
    }
    await pause();
  }
  // Jalur panjang yang enak, misalnya tepi pantai atau kanal, dipakai bolak-balik.
  let best = null;
  for (const n of g.nodes) { const f = tree.far[n]; if (tree.best[n] < Infinity && Math.abs(f * 2 - target) < target * 0.12 && (!best || tree.best[n] / f < best[1])) best = [n, tree.best[n] / f]; }
  if (best && best[1] < 0.95) {
    const go = tree.path(best[0]);
    const home = [...go].reverse().map(([id, from]) => [id, g.edges[id].a === from ? g.edges[id].b : g.edges[id].a]);
    add([...go, ...home], { back: true, repeat: 0, plus: 0.3 });
  }
  return found;
}

/* ---------- Pintu masuk modul ---------- */

const overlap = (a, b, g) => [...a.used.keys()].filter((id) => b.used.has(id)).reduce((s, id) => s + g.edges[id].len, 0) / Math.min(...[a, b].map((r) => [...r.used.keys()].reduce((s, id) => s + g.edges[id].len, 0)));

export function finish(g, r) {
  const coords = [];
  const names = [];
  for (const [id, from] of r.steps) {
    const e = g.edges[id];
    const line = e.a === from ? e.line : [...e.line].reverse();
    line.forEach((n, i) => {
      if (!i && coords.length) return;
      const c = g.place(g.at[n]);
      if (coords.length && coords.at(-1).join() === c.join()) return;
      if (coords.length) names.push(e.name);
      coords.push(c);
    });
  }
  const { steps, used, ...rest } = r;
  return { ...rest, coords, names };
}

// Tiga rute terbaik untuk titik ini. poor berarti semua jalan di sekitarnya memang kurang cocok.
// Trek sebuah tempat: satu putaran utuh kalau ada, kalau tidak jalur-jalur di dalamnya.
export async function trackOf({ spot, foot = true, signal, tiles = null }) {
  const center = [spot.lon, spot.lat];
  const g = buildGraph(tiles ?? await loadTiles(center, 1100, 14, signal), center, 14, foot);
  if (!g.nodes.length) return { lap: null, paths: [], meters: 0 };
  const near = g.nodes.reduce((a, n) => (gap(g.at[n], [0, 0]) < gap(g.at[a], [0, 0]) ? n : a));
  const best = ringsIn(g, search(g, near), { spots: [spot], maxLap: 4000 }).find((f) => f.own && ((f.mix.jalur ?? 0) >= 0.35 || f.meters <= Math.max(700, (spot.loop ?? 0) * 1.4)));
  if (best) {
    const turnAt = best.ring.findIndex(([, from]) => from === best.door);
    const { ring, own, rank, door, away, reachable, kind, name, ...rest } = best;
    return { lap: finish(g, { ...rest, steps: [...ring.slice(turnAt), ...ring.slice(0, turnAt)] }), paths: [], meters: rest.meters };
  }
  const around = g.areas.filter((a) => /air|taman|lapangan|lintasan/.test(a.kind) && a.area < 1.5e6 && inside([0, 0], a.ring));
  const paths = g.edges.filter((e) => e.kind === 'jalur' && e.line.some((n) => around.length ? around.some((a) => inside(g.at[n], a.ring)) : gap(g.at[n], [0, 0]) < 180));
  return { lap: null, paths: paths.map((e) => e.line.map((n) => g.place(g.at[n]))), meters: paths.reduce((s, e) => s + e.len, 0) };
}

export async function planRoutes({ start, target, foot, spots = [], seen = [], turn = 0, signal, tiles = null, pause = () => new Promise((r) => setTimeout(r)), tell = () => {} }) {
  const z = foot ? 14 : 13;
  const radius = foot ? Math.max(1700, target / 3.2) : target / 3.2;
  const g = buildGraph(tiles ?? await loadTiles(start, radius, z, signal, foot ? undefined : ['building', 'poi']), start, z, foot);
  signal?.throwIfAborted();
  tell('nilai');
  await pause();
  // Titik awal ditempel ke jalan terdekat yang tersambung ke jaringan, bukan ke potongan terpisah.
  const close = g.nodes.map((n) => [n, gap(g.at[n], [0, 0])]).sort((a, b) => a[1] - b[1]).slice(0, 40);
  let [from, tree] = [-1, null];
  for (const [n, d] of close) {
    if (d > 600) break;
    const t = search(g, n);
    let wide = 0;
    for (const k of g.nodes) if (t.best[k] < Infinity) wide++;
    if (wide > g.nodes.length * 0.3) { [from, tree] = [n, t]; break; }
  }
  if (from < 0) throw new Error('Tidak ada jalan yang bisa disambung dari titik ini');
  tell('susun');
  const list = [
    ...(foot || target <= 12000 ? circuits(g, from, tree, { target, spots }) : []),
    ...await loops(g, from, tree, { target, turn, spots, pause }),
  ].filter((r) => r.error < 0.25);
  signal?.throwIfAborted();
  for (const r of list) r.cost = costOf(r) + (r.title && seen.includes(r.title) ? 0.5 : 0);
  list.sort((a, b) => a.cost - b.cost);
  const fine = list.filter((r) => r.quality < 1.45 && (r.mix.gang ?? 0) < 0.12 && r.repeat < 0.35);
  const pick = [];
  for (const r of fine.length ? fine : list.slice(0, 1)) {
    if (pick.length === 3) break;
    if (pick.some((p) => overlap(p, r, g) > 0.55)) continue;
    pick.push(r);
  }
  // Selalu sisakan satu tempat putaran yang layak di sekitar sini, kalau ada.
  if (pick.length === 3 && !pick.some((r) => r.laps)) {
    const spare = fine.find((r) => r.laps && !pick.includes(r));
    if (spare) pick[2] = spare;
  }
  return { routes: pick.map((r) => finish(g, r)), poor: !fine.length, size: [g.nodes.length, g.edges.length], tried: list.length };
}
