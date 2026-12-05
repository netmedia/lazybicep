// A start's plan: what -SummaryOnly -Json says (infra/UI-PROTOCOL.md, "JSON modes"), the page that shows it, the
// start of exactly that plan (-Confirm with what the person typed, -PlanHash) and what its exit code means.
// No vscode import: unit-tested on its own.
import { KitError } from './problems';
import { BASE_CSS, icon } from './ui';

export interface PlanLine {
  text: string;
  danger: boolean;
}

export interface Plan {
  environment: string;
  githubEnvironment: string;
  planHash: string;
  counts: { created: number; changed: number; deleted: number; irreversible: number };
  lines: PlanLine[];
  question: string;
  confirm: string[]; // what the person types, each exactly (production: also its name)
}

// The answers aren't complete (exit 3): nothing was read from Azure, nothing changed.
export interface OpenAnswers {
  environment: string;
  missing: string[];
  message: string;
}

export type SummaryResult = { kind: 'plan'; plan: Plan } | { kind: 'open'; open: OpenAnswers };

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function parseSummaryOutput(stdout: string): SummaryResult {
  const text = stdout.replace(/^\uFEFF/, '').trim();
  if (!text.startsWith('{')) throw new KitError(`-SummaryOnly -Json printed something else: ${text.slice(0, 300) || '(nothing)'}`, -1);
  const raw: unknown = JSON.parse(text);
  if (!isRecord(raw)) throw new KitError('-SummaryOnly -Json printed no object', -1);
  if (raw.ok === false && raw.code === 3) {
    return { kind: 'open', open: { environment: str(raw.environment), missing: strings(raw.missing), message: str(raw.message) } };
  }
  if (typeof raw.error === 'string' || raw.ok === false) {
    throw new KitError(str(raw.error) || str(raw.message) || `the kit stopped (exit ${num(raw.code)})`, num(raw.code));
  }
  const planHash = str(raw.planHash);
  if (!/^[0-9a-f]{12}$/.test(planHash)) throw new KitError('-SummaryOnly -Json gave no plan hash', -1);
  const counts = isRecord(raw.counts) ? raw.counts : {};
  const confirm = strings(raw.confirm);
  if (!confirm.length) throw new KitError('-SummaryOnly -Json gave nothing to confirm', -1);
  return {
    kind: 'plan',
    plan: {
      environment: str(raw.environment),
      githubEnvironment: str(raw.githubEnvironment),
      planHash,
      counts: { created: num(counts.created), changed: num(counts.changed), deleted: num(counts.deleted), irreversible: num(counts.irreversible) },
      lines: (Array.isArray(raw.lines) ? raw.lines : []).filter(isRecord).map((l) => ({ text: str(l.text), danger: l.danger === true })),
      question: str(raw.question),
      confirm,
    },
  };
}

// The arguments of the start of exactly this plan: -Confirm gets what the person typed (several values joined by
// commas, as one -File argument: "start prod,production"), -PlanHash the plan's hash (exit 5 when it changed).
export function startArgs(plan: Plan, typed: string[]): string[] {
  return ['-Start', '-Environment', plan.environment, '-Confirm', typed.join(','), '-PlanHash', plan.planHash];
}

// Is what the person typed what the plan asks (exactly, case and spaces too)?
export function confirmMatches(expected: string, typed: string): boolean {
  return expected === typed;
}

// A page's state as the start sees it.
export interface PageState {
  plan: Plan | undefined;
  busy: boolean; // its plan is being read
  confirming: boolean; // its start is being confirmed
  open: boolean; // the page is still there
}

// May the start of the plan with this hash go on? Asked at the click and again after the last typed confirmation:
// the page must still show that plan, not be reading or confirming, and no other start may run.
export type StartDecision = 'go' | 'stale' | 'busy' | 'other-start';

export function decideStart(page: PageState, planHash: string, starting: string | undefined, afterTyping = false): StartDecision {
  if (starting) return 'other-start';
  if (!page.open || !page.plan || page.plan.planHash !== planHash) return 'stale';
  if (page.busy || (page.confirming && !afterTyping)) return 'busy';
  return 'go';
}

