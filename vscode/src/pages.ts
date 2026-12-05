// The pages: the setup view (the side bar), the project page (the editor, with tabs), the catalog (its own view).
// Each is HTML from the project (model.ts); a click sends a command with its arguments (ui.run) or the page's own
// message (ui.msg). No vscode import: unit-tested as HTML.
import { ConnectionInfo, EnvCost, EnvInfo, GroupInfo, KindInfo, LAYERS, Layer, ProjectInfo, ResourceInfo, iconOf } from './model';
import { act, brand, esc, icon, meter, msg, page, run, stat, title } from './ui';

export type Tab = 'resources' | 'connections' | 'environments' | 'groups' | 'costs';
export const TABS: { id: Tab; title: string }[] = [
  { id: 'resources', title: 'Resources' },
  { id: 'connections', title: 'Connections' },
  { id: 'environments', title: 'Environments' },
  { id: 'groups', title: 'Deploy groups' },
  { id: 'costs', title: 'Costs' },
];

export interface Frame {
  nonce: string;
  cspSource: string;
  version: string; // the extension's, in the banner
}

const apps = (p: ProjectInfo) => p.resources.filter((r) => r.deploy);
const setUp = (p: ProjectInfo) => p.envs.filter((e) => e.saved);
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

// An environment's state: complete, n open, not set up (unknown until -Validate ran).
function envState(e: EnvInfo): { icon: string; cls: string; text: string; chip: string; chipCls: string } {
  if (!e.saved) return { icon: 'circle', cls: 'off', text: 'not set up', chip: 'NOT SET UP', chipCls: 'off' };
  if (e.complete === true) return { icon: 'pass', cls: 'ok', text: 'complete', chip: '✓ COMPLETE', chipCls: 'ok' };
  if (e.complete === false) return { icon: 'warning', cls: 'warn', text: `${plural(e.open.length, 'answer')} open`, chip: `${e.open.length} OPEN`, chipCls: 'warn' };
  return { icon: 'circle', cls: 'muted', text: 'answers saved', chip: 'SAVED', chipCls: 'off' };
}

// The actions an environment's state offers.
function envActions(e: EnvInfo): string {
  const a = { env: e.abbr };
  if (!e.saved) return act('add', `Set up ${e.abbr}: prepare its answers`, run('lazybicep.prepareAnswers', [a]));
  const plan = act('eye', `Show the plan of ${e.abbr}`, run('lazybicep.showPlan', [a]));
  if (e.complete === false) return act('edit', `Prepare the answers of ${e.abbr}`, run('lazybicep.prepareAnswers', [a])) + plan;
  return plan + act('play', `Start ${e.abbr} (each change asked)`, run('lazybicep.startInteractive', [a])) + act('rocket', `Deploy the apps to ${e.abbr}`, run('lazybicep.deploy', [a]));
}

// --- The setup view ----------------------------------------------------------------------------------------------

const SETUP_CSS = `
html, body { height: 100%; }
body { display: flex; flex-direction: column; background: var(--vscode-sideBar-background); }
main { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px 12px 20px; }
footer { flex: none; padding: 6px 12px 12px 20px; }
.head { display: flex; align-items: center; gap: 8px; } .head h2 { margin: 0; font-size: 1.1em; font-weight: 600; } .head .ico { width: 16px; height: 16px; }
.sub { margin-left: 24px; } .sub .path { font-family: var(--vscode-editor-font-family); font-size: .9em; color: var(--vscode-descriptionForeground); }
.tools { display: flex; align-items: center; justify-content: space-between; margin: 10px 0; }
.progress { margin: 0 0 10px; }
.empty { padding: 12px 0; line-height: 1.5; } .empty p { margin: 0 0 10px; }
`;

export type SetupState = 'noKit' | 'noMap' | 'ok';

export function renderSetup(p: ProjectInfo | undefined, state: SetupState, selected: string, f: Frame): string {
  let body: string;
  if (state === 'noKit' || !p) {
    body = `<div class="empty"><p>This folder has no LazyBicep yet: its Azure infrastructure isn't kept in a map here.</p>
<button class="btn" ${run('lazybicep.addKit')}>${icon('add')}Add LazyBicep to this project</button>
<p class="muted" style="margin-top:10px">Copies the LazyBicep kit into infra/ and lazybicep.exe into the folder. Then New project starts the map. Nothing in Azure changes.</p></div>`;
  } else if (state === 'noMap') {
    body = `<div class="empty"><p>This project has no map yet (infra/infra.map.json).</p>
<button class="btn" ${run('lazybicep.newProject')}>${icon('add')}New project</button>
<p class="muted" style="margin-top:10px">Its resources from an analysis of the solution, from Azure, from a Bicep template or a spec, or one by one from the catalog. Nothing in Azure changes until a start.</p></div>`;
  } else body = setupBody(p, selected);
  return page({ title: 'LazyBicep', css: SETUP_CSS, body: `<main>${body}</main><footer>${brand(f.version)}</footer>`, nonce: f.nonce, cspSource: f.cspSource });
}

