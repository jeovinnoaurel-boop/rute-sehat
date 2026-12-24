// Memberi cap versi pada sw.js dari isi berkasnya. Jalankan sebelum merilis: node tools/stamp.mjs
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const file = new URL('sw.js', root);

export function stampOf(text = readFileSync(file, 'utf8')) {
  const shell = [...text.match(/SHELL = \[(.*?)\]/s)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const hash = createHash('sha256');
  for (const name of shell) {
    const body = readFileSync(new URL(name === './' ? 'index.html' : name, root));
    // Akhir baris Windows dan Unix dianggap sama.
    hash.update(name).update(/\.(gz|png)$/.test(name) ? body : body.toString('utf8').replaceAll('\r', ''));
  }
  hash.update(text.replaceAll('\r', '').replace(/rute-sehat-\w{8}/, ''));
  return { stamp: hash.digest('hex').slice(0, 8), shell, now: text.match(/rute-sehat-(\w{8})/)[1] };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = readFileSync(file, 'utf8');
  const { stamp } = stampOf(text);
  writeFileSync(file, text.replace(/rute-sehat-\w{8}/, `rute-sehat-${stamp}`));
  console.log(`rute-sehat-${stamp}`);
}
