import test from 'node:test';
import assert from 'node:assert/strict';
import { nameOf } from '../js/place.js';

test('nama lokasi memakai kecamatan dan kota yang sebenarnya', () => {
  const cases = [
    [{ suburb: 'Lebak Siliwangi', district: 'Coblong', city: 'Kota Bandung' }, 'Coblong, Bandung'],
    [{ village: 'Kebayoran Lama Selatan', suburb: 'Kebayoran Lama', city_district: 'Jakarta Selatan', city: 'Daerah Khusus Ibukota Jakarta' }, 'Kebayoran Lama, Jakarta Selatan'],
    [{ village: 'Gelora', suburb: 'Tanah Abang', city: 'Jakarta Pusat' }, 'Tanah Abang, Jakarta Pusat'],
    [{ suburb: 'BSD City', municipality: 'Pagedangan', county: 'Kabupaten Tangerang' }, 'Pagedangan, Kab. Tangerang'],
    [{ municipality: 'Kemiri', county: 'Kabupaten Tangerang' }, 'Kemiri, Kab. Tangerang'],
    [{ municipality: 'Batuceper', city: 'Kota Tangerang' }, 'Batuceper, Tangerang'],
    [{ suburb: 'Ubud', town: 'Ubud', region: 'Gianyar', state: 'Bali' }, 'Ubud, Gianyar'],
    [{ hamlet: 'Jatiwinangun', city: 'Purwokerto', county: 'Banyumas' }, 'Jatiwinangun, Purwokerto'],
    [{ village: 'Manggungjaya', town: 'Karawang', state: 'Jawa Barat' }, 'Manggungjaya, Karawang'],
    [{}, ''],
  ];
  for (const [address, want] of cases) assert.equal(nameOf(address), want);
});