function setupBody(p: ProjectInfo, selected: string): string {
  const envs = p.envs;
  const saved = setUp(p);
  const complete = saved.filter((e) => e.complete === true).length;
  const open = saved.filter((e) => e.complete === false).length;
  const repos = p.groups.length || 1;
  let h = `<div class="head">${icon('lb')}<h2>${esc(p.name)}</h2></div>`;
  h += `<div class="sub"><div class="dots">${complete ? `<span class="pill done">${complete} complete</span>` : ''}${open ? `<span class="pill open">${open} open</span>` : ''}${
    !complete && !open ? `<span class="pill none">${saved.length ? 'answers saved' : 'no environment set up'}</span>` : ''
  }</div><div class="path">infra/infra.map.json${p.kit ? ` · kit ${esc(p.kit)}` : ''}</div></div>`;
  h += `<div class="tools"><button class="btn" ${run('lazybicep.openProject')}>${icon('eye')}Open the project</button><span class="icons">${act('pass', 'Validate', run('lazybicep.validate'))}${act('gear', 'Generate main.bicep and the workflows', run('lazybicep.generate'))}${act('refresh', 'Refresh', run('lazybicep.refresh'))}</span></div>`;
  h += `<div class="progress"><div class="bar"><span>${saved.length} of ${envs.length} environments set up</span><span>${envs.length ? Math.round((100 * saved.length) / envs.length) : 0}%</span></div>${meter(saved.length, envs.length)}</div>`;
  h += `<div class="stats">${stat(p.resources.length, 'resources')}${stat(apps(p).length, 'apps')}${stat(repos, repos === 1 ? 'repository' : 'repositories')}</div>`;

  h += `<div class="section">${title('Environments', `${saved.length} of ${envs.length}`)}`;
  for (const e of envs) {
    const s = envState(e);
    h += `<div class="row${e.abbr === selected ? ' sel' : ''}" tabindex="0" title="${esc(`${e.abbr}: ${e.full}`)}" ${msg({ select: e.abbr })} data-nobusy="1">${icon(s.icon, s.cls)}<b>${esc(e.abbr)}</b><span class="grow d">${esc(s.text)}</span><span class="icons">${envActions(e)}</span></div>`;
  }
  h += '</div>';

  const conns = p.connections.reduce((n, c) => n + c.to.length, 0);
  h += `<div class="section">${title('The map', `${plural(p.resources.length, 'resource')} · ${plural(conns, 'connection')}`)}`;
  for (const l of LAYERS) {
    const rs = p.resources.filter((r) => r.layer === l.id);
    if (!rs.length) continue;
    h += `<div class="row" tabindex="0" title="${esc(rs.map((r) => r.key).join(', '))}" ${run('lazybicep.openProject', [{ tab: 'resources', layer: l.id }])}>${icon('layers', 'muted')}<span class="grow">${esc(l.title)}</span><span class="n">${rs.length}</span></div>`;
  }
  h += `<div class="actions" style="margin-top:8px"><button class="btn" ${run('lazybicep.addResource')}>${icon('add')}Add resource</button></div></div>`;

  h += `<div class="section">${title('Deploy groups', p.groups.length ? plural(p.groups.length, 'repository', 'repositories') : 'one repository')}`;
  if (!p.groups.length) {
    const e = p.envs.find((x) => x.abbr === selected) ?? saved[0];
    h += `<div class="row" ${run('lazybicep.openProject', [{ tab: 'groups' }])}>${icon('repo', 'muted')}<b>${esc(e?.repo || 'this repository')}</b><span class="grow d">all ${plural(apps(p).length, 'app')}</span><span class="icons">${act('add', 'New deploy group', run('lazybicep.newGroup'))}</span></div>`;
  } else
    for (const g of p.groups)
      h += `<div class="row" title="${esc(`${g.key}: ${g.repo}, folder ${g.folder}`)}" ${run('lazybicep.openProject', [{ tab: 'groups' }])}>${icon('repo', 'muted')}<b>${esc(g.name)}</b><span class="grow d">${esc(g.repo)} · ${plural(g.apps.length, 'app')}</span><span class="icons">${act('rocket', `Deploy ${g.name}`, run('lazybicep.deployGroup', [{ group: g, env: selected }]))}</span></div>`;
  h += '</div>';
  return h;
}

// --- The project page --------------------------------------------------------------------------------------------

