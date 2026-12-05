// LazyBicep for VS Code: a front end to the project's own kit (infra/), as lazybicep is. It never does the work
// itself: the map and the answers get their schemas, -Validate -Json's problems go on their lines, the views show
// the project (views.ts), the commands run the kit's scripts. Nothing here starts anything in Azure.
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { defaultShell, runKit } from './kit';
import { KitError, Problem, ValidateResult, locate, parseValidateOutput, placeProblems } from './problems';
import { DeployGroup, envOfFile, isGenerated, readKitVersion, readMap, staticWebApps, validateSupport } from './project';
import { BundledKit, Layout, bundledKit, existingInfra, hasKit, kitState, needsGenerate, runInit, workspaceAbove, workspaceRepos } from './kitTool';
import { ValidateQueue } from './queue';
import { RunLock } from './lock';
import { PlanPanels } from './planView';
import { Mode } from './modes';
import { Runner } from './runner';
import { Views, catalogFile } from './views';
import { EnvCost, parseCostOutput } from './model';

const MAP = 'infra/infra.map.json';

export interface Api {
  root: string;
  validate(full: boolean): Promise<ValidateResult | undefined>;
  plans: PlanPanels;
  runner: Runner;
  lock: RunLock;
  last(): ValidateResult | undefined;
  views: Views;
  kit: KitTool;
}

// The kit the extension carries, and initintoproject run from it (kitTool.ts).
export interface KitTool {
  bundled: BundledKit | undefined;
  // Puts the kit into <folder>/infra; ask: the confirmation first (a person's command). True when it is there.
  add(folder: string, ask?: boolean): Promise<boolean>;
}

