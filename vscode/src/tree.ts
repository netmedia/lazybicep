// The "Project" view: the environments (complete or with open answers), the map's resources with their
// connections, the deploy groups with their apps, the catalog's kinds.
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ValidateResult } from './problems';
import { CatalogKind, DeployGroup, MapModel, linksOf, readCatalogKind, readMap } from './project';

type Node =
  | { type: 'group'; id: 'environments' | 'resources' | 'deployGroups' | 'catalog' }
  | { type: 'deployGroup'; group: DeployGroup }
  | { type: 'app'; key: string; kind: string; group: string }
  | { type: 'environment'; env: string }
  | { type: 'resource'; key: string; kind: string }
  | { type: 'link'; from: string; direction: 'out' | 'in'; other: string; kind: string }
  | { type: 'kind'; kind: CatalogKind };

export class ProjectTree implements vscode.TreeDataProvider<Node> {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private report: ValidateResult | undefined;

  constructor(private readonly root: string) {}

  refresh(): void {
    this.changed.fire(undefined);
  }

  setReport(report: ValidateResult): void {
    this.report = report;
    this.refresh();
  }

  map(): MapModel {
    const f = path.join(this.root, 'infra', 'infra.map.json');
    return fs.existsSync(f) ? readMap(fs.readFileSync(f, 'utf8')) : { name: '', resources: [], connections: [], deployGroups: [] };
  }

  environments(): string[] {
    const dir = path.join(this.root, 'infra', 'environments');
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort() : [];
  }

  kinds(): CatalogKind[] {
    const dir = path.join(this.root, 'infra', 'catalog');
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json') && f !== 'roles.json')
      .map((f) => readCatalogKind(fs.readFileSync(path.join(dir, f), 'utf8')))
      .filter((k): k is CatalogKind => !!k)
      .sort((a, b) => a.kind.localeCompare(b.kind));
  }

  getChildren(node?: Node): Node[] {
    if (!node) {
      if (!fs.existsSync(path.join(this.root, 'infra', 'infra.map.json'))) return [];
      return [
        { type: 'group', id: 'environments' },
        { type: 'group', id: 'resources' },
        { type: 'group', id: 'deployGroups' },
        { type: 'group', id: 'catalog' },
      ];
    }
    if (node.type === 'group' && node.id === 'environments') return this.environments().map((env) => ({ type: 'environment', env }));
    if (node.type === 'group' && node.id === 'resources') return this.map().resources.map((r) => ({ type: 'resource', key: r.key, kind: r.kind }));
    if (node.type === 'group' && node.id === 'deployGroups') return this.map().deployGroups.map((group) => ({ type: 'deployGroup', group }));
    if (node.type === 'deployGroup') {
      const kinds = new Map(this.map().resources.map((r) => [r.key, r.kind]));
      return node.group.apps.map((key) => ({ type: 'app', key, kind: kinds.get(key) ?? '', group: node.group.key }));
    }
    if (node.type === 'group' && node.id === 'catalog') return this.kinds().map((kind) => ({ type: 'kind', kind }));
    if (node.type === 'resource') return linksOf(this.map(), node.key).map((l) => ({ type: 'link', from: node.key, ...l }));
    return [];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    switch (node.type) {
      case 'group': {
        const label = { environments: 'Environments', resources: 'Resources', deployGroups: 'Deploy groups', catalog: 'Catalog' }[node.id];
        const none = node.id === 'deployGroups' && !this.map().deployGroups.length;
        const state = none ? vscode.TreeItemCollapsibleState.None : node.id === 'catalog' ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.Expanded;
        const item = new vscode.TreeItem(label, state);
        item.id = node.id;
        if (node.id === 'deployGroups') {
          item.contextValue = 'deployGroups';
          if (none) {
            item.description = 'none: one repository';
            item.tooltip = 'Every app deploys from this repository. New deploy group: the apps of another repository (a backend, client apps) deploy from there.';
          }
        }
        return item;
      }
      case 'deployGroup': {
        const g = node.group;
        const item = new vscode.TreeItem(g.name, g.apps.length ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None);
        item.id = `deployGroup:${g.key}`;
        item.description = g.repo;
        item.tooltip = `${g.key}: ${g.repo}, folder ${g.folder}
Its workflows in ${g.folder}/.github/workflows, deploy-${g.key}.yml deploys all of its apps.`;
        item.iconPath = new vscode.ThemeIcon('repo');
        item.contextValue = 'deployGroup';
        return item;
      }
      case 'app': {
        const item = new vscode.TreeItem(node.key);
        item.id = `deployGroup:${node.group}:${node.key}`;
        item.description = node.kind;
        item.iconPath = new vscode.ThemeIcon('rocket');
        item.command = { command: 'lazybicep.openResource', title: 'Open in the map', arguments: [node.key] };
        item.contextValue = 'deployApp';
        return item;
      }
      case 'environment': {
        const item = new vscode.TreeItem(node.env);
        const r = this.report?.environments[node.env];
        const open = r ? r.missing.length : undefined;
        item.description = r === undefined ? '' : open ? `${open} open` : 'complete';
        item.iconPath = new vscode.ThemeIcon(r === undefined ? 'circle-outline' : open ? 'warning' : 'pass');
        item.tooltip = r && open ? r.missing.join('\n') : `infra/environments/${node.env}.json`;
        item.contextValue = 'environment';
        item.command = { command: 'vscode.open', title: 'Open', arguments: [vscode.Uri.file(path.join(this.root, 'infra', 'environments', `${node.env}.json`))] };
        return item;
      }
      case 'resource': {
        const hasLinks = linksOf(this.map(), node.key).length > 0;
        const item = new vscode.TreeItem(node.key, hasLinks ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
        item.description = node.kind;
        item.iconPath = new vscode.ThemeIcon('symbol-class');
        item.command = { command: 'lazybicep.openResource', title: 'Open in the map', arguments: [node.key] };
        item.contextValue = 'resource';
        return item;
      }
      case 'link': {
        const item = new vscode.TreeItem(`${node.direction === 'out' ? '→' : '←'} ${node.other}`);
        item.description = node.kind;
        item.tooltip = node.direction === 'out' ? `${node.from} uses ${node.other} (${node.kind})` : `${node.other} uses ${node.from} (${node.kind})`;
        item.command = { command: 'lazybicep.openResource', title: 'Open in the map', arguments: [node.other] };
        return item;
      }
      case 'kind': {
        const item = new vscode.TreeItem(node.kind.kind);
        item.description = node.kind.title;
        item.tooltip = node.kind.about;
        item.iconPath = new vscode.ThemeIcon('package');
        if (node.kind.addable) item.contextValue = 'kind';
        return item;
      }
    }
  }
}
