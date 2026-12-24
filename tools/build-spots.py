"""Susun data/spots.json dari berkas OpenStreetMap hasil fetch-spots.py dan daftar populer.txt.
Pakai: python tools/build-spots.py <folder data>"""
import json, math, re, sys, os
from collections import Counter, defaultdict
from shapely import wkt, STRtree
from shapely.geometry import Point, box
from shapely.ops import transform

D = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
OSM = 'https://www.openstreetmap.org/'

def rows(name):
    path = f'{D}/{name}.tsv'
    if not os.path.exists(path):
        print('  tidak ada:', name); return []
    out = []
    for line in open(path, encoding='utf-8').read().split('\n')[1:]:
        if line:
            out.append([c.strip().strip('<>') for c in line.split('\t')])
    return out
def text(v):
    v = v.split('"^^')[0].strip('"')
    return re.sub(r'\\(.)', r'\1', re.sub(r'"@\w+$', '', v)).strip()
def shape(v):
    try:
        return wkt.loads(v.split('"^^')[0].strip('"'))
    except Exception:
        return None
def metric(g):
    """Proyeksi datar sederhana dalam meter di sekitar titiknya."""
    c = g.centroid; k = 111320; kx = k * math.cos(math.radians(c.y))
    return transform(lambda x, y, z=None: ((x - c.x) * kx, (y - c.y) * k), g)
def meters(a, b):
    kx = 111320 * math.cos(math.radians(a.y))
    return math.hypot((a.x - b.x) * kx, (a.y - b.y) * 111320)

# Atribut
tags = defaultdict(dict)
for part in ('park', 'rest', 'other'):
    for r in rows(f'tags-{part}'):
        if len(r) >= 3: tags[r[0]][r[1].split('Key:')[-1].split('key#')[-1]] = text(r[2])

# Tempat
KIND = {'leisure-park': 'taman', 'leisure-track': 'lintasan', 'leisure-stadium': 'stadion', 'leisure-sports_centre': 'gelanggang olahraga', 'leisure-garden': 'taman',
        'leisure-nature_reserve': 'kawasan alam', 'leisure-recreation_ground': 'lapangan', 'landuse-recreation_ground': 'lapangan', 'place-square': 'alun-alun', 'natural-beach': 'pantai', 'lakes': 'danau', 'named': 'lapangan'}
raw = {}
for src, kind in KIND.items():
    for r in rows(src):
        if r[0] in raw or len(r) < 2: continue
        name = text(r[1]) if src in ('named', 'lakes') else tags[r[0]].get('name', '')
        g = shape(r[-1])
        if g is None or g.is_empty: continue
        raw[r[0]] = dict(id=r[0].replace(OSM, ''), src=src, kind=kind, name=name, g=g, c=g.centroid, t=tags[r[0]])
print('mentah', len(raw), Counter(x['src'] for x in raw.values()))

def kind_of(name, kind):
    n = name.lower()
    for pat, k in [(r'^alun', 'alun-alun'), (r'hutan (kota|raya)|tahura', 'hutan kota'), (r'kebun raya|botani', 'kebun raya'), (r'stadion|stadium', 'stadion'), (r'\bgor\b|gelora|gelanggang|sport', 'gelanggang olahraga'), (r'^lapangan', 'lapangan'), (r'\b(danau|situ|setu|embung|waduk)\b', 'danau'), (r'^pantai', 'pantai')]:
        if re.search(pat, n): return k
    return kind
BAD = re.compile(r'futsal|badminton|bulu ?tangkis|kolam renang|renang|swimming|billiard|biliar|fitness|\bgym\b|yoga|tenis|tennis|padel|basket|volley|voli|golf|makam|kuburan|cemetery|parkir|tembak|berkuda|equestrian|karting|gokart|motocross|sirkuit|playground|bermain anak|waterpark|water park|waterboom|paud|\btk\b|\bsd\b|\bsmp|\bsma|\bsmk|warung|cafe|resto|villa|hotel|bilyar|mancing|pemancingan|minimal|vihara|masjid|gereja|toko|istana (kepresidenan|negara|merdeka)|^pt\b|gapur|camping|farmland|^candi|museum|kantor|squash|dojo|silat|karate|panjat', re.I)
NOTRUN = re.compile(r'cycl|motor|horse|bmx|kart|moto|racing|swim|dog', re.I)

# Jalur pejalan kaki, untuk panjang jalur di dalam area
paths = []
for v in ('footway', 'path', 'pedestrian', 'cycleway'):
    for r in rows('hw-' + v):
        g = shape(r[-1])
        if g is None or g.is_empty: continue
        paths.append(g.exterior if g.geom_type == 'Polygon' else g)
