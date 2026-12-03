// The kit into the extension (kit/): initintoproject.ps1 and the files of infra/kit.json, plus the starting
// naming.json, the same layout as this repository. "Add LazyBicep to this project" and "Update the kit" run that
// initintoproject.ps1, so the extension needs no clone of LazyBicep.
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(root, '..');
const to = join(root, 'kit');
const manifest = JSON.parse(readFileSync(join(repo, 'infra', 'kit.json'), 'utf8').replace(/^﻿/, ''));
rmSync(to, { recursive: true, force: true });
mkdirSync(join(to, 'infra'), { recursive: true });
copyFileSync(join(repo, 'initintoproject.ps1'), join(to, 'initintoproject.ps1'));
for (const f of [...manifest.files, 'naming.json']) {
  const from = join(repo, 'infra', f);
  if (statSync(from).isDirectory()) cpSync(from, join(to, 'infra', f), { recursive: true });
  else copyFileSync(from, join(to, 'infra', f));
}
console.log(`kit ${manifest.version} copied`);
