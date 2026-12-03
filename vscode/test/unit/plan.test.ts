import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Ask, Plan, confirmAll, confirmMatches, decideStart, parseSummaryOutput, renderMessageHtml, renderPlanHtml, startArgs, startExit } from '../../src/plan';
import { KitError } from '../../src/problems';

const read = (f: string) => readFileSync(join(__dirname, '..', 'fixtures', f), 'utf8');
const planOf = (text: string): Plan => {
  const s = parseSummaryOutput(text);
  if (s.kind !== 'plan') throw new Error('no plan');
  return s.plan;
};

describe('parseSummaryOutput', () => {
  it('a real -SummaryOnly -Json of the demo (fake Azure)', () => {
    const plan = planOf(read('summary-test.json'));
    expect(plan.environment).toBe('test');
    expect(plan.planHash).toMatch(/^[0-9a-f]{12}$/);
    expect(plan.counts).toEqual({ created: 21, changed: 3, deleted: 0, irreversible: 0 });
    expect(plan.confirm).toEqual(['start test']);
    expect(plan.question).toMatch(/Type `start test` to confirm/);
    expect(plan.lines.some((l) => l.text.startsWith('Destructive'))).toBe(true);
  });

  it('open answers (exit 3): what is missing, no plan', () => {
    const s = parseSummaryOutput(read('summary-open.json'));
    expect(s.kind).toBe('open');
    if (s.kind === 'open') {
      expect(s.open.environment).toBe('stag');
      expect(s.open.missing[0]).toMatch(/no answers yet/);
      expect(s.open.message).toMatch(/nothing was changed/);
    }
  });

  it("the kit's error (exit 2), text, a plan without hash or confirmation: refused", () => {
    expect(() => parseSummaryOutput('{ "ok": false, "code": 2, "error": "az: not signed in" }')).toThrow(KitError);
    expect(() => parseSummaryOutput('{ "ok": false, "code": 2, "error": "az: not signed in" }')).toThrow('not signed in');
    expect(() => parseSummaryOutput('Plan for test')).toThrow(/printed something else/);
    const plan = JSON.parse(read('summary-test.json'));
    expect(() => parseSummaryOutput(JSON.stringify({ ...plan, planHash: 'x' }))).toThrow(/no plan hash/);
    expect(() => parseSummaryOutput(JSON.stringify({ ...plan, confirm: [] }))).toThrow(/nothing to confirm/);
  });
});

