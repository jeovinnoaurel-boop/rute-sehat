"""Membuat data/areas.json: kecamatan beserta kota atau kabupatennya, paling lengkap di Jawa, dari OpenStreetMap lewat QLever (qlever.dev).
Pakai: python tools/fetch-areas.py [folder simpanan]. Jawaban server disimpan di folder itu supaya percobaan ulang tidak menghabiskan jatah."""
import gzip, json, re, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).parent.parent
CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'data-osm'
PREFIX = '''PREFIX key: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
'''
JAVA = 'VALUES ?iso { "ID-BT" "ID-JK" "ID-JB" "ID-JT" "ID-YO" "ID-JI" } ?prov key:ISO3166-2 ?iso ; geo:hasGeometry/geo:asWKT ?a .'
AREA = '?k key:admin_level 6 ; key:boundary "administrative" ; key:name ?n ; geo:hasGeometry/geo:asWKT ?w .'
CITY = '?p key:admin_level 5 ; key:boundary "administrative" ; key:name ?kota ; geo:hasGeometry/geo:asWKT ?b .'

def ask(name, query):
    saved = CACHE / f'areas-{name}.json'
    if saved.exists(): return json.loads(saved.read_text(encoding='utf-8'))
    req = urllib.request.Request('https://qlever.dev/api/osm-planet', urllib.parse.urlencode({'query': PREFIX + query}).encode(), {'User-Agent': 'spot-dataset-build/1.0', 'Accept': 'application/sparql-results+json', 'Accept-Encoding': 'gzip'})
    start = time.time()
    try:
        with urllib.request.urlopen(req, timeout=80) as res: body = res.read()
    except urllib.error.HTTPError as e:
        raise SystemExit(f'Ditolak server ({e.code}): {e.read().decode()[:300]}')
    if body[:2] == b'\x1f\x8b': body = gzip.decompress(body)
    rows = [{k: v['value'] for k, v in r.items()} for r in json.loads(body)['results']['bindings']]
    print(name, len(rows), 'baris,', len(body) // 1024, 'KB,', round(time.time() - start), 'detik', flush=True)
    CACHE.mkdir(exist_ok=True)
    saved.write_text(json.dumps(rows), encoding='utf-8')
    time.sleep(3)
    return rows

areas = ask('kecamatan', f'SELECT DISTINCT ?k ?n (geof:centroid(?w) AS ?c) WHERE {{ {JAVA} {AREA} FILTER(geof:sfIntersects(?a,?w)) }}')
pairs = ask('pasangan', f'SELECT DISTINCT ?k ?p ?kota WHERE {{ {AREA} {CITY} FILTER(geof:sfIntersects(?b,?w)) }}')
offices = [r for kind in ('amenity "townhall"', 'office "government"') for r in ask(f'kantor-{kind[:6]}', f'SELECT ?n ?kota (geof:centroid(?w) AS ?c) WHERE {{ {{ SELECT ?n ?w WHERE {{ ?k key:{kind} ; key:name ?n ; geo:hasGeometry/geo:asWKT ?w . FILTER(REGEX(?n, "^(Kantor )?(Kepala )?(Kecamatan|Kec|Camat|Kemantren|Kapanewon)")) }} }} {CITY} FILTER(geof:sfContains(?b,?w)) }}')]

points = ask('titik', f'SELECT ?n ?kota (geof:centroid(?w) AS ?c) WHERE {{ {{ SELECT ?n ?w WHERE {{ ?k key:admin_level 6 ; key:place ?jenis ; key:name ?n ; geo:hasGeometry/geo:asWKT ?w . }} }} {CITY} FILTER(geof:sfContains(?b,?w)) }}')
wanted = {a['k'] for a in areas}
maybe, city_name = {}, {}
for r in pairs:
    if r['k'] in wanted:
        maybe.setdefault(r['k'], set()).add(r['p'])
        city_name[r['p']] = r['kota']

# Kecamatan di tepi kota berbagi garis batas, jadi punya beberapa calon kota. Yang benar memuat titik tengahnya.
unsure = sorted({p for k in maybe.values() if len(k) > 1 for p in k})
shapes = {}
for i in range(0, len(unsure), 12):
    for r in ask(f'batas-{i // 12}', 'SELECT ?p ?b WHERE { VALUES ?p { ' + ' '.join(f'<{p}>' for p in unsure[i:i + 12]) + ' } ?p geo:hasGeometry/geo:asWKT ?b }'):
        shapes[r['p']] = [np.array([[float(x) for x in q.split()] for q in ring.split(',')]) for ring in re.findall(r'\(([-\d., ]+)\)', r['b'])]

def inside(x, y, rings):
    """Aturan genap ganjil, jadi lubang di dalam wilayah ikut diperhitungkan."""
    hits = 0
    for q in rings:
        a, b = q[:-1], q[1:]
        cross = (a[:, 1] > y) != (b[:, 1] > y)
        a, b = a[cross], b[cross]
        hits += int((x < (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0]).sum())
    return hits % 2 == 1

# Nama yang dipakai kota dan kabupaten sekaligus. Yang kabupaten diberi tanda (sama dengan TWIN di js/place.js).
TWINS = set('Tangerang Serang Bogor Bekasi Bandung Cirebon Sukabumi Tasikmalaya Semarang Magelang Pekalongan Tegal Blitar Kediri Madiun Malang Mojokerto Pasuruan Probolinggo'.split())
every = set(city_name.values()) | {r['kota'] for r in offices + points}
def label(city):
    bare = re.sub(r'^(Kota Administrasi|Kota Adm\.|Kota|Kabupaten Administrasi|Kabupaten|Kab\.?) ', '', city).strip()
    county = re.match(r'Kab', city) or (city == bare and f'Kota {bare}' in every)
    return f'Kab. {bare}' if county and bare in TWINS else bare

# Sebagian garis di peta salah diberi tingkat wilayah, misalnya "RT 13" atau nama jalan.
WRONG = re.compile(r'^(RT|RW|Dusun|Desa|Kelurahan|Jalan|Gang|Sungai|Kali|Perumahan)\b|\bGang\b|\d')
seen, spelled, lost = {}, set(), []
def add(name, city, point):
    lon, lat = map(float, re.search(r'\(([-\d.]+) ([-\d.]+)', point).groups())
    name = re.sub(r'^(Kecamatan|Kemantren|Kapanewon) ', '', name.strip())
    if WRONG.search(name) or WRONG.search(city) or not (95 < lon < 141.1 and -11.1 < lat < 6.1): return
    key = (re.sub(r'\W', '', name).lower(), label(city))
    if key not in spelled: spelled.add(key); seen[(name, key[1])] = (round(lat, 3), round(lon, 3))
for r in areas:
    lon, lat = map(float, re.search(r'POINT\(([-\d.]+) ([-\d.]+)\)', r['c']).groups())
    options = maybe.get(r['k'], set())
    city = next(iter(options), None) if len(options) == 1 else next((p for p in options if inside(lon, lat, shapes[p])), None)
    if city: add(r['n'], city_name[city], r['c'])
    else: lost.append(r['n'])
drawn = len(seen)
# Kecamatan yang batasnya belum digambar diwakili titik namanya di peta, lalu titik kantornya.
# Titik nama diambil dari seluruh dunia, jadi hanya yang kotanya dikenal di Indonesia yang dipakai.
home = {r['kota'] for r in offices} | {city_name[p] for k in maybe.values() for p in k}
for r in points:
    if r['kota'] in home: add(r['n'], r['kota'], r['c'])
for r in offices:
    found = re.fullmatch(r"(?:kantor )?(?:kepala )?(?:kecamatan|kec\.?|camat|kemantren|kapanewon) ([a-z][\w']+(?: [a-z][\w']+){0,2})", r['n'].strip(), re.I)
    if found and not re.search(r'\b(kota|kabupaten|kantor|kelurahan|desa)\b', found[1], re.I): add(' '.join(w[0].upper() + w[1:].lower() for w in found[1].split()), r['kota'], r['c'])
# Belum bertanda kecamatan di OpenStreetMap. Titiknya dari pencarian nama di Nominatim, Cimanggis dari Kelurahan Mekarsari.
for name, city, lat, lon in [('Sukmajaya', 'Depok', -6.396, 106.837), ('Cilodong', 'Depok', -6.427, 106.84), ('Cimanggis', 'Depok', -6.366, 106.862), ('Pondok Melati', 'Kota Bekasi', -6.306, 106.929), ('Banjarsari', 'Surakarta', -7.542, 110.81)]:
    add(name, city, f'({lon} {lat})')
if drawn < 500: raise SystemExit(f'Hanya {drawn} kecamatan, data/areas.json tidak diubah.')
names = sorted({c for _, c in seen})
out = {'cities': names, 'rows': [[n, names.index(c), *at] for (n, c), at in sorted(seen.items())]}
path = ROOT / 'data' / 'areas.json'
path.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8', newline='\n')
print(drawn, 'dari batas wilayah,', len(seen) - drawn, 'dari titik nama dan kantor kecamatan,', len(names), 'kota/kabupaten,', path.stat().st_size // 1024, 'KB. Tanpa kota:', len(lost), lost[:10])
