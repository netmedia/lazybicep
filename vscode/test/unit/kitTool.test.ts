import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bundledKit, existingInfra, hasKit, initArgs, kitState, needsGenerate, workspaceAbove, workspaceRepos } from '../../src/kitTool';

const temps: string[] = [];
const temp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lazybicep-kittool-'));
  temps.push(d);
  return d;
};
afterEach(() => {
  for (const d of temps.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('the kit the extension carries', () => {
  it('kit/initintoproject.ps1 and kit/infra/kit.json give its version', () => {
    const ext = temp();
    fs.mkdirSync(path.join(ext, 'kit', 'infra'), { recursive: true });
    fs.writeFileSync(path.join(ext, 'kit', 'initintoproject.ps1'), '');
    fs.writeFileSync(path.join(ext, 'kit', 'infra', 'kit.json'), '﻿{ "name": "LazyBicep", "version": "0.4.1" }');
    expect(bundledKit(ext)).toEqual({ dir: path.join(ext, 'kit'), script: path.join(ext, 'kit', 'initintoproject.ps1'), version: '0.4.1' });
  });

  it('none without initintoproject.ps1 or a version (an extension built without npm run kit)', () => {
    const ext = temp();
    expect(bundledKit(ext)).toBeUndefined();
    fs.mkdirSync(path.join(ext, 'kit', 'infra'), { recursive: true });
    fs.writeFileSync(path.join(ext, 'kit', 'initintoproject.ps1'), '');
    fs.writeFileSync(path.join(ext, 'kit', 'infra', 'kit.json'), '{ "name": "LazyBicep" }');
    expect(bundledKit(ext)).toBeUndefined();
  });

  it("the build's copy (scripts/copy-kit.mjs) has every file of kit.json, naming.json and initintoproject.ps1", () => {
    const kit = path.join(__dirname, '..', '..', 'kit');
    if (!fs.existsSync(kit)) return; // npm run build makes it; vitest alone may run before
    const repo = path.join(__dirname, '..', '..', '..');
    const manifest = JSON.parse(fs.readFileSync(path.join(repo, 'infra', 'kit.json'), 'utf8').replace(/^﻿/, ''));
    for (const f of [...manifest.files, 'naming.json']) expect(fs.existsSync(path.join(kit, 'infra', f)), f).toBe(true);
    expect(fs.existsSync(path.join(kit, 'initintoproject.ps1'))).toBe(true);
    expect(fs.existsSync(path.join(kit, 'infra', 'infra.map.json'))).toBe(false);
  });
});

describe("a project's kit", () => {
  it('a folder has LazyBicep when infra/azure-setup.ps1 is there', () => {
    const p = temp();
    expect(hasKit(p)).toBe(false);
    fs.mkdirSync(path.join(p, 'infra'));
    fs.writeFileSync(path.join(p, 'infra', 'main.bicep'), '');
    expect(hasKit(p)).toBe(false);
    fs.writeFileSync(path.join(p, 'infra', 'azure-setup.ps1'), '');
    expect(hasKit(p)).toBe(true);
  });

  it("against the extension's: none, older, same, newer", () => {
    expect(kitState('', '0.4.1')).toBe('none');
    expect(kitState('0.3.1', '0.4.1')).toBe('older');
    expect(kitState('0.4.1', '0.4.1')).toBe('same');
    expect(kitState('0.5.0', '0.4.1')).toBe('newer');
  });

  it('what infra/ holds already (a Bicep of its own stays; the person is told)', () => {
    const p = temp();
    expect(existingInfra(p)).toEqual([]);
    fs.mkdirSync(path.join(p, 'infra'));
    fs.writeFileSync(path.join(p, 'infra', 'main.bicep'), '');
    fs.mkdirSync(path.join(p, 'infra', 'modules'));
    expect(existingInfra(p)).toEqual(['main.bicep', 'modules']);
  });
});

describe('initintoproject from the extension', () => {
  it('the target is <folder>/infra itself, so it asks nothing; -Update for an update', () => {
    expect(initArgs(path.join('C:', 'p'), false)).toEqual([path.join('C:', 'p', 'infra')]);
    expect(initArgs(path.join('C:', 'p'), true)).toEqual([path.join('C:', 'p', 'infra'), '-Update']);
    expect(initArgs(path.join('C:', 'ws'), false, 'workspace')).toEqual([path.join('C:', 'ws', 'infra'), '-Layout', 'workspace']);
  });

  it('after -Update: main.bicep changes with the new kit, or not', () => {
    expect(needsGenerate("  ! main.bicep changes with this kit: run .\\infra\\generate.ps1, then a dry run shows what that means in Azure.")).toBe(true);
    expect(needsGenerate('  ✓ main.bicep is still what the map makes.')).toBe(false);
  });
});

describe('a Netmedia workspace (deploy groups)', () => {
  const repo = (dir: string) => fs.mkdirSync(path.join(dir, '.git'), { recursive: true });

  it("its repositories: the git repositories one level down, or workspace.json's (but its own '.')", () => {
    const ws = temp();
    repo(path.join(ws, 'backend'));
    repo(path.join(ws, 'clientapps'));
    fs.mkdirSync(path.join(ws, 'docs'));
    expect(workspaceRepos(ws)).toEqual(['backend', 'clientapps']);
    fs.writeFileSync(path.join(ws, 'workspace.json'), JSON.stringify({ repos: [{ path: '.' }, { path: 'API' }, { path: 'ClientApps\\' }] }));
    expect(workspaceRepos(ws)).toEqual(['API', 'ClientApps']);
  });

  it('a repository is no workspace (its submodules neither); a repository in one finds it', () => {
    const ws = temp();
    repo(path.join(ws, 'backend'));
    repo(path.join(ws, 'backend', 'sub'));
    expect(workspaceRepos(path.join(ws, 'backend'))).toEqual([]);
    expect(workspaceAbove(path.join(ws, 'backend'))).toBeUndefined(); // one repository only, no workspace.json
    repo(path.join(ws, 'clientapps'));
    expect(workspaceAbove(path.join(ws, 'backend'))).toBe(ws);
    expect(workspaceAbove(ws)).toBeUndefined(); // the workspace itself
  });

  it('a single-repo workspace.json beside one repository marks the workspace', () => {
    const ws = temp();
    repo(path.join(ws, 'app'));
    fs.writeFileSync(path.join(ws, 'workspace.json'), '{ "repos": [{ "path": "app" }] }');
    expect(workspaceAbove(path.join(ws, 'app'))).toBe(ws);
  });
});