describe('the start', () => {
  const plan = planOf(read('summary-test.json'));

  it('exactly the plan shown: -Confirm with what was typed, -PlanHash with its hash', () => {
    expect(startArgs(plan, ['start test'])).toEqual(['-Start', '-Environment', 'test', '-Confirm', 'start test', '-PlanHash', plan.planHash]);
  });

  it('production: both confirmations as one -File argument', () => {
    const prod = { ...plan, environment: 'prod', confirm: ['start prod', 'production'] };
    expect(startArgs(prod, ['start prod', 'production'])).toContain('start prod,production');
  });

  it('a confirmation matches only exactly', () => {
    expect(confirmMatches('start test', 'start test')).toBe(true);
    expect(confirmMatches('start test', 'Start test')).toBe(false);
    expect(confirmMatches('start test', 'start test ')).toBe(false);
  });

  const page = (over: Partial<Parameters<typeof decideStart>[0]> = {}) => ({ plan, busy: false, confirming: false, open: true, ...over });

  it('a start goes on only for the plan on the page, not while it is read or confirmed, one at a time', () => {
    expect(decideStart(page(), plan.planHash, undefined)).toBe('go');
    expect(decideStart(page(), '000000000000', undefined)).toBe('stale');
    expect(decideStart(page({ plan: undefined }), plan.planHash, undefined)).toBe('stale');
    expect(decideStart(page({ open: false }), plan.planHash, undefined)).toBe('stale');
    expect(decideStart(page({ busy: true }), plan.planHash, undefined)).toBe('busy');
    expect(decideStart(page({ confirming: true }), plan.planHash, undefined)).toBe('busy');
    expect(decideStart(page(), plan.planHash, 'prod')).toBe('other-start');
  });

  it('after the typing: checked again (the page re-read, closed, or another start: nothing starts)', () => {
    expect(decideStart(page({ confirming: true }), plan.planHash, undefined, true)).toBe('go');
    const other = { ...plan, planHash: 'aaaaaaaaaaaa' };
    expect(decideStart(page({ plan: other }), plan.planHash, undefined, true)).toBe('stale');
    expect(decideStart(page({ open: false }), plan.planHash, undefined, true)).toBe('stale');
    expect(decideStart(page({ busy: true }), plan.planHash, undefined, true)).toBe('busy');
    expect(decideStart(page(), plan.planHash, 'test', true)).toBe('other-start');
  });

  // A person who types the given answers; the questions asked are recorded.
  const typing = (answers: (string | undefined)[]) => {
    const asked: { expected: string; refused: string | undefined }[] = [];
    const ask: Ask = async (expected, i, _count, check) => {
      const a = answers[i];
      asked.push({ expected, refused: a === undefined ? undefined : check(a) });
      return a;
    };
    return { asked, ask };
  };

  it('production: both confirmations typed exactly, in order', async () => {
    const prod = { ...plan, environment: 'prod', confirm: ['start prod', 'contoso-shop-resgr-prod'] };
    const t = typing(['start prod', 'contoso-shop-resgr-prod']);
    expect(await confirmAll(prod, t.ask)).toEqual(['start prod', 'contoso-shop-resgr-prod']);
    expect(t.asked.map((a) => a.expected)).toEqual(['start prod', 'contoso-shop-resgr-prod']);
  });

  it('cancelled at the second: nothing to start', async () => {
    const prod = { ...plan, environment: 'prod', confirm: ['start prod', 'contoso-shop-resgr-prod'] };
    expect(await confirmAll(prod, typing(['start prod', undefined]).ask)).toBeUndefined();
  });

  it('the input box refuses anything but the exact text, and so does the loop', async () => {
    const t = typing(['Start test']);
    expect(await confirmAll(plan, t.ask)).toBeUndefined();
    expect(t.asked[0].refused).toBe('Type exactly: start test');
    expect(typing([]).ask).toBeTypeOf('function');
    const ok = typing(['start test']);
    expect(await confirmAll(plan, ok.ask)).toEqual(['start test']);
    expect(ok.asked[0].refused).toBeUndefined();
  });

  it('each exit code says what happened', () => {
    expect(startExit(0, 'test').level).toBe('info');
    expect(startExit(1, 'test').level).toBe('warning');
    expect(startExit(3, 'test')).toMatchObject({ next: 'problems' });
    expect(startExit(4, 'test').text).toMatch(/Not confirmed: nothing was changed/);
    expect(startExit(5, 'test')).toMatchObject({ next: 'plan' });
    expect(startExit(2, 'test').level).toBe('error');
  });
});

describe('the plan page', () => {
  const plan = planOf(read('summary-test.json'));

  it('the summary, the counts, the question, the start button; only its own script', () => {
    const html = renderPlanHtml(plan, 'n0nce', 'vscode-resource:');
    expect(html).toContain('Plan for test');
    expect(html).toContain(plan.planHash);
    expect(html).toContain('<b>21</b>created');
    expect(html).toContain('Type `start test` to confirm.');
    expect(html).toContain('id="start"');
    expect(html).toContain("script-src 'nonce-n0nce'");
    expect(html.match(/<script/g)?.length).toBe(1);
  });

  it('destructive lines and counts red', () => {
    const risky: Plan = {
      ...plan,
      counts: { ...plan.counts, deleted: 2, irreversible: 1 },
      lines: [...plan.lines, { text: '    delete   SQL database: contoso-shop-sqldb-test', danger: true }],
    };
    const html = renderPlanHtml(risky, 'n', 'c');
    expect(html).toContain('<div class="line danger">    delete   SQL database: contoso-shop-sqldb-test</div>');
    expect(html).toContain('<div class="count danger"><b>2</b>deleted or replaced</div>');
  });

  it("text from the kit is escaped (a name can't become markup)", () => {
    const html = renderPlanHtml({ ...plan, environment: '<img src=x onerror=alert(1)>', lines: [{ text: '<script>x</script>', danger: false }] }, 'n', 'c');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(html.match(/<script/g)?.length).toBe(1);
  });

  it('busy: the buttons are off', () => {
    expect(renderPlanHtml(plan, 'n', 'c', true)).toContain('id="start" disabled');
  });

  it('a page without a plan: no script at all, escaped', () => {
    const html = renderMessageHtml('No plan for <test>', ['a <b>', 'c'], 'c', 'error');
    expect(html).not.toContain('<script');
    expect(html).toContain('No plan for &lt;test&gt;');
    expect(html).toContain('<li>a &lt;b&gt;</li>');
  });
});