// Always: the kit tool. With LazyBicep in a workspace folder (infra/kit.json or the map): the rest, at once, or as
// soon as the kit arrives (Add LazyBicep to this project, or initintoproject in a terminal).
export async function activate(context: vscode.ExtensionContext): Promise<Api | { kit: KitTool }> {
  const output = vscode.window.createOutputChannel('LazyBicep');
  context.subscriptions.push(output);
  const shell = () => vscode.workspace.getConfiguration('lazybicep').get<string>('powershell') || defaultShell();
  const bundled = bundledKit(context.extensionPath);
  // The views are there before the kit is (they offer to add it); the project's reads come with start().
  const hooks: Hooks = {};
  const views = new Views(
    context.extensionUri,
    String((context.extension.packageJSON as { version?: string }).version ?? ''),
    () => hooks.report?.(),
    () => (hooks.cost ? hooks.cost() : Promise.reject(new Error('the project is not open yet'))),
  );
  context.subscriptions.push(views);
  let started: Promise<Api> | undefined;
  const begin = (root: string): Promise<Api> => {
    if (!started) {
      void vscode.commands.executeCommand('setContext', 'lazybicep.noKit', false);
      started = start(context, root, output, shell, kit, views, hooks);
    }
    return started;
  };
  let adding = false;

  const kit: KitTool = {
    bundled,
    add: async (folder, ask = true) => {
      if (!bundled) {
        void vscode.window.showErrorMessage('LazyBicep: this extension carries no kit (kit/ is missing: build it with npm run build).');
        return false;
      }
      // The layout: a workspace folder (its repositories below) takes the kit for all of them; a repository inside a
      // workspace asks whether the kit goes into it or into the workspace (initintoproject's rule, -Layout given).
      const repos = workspaceRepos(folder);
      const above = workspaceAbove(folder);
      let target = folder;
      let layout: Layout | undefined = repos.length ? 'workspace' : above ? 'repo' : undefined;
      if (hasKit(folder) || (above && hasKit(above))) {
        const there = hasKit(folder) ? folder : (above as string);
        void vscode.window.showInformationMessage(`LazyBicep: ${there} has LazyBicep already; Update the kit brings it to ${bundled.version}.`);
        return true;
      }
      if (adding) return false;
      if (ask) {
        const there = existingInfra(folder);
        const detail = [
          above
            ? `${folder} is a repository in the workspace ${above}. In this repository: LazyBicep for its apps only. In the workspace: one setup for the whole solution, each repository a deploy group that deploys its own apps (infra in ${above}).`
            : `Copies the LazyBicep kit ${bundled.version} into ${path.join(folder, 'infra')} (the scripts, the catalog, naming.json) and lazybicep.exe into ${folder}: initintoproject, from this extension.`,
          repos.length ? `A workspace: one setup for its repositories ${repos.join(', ')}; group their apps into deploy groups (deployGroups in the map), each group's workflows go to its repository.` : '',
          there.length ? `infra already has ${there.slice(0, 6).join(', ')}${there.length > 6 ? ', ...' : ''}: those stay. New project can import a Bicep template from there.` : '',
          'Then New project starts the map. Nothing in Azure changes.',
        ].filter(Boolean).join('\n\n');
        const choices = above ? ['In this repository', 'In the workspace'] : ['Add LazyBicep'];
        const pick = await vscode.window.showInformationMessage('Add LazyBicep to this project?', { modal: true, detail }, ...choices);
        if (!pick) return false;
        if (pick === 'In the workspace' && above) {
          target = above;
          layout = 'workspace';
        }
      }
      adding = true;
      let r;
      try {
        r = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: `LazyBicep: adding the kit ${bundled.version} to the project` },
          () => runInit(target, shell(), bundled, false, layout),
        );
      } catch (e) {
        output.appendLine(`initintoproject: can't run ${shell()}: ${(e as Error).message}`);
        output.show(true);
        void vscode.window.showErrorMessage(`LazyBicep: can't run ${shell()}: ${(e as Error).message}`);
        return false;
      } finally {
        adding = false;
      }
      output.appendLine(`> initintoproject.ps1 ${path.join(target, 'infra')}${layout ? ` -Layout ${layout}` : ''} (exit ${r.code})`);
      output.append(r.stdout);
      if (r.stderr.trim()) output.appendLine(r.stderr.trim());
      if (r.code !== 0 || !hasKit(target)) {
        output.show(true);
        void vscode.window.showErrorMessage(`LazyBicep: initintoproject stopped (exit ${r.code}): see the output.`);
        return false;
      }
      if (target !== folder && !isWorkspaceFolder(target)) {
        // The kit went into the workspace above the folder that is open: LazyBicep works there.
        void vscode.window
          .showInformationMessage(`LazyBicep ${bundled.version} is in ${path.join(target, 'infra')}. Open the workspace ${target} to start the map.`, 'Open the workspace')
          .then((pick) => pick && vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(target)));
        return true;
      }
      folder = target;
      if (isWorkspaceFolder(folder)) {
        await begin(folder);
        void vscode.commands.executeCommand('workbench.view.extension.lazybicep');
        void vscode.window
          .showInformationMessage(`LazyBicep ${bundled.version} is in infra. Next: New project starts the map (from the solution, Azure, a Bicep template, a spec, or one resource at a time).`, 'New project')
          .then((pick) => pick && vscode.commands.executeCommand('lazybicep.newProject'));
      }
      return true;
    },
  };
  context.subscriptions.push(
    vscode.commands.registerCommand('lazybicep.addKit', async () => {
      const folders = vscode.workspace.workspaceFolders ?? [];
      const folder =
        folders.length > 1
          ? (await vscode.window.showWorkspaceFolderPick({ placeHolder: 'The project to add LazyBicep to' }))?.uri.fsPath
          : folders[0]?.uri.fsPath;
      if (folder) await kit.add(folder);
    }),
  );

  const root = findRoot();
  if (root) return begin(root);
  if (vscode.workspace.workspaceFolders?.some((f) => f.uri.scheme === 'file')) {
    await vscode.commands.executeCommand('setContext', 'lazybicep.noKit', true);
    // The kit put in another way (initintoproject in a terminal, git): start then.
    const watcher = vscode.workspace.createFileSystemWatcher('**/infra/kit.json');
    const found = () => {
      const r = findRoot();
      if (r) void begin(r);
    };
    context.subscriptions.push(watcher, watcher.onDidCreate(found));
  }
  return { kit };
}

// What the views read from the started project: the last report, the estimate.
interface Hooks {
  report?: () => ValidateResult | undefined;
  cost?: () => Promise<Record<string, EnvCost>>;
}

