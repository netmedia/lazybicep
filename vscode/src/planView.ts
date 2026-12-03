// "Show plan" and "Start this plan": -SummaryOnly -Json in a page per environment; a start only from the page's
// button plus the typed confirmation, run as -Start -Confirm <typed> -PlanHash <the plan shown>, so exactly the
// plan read runs (or nothing: exit 5 when it changed). Agents never start (AI-Assisted Development Rules 4.9):
// nothing here starts without a person's click and typing.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { kitArgs, runKit } from './kit';
import { RunLock } from './lock';
import { PageState, Plan, confirmAll, decideStart, parseSummaryOutput, renderMessageHtml, renderPlanHtml, startArgs, startExit } from './plan';

interface Entry {
  panel: vscode.WebviewPanel;
  plan?: Plan;
  busy: boolean; // reading the plan
  confirming: boolean; // its start is being confirmed: no re-read until it is started or cancelled
  readAgain: boolean; // a read was asked while one ran (or during the start): one more after it
}

export class PlanPanels {
  private readonly panels = new Map<string, Entry>();

  constructor(
    private readonly root: string,
    private readonly shell: () => string,
    private readonly output: vscode.OutputChannel,
    private readonly lock: RunLock,
    private readonly afterStart: (code: number, next: 'problems' | 'plan' | undefined) => void,
  ) {
    // A run taken or ended: the buttons follow; a page that waited for the run reads its plan now.
    lock.onChange(() => {
      this.renderAll();
      if (this.lock.holder) return;
      for (const [env, entry] of this.panels) if (entry.readAgain && !entry.busy && !entry.confirming) void this.read(env, entry);
    });
  }

  // The page of an environment, its plan read again (Azure, read-only: nothing changes).
  async show(env: string): Promise<Plan | undefined> {
    let entry = this.panels.get(env);
    if (entry) entry.panel.reveal();
    else {
      const panel = vscode.window.createWebviewPanel('lazybicep.plan', `Plan: ${env}`, vscode.ViewColumn.Active, {
        enableScripts: true,
        localResourceRoots: [],
        retainContextWhenHidden: true,
      });
      const created: Entry = { panel, busy: false, confirming: false, readAgain: false };
      entry = created;
      this.panels.set(env, created);
      panel.onDidDispose(() => this.panels.delete(env));
      panel.webview.onDidReceiveMessage((m: unknown) => {
        const msg = (typeof m === 'object' && m !== null ? m : {}) as { type?: unknown; planHash?: unknown };
        if (msg.type === 'refresh') void this.read(env, created);
        if (msg.type === 'start' && typeof msg.planHash === 'string') void this.start(env, created, msg.planHash);
      });
    }
    return this.read(env, entry);
  }

  private page(env: string, entry: Entry): PageState {
    return { plan: entry.plan, busy: entry.busy, confirming: entry.confirming, open: this.panels.get(env) === entry };
  }

