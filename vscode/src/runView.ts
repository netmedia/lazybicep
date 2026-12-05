// The run page: a run of azure-setup.ps1 -Ui in the editor, as the TUI runs it in the terminal. On the left its
// steps (the setup's heads) and the answers given; in the middle the question asked now, the deploy runs, the end;
// on the right what happens (the log's last lines). The page is drawn once; its parts are sent again as they change,
// so a half-typed answer isn't lost. No vscode import: unit-tested as HTML.
import { Ask, DeployRun, confirmDefault, multiDefault } from './protocol';
import { esc, icon, page } from './ui';

export interface RunStep {
  text: string;
  state: 'done' | 'now' | 'bad';
}

export interface Answered {
  question: string;
  answer: string;
}

export interface DeployState {
  run: DeployRun;
  url: string;
  startedAt: number; // ms, 0: not started
  conclusion: string;
}

export interface RunEnd {
  tone: 'ok' | 'warn' | 'bad' | 'off';
  title: string;
  lines: string[];
}

const CSS = `
body { padding: 0 40px 40px; }
.pagehead { padding-top: 14px; border-bottom: 1px solid var(--vscode-panel-border); padding-bottom: 8px; }
.pagehead .h { display: flex; align-items: center; gap: 10px; font-size: 1.15em; font-weight: 600; } .pagehead .h .ico { width: 18px; height: 18px; }
.pagehead .h .muted { font-weight: 400; font-size: .87em; }
.pagehead .s { display: flex; align-items: center; gap: 10px; margin-top: 4px; color: var(--vscode-descriptionForeground); }
.cols { display: grid; grid-template-columns: 220px minmax(320px, 560px) minmax(220px, 1fr); gap: 32px; padding-top: 18px; align-items: start; }
@media (max-width: 900px) { .cols { grid-template-columns: 1fr; } }
.step { display: flex; align-items: center; gap: 8px; line-height: 26px; } .step .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.step.done .ico { color: var(--nm-green); } .step.now { color: var(--nm-accent-text); } .step.bad .ico { color: var(--vscode-errorForeground); }
.answer { display: flex; gap: 10px; line-height: 22px; font-size: .95em; } .answer .q { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--vscode-descriptionForeground); }
.answer .a { max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.qcard { border: 1px solid var(--vscode-panel-border); border-radius: 3px; background: var(--vscode-editor-background); padding: 14px 18px 16px; }
.qcard.danger { border-left: 3px solid var(--vscode-errorForeground); }
.qcard .qn { font-size: .92em; color: var(--vscode-descriptionForeground); } .qcard .qt { font-size: 1.12em; font-weight: 600; margin: 4px 0 6px; line-height: 1.4; }
.qcard .qp { color: var(--vscode-descriptionForeground); margin-bottom: 10px; }
.opt { display: flex; align-items: center; gap: 10px; border: 1px solid var(--vscode-panel-border); border-radius: 2px; padding: 7px 12px; margin: 6px 0; cursor: pointer; }
.opt:hover { background: var(--vscode-list-hoverBackground); }
.opt.sel { border-color: var(--nm-accent); background: var(--nm-soft); }
.opt:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
.opt .radio { width: 12px; height: 12px; border-radius: 50%; border: 1px solid var(--vscode-descriptionForeground); flex: none; }
.opt.sel .radio { border: 4px solid var(--nm-accent); }
.opt input { margin: 0; }
.opt .l { color: var(--vscode-descriptionForeground); }
input.text { width: 100%; font: inherit; padding: 5px 8px; border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); background: var(--vscode-input-background); color: var(--vscode-input-foreground); border-radius: 2px; }
input.text:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
.hint { font-size: .92em; color: var(--vscode-descriptionForeground); margin-top: 4px; }
.qcard .actions { margin-top: 14px; } .qcard .actions .grow { flex: 1; }
.dcard { border: 1px solid var(--vscode-panel-border); border-radius: 3px; background: var(--vscode-editor-background); padding: 10px 14px; margin-bottom: 10px; line-height: 1.7; }
.dcard.now { border-left: 3px solid var(--nm-accent); }
.dcard .top { display: flex; align-items: center; gap: 10px; } .dcard .top b { font-weight: 600; } .dcard .top .grow { flex: 1; }
.dcard .ico { color: var(--nm-accent-text); }
.end { border: 1px solid var(--vscode-panel-border); border-radius: 3px; padding: 12px 16px; background: var(--vscode-editor-background); margin-bottom: 10px; }
.end .head { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 1.05em; }
.end.ok .head .ico { color: var(--nm-green); } .end.warn .head .ico { color: var(--nm-amber); } .end.bad .head .ico { color: var(--vscode-errorForeground); } .end.off .head .ico { color: var(--vscode-descriptionForeground); }
.end .lines { margin-top: 6px; line-height: 1.6; white-space: pre-wrap; }
.waiting { color: var(--vscode-descriptionForeground); padding: 10px 0; }
#log { font-family: var(--vscode-editor-font-family); font-size: .9em; line-height: 1.55; white-space: pre-wrap; word-break: break-word; max-height: calc(100vh - 170px); overflow-y: auto; color: var(--vscode-descriptionForeground); }
#log .ok { color: var(--nm-green); } #log .err { color: var(--vscode-errorForeground); } #log .warn { color: var(--nm-amber); } #log .head { color: var(--vscode-foreground); font-weight: 600; }
.bottom { display: flex; gap: 6px; align-items: center; margin-top: 4px; } .bottom .grow { flex: 1; }
`;

