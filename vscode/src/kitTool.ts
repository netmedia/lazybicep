// The kit the extension carries (kit/: initintoproject.ps1 and infra/, copied at build by scripts/copy-kit.mjs) and
// initintoproject run from it: into a folder without LazyBicep (Add LazyBicep to this project), or -Update in a
// project whose kit is older (Update the kit). No vscode import.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { KitRun, runKit } from './kit';
import { compareVersions, readKitVersion } from './project';

export interface BundledKit {
  dir: string;
  script: string; // kit/initintoproject.ps1
  version: string; // kit/infra/kit.json
}

export function bundledKit(extensionPath: string): BundledKit | undefined {
  const dir = path.join(extensionPath, 'kit');
  const script = path.join(dir, 'initintoproject.ps1');
  const manifest = path.join(dir, 'infra', 'kit.json');
  if (!fs.existsSync(script) || !fs.existsSync(manifest)) return undefined;
  const version = readKitVersion(fs.readFileSync(manifest, 'utf8'));
  return version ? { dir, script, version } : undefined;
}

// A folder has LazyBicep when its infra/ has the setup (initintoproject's own test).
export function hasKit(folder: string): boolean {
  return fs.existsSync(path.join(folder, 'infra', 'azure-setup.ps1'));
}

// The project's kit against the extension's: none (no infra/kit.json), older, same, newer.
export type KitState = 'none' | 'older' | 'same' | 'newer';
export function kitState(project: string, bundled: string): KitState {
  if (!project) return 'none';
  const c = compareVersions(project, bundled);
  return c < 0 ? 'older' : c > 0 ? 'newer' : 'same';
}

// What infra/ already holds that isn't the kit's (a project's own Bicep, say): they stay, but a person should know
// before the kit goes in next to them.
export function existingInfra(folder: string): string[] {
  const dir = path.join(folder, 'infra');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return [];
  return fs.readdirSync(dir).sort();
}

// The repositories of a Netmedia workspace, initintoproject's rule: workspace.json's repos (but the workspace's own
// '.'), else the git repositories one level down. None for a repository (its submodules are no workspace).
export function workspaceRepos(dir: string): string[] {
  const file = path.join(dir, 'workspace.json');
  if (fs.existsSync(file)) {
    try {
      const ws = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')) as { repos?: { path?: string }[] };
      const listed = (ws.repos ?? []).map((r) => String(r?.path ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')).filter((p) => p && p !== '.');
      if (listed.length) return listed;
    } catch {
      // not JSON: the folders decide
    }
  }
  if (fs.existsSync(path.join(dir, '.git'))) return [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, '.git'))).map((e) => e.name);
  } catch {
    return [];
  }
  return names.sort();
}

// A repository inside a workspace: the workspace's folder (a workspace.json there, or two repositories or more).
export function workspaceAbove(folder: string): string | undefined {
  if (!fs.existsSync(path.join(folder, '.git')) || workspaceRepos(folder).length) return undefined;
  const parent = path.dirname(folder);
  if (!parent || parent === folder) return undefined;
  return fs.existsSync(path.join(parent, 'workspace.json')) || workspaceRepos(parent).length >= 2 ? parent : undefined;
}

// Where the kit goes: in the repository, or in the workspace above the solution's repositories (deploy groups).
export type Layout = 'repo' | 'workspace';

// initintoproject.ps1 <folder>\infra [-Layout ...] [-Update]: the target is the infra folder itself and the layout
// given, so it asks nothing.
export function initArgs(folder: string, update: boolean, layout?: Layout): string[] {
  return [path.join(folder, 'infra'), ...(layout ? ['-Layout', layout] : []), ...(update ? ['-Update'] : [])];
}

export function runInit(folder: string, shell: string, kit: BundledKit, update: boolean, layout?: Layout): Promise<KitRun> {
  return runKit(folder, shell, kit.script, initArgs(folder, update, layout), 120_000);
}

// After -Update: initintoproject says so when main.bicep is no longer what the map makes with the new kit.
export function needsGenerate(output: string): boolean {
  return /main\.bicep changes with this kit/.test(output);
}
