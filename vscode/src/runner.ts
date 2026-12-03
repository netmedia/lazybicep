// The interactive runs (milestone D): azure-setup.ps1 -Ui -<Mode>, its questions as VS Code inputs, its log in an
// output channel, its steps as the progress, the end as a message. Every question is the person's to answer: a
// change is made only when the setup asks and the person says yes (or types the name it asks for).
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { kitArgs } from './kit';
import { LABELS, Mode, modeArgs } from './modes';
import { RunLock } from './lock';
import { renderDnsHtml } from './plan';
import { Ask, BACK, DnsRecord, UiSession, answerConfirm, answerMulti, answerSelect, answerText, confirmDefault, multiDefault } from './protocol';

export interface RunOptions {
  env?: string; // the environment modes
  extra?: string[]; // -Key <key>, -Kind <kind>, -ImportBicep <path>, -SpecFile <file>
  title?: string;
}

export interface RunResult {
  code: number;
  stopped: boolean;
  open: string[];
}

export class Runner {
  private stopCurrent: (() => void) | undefined;
  private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 9);

  constructor(
    private readonly root: string,
    private readonly shell: () => string,
    private readonly output: vscode.OutputChannel,
    private readonly lock: RunLock,
    private readonly after: (mode: Mode, result: RunResult) => void,
  ) {
    this.status.command = 'lazybicep.stopRun';
  }

  dispose(): void {
    this.status.dispose();
  }

  // The Stop of the running run (the status bar, the command): asked first.
  async stop(): Promise<void> {
    const label = this.lock.holder?.label;
    if (!this.stopCurrent || !label) {
      void vscode.window.showInformationMessage('LazyBicep: no run to stop.');
      return;
    }
    const stop = this.stopCurrent;
    if (await confirmStop(label)) stop();
  }

  async run(mode: Mode, options: RunOptions = {}): Promise<RunResult | undefined> {
    const label = options.title ?? (options.env ? `${LABELS[mode]} of ${options.env}` : LABELS[mode]);
    if (!this.lock.take(label, options.env ?? '')) {
      void vscode.window.showWarningMessage(`LazyBicep: ${this.lock.holder?.label} is running; one run at a time.`);
      return undefined;
    }
    void vscode.commands.executeCommand('setContext', 'lazybicep.running', true);
    this.status.text = `$(debug-stop) Stop: ${label}`;
    this.status.tooltip = `LazyBicep: ${label} is running; click to stop it (asked first)`;
    this.status.show();
    try {
      return await this.runLocked(mode, label, modeArgs(mode, options.env, options.extra));
    } catch (e) {
      this.output.appendLine(`  ✗ ${(e as Error).message}`);
      void vscode.window.showErrorMessage(`LazyBicep: ${label} couldn't run: ${(e as Error).message}`);
      return { code: 2, stopped: false, open: [] };
    } finally {
      this.stopCurrent = undefined;
      this.status.hide();
      void vscode.commands.executeCommand('setContext', 'lazybicep.running', false);
      this.lock.release();
    }
  }

  private runLocked(mode: Mode, label: string, args: string[]): Promise<RunResult> {
    const out = this.output;
    out.appendLine('');
    out.appendLine(`── ${label}: azure-setup.ps1 ${args.join(' ')}`);
    out.show(true);
    const dns: { title: string; records: DnsRecord[] }[] = [];
    let steps = 0;
    let lastError = '';

    return new Promise<RunResult>((resolve, reject) => {
      const progressDone = vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `LazyBicep: ${label}`, cancellable: true },
        (progress, token) =>
          new Promise<void>((done) => {
            let child: ChildProcessWithoutNullStreams;
            let stoppedByPerson = false;
            let finished = false;
            const stop = () => {
              if (finished || stoppedByPerson) return;
              stoppedByPerson = true;
              openInput?.hide();
              killTree(child?.pid);
            };
            this.stopCurrent = stop;
            // Cancel asks first; declined, the run goes on and the status bar's Stop stays.
            token.onCancellationRequested(async () => {
              if (!finished && (await confirmStop(label))) stop();
            });
            const session = new UiSession(
              {
                ask: async (a) => {
                  // A question: asked until answered, or the person stops the run.
                  for (;;) {
                    if (finished || stoppedByPerson) return undefined;
                    const answer = await askPerson(a, label);
                    if (finished || stoppedByPerson) return undefined;
                    if (answer !== undefined) {
                      out.appendLine(answer === BACK ? '  ↑ back to the previous question' : `  ? ${a.question}  › ${answer || `(${a.default || 'empty'})`}`);
                      return answer;
                    }
                    if (await confirmStop(label)) {
                      stop();
                      return undefined;
                    }
                  }
                },
                log: (lines) => lines.forEach((l) => out.appendLine(l)),
                event: (e) => {
                  if (e.t === 'head') progress.report({ message: e.text });
                  if (e.t === 'dns') dns.push({ title: e.title, records: e.records });
                  if (e.t === 'steps') steps += e.items.length;
                  if (e.t === 'error') lastError = e.text;
                },
                refuse: (reason) => {
                  out.appendLine(`  ✗ ${reason}`);
                  void vscode.window.showErrorMessage(`LazyBicep: ${reason}.`);
                  stop();
                },
              },
              (line) => {
                // Only to a running setup (an answer after it ended goes nowhere).
                if (!finished && !stoppedByPerson && child.stdin.writable) child.stdin.write(line + '\n', 'utf8');
              },
            );
            const end = async (code: number) => {
              if (finished) return;
              finished = true;
              // A question still open (the run stopped or crashed): closed, so nothing waits for it.
              openInput?.hide();
              await session.end().catch(() => undefined);
              const stopped = stoppedByPerson || session.stopped;
              if (stopped) out.appendLine('  ✗ Stopped.');
              out.appendLine(`── exit ${code}`);
              const open = session.summary?.open ?? [];
              report(label, code, stopped, !!session.summary, open, lastError, steps, session.summary?.cancelled ?? false, out);
              for (const d of dns) showDns(d.title, d.records);
              done();
              const result = { code, stopped, open };
              this.after(mode, result);
              resolve(result);
            };
            try {
              child = spawn(this.shell(), kitArgs(path.join('infra', 'azure-setup.ps1'), args), {
                cwd: this.root,
                windowsHide: true,
                // Its own process group elsewhere, so Stop ends what it started too (az, gh).
                detached: process.platform !== 'win32',
              });
            } catch (e) {
              out.appendLine(`  ✗ Can't run ${this.shell()}: ${(e as Error).message}`);
              void end(2);
              return;
            }
            child.stdin.on('error', () => undefined); // the setup ended while an answer was on its way
            child.stdout.setEncoding('utf8');
            child.stderr.setEncoding('utf8');
            child.stdout.on('data', (d: string) => {
              session.push(d).catch((e: Error) => {
                out.appendLine(`  ✗ ${e.message}`);
                stop();
              });
            });
            child.stderr.on('data', (d: string) => out.append(d));
            child.on('error', (e) => {
              out.appendLine(`  ✗ Can't run ${this.shell()}: ${e.message}`);
              void end(2);
            });
            child.on('close', (c) => void end(c ?? -1));
          }),
      );
      Promise.resolve(progressDone).then(undefined, reject);
    });
  }
}