// The page's own script: the answers (the question card), the parts sent again, the log, the running clocks.
const SCRIPT = `
const $ = (id) => document.getElementById(id);
function post(m) { vscode.postMessage(m); }
function card() { return document.querySelector('.qcard'); }
function opts() { return [...document.querySelectorAll('.qcard .opt')]; }
function choose(o) { for (const x of opts()) x.classList.toggle('sel', x === o); o.focus(); }
function submit() {
  const c = card(); if (!c || c.dataset.sent) return;
  const kind = c.dataset.kind;
  let m;
  if (kind === 'text') m = { answer: $('answer').value };
  else if (kind === 'multi') m = { picked: [...c.querySelectorAll('input[type=checkbox]:checked')].map((i) => i.value) };
  else { const s = c.querySelector('.opt.sel'); if (!s) return; m = { answer: s.dataset.value }; }
  c.dataset.sent = '1';
  for (const b of c.querySelectorAll('button')) b.disabled = true;
  post(m);
}
function setup() {
  const c = card(); if (!c) return;
  const t = $('answer');
  if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  else { const s = c.querySelector('.opt.sel') || c.querySelector('.opt'); if (s) s.focus(); }
}
document.addEventListener('click', (e) => {
  const o = e.target.closest('.qcard .opt');
  if (o && card().dataset.kind !== 'multi') { choose(o); if (e.detail === 2) submit(); return; }
  if (e.target.closest('#next')) submit();
  else if (e.target.closest('#back')) { const c = card(); if (c && !c.dataset.sent) { c.dataset.sent = '1'; post({ back: true }); } }
  else if (e.target.closest('#cancel')) post({ stop: true });
});
document.addEventListener('keydown', (e) => {
  const c = card(); if (!c) return;
  if (e.key === 'Enter' && !e.target.closest('button')) { e.preventDefault(); submit(); return; }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && c.dataset.kind !== 'text') {
    const list = opts(); const i = list.indexOf(document.activeElement.closest ? document.activeElement.closest('.opt') : null);
    const n = list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (n) { e.preventDefault(); if (c.dataset.kind === 'multi') n.focus(); else choose(n); }
  }
  if (e.key === ' ' && c.dataset.kind === 'multi' && document.activeElement.closest && document.activeElement.closest('.opt')) {
    e.preventDefault(); const i = document.activeElement.closest('.opt').querySelector('input'); i.checked = !i.checked;
  }
  if (e.key === 'Escape') post({ stop: true });
});
function clocks() {
  for (const el of document.querySelectorAll('[data-since]')) {
    const s = Math.max(0, Math.floor((Date.now() - Number(el.dataset.since)) / 1000));
    el.textContent = (el.dataset.label || '') + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
}
setInterval(clocks, 1000);
window.addEventListener('message', (e) => {
  const m = e.data;
  if (m.part) { const el = $(m.part); if (el) { el.innerHTML = m.html; if (m.part === 'main') setup(); clocks(); } }
  if (m.log) {
    const log = $('log'); const end = log.scrollTop + log.clientHeight >= log.scrollHeight - 4;
    log.insertAdjacentHTML('beforeend', m.log);
    while (log.childNodes.length > 600) log.removeChild(log.firstChild);
    if (end) log.scrollTop = log.scrollHeight;
  }
});
setup(); clocks();
const lg = $('log'); lg.scrollTop = lg.scrollHeight;
`;

