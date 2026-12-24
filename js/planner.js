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

// Ganjil kalau ruasnya memotong garis dari c ke timur. Putaran yang mengelilingi c memotongnya ganjil kali.
function crossings(g, c) {
  const odds = new Map();
  return (e) => {
    if (odds.has(e.id)) return odds.get(e.id);
    let n = 0;
    for (let i = 1; i < e.line.length; i++) {
      const [[x, y], [a, b]] = [g.at[e.line[i - 1]], g.at[e.line[i]]];
      if ((y > c[1]) !== (b > c[1]) && x + ((c[1] - y) * (a - x)) / (b - y) > c[0]) n ^= 1;
    }
    odds.set(e.id, n);
    return n;
  };
}

// Putaran termurah lewat ruas e yang benar-benar mengelilingi pusatnya.
function around(g, e, odd, limit, weigh = null) {
  const [from, to] = e.one === -1 ? [e.a, e.b] : [e.b, e.a];
  if (from === to) return [[e.id, from]];
  const steps = search(g, from, { goal: to, limit, odd, skip: e.id, weigh }).path(to);
  return steps && [[e.id, to], ...steps];
}

function ringsAround(g, c, reachM, maxLap) {
  const odd = crossings(g, c);
  const gates = g.edges.filter((e) => {
    if (e.value > 1.3 || e.kind === 'gang') return false;
    // Jarak diukur dari seluruh garisnya: putaran bisa saja hanya punya satu simpang, di sisi mana pun.
    return e.line.some((n) => gap(g.at[n], c) < reachM) && odd(e);
  }).sort((a, b) => a.value - b.value || gap(g.at[a.a], c) - gap(g.at[b.a], c)).slice(0, 14);
  return gates.map((e) => around(g, e, odd, maxLap * 1.3)).filter(Boolean);
}

/* ---------- Trek yang mengikuti bentuk tempatnya ---------- */

const TRACKY = /stadion|lintasan|lapangan|gelanggang|olahraga/;
const STREET = /car free day|boulevard/;
const SHORE = /pantai|sungai|jalur/;
const lengthOf = (ring) => ring.reduce((s, p, i) => s + gap(ring[(i + 1) % ring.length], p), 0);
const lineOf = (g, steps) => steps.flatMap(([id, from]) => (g.edges[id].a === from ? g.edges[id].line : [...g.edges[id].line].reverse()).slice(1)).map((n) => g.at[n]);