ptree = STRtree(paths) if paths else None
print('jalur kaki', len(paths))
def path_length(area):
    if not ptree: return 0
    total = 0
    for i in ptree.query(area, predicate='intersects'):
        try: part = paths[i].intersection(area)
        except Exception: continue
        if not part.is_empty and part.length: total += metric(part).length
    return total

def points(name):
    out = []
    for r in rows(name):
        g = shape(r[-1])
        if g is not None and not g.is_empty: out.append(g.centroid)
    return out
fac = {k: points(k) for k in ('toilets', 'water', 'parking')}
ftree = {k: STRtree(v) if v else None for k, v in fac.items()}
def near(kind, g, m=150):
    t = ftree[kind]
    return bool(t is not None and len(t.query(g.buffer(m / 111320), predicate='intersects')))

# Kota atau kecamatan terdekat. Kota menjangkau tiga kali lebih jauh daripada kecamatan.
towns = []
for r in rows('cities'):
    g = shape(r[-1])
    if g is not None and len(r) > 3: towns.append((re.sub(r'^(Kota Administrasi|Kota|Kabupaten) ', '', text(r[1])), 3 if text(r[2]) == 'city' else 1, g.centroid))
def city_of(p):
    best = min(towns, key=lambda t: meters(p, t[2]) / t[1], default=None)
    return best[0] if best and meters(p, best[2]) < 60000 else ''

# Ukuran tiap tempat
items = []
for x in raw.values():
    t, g = x['t'], x['g']
    if t.get('access') in ('private', 'no', 'permit', 'customers', 'residents', 'members') or t.get('indoor') == 'yes': continue
    if x['src'] == 'leisure-track' and NOTRUN.search(t.get('sport', '')): continue
    if x['src'] == 'leisure-sports_centre' and re.search(r'swim|fitness|tennis|badminton|yoga|golf|equestrian|shooting|futsal|martial|billiards|bowling', t.get('sport', '')): continue
    if x['name'] and BAD.search(x['name']): continue
    m = metric(g)
    poly = g.geom_type.endswith('Polygon')
    x['area'] = m.area if poly else 0
    if poly:
        x['loop'] = max((p.exterior.length for p in (m.geoms if hasattr(m, 'geoms') else [m])), default=0)
    elif g.geom_type == 'LineString' and g.is_ring: x['loop'] = m.length
    else: x['loop'] = 0
    if x['src'] == 'natural-beach': x['loop'] = 0
    x['path'] = path_length(g) if poly and x['area'] > 2000 and x['src'] != 'leisure-nature_reserve' else 0
    # Danau dinilai dari jalur kaki di tepinya, bukan di dalamnya
    if x['src'] == 'lakes' and poly and 300 <= x['loop'] <= 12000: x['path'] = path_length(g.buffer(40 / 111320))
    items.append(x)
print('layak dibaca', len(items))

# Lintasan masuk ke tempat bernama yang memuatnya
named = [x for x in items if x['name'] and x['src'] != 'leisure-track']
ntree = STRtree([x['g'] for x in named])
alone = []
for t in [x for x in items if x['src'] == 'leisure-track']:
    lap = t['loop'] if 150 <= t['loop'] <= 5000 else 0
    host = [i for i in ntree.query(t['c'].buffer(60 / 111320), predicate='intersects') if named[i]['area'] and named[i]['src'] != 'leisure-nature_reserve']
    if host:
        h = named[min(host, key=lambda i: named[i]['area'])]
        h['track'] = True
        if lap: h['lap'] = min(h.get('lap') or lap, lap) if 350 <= lap <= 450 else h.get('lap') or lap
    else:
        # Potongan lintasan tanpa nama yang tidak sampai satu putaran bukan tempat lari
        if not t['name'] and metric(t['g']).length < 200: continue
        t['track'] = True; t['lap'] = lap; alone.append(t)

for x in named:
    if re.search(r'jogging|joging|\blari\b|running|athletic|atletik', x['name'], re.I): x['track'] = True

def tidy(name, city):
    n = re.sub(r'\s+', ' ', name).strip(' -')
    if n.isupper() or n.islower(): n = re.sub(r'\b(Gor|Bsd|Tni|Ri|Ugm|Itb|Uns|Rth|Rw|Rt|Koni)\b', lambda m: m[0].upper(), n.title())
    if re.fullmatch(r'(lapangan|taman|stadion|alun-alun|alun alun|danau|gor|park|lapangan (sepak ?)?bola|track lari|jogging track|gelanggang olahraga|sport cent(er|re))', n, re.I) and city: n += f' di {city}'
    return n