const PROJECT_CSS = `
body { padding: 0 40px 40px; }
.pagehead { position: sticky; top: 0; background: var(--vscode-editor-background); z-index: 2; padding-top: 14px; }
.pagehead .h { display: flex; align-items: center; gap: 10px; font-size: 1.15em; font-weight: 600; } .pagehead .h .ico { width: 18px; height: 18px; } .pagehead .h .muted { font-weight: 400; font-size: .87em; }
.tabs { display: flex; gap: 22px; margin-top: 12px; border-bottom: 1px solid var(--vscode-panel-border); }
.tab { padding: 0 0 7px; color: var(--vscode-descriptionForeground); border-bottom: 2px solid transparent; cursor: pointer; background: none; border-top: 0; border-left: 0; border-right: 0; font: inherit; }
.tab:hover { color: var(--vscode-foreground); } .tab.on { color: var(--vscode-foreground); border-bottom-color: var(--vscode-focusBorder); }
.toolbar { display: flex; align-items: center; gap: 4px; padding: 6px 0; border-bottom: 1px solid var(--vscode-panel-border); flex-wrap: wrap; }
.toolbar .grow { flex: 1; } .toolbar .note { color: var(--vscode-descriptionForeground); }
.envs { display: inline-flex; gap: 4px; align-items: center; } .envs .chip { cursor: pointer; border: 1px solid transparent; }
.envs .chip.on { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
.envs .chip:not(.on) { background: transparent; border-color: var(--vscode-panel-border); color: var(--vscode-foreground); font-weight: 400; }
.doc { max-width: 1040px; padding-top: 6px; }
.doc h3 { font-size: 1.15em; margin: 18px 0 6px; font-weight: 600; }
.card .nm { font-family: var(--vscode-editor-font-family); font-size: .9em; color: var(--vscode-descriptionForeground); }
.card .src { display: inline-flex; gap: 4px; align-items: center; white-space: nowrap; }
.uses { display: flex; flex-wrap: wrap; gap: 2px 14px; } .uses span { white-space: nowrap; } .uses .ico { color: var(--vscode-textLink-foreground); width: 14px; height: 14px; margin-right: 4px; }
table.grid { border-collapse: collapse; width: 100%; background: var(--vscode-editor-background); border: 1px solid var(--vscode-panel-border); margin-top: 10px; }
table.grid th { text-align: left; font-size: 11px; font-weight: 700; text-transform: uppercase; padding: 7px 12px; border-bottom: 1px solid var(--vscode-panel-border); background: var(--vscode-sideBar-background); }
table.grid td { padding: 6px 12px; border-bottom: 1px solid var(--vscode-panel-border); vertical-align: top; }
table.grid .r { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
table.grid .sz { font-family: var(--vscode-editor-font-family); font-size: .9em; color: var(--vscode-descriptionForeground); }
table.grid tr.tot td { font-weight: 600; background: var(--vscode-sideBar-background); border-bottom: 0; }
table.grid td .ico { margin-right: 8px; color: var(--vscode-descriptionForeground); }
.budgets { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; margin-top: 10px; }
.budgets .card { margin: 0; padding: 10px 14px; } .budgets .k { display: flex; align-items: center; gap: 8px; font-weight: 600; }
.budgets .big { font-size: 1.5em; font-weight: 600; margin: 4px 0 8px; } .budgets .big span { font-size: .6em; font-weight: 400; color: var(--vscode-descriptionForeground); }
.note { color: var(--vscode-descriptionForeground); font-size: .92em; margin-top: 8px; line-height: 1.5; }
.empty { padding: 30px 0; color: var(--vscode-descriptionForeground); }
.envl { line-height: 26px; display: flex; gap: 8px; align-items: center; } .envl b { width: 44px; font-weight: 600; }
.app { line-height: 22px; } .app .ico { color: var(--vscode-textLink-foreground); margin-right: 4px; }
`;

export interface CostState {
  state: 'idle' | 'loading' | 'ok' | 'error';
  data?: Record<string, EnvCost>;
  error?: string;
  at?: string; // when the prices were read
}

export interface ProjectView {
  tab: Tab;
  env: string; // the environment names are shown for, a deploy deploys to
  layer?: Layer; // scrolled to
  open: string[]; // the opened resource cards
  cost: CostState;
}

export function renderProject(p: ProjectInfo, v: ProjectView, f: Frame): string {
  const counts: Record<Tab, string> = {
    resources: `${p.resources.length}`,
    connections: `${p.connections.reduce((n, c) => n + c.to.length, 0)}`,
    environments: `${setUp(p).length}`,
    groups: p.groups.length ? `${p.groups.length}` : '',
    costs: '',
  };
  let h = `<div class="pagehead"><div class="h">${icon('lb')}${esc(p.name)} <span class="muted">infra/infra.map.json${p.kit ? ` · kit ${esc(p.kit)}` : ''}</span></div>`;
  h += `<div class="tabs" role="tablist">${TABS.map((t) => `<button class="tab${t.id === v.tab ? ' on' : ''}" role="tab" aria-selected="${t.id === v.tab}" ${msg({ tab: t.id })} data-nobusy="1">${esc(t.title)}${counts[t.id] ? ` (${counts[t.id]})` : ''}</button>`).join('')}</div>`;
  const body = { resources: resourcesTab, connections: connectionsTab, environments: environmentsTab, groups: groupsTab, costs: costsTab }[v.tab](p, v);
  h += `<div class="toolbar">${body.tools}</div></div><div class="doc">${body.html}</div>`;
  const script = v.layer ? `document.getElementById(${JSON.stringify('layer-' + v.layer)})?.scrollIntoView();` : '';
  return page({ title: p.name, css: PROJECT_CSS, body: h, nonce: f.nonce, cspSource: f.cspSource, script });
}