// Bidang tempatnya. Taman yang terpotong batas ubin disatukan lagi dari potongannya.
function shapeFrom(g, first, more = []) {
  const parts = [first, ...more];
  if (!first.whole && !more.length) for (const a of g.areas) if (a !== first && a.kind === first.kind && !a.whole && a.ring.some((p) => inside(p, first.ring))) parts.push(a);
  const holds = (p) => parts.some((a) => p[0] >= a.box[0] && p[0] <= a.box[2] && p[1] >= a.box[1] && p[1] <= a.box[3] && inside(p, a.ring));
  const rim = [];
  for (const a of parts) {
    a.ring.forEach((q, i) => {
      const b = a.ring[(i + 1) % a.ring.length];
      const m = [(q[0] + b[0]) / 2, (q[1] + b[1]) / 2];
      if (gap(q, b) && !parts.some((o) => o !== a && inside(m, o.ring))) rim.push([q, b]);
    });
  }
  const box = parts.reduce((b, a) => [Math.min(b[0], a.box[0]), Math.min(b[1], a.box[1]), Math.max(b[2], a.box[2]), Math.max(b[3], a.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const shape = { kind: first.kind, parts, holds, rim, box, around: rim.reduce((s, [q, b]) => s + gap(q, b), 0), edge: (p) => rim.reduce((m, [q, b]) => Math.min(m, nearLine(p, q, b)), Infinity) };
  return Object.assign(shape, { grid: gridIn(shape.box, holds) });
}

// Titik-titik di dalam bidang, untuk membandingkan luas. Titik terdalamnya jadi pusat putaran.
function gridIn(box, holds) {
  const step = Math.max(4, Math.max(box[2] - box[0], box[3] - box[1]) / 26);
  const points = [];
  for (let x = box[0] + step / 2; x < box[2]; x += step) for (let y = box[1] + step / 2; y < box[3]; y += step) if (holds([x, y])) points.push([x, y]);
  return { step, points };
}
const deepest = (shape) => shape.grid.points.reduce((a, p) => { const d = shape.edge(p); return d > a[1] ? [p, d] : a; }, [middle(shape.parts[0].ring), -1])[0];

// Lingkaran seukuran tepi yang tercatat, untuk tempat yang bidangnya tidak ada di ubin.
const disc = (at, around) => { const r = around / 6.6; return { kind: 'taman', guess: true, ring: Array.from({ length: 24 }, (_, i) => [at[0] + r * Math.cos(i * Math.PI / 12), at[1] + r * Math.sin(i * Math.PI / 12)]), whole: true }; };

function shapeOf(g, at, loop) {
  const near = g.areas.filter((a) => /air|taman|lapangan|lintasan/.test(a.kind) && a.area > 500 && a.area < 8e6 && (inside(at, a.ring) || a.ring.some((p, i) => nearLine(at, p, a.ring[(i + 1) % a.ring.length]) < 45)));
  const shapes = near.map((a) => shapeFrom(g, a)).filter((s) => s.grid.points.length > 5);
  if (loop) {
    // Alun-alun yang dibelah jalan tercatat sebagai dua bidang yang bersebelahan.
    if (near.length > 1) {
      const side = near.filter((a) => a.kind !== 'air' && a.whole);
      for (let i = 0; i < side.length; i++) for (let j = i + 1; j < side.length; j++) if (side[i].ring.filter((p) => side[j].ring.some((q, k) => nearLine(p, q, side[j].ring[(k + 1) % side[j].ring.length]) < 9)).length > 1) shapes.push(shapeFrom(g, side[i], [side[j]]));
    }
    // Panjang tepi yang tercatat memastikan bidangnya memang tempat ini, bukan taman di seberangnya.
    const off = (s) => Math.abs(Math.log(s.around / loop)) + (s.holds(at) ? 0 : 0.2);
    const best = shapes.sort((a, b) => off(a) - off(b))[0];
    if (best && off(best) < 0.42) return best;
    if (loop < 180) return null;
    const ring = disc(at, loop);
    return Object.assign(shapeFrom(g, { ...ring, box: boxOf(ring.ring) }), { guess: true });
  }
  return shapes.filter((s) => s.holds(at) && s.around > 200).sort((a, b) => a.around - b.around)[0] ?? null;
}

// Seberapa mirip luas di dalam putaran dengan luas bidangnya: 1 persis sama.
function likeness(line, shape) {
  const { step, points } = shape.grid;
  const both = points.filter((p) => inside(p, line)).length * step * step;
  return both / (areaOf(line) + points.length * step * step - both || 1);
}

// Putaran yang menempel di tepi bidang: ruas yang menjauh dari tepinya jadi mahal.
function hug(g, shape, c) {
  const reachM = 90;
  const weigh = new Map();
  const [x0, y0, x1, y1] = [shape.box[0] - reachM, shape.box[1] - reachM, shape.box[2] + reachM, shape.box[3] + reachM];
  const within = [];
  for (const e of g.edges) {
    const pts = [e.line[0], e.line[e.line.length >> 1], e.line.at(-1)].map((n) => g.at[n]);
    if (!pts.some((p) => p[0] > x0 && p[1] > y0 && p[0] < x1 && p[1] < y1)) { weigh.set(e.id, 40); continue; }
    const d = pts.concat(pts.slice(1).map((p, i) => [(p[0] + pts[i][0]) / 2, (p[1] + pts[i][1]) / 2])).reduce((s, p) => s + Math.min(120, shape.edge(p)), 0) / (pts.length * 2 - 1);
    const w = 1 + Math.max(0, d - 10) / 12;
    weigh.set(e.id, w);
    within.push([e, w]);
  }
  const odds = crossings(g, c);
  const gates = within.filter(([e]) => e.kind !== 'gang' && e.value < 3 && odds(e)).sort((a, b) => a[0].value * a[1] - b[0].value * b[1]).slice(0, 5);
  return gates.map(([e]) => around(g, e, odds, shape.around * 9, weigh)).filter(Boolean);
}

// Semua putaran layak di satu tempat, terbaik lebih dulu, masing-masing dengan sebutannya.
export function lapsAt(g, at, { kind = '', loop = 0, maxLap = 6500 } = {}) {
  const shape = shapeOf(g, at, loop);
  const bodies = shape && !shape.guess ? g.areas.filter((a) => /air|lintasan|lapangan/.test(a.kind) && a.area > 1500 && a !== shape.parts[0] && shape.holds(middle(a.ring))).sort((a, b) => b.area - a.area).slice(0, 4).map((a) => shapeFrom(g, a)).filter((s) => s.grid.points.length > 5) : [];
  const rings = [];
  const add = (list) => rings.push(...list.map((ring) => ({ ring })));
  if (shape) add(hug(g, shape, deepest(shape)));
  for (const b of bodies) {
    const c = deepest(b);
    add(hug(g, b, c));
    add(ringsAround(g, c, Math.sqrt(b.parts[0].area) + 60, maxLap));
  }
  add(ringsAround(g, shape ? deepest(shape) : at, shape ? Math.max(90, shape.around / 5) : kind === 'kampus' ? 700 : 180, maxLap));
  const found = [];
  const room = shape ? shape.grid.points.length * shape.grid.step ** 2 : 0;
  for (const { ring } of rings) {
    const m = measure(g, ring);
    if (m.meters < 180 || m.meters > maxLap || m.repeat > 0.03 || (m.mix.gang ?? 0) > 0.12) continue;
    const line = lineOf(g, ring);
    const size = areaOf(line);
    const round = (4 * Math.PI * size) / m.meters ** 2;
    const fit = shape ? likeness(line, shape) : 0;
    // Putarannya harus di tempat ini, bukan di blok sebelahnya.
    const home = shape ? line.filter((p) => shape.holds(p) || shape.edge(p) < 32).length / line.length : line.filter((p) => gap(p, at) < 260).length / line.length;
    if ((home < 0.8 && fit < (shape?.guess ? 0.45 : 0.6)) || (!shape && !inside(at, line) && !line.some((p) => gap(p, at) < 60))) continue;
    const wet = bodies.filter((b) => b.kind === 'air' && b.parts[0].area > room * 0.1).reduce((s, b) => Math.max(s, likeness(line, b)), 0);
    const path = m.mix.jalur ?? 0;
    // Lintasan lari: tercatat sebagai lintasan, atau jalur lonjong yang membungkus lapangan.
    const marked = [...m.used.keys()].reduce((s, id) => s + (g.edges[id].name === LABEL.track ? g.edges[id].len : 0), 0) > m.meters * 0.5;
    const pitch = bodies.concat(shape && !shape.guess ? shape : []).some((b) => /lapangan|lintasan/.test(b.kind) && likeness(line, b) > 0.5);
    const oval = path > 0.93 && m.meters > 300 && m.meters < 620 && round > 0.7 && (marked || pitch);
    // Orang berputar di luar tribun. Lintasan di dalamnya sering dikunci.
    const outside = /stadion/.test(kind) && fit > 0.6 && !oval && (m.mix.besar ?? 0) < 0.4 ? 0.4 : 0;
    const score = outside + Math.max(fit, wet * 0.8, oval && TRACKY.test(kind) ? 0.8 : 0) + path * 0.35 + Math.min(0.7, round) * 0.3 - (m.mix.besar ?? 0) * 0.45 - (m.mix.gang ?? 0) - Math.max(0, m.turns - 9) * 0.018 - Math.max(0, 300 - m.meters) / 600 - (shape?.guess ? 0 : (1 - home) * 0.5);
    const inner = path > 0.9 && m.meters >= 300 && round > 0.25 && score > 0.5;
    const campus = !shape && m.meters > 700 && round > 0.35 && inside(at, line) && path + (m.mix.lingkungan ?? 0) + (m.mix.lain ?? 0) > 0.85;
    if (!(inner || campus || score >= 0.62) || (Math.max(fit, wet) < 0.3 && path < 0.8 && !campus) || round < 0.16) continue;
    // Seberapa jauh pusatnya bergeser dari pusat tempatnya. Putaran yang membelah lapangan ketahuan di sini.
    const shift = shape ? gap(middle(line), middle(shape.grid.points)) / Math.sqrt(room) : 0;
    found.push({ ring, ...m, fit, round, score, line, shift, how: oval ? 'lintasan' : wet > 0.55 ? 'air' : fit > 0.5 ? (shape.kind === 'air' ? 'air' : 'tepi') : 'dalam' });
  }
  const kept = [];
  for (const f of found.sort((a, b) => b.score - a.score)) {
    const twin = kept.some((k) => { const box = boxOf([...k.line, ...f.line]); const grid = gridIn(box, (p) => inside(p, k.line)); return likeness(f.line, { grid }) > 0.72; });
    // Pilihan tambahan harus sebanding dan jalurnya lain, bukan potongan dari putaran utamanya.
    const share = Math.max(0, ...kept.map((k) => [...f.used.keys()].filter((id) => k.used.has(id)).reduce((s, id) => s + g.edges[id].len, 0) / f.meters));
    if (!twin && (!kept.length || (share < 0.35 && (f.how === 'lintasan' || f.meters > kept[0].meters * (f.round > 0.6 ? 0.2 : 0.3))))) kept.push(f);
    if (kept.length === 3) break;
  }
  return kept;
}

// Jalan atau jalur panjang yang dipakai bolak-balik: CFD, bulevar, tepi pantai, tepi sungai.
// allow(p) membatasi jalurnya tetap di dalam tempat itu.
export function stretchAt(g, at, { street = '', half = 2000, allow = null } = {}) {
  const away = (e) => e.line.reduce((m, n, i) => (i ? Math.min(m, nearLine(at, g.at[e.line[i - 1]], g.at[n])) : m), Infinity);
  let on;
  let name = '';
  if (street) {
    const rank = { besar: 0, sedang: 30, lingkungan: 90 };
    const close = g.edges.filter((e) => e.known && e.kind in rank && (street === true || e.name === street)).map((e) => [e, away(e)]).filter(([, d]) => d < (street === true ? 140 : 900)).sort((a, b) => a[1] + rank[a[0].kind] - b[1] - rank[b[0].kind])[0];
    if (!close) return null;
    name = close[0].name;
    on = (e) => e.name === name;
  } else on = (e) => e.kind === 'jalur' && e.name !== LABEL.track && e.value < 3;
  const mine = g.edges.filter(on);
  if (!mine.length) return null;
  // Di sini yang penting tetap di jalan itu, bukan seberapa enak ruasnya. Sela tanpa nama boleh dilewati.
  const weigh = new Map(g.edges.map((e) => [e.id, (on(e) ? 1 : street && !e.known && e.kind !== 'gang' && e.kind !== 'jalur' ? 2 : 7) / e.value]));
  const nodes = [...new Set(mine.flatMap((e) => [e.a, e.b]))].filter((n) => !allow || allow(g.at[n]));
  if (!nodes.length) return null;
  const from = nodes.reduce((a, n) => (gap(g.at[n], at) < gap(g.at[a], at) ? n : a));
  if (gap(g.at[from], at) > (street ? 900 : 260)) return null;
  // Dua kali mencari titik terjauh memberi jalur terpanjang di antara ruas-ruas itu. Yang lurus didahulukan.
  const far = (tree, limit, base) => {
    let best = [null, 0];
    for (const n of nodes) {
      if (tree.best[n] === Infinity || tree.far[n] > limit || tree.best[n] > tree.far[n] * 1.6) continue;
      const v = gap(g.at[n], g.at[base]) + tree.far[n] * 0.3;
      if (v > best[1]) best = [n, v];
    }
    return best[0];
  };
  const a = far(search(g, from, { weigh }), half, from);
  if (a === null) return null;
  const back = search(g, a, { weigh });
  const b = far(back, half * 2, a);
  const go = b === null || b === a ? null : back.path(b);
  if (!go) return null;
  const m = measure(g, go);
  const straight = gap(g.at[a], g.at[b]) / m.meters;
  if (m.meters < 280 || straight < (street ? 0.4 : 0.5) || (!street && (m.mix.jalur ?? 0) < 0.75) || (m.mix.gang ?? 0) > 0.1) return null;
  if (allow && lineOf(g, go).filter(allow).length < go.length * 0.75) return null;
  const home = [...go].reverse().map(([id, n]) => [id, g.edges[id].a === n ? g.edges[id].b : g.edges[id].a]);
  return { ...m, ring: [...go, ...home], meters: m.meters * 2, repeat: 0, back: true, how: 'bolak', street: name };
}

const WHAT = { air: 'Putaran kolam', taman: 'Putaran taman', lintasan: 'Lintasan lari', lapangan: 'Putaran lapangan' };

// Semua putaran utuh di sekitar tempat olahraga, kolam, taman, dan lintasan.
function ringsIn(g, tree, { spots, maxLap, spotLap = maxLap }) {
  const places = spots.map((s) => ({ ...s, at: g.local([s.lon, s.lat]) }));
  const enter = (ring) => ring.reduce((a, [, n]) => (tree.best[n] < tree.best[a] ? n : a), ring[0][1]);
  const centers = [
    ...g.areas.filter((a) => /air|taman|lintasan|lapangan/.test(a.kind) && a.area > 1200 && a.area < 1.5e6).map((a) => ({ c: middle(a.ring), size: Math.sqrt(a.area), kind: a.kind, area: a })),
  ].sort((a, b) => gap(a.c, [0, 0]) - gap(b.c, [0, 0])).slice(0, 60);
  const found = [];
  // Tempat yang dikenal memakai trek yang sama dengan halamannya.
  const known = places.filter((s) => gap(s.at, [0, 0]) < 4000).sort((a, b) => gap(a.at, [0, 0]) - gap(b.at, [0, 0]) - ((a.score ?? 0) - (b.score ?? 0)) * 12).slice(0, 12);
  for (const s of known) {
    if (STREET.test(s.kind ?? '')) continue;
    lapsAt(g, s.at, { kind: s.kind ?? '', loop: s.loop ?? 0, maxLap: Math.max(maxLap, spotLap) }).forEach((lap, i) => {
      if (lap.quality > 1.25 || (lap.mix.besar ?? 0) > 0.45) return;
      const { ring, line, score, fit, round, shift, ...m } = lap;
      const door = enter(ring);
      found.push({ ring, ...m, kind: s.kind, own: s, name: s.name, door, away: tree.far[door], reachable: tree.best[door] < Infinity, rank: m.quality - 0.4 + i * 0.1 + Math.max(0, (420 - m.meters) / 700) });
    });
  }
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
      const door = enter(ring);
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
  return ringsIn(g, tree, { spots, maxLap, spotLap: Math.min(6500, target * 1.15) }).filter((f) => f.reachable).map((f) => {
    // Kalau titik awalnya sudah di dalam tempat itu, jalan sedikit ke jalur lingkarnya masih wajar.
    const within = f.own && inside([0, 0], f.ring.map(([, n]) => g.at[n]));
    const here = f.away * 2 <= Math.max(500, target * (within ? 0.4 : 0.3));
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
    return { ...m, steps, error, repeat: 0, laps: { count: n, meters: f.meters }, title: f.name ?? WHAT[f.kind] ?? 'Putaran', spot: f.own ?? null, away: here ? 0 : f.away, plus: (here ? -0.12 : 0.28 + f.away / 7000) + n * 0.006 + Math.max(0, n - 8) * 0.012 + (f.own || f.kind === 'lintasan' ? 0 : Math.max(0, n - 4) * 0.04) - Math.min(0.2, (f.own?.score ?? 0) / 300) };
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

const clean = (g, { ring, line, score, fit, round, shift, door, own, rank, away, reachable, ...rest }) => finish(g, { ...rest, steps: ring });

// Trek sebuah tempat: putaran yang mengikuti bentuknya, atau jalan yang dipakai bolak-balik.
// Lapangan terbuka tanpa jalur di peta memakai tepinya sendiri, ditandai sketch.
export async function trackOf({ spot, foot = true, signal, tiles = null }) {
  const center = [spot.lon, spot.lat];
  const kind = spot.kind ?? '';
  const g = buildGraph(tiles ?? await loadTiles(center, STREET.test(kind) || spot.street ? 2300 : Math.max(1100, Math.min(2300, (spot.loop ?? 0) * 0.28)), 14, signal), center, 14, foot);
  if (!g.nodes.length) return { laps: [], lap: null, meters: 0 };
  const line = STREET.test(kind) || (SHORE.test(kind) && !spot.loop);
  const laps = line || spot.street ? [] : lapsAt(g, [0, 0], { kind, loop: spot.loop ?? 0 });
  const shape = line ? null : shapeOf(g, [0, 0], spot.loop ?? 0);
  if (!laps.length) {
    const allow = line ? null : shape ? (p) => shape.holds(p) || shape.edge(p) < 40 : (p) => gap(p, [0, 0]) < 400;
    const go = (STREET.test(kind) || spot.street ? null : stretchAt(g, [0, 0], { half: line ? 2000 : 900, allow })) ?? (line || spot.street ? stretchAt(g, [0, 0], { street: spot.street || true }) : null);
    if (go) laps.push(go);
  }
  const done = laps.map((l) => clean(g, l));
  // Lapangan terbuka dikelilingi di tepinya. Putaran yang hanya membelah lapangan kalah dari tepi itu.
  const open = /lapangan|alun/.test(kind);
  const round = shape ? (4 * Math.PI * areaOf(shape.parts[0].ring)) / shape.around ** 2 : 0;
  let edge = shape && !shape.guess && shape.parts.length === 1 && shape.around > 180 && shape.around < 1500 && round > 0.3 && /lapangan|alun|taman/.test(kind) ? shape.parts[0].ring : null;
  // Stadion dan gelanggang tanpa jalur: tepi lapangan lonjongnya yang dipakai.
  if (!edge && TRACKY.test(kind)) edge = g.areas.filter((a) => /lapangan|lintasan/.test(a.kind) && a.whole && gap(middle(a.ring), [0, 0]) < 170 && lengthOf(a.ring) > 280 && lengthOf(a.ring) < 700).sort((a, b) => b.area - a.area)[0]?.ring ?? null;
  if (edge && (!laps.length || (open && laps[0].how === 'dalam' && laps[0].shift > 0.12))) {
    const ring = edge;
    const coords = ring.map((p) => g.place(p));
    if (coords[0].join() !== coords.at(-1).join()) coords.push(coords[0]);
    const lap = { coords, names: coords.slice(1).map(() => ''), meters: lengthOf(ring), mix: {}, quality: 1, repeat: 0, green: 1, turns: 0, how: 'tepi', sketch: true };
    done.unshift(lap);
  }
  return { laps: done, lap: done[0] ?? null, meters: done[0]?.meters ?? 0 };
}

// Tiga rute terbaik untuk titik ini. poor berarti semua jalan di sekitarnya memang kurang cocok.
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