async function start(context: vscode.ExtensionContext, root: string, output: vscode.OutputChannel, shell: () => string, kit: KitTool, views: Views, hooks: Hooks): Promise<Api> {
  await vscode.commands.executeCommand('setContext', 'lazybicep.active', true);
  // No map yet: the view offers a new project.
  const updateNoMap = () => void vscode.commands.executeCommand('setContext', 'lazybicep.noMap', !fs.existsSync(path.join(root, MAP)));
  updateNoMap();

  const diagnostics = vscode.languages.createDiagnosticCollection('lazybicep');
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10);
  status.command = 'lazybicep.validate';
  context.subscriptions.push(diagnostics, status);
  const mapModel = () => {
    const f = path.join(root, MAP);
    return fs.existsSync(f) ? readMap(fs.readFileSync(f, 'utf8')) : { name: '', resources: [], connections: [], deployGroups: [] };
  };

  let last: ValidateResult | undefined;
  let kitError = ''; // the last run stopped: its problems are the run before's
  const kitVersion = () => {
    const f = path.join(root, 'infra', 'kit.json');
    return fs.existsSync(f) ? readKitVersion(fs.readFileSync(f, 'utf8')) : '';
  };
  const showStatus = (busy = false) => {
    const v = kitVersion();
    const errors = last?.problems.filter((p) => p.severity === 'error').length ?? 0;
    const support = validateSupport(v);
    const state = busy
      ? '$(sync~spin)'
      : support === 'none'
        ? '$(circle-slash)'
        : kitError
          ? '$(error) kit error'
          : last
            ? errors
              ? `$(error) ${errors}`
              : '$(pass)'
            : '';
    status.text = `$(azure) LazyBicep${v ? ' ' + v : ''}${state ? ' ' + state : ''}`;
    status.tooltip =
      support === 'none'
        ? `LazyBicep kit ${v}: too old for -Validate (0.3.0 or newer; initintoproject updates it)`
        : kitError
          ? `The kit stopped: ${kitError} (see the LazyBicep output)`
          : `LazyBicep kit ${v || '(no infra/kit.json)'}${kit.bundled && kitState(v, kit.bundled.version) === 'older' ? ` (the extension has ${kit.bundled.version}: Update the kit)` : ''}: click to validate`;
    status.show();
  };
  showStatus();

  const setupScript = path.join('infra', 'azure-setup.ps1');
  hooks.report = () => last;
  // -Cost -Json: each environment's estimate from its answers (prices.azure.com; nothing in Azure is read).
  hooks.cost = async () => {
    const r = await runKit(root, shell(), setupScript, ['-Cost', '-Json']);
    if (r.stderr.trim()) output.appendLine(r.stderr.trim());
    return parseCostOutput(r.stdout);
  };
  views.setRoot(root);

  // -Validate -Json: the problems on their lines, the views' environments, the status bar. A run that stops (the
  // kit's error, output that isn't the report) keeps the problems shown before and says why.
  const runValidate = async (full: boolean): Promise<ValidateResult | undefined> => {
    const support = validateSupport(kitVersion());
    if (support === 'none') {
      showStatus();
      return undefined;
    }
    showStatus(true);
    try {
      const args = ['-Validate', '-All', '-Json', ...(full || support === 'full-only' ? [] : ['-NoBuild'])];
      const r = await runKit(root, shell(), setupScript, args);
      if (r.stderr.trim()) output.appendLine(r.stderr.trim());
      try {
        last = parseValidateOutput(r.stdout);
        kitError = '';
      } catch (e) {
        kitError = (e as Error).message;
        const code = e instanceof KitError && e.code >= 0 ? e.code : r.code;
        output.appendLine(`-Validate (exit ${code}): ${kitError}`);
        output.show(true);
        return undefined;
      }
      setDiagnostics(root, diagnostics, last.problems);
      views.refresh();
      return last;
    } catch (e) {
      kitError = `can't run ${shell()}: ${(e as Error).message}`;
      output.appendLine(kitError);
      output.show(true);
      return undefined;
    } finally {
      showStatus();
    }
  };
  const queue = new ValidateQueue(runValidate);
  const validate = (full: boolean) => queue.request(full);

  // The plan pages; after a start the answers and the problems are read again.
  // One run that may change something at a time: a plan's start, an interactive run.
  const lock = new RunLock();
  const plans = new PlanPanels(root, shell, output, lock, (_code, next) => {
    views.refresh(true);
    void validate(false);
    if (next === 'problems') void vscode.commands.executeCommand('workbench.actions.view.problems');
  });
  const runs = vscode.window.createOutputChannel('LazyBicep runs');
  const runner = new Runner(root, shell, runs, lock, () => {
    updateNoMap();
    views.refresh(true);
    void validate(false);
  });
  context.subscriptions.push(runs, runner, vscode.commands.registerCommand('lazybicep.stopRun', () => runner.stop()));
  const busy = () => {
    if (!lock.holder) return false;
    void vscode.window.showWarningMessage(`LazyBicep: ${lock.holder.label} is running; wait for it to end.`);
    return true;
  };
  const pickGroup = async (placeHolder: string): Promise<DeployGroup | undefined> => {
    const groups = mapModel().deployGroups;
    if (!groups.length) {
      void vscode.window.showInformationMessage('LazyBicep: the map has no deploy groups (every app deploys from this repository): New deploy group makes the first.');
      return undefined;
    }
    return (await vscode.window.showQuickPick(groups.map((g) => ({ label: g.name, description: g.repo, detail: g.apps.join(', '), group: g })), { placeHolder }))?.group;
  };
  const runEnv = async (mode: Mode, item: { env?: string } | undefined, savedOnly: boolean, extra: string[] = [], title?: (env: string) => string) => {
    if (busy()) return;
    const env = item?.env ?? (await pickNamedEnvironment(root, savedOnly, mode));
    if (!env || !(await saveAll())) return;
    await runner.run(mode, { env, extra, title: title?.(env) });
  };

  // On save of the map, an answers file, naming.json or the catalog: -Validate -NoBuild, debounced.
  let timer: NodeJS.Timeout | undefined;
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((doc) => {
      const rel = relative(root, doc.uri);
      if (!rel) return;
      if (rel === MAP || rel === 'infra/catalog' || rel.startsWith('infra/catalog/') || !!envOfFile(rel)) {
        updateNoMap();
        views.refresh(!!envOfFile(rel));
      }
      const watched = rel === MAP || rel === 'infra/naming.json' || rel.startsWith('infra/catalog/') || !!envOfFile(rel);
      if (!watched || !vscode.workspace.getConfiguration('lazybicep').get<boolean>('validateOnSave', true)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void validate(false), 800);
    }),
  );

  // Editing a generated file: say once that generate.ps1 overwrites it.
  const warned = new Set<string>();
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument((e) => {
      // A person's edit makes the document dirty; a reload from disk (generate.ps1, git) doesn't. A clean
      // document's first edit comes as not dirty yet, then as a change of the dirty state alone (no
      // contentChanges): that one counts too, or the warning would wait for the second keystroke.
      if (!e.document.isDirty || warned.has(e.document.uri.toString())) return;
      const rel = relative(root, e.document.uri);
      if (!rel || !(rel === 'infra/main.bicep' || rel.startsWith('.github/workflows/'))) return;
      if (!isGenerated(e.document.getText())) return;
      warned.add(e.document.uri.toString());
      void vscode.window
        .showWarningMessage(`${rel} is generated by infra/generate.ps1 from the map: a change here is overwritten. Change the map or the catalog instead.`, 'Open the map')
        .then((pick) => pick && vscode.window.showTextDocument(vscode.Uri.file(path.join(root, MAP))));
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('lazybicep.validate', async () => {
      const r = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'LazyBicep: validating (map, answers, main.bicep, Bicep build)' },
        () => validate(true),
      );
      if (!r) {
        if (validateSupport(kitVersion()) === 'none') void vscode.window.showWarningMessage(`LazyBicep: the project's kit (${kitVersion()}) is too old for -Validate: update it with initintoproject (0.3.0 or newer).`);
        else void vscode.window.showErrorMessage(`LazyBicep: -Validate stopped: ${kitError}`);
        return;
      }
      const errors = r.problems.filter((p) => p.severity === 'error').length;
      if (r.ok) void vscode.window.showInformationMessage('LazyBicep: everything is complete and current.');
      else
        void vscode.window
          .showWarningMessage(`LazyBicep: ${errors} open (exit ${r.code}): see the Problems panel.`, 'Show problems')
          .then((pick) => pick && vscode.commands.executeCommand('workbench.actions.view.problems'));
    }),
    vscode.commands.registerCommand('lazybicep.generate', async () => {
      if (busy() || !(await saveAll()) || !lock.take('Generate', '')) return;
      let r;
      try {
        r = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: 'LazyBicep: generating main.bicep and the workflows' },
          () => runKit(root, shell(), path.join('infra', 'generate.ps1'), []),
        );
      } finally {
        lock.release();
      }
      output.appendLine(`> generate.ps1 (exit ${r.code})`);
      output.append(r.stdout);
      if (r.stderr.trim()) output.appendLine(r.stderr.trim());
      if (r.code === 0) void vscode.window.showInformationMessage('LazyBicep: main.bicep and the workflows generated.');
      else {
        output.show(true);
        void vscode.window.showErrorMessage(`LazyBicep: generate.ps1 stopped (exit ${r.code}): see the output.`);
      }
      void validate(false);
    }),
    vscode.commands.registerCommand('lazybicep.prepareAnswers', async (item?: { env?: string }) => {
      if (busy()) return;
      const env = item?.env ?? (await pickEnvironment(root));
      if (!env || !(await saveAll())) return;
      if (busy() || !lock.take(`Prepare answers of ${env}`, env)) return;
      let r;
      try {
        r = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: `LazyBicep: preparing the answers of ${env}` },
          () => runKit(root, shell(), setupScript, ['-Answers', '-Environment', env]),
        );
      } finally {
        lock.release();
      }
      output.appendLine(`> azure-setup.ps1 -Answers -Environment ${env} (exit ${r.code})`);
      output.append(r.stdout);
      if (r.stderr.trim()) output.appendLine(r.stderr.trim());
      const file = path.join(root, 'infra', 'environments', `${env}.json`);
      if (fs.existsSync(file)) await vscode.window.showTextDocument(vscode.Uri.file(file));
      if (r.code === 0) void vscode.window.showInformationMessage(`LazyBicep: the answers of ${env} are complete.`);
      else if (r.code === 3) void vscode.window.showWarningMessage(`LazyBicep: the answers of ${env} are written; some are open (Problems panel).`);
      else {
        output.show(true);
        void vscode.window.showErrorMessage(`LazyBicep: -Answers stopped (exit ${r.code}): see the output.`);
      }
      views.refresh(true);
      void validate(false);
    }),
    vscode.commands.registerCommand('lazybicep.showPlan', async (item?: { env?: string }) => {
      const env = item?.env ?? (await pickEnvironment(root, false));
      if (!env || !(await saveAll())) return;
      await plans.show(env);
    }),
    vscode.commands.registerCommand('lazybicep.dryRun', (item?: { env?: string }) => runEnv('DryRun', item, false)),
    vscode.commands.registerCommand('lazybicep.check', (item?: { env?: string }) => runEnv('Check', item, true)),
    vscode.commands.registerCommand('lazybicep.startInteractive', (item?: { env?: string }) => runEnv('Start', item, false)),
    // The Start with -RefreshToken (lazybicep's t): the Static Web Apps' deployment tokens set in GitHub again.
    vscode.commands.registerCommand('lazybicep.startRefreshToken', async (item?: { env?: string }) => {
      const mapFile = path.join(root, 'infra', 'infra.map.json');
      const apps = fs.existsSync(mapFile) ? staticWebApps(readMap(fs.readFileSync(mapFile, 'utf8'))) : [];
      if (!apps.length) {
        void vscode.window.showInformationMessage('LazyBicep: the map has no Static Web App, so there is no deployment token to set.');
        return;
      }
      await runEnv('Start', item, false, ['-RefreshToken'], (env) => `Start of ${env}, deployment tokens set again`);
    }),
    vscode.commands.registerCommand('lazybicep.removeAll', (item?: { env?: string }) => runEnv('Remove', item, true)),
    vscode.commands.registerCommand('lazybicep.addResource', async (item?: { kind?: unknown }) => {
      if (busy() || !(await saveAll())) return;
      const k = item?.kind;
      const kind = typeof k === 'string' ? k : typeof k === 'object' && k !== null && typeof (k as { kind?: unknown }).kind === 'string' ? (k as { kind: string }).kind : '';
      await runner.run('AddResource', { extra: kind ? ['-Kind', kind] : [], title: kind ? `Add ${kind}` : undefined });
    }),
    vscode.commands.registerCommand('lazybicep.removeResource', async (item?: { key?: string }) => {
      if (busy()) return;
      const key = item?.key ?? (await vscode.window.showQuickPick(mapModel().resources.map((r) => ({ label: r.key, description: r.kind })), { placeHolder: 'The resource to take out of the map' }))?.label;
      if (!key || !(await saveAll())) return;
      await runner.run('RemoveResource', { extra: ['-Key', key], title: `Remove ${key}` });
    }),
    // Deploy groups (the apps by the repository they deploy from): the setup's -NewGroup, -EditGroup, -MoveApp,
    // -RemoveGroup on the run panel; what isn't given here is asked there. -Deploy: the apps' workflows on GitHub.
    vscode.commands.registerCommand('lazybicep.newGroup', async () => {
      if (busy() || !(await saveAll())) return;
      await runner.run('NewGroup');
    }),
    vscode.commands.registerCommand('lazybicep.editGroup', async (item?: { group?: DeployGroup }) => {
      if (busy()) return;
      const g = item?.group ?? (await pickGroup('The deploy group to change'));
      if (!g || !(await saveAll())) return;
      await runner.run('EditGroup', { extra: ['-Group', g.key], title: `Edit ${g.name}` });
    }),
    vscode.commands.registerCommand('lazybicep.moveApp', async (item?: { key?: string; group?: string }) => {
      if (busy()) return;
      const groups = mapModel().deployGroups;
      let extra: string[] = [];
      if (item?.key) {
        const to = await vscode.window.showQuickPick(
          groups.filter((g) => g.key !== item.group).map((g) => ({ label: g.name, description: g.repo, key: g.key })),
          { placeHolder: `The deploy group ${item.key} moves to (its workflow goes to that repository)` },
        );
        if (!to) return;
        extra = ['-Key', item.key, '-Group', to.key];
      }
      if (!(await saveAll())) return;
      await runner.run('MoveApp', { extra, title: item?.key ? `Move ${item.key}` : undefined });
    }),
    vscode.commands.registerCommand('lazybicep.removeGroup', async (item?: { group?: DeployGroup }) => {
      if (busy()) return;
      const g = item?.group ?? (await pickGroup('The deploy group to remove (its apps move to another)'));
      if (!g || !(await saveAll())) return;
      await runner.run('RemoveGroup', { extra: ['-Group', g.key], title: `Remove ${g.name}` });
    }),
    vscode.commands.registerCommand('lazybicep.deploy', (item?: { env?: string }) => runEnv('Deploy', item, true, [], (env) => `Deploy to ${env}`)),
    vscode.commands.registerCommand('lazybicep.deployGroup', async (item?: { group?: DeployGroup; env?: string }) => {
      if (busy()) return;
      const g = item?.group ?? (await pickGroup('The deploy group to deploy'));
      if (!g) return;
      await runEnv('Deploy', item?.env ? { env: item.env } : undefined, true, ['-Group', g.key], (env) => `Deploy ${g.name} to ${env}`);
    }),
    vscode.commands.registerCommand('lazybicep.newProject', async () => {
      if (busy()) return;
      if (fs.existsSync(path.join(root, MAP))) {
        void vscode.window.showWarningMessage('LazyBicep: this project has a map already (infra/infra.map.json): Add resource changes it.');
        return;
      }
      const how = await vscode.window.showQuickPick(
        [
          { label: 'Ask', value: 'ask', description: 'analyze the solution, import from Azure, or the resources one by one' },
          { label: 'From a Bicep template...', value: 'bicep', description: '-ImportBicep: its resources become the map' },
          { label: 'From a spec file...', value: 'spec', description: '-SpecFile: a JSON spec (infra/LAZYBICEP.md)' },
        ],
        { placeHolder: 'A new project: where its resources come from' },
      );
      if (!how) return;
      let extra: string[] = [];
      if (how.value !== 'ask') {
        const files = await vscode.window.showOpenDialog({
          defaultUri: vscode.Uri.file(root),
          canSelectMany: false,
          filters: how.value === 'bicep' ? { Bicep: ['bicep'] } : { JSON: ['json'] },
          openLabel: how.value === 'bicep' ? 'Import this template' : 'Use this spec',
        });
        if (!files?.length) return;
        extra = [how.value === 'bicep' ? '-ImportBicep' : '-SpecFile', files[0].fsPath];
      }
      await runner.run('Init', { extra });
    }),
    vscode.commands.registerCommand('lazybicep.refresh', () => {
      views.refresh(true);
      void validate(false);
    }),
    // The project page, at a tab (and a layer of the map, an environment).
    vscode.commands.registerCommand('lazybicep.openProject', (o?: { tab?: unknown; layer?: unknown; env?: unknown }) => {
      views.openProject({
        tab: typeof o?.tab === 'string' ? (o.tab as never) : undefined,
        layer: typeof o?.layer === 'string' ? (o.layer as never) : undefined,
        env: typeof o?.env === 'string' ? o.env : undefined,
      });
    }),
    vscode.commands.registerCommand('lazybicep.openAnswers', async (item?: { env?: string }) => {
      const env = item?.env ?? (await pickEnvironment(root, false));
      if (!env) return;
      const file = path.join(root, 'infra', 'environments', `${env}.json`);
      if (fs.existsSync(file)) await vscode.window.showTextDocument(vscode.Uri.file(file));
      else void vscode.window.showInformationMessage(`LazyBicep: ${env} has no answers yet: Set up prepares them.`);
    }),
    vscode.commands.registerCommand('lazybicep.openCatalogFile', async (kind?: string) => {
      const f = typeof kind === 'string' ? catalogFile(root, kind) : undefined;
      if (f) await vscode.window.showTextDocument(vscode.Uri.file(f));
    }),
    vscode.commands.registerCommand('lazybicep.help', async () => {
      const f = path.join(root, 'infra', 'LAZYBICEP.md');
      if (fs.existsSync(f)) await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(f));
    }),
    vscode.commands.registerCommand('lazybicep.openResource', async (key?: string) => {
      const uri = vscode.Uri.file(path.join(root, MAP));
      const doc = await vscode.workspace.openTextDocument(uri);
      if (!key) {
        await vscode.window.showTextDocument(doc);
        return;
      }
      const at = locate(doc.getText(), `resources[key=${key}]`);
      const editor = await vscode.window.showTextDocument(doc);
      const range = new vscode.Range(doc.positionAt(at.offset), doc.positionAt(at.offset + at.length));
      editor.selection = new vscode.Selection(range.start, range.end);
      editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    }),
  );

  // Update the kit: initintoproject -Update from the extension's kit, when the project's is older.
  const updateKit = async () => {
    const b = kit.bundled;
    if (!b) {
      void vscode.window.showErrorMessage('LazyBicep: this extension carries no kit (kit/ is missing: build it with npm run build).');
      return;
    }
    const v = kitVersion();
    const state = kitState(v, b.version);
    if (state === 'same') {
      void vscode.window.showInformationMessage(`LazyBicep: the project's kit is the extension's (${v}).`);
      return;
    }
    if (state === 'newer') {
      void vscode.window.showWarningMessage(`LazyBicep: the project's kit (${v}) is newer than this extension's (${b.version}): install the extension of ${v} (install-vscode.exe after a git pull of LazyBicep).`);
      return;
    }
    if (busy() || !(await saveAll())) return;
    const pick = await vscode.window.showInformationMessage(
      `Update the kit in infra from ${v || '(none)'} to ${b.version}?`,
      {
        modal: true,
        detail: "The kit's files are replaced (initintoproject -Update, from this extension). The project's stay: the map, naming.json, environments, README.md, its own catalog kinds. Then main.bicep is checked against the map. Nothing in Azure changes.",
      },
      'Update the kit',
    );
    if (pick !== 'Update the kit' || busy() || !lock.take('Update of the kit', '')) return;
    let r;
    try {
      r = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `LazyBicep: updating the kit to ${b.version}` },
        () => runInit(root, shell(), b, true),
      );
    } catch (e) {
      output.appendLine(`initintoproject -Update: can't run ${shell()}: ${(e as Error).message}`);
      output.show(true);
      return;
    } finally {
      lock.release();
    }
    output.appendLine(`> initintoproject.ps1 ${path.join(root, 'infra')} -Update (exit ${r.code})`);
    output.append(r.stdout);
    if (r.stderr.trim()) output.appendLine(r.stderr.trim());
    views.refresh();
    showStatus();
    void validate(false);
    if (r.code !== 0) {
      output.show(true);
      void vscode.window.showErrorMessage(`LazyBicep: initintoproject -Update stopped (exit ${r.code}): see the output.`);
    } else if (needsGenerate(r.stdout)) {
      void vscode.window
        .showWarningMessage(`LazyBicep: the kit is ${b.version}; main.bicep changes with it. Generate, then a dry run shows what that means in Azure.`, 'Generate')
        .then((p) => p && vscode.commands.executeCommand('lazybicep.generate'));
    } else void vscode.window.showInformationMessage(`LazyBicep: the kit is ${b.version} (was ${v || 'none'}); main.bicep is still what the map makes.`);
  };
  context.subscriptions.push(vscode.commands.registerCommand('lazybicep.updateKit', updateKit));
  const offered = 'lazybicep.kitOffered';
  if (kit.bundled && kitState(kitVersion(), kit.bundled.version) === 'older' && context.workspaceState.get(offered) !== kit.bundled.version) {
    const b = kit.bundled.version;
    void vscode.window
      .showInformationMessage(`LazyBicep: this project's kit (${kitVersion()}) is older than the extension's (${b}).`, 'Update the kit', 'Not now')
      .then((p) => {
        void context.workspaceState.update(offered, b);
        if (p === 'Update the kit') void updateKit();
      });
  }

  if (vscode.workspace.getConfiguration('lazybicep').get<boolean>('validateOnSave', true) && fs.existsSync(path.join(root, MAP))) {
    void validate(false);
  }
  return { root, validate, plans, runner, lock, last: () => last, views, kit };
}