function envSwitch(p: ProjectInfo, v: ProjectView, label: string): string {
  const saved = setUp(p);
  if (!saved.length) return '';
  return `<span class="note">${esc(label)}</span><span class="envs">${saved.map((e) => `<button class="chip${e.abbr === v.env ? ' on' : ''}" ${msg({ env: e.abbr })} data-nobusy="1">${esc(e.abbr)}</button>`).join('')}</span>`;
}

function resourcesTab(p: ProjectInfo, v: ProjectView): { tools: string; html: string } {
  const tools =
    act('add', 'Add resource', run('lazybicep.addResource'), true) +
    act('gear', 'Generate', run('lazybicep.generate'), true) +
    act('pass', 'Validate', run('lazybicep.validate'), true) +
    act('trash', 'Remove resource', run('lazybicep.removeResource'), true) +
    `<span class="grow"></span>${envSwitch(p, v, 'names in')}${act('code', 'The map (infra/infra.map.json)', run('lazybicep.openResource', ['']))}`;
  if (!p.resources.length) return { tools, html: `<div class="empty">The map has no resources yet: Add resource takes one from the catalog.</div>` };
  const env = p.envs.find((e) => e.abbr === v.env);
  let h = '';
  for (const l of LAYERS) {
    const rs = p.resources.filter((r) => r.layer === l.id);
    if (!rs.length) continue;
    h += `<h3 id="layer-${l.id}">${esc(l.title)}</h3>`;
    for (const r of rs) h += resourceCard(p, r, env, v.open.includes(r.key));
  }
  return { tools, html: h };
}

function resourceCard(p: ProjectInfo, r: ResourceInfo, env: EnvInfo | undefined, open: boolean): string {
  const name = env?.names[r.key] ?? '';
  const nameText = name ? esc(name) : env?.saved ? '<span class="off">named by the next dry run</span>' : '';
  let h = `<div class="card${open ? ' sel' : ''}"><a class="top" href="#" ${msg({ open: r.key })} data-nobusy="1" aria-expanded="${open}">${icon(iconOf(r.kind))}<span class="k">${esc(r.key)}</span><span class="t">${esc(r.title)} · ${esc(r.kind)}</span><span class="grow"></span><span class="nm">${nameText}</span><span class="src" ${run('lazybicep.openResource', [r.key])} title="Open in the map">${icon('code')}Source</span></a>`;
  if (open) {
    const out = p.connections.filter((c) => c.from === r.key);
    const into = p.connections.filter((c) => c.to.includes(r.key));
    const rows: string[] = [];
    if (r.runtime || r.healthCheckPath) rows.push(kv('runtime', `${esc(r.runtime)}${r.healthCheckPath ? ` · health check ${esc(r.healthCheckPath)}` : ''}`));
    if (r.identity) rows.push(kv('identity', esc(r.identity)));
    if (r.size && env?.sizes[r.size.answer]) rows.push(kv('size', `${esc(env.sizes[r.size.answer])} <span class="muted">in ${esc(env.abbr)}</span>`));
    if (out.length) rows.push(kv('uses', `<span class="uses">${out.map((c) => c.to.map((t) => `<span>${icon('arrow')}${esc(t)} <span class="muted">${esc(connLabel(c))}</span></span>`).join('')).join('')}</span>`));
    if (into.length) rows.push(kv('used by', `<span class="uses">${into.map((c) => `<span>${esc(c.from)} <span class="muted">${esc(connLabel(c))}</span></span>`).join('')}</span>`));
    if (r.deploy) rows.push(kv('deploy', `<span class="mono">${esc(r.deploy.workflow)}</span>${r.deploy.source ? ` · ${esc(r.deploy.source)}` : ''}`));
    if (!rows.length) rows.push(`<span class="muted">Nothing more in the map: Source shows all of it.</span>`);
    h += `<div class="body"><div class="col">${rows.join('')}</div></div>`;
  }
  return h + '</div>';
}

const kv = (l: string, v: string) => `<div class="kv"><span class="l">${esc(l)}</span><span class="grow">${v}</span></div>`;
const connLabel = (c: ConnectionInfo) => (c.roles.length ? c.roles.join(', ') : c.what || c.kind);

function connectionsTab(p: ProjectInfo): { tools: string; html: string } {
  const tools = act('add', 'Add resource', run('lazybicep.addResource'), true) + `<span class="grow"></span>` + act('code', 'The map (infra/infra.map.json)', run('lazybicep.openResource', ['']));
  if (!p.connections.length) return { tools, html: '<div class="empty">No connections yet: a resource gets them when it is added (who uses it, what it runs on).</div>' };
  const title = new Map(p.resources.map((r) => [r.key, r]));
  const rows = p.connections
    .flatMap((c) => c.to.map((t) => ({ c, t })))
    .map(
      ({ c, t }) =>
        `<tr><td>${icon(iconOf(title.get(c.from)?.kind ?? ''))}<a href="#" ${run('lazybicep.openResource', [c.from])}>${esc(c.from)}</a></td><td class="muted">${esc(c.what || c.kind)}</td><td>${icon(iconOf(title.get(t)?.kind ?? ''))}<a href="#" ${run('lazybicep.openResource', [t])}>${esc(t)}</a></td><td class="sz">${esc(c.kind)}</td><td class="muted">${esc(c.roles.join(', '))}</td></tr>`,
    )
    .join('');
  return { tools, html: `<table class="grid"><tr><th>From</th><th></th><th>To</th><th>Kind</th><th>Roles</th></tr>${rows}</table>` };
}

