// The run page (runView.ts) in an editor panel: one at a time, as one run is. The runner gives it the run's events
// and asks its questions through it; what the person answers comes back. Closed while a question is open: the
// runner asks whether to stop the run, and opens the page again if not.
import * as vscode from 'vscode';
import { Ask, BACK, DeployRun, answerConfirm, answerMulti, answerSelect, answerText, confirmDefault, multiDefault } from './protocol';
import { Answered, DeployState, RunEnd, RunHead, RunStep, renderAsk, renderDeploys, renderEnd, renderLog, renderRunPage, renderSteps, renderWaiting } from './runView';
import { randomBytes } from 'node:crypto';

const nonce = () => randomBytes(16).toString('base64');

const MAX_LOG = 600;

export class RunPage {
  private panel: vscode.WebviewPanel | undefined;
  private head: RunHead = { label: '', project: '', command: '' };
  private steps: RunStep[] = [];
  private answered: Answered[] = [];
  private deploys: DeployState[] = [];
  private log: string[] = [];
  private asked = 0;
  private running = false;
  private end: RunEnd | undefined;
  private pending: { ask: Ask; resolve: (answer: string | undefined) => void } | undefined;

  constructor(
    private readonly onStop: () => void, // the person's Cancel or Stop: the runner asks first
    private readonly showOutput: () => void,
  ) {}

  dispose(): void {
    this.panel?.dispose();
  }

  // A new run: the page drawn afresh (and opened).
  start(head: RunHead): void {
    this.head = head;
    this.steps = [];
    this.answered = [];
    this.deploys = [];
    this.log = [];
    this.asked = 0;
    this.running = true;
    this.end = undefined;
    this.pending = undefined;
    this.show(true);
  }

  // The question asked now, as the page's card; undefined when the person cancels or closes the page.
  ask(a: Ask): Promise<string | undefined> {
    this.pending?.resolve(undefined);
    this.asked++;
    return new Promise((resolve) => {
      this.pending = { ask: a, resolve };
      if (!this.panel) this.show(false);
      else {
        this.panel.reveal(undefined, false);
        this.sendMain();
      }
    });
  }

  // The question is no longer open (the run stopped or ended).
  closeAsk(): void {
    const p = this.pending;
    this.pending = undefined;
    p?.resolve(undefined);
    this.sendMain();
  }

  answeredWith(a: Ask, answer: string): void {
    if (answer === BACK) {
      this.answered.pop();
    } else {
      const shown = a.kind === 'confirm' ? (answer === 'y' ? 'yes' : 'no') : answer === '' ? `${a.default || 'empty'} (default)` : answer;
      this.answered.push({ question: shortQuestion(a), answer: shown });
    }
    this.sendSteps();
  }

  headEvent(text: string): void {
    for (const s of this.steps) if (s.state === 'now') s.state = 'done';
    this.steps.push({ text, state: 'now' });
    this.sendSteps();
  }

  error(): void {
    const now = this.steps.find((s) => s.state === 'now');
    if (now) now.state = 'bad';
    this.sendSteps();
  }

  lines(lines: string[]): void {
    this.log.push(...lines);
    if (this.log.length > MAX_LOG) this.log.splice(0, this.log.length - MAX_LOG);
    void this.panel?.webview.postMessage({ log: renderLog(lines) });
  }

  deploy(run: DeployRun): void {
    const at = this.deploys.findIndex((d) => d.run.label === run.label);
    const d: DeployState = { run, url: '', startedAt: 0, conclusion: '' };
    if (at >= 0) this.deploys[at] = d;
    else this.deploys.push(d);
    this.sendMain();
  }

  started(label: string, url: string): void {
    const d = this.deploys.find((x) => x.run.label === label);
    if (d) {
      d.url = url;
      d.startedAt = Date.now();
    }
    this.sendMain();
  }

  deployed(label: string, conclusion: string): void {
    const d = this.deploys.find((x) => x.run.label === label);
    if (d) d.conclusion = conclusion;
    this.sendMain();
  }

  finish(end: RunEnd): void {
    this.running = false;
    this.end = end;
    for (const s of this.steps) if (s.state === 'now') s.state = end.tone === 'bad' ? 'bad' : 'done';
    this.pending?.resolve(undefined);
    this.pending = undefined;
    this.sendSteps();
    this.sendMain();
  }