def score(x):
    s = 0
    loop, path = x['loop'], x['path']
    if x.get('track'): s += 40
    s += min(28, path / 1500 * 28)
    if 350 <= loop <= 6000: s += 14
    elif loop > 250: s += 6
    s += 5 * near('toilets', x['g']) + 5 * near('water', x['g']) + 3 * near('parking', x['g'])
    if x['t'].get('lit') == 'yes': s += 5
    if x['t'].get('wikidata'): s += 10
    if x['kind'] == 'stadion': s += 6
    return s

keep = []
for x in named + alone:
    a, src = x['area'], x['src']
    if x.get('track'): ok = True
    elif src in ('leisure-park', 'leisure-garden'): ok = a >= 4000 or x['path'] >= 200
    elif src == 'leisure-stadium': ok = a >= 6000 or a == 0
    elif src == 'leisure-sports_centre': ok = a >= 15000 or (a >= 6000 and re.search(r'gor\b|gelora|gelanggang|sport', x['name'], re.I))
    elif src == 'place-square': ok = a >= 3000
    elif src in ('leisure-recreation_ground', 'landuse-recreation_ground'): ok = a >= 6000
    elif src == 'lakes': ok = x['path'] >= 400 and x['loop'] >= 300
    elif src == 'natural-beach': ok = bool(x['t'].get('wikidata')) or x['path'] >= 300
    elif src == 'leisure-nature_reserve': ok = bool(re.search(r'hutan (kota|raya)|tahura|kebun raya', x['name'], re.I))
    elif src == 'named': ok = a >= 6000 and not re.search(r'terbang|udara|parkir|pertamina|golf', x['name'], re.I)
    else: ok = False
    if ok: keep.append(x)
for x in keep:
    x['kind'] = 'lintasan lari' if x['src'] == 'leisure-track' else kind_of(x['name'], x['kind'])
    x['score'] = score(x)
    x['city'] = city_of(x['c'])
print('lolos saringan', len(keep))

# Gabungkan nama sama yang berdekatan
key = lambda n: re.sub(r'[^a-z0-9]', '', re.sub(r'stadium', 'stadion', n.lower()))
keep.sort(key=lambda x: -x['score'])
kept, grid = [], defaultdict(list)
for x in keep:
    cell = (round(x['c'].x * 50), round(x['c'].y * 50)); dup = False
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for y in grid[cell[0] + dx, cell[1] + dy]:
                if x['name'] and key(x['name']) == key(y['name']) and meters(x['c'], y['c']) < 900: dup = True
                # Satu lapangan sering punya beberapa garis lintasan tanpa nama
                if not x['name'] and meters(x['c'], y['c']) < 200: dup = True
    if dup: continue
    grid[cell].append(x); kept.append(x)
print('tanpa duplikat', len(kept))

# Daftar populer
articles, popular, city = {}, [], ''
for line in open(f'{HERE}/populer.txt', encoding='utf-8'):
    line = line.strip()
    if not line or line[0] == '#': continue
    if line[0] == '@':
        m = re.match(r'@(.+?)(?: (https?://.*))?$', line); city = m[1]
        if m[2]: articles[city] = m[2].split()
        continue
    f = line.split('|'); at = None
    if f[-1].startswith('='): at = [float(v) for v in f.pop()[1:].split(',')]
    # !catatan, #way/123 untuk objek OSM yang pasti, ~Nama Jalan untuk tempat yang dipakai bolak-balik di satu jalan
    note, osm, street = (next((v[1:] for v in f if v.startswith(c)), '') for c in '!#~')
    f = [v for v in f if v[:1] not in ('!', '#', '~')]
    popular.append(dict(group=city, name=f[0], city=f[1], pat=re.compile('|'.join(f[2:-1]), re.I), kind=f[-1], at=at, note=note, osm=osm, street=street))
centers = {}
for r in rows('cities'):
    g = shape(r[-1]); n = text(r[1])
    if g is not None: centers.setdefault(n, g.centroid)
