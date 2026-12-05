// What the setup view, the project page and the catalog show: the project read from its files (the map, naming.json,
// the answers, the catalog) and -Validate's report. Read only; no vscode import: unit-tested with the fixtures.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'jsonc-parser';
import { ValidateResult } from './problems';

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const records = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isRecord) : []);
const readJson = (file: string): unknown => {
  try {
    return parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch {
    return undefined;
  }
};

// The layers resources are shown in, by kind. A kind of the project's own catalog that isn't here: Other.
export type Layer = 'apps' | 'hosting' | 'data' | 'identity' | 'monitoring' | 'other';
export const LAYERS: { id: Layer; title: string }[] = [
  { id: 'apps', title: 'Apps' },
  { id: 'hosting', title: 'Hosting' },
  { id: 'data', title: 'Data and messaging' },
  { id: 'identity', title: 'Identity and secrets' },
  { id: 'monitoring', title: 'Monitoring' },
  { id: 'other', title: 'Other' },
];
const LAYER_OF: Record<string, Layer> = {
  appService: 'apps', functionApp: 'apps', containerApp: 'apps', staticWebApp: 'apps',
  resourceGroup: 'hosting', appServicePlan: 'hosting', flexPlan: 'hosting', containerAppsEnvironment: 'hosting', containerRegistry: 'hosting', frontDoor: 'hosting',
  sqlServer: 'data', sqlDatabase: 'data', storage: 'data', blobContainer: 'data', storageQueue: 'data', serviceBus: 'data', eventGridSubscription: 'data', appConfiguration: 'data',
  keyVault: 'identity', appIdentity: 'identity', entraDeployApp: 'identity',
  logAnalytics: 'monitoring', appInsights: 'monitoring',
};
export const layerOf = (kind: string): Layer => LAYER_OF[kind] ?? 'other';
const ICON_OF: Record<string, string> = {
  appService: 'server', functionApp: 'server', containerApp: 'package', staticWebApp: 'globe', resourceGroup: 'folder', appServicePlan: 'server', flexPlan: 'server',
  containerAppsEnvironment: 'package', containerRegistry: 'package', frontDoor: 'globe', sqlServer: 'database', sqlDatabase: 'database', storage: 'database',
  blobContainer: 'folder', storageQueue: 'queue', serviceBus: 'queue', eventGridSubscription: 'plug', appConfiguration: 'gear', keyVault: 'key', appIdentity: 'shield',
  entraDeployApp: 'shield', logAnalytics: 'chart', appInsights: 'chart',
};
export const iconOf = (kind: string): string => ICON_OF[kind] ?? 'package';

export interface ResourceInfo {
  key: string;
  title: string;
  kind: string;
  layer: Layer;
  identity: string;
  runtime: string;
  healthCheckPath: string;
  deploy: { workflow: string; source: string; after: string[] } | undefined;
  size: { answer: string; label: string } | undefined;
  owner: string; // an identity or a plan made with an app: that app
}

export interface ConnectionInfo {
  from: string;
  to: string[];
  kind: string;
  what: string;
  roles: string[];
}

export interface GroupInfo {
  key: string;
  name: string;
  folder: string;
  repo: string;
  apps: string[];
}

export interface EnvInfo {
  abbr: string;
  full: string; // its GitHub environment
  saved: boolean; // infra/environments/<env>.json
  complete: boolean | undefined; // -Validate's: undefined until it ran
  open: string[];
  answers: { done: number; total: number };
  subscription: string;
  location: string;
  repo: string;
  branch: string;
  budget: string;
  names: Record<string, string>;
  sizes: Record<string, string>; // answer -> value
  groupBranches: Record<string, string>; // a deploy group's own branch here
  groupClientIds: Record<string, string>; // a deploy group's app registration here
}

export interface KindInfo {
  kind: string;
  title: string;
  about: string;
  addable: boolean;
  layer: Layer;
  needs: string[]; // the kinds it is on or uses (requires)
  asks: string[]; // what Add resource asks for it, as the catalog says
  creates: string[]; // what it brings along (an identity, a plan)
}

export interface ProjectInfo {
  root: string;
  hasMap: boolean;
  name: string;
  description: string;
  kit: string;
  resources: ResourceInfo[];
  connections: ConnectionInfo[];
  groups: GroupInfo[];
  envs: EnvInfo[];
  catalog: KindInfo[];
}

export function readProject(root: string, report?: ValidateResult): ProjectInfo {
  const infra = path.join(root, 'infra');
  const mapFile = path.join(infra, 'infra.map.json');
  const hasMap = fs.existsSync(mapFile);
  const m = hasMap ? readJson(mapFile) : undefined;
  const map = isRecord(m) ? m : {};
  const project = isRecord(map.project) ? map.project : {};
  const kitRaw = readJson(path.join(infra, 'kit.json'));
  const resources: ResourceInfo[] = records(map.resources)
    .filter((r) => typeof r.key === 'string')
    .map((r) => {
      const deploy = isRecord(r.deploy) ? { workflow: str(r.deploy.workflow), source: str(r.deploy.source), after: strings(r.deploy.after) } : undefined;
      const size = isRecord(r.size) ? { answer: str(r.size.answer), label: str(r.size.label) } : undefined;
      return {
        key: str(r.key),
        title: str(r.title) || str(r.key),
        kind: str(r.kind),
        layer: layerOf(str(r.kind)),
        identity: str(r.identity),
        runtime: str(r.runtime),
        healthCheckPath: str(r.healthCheckPath),
        deploy,
        size,
        owner: str(r.owner),
      };
    });
  const connections: ConnectionInfo[] = records(map.connections)
    .filter((c) => typeof c.from === 'string')
    .map((c) => ({ from: str(c.from), to: str(c.to).split('|').filter(Boolean), kind: str(c.kind), what: str(c.what), roles: [...strings(c.roles), ...strings(c.dbRoles)] }));
  const groups: GroupInfo[] = records(map.deployGroups)
    .filter((g) => typeof g.key === 'string')
    .map((g) => ({ key: str(g.key), name: str(g.name) || str(g.key), folder: str(g.folder) || '.', repo: str(g.repo), apps: strings(g.apps) }));
  return {
    root,
    hasMap,
    name: str(project.name) || path.basename(root),
    description: str(project.description),
    kit: isRecord(kitRaw) ? str(kitRaw.version) : '',
    resources,
    connections,
    groups,
    envs: readEnvironments(infra, report),
    catalog: readCatalog(infra),
  };
}

// The environments of naming.json, in its order, each with its answers when it has them.
function readEnvironments(infra: string, report?: ValidateResult): EnvInfo[] {
  const naming = readJson(path.join(infra, 'naming.json'));
  const named = isRecord(naming) && isRecord(naming.environments) ? naming.environments : {};
  const dir = path.join(infra, 'environments');
  return Object.entries(named).map(([abbr, full]) => {
    const file = path.join(dir, `${abbr}.json`);
    const saved = fs.existsSync(file);
    const raw = saved ? readJson(file) : undefined;
    const a = isRecord(raw) ? raw : {};
    const r = report?.environments[abbr];
    const open = r?.missing ?? [];
    const names = isRecord(a.names) ? Object.fromEntries(Object.entries(a.names).map(([k, v]) => [k, str(v)])) : {};
    const sizes: Record<string, string> = {};
    for (const [k, v] of Object.entries(a)) if (typeof v === 'string' && k !== '$schema') sizes[k] = v;
    const groupBranches: Record<string, string> = {};
    const groupClientIds: Record<string, string> = {};
    if (isRecord(a.deployGroups))
      for (const [k, v] of Object.entries(a.deployGroups))
        if (isRecord(v)) {
          if (str(v.branch)) groupBranches[k] = str(v.branch);
          if (str(v.clientId)) groupClientIds[k] = str(v.clientId);
        }
    return {
      abbr,
      full: str(full) || abbr,
      saved,
      complete: saved && r ? r.complete : undefined,
      open,
      answers: answerCount(a, open),
      subscription: str(a.subscriptionId),
      location: str(a.location),
      repo: str(a.repo),
      branch: str(a.branch),
      budget: str(a.budget),
      names,
      sizes,
      groupBranches,
      groupClientIds,
    };
  });
}

// An environment's answers as a share: the answers file's own values (not the names or the groups) and how many of
// them are open (-Validate's list, those without a dot). lazybicep counts the same way (Get-AnswerCount).
export function answerCount(answers: Json, open: string[]): { done: number; total: number } {
  const total = Object.entries(answers).filter(([k, v]) => k !== '$schema' && typeof v === 'string').length;
  const top = open.filter((o) => !o.split(':')[0].includes('.')).length;
  return { done: Math.max(0, total - top), total };
}

// The catalog's kinds (infra/catalog/*.json): what each is, what it needs, what Add resource asks for it.
function readCatalog(infra: string): KindInfo[] {
  const dir = path.join(infra, 'catalog');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json') && f !== 'roles.json')
    .map((f) => readJson(path.join(dir, f)))
    .filter((k): k is Json => isRecord(k) && typeof k.kind === 'string')
    .map((k) => {
      const title = str(k.title) || str(k.kind);
      const fill = (s: string) => s.replace(/<title>/g, `the new ${title}`).replace(/<app>/g, 'each app');
      const needs = records(k.requires).map((r) => str(r.kind)).filter(Boolean);
      const asks = [
        ...records(k.questions).map((q) => fill(str(q.label) || str(q.question))),
        ...records(k.requires).map((r) => fill(str(r.question))),
        ...(isRecord(k.users) ? [fill(str(k.users.question))] : []),
      ].filter(Boolean);
      return {
        kind: str(k.kind),
        title,
        about: str(k.about),
        addable: k.addable === true,
        layer: layerOf(str(k.kind)),
        needs,
        asks,
        creates: records(k.creates).map((c) => str(c.kind)).filter(Boolean),
      };
    })
    .sort((a, b) => LAYERS.findIndex((l) => l.id === a.layer) - LAYERS.findIndex((l) => l.id === b.layer) || a.title.localeCompare(b.title));
}

// -Cost -Json (infra/UI-PROTOCOL.md, "JSON modes"): each environment's estimate.
export interface CostRow {
  what: string;
  amount: string;
  key: string;
  size: string;
  value: number | null;
}
export interface EnvCost {
  ghEnv: string;
  currency: string;
  source: string;
  live: boolean;
  rows: CostRow[];
  total: number;
  totalAmount: string;
  budget: string;
}
export function parseCostOutput(stdout: string): Record<string, EnvCost> {
  const text = stdout.replace(/^﻿/, '').trim();
  const start = text.indexOf('{');
  if (start < 0) throw new Error(`-Cost printed no JSON: ${text.slice(0, 200)}`);
  const raw: unknown = JSON.parse(text.slice(start));
  if (!isRecord(raw)) throw new Error('-Cost: not an object');
  if (raw.ok === false) throw new Error(str(raw.error) || '-Cost stopped');
  const envs = isRecord(raw.environments) ? raw.environments : {};
  const out: Record<string, EnvCost> = {};
  for (const [env, v] of Object.entries(envs)) {
    if (!isRecord(v)) continue;
    const rows = (Array.isArray(v.rows) ? v.rows : [v.rows]).filter(isRecord).map((r) => ({
      what: str(r.what),
      amount: str(r.amount),
      key: str(r.key),
      size: str(r.size),
      value: typeof r.value === 'number' ? r.value : null,
    }));
    out[env] = {
      ghEnv: str(v.ghEnv) || env,
      currency: str(v.currency),
      source: str(v.source),
      live: v.live === true,
      rows,
      total: typeof v.total === 'number' ? v.total : 0,
      totalAmount: str(v.totalAmount) || (typeof v.total === 'number' ? v.total.toFixed(2) : ''),
      budget: str(v.budget),
    };
  }
  return out;
}
