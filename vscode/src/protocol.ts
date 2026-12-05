// A client of the -Ui protocol (infra/UI-PROTOCOL.md, version 1), as lazybicep.ps1 is: the setup's events come in
// as lines ('@@ui ' + JSON; any other line is plain output), each 'ask' gets exactly one line back. No vscode
// import: unit-tested against recorded runs (test/fixtures/ui-*.txt).

export const PROTOCOL = 1;

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : []);

export type AskKind = 'text' | 'select' | 'multi' | 'confirm' | 'menu';

export interface Ask {
  kind: AskKind;
  question: string;
  prompt: string;
  default: string;
  options: string[];
  labels: string[]; // the options with a tag to show (as many as options, or none)
  danger: boolean;
  canBack: boolean;
  previous: string | undefined; // asked again after '<': the earlier answer, offered, never sent by itself
}

export interface Summary {
  env: string;
  ghEnv: string;
  open: string[];
  code: number | undefined;
  cancelled: boolean;
  added: string;
  removed: boolean;
  key: string;
}

export type UiEvent =
  | { t: 'hello'; protocol: number; kit: string }
  | { t: 'head'; text: string }
  | { t: 'line'; text: string; color: string }
  | { t: 'ok' | 'missing' | 'note' | 'error'; text: string }
  | { t: 'auto'; question: string; value: string }
  | { t: 'ask'; ask: Ask }
  | { t: 'back' }
  | { t: 'env'; env: string; ghEnv: string; saved: boolean }
  | { t: 'saved'; env: string }
  | { t: 'res'; key: string; name: string; state: string; group: string }
  | { t: 'cost'; currency: string; rows: { what: string; amount: string; key: string; size: string }[]; totalText: string }
  | { t: 'deploy'; run: DeployRun }
  | { t: 'started'; label: string; id: string; url: string }
  | { t: 'deployed'; label: string; conclusion: string }
  | { t: 'dns'; title: string; records: DnsRecord[] }
  | { t: 'plan'; env: string; planHash: string; question: string }
  | { t: 'steps'; items: { title: string; where: string; what: string[] }[] }
  | { t: 'summary'; summary: Summary }
  | { t: 'unknown'; name: string }; // a newer kit's event: ignored (protocol rule)

// -Deploy: one workflow run it will start (a group's deploy-<group>.yml, or an app's workflow).
export interface DeployRun {
  label: string;
  repo: string;
  ref: string;
  sha: string;
  message: string;
  workflow: string;
  apps: string[];
  after: string[];
  blocked: boolean;
}

export interface DnsRecord {
  zone: string;
  type: string;
  name: string;
  relative: string;
  how: string;
  value: string;
  done: boolean;
}

export type Line = { kind: 'event'; event: UiEvent } | { kind: 'text'; text: string };

// One line of the setup's standard output.
export function parseLine(line: string): Line {
  const l = line.replace(/^\uFEFF/, '').replace(/\r$/, '');
  if (!l.startsWith('@@ui ')) return { kind: 'text', text: l };
  let raw: unknown;
  try {
    raw = JSON.parse(l.slice(5));
  } catch {
    return { kind: 'text', text: l };
  }
  if (!isRecord(raw)) return { kind: 'text', text: l };
  return { kind: 'event', event: toEvent(raw) };
}

