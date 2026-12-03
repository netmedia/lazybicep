// LazyBicep for VS Code: a front end to the project's own kit (infra/), as lazybicep is. It never does the work
// itself: the map and the answers get their schemas, -Validate -Json's problems go on their lines, the tree shows
// the project, the commands run the kit's scripts. Nothing here starts anything in Azure.
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { defaultShell, runKit } from './kit';
import { KitError, Problem, ValidateResult, locate, parseValidateOutput, placeProblems } from './problems';
import { envOfFile, isGenerated, readKitVersion, validateSupport } from './project';
import { ValidateQueue } from './queue';
import { PlanPanels } from './planView';
import { ProjectTree } from './tree';

const MAP = 'infra/infra.map.json';

export interface Api {
  root: string;
  validate(full: boolean): Promise<ValidateResult | undefined>;
  plans: PlanPanels;
  last(): ValidateResult | undefined;
  tree: ProjectTree;
}

export async function activate(context: vscode.ExtensionContext): Promise<Api | undefined> {
  const root = findRoot();
  if (!root) return undefined;
  await vscode.commands.executeCommand('setContext', 'lazybicep.active', true);

  const output = vscode.window.createOutputChannel('LazyBicep');
  const diagnostics = vscode.languages.createDiagnosticCollection('lazybicep');
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10);
  status.command = 'lazybicep.validate';
  const tree = new ProjectTree(root);
  context.subscriptions.push(output, diagnostics, status, vscode.window.registerTreeDataProvider('lazybicep.project', tree));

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
          : `LazyBicep kit ${v || '(no infra/kit.json)'}: click to validate`;
    status.show();
  };
  showStatus();

  const shell = () => vscode.workspace.getConfiguration('lazybicep').get<string>('powershell') || defaultShell();
  const setupScript = path.join('infra', 'azure-setup.ps1');

  // -Validate -Json: the problems on their lines, the tree's environments, the status bar. A run that stops (the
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
      tree.setReport(last);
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
  const plans = new PlanPanels(root, shell, output, (_code, next) => {
    tree.refresh();
    void validate(false);
    if (next === 'problems') void vscode.commands.executeCommand('workbench.actions.view.problems');
  });

  // On save of the map, an answers file, naming.json or the catalog: -Validate -NoBuild, debounced.
  let timer: NodeJS.Timeout | undefined;
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((doc) => {
      const rel = relative(root, doc.uri);
      if (!rel) return;
      if (rel === MAP || rel === 'infra/catalog' || rel.startsWith('infra/catalog/')) tree.refresh();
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
      // A person's edit makes the document dirty; a reload from disk (generate.ps1, git) doesn't.
      if (!e.contentChanges.length || !e.document.isDirty || warned.has(e.document.uri.toString())) return;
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
      if (!(await saveAll())) return;
      const r = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'LazyBicep: generating main.bicep and the workflows' },
        () => runKit(root, shell(), path.join('infra', 'generate.ps1'), []),
      );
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
      const env = item?.env ?? (await pickEnvironment(root));
      if (!env || !(await saveAll())) return;
      const r = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `LazyBicep: preparing the answers of ${env}` },
        () => runKit(root, shell(), setupScript, ['-Answers', '-Environment', env]),
      );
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
      tree.refresh();
      void validate(false);
    }),
    vscode.commands.registerCommand('lazybicep.showPlan', async (item?: { env?: string }) => {
      const env = item?.env ?? (await pickEnvironment(root, false));
      if (!env || !(await saveAll())) return;
      await plans.show(env);
    }),
    vscode.commands.registerCommand('lazybicep.refresh', () => {
      tree.refresh();
      void validate(false);
    }),
    vscode.commands.registerCommand('lazybicep.openResource', async (key: string) => {
      const uri = vscode.Uri.file(path.join(root, MAP));
      const doc = await vscode.workspace.openTextDocument(uri);
      const at = locate(doc.getText(), `resources[key=${key}]`);
      const editor = await vscode.window.showTextDocument(doc);
      const range = new vscode.Range(doc.positionAt(at.offset), doc.positionAt(at.offset + at.length));
      editor.selection = new vscode.Selection(range.start, range.end);
      editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    }),
  );

  if (vscode.workspace.getConfiguration('lazybicep').get<boolean>('validateOnSave', true) && fs.existsSync(path.join(root, MAP))) {
    void validate(false);
  }
  return { root, validate, plans, last: () => last, tree };
}

export function deactivate(): void {}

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