function environmentsTab(p: ProjectInfo, v: ProjectView): { tools: string; html: string } {
  const tools = act('pass', 'Check all (Validate)', run('lazybicep.validate'), true) + `<span class="grow"></span>` + act('refresh', 'Refresh', run('lazybicep.refresh'));
  let h = '';
  for (const e of p.envs) {
    const s = envState(e);
    const a = { env: e.abbr };
    if (!e.saved) {
      h += `<div class="card"><div class="top">${icon(s.icon, s.cls)}<span class="k">${esc(e.abbr)}</span><span class="t">${esc(e.full)} · not set up</span><span class="grow"></span><button class="btn secondary small" ${run('lazybicep.prepareAnswers', [a])}>${icon('add')}Set up</button></div></div>`;
      continue;
    }
    h += `<div class="card${e.abbr === v.env ? ' sel' : ''}"><div class="top">${icon(s.icon, s.cls)}<span class="k">${esc(e.abbr)}</span><span class="t">${esc(e.full)} · GitHub environment ${esc(e.full)}</span><span class="grow"></span><span class="dots"><span class="chip ${s.chipCls}">${esc(s.chip)}</span>${e.branch ? `<span class="pill blue">branch ${esc(e.branch === '-' ? 'manual runs' : e.branch)}</span>` : ''}</span></div>`;
    h += `<div class="body"><div class="col"><div class="bar"><span>${e.answers.done} of ${e.answers.total} answers</span><span>${e.answers.total ? Math.round((100 * e.answers.done) / e.answers.total) : 0}%</span></div>${meter(e.answers.done, e.answers.total, e.complete === false ? 'amber' : '')}`;
    h += `<div style="margin-top:6px">${kv('Azure', `${e.subscription ? `<span class="mono">${esc(e.subscription)}</span>` : '<span class="off">no subscription yet</span>'}${e.location ? ` · ${esc(e.location)}` : ''}`)}`;
    if (e.names.resourceGroup) h += kv('group', `<span class="mono">${esc(e.names.resourceGroup)}</span>`);
    h += kv('budget', e.budget && e.budget !== '-' ? `${esc(e.budget)} a month` : '<span class="off">none</span>');
    if (e.repo) h += kv('repository', esc(e.repo));
    h += '</div>';
    if (e.complete === false && e.open.length) {
      h += `<div class="callout"><div class="head">${icon('warning')}Open answers</div>${e.open
        .slice(0, 8)
        .map((o) => {
          const i = o.indexOf(':');
          return i > 0 ? `<div><b>${esc(o.slice(0, i))}</b> <span class="muted">·${esc(o.slice(i + 1))}</span></div>` : `<div>${esc(o)}</div>`;
        })
        .join('')}${e.open.length > 8 ? `<div class="muted">and ${e.open.length - 8} more</div>` : ''}<div class="actions"><button class="btn" ${run('lazybicep.prepareAnswers', [a])}>${icon('edit')}Prepare answers</button><button class="btn secondary" ${run('workbench.actions.view.problems')}>Show problems</button></div></div>`;
    }
    h += `<div class="actions" style="margin-top:10px"><button class="btn" ${run('lazybicep.deploy', [a])}>${icon('rocket')}Deploy</button><button class="btn secondary" ${run('lazybicep.showPlan', [a])}>${icon('eye')}Plan</button><button class="btn secondary" ${run('lazybicep.dryRun', [a])}>${icon('bug')}Dry run</button><button class="btn secondary" ${run('lazybicep.startInteractive', [a])}>${icon('play')}Start</button><button class="btn secondary" ${run('lazybicep.openAnswers', [a])}>${icon('edit')}Answers</button></div></div></div></div>`;
  }
  return { tools, html: h || '<div class="empty">naming.json has no environments.</div>' };
}

// The groups a group deploys after when all are deployed together: those holding an app one of its apps waits for.
function groupAfter(p: ProjectInfo, g: GroupInfo): string[] {
  const waits = new Set(g.apps.flatMap((a) => p.resources.find((r) => r.key === a)?.deploy?.after ?? []));
  return p.groups.filter((o) => o.key !== g.key && o.apps.some((a) => waits.has(a))).map((o) => o.name);
}