export interface RunHead {
  label: string;
  project: string;
  command: string; // what runs: azure-setup.ps1 -AddResource ...
}

export function renderRunPage(h: RunHead, parts: { steps: string; main: string; log: string }, nonce: string, cspSource: string): string {
  const body = `<div class="pagehead"><div class="h">${icon('lb')}${esc(h.label)} <span class="muted">${esc(h.project)}</span></div>
<div class="s"><span class="grow mono">runs ${esc(h.command)}</span><button class="act label" title="The run's whole output" data-msg='{"output":true}' data-nobusy="1">${icon('code')}Show the output</button></div></div>
<div class="cols"><div id="steps">${parts.steps}</div><div id="main">${parts.main}</div><div><div class="section-title">What happens</div><div id="log">${parts.log}</div></div></div>`;
  return page({ title: h.label, css: CSS, body, nonce, cspSource, script: SCRIPT });
}

export function renderSteps(steps: RunStep[], answered: Answered[], running: boolean): string {
  let h = `<div class="section-title">Steps</div>`;
  if (!steps.length) h += `<div class="step now">${running ? '<span class="spin"></span>' : icon('circle')}<span class="t">Starting</span></div>`;
  for (const s of steps) {
    const mark = s.state === 'done' ? icon('check') : s.state === 'bad' ? icon('warning') : running ? '<span class="spin"></span>' : icon('circle');
    h += `<div class="step ${s.state}">${mark}<span class="t" title="${esc(s.text)}">${esc(s.text)}</span></div>`;
  }
  if (answered.length) {
    h += `<div class="section"><div class="section-title">Answers <span class="count">${answered.length}</span></div>`;
    for (const a of answered.slice(-14)) h += `<div class="answer" title="${esc(`${a.question}: ${a.answer}`)}"><span class="q">${esc(a.question)}</span><span class="a">${esc(a.answer)}</span></div>`;
    h += '</div>';
  }
  return h;
}

// The question asked now, as a card: the options to pick (one, or several), yes or no, or a line to type.
export function renderAsk(a: Ask, n: number): string {
  const kind = a.kind === 'menu' ? 'select' : a.kind;
  // The prompt only when it says more than the question (not the question again with its default).
  const sub = a.prompt && !a.prompt.startsWith(a.question) ? `<div class="qp">${esc(a.prompt)}</div>` : '';
  let h = `<div class="qcard${a.danger ? ' danger' : ''}" data-kind="${kind}"><div class="qn">Question ${n}${a.danger ? ' · <span class="err">a destructive change</span>' : ''}</div><div class="qt">${esc(a.question)}</div>${sub}`;
  if (kind === 'confirm') {
    const yes = confirmDefault(a);
    const o = (v: string, label: string, on: boolean) => `<div class="opt${on ? ' sel' : ''}" tabindex="0" data-value="${v}"><span class="radio"></span><b>${label}</b></div>`;
    // A destructive change: No first.
    h += yes ? o('y', 'Yes', true) + o('n', 'No', false) : o('n', 'No', true) + o('y', 'Yes', false);
  } else if (kind === 'select') {
    const v = (a.previous ?? a.default).toLowerCase();
    const at = Math.max(0, a.options.findIndex((x) => x.toLowerCase() === v));
    a.options.forEach((x, i) => {
      const label = a.labels[i] && a.labels[i] !== x ? ` <span class="l">${esc(a.labels[i])}</span>` : '';
      h += `<div class="opt${i === at ? ' sel' : ''}" tabindex="0" data-value="${esc(x)}"><span class="radio"></span><span><b>${esc(x)}</b>${label}</span></div>`;
    });
  } else if (kind === 'multi') {
    const picked = multiDefault(a);
    a.options.forEach((x, i) => {
      const label = a.labels[i] && a.labels[i] !== x ? ` <span class="l">${esc(a.labels[i])}</span>` : '';
      h += `<label class="opt" tabindex="0"><input type="checkbox" value="${esc(x)}"${picked.includes(x) ? ' checked' : ''}><span><b>${esc(x)}</b>${label}</span></label>`;
    });
    h += `<div class="hint">None picked: none.</div>`;
  } else {
    h += `<input id="answer" class="text" type="text" value="${esc(a.previous ?? '')}" placeholder="${esc(a.default)}" aria-label="${esc(a.question)}" spellcheck="false">`;
    if (a.default) h += `<div class="hint">Empty: ${esc(a.default)}</div>`;
  }
  h += `<div class="actions"><button class="btn" id="next">Next</button>${a.canBack ? '<button class="btn secondary" id="back">Back</button>' : ''}<span class="grow"></span><button class="btn secondary" id="cancel" title="Stop the run (asked first)">Cancel</button></div></div>`;
  return h;
}

