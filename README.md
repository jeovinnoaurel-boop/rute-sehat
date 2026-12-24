# Rute Sehat

PWA yang mencari jam paling nyaman untuk jalan, lari, atau sepedaan, lalu membuat rute memutar.

Jalankan dari folder ini: `python -m http.server 5174`, buka http://localhost:5174
Tes logika: `npm test`

- `js/score.js`: skor per jam, kebiasaan, dan pemilihan jam. Bobotnya tebakan awal, ubah di sini.
- `js/route.js`: pembuatan rute, jalan berulang, tanjakan, GPX.
- `js/app.js`: tampilan dan pengambilan data.
- `js/advice.js`: jawaban berangkat sekarang atau tunggu, alasan, dan batas waktunya.
- `js/sky.js`: warna langit. `js/art.js`: gambar sampul menurut jenis tempat. `js/svg.js`: pembuat elemen SVG. `js/air.js`: meter AQI.
- `js/place.js`: nama kecamatan dan kota dari koordinat GPS (Nominatim).
- `js/locate.js`: posisi perangkat dan akurasinya. Laptop tanpa GPS menebak posisi dari Wi-Fi dan bisa salah tempat, jadi app menandainya sebagai tebakan. Titik yang dibetulkan orangnya disimpan di `localStorage` (`rute-sehat:betul`) dan hanya dipakai kalau tebakannya sama lagi.
- `data/areas.json`: kecamatan untuk panel Lokasi, lengkap di Jabodetabek dan kota besar di Jawa, sebagian di daerah lain, dibuat `python tools/fetch-areas.py` (butuh numpy) dari OpenStreetMap lewat QLever. Layanannya membatasi pemakaian per jam. Kalau ditolak, jalankan lagi nanti: bagian yang sudah didapat tersimpan di `data-osm`.
- `data/spots.json`: tempat lari se-Indonesia, dibuat skrip, jangan diedit tangan. `js/spots.js`: pencarian, saringan, dan urutannya. `js/spot-photos.js`: foto tempat dari Wikimedia Commons, dilihat satu per satu, wajib ada pemotret dan lisensi. Kalau tempatnya belum punya foto sendiri, dipakai foto jalan di dekatnya dari KartaView (CC BY-SA 4.0, kredit "© Grab and KartaView Contributors"). Foto Google Maps tidak boleh disalin, jadi halaman tempat hanya menautkannya. `js/spot-shapes.js`: bentuk trek untuk kartu tempat populer yang belum punya foto sendiri, dibuat `node tools/build-shapes.mjs`.
- Halaman tempat memakai `trackOf()` di `js/planner.js` untuk mencari satu putaran trek. "Pakai trek ini" menyimpannya di `localStorage` (`rute-sehat:track`) sebagai rute aktif. Langkah dihitung `stepsFor()` di `js/route.js`: perkiraan untuk tinggi badan sekitar 165 cm.
- `js/photos.js`: foto di dekat rute dari Wikimedia Commons, selalu dengan kredit.
- `sw.js`: menyajikan app dari simpanan, jadi langsung terbuka dan jalan saat offline. Peta dan rute tetap butuh internet. **Setiap kali berkas app berubah, jalankan `node tools/stamp.mjs` sebelum commit.** Tanpa itu pengguna lama tidak menerima versi barunya, dan `npm test` akan gagal mengingatkan.

Di iPhone, lokasi GPS dan mode offline butuh alamat HTTPS.
Open-Meteo gratis untuk nonkomersial. Rute dihitung di perangkat dari ubin jalan OpenFreeMap (`js/tiles.js`, `js/planner.js`), jadi tidak bergantung pada server rute.

## Logo

Sumbernya di `tools/logo`. Buka `ikon.html` (semua ukuran) dan `ikon-penuh.html` (ikon Android yang dipotong sistem) di jendela 1024 x 1024, ambil gambarnya, lalu kecilkan ke `icons/`.

## Memperbarui daftar tempat

1. Tambah tempat populer di `tools/populer.txt`, lengkap dengan tautan artikelnya.
2. `python tools/fetch-spots.py data-osm` mengambil data OpenStreetMap, 15 sampai 40 menit karena mengikuti jatah layanannya.
3. `python tools/build-spots.py data-osm` menyusun `data/spots.json`. Butuh `pip install shapely`.

"Populer" berarti disebut artikel lokal. OpenStreetMap tidak punya data keramaian. Data tempat © kontributor OpenStreetMap, lisensi ODbL.

## Tampilan 3D

- `js/person.js`: orang 3D, pepohonan, dan lintasan di halaman depan, digambar langsung dengan WebGL2. Ketajamannya turun sendiri kalau HP-nya lambat. `js/runner.js`: rangka, gerakan lari, jalan, dan sepeda, serta pemuat modelnya.
- `data/runner.bin.gz`: model karakternya, dipahat `tools/build-runner.py` (butuh numpy dan scikit-image) dan tidak memakai berkas model dari luar. Ubah bentuknya di skrip itu, lalu jalankan `python tools/build-runner.py`.
- `js/scene.js`: layar peta 3D untuk rute (MapLibre, gedung dari OpenFreeMap, ketinggian dari Terrain Tiles di AWS).
- `js/sun.js`: posisi matahari dan arah bayangan, dihitung di perangkat.

Batasnya: bayangan hanya dari gedung, gedung tanpa data tinggi digambar 5 m, dan medan dibuat 1,5 kali lebih curam.
