// The views: the setup (the side bar), the catalog (its own view), the project page (an editor). Each is drawn from
// the project's files (model.ts, pages.ts) and drawn again when they change; a click runs a LazyBicep command or
// changes what the page shows. Nothing here changes the project itself: the commands do.
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { EnvCost, Layer, ProjectInfo, readProject } from './model';
import { CostState, Frame, ProjectView, Tab, TABS, renderCatalog, renderProject, renderSetup } from './pages';
import { ValidateResult } from './problems';

const nonce = () => randomBytes(16).toString('base64');
const isTab = (t: unknown): t is Tab => TABS.some((x) => x.id === t);

// The commands a page may run: LazyBicep's own, and the Problems panel.
export function allowedCommand(c: unknown): c is string {
  return typeof c === 'string' && (/^lazybicep\.[A-Za-z]+$/.test(c) || c === 'workbench.actions.view.problems');
}

// The web links a page may open: Netmedia's site and GitHub (a deploy run).
export function allowedWeb(u: unknown): u is string {
  return typeof u === 'string' && /^https:\/\/(netmedia\.agency|github\.com)(\/|$)/.test(u);
}

export interface ProjectOptions {
  tab?: Tab;
  layer?: Layer;
  env?: string;
}

type Message = { run?: unknown; args?: unknown; web?: unknown; msg?: Record<string, unknown> };