function groupsTab(p: ProjectInfo, v: ProjectView): { tools: string; html: string } {
  const env = v.env;
  const tools =
    act('add', 'New deploy group', run('lazybicep.newGroup'), true) +
    (p.groups.length ? act('swap', 'Move an app', run('lazybicep.moveApp'), true) : '') +
    (env ? act('rocket', `Deploy all to ${env}`, run('lazybicep.deploy', [{ env }]), true) : '') +
    `<span class="grow"></span>${envSwitch(p, v, 'deploys to')}`;
  const appLine = (key: string) => {
    const r = p.resources.find((x) => x.key === key);
    return `<div class="app">${icon(iconOf(r?.kind ?? ''))}<b>${esc(key)}</b> <span class="muted">${esc(r?.deploy?.workflow ?? '')}${r?.deploy?.source ? ` · ${esc(r.deploy.source)}` : ''}</span></div>`;
  };
  if (!p.groups.length) {
    const e = p.envs.find((x) => x.abbr === env);
    let h = `<div class="card"><div class="top">${icon('repo', 'blue')}<span class="k">${esc(e?.repo || 'This repository')}</span><span class="t">one repository: every app deploys from it</span><span class="grow"></span>${env ? `<button class="btn small" ${run('lazybicep.deploy', [{ env }])}>${icon('rocket')}Deploy to ${esc(env)}</button>` : ''}</div>`;
    h += `<div class="body"><div class="col">${kv('workflows', '.github/workflows')}${title('Apps', apps(p).length)}${apps(p).map((r) => appLine(r.key)).join('') || '<span class="muted">none yet</span>'}</div>`;
    h += `<div class="col"><p class="muted" style="margin-top:0">A solution split over several repositories (a backend, client apps) groups its apps by the repository their code is in: each group's workflows go to its repository, with a deploy-&lt;group&gt;.yml that deploys all of its apps.</p><button class="btn secondary" ${run('lazybicep.newGroup')}>${icon('add')}New deploy group</button></div></div></div>`;
    return { tools, html: h };
  }
  let h = '';
  for (const g of p.groups) {
    const after = groupAfter(p, g);
    h += `<div class="card"><div class="top">${icon('repo', 'blue')}<span class="k">${esc(g.name)}</span><span class="t">${esc(g.key)}</span><span class="grow"></span>${env ? `<button class="btn small" ${run('lazybicep.deployGroup', [{ group: g, env }])}>${icon('rocket')}Deploy to ${esc(env)}</button>` : ''}<span class="icons">${act('edit', `Edit ${g.name}`, run('lazybicep.editGroup', [{ group: g }]))}${act('trash', `Remove ${g.name}`, run('lazybicep.removeGroup', [{ group: g }]))}</span></div>`;
    h += `<div class="body"><div class="col">${kv('repository', `<span class="blue">${esc(g.repo)}</span>`)}${kv('folder', `${esc(g.folder)} <span class="muted">its workflows in ${esc(g.folder)}/.github/workflows</span>`)}${kv('deploys all', `<span class="mono">deploy-${esc(g.key)}.yml</span> <span class="muted">a manual run, its apps in order</span>`)}`;
    if (after.length) h += kv('after', `${esc(after.join(', '))} <span class="muted">when all are deployed together</span>`);
    h += `<div class="section">${title('Apps', g.apps.length)}${g.apps.map(appLine).join('') || '<span class="muted">none yet (Move an app brings one)</span>'}</div></div>`;
    h += `<div class="col">${title('Environments', `${setUp(p).length} of ${p.envs.length} set up`)}`;
    for (const e of p.envs) {
      if (!e.saved) {
        h += `<div class="envl"><b class="off">${esc(e.abbr)}</b><span class="chip off">NOT SET UP</span></div>`;
        continue;
      }
      const branch = e.groupBranches[g.key] || e.branch;
      const reg = e.groupClientIds[g.key]
        ? `<span class="chip ok">✓ SET UP</span><span class="muted">app registration</span>`
        : `<span class="chip warn">NEXT START</span><span class="muted">its app registration is made then</span>`;
      h += `<div class="envl"><b>${esc(e.abbr)}</b><span class="blue">${esc(branch === '-' ? 'manual runs' : branch || e.full)}</span>${reg}</div>`;
    }
    h += '</div></div></div>';
  }
  return { tools, html: h };
}

