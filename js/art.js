// Gambar sampul untuk tempat yang belum punya foto, menurut jenis tempatnya.
import { svg } from './svg.js';

const SKIES = [['#4fa3cf', '#cfe9e6'], ['#7cb9cf', '#f0e3c4'], ['#5a78b8', '#f4bd93'], ['#3f93b5', '#d9ead0']];
const KIND = [
  [/lintasan|stadion|gelanggang|olahraga|jalur lari/, 'track'],
  [/pantai/, 'beach'],
  [/danau|sungai/, 'lake'],
  [/alun/, 'square'],
  [/lapangan/, 'field'],
  [/car free|jalan|boulevard|kampus/, 'road'],
  [/./, 'park'],
];
export const motifOf = (kind) => KIND.find(([test]) => test.test(kind))[1];

const tree = (x, y, s, tall = 0) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-3 0 -2-26H2L3 0Z" fill="#8a5c42"/>${tall
  ? '<ellipse cy="-46" rx="17" ry="30" fill="#2f8a58"/><ellipse cx="-4" cy="-53" rx="11" ry="20" fill="#4aa56c"/>'
  : '<circle cx="-13" cy="-35" r="15" fill="#2b7f52"/><circle cx="13" cy="-34" r="15" fill="#2b7f52"/><circle cy="-48" r="19" fill="#35925d"/><circle cx="-5" cy="-54" r="11" fill="#55b077"/>'}</g>`;
const hills = (n) => {
  const line = (y, wave, shift) => `M0 180V${y}${Array.from({ length: 17 }, (_, i) => `L${i * 20} ${(y - Math.sin(i / 2.6 + shift) * wave).toFixed(1)}`).join('')}V180Z`;
  return `<path d="${line(96, 11, n)}" fill="#8cc4b4"/><path d="${line(108, 7, n * 1.7)}" fill="#5fa98b"/>`;
};
const city = (n, y = 108) => Array.from({ length: 13 }, (_, i) => {
  const [a, b] = [(n * (i + 3) * 37) % 53, (n * (i + 5) * 17) % 9];
  return `<rect x="${i * 25 + b - 4}" y="${y - 22 - a}" width="${15 + b}" height="${22 + a}" fill="${i % 2 ? '#86b4b6' : '#a3c9c6'}"/>`;
}).join('');

const MOTIF = {
  park: (n) => `${hills(n)}<path d="M0 118H320V180H0Z" fill="#3f9565"/><path d="M118 180C132 152 196 150 176 130 170 122 160 120 158 117H165C170 120 186 124 194 132 218 152 176 158 178 180Z" fill="#eadcb8"/>${tree(48, 128, 0.72)}${tree(272, 130, 0.8, 1)}${tree(222, 126, 0.56)}${tree(104, 146, 1.05, n % 2)}${tree(302, 158, 1.15)}${tree(8, 160, 1.2, 1)}`,
  field: (n) => `${hills(n)}${[30, 72, 250, 292].map((x, i) => tree(x, 122, 0.5 + ((n + i) % 3) * 0.08, i % 2)).join('')}<path d="M0 118H320V180H0Z" fill="#46a06a"/><path d="M60 118H104L74 180H4ZM148 118H190L196 180H128ZM234 118H278L318 180H256Z" fill="#54ad76"/><path d="M36 172 78 126H242L284 172Z" fill="none" stroke="#fff" stroke-width="2.500" opacity=".9"/><path d="M130 126V100H190V126" fill="#fff" fill-opacity=".16" stroke="#fff" stroke-width="3.500" stroke-linejoin="round"/><path d="M140 126V101M150 126V101M160 126V101M170 126V101M180 126V101M131 109H189M131 118H189" stroke="#fff" stroke-width=".8" opacity=".6"/>`,
  square: (n) => `${city(n)}<path d="M0 108H320V180H0Z" fill="#4aa36d"/><path d="M0 146H320V160H0Z" fill="#eadcb8"/><path d="M140 180 150 108H170L180 180Z" fill="#eadcb8"/><ellipse cx="160" cy="146" rx="46" ry="13" fill="#eadcb8"/><ellipse cx="160" cy="145" rx="30" ry="8" fill="#3b8f5e"/><path d="M153 146 156 104H164L167 146Z" fill="#7b523b"/><path d="M104 96A24 24 0 0 1 124 62 32 32 0 0 1 188 54 26 26 0 0 1 216 92 20 20 0 0 1 188 108H128A18 18 0 0 1 104 96Z" fill="#2b7f52"/><path d="M122 82A20 20 0 0 1 144 58 26 26 0 0 1 184 64 26 26 0 0 0 150 78 26 26 0 0 0 122 82Z" fill="#4fa971"/>${tree(28, 140, 0.6)}${tree(290, 140, 0.6)}`,
  track: (n) => `${n % 2 ? city(n, 104) : hills(n)}<path d="M0 104H320V180H0Z" fill="#3f9565"/><path d="M84 104 96 82H224L236 104Z" fill="#dfe7e4"/><path d="M92 90H228M88 97H232" stroke="#9fb4b1" stroke-width="2"/><path d="M90 78 230 72V79L90 84Z" fill="#f4f7f5"/><ellipse cx="160" cy="143" rx="152" ry="35" fill="#c9553d"/>${[[139, 31], [126, 27], [113, 23]].map(([x, y]) => `<ellipse cx="160" cy="143" rx="${x}" ry="${y}" fill="none" stroke="#fff" stroke-width="1.600" opacity=".85"/>`).join('')}<ellipse cx="160" cy="142" rx="100" ry="19" fill="#4bab70"/><path d="M160 123V161" stroke="#fff" stroke-width="1.500" opacity=".7"/><ellipse cx="160" cy="142" rx="18" ry="5" fill="none" stroke="#fff" stroke-width="1.500" opacity=".7"/>`,
  lake: (n) => `${hills(n)}<path d="M0 112H320V180H0Z" fill="#3f9565"/>${tree(40, 124, 0.62)}${tree(84, 120, 0.5, 1)}${tree(236, 120, 0.52)}${tree(280, 124, 0.66, 1)}<path d="M22 150C20 126 98 118 170 120 246 120 306 130 304 152 302 172 230 176 158 176 84 176 24 174 22 150Z" fill="#eadcb8"/><path d="M36 150C36 131 100 125 168 126 240 126 291 134 290 151 288 166 226 169 158 169 92 169 38 166 36 150Z" fill="#5db4d6"/><path d="M36 150C36 131 100 125 168 126 240 126 291 134 290 151 250 138 90 138 36 150Z" fill="#8fd0e4"/><path d="M96 152H138M150 160H206M196 148H226" stroke="#fff" stroke-width="2.500" stroke-linecap="round" opacity=".7"/>${tree(14, 172, 1)}`,
  beach: () => `<path d="M0 98H320V150H0Z" fill="#3f9fc6"/><path d="M0 98H320V112H0Z" fill="#64b8d6"/><path d="M0 142C60 128 120 152 180 140 230 130 280 142 320 134V180H0Z" fill="#fff" opacity=".85"/><path d="M0 148C60 134 120 158 180 146 230 136 280 148 320 140V180H0Z" fill="#f0dcae"/><path d="M60 122H96M220 116H262M150 108H176" stroke="#fff" stroke-width="2.500" stroke-linecap="round" opacity=".6"/><path d="M196 172C200 140 192 112 176 88L183 85C201 110 209 140 206 172Z" fill="#8a5c42"/><g fill="#2f8a58"><path d="M178 88C160 70 134 72 122 92 142 84 160 86 178 90Z"/><path d="M178 88C166 58 144 46 122 54 146 60 164 72 176 90Z"/><path d="M178 88C184 60 206 46 230 54 208 60 192 72 182 90Z"/><path d="M178 88C200 72 226 78 236 98 216 88 198 88 180 92Z"/></g>`,
  road: (n) => `${city(n, 116)}<path d="M0 116H320V180H0Z" fill="#3f9565"/><path d="M128 116H192L286 180H34Z" fill="#5c6873"/><path d="M128 116H134L58 180H34ZM186 116H192L286 180H262Z" fill="#d9dfe0"/><path d="M158 118H162L163 128H157ZM156 134H164L166 148H154ZM153 155H167L170 180H150Z" fill="#fff"/>${tree(36, 142, 0.8)}${tree(284, 142, 0.8)}${tree(92, 122, 0.42)}${tree(228, 122, 0.42)}`,
};

export function artFor({ kind, name }) {
  const n = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7);
  const [top, low] = SKIES[n % SKIES.length];
  const id = `langit${n % SKIES.length}`;
  const node = svg('svg', { viewBox: '0 0 320 180', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true', class: 'art' });
  node.innerHTML = `<defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${top}"/><stop offset=".7" stop-color="${low}"/></linearGradient></defs><path d="M0 0H320V180H0Z" fill="url(#${id})"/><circle cx="${92 + (n % 130)}" cy="${34 + (n % 18)}" r="13" fill="#fff4cf"/>${MOTIF[motifOf(kind)](n % 11 + 1)}`;
  return node;
}
