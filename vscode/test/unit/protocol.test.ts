import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  Ask,
  LineSplitter,
  UiSession,
  answerConfirm,
  answerMulti,
  answerSelect,
  answerText,
  confirmDefault,
  formatEvent,
  multiDefault,
  parseLine,
} from '../../src/protocol';

const read = (f: string) => readFileSync(join(__dirname, '..', 'fixtures', f), 'utf8');

// Replays a recorded run: every ask answered by `answer` (default: its default, as the recording did).
async function replay(file: string, answer: (a: Ask, n: number) => string | undefined = () => '', chunk = 97) {
  const asks: Ask[] = [];
  const log: string[] = [];
  const written: string[] = [];
  const refused: string[] = [];
  const events: string[] = [];
  const session = new UiSession(
    {
      ask: async (a) => {
        asks.push(a);
        return answer(a, asks.length);
      },
      log: (lines) => log.push(...lines),
      event: (e) => events.push(e.t),
      refuse: (r) => refused.push(r),
    },
    (line) => written.push(line),
  );
  const text = read(file);
  for (let i = 0; i < text.length; i += chunk) await session.push(text.slice(i, i + chunk));
  await session.end();
  return { session, asks, log, written, refused, events };
}

describe('a recorded dry run with saved answers (test)', () => {
  it('hello first, then no question: every answer is auto; the summary at the end', async () => {
    const r = await replay('ui-dryrun-test.txt');
    expect(r.session.hello).toEqual({ protocol: 1, kit: '0.4.0' });
    expect(r.refused).toEqual([]);
    expect(r.asks).toEqual([]);
    expect(r.written).toEqual([]);
    expect(r.events.filter((t) => t === 'auto').length).toBeGreaterThan(10);
    expect(r.session.summary?.env).toBe('test');
    expect(r.log.some((l) => l.includes('Total, about'))).toBe(true);
    expect(r.log.some((l) => /^ {2}1\. /.test(l))).toBe(true); // next steps
  });
});

describe('a recorded dry run without answers (stag)', () => {
  it('each question once, its answer one line, in order', async () => {
    const r = await replay('ui-dryrun-stag.txt');
    expect(r.asks.length).toBe(30);
    expect(r.written.length).toBe(30);
    expect(r.asks[0].kind).toBe('select');
    expect(r.asks.find((a) => a.question.startsWith('Size of App Service plan'))?.options.length).toBeGreaterThan(1);
    expect(r.session.summary?.open.length).toBeGreaterThan(0);
  });

  it('lines split anywhere (one character at a time) give the same run', async () => {
    const whole = await replay('ui-dryrun-stag.txt', () => '', 100000);
    const bytes = await replay('ui-dryrun-stag.txt', () => '', 1);
    expect(bytes.asks.map((a) => a.question)).toEqual(whole.asks.map((a) => a.question));
    expect(bytes.log).toEqual(whole.log);
  });

  it('the person stops at a question: nothing more is answered or shown', async () => {
    const r = await replay('ui-dryrun-stag.txt', (_a, n) => (n === 3 ? undefined : ''));
    expect(r.asks.length).toBe(3);
    expect(r.written.length).toBe(2);
    expect(r.session.stopped).toBe(true);
    expect(r.session.summary).toBeUndefined();
  });
});

describe('a recorded add resource with a step back', () => {
  // The answers the recorded run got: one pick, then '<' at the next question, then the defaults.
  const recorded = (a: Ask) => {
    if (a.question === 'What may api do on Storage account?') return 'Storage Queue Data Contributor';
    if (a.question === 'Which apps use Storage queue?' && a.canBack && !backSent) {
      backSent = true;
      return '<';
    }
    return '';
  };
  let backSent = false;

  it('the answers written are the recorded run\'s, one per question, < once (allowed there)', async () => {
    backSent = false;
    const r = await replay('ui-add-back.txt', recorded);
    expect(r.written).toEqual(['', '', '', '', '', 'Storage Queue Data Contributor', '<', 'Storage Queue Data Contributor', '', '', '']);
    expect(r.written.length).toBe(r.asks.length);
  });

  it('multi, back with the earlier answer offered, confirm', async () => {
    backSent = false;
    const r = await replay('ui-add-back.txt', recorded);
    const kinds = r.asks.map((a) => a.kind);
    expect(kinds).toContain('multi');
    expect(kinds[kinds.length - 1]).toBe('confirm');
    expect(r.events).toContain('back');
    const again = r.asks.filter((a) => a.question === 'What may api do on Storage account?');
    expect(again.length).toBe(2);
    expect(again[1].previous).toBe('Storage Queue Data Contributor');
    expect(r.session.summary?.added).toBe('queue');
  });
});

