# Rute Sehat

PWA yang mencari jam paling nyaman untuk jalan, lari, atau sepedaan, lalu membuat rute memutar.

Jalankan dari folder ini: `python -m http.server 5174`, buka http://localhost:5174
Tes logika: `npm test`

- `js/score.js`: skor per jam, kebiasaan, dan pemilihan jam. Bobotnya tebakan awal, ubah di sini.
- `js/route.js`: pembuatan rute, jalan berulang, tanjakan, GPX.
- `js/app.js`: tampilan dan pengambilan data.
- `js/advice.js`: jawaban berangkat sekarang atau tunggu, alasan, dan batas waktunya.
- `js/sky.js`: warna langit. `js/figure.js`: figur pelari. `js/air.js`: meter AQI.
- `js/spots.js`: daftar tempat lari populer, tambahkan kotamu di sini. `js/spot-photos.js`: fotonya, dipilih manual.
- `js/photos.js`: foto di dekat rute dari Wikimedia Commons, selalu dengan kredit.
- `sw.js`: membuka app saat offline. Peta dan rute tetap butuh internet.

Di iPhone, lokasi GPS dan mode offline butuh alamat HTTPS.
Open-Meteo gratis untuk nonkomersial. Server rute FOSSGIS dibatasi 1 permintaan per detik dan bukan untuk trafik besar.
