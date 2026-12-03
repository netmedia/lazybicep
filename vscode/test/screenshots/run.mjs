// The developer guide's VS Code screenshots (docs/images/vscode-*.png) from the Contoso Shop demo: a real VS Code
// (@vscode/test-electron) with this repository's kit, the demo's map and its test answers, driven by shots.cjs
// through the extension's own commands. Offline: the fake az and gh of tests/fakes are first on the PATH (nothing
// reaches Azure or GitHub), and nothing is ever started. Each screen is captured through Electron's debugging port
// (Chrome DevTools Protocol, Page.captureScreenshot), so the window may be covered by others.
//   npm run screenshots              -> ../docs/images
//   node test/screenshots/run.mjs <folder>
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTests } from '@vscode/test-electron';

const here = dirname(fileURLToPath(import.meta.url));
const ext = join(here, '..', '..');
const repo = join(ext, '..');
const out = resolve(process.argv[2] || join(repo, 'docs', 'images'));
const port = 9333;
const base = mkdtempSync(join(tmpdir(), 'lazybicep-shots-'));
const project = join(base, 'contoso-shop');
// A project without LazyBicep yet (its code only): the view offers Add LazyBicep to this project.
const plain = join(base, 'contoso-web');
try {
  mkdirSync(join(plain, 'src'), { recursive: true });
  writeFileSync(join(plain, 'README.md'), '# Contoso Web\n');
  writeFileSync(join(plain, 'src', 'Program.cs'), 'var app = WebApplication.CreateBuilder(args).Build();\napp.Run();\n');
  execFileSync('git', ['-C', plain, 'init', '-q']);
  cpSync(join(repo, 'infra'), join(project, 'infra'), { recursive: true });
  rmSync(join(project, 'infra', 'main.bicep'), { force: true });
  cpSync(join(ext, 'test', 'fixtures', 'infra.map.json'), join(project, 'infra', 'infra.map.json'));
  mkdirSync(join(project, 'infra', 'environments'), { recursive: true });
  cpSync(join(ext, 'test', 'fixtures', 'test.json'), join(project, 'infra', 'environments', 'test.json'));
  execFileSync('git', ['-C', project, 'init', '-q']);
  execFileSync('git', ['-C', project, 'remote', 'add', 'origin', 'https://github.com/contoso/shop.git']);
  // A clean, light VS Code: no welcome page, no chat, no tips; the same look on every machine.
  const settings = {
    'workbench.colorTheme': 'Default Light Modern',
    'workbench.startupEditor': 'none',
    'workbench.tips.enabled': false,
    'workbench.secondarySideBar.defaultVisibility': 'hidden',
    'chat.disableAIFeatures': true,
    'window.commandCenter': false,
    'window.zoomLevel': 0,
    'editor.minimap.enabled': false,
    'editor.stickyScroll.enabled': false,
    'editor.fontSize': 13,
    'git.enabled': false,
    'telemetry.telemetryLevel': 'off',
    'update.mode': 'none',
    'extensions.ignoreRecommendations': true,
    'security.workspace.trust.enabled': false,
  };
  mkdirSync(out, { recursive: true });
  // Two sets, each in its own VS Code: the project without LazyBicep (plain), then the demo (demo).
  for (const [set, folder] of [['plain', plain], ['demo', project]]) {
    const userData = join(base, `user-data-${set}`);
    mkdirSync(join(userData, 'User'), { recursive: true });
    writeFileSync(join(userData, 'User', 'settings.json'), JSON.stringify(settings, null, 2));
    await runTests({
      extensionDevelopmentPath: ext,
      extensionTestsPath: join(here, 'shots.cjs'),
      launchArgs: [folder, '--disable-extensions', '--skip-welcome', '--skip-release-notes', `--user-data-dir=${userData}`, `--remote-debugging-port=${port}`],
      extensionTestsEnv: {
        PATH: `${join(repo, 'tests', 'fakes')}${delimiter}${process.env.PATH}`,
        LAZYBICEP_FAKE_LOG: join(base, 'fake-calls.log'),
        LAZYBICEP_SHOTS_OUT: out,
        LAZYBICEP_SHOTS_PORT: String(port),
        LAZYBICEP_SHOTS_SET: set,
      },
    });
  }
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  rmSync(base, { recursive: true, force: true });
}