  private async read(env: string, entry: Entry): Promise<Plan | undefined> {
    // Not while its start is confirmed (the page keeps the plan being confirmed). Not while it starts, nor twice
    // at once: once more afterwards.
    if (entry.confirming) return entry.plan;
    if (entry.busy || this.lock.holder?.env === env) {
      entry.readAgain = true;
      if (!entry.plan && !entry.busy) {
        entry.panel.webview.html = renderMessageHtml(`Waiting for ${this.lock.holder?.label ?? 'the run'} to end...`, [`Then the plan of ${env} is read.`], entry.panel.webview.cspSource);
      }
      return entry.plan;
    }
    entry.busy = true;
    entry.readAgain = false;
    const csp = entry.panel.webview.cspSource;
    entry.plan = undefined;
    entry.panel.webview.html = renderMessageHtml(`Reading the plan of ${env}...`, ['Azure and GitHub are read, nothing is changed (-SummaryOnly).'], csp);
    let result: Plan | undefined;
    try {
      const r = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: `LazyBicep: reading the plan of ${env}` },
        () => runKit(this.root, this.shell(), path.join('infra', 'azure-setup.ps1'), ['-SummaryOnly', '-Environment', env, '-Json'], 600_000),
      );
      if (r.stderr.trim()) this.output.appendLine(r.stderr.trim());
      const s = parseSummaryOutput(r.stdout);
      if (s.kind === 'open') {
        entry.panel.webview.html = renderMessageHtml(`The answers of ${env} are not complete`, [...s.open.missing, s.open.message], csp, 'warning');
        void vscode.window
          .showWarningMessage(`LazyBicep: the answers of ${env} are not complete: no plan yet.`, 'Open the answers', 'Show problems')
          .then((pick) => {
            if (pick === 'Open the answers') void vscode.window.showTextDocument(vscode.Uri.file(path.join(this.root, 'infra', 'environments', `${env}.json`)));
            if (pick === 'Show problems') void vscode.commands.executeCommand('workbench.actions.view.problems');
          });
      } else {
        entry.plan = s.plan;
        result = s.plan;
      }
    } catch (e) {
      const text = (e as Error).message;
      this.output.appendLine(`-SummaryOnly -Environment ${env}: ${text}`);
      entry.panel.webview.html = renderMessageHtml(`No plan for ${env}`, [text, 'Signed in? az login, gh auth login. The LazyBicep output has the details.'], csp, 'error');
    } finally {
      entry.busy = false;
    }
    this.render(entry);
    if (entry.readAgain && this.panels.get(env) === entry) return this.read(env, entry);
    return result;
  }

  // The page of a plan; its buttons off while it is read, confirmed or any start runs.
  private render(entry: Entry): void {
    if (!entry.plan) return;
    const nonce = randomBytes(16).toString('base64');
    entry.panel.webview.html = renderPlanHtml(entry.plan, nonce, entry.panel.webview.cspSource, entry.busy || entry.confirming || !!this.lock.holder);
  }

  private renderAll(): void {
    for (const e of this.panels.values()) this.render(e);
  }

  // The start of the plan on the page: each confirmation typed exactly, the page checked again, then -Start -Confirm
  // -PlanHash in a terminal.
  private async start(env: string, entry: Entry, planHash: string): Promise<void> {
    const first = decideStart(this.page(env, entry), planHash, this.lock.holder?.label);
    if (first === 'other-start') void vscode.window.showWarningMessage(`LazyBicep: ${this.lock.holder?.label} is running; one run at a time.`);
    if (first !== 'go' || !entry.plan) return;
    const plan = entry.plan;
    entry.confirming = true;
    this.render(entry);
    let typed: string[] | undefined;
    try {
      typed = await confirmAll(plan, (expected, i, count, check) =>
        Promise.resolve(
          vscode.window.showInputBox({
            title: `Start ${env}${count > 1 ? ` (${i + 1}/${count})` : ''}`,
            prompt: i === 0 ? plan.question : `Type \`${expected}\` to confirm.`,
            placeHolder: expected,
            ignoreFocusOut: true,
            validateInput: check,
          }),
        ),
      );
    } finally {
      entry.confirming = false;
    }
    if (!typed) {
      this.render(entry);
      void vscode.window.showInformationMessage(`LazyBicep: not started; nothing was changed in ${env}.`);
      return;
    }
    // Checked again: while the person typed, the page may have closed or another start begun.
    const again = decideStart(this.page(env, entry), planHash, this.lock.holder?.label, true);
    if (again !== 'go' || !this.lock.take(`Start of ${env}`, env)) {
      this.render(entry);
      void vscode.window.showWarningMessage(
        again === 'other-start' || again === 'go'
          ? `LazyBicep: ${this.lock.holder?.label} is running; ${env} was not started.`
          : `LazyBicep: the plan of ${env} is no longer the one on the page: not started, nothing was changed.`,
      );
      return;
    }
    this.renderAll();
    let code = -1;
    try {
      code = await runInTerminal(`LazyBicep: start ${env}`, this.root, this.shell(), path.join('infra', 'azure-setup.ps1'), startArgs(plan, typed));
    } finally {
      this.lock.release();
    }
    const meaning = startExit(code, env);
    const show = meaning.level === 'info' ? vscode.window.showInformationMessage : meaning.level === 'warning' ? vscode.window.showWarningMessage : vscode.window.showErrorMessage;
    void show(`LazyBicep: ${meaning.text}`);
    this.afterStart(code, meaning.next);
    this.renderAll();
    // The plan shown is used up: read again (after a start there is less to do; exit 5: the new plan).
    if (this.panels.get(env) === entry && !entry.busy) void this.read(env, entry);
  }
}

// A kit run in a terminal of its own (no input: everything was confirmed), its exit code when it ends. Closing the
// terminal doesn't stop the run: a start halfway is worse than one that finishes unseen.
function runInTerminal(name: string, root: string, shell: string, script: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const write = new vscode.EventEmitter<string>();
    let started = false;
    const crlf = (s: string) => s.replace(/\r?\n/g, '\r\n');
    const pty: vscode.Pseudoterminal = {
      onDidWrite: write.event,
      open: () => {
        if (started) return;
        started = true;
        write.fire(`\x1b[90m> ${script} ${args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}\x1b[0m\r\n\r\n`);
        const child = spawn(shell, kitArgs(script, args), { cwd: root, windowsHide: true });
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (d: string) => write.fire(crlf(d)));
        child.stderr.on('data', (d: string) => write.fire(`\x1b[31m${crlf(d)}\x1b[0m`));
        child.on('error', (e) => {
          write.fire(`\r\n\x1b[31mCan't run ${shell}: ${e.message}\x1b[0m\r\n`);
          resolve(2);
        });
        child.on('close', (c) => {
          write.fire(`\r\n\x1b[90m[exit ${c ?? -1}]\x1b[0m\r\n`);
          resolve(c ?? -1);
        });
        child.stdin.end();
      },
      close: () => {},
    };
    vscode.window.createTerminal({ name, pty }).show();
  });
}
