"""Ambil tempat olahraga se-Indonesia dari OpenStreetMap lewat QLever (qlever.dev).
Pakai: python tools/fetch-spots.py <folder data>. Berkas yang sudah ada dilewati.
Layanan ini memberi jatah komputasi per menit dan per jam. Skrip menunggu sesuai permintaannya (15 sampai 40 menit)."""
import os, sys, time, urllib.error, urllib.parse, urllib.request

D = sys.argv[1]
os.makedirs(D, exist_ok=True)
PREFIX = '''PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX osmrel: <https://www.openstreetmap.org/relation/>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
'''
INDONESIA = 'osmrel:304751 geo:hasGeometry/geo:asWKT ?a . %s ?x geo:hasGeometry/geo:asWKT ?w . FILTER(geof:sfIntersects(?a,?w))'

def ask(query):
    req = urllib.request.Request('https://qlever.dev/api/osm-planet', urllib.parse.urlencode({'query': PREFIX + query}).encode(), {'User-Agent': 'spot-dataset-build/1.0', 'Accept': 'text/tab-separated-values'})
    return urllib.request.urlopen(req, timeout=60).read().decode()

jobs = {}
places = [('leisure', v) for v in ('park', 'track', 'stadium', 'sports_centre', 'garden', 'nature_reserve', 'recreation_ground')] + [('landuse', 'recreation_ground'), ('place', 'square'), ('natural', 'beach')]
for k, v in places: jobs[f'{k}-{v}'] = 'SELECT DISTINCT ?x ?w WHERE { ' + INDONESIA % f'?x osmkey:{k} "{v}" .' + ' }'
jobs['named'] = 'SELECT DISTINCT ?x ?n ?w WHERE { ' + INDONESIA % '?x osmkey:name ?n . FILTER(REGEX(?n,"^(alun|lapangan|hutan kota|gor |gelora|taman kota|jogging|lintasan|sirkuit|velodrome)","i"))' + ' }'
jobs['lakes'] = 'SELECT DISTINCT ?x ?n ?w WHERE { ' + INDONESIA % '?x osmkey:natural "water" ; osmkey:name ?n . FILTER(REGEX(?n,"danau|situ|setu|embung|waduk|telaga|lake|kambang","i"))' + ' }'
for name, v in (('toilets', 'toilets'), ('water', 'drinking_water'), ('parking', 'parking')):
    jobs[name] = 'SELECT DISTINCT ?x (geof:centroid(?w) AS ?c) WHERE { ' + INDONESIA % f'?x osmkey:amenity "{v}" .' + ' }'
for v in ('footway', 'path', 'pedestrian', 'cycleway'): jobs['hw-' + v] = 'SELECT DISTINCT ?x ?w WHERE { ' + INDONESIA % f'?x osmkey:highway "{v}" .' + ' }'
jobs['cities'] = 'SELECT DISTINCT ?x ?n ?p ?w WHERE { ' + INDONESIA % 'VALUES ?p {"city" "town"} ?x osmkey:place ?p ; osmkey:name ?n .' + ' }'
keys = ' '.join('osmkey:' + k for k in ('name', 'lit', 'surface', 'opening_hours', 'fee', 'access', 'wikidata', 'sport', 'indoor'))
for name, cond in (('park', '?x osmkey:leisure "park" .'), ('rest', 'VALUES ?l {"track" "stadium" "sports_centre" "garden" "nature_reserve" "recreation_ground"} ?x osmkey:leisure ?l .'), ('other', '{?x osmkey:landuse "recreation_ground"} UNION {?x osmkey:place "square"} UNION {?x osmkey:natural "beach"} .')):
    jobs['tags-' + name] = 'SELECT DISTINCT ?x ?k ?v WHERE { ' + INDONESIA % (cond + ' ?x ?k ?v . VALUES ?k { ' + keys + ' }') + ' }'

# Yang paling menentukan lebih dulu. Kalau jatah habis, layanan menyebut waktu tunggunya dan kita patuhi.
last = ['hw-path', 'hw-pedestrian', 'hw-cycleway']
for name in [n for n in jobs if n not in last] + last:
    path = f'{D}/{name}.tsv'
    if os.path.exists(path) and os.path.getsize(path) > 100: continue
    for attempt in range(8):
        start = time.time()
        try:
            body = ask(jobs[name])
        except (urllib.error.URLError, TimeoutError) as e:
            wait = int((getattr(e, 'headers', None) or {}).get('Retry-After') or 45) + 2
            print(name, 'ditunda', wait, 'detik:', e, flush=True); time.sleep(wait); continue
        with open(path, 'w', encoding='utf-8') as f: f.write(body)
        took = time.time() - start
        print(name, body.count('\n') - 1, 'baris', round(took), 'detik', flush=True)
        time.sleep(max(6, took * 1.4)); break
    else: print(name, 'dilewati', flush=True)
