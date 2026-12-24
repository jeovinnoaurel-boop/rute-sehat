import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { stampOf } from '../tools/stamp.mjs';

test('cap versi mode offline cocok dengan isi berkas (kalau gagal: node tools/stamp.mjs)', () => {
  const { stamp, now } = stampOf();
  assert.equal(now, stamp);
});

test('semua modul app ikut tersimpan untuk mode offline', () => {
  const { shell } = stampOf();
  for (const f of readdirSync(new URL('../js/', import.meta.url))) assert.ok(shell.includes(`js/${f}`), `js/${f} belum ada di SHELL`);
});