  get visible(): boolean {
    return !!this.panel?.visible;
  }

  // For the tests (a person who takes every offered default): the question open now, and its default answered.
  pendingAsk(): Ask | undefined {
    return this.pending?.ask;
  }

  answerDefault(): boolean {
    const p = this.pending;
    if (!p) return false;
    const a = p.ask;
    let v: string;
    if (a.kind === 'confirm') v = answerConfirm(confirmDefault(a));
    else if (a.kind === 'multi') v = answerMulti(a, multiDefault(a).filter((x) => a.options.includes(x)));
    else if (a.kind === 'select' || a.kind === 'menu') {
      const want = (a.previous ?? a.default).toLowerCase();
      v = a.options.find((o) => o.toLowerCase() === want) ?? a.options[0] ?? '';
    } else v = answerText(a.previous ?? '');
    this.pending = undefined;
    p.resolve(v);
    return true;
  }

  private mainHtml(): string {
    let h = '';
    if (this.end) h += renderEnd(this.end);
    if (this.pending) h += renderAsk(this.pending.ask, this.asked);
    if (this.deploys.length) h += renderDeploys(this.deploys);
    if (!this.pending && !this.end) h += renderWaiting(this.running, this.deploys.length > 0);
    return h;
  }

  private sendMain(): void {
    void this.panel?.webview.postMessage({ part: 'main', html: this.mainHtml() });
  }

  private sendSteps(): void {
    void this.panel?.webview.postMessage({ part: 'steps', html: renderSteps(this.steps, this.answered, this.running) });
  }

  private show(preserveFocus: boolean): void {
    if (this.panel) {
      this.panel.title = this.head.label;
      this.draw();
      this.panel.reveal(undefined, preserveFocus);
      return;
    }
    const panel = vscode.window.createWebviewPanel('lazybicep.run', this.head.label, { viewColumn: vscode.ViewColumn.Active, preserveFocus }, { enableScripts: true, localResourceRoots: [], retainContextWhenHidden: true });
    this.panel = panel;
    panel.onDidDispose(() => {
      if (this.panel === panel) this.panel = undefined;
      // A question open: the runner asks whether to stop.
      const p = this.pending;
      this.pending = undefined;
      p?.resolve(undefined);
    });
    panel.webview.onDidReceiveMessage((m: unknown) => this.receive(m));
    this.draw();
  }

  private draw(): void {
    if (!this.panel) return;
    this.panel.title = this.head.label;
    this.panel.webview.html = renderRunPage(this.head, { steps: renderSteps(this.steps, this.answered, this.running), main: this.mainHtml(), log: renderLog(this.log) }, nonce(), this.panel.webview.cspSource);
  }

  private receive(raw: unknown): void {
    if (typeof raw !== 'object' || raw === null) return;
    const m = raw as { msg?: Record<string, unknown>; web?: unknown; answer?: unknown; picked?: unknown; back?: unknown; stop?: unknown };
    if (m.msg?.output) return this.showOutput();
    if (m.msg?.close) return this.panel?.dispose();
    if (typeof m.web === 'string' && /^https:\/\/github\.com\//.test(m.web)) {
      void vscode.env.openExternal(vscode.Uri.parse(m.web));
      return;
    }
    if (m.stop) {
      if (this.running) this.onStop();
      return;
    }
    const p = this.pending;
    if (!p) return;
    let answer: string | undefined;
    try {
      if (m.back === true && p.ask.canBack) answer = BACK;
      else if (Array.isArray(m.picked)) answer = answerMulti(p.ask, m.picked.map(String));
      else if (typeof m.answer === 'string') answer = p.ask.kind === 'select' || p.ask.kind === 'menu' ? answerSelect(p.ask, m.answer) : p.ask.kind === 'confirm' ? (m.answer === 'y' ? 'y' : 'n') : answerText(m.answer);
    } catch {
      answer = undefined;
    }
    if (answer === undefined) {
      this.sendMain(); // not an answer it takes: the card again
      return;
    }
    this.pending = undefined;
    p.resolve(answer);
    this.sendMain();
  }
}

// A question as the steps' list shows it: its prompt, or the question up to its first stop.
function shortQuestion(a: Ask): string {
  const q = a.prompt && a.prompt.length < a.question.length ? a.prompt : a.question;
  return q.replace(/\s*[(:?].*$/, '') || q;
}