centers.update({'Solo': Point(110.824, -7.566), 'Yogyakarta': Point(110.37, -7.79), 'Jakarta': Point(106.83, -6.2), 'Tangerang': Point(106.67, -6.27), 'Denpasar': Point(115.22, -8.66), 'Bogor': Point(106.81, -6.56), 'Bandar Lampung': Point(105.26, -5.42), 'Padang': Point(100.36, -0.94), 'Bandung': Point(107.61, -6.91)})
reach = {'Jakarta': 20000, 'Bogor': 16000, 'Bandung': 14000, 'Yogyakarta': 14000, 'Tangerang': 16000}
missing = []
everything = sorted([x for x in raw.values() if x['name']], key=lambda x: -x['g'].area)
for p in popular:
    base = Point(p['at'][1], p['at'][0]) if p['at'] else centers.get(p['city'])
    if base is None: missing.append(p['name'] + ' (kota tak dikenal)'); continue
    lim = 700 if p['at'] else reach.get(p['city'], 12000)
    pool = [x for x in kept if x['name'] and p['pat'].search(x['name']) and meters(base, x['c']) < lim and not x.get('pop')]
    sure = raw.get(OSM + p['osm']) if p['osm'] else None
    if p['osm'] and not sure: missing.append(f"{p['name']} (objek {p['osm']} tidak ada)")
    x = (sure if any(y is sure for y in kept) else None) if sure else max(pool, key=lambda x: x['score'], default=None)
    if x is None:
        other = [sure] if sure else [x for x in everything if p['pat'].search(x['name']) and meters(base, x['c']) < lim and not BAD.search(x['name'])]
        if other:
            o = other[0]
            m = metric(o['g']); poly = o['g'].geom_type.endswith('Polygon')
            x = dict(o, area=m.area if poly else 0, loop=m.exterior.length if m.geom_type == 'Polygon' else 0, path=(path_length(o['g'].buffer(40 / 111320) if o['src'] == 'lakes' else o['g']) if poly and m.length < 15000 else 0))
        elif p['at']: x = dict(id='', src='', g=base, c=base, t={}, area=0, loop=0, path=0)
        else: missing.append(f"{p['name']} ({p['city']})"); continue
        x['score'] = score(dict(x, kind=p['kind'])); kept.append(x)
    x.update(pop=True, osm=x.get('name', ''), name=p['name'], kind=p['kind'], city=p['city'], pcity=p['group'] if p['group'] in articles else '', note=p['note'], street=p['street'])
    if p['at'] and not sure: x['c'] = base
    # Objek lain untuk tempat yang sama: ambil lintasannya, lalu buang
    for y in [y for y in kept if y is not x and not y.get('pop') and y['name'] and p['pat'].search(y['name']) and meters(y['c'], x['c']) < 300]:
        if y.get('track'): x['track'] = True; x['lap'] = x.get('lap') or y.get('lap')
        x['score'] = max(x['score'], y['score'])
        x['t'] = {**y['t'], **x['t']}
        kept.remove(y); print('    digabung', y['name'], '->', x['name'])
print('populer', sum(1 for x in kept if x.get('pop')), 'tidak ketemu:', missing)
for x in kept:
    if x.get('pop'): print('   ', x['name'], '<-', x['osm'] or '(titik manual)', round(x['loop']), round(x['path']), round(x['score']))

# Lintasan tanpa nama
for x in kept:
    x['name'] = x['name'] if x.get('pop') else tidy(x['name'], x['city']) if x['name'] else f"Lintasan lari di {x['city']}" if x['city'] else 'Lintasan lari'

kinds = [k for k, _ in Counter(x['kind'] for x in kept).most_common()]
cities = sorted({x['city'] for x in kept})
kept.sort(key=lambda x: (-bool(x.get('pop')), -x['score']))
out = []
for x in kept:
    t = x['t']
    flag = (1 * bool(x.get('track')) | 2 * (t.get('lit') == 'yes') | 4 * near('toilets', x['g']) | 8 * near('water', x['g']) | 16 * near('parking', x['g']) | 32 * bool(x.get('pop')))
    extra = {k: v for k, v in dict(h=t.get('opening_hours'), f={'yes': 1, 'no': 0}.get(t.get('fee')), w=t.get('wikidata'), s=t.get('surface'), a=x.get('pcity') or None, n=x.get('note') or None, r=x.get('street') or None, l=round(x['lap']) if x.get('lap') else None).items() if v is not None}
    loop = round(x['loop'], -1) if x['kind'] not in ('pantai',) and x['loop'] <= 15000 else 0
    row = [x['name'], kinds.index(x['kind']), round(x['c'].y, 5), round(x['c'].x, 5), cities.index(x['city']), int(loop), int(round(x['path'], -1)), flag, min(100, round(x['score'])), x['id'].replace('node/', 'n').replace('way/', 'w').replace('relation/', 'r')]
    if extra: row.append(extra)
    out.append(row)
os.makedirs(f'{HERE}/../data', exist_ok=True)
with open(f'{HERE}/../data/spots.json', 'w', encoding='utf-8', newline='\n') as f:
    f.write('{"kinds":' + json.dumps(kinds, ensure_ascii=False) + ',"cities":' + json.dumps(cities, ensure_ascii=False) + ',"articles":' + json.dumps(articles, ensure_ascii=False) + ',"rows":[\n')
    f.write(',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in out) + '\n]}\n')
print('tersimpan', len(out), os.path.getsize(f'{HERE}/../data/spots.json') // 1024, 'KB', Counter(x['kind'] for x in kept).most_common(14))