// The deploy runs of -Deploy, each a card: its branch and last commit, its apps, its state on GitHub.
export function renderDeploys(list: DeployState[]): string {
  return list
    .map((d) => {
      const r = d.run;
      const running = !!d.startedAt && !d.conclusion;
      let chip: string;
      if (r.blocked) chip = '<span class="chip bad">NO BRANCH</span>';
      else if (d.conclusion === 'success') chip = '<span class="chip ok">✓ DEPLOYED</span>';
      else if (d.conclusion === 'skipped' || d.conclusion === 'not started') chip = `<span class="chip off">${esc(d.conclusion.toUpperCase())}</span>`;
      else if (d.conclusion) chip = `<span class="chip bad">${esc(d.conclusion.toUpperCase())}</span>`;
      else if (running) chip = `<span class="chip run"><span data-since="${d.startedAt}" data-label="RUNNING · "></span></span>`;
      else if (r.after.length) chip = `<span class="chip off">AFTER ${esc(r.after.join(', ').toUpperCase())}</span>`;
      else chip = '<span class="chip off">WAITING</span>';
      const commit = r.blocked
        ? `<span class="err">branch ${esc(r.ref)} isn't in ${esc(r.repo)}: nothing starts</span>`
        : `branch <b>${esc(r.ref)}</b>${r.sha ? ` @ <span class="mono">${esc(r.sha)}</span>` : ''} ${esc(r.message)}`;
      const link = d.url ? ` · <a href="#" data-web="${esc(d.url)}">Actions run ${esc(d.url.split('/').pop() ?? '')}</a>` : '';
      const after = r.after.length && !d.startedAt && !d.conclusion ? ` · <span class="muted">starts when ${esc(r.after.join(', '))} has deployed; not started if it fails</span>` : '';
      return `<div class="dcard${running ? ' now' : ''}"><div class="top">${icon('repo')}<b>${esc(r.label)}</b><span class="muted">${esc(r.repo)}</span><span class="grow"></span>${chip}</div><div>${commit}</div><div><span class="mono">${esc(r.workflow)}</span>: ${esc(r.apps.join(', '))}${link}${after}</div></div>`;
    })
    .join('');
}

export function renderEnd(e: RunEnd): string {
  const ico = { ok: 'pass', warn: 'warning', bad: 'warning', off: 'circle' }[e.tone];
  return `<div class="end ${e.tone}"><div class="head">${icon(ico)}${esc(e.title)}</div>${e.lines.length ? `<div class="lines">${e.lines.map(esc).join('\n')}</div>` : ''}<div class="actions" style="margin-top:10px"><button class="btn secondary" data-msg='{"output":true}' data-nobusy="1">${icon('code')}Show the output</button><button class="btn secondary" data-msg='{"close":true}' data-nobusy="1">Close</button></div></div>`;
}

// While the setup works: a line saying so (not under the deploy runs, which show their own state), and Stop.
export function renderWaiting(running: boolean, deploying = false): string {
  if (!running) return '';
  return `${deploying ? '' : '<div class="waiting"><span class="spin"></span> Working; the next question comes here.</div>'}<div class="bottom"><span class="grow"></span><button class="btn secondary" id="cancel" title="Stop the run (asked first)">Stop</button></div>`;
}

// Log lines as the page shows them: the marks coloured.
export function renderLog(lines: string[]): string {
  return lines
    .map((l) => {
      const t = l.trimStart();
      const cls = t.startsWith('✓') ? 'ok' : t.startsWith('✗') ? 'err' : t.startsWith('!') ? 'warn' : t.startsWith('▌') ? 'head' : '';
      return `<div${cls ? ` class="${cls}"` : ''}>${esc(l) || '&nbsp;'}</div>`;
    })
    .join('');
}
