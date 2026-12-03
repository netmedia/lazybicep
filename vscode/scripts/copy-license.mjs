// The repository's LICENSE goes into the .vsix (package.json: "SEE LICENSE IN LICENSE"); vsce needs it beside package.json.
import { copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
copyFileSync(join(root, '..', 'LICENSE'), join(root, 'LICENSE'));
console.log('license copied');