function costsTab(p: ProjectInfo, v: ProjectView): { tools: string; html: string } {
  const c = v.cost;
  const first = c.data ? Object.values(c.data)[0] : undefined;
  const tools =
    act('refresh', 'Prices again', msg({ cost: 'refresh' }), true) +
    `<span class="grow"></span><span class="note">${first ? `${esc(first.source)} · ${esc(first.currency)}${c.at ? ` · ${esc(c.at)}` : ''}` : ''}</span>`;
  if (c.state === 'loading' || c.state === 'idle') return { tools, html: `<div class="empty"><span class="spin"></span> Reading the estimate of each environment (prices.azure.com)...</div>` };
  if (c.state === 'error') return { tools, html: `<div class="callout"><div class="head">${icon('warning')}The estimate couldn't be read</div><div>${esc(c.error ?? '')}</div></div>` };
  const data = c.data ?? {};
  const envs = Object.keys(data);
  if (!envs.length) return { tools, html: '<div class="empty">No environment is set up yet: its estimate comes with its answers (sizes, region).</div>' };
  let h = '<div class="budgets">';
  for (const e of envs) {
    const d = data[e];
    const info = p.envs.find((x) => x.abbr === e);
    const s = info ? envState(info) : undefined;
    const budget = parseFloat((d.budget || '').replace(',', '.'));
    const has = d.budget && d.budget !== '-' && !isNaN(budget) && budget > 0;
    const share = has ? Math.round((100 * d.total) / budget) : 0;
    const chip = has ? (share > 100 ? '<span class="chip bad">over the budget</span>' : share >= 80 ? '<span class="chip warn">near the budget</span>' : '<span class="chip ok">within the budget</span>') : `<span class="chip warn">${d.budget === '-' ? 'no budget' : 'budget not answered yet'}</span>`;
    h += `<div class="card"><div class="k">${s ? icon(s.icon, s.cls) : ''}${esc(e)} ${chip}</div><div class="big">${esc(d.totalAmount)} ${esc(d.currency)} <span>a month, about</span></div>`;
    h += has
      ? `<div class="bar"><span>${share} % of the budget of ${esc(d.budget)} ${esc(d.currency)}</span><span>mails at 80 % and 100 %</span></div>${meter(Math.min(d.total, budget), budget, share >= 80 ? 'amber' : '')}`
      : `<div class="bar"><span>${d.budget === '-' ? 'the answers say: none' : 'the budget is one of the answers a dry run asks'}</span></div>${meter(0, 1)}`;
    h += '</div>';
  }
  h += '</div>';
  // The rows by resource, the environments side by side; the extras (no key) by their text.
  const keys: string[] = [];
  for (const e of envs) for (const r of data[e].rows) if (!keys.includes(r.key || `~${r.what}`)) keys.push(r.key || `~${r.what}`);
  const byKey = (e: string, k: string) => data[e].rows.find((r) => (r.key || `~${r.what}`) === k);
  const res = new Map(p.resources.map((r) => [r.key, r]));
  h += `<table class="grid"><tr><th>Resource</th>${envs.map((e) => `<th>Size in ${esc(e)}</th><th class="r">${esc(e)}</th>`).join('')}</tr>`;
  for (const k of keys) {
    const r = k.startsWith('~') ? undefined : res.get(k);
    const label = r ? `${icon(iconOf(r.kind))}${esc(r.title)} <span class="muted">${esc(r.key)}</span>` : esc(k.startsWith('~') ? k.slice(1) : k);
    h += `<tr><td>${label}</td>${envs.map((e) => { const row = byKey(e, k); return `<td class="sz">${esc(row?.size ?? '')}</td><td class="r" title="${esc(row?.what ?? '')}">${esc(row?.amount ?? '')}</td>`; }).join('')}</tr>`;
  }
  h += `<tr class="tot"><td>Total, about</td>${envs.map((e) => `<td></td><td class="r">${esc(data[e].totalAmount)}</td>`).join('')}</tr></table>`;
  h += `<div class="note">Without VAT and discounts; logs beyond the free amount and use-based prices come on top. The sizes are the environments' answers; a dry run asks them again and shows the same estimate before a start.${
    first && !first.live ? ' prices.azure.com was not reachable: these are the kit\'s fallback list prices.' : ''
  }</div>`;
  return { tools, html: h };
}

// --- The catalog -------------------------------------------------------------------------------------------------

const CATALOG_CSS = `
body { padding: 4px 12px 12px 16px; background: var(--vscode-sideBar-background); }
.search { display: flex; align-items: center; gap: 6px; border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); background: var(--vscode-input-background); border-radius: 2px; padding: 2px 6px; margin-bottom: 6px; }
.search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--vscode-input-foreground); font: inherit; padding: 2px 0; }
.search .ico { color: var(--vscode-descriptionForeground); width: 14px; height: 14px; }
.seg { display: inline-flex; margin-bottom: 6px; } .seg button { font: inherit; font-size: .92em; padding: 1px 10px; border: 1px solid var(--vscode-panel-border); background: transparent; color: var(--vscode-foreground); cursor: pointer; }
.seg button:first-child { border-radius: 2px 0 0 2px; } .seg button:last-child { border-radius: 0 2px 2px 0; border-left: 0; }
.seg button.on { background: var(--vscode-button-background); border-color: var(--vscode-button-background); color: var(--vscode-button-foreground); }
.row.off .grow { color: var(--vscode-disabledForeground); } .row .with { font-size: .88em; color: var(--vscode-disabledForeground); white-space: nowrap; }
.kcard { border: 1px solid var(--vscode-panel-border); border-left: 2px solid var(--vscode-focusBorder); border-radius: 3px; background: var(--vscode-editor-background); padding: 8px 10px 10px; margin: 4px 0 8px; line-height: 1.45; }
.kcard .kv { line-height: 20px; } .kcard .kv .l { width: 70px; } .kcard .actions { margin-top: 8px; }
.section { margin-top: 10px; }
.hidden { display: none !important; }
`;

