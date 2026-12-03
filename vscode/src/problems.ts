// What -Validate -Json says (infra/UI-PROTOCOL.md, "JSON modes") and where each problem is in its file.
// No vscode import: unit-tested on its own.
import { Node, parseTree } from 'jsonc-parser';

export type Severity = 'error' | 'warning';

export interface Problem {
  severity: Severity;
  env: string;
  file: string;
  path: string;
  message: string;
  text: string;
}

export interface EnvironmentReport {
  complete: boolean;
  missing: string[];
  warnings: string[];
}

export interface ValidateResult {
  ok: boolean;
  code: number;
  map: string[];
  environments: Record<string, EnvironmentReport>;
  problems: Problem[];
}

// The kit stopped (exit 2): -Json prints { ok: false, code: 2, error: "..." } and no report.
export class KitError extends Error {
  constructor(message: string, readonly code: number) {
    super(message);
  }
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);

// The run's standard output is one JSON document (a BOM or blank lines around it are allowed).
export function parseValidateOutput(stdout: string): ValidateResult {
  const text = stdout.replace(/^\uFEFF/, '').trim();
  if (!text.startsWith('{')) {
    throw new KitError(`-Validate -Json printed something else: ${text.slice(0, 300) || '(nothing)'}`, -1);
  }
  const raw: unknown = JSON.parse(text);
  if (!isRecord(raw)) throw new KitError('-Validate -Json printed no object', -1);
  const code = typeof raw.code === 'number' ? raw.code : 0;
  if (typeof raw.error === 'string' || (code === 2 && !('environments' in raw))) {
    throw new KitError(str(raw.error, 'the kit stopped (exit 2)'), code);
  }
  const environments: Record<string, EnvironmentReport> = {};
  if (isRecord(raw.environments)) {
    for (const [env, r] of Object.entries(raw.environments)) {
      const e = isRecord(r) ? r : {};
      environments[env] = { complete: e.complete === true, missing: strings(e.missing), warnings: strings(e.warnings) };
    }
  }
  const map = strings(raw.map);
  let problems: Problem[];
  if (Array.isArray(raw.problems)) {
    problems = raw.problems.filter(isRecord).map((p) => {
      const textOf = str(p.text, str(p.message));
      return {
        severity: p.severity === 'warning' ? 'warning' : 'error',
        env: str(p.env),
        file: str(p.file, 'infra/infra.map.json'),
        path: str(p.path),
        message: str(p.message, textOf),
        text: textOf,
      };
    });
  } else {
    // A kit before 0.4.0: no places, each problem on its file's first line.
    problems = [
      ...map.map((t) => mk('error', '', 'infra/infra.map.json', t)),
      ...Object.entries(environments).flatMap(([env, r]) => [
        ...r.missing.map((t) => mk('error', env, `infra/environments/${env}.json`, t)),
        ...r.warnings.map((t) => mk('warning', env, `infra/environments/${env}.json`, t)),
      ]),
    ];
  }
  return { ok: raw.ok === true, code, map, environments, problems };
}

function mk(severity: Severity, env: string, file: string, text: string): Problem {
  return { severity, env, file, path: '', message: text, text };
}

// Each problem with its place: the file (relative; a folder or a missing file: the map) and its range. `read`
// gives a file's text ('' when it can't), `isFile` whether it is a file.
export interface Placed {
  file: string;
  start: { line: number; character: number };
  end: { line: number; character: number };
  message: string;
  severity: Severity;
  env: string;
}

export function placeProblems(problems: Problem[], isFile: (rel: string) => boolean, read: (rel: string) => string): Placed[] {
  const texts = new Map<string, string>();
  return problems.map((p) => {
    const file = isFile(p.file) ? p.file : 'infra/infra.map.json';
    if (!texts.has(file)) texts.set(file, read(file));
    const text = texts.get(file)!;
    const at = p.path && file.endsWith('.json') ? locate(text, p.path) : { offset: 0, length: 0, exact: false };
    return {
      file,
      start: lineCol(text, at.offset),
      end: lineCol(text, at.offset + at.length),
      message: p.path && !at.exact ? `${p.path}: ${p.message}` : p.message,
      severity: p.severity,
      env: p.env,
    };
  });
}

// A problem's path as steps: names.api -> ['names', 'api']; resources[key=api] -> ['resources', {key: 'api'}];
// items[2] -> ['items', 2].
export type Step = string | number | { key: string };

export function parsePath(path: string): Step[] {
  const steps: Step[] = [];
  const re = /([^.[\]]+)|\[(\d+)\]|\[key=([^\]]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(path))) {
    if (m[1] !== undefined) steps.push(m[1]);
    else if (m[2] !== undefined) steps.push(Number(m[2]));
    else steps.push({ key: m[3] });
  }
  return steps;
}

export interface Span {
  offset: number;
  length: number;
  exact: boolean; // false: the path isn't in the file (a missing answer): the nearest place that is
}

// Where a path is in a JSON text: the value it names (a resource: its "key" value). When the path isn't there,
// the nearest property that is (a missing answer: its object), else the start of the file.
export function locate(text: string, path: string): Span {
  const root = parseTree(text);
  const none: Span = { offset: 0, length: 0, exact: false };
  if (!root) return none;
  const steps = parsePath(path);
  if (!steps.length) return none;
  let node: Node | undefined = root;
  let nearest: Node | undefined;
  for (const step of steps) {
    const next = child(node!, step);
    if (!next) {
      return nearest ? { ...span(nearest), exact: false } : none;
    }
    nearest = next.highlight;
    node = next.value;
  }
  return { ...span(nearest!), exact: true };
}

function child(node: Node, step: Step): { value: Node; highlight: Node } | undefined {
  if (typeof step === 'string' && node.type === 'object') {
    const prop = node.children?.find((p) => p.children?.[0]?.value === step);
    if (!prop?.children?.[1]) return undefined;
    // A scalar: its value; an object or array: its name (the whole block would be too much).
    const value = prop.children[1];
    const highlight = value.type === 'object' || value.type === 'array' ? prop.children[0] : value;
    return { value, highlight };
  }
  if (typeof step === 'number' && node.type === 'array') {
    const item = node.children?.[step];
    return item ? { value: item, highlight: item } : undefined;
  }
  if (typeof step === 'object' && node.type === 'array') {
    for (const item of node.children ?? []) {
      if (item.type !== 'object') continue;
      const keyProp = item.children?.find((p) => p.children?.[0]?.value === 'key');
      if (keyProp?.children?.[1]?.value === step.key) return { value: item, highlight: keyProp.children[1] };
    }
  }
  return undefined;
}

// An offset as a zero-based line and column (what the editor's ranges need, without opening the file).
export function lineCol(text: string, offset: number): { line: number; character: number } {
  let line = 0;
  let start = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      start = i + 1;
    }
  }
  return { line, character: Math.min(offset, text.length) - start };
}

function span(n: Node): { offset: number; length: number } {
  return { offset: n.offset, length: n.length };
}