// The run's end as a message (exit codes: infra/UI-PROTOCOL.md). An exit without the setup's summary is an error
// whatever its code (PowerShell refused the parameters, the setup didn't start).
function report(label: string, code: number, stopped: boolean, hasSummary: boolean, open: string[], error: string, steps: number, cancelled: boolean, out: vscode.OutputChannel): void {
  const show = (pick?: string) => pick === 'Show the log' && out.show();
  if (stopped) {
    void vscode.window.showWarningMessage(`LazyBicep: ${label} stopped. What was done before stays; a dry run shows the state.`, 'Show the log').then(show);
  } else if (cancelled) {
    void vscode.window.showInformationMessage(`LazyBicep: ${label} cancelled; nothing was changed.`);
  } else if (code === 3) {
    void vscode.window.showWarningMessage(`LazyBicep: ${label}: the answers are incomplete or unusable; nothing was changed.`, 'Show the log').then(show);
  } else if (!hasSummary || (code !== 0 && code !== 1)) {
    void vscode.window.showErrorMessage(`LazyBicep: ${label} stopped with an error${error ? `: ${error}` : ` (exit ${code})`}.`, 'Show the log').then(show);
  } else if (code === 0) {
    void vscode.window.showInformationMessage(`LazyBicep: ${label} done${steps ? `; ${steps} next step${steps > 1 ? 's' : ''} by hand in the log` : ''}.`, 'Show the log').then(show);
  } else {
    void vscode.window.showWarningMessage(`LazyBicep: ${label} done, ${open.length} open (the log lists them).`, 'Show the log').then(show);
  }
}