export function renderCatalog(p: ProjectInfo | undefined, filter: 'all' | 'map', selected: string, f: Frame): string {
  if (!p || !p.catalog.length) return page({ title: 'Catalog', css: CATALOG_CSS, body: '<p class="muted">The catalog comes with the kit (infra/catalog).</p>', nonce: f.nonce, cspSource: f.cspSource });
  const inMap = (k: KindInfo) => p.resources.filter((r) => r.kind === k.kind);
  const used = p.catalog.filter((k) => inMap(k).length);
  // Who brings a kind that isn't added alone: the kinds that create it, else the setup.
  const withOf = (k: KindInfo) => {
    const by = p.catalog.filter((o) => o.creates.includes(k.kind));
    return by.length ? `with ${by.length > 2 ? 'an app' : by.map((o) => `a ${o.title}`).join(' or ')}` : 'with the setup';
  };
  let h = `<div class="search">${icon('search')}<input id="q" type="text" placeholder="Filter the catalog" aria-label="Filter the catalog"></div>`;
  h += `<div class="seg"><button class="${filter === 'all' ? 'on' : ''}" ${msg({ filter: 'all' })} data-nobusy="1">All ${p.catalog.length}</button><button class="${filter === 'map' ? 'on' : ''}" ${msg({ filter: 'map' })} data-nobusy="1">In the map ${used.length}</button></div>`;
  for (const l of LAYERS) {
    const kinds = p.catalog.filter((k) => k.layer === l.id && (filter === 'all' || inMap(k).length));
    if (!kinds.length) continue;
    h += `<div class="section" data-layer>${title(l.title, kinds.length)}`;
    for (const k of kinds) {
      const n = inMap(k).length;
      const search = esc(`${k.kind} ${k.title} ${k.about}`.toLowerCase());
      if (!k.addable) {
        h += `<div class="row off" data-search="${search}" title="${esc(k.about)}" ${msg({ select: k.kind })} data-nobusy="1">${icon(iconOf(k.kind), 'off')}<span class="grow">${esc(k.title)}</span><span class="with">${esc(withOf(k))}</span>${n ? `<span class="count-badge">${n}</span>` : ''}</div>`;
      } else {
        h += `<div class="row${k.kind === selected ? ' sel' : ''}" tabindex="0" data-search="${search}" title="${esc(k.about)}" ${msg({ select: k.kind })} data-nobusy="1">${icon(iconOf(k.kind), n ? 'blue' : 'muted')}<span class="grow">${esc(k.title)}</span>${n ? `<span class="count-badge">${n} in the map</span>` : ''}<span class="icons">${act('add', `Add ${k.title}`, run('lazybicep.addResource', [{ kind: k.kind }]))}</span></div>`;
      }
      if (k.kind === selected) h += kindCard(p, k, inMap(k));
    }
    h += '</div>';
  }
  // The filter: typed text hides the kinds that don't have it (kept while the view is drawn again).
  const script = `
const q = document.getElementById('q');
const st = vscode.getState() || {};
q.value = st.q || '';
function apply() {
  const t = q.value.trim().toLowerCase();
  for (const r of document.querySelectorAll('[data-search]')) r.classList.toggle('hidden', !!t && !r.dataset.search.includes(t));
  for (const s of document.querySelectorAll('[data-layer]')) s.classList.toggle('hidden', !!t && !s.querySelector('[data-search]:not(.hidden)'));
  vscode.setState({ q: q.value });
}
q.addEventListener('input', apply);
apply();`;
  return page({ title: 'Catalog', css: CATALOG_CSS, body: h, nonce: f.nonce, cspSource: f.cspSource, script });
}

function kindCard(p: ProjectInfo, k: KindInfo, inMap: ResourceInfo[]): string {
  const title = (kind: string) => p.catalog.find((c) => c.kind === kind)?.title ?? kind;
  let h = `<div class="kcard"><div>${esc(k.about)}</div><div style="margin-top:6px">`;
  if (k.needs.length) {
    const have = (kind: string) => p.resources.filter((r) => r.kind === kind).map((r) => r.key);
    h += kv('needs', k.needs.map((n) => `${esc(title(n))}${have(n).length ? ` <span class="muted">(${esc(have(n).join(', '))}, or a new one)</span>` : ' <span class="muted">(a new one)</span>'}`).join('; '));
  }
  if (k.asks.length) h += kv('asks', k.asks.map(esc).join('<br>'));
  if (k.creates.length) h += kv('brings', esc(k.creates.map(title).join(', ')));
  h += kv('in the map', inMap.length ? inMap.map((r) => `<a href="#" ${run('lazybicep.openResource', [r.key])}>${esc(r.key)}</a>`).join(', ') : '<span class="muted">none yet</span>');
  h += `</div><div class="actions">${k.addable ? `<button class="btn small" ${run('lazybicep.addResource', [{ kind: k.kind }])}>${icon('add')}Add to the map</button>` : ''}<button class="btn secondary small" ${run('lazybicep.openCatalogFile', [k.kind])}>${icon('code')}Bicep</button></div></div>`;
  return h;
}
