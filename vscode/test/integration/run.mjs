// The extension in a real VS Code (@vscode/test-electron): a project with this repository's kit, the demo's map
// and its test answers, opened as the workspace. Offline: -Validate -NoBuild only, never Azure.
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTests } from '@vscode/test-electron';

const here = dirname(fileURLToPath(import.meta.url));
const ext = join(here, '..', '..');
const repo = join(ext, '..');
const project = mkdtempSync(join(tmpdir(), 'lazybicep-vscode-'));
try {
  cpSync(join(repo, 'infra'), join(project, 'infra'), { recursive: true });
  cpSync(join(ext, 'test', 'fixtures', 'infra.map.json'), join(project, 'infra', 'infra.map.json'));
  mkdirSync(join(project, 'infra', 'environments'), { recursive: true });
  cpSync(join(ext, 'test', 'fixtures', 'test.json'), join(project, 'infra', 'environments', 'test.json'));
  await runTests({
    extensionDevelopmentPath: ext,
    extensionTestsPath: join(here, 'suite.cjs'),
    launchArgs: [project, '--disable-extensions', '--skip-welcome', '--skip-release-notes'],
  });
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  rmSync(project, { recursive: true, force: true });
}
