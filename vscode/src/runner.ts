// The interactive runs: azure-setup.ps1 -Ui -<Mode> on the run page (runPage.ts): its questions as cards there, its
// steps, its deploy runs, its end; the whole log in an output channel too. Every question is the person's to answer: a
// change is made only when the setup asks and the person says yes (or types the name it asks for).
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { kitArgs } from './kit';
import { LABELS, Mode, modeArgs } from './modes';
import { RunLock } from './lock';
import { renderDnsHtml } from './plan';
import { BACK, DnsRecord, UiSession } from './protocol';
import { readMap } from './project';
import { RunPage } from './runPage';
import { RunEnd } from './runView';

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
  readonly page: RunPage;

  constructor(
    private readonly root: string,
    private readonly shell: () => string,
    private readonly output: vscode.OutputChannel,
    private readonly lock: RunLock,
    private readonly after: (mode: Mode, result: RunResult) => void,
  ) {
    this.status.command = 'lazybicep.stopRun';
    this.page = new RunPage(() => void this.stop(), () => this.output.show(true));
  }

  dispose(): void {
    this.status.dispose();
    this.page.dispose();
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
    const page = this.page;
    out.appendLine('');
    out.appendLine(`── ${label}: azure-setup.ps1 ${args.join(' ')}`);
    page.start({ label, project: projectName(this.root), command: `infra/azure-setup.ps1 ${args.join(' ')}` });
    const log = (lines: string[]) => {
      lines.forEach((l) => out.appendLine(l));
      page.lines(lines);
    };
    const dns: { title: string; records: DnsRecord[] }[] = [];
    let steps = 0;
    let lastError = '';

    return new Promise<RunResult>((resolve) => {
      let child: ChildProcessWithoutNullStreams;
      let stoppedByPerson = false;
      let finished = false;
      const stop = () => {
        if (finished || stoppedByPerson) return;
        stoppedByPerson = true;
        page.closeAsk();
        killTree(child?.pid);
      };
      this.stopCurrent = stop;
      const session = new UiSession(
        {
          ask: async (a) => {
            // A question: asked on the run page until answered, or the person stops the run (asked first).
            for (;;) {
              if (finished || stoppedByPerson) return undefined;
              const answer = await page.ask(a);
              if (finished || stoppedByPerson) return undefined;
              if (answer !== undefined) {
                out.appendLine(answer === BACK ? '  ↑ back to the previous question' : `  ? ${a.question}  › ${answer || `(${a.default || 'empty'})`}`);
                page.answeredWith(a, answer);
                return answer;
              }
              if (await confirmStop(label)) {
                stop();
                return undefined;
              }
            }
          },
          log,
          event: (e) => {
            if (e.t === 'head') page.headEvent(e.text);
            if (e.t === 'dns') dns.push({ title: e.title, records: e.records });
            if (e.t === 'steps') steps += e.items.length;
            if (e.t === 'error') {
              lastError = e.text;
              page.error();
            }
            if (e.t === 'deploy') page.deploy(e.run);
            if (e.t === 'started') page.started(e.label, e.url);
            if (e.t === 'deployed') page.deployed(e.label, e.conclusion);
          },
          refuse: (reason) => {
            log([`  ✗ ${reason}`]);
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
        page.closeAsk();
        await session.end().catch(() => undefined);
        const stopped = stoppedByPerson || session.stopped;
        if (stopped) log(['  ✗ Stopped.']);
        out.appendLine(`── exit ${code}`);
        const open = session.summary?.open ?? [];
        const e = endOf(label, code, stopped, !!session.summary, open, lastError, steps, session.summary?.cancelled ?? false);
        page.finish(e);
        // The page closed: the end as a message too.
        if (!page.visible) notify(e, out);
        for (const d of dns) showDns(d.title, d.records);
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
        log([`  ✗ Can't run ${this.shell()}: ${(e as Error).message}`]);
        void end(2);
        return;
      }
      child.stdin.on('error', () => undefined); // the setup ended while an answer was on its way
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (d: string) => {
        session.push(d).catch((e: Error) => {
          log([`  ✗ ${e.message}`]);
          stop();
        });
      });
      child.stderr.on('data', (d: string) => {
        out.append(d);
        page.lines(d.split(/\r?\n/).filter((l) => l.trim()));
      });
      child.on('error', (e) => {
        log([`  ✗ Can't run ${this.shell()}: ${e.message}`]);
        void end(2);
      });
      child.on('close', (c) => void end(c ?? -1));
    });
  }
}

function projectName(root: string): string {
  try {
    return readMap(fs.readFileSync(path.join(root, 'infra', 'infra.map.json'), 'utf8')).name || path.basename(root);
  } catch {
    return path.basename(root);
  }
}

// The run's end (exit codes: infra/UI-PROTOCOL.md), for the run page. An exit without the setup's summary is an
// error whatever its code (PowerShell refused the parameters, the setup didn't start).
export function endOf(label: string, code: number, stopped: boolean, hasSummary: boolean, open: string[], error: string, steps: number, cancelled: boolean): RunEnd {
  if (stopped) return { tone: 'warn', title: `${label} stopped`, lines: ['What was done before stays; a dry run shows the state.'] };
  if (cancelled) return { tone: 'off', title: `${label} cancelled`, lines: ['Nothing was changed.'] };
  if (code === 3) return { tone: 'warn', title: `${label}: the answers are incomplete or unusable`, lines: ['Nothing was changed.'] };
  if (!hasSummary || (code !== 0 && code !== 1)) return { tone: 'bad', title: `${label} stopped with an error`, lines: [error || `exit ${code}`] };
  if (code === 0) return { tone: 'ok', title: `${label} done`, lines: steps ? [`${steps} next step${steps > 1 ? 's' : ''} by hand: what happens lists them.`] : [] };
  return { tone: 'warn', title: `${label} done, ${open.length} open`, lines: open.map((o) => `– ${o}`) };
}

function notify(e: RunEnd, out: vscode.OutputChannel): void {
  const text = `LazyBicep: ${e.title}${e.lines.length ? `: ${e.lines[0]}` : '.'}`;
  const show = (pick?: string) => pick === 'Show the output' && out.show();
  if (e.tone === 'bad') void vscode.window.showErrorMessage(text, 'Show the output').then(show);
  else if (e.tone === 'warn') void vscode.window.showWarningMessage(text, 'Show the output').then(show);
  else void vscode.window.showInformationMessage(text);
}

async function confirmStop(label: string): Promise<boolean> {
  const pick = await vscode.window.showWarningMessage(
    `Stop ${label}? What it did already stays (a start halfway: run it again to finish).`,
    { modal: true },
    'Stop',
  );
  return pick === 'Stop';
}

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

// The DNS records to add at the domain's DNS host, in a page of their own (no script).
function showDns(title: string, records: DnsRecord[]): void {
  const panel = vscode.window.createWebviewPanel('lazybicep.dns', 'DNS records', vscode.ViewColumn.Beside, { enableScripts: false, localResourceRoots: [] });
  panel.webview.html = renderDnsHtml(title, records, panel.webview.cspSource);
}