describe('the protocol', () => {
  it('another protocol version: refused, nothing answered', async () => {
    const written: string[] = [];
    const refused: string[] = [];
    const s = new UiSession({ ask: async () => '', log: () => {}, refuse: (r) => refused.push(r) }, (l) => written.push(l));
    await s.push('@@ui {"t":"hello","protocol":2,"kit":"0.9.0"}\n@@ui {"t":"ask","kind":"text","question":"q"}\n');
    expect(refused[0]).toMatch(/protocol 2; this extension knows 1/);
    expect(written).toEqual([]);
  });

  it('a kit without hello (before 0.4.0): taken as protocol 1, said once', async () => {
    const log: string[] = [];
    const s = new UiSession({ ask: async () => 'x', log: (l) => log.push(...l), refuse: () => {} }, () => {});
    await s.push('@@ui {"t":"ok","text":"done"}\n');
    expect(log[0]).toMatch(/before 0\.4\.0/);
    expect(log).toContain('  ✓ done');
  });

  it('unknown events and fields are ignored; plain lines are output; broken JSON is a line', () => {
    expect(parseLine('@@ui {"t":"future","x":1}')).toEqual({ kind: 'event', event: { t: 'unknown', name: 'future' } });
    expect(parseLine('az: something')).toEqual({ kind: 'text', text: 'az: something' });
    expect(parseLine('@@ui {broken')).toEqual({ kind: 'text', text: '@@ui {broken' });
    const e = parseLine('@@ui {"t":"ask","kind":"weird","question":"Q","new":true}');
    expect(e.kind === 'event' && e.event.t === 'ask' && e.event.ask.kind).toBe('text');
  });

  it("'<' only where the run allows it", async () => {
    const s = new UiSession({ ask: async () => '<', log: () => {}, refuse: () => {} }, () => {});
    await expect(s.push('@@ui {"t":"hello","protocol":1,"kit":"0.4.0"}\n@@ui {"t":"ask","kind":"text","question":"q","canBack":false}\n')).rejects.toThrow(/not allowed/);
  });

  it('an answer is always one line', async () => {
    const written: string[] = [];
    const s = new UiSession({ ask: async () => 'a\r\nb', log: () => {}, refuse: () => {} }, (l) => written.push(l));
    await s.push('@@ui {"t":"hello","protocol":1,"kit":"0.4.0"}\n@@ui {"t":"ask","kind":"text","question":"q"}\n');
    expect(written).toEqual(['a b']);
  });
});

describe('answers', () => {
  const ask = (over: Partial<Ask>): Ask => ({ kind: 'text', question: 'q', prompt: 'q', default: '', options: [], labels: [], danger: false, canBack: false, previous: undefined, ...over });

  it('select: one of the options, else refused', () => {
    const a = ask({ kind: 'select', options: ['B1', 'S1'] });
    expect(answerSelect(a, 's1')).toBe('s1');
    expect(() => answerSelect(a, 'P1')).toThrow();
  });

  it("multi: comma-separated, '-' for none, only options; the default or the earlier answer picked", () => {
    const a = ask({ kind: 'multi', options: ['api', 'adminApi'], default: 'api' });
    expect(answerMulti(a, ['api', 'adminApi'])).toBe('api, adminApi');
    expect(answerMulti(a, [])).toBe('-');
    expect(() => answerMulti(a, ['web'])).toThrow();
    expect(multiDefault(a)).toEqual(['api']);
    expect(multiDefault({ ...a, previous: 'adminApi' })).toEqual(['adminApi']);
    expect(multiDefault({ ...a, default: '-' })).toEqual([]);
  });

  it('confirm: y or n; the default (or the earlier answer) decides which is offered', () => {
    expect(answerConfirm(true)).toBe('y');
    expect(answerConfirm(false)).toBe('n');
    expect(confirmDefault(ask({ kind: 'confirm', default: 'n' }))).toBe(false);
    expect(confirmDefault(ask({ kind: 'confirm', default: 'y' }))).toBe(true);
    expect(confirmDefault(ask({ kind: 'confirm', default: 'n', previous: 'y' }))).toBe(true);
  });

  it('text: as typed, one line', () => {
    expect(answerText('start test')).toBe('start test');
    expect(answerText('a\nb')).toBe('a b');
  });
});

describe('the log', () => {
  it('a refusal note, a cost table, DNS records, a cancelled run', () => {
    expect(formatEvent({ t: 'note', text: 'X one of B1, S1' })).toEqual(['    ✗ one of B1, S1']);
    const cost = formatEvent({ t: 'cost', currency: 'EUR', rows: [{ what: 'App Service plan', amount: '12,00 EUR', key: 'plan', size: 'B1' }], totalText: '12,00 EUR' });
    expect(cost[cost.length - 1]).toMatch(/Total, about\s+12,00 EUR/);
    const dns = formatEvent({
      t: 'dns',
      title: 'DNS',
      records: [{ zone: 'contoso.com', type: 'CNAME', name: 'api.contoso.com', relative: 'api', how: 'CNAME', value: 'x.azurewebsites.net', done: false }],
    });
    expect(dns).toContain('    At the DNS host of contoso.com, add:');
    expect(formatEvent({ t: 'summary', summary: { env: 'test', ghEnv: 'test', open: [], code: 0, cancelled: true, added: '', removed: false, key: '' } })).toContain(
      '  ○ Cancelled, nothing was changed.',
    );
  });

  it('lines split at any point', () => {
    const s = new LineSplitter();
    expect(s.push('ab')).toEqual([]);
    expect(s.push('c\r\nd')).toEqual(['abc']);
    expect(s.end()).toEqual(['d']);
  });
});