async function confirmStop(label: string): Promise<boolean> {
  const pick = await vscode.window.showWarningMessage(
    `Stop ${label}? What it did already stays (a start halfway: run it again to finish).`,
    { modal: true },
    'Stop',
  );
  return pick === 'Stop';
}

// The question on screen, if any (one run at a time, so one question).
let openInput: { hide(): void } | undefined;

// The setup and what it started (az, gh): the process tree on Windows, the process group elsewhere.
function killTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true }).on('error', () => undefined);
    return;
  }
  try {
    process.kill(-pid);
  } catch {
    try {
      process.kill(pid);
    } catch {
      // gone already
    }
  }
}

// One question to the person: a pick for select, confirm and multi, an input box for text (typed confirmations
// too: what the person types is sent, never a filled-in value). BACK for the back button, undefined when closed.
function askPerson(a: Ask, label: string): Promise<string | undefined> {
  const title = `${label}${a.danger ? ' ⚠' : ''}`;
  if (a.kind === 'select' || a.kind === 'confirm' || a.kind === 'multi') return pick(a, title);
  return input(a, title);
}

function input(a: Ask, title: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const box = vscode.window.createInputBox();
    openInput = box;
    let answered = false;
    box.title = title;
    box.prompt = a.question + (a.default ? ` (empty: ${a.default})` : '');
    box.placeholder = a.default;
    box.value = a.previous ?? '';
    box.ignoreFocusOut = true;
    if (a.canBack) box.buttons = [vscode.QuickInputButtons.Back];
    box.onDidTriggerButton(() => {
      answered = true;
      box.hide();
      resolve(BACK);
    });
    box.onDidAccept(() => {
      answered = true;
      box.hide();
      resolve(answerText(box.value));
    });
    box.onDidHide(() => {
      if (openInput === box) openInput = undefined;
      box.dispose();
      if (!answered) resolve(undefined);
    });
    box.show();
  });
}

function pick(a: Ask, title: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const qp = vscode.window.createQuickPick<vscode.QuickPickItem & { value: string }>();
    openInput = qp;
    let answered = false;
    qp.title = title;
    qp.placeholder = a.question;
    qp.ignoreFocusOut = true;
    if (a.canBack) qp.buttons = [vscode.QuickInputButtons.Back];
    if (a.kind === 'confirm') {
      const yes = { label: 'Yes', value: answerConfirm(true), description: a.danger ? 'a destructive change' : undefined };
      const no = { label: 'No', value: answerConfirm(false) };
      // A destructive change defaults to no: No first and chosen.
      const defYes = confirmDefault(a);
      qp.items = defYes ? [yes, no] : [no, yes];
      qp.activeItems = [defYes ? yes : no];
    } else {
      const items = a.options.map((o, i) => ({ label: o, value: o, description: a.labels[i] && a.labels[i] !== o ? a.labels[i] : undefined }));
      qp.items = items;
      if (a.kind === 'multi') {
        qp.canSelectMany = true;
        const picked = multiDefault(a);
        qp.selectedItems = items.filter((i) => picked.includes(i.value));
        qp.placeholder = `${a.question} (none picked: none)`;
      } else {
        const v = (a.previous ?? a.default).toLowerCase();
        const active = items.find((i) => i.value.toLowerCase() === v);
        if (active) qp.activeItems = [active];
      }
    }
    qp.onDidTriggerButton(() => {
      answered = true;
      qp.hide();
      resolve(BACK);
    });
    qp.onDidAccept(() => {
      let value: string | undefined;
      if (a.kind === 'multi') value = answerMulti(a, qp.selectedItems.map((i) => i.value));
      else {
        const chosen = qp.activeItems[0]?.value ?? qp.selectedItems[0]?.value;
        value = chosen === undefined ? undefined : a.kind === 'select' ? answerSelect(a, chosen) : chosen;
      }
      if (value === undefined) return;
      answered = true;
      qp.hide();
      resolve(value);
    });
    qp.onDidHide(() => {
      if (openInput === qp) openInput = undefined;
      qp.dispose();
      if (!answered) resolve(undefined);
    });
    qp.show();
  });
}

// The DNS records to add at the domain's DNS host, in a page of their own (no script).
function showDns(title: string, records: DnsRecord[]): void {
  const panel = vscode.window.createWebviewPanel('lazybicep.dns', 'DNS records', vscode.ViewColumn.Beside, { enableScripts: false, localResourceRoots: [] });
  panel.webview.html = renderDnsHtml(title, records, panel.webview.cspSource);
}
