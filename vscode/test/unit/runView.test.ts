import { describe, expect, it } from 'vitest';
import { Ask, formatEvent, parseLine } from '../../src/protocol';
import { renderAsk, renderDeploys, renderEnd, renderLog, renderRunPage, renderSteps } from '../../src/runView';

const ask = (o: Partial<Ask>): Ask => ({ kind: 'text', question: 'Title of the new database', prompt: '', default: '', options: [], labels: [], danger: false, canBack: false, previous: undefined, ...o });

describe('the deploy events', () => {
  it('deploy, started and deployed parsed; the log keeps their notes only', () => {
    const d = parseLine('@@ui {"t":"deploy","label":"backend","repo":"contoso/shop-backend","ref":"test","sha":"3f2a9c1","message":"feat: x","workflow":"deploy-backend.yml","apps":["api","adminApi"],"after":[],"blocked":false}');
    expect(d).toEqual({ kind: 'event', event: { t: 'deploy', run: { label: 'backend', repo: 'contoso/shop-backend', ref: 'test', sha: '3f2a9c1', message: 'feat: x', workflow: 'deploy-backend.yml', apps: ['api', 'adminApi'], after: [], blocked: false } } });
    const s = parseLine('@@ui {"t":"started","label":"backend","id":"42","url":"https://github.com/contoso/shop-backend/actions/runs/42"}');
    expect(s.kind === 'event' && s.event).toMatchObject({ t: 'started', id: '42' });
    const e = parseLine('@@ui {"t":"deployed","label":"backend","conclusion":"success"}');
    expect(e.kind === 'event' && e.event).toEqual({ t: 'deployed', label: 'backend', conclusion: 'success' });
    if (d.kind === 'event') expect(formatEvent(d.event)).toEqual([]);
  });

  it("a cost row's key and size", () => {
    const c = parseLine('@@ui {"t":"cost","currency":"EUR","rows":[{"what":"Plan","amount":"1","key":"plan","size":"B1"}],"totalText":"1"}');
    expect(c.kind === 'event' && c.event.t === 'cost' && c.event.rows[0]).toEqual({ what: 'Plan', amount: '1', key: 'plan', size: 'B1' });
  });
});

describe('the question card', () => {
  it('select: the options with their labels, the default chosen, Back when it may', () => {
    const h = renderAsk(ask({ kind: 'select', question: 'SQL server for Reports', options: ['sqlServer', 'new'], labels: ['SQL server · holds shopDb', 'new'], default: 'new', canBack: true }), 4);
    expect(h).toContain('Question 4');
    expect(h).toContain('data-kind="select"');
    expect(h).toContain('<div class="opt" tabindex="0" data-value="sqlServer">');
    expect(h).toContain('<div class="opt sel" tabindex="0" data-value="new">');
    expect(h).toContain('SQL server · holds shopDb');
    expect(h).toContain('id="back"');
  });

  it('a destructive confirm: No first and chosen, marked', () => {
    const h = renderAsk(ask({ kind: 'confirm', question: 'Delete shopDb?', default: 'n', danger: true }), 1);
    expect(h).toContain('qcard danger');
    expect(h.indexOf('data-value="n"')).toBeLessThan(h.indexOf('data-value="y"'));
    expect(h).toContain('<div class="opt sel" tabindex="0" data-value="n">');
    expect(h).not.toContain('id="back"');
  });

  it('multi: the default picked; text: the earlier answer offered, the default as the hint', () => {
    const m = renderAsk(ask({ kind: 'multi', options: ['api', 'web'], default: 'web' }), 2);
    expect(m).toContain('value="web" checked');
    expect(m).toMatch(/value="api">/);
    const t = renderAsk(ask({ previous: 'Reports', default: 'reportsDb' }), 3);
    expect(t).toContain('value="Reports"');
    expect(t).toContain('Empty: reportsDb');
  });

  it('a menu is a select; the text is escaped', () => {
    const h = renderAsk(ask({ kind: 'menu', question: '<b>x</b>', options: ['a'] }), 1);
    expect(h).toContain('data-kind="select"');
    expect(h).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('the run page', () => {
  it('one script with its nonce; the head; the three columns', () => {
    const h = renderRunPage({ label: 'Add resource', project: 'Contoso Shop', command: 'infra/azure-setup.ps1 -AddResource' }, { steps: '', main: '', log: '' }, 'n0nce', 'csp');
    expect(h.match(/<script/g)).toHaveLength(1);
    expect(h).toContain("script-src 'nonce-n0nce'");
    expect(h).toContain('runs infra/azure-setup.ps1 -AddResource');
    for (const id of ['steps', 'main', 'log']) expect(h).toContain(`id="${id}"`);
  });

  it('the steps: done, now, and the answers given', () => {
    const h = renderSteps([{ text: 'Kind', state: 'done' }, { text: 'SQL server', state: 'now' }], [{ question: 'Key', answer: 'reportsDb' }], true);
    expect(h).toContain('step done');
    expect(h).toContain('class="spin"');
    expect(h).toContain('reportsDb');
  });

  it('the deploy runs: running with its clock and Actions link, waiting for another, deployed, no branch', () => {
    const run = { label: 'Backend', repo: 'contoso/shop-backend', ref: 'test', sha: '3f2a9c1', message: 'feat: x', workflow: 'deploy-backend.yml', apps: ['api'], after: [], blocked: false };
    const h = renderDeploys([
      { run, url: 'https://github.com/contoso/shop-backend/actions/runs/42', startedAt: 1000, conclusion: '' },
      { run: { ...run, label: 'Client apps', after: ['Backend'] }, url: '', startedAt: 0, conclusion: '' },
      { run: { ...run, label: 'Docs' }, url: '', startedAt: 1000, conclusion: 'success' },
      { run: { ...run, label: 'Old', blocked: true }, url: '', startedAt: 0, conclusion: '' },
    ]);
    expect(h).toContain('data-since="1000" data-label="RUNNING · "');
    expect(h).toContain('data-web="https://github.com/contoso/shop-backend/actions/runs/42"');
    expect(h).toContain('AFTER BACKEND');
    expect(h).toContain('✓ DEPLOYED');
    expect(h).toContain('NO BRANCH');
  });

  it('the end and the log', () => {
    expect(renderEnd({ tone: 'warn', title: 'Dry run of test done, 1 open', lines: ['– budget'] })).toContain('end warn');
    expect(renderLog(['  ✓ ok', '  ✗ no', '<x>'])).toBe('<div class="ok">  ✓ ok</div><div class="err">  ✗ no</div><div>&lt;x&gt;</div>');
  });
});