export function deactivate(): void {}

function isWorkspaceFolder(dir: string): boolean {
  const norm = (d: string) => path.resolve(d).toLowerCase();
  return (vscode.workspace.workspaceFolders ?? []).some((f) => norm(f.uri.fsPath) === norm(dir));
}

function findRoot(): string | undefined {
  for (const f of vscode.workspace.workspaceFolders ?? []) {
    const dir = f.uri.fsPath;
    if (fs.existsSync(path.join(dir, MAP)) || fs.existsSync(path.join(dir, 'infra', 'kit.json'))) return dir;
  }
  return undefined;
}

function relative(root: string, uri: vscode.Uri): string | undefined {
  if (uri.scheme !== 'file') return undefined;
  const rel = path.relative(root, uri.fsPath).replace(/\\/g, '/');
  return rel.startsWith('..') || path.isAbsolute(rel) ? undefined : rel;
}

function setDiagnostics(root: string, collection: vscode.DiagnosticCollection, problems: Problem[]): void {
  const abs = (rel: string) => path.join(root, rel);
  const isFile = (rel: string) => fs.existsSync(abs(rel)) && fs.statSync(abs(rel)).isFile();
  const read = (rel: string) => {
    const open = vscode.workspace.textDocuments.find((d) => d.uri.fsPath.toLowerCase() === abs(rel).toLowerCase());
    if (open) return open.getText();
    return isFile(rel) ? fs.readFileSync(abs(rel), 'utf8') : '';
  };
  const byFile = new Map<string, vscode.Diagnostic[]>();
  for (const p of placeProblems(problems, isFile, read)) {
    const range = new vscode.Range(p.start.line, p.start.character, p.end.line, p.end.character);
    const d = new vscode.Diagnostic(range, p.message, p.severity === 'warning' ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error);
    d.source = 'LazyBicep';
    if (p.env) d.code = p.env;
    byFile.set(p.file, [...(byFile.get(p.file) ?? []), d]);
  }
  collection.clear();
  for (const [file, list] of byFile) collection.set(vscode.Uri.file(abs(file)), list);
}

