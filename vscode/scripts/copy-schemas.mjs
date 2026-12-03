// The kit's JSON schemas go into the extension (contributes.jsonValidation): the map's and the answers'.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(root, 'schemas'), { recursive: true });
for (const f of ['infra.map.schema.json', 'answers.schema.json']) {
  copyFileSync(join(root, '..', 'infra', f), join(root, 'schemas', f));
}
console.log('schemas copied');