// Each confirmation of the plan, typed exactly, in order; undefined when the person cancels one (nothing starts).
// `ask` shows one question; it gets the check for its input box.
export type Ask = (expected: string, index: number, count: number, check: (typed: string) => string | undefined) => Promise<string | undefined>;

export async function confirmAll(plan: Plan, ask: Ask): Promise<string[] | undefined> {
  const typed: string[] = [];
  for (let i = 0; i < plan.confirm.length; i++) {
    const expected = plan.confirm[i];
    const value = await ask(expected, i, plan.confirm.length, (v) => (confirmMatches(expected, v) ? undefined : `Type exactly: ${expected}`));
    if (value === undefined || !confirmMatches(expected, value)) return undefined;
    typed.push(value);
  }
  return typed;
}

export interface ExitMeaning {
  level: 'info' | 'warning' | 'error';
  text: string;
  next?: 'problems' | 'plan';
}

export function startExit(code: number, env: string): ExitMeaning {
  switch (code) {
    case 0:
      return { level: 'info', text: `${env} is started: nothing open.` };
    case 1:
      return { level: 'warning', text: `${env} is started, with open items (the end of the output lists them).` };
    case 3:
      return { level: 'warning', text: `The answers of ${env} are incomplete or unusable: nothing was changed.`, next: 'problems' };
    case 4:
      return { level: 'warning', text: `Not confirmed: nothing was changed in ${env}.` };
    case 5:
      return { level: 'warning', text: `The plan of ${env} changed since it was shown: nothing was changed. Read the new plan first.`, next: 'plan' };
    default:
      return { level: 'error', text: `The start of ${env} stopped with an error (exit ${code}): see the terminal.` };
  }
}

// The pages' look (ui.ts): VS Code's theme, the line icons.
const head = (title: string, sub = '') => `<div class="pagehead"><div class="h">${icon('lb')}${escape(title)}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
const PAGE_CSS = `
  body { padding: 0 40px 24px; }
  .pagehead { padding-top: 14px; padding-bottom: 8px; border-bottom: 1px solid var(--vscode-panel-border); margin-bottom: 12px; }
  .pagehead .h { display: flex; align-items: center; gap: 10px; font-size: 1.15em; font-weight: 600; } .pagehead .h .ico { width: 18px; height: 18px; }
  .pagehead .sub { color: var(--vscode-descriptionForeground); margin-top: 4px; }
`;

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// A page without a plan: reading it, the open answers, the kit's error.
export function renderMessageHtml(title: string, lines: string[], cspSource: string, tone: 'info' | 'warning' | 'error' = 'info'): string {
  const color = tone === 'error' ? 'var(--vscode-errorForeground)' : tone === 'warning' ? 'var(--vscode-editorWarning-foreground)' : 'inherit';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline';">
<title>${escape(title)}</title>
<style>${BASE_CSS}${PAGE_CSS}
  .pagehead .h { color: ${color}; }
  li, p { margin: 4px 0; line-height: 1.5; }
</style>
</head>
<body>
${head(title)}
${lines.length > 1 ? `<ul>${lines.map((l) => `<li>${escape(l)}</li>`).join('')}</ul>` : lines.map((l) => `<p>${escape(l)}</p>`).join('')}
</body>
</html>`;
}