export class Views implements vscode.Disposable {
  private root: string | undefined;
  private info: ProjectInfo | undefined;
  private setupView: vscode.WebviewView | undefined;
  private catalogView: vscode.WebviewView | undefined;
  private panel: vscode.WebviewPanel | undefined;
  private selected = ''; // the environment chosen in the setup view
  private filter: 'all' | 'map' = 'all';
  private kind = ''; // the catalog's kind opened
  private view: ProjectView = { tab: 'resources', env: '', open: [], cost: { state: 'idle' } };
  private readonly subs: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly version: string,
    private readonly report: () => ValidateResult | undefined,
    private readonly cost: () => Promise<Record<string, EnvCost>>,
  ) {
    this.subs.push(
      vscode.window.registerWebviewViewProvider('lazybicep.setup', { resolveWebviewView: (v) => this.resolve(v, 'setup') }),
      vscode.window.registerWebviewViewProvider('lazybicep.catalog', { resolveWebviewView: (v) => this.resolve(v, 'catalog') }),
    );
  }

  dispose(): void {
    this.panel?.dispose();
    this.subs.forEach((s) => s.dispose());
  }

  // The project folder (once the kit is there): read and drawn.
  setRoot(root: string): void {
    this.root = root;
    this.refresh();
  }

  project(): ProjectInfo | undefined {
    return this.info;
  }

  // The files changed (a save, a run, -Validate): read again and every view drawn again. The prices too, after a
  // run (the sizes may have changed): read again when the Costs tab is shown next.
  refresh(prices = false): void {
    this.info = this.root ? readProject(this.root, this.report()) : undefined;
    const p = this.info;
    if (p) {
      const saved = p.envs.filter((e) => e.saved);
      if (!p.envs.some((e) => e.abbr === this.selected)) this.selected = (saved.find((e) => e.complete) ?? saved[0] ?? p.envs[0])?.abbr ?? '';
      if (!saved.some((e) => e.abbr === this.view.env)) this.view.env = saved.some((e) => e.abbr === this.selected) ? this.selected : (saved[0]?.abbr ?? '');
    }
    if (prices) this.view.cost = { state: 'idle' };
    this.draw();
  }

  // The project page, opened (or brought forward) at a tab.
  openProject(o: ProjectOptions = {}): void {
    if (!this.info?.hasMap) {
      void vscode.window.showInformationMessage('LazyBicep: this project has no map yet: New project starts it.');
      return;
    }
    if (o.tab && isTab(o.tab)) this.view.tab = o.tab;
    this.view.layer = o.layer;
    if (o.env && this.info.envs.some((e) => e.abbr === o.env && e.saved)) this.view.env = o.env;
    if (!this.panel) {
      const panel = vscode.window.createWebviewPanel('lazybicep.project', this.info.name, vscode.ViewColumn.Active, { enableScripts: true, localResourceRoots: [] });
      panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'lazybicep.svg');
      panel.onDidDispose(() => {
        if (this.panel === panel) this.panel = undefined;
      });
      panel.webview.onDidReceiveMessage((m: Message) => this.receive('project', m));
      this.panel = panel;
    } else this.panel.reveal();
    this.drawProject();
  }

  // The catalog at a kind, as a click on it opens it (the screenshots).
  catalogAt(kind: string): void {
    this.kind = kind;
    this.draw();
  }

  // A page's own message, as its click sends it (the screenshots).
  message(which: 'setup' | 'catalog' | 'project', msg: Record<string, unknown>): void {
    this.receive(which, { msg });
  }

  // The HTML a view shows now (the tests read it).
  html(which: 'setup' | 'catalog' | 'project'): string {
    const f: Frame = { nonce: 'test', cspSource: 'test', version: this.version };
    if (which === 'setup') return renderSetup(this.info, this.state(), this.selected, f);
    if (which === 'catalog') return renderCatalog(this.info, this.filter, this.kind, f);
    return this.info ? renderProject(this.info, this.view, f) : '';
  }

  private state(): 'noKit' | 'noMap' | 'ok' {
    return !this.root || !this.info ? 'noKit' : this.info.hasMap ? 'ok' : 'noMap';
  }

  private frame(w: vscode.Webview): Frame {
    return { nonce: nonce(), cspSource: w.cspSource, version: this.version };
  }

  private resolve(v: vscode.WebviewView, which: 'setup' | 'catalog'): void {
    v.webview.options = { enableScripts: true, localResourceRoots: [] };
    if (which === 'setup') this.setupView = v;
    else this.catalogView = v;
    v.onDidDispose(() => {
      if (which === 'setup' && this.setupView === v) this.setupView = undefined;
      if (which === 'catalog' && this.catalogView === v) this.catalogView = undefined;
    });
    v.webview.onDidReceiveMessage((m: Message) => this.receive(which, m));
    this.draw();
  }

  private draw(): void {
    if (this.setupView) this.setupView.webview.html = renderSetup(this.info, this.state(), this.selected, this.frame(this.setupView.webview));
    if (this.catalogView) this.catalogView.webview.html = renderCatalog(this.info, this.filter, this.kind, this.frame(this.catalogView.webview));
    this.drawProject();
  }

  private drawProject(): void {
    if (!this.panel) return;
    if (!this.info?.hasMap) {
      this.panel.dispose();
      return;
    }
    this.panel.title = this.info.name;
    this.panel.webview.html = renderProject(this.info, this.view, this.frame(this.panel.webview));
    // Scrolled to a layer once.
    this.view.layer = undefined;
    if (this.view.tab === 'costs' && this.view.cost.state === 'idle') void this.loadCost();
  }

  private async loadCost(): Promise<void> {
    this.view.cost = { state: 'loading' };
    this.drawProject();
    let next: CostState;
    try {
      const data = await this.cost();
      next = { state: 'ok', data, at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) };
    } catch (e) {
      next = { state: 'error', error: (e as Error).message };
    }
    this.view.cost = next;
    this.drawProject();
  }

  private receive(which: 'setup' | 'catalog' | 'project', m: Message): void {
    if (allowedWeb(m.web)) {
      void vscode.env.openExternal(vscode.Uri.parse(m.web));
      return;
    }
    if (m.run !== undefined) {
      if (!allowedCommand(m.run)) return;
      const args = Array.isArray(m.args) ? m.args : [];
      // Drawn again when the command returns (the clicked button's spinner ends then).
      void Promise.resolve(vscode.commands.executeCommand(m.run, ...args)).then(
        () => this.draw(),
        (e: Error) => {
          void vscode.window.showErrorMessage(`LazyBicep: ${e.message}`);
          this.draw();
        },
      );
      return;
    }
    const msg = m.msg;
    if (!msg) return;
    if (which === 'setup' && typeof msg.select === 'string') {
      this.selected = msg.select;
      if (this.info?.envs.some((e) => e.abbr === msg.select && e.saved)) this.view.env = msg.select;
      this.draw();
    } else if (which === 'catalog') {
      if (msg.filter === 'all' || msg.filter === 'map') this.filter = msg.filter;
      if (typeof msg.select === 'string') this.kind = this.kind === msg.select ? '' : msg.select;
      this.draw();
    } else if (which === 'project') {
      if (isTab(msg.tab)) this.view.tab = msg.tab;
      if (typeof msg.env === 'string') this.view.env = msg.env;
      if (typeof msg.open === 'string') this.view.open = this.view.open.includes(msg.open) ? this.view.open.filter((k) => k !== msg.open) : [...this.view.open, msg.open];
      if (msg.cost === 'refresh') this.view.cost = { state: 'idle' };
      this.drawProject();
    }
  }
}

// A catalog kind's own file: its Bicep module, else its JSON.
export function catalogFile(root: string, kind: string): string | undefined {
  if (!/^[A-Za-z0-9]+$/.test(kind)) return undefined;
  for (const ext of ['.bicep', '.json']) {
    const f = path.join(root, 'infra', 'catalog', kind + ext);
    if (fs.existsSync(f)) return f;
  }
  return undefined;
}