function toEvent(e: Json): UiEvent {
  const t = str(e.t);
  switch (t) {
    case 'hello':
      return { t, protocol: typeof e.protocol === 'number' ? e.protocol : 0, kit: str(e.kit) };
    case 'head':
      return { t, text: str(e.text) };
    case 'line':
      return { t, text: str(e.text), color: str(e.color) };
    case 'ok':
    case 'missing':
    case 'note':
    case 'error':
      return { t, text: str(e.text) };
    case 'auto':
      return { t, question: str(e.question), value: str(e.value) };
    case 'ask': {
      const k = str(e.kind);
      const kind: AskKind = k === 'select' || k === 'multi' || k === 'confirm' || k === 'menu' ? k : 'text';
      const options = strings(e.options).filter(Boolean);
      const labels = strings(e.labels);
      return {
        t,
        ask: {
          kind,
          question: str(e.question) || str(e.prompt),
          prompt: str(e.prompt),
          default: str(e.default),
          options,
          labels: labels.length === options.length ? labels : [],
          danger: e.danger === true,
          canBack: e.canBack === true,
          previous: e.previous === undefined ? undefined : str(e.previous),
        },
      };
    }
    case 'back':
      return { t };
    case 'env':
      return { t, env: str(e.env), ghEnv: str(e.ghEnv), saved: e.saved === true };
    case 'saved':
      return { t, env: str(e.env) };
    case 'res':
      return { t, key: str(e.key), name: str(e.name), state: str(e.state), group: str(e.group) };
    case 'cost':
      return {
        t,
        currency: str(e.currency),
        rows: (Array.isArray(e.rows) ? e.rows : []).filter(isRecord).map((r) => ({ what: str(r.what), amount: str(r.amount), key: str(r.key), size: str(r.size) })),
        totalText: str(e.totalText),
      };
    case 'deploy':
      return {
        t,
        run: {
          label: str(e.label),
          repo: str(e.repo),
          ref: str(e.ref),
          sha: str(e.sha),
          message: str(e.message),
          workflow: str(e.workflow),
          apps: strings(e.apps).filter(Boolean),
          after: strings(e.after).filter(Boolean),
          blocked: e.blocked === true,
        },
      };
    case 'started':
      return { t, label: str(e.label), id: str(e.id), url: str(e.url) };
    case 'deployed':
      return { t, label: str(e.label), conclusion: str(e.conclusion) };
    case 'dns':
      return {
        t,
        title: str(e.title),
        records: (Array.isArray(e.records) ? e.records : []).filter(isRecord).map((r) => ({
          zone: str(r.zone),
          type: str(r.type),
          name: str(r.name),
          relative: str(r.relative),
          how: str(r.how),
          value: str(r.value),
          done: r.done === true,
        })),
      };
    case 'plan':
      return { t, env: str(e.env), planHash: str(e.planHash), question: str(e.question) };
    case 'steps':
      return {
        t,
        items: (Array.isArray(e.items) ? e.items : []).filter(isRecord).map((i) => ({ title: str(i.title), where: str(i.where), what: strings(i.what) })),
      };
    case 'summary':
      return {
        t,
        summary: {
          env: str(e.env),
          ghEnv: str(e.ghEnv),
          open: strings(e.open).filter(Boolean),
          code: typeof e.code === 'number' ? e.code : undefined,
          cancelled: e.cancelled === true,
          added: str(e.added),
          removed: e.removed === true,
          key: str(e.key),
        },
      };
    default:
      return { t: 'unknown', name: t };
  }
}

// The answer line for an ask (UI-PROTOCOL.md, "Questions and answers").
export const BACK = '<';

export function answerSelect(ask: Ask, option: string): string {
  if (!ask.options.some((o) => o.toLowerCase() === option.toLowerCase())) throw new Error(`not one of the options: ${option}`);
  return option;
}

export function answerConfirm(yes: boolean): string {
  return yes ? 'y' : 'n';
}

export function answerMulti(ask: Ask, picked: string[]): string {
  const bad = picked.filter((p) => !ask.options.includes(p));
  if (bad.length) throw new Error(`not among the options: ${bad.join(', ')}`);
  return picked.length ? picked.join(', ') : '-';
}

// A text answer is one line: what the person typed, as it is (line breaks would answer the next question too).
export function answerText(typed: string): string {
  return typed.replace(/[\r\n]+/g, ' ');
}

// The default of a multi as picked options ('-': none).
export function multiDefault(ask: Ask): string[] {
  const v = ask.previous ?? ask.default;
  return v
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== '-');
}

// What a confirm's default is: yes or no.
export function confirmDefault(ask: Ask): boolean {
  const v = (ask.previous ?? ask.default).trim().toLowerCase();
  return v.startsWith('y');
}

// The log: each event as the lines lazybicep shows (plain text; '' for an empty line).
export function formatEvent(e: UiEvent): string[] {
  switch (e.t) {
    case 'head':
      return ['', `▌ ${e.text}`];
    case 'line':
      return [e.text];
    case 'ok':
      return [`  ✓ ${e.text}`];
    case 'missing':
      return [`  ! ${e.text}`];
    case 'note':
      return e.text.startsWith('X ') ? [`    ✗ ${e.text.slice(2)}`] : [`    ${e.text}`];
    case 'error':
      return [`  ✗ ${e.text}`];
    case 'auto':
      return [`  · ${e.question}  › ${e.value}`];
    case 'cost': {
      const w = Math.max(12, ...e.rows.map((r) => r.what.length));
      return [...e.rows.map((r) => `    ${r.what.padEnd(w)}  ${r.amount}`), `    ${'─'.repeat(Math.min(80, w + 20))}`, `    ${'Total, about'.padEnd(w)}  ${e.totalText}`];
    }
    case 'dns': {
      const out = [`    ${e.title}`];
      for (const zone of [...new Set(e.records.map((r) => r.zone))]) {
        out.push(`    At the DNS host of ${zone}, add:`);
        for (const r of e.records.filter((x) => x.zone === zone)) out.push(`      ${r.done ? '✓' : '·'} ${r.type.padEnd(5)} ${r.relative.padEnd(28)} ${r.how.padEnd(14)} ${r.value}`);
      }
      return out;
    }
    case 'steps':
      return e.items.flatMap((item, i) => [`  ${i + 1}. ${item.title}`, `     where  ${item.where}`, ...item.what.map((w) => `       ${w}`)]);
    case 'summary':
      return ['', ...summaryLines(e.summary)];
    case 'back':
      return ['  \u2191 back to the previous question (it is asked again)'];
    default:
      return [];
  }
}

