// The committed lazybicep.vsix (install-vscode.exe installs it) is what the sources make: its version, its bundle,
// its schemas and its kit (initintoproject.ps1, infra/). Run after npm run vscode:prepublish (dist/, schemas/, kit/
// fresh); CI does. Text is compared without line endings (a checkout may have CRLF), the rest byte for byte.
// When it fails: cd vscode, npm run package, commit vscode/lazybicep.vsix.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const vsix = join(root, 'lazybicep.vsix');
const out = mkdtempSync(join(tmpdir(), 'lazybicep-vsix-'));
const problems = [];
try {
  // A .vsix is a zip: .NET's ZipFile on Windows, unzip elsewhere. Not Expand-Archive: started from PowerShell 7 (CI),
  // Windows PowerShell inherits its module path, loads 7's Archive module and fails.
  const zip = join(out, 'lazybicep.zip');
  copyFileSync(vsix, zip);
  if (process.platform === 'win32') execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory('${zip}', '${out}')`], { stdio: ['ignore', 'inherit', 'inherit'] });
  else execFileSync('unzip', ['-q', zip, '-d', out]);
  const ext = join(out, 'extension');
  const pkg = (dir) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  if (pkg(ext).version !== pkg(root).version) problems.push(`version ${pkg(ext).version}, the sources ${pkg(root).version}`);

  const files = (dir) => {
    const all = [];
    const walk = (d) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else all.push(relative(dir, p).replace(/\\/g, '/'));
      }
    };
    walk(dir);
    return all.sort();
  };
  const isText = (f) => /\.(js|json|ps1|psm1|md|bicep|txt|yml|yaml|cs)$/i.test(f);
  const same = (a, b, f) => {
    const x = readFileSync(a);
    const y = readFileSync(b);
    return isText(f) ? x.toString('utf8').replace(/\r\n/g, '\n') === y.toString('utf8').replace(/\r\n/g, '\n') : x.equals(y);
  };
  for (const part of ['dist', 'schemas', 'kit']) {
    const want = files(join(root, part)).filter((f) => !f.endsWith('.map'));
    const have = files(join(ext, part));
    for (const f of want.filter((f) => !have.includes(f))) problems.push(`${part}/${f}: not in the .vsix`);
    for (const f of have.filter((f) => !want.includes(f))) problems.push(`${part}/${f}: in the .vsix, not in the sources`);
    for (const f of want.filter((f) => have.includes(f))) if (!same(join(root, part, f), join(ext, part, f), f)) problems.push(`${part}/${f}: differs`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
if (problems.length) {
  console.error('vscode/lazybicep.vsix is not what the sources make:');
  for (const p of problems.slice(0, 30)) console.error(`  ${p}`);
  if (problems.length > 30) console.error(`  ... and ${problems.length - 30} more`);
  console.error('Make it again: cd vscode, npm run package, then commit vscode/lazybicep.vsix.');
  process.exit(1);
}
console.log('vscode/lazybicep.vsix is what the sources make.');