// Generate and -Answers read the files on disk: the open, changed ones are saved first (false: one wasn't).
async function saveAll(): Promise<boolean> {
  if (!vscode.workspace.textDocuments.some((d) => d.isDirty)) return true;
  const ok = await vscode.workspace.saveAll(false);
  if (!ok) void vscode.window.showWarningMessage('LazyBicep: not every changed file could be saved; nothing was run.');
  return ok;
}

// An environment of naming.json (savedOnly: only those with answers), for an interactive run.
async function pickNamedEnvironment(root: string, savedOnly: boolean, mode: Mode): Promise<string | undefined> {
  let named: Record<string, string> = {};
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(path.join(root, 'infra', 'naming.json'), 'utf8').replace(/^\uFEFF/, ''));
    const envs = typeof raw === 'object' && raw !== null ? (raw as { environments?: unknown }).environments : undefined;
    if (typeof envs === 'object' && envs !== null) named = Object.fromEntries(Object.entries(envs).map(([k, v]) => [k, String(v)]));
  } catch {
    // no naming.json: none
  }
  const items = Object.entries(named)
    .map(([env, full]) => ({ label: env, full, saved: fs.existsSync(path.join(root, 'infra', 'environments', `${env}.json`)) }))
    .filter((i) => i.saved || !savedOnly)
    .map((i) => ({ label: i.label, description: `${i.full}${i.saved ? '' : ' (not set up yet)'}` }));
  if (!items.length) {
    void vscode.window.showWarningMessage(`LazyBicep: no environment ${savedOnly ? 'is set up yet (a dry run or a start first)' : 'in infra/naming.json'}.`);
    return undefined;
  }
  return (await vscode.window.showQuickPick(items, { placeHolder: `The environment: ${mode === 'Remove' ? 'remove everything of it' : mode}` }))?.label;
}

async function pickEnvironment(root: string, allowNew = true): Promise<string | undefined> {
  const dir = path.join(root, 'infra', 'environments');
  const existing = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : [];
  const other = 'Another environment...';
  if (!allowNew) {
    if (!existing.length) {
      void vscode.window.showWarningMessage('LazyBicep: no environment has answers yet: prepare them first.');
      return undefined;
    }
    return vscode.window.showQuickPick(existing, { placeHolder: 'The environment whose plan to show' });
  }
  const pick = await vscode.window.showQuickPick([...existing, other], { placeHolder: 'The environment whose answers to prepare' });
  if (pick !== other) return pick;
  return vscode.window.showInputBox({
    prompt: 'The environment (its abbreviation in naming.json: dev, test, stag, prod...)',
    validateInput: (v) => (/^[a-z][a-z0-9]*$/.test(v) ? undefined : 'Lower-case letters and digits'),
  });
}