// The DNS records to add at a domain's DNS host (a page without script).
export function renderDnsHtml(
  title: string,
  records: { zone: string; type: string; relative: string; how: string; value: string; done: boolean }[],
  cspSource: string,
): string {
  const zones = [...new Set(records.map((r) => r.zone))];
  const tables = zones
    .map((zone) => {
      const rows = records
        .filter((r) => r.zone === zone)
        .map((r) => `<tr><td>${r.done ? '&#10003;' : ''}</td><td>${escape(r.type)}</td><td><code>${escape(r.relative)}</code></td><td>${escape(r.how)}</td><td><code>${escape(r.value)}</code></td></tr>`)
        .join('\n');
      return `<h2>At the DNS host of ${escape(zone)}, add:</h2>\n<table><tr><th></th><th>Type</th><th>Name</th><th>How</th><th>Value</th></tr>\n${rows}\n</table>`;
    })
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'unsafe-inline';">
<title>DNS records</title>
<style>${BASE_CSS}${PAGE_CSS}
  h2 { font-size: 11px; font-weight: 700; text-transform: uppercase; margin: 16px 0 6px; }
  table { border-collapse: collapse; border: 1px solid var(--vscode-panel-border); background: var(--vscode-editor-background); }
  th { font-size: 11px; font-weight: 700; text-transform: uppercase; background: var(--vscode-sideBar-background); }
  th, td { text-align: left; padding: 6px 12px; border-bottom: 1px solid var(--vscode-panel-border); }
  td:first-child { color: var(--nm-green); }
  code { font-family: var(--vscode-editor-font-family); user-select: all; }
</style>
</head>
<body>
${head(title, 'A click on a name or value selects it to copy.')}
${tables}
</body>
</html>`;
}

// The plan page: the summary as the console shows it (destructive lines red), its counts, the question, and the
// start button (the start itself asks for the typed confirmation). Only the page's own script runs (nonce).
export function renderPlanHtml(plan: Plan, nonce: string, cspSource: string, busy = false): string {
  const c = plan.counts;
  const lines = plan.lines
    .map((l) => {
      const heading = l.text && !l.text.startsWith(' ');
      const cls = [l.danger ? 'danger' : '', heading ? 'heading' : ''].filter(Boolean).join(' ');
      return `<div class="line${cls ? ' ' + cls : ''}">${escape(l.text) || '&nbsp;'}</div>`;
    })
    .join(''); // no line break between them: the summary keeps its spaces (white-space: pre)
  const danger = c.deleted > 0 || c.irreversible > 0;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Plan for ${escape(plan.environment)}</title>
<style nonce="${nonce}">${BASE_CSS}${PAGE_CSS}
  .counts { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0; }
  .count { border: 1px solid var(--vscode-panel-border); border-radius: 3px; padding: 5px 10px; min-width: 96px; background: var(--vscode-editor-background); color: var(--vscode-descriptionForeground); }
  .count b { display: block; font-size: 1.3em; font-weight: 600; color: var(--vscode-foreground); font-variant-numeric: tabular-nums; }
  .count.danger { border-color: var(--vscode-errorForeground); color: var(--vscode-errorForeground); } .count.danger b { color: var(--vscode-errorForeground); }
  .summary { font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size); white-space: pre;
    background: var(--vscode-textCodeBlock-background); padding: 10px 12px; border-radius: 3px; overflow-x: auto; border: 1px solid var(--vscode-panel-border); }
  .line.heading { font-weight: 600; }
  .line.danger { color: var(--vscode-errorForeground); }
  .question { margin: 16px 0 10px; ${danger ? 'color: var(--vscode-errorForeground); font-weight: 600;' : ''} }
  .btn { margin-right: 6px; }
</style>
</head>
<body>
${head(`Plan for ${plan.environment}`, `GitHub environment ${escape(plan.githubEnvironment)} &middot; plan ${escape(plan.planHash)}`)}
<div class="counts">
  <div class="count"><b>${c.created}</b>created</div>
  <div class="count"><b>${c.changed}</b>changed</div>
  <div class="count${c.deleted ? ' danger' : ''}"><b>${c.deleted}</b>deleted or replaced</div>
  <div class="count${c.irreversible ? ' danger' : ''}"><b>${c.irreversible}</b>irreversible</div>
</div>
<div class="summary">${lines}</div>
<p class="question">${escape(plan.question)}</p>
<button class="btn" id="start"${busy ? ' disabled' : ''}>Start this plan&hellip;</button>
<button class="btn secondary" id="refresh"${busy ? ' disabled' : ''}>Read the plan again</button>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  document.getElementById('start').addEventListener('click', () => vscode.postMessage({ type: 'start', planHash: ${JSON.stringify(plan.planHash)} }));
  document.getElementById('refresh').addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
</script>
</body>
</html>`;
}