export function summaryLines(s: Summary): string[] {
  if (s.cancelled) return ['  ○ Cancelled, nothing was changed.'];
  if (s.added && !s.open.length) return [`  ✓ ${s.added} added to the map.`];
  if (s.removed && s.key) return [`  ✓ ${s.key} removed from the map.`];
  if (s.removed) return [`  ✓ ${s.env} (${s.ghEnv}): removed.`];
  if (s.open.length) return [`  ! ${s.env} (${s.ghEnv}): ${s.open.length} open`, ...s.open.map((o) => `    – ${o}`)];
  return [`  ✓ ${s.env} (${s.ghEnv}): everything is set up.`];
}

// Splits a stream of text into lines (a line may arrive in several pieces).
export class LineSplitter {
  private rest = '';

  push(chunk: string): string[] {
    this.rest += chunk;
    const parts = this.rest.split('\n');
    this.rest = parts.pop() ?? '';
    return parts.map((p) => p.replace(/\r$/, ''));
  }

  end(): string[] {
    const last = this.rest;
    this.rest = '';
    return last ? [last.replace(/\r$/, '')] : [];
  }
}

// A run's client: lines in, answers out. The front end gives how to ask (a person: a pick or an input box) and
// gets the log lines and the events; the session checks the protocol and keeps the answers one per question.
export interface SessionHandlers {
  ask(ask: Ask): Promise<string | undefined>; // undefined: the person stopped the run
  log(lines: string[]): void;
  event?(e: UiEvent): void;
  refuse(reason: string): void; // the protocol isn't one this client knows: the run must be stopped
}

export class UiSession {
  private readonly splitter = new LineSplitter();
  private queue: Promise<void> = Promise.resolve();
  private first = true;
  hello: { protocol: number; kit: string } | undefined;
  summary: Summary | undefined;
  stopped = false;

  constructor(
    private readonly handlers: SessionHandlers,
    private readonly write: (line: string) => void,
  ) {}

  // Standard output as it arrives; resolves when every line of it is handled (asks answered in order).
  push(chunk: string): Promise<void> {
    for (const line of this.splitter.push(chunk)) this.enqueue(line);
    return this.queue;
  }

  end(): Promise<void> {
    for (const line of this.splitter.end()) this.enqueue(line);
    return this.queue;
  }

  private enqueue(line: string): void {
    this.queue = this.queue.then(() => this.handle(line));
  }

  private async handle(line: string): Promise<void> {
    if (this.stopped) return;
    const parsed = parseLine(line);
    if (parsed.kind === 'text') {
      if (parsed.text.trim()) this.handlers.log([`    ${parsed.text}`]);
      return;
    }
    const e = parsed.event;
    if (this.first) {
      this.first = false;
      if (e.t === 'hello') {
        this.hello = { protocol: e.protocol, kit: e.kit };
        if (e.protocol !== PROTOCOL) {
          this.stopped = true;
          this.handlers.refuse(`the project's kit (${e.kit || '?'}) speaks -Ui protocol ${e.protocol}; this extension knows ${PROTOCOL}: update the extension or the kit`);
        }
        return;
      }
      // A kit before 0.4.0 has no hello: protocol 1 without its name.
      this.handlers.log(['    (a kit before 0.4.0: no protocol version; taken as 1)']);
    }
    this.handlers.event?.(e);
    if (e.t === 'summary') this.summary = e.summary;
    if (e.t === 'ask') {
      const a = await this.handlers.ask(e.ask);
      if (a === undefined) {
        this.stopped = true;
        return;
      }
      if (a === BACK && !e.ask.canBack) throw new Error("'<' is not allowed here");
      const line1 = a.replace(/[\r\n]+/g, ' ');
      this.write(line1);
      return;
    }
    const lines = formatEvent(e);
    if (lines.length) this.handlers.log(lines);
  }
}
