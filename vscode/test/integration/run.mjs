// The extension in a real VS Code (@vscode/test-electron): a project with this repository's kit, the demo's map
// and its test answers, opened as the workspace. Offline: the fake az and gh of tests/fakes are first on the PATH
// (every call logged, nothing reaches Azure or GitHub); the suite never starts.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTests } from '@vscode/test-electron';

const here = dirname(fileURLToPath(import.meta.url));
const ext = join(here, '..', '..');
const repo = join(ext, '..');
const base = mkdtempSync(join(tmpdir(), 'lazybicep-vscode-'));
const project = join(base, 'shop');
try {
  cpSync(join(repo, 'infra'), join(project, 'infra'), { recursive: true });
  rmSync(join(project, 'infra', 'main.bicep'), { force: true });
  cpSync(join(ext, 'test', 'fixtures', 'infra.map.json'), join(project, 'infra', 'infra.map.json'));
  mkdirSync(join(project, 'infra', 'environments'), { recursive: true });
  cpSync(join(ext, 'test', 'fixtures', 'test.json'), join(project, 'infra', 'environments', 'test.json'));
  execFileSync('git', ['-C', project, 'init', '-q']);
  execFileSync('git', ['-C', project, 'remote', 'add', 'origin', 'https://github.com/contoso/shop.git']);
  await runTests({
    extensionDevelopmentPath: ext,
    extensionTestsPath: join(here, 'suite.cjs'),
    launchArgs: [project, '--disable-extensions', '--skip-welcome', '--skip-release-notes'],
    extensionTestsEnv: {
      PATH: `${join(repo, 'tests', 'fakes')}${delimiter}${process.env.PATH}`,
      LAZYBICEP_FAKE_LOG: join(base, 'fake-calls.log'),
    },
  });
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  rmSync(base, { recursive: true, force: true });
}
