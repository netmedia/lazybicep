import { describe, expect, it } from 'vitest';
import { RunLock } from '../../src/lock';
import { renderDnsHtml } from '../../src/plan';

describe('RunLock', () => {
  it('one run at a time: taken, refused, released', () => {
    const lock = new RunLock();
    expect(lock.take('Dry run of test', 'test')).toBe(true);
    expect(lock.holder).toEqual({ label: 'Dry run of test', env: 'test' });
    expect(lock.take('Start of prod', 'prod')).toBe(false);
    expect(lock.holder?.label).toBe('Dry run of test');
    lock.release();
    expect(lock.holder).toBeUndefined();
    expect(lock.take('Start of prod', 'prod')).toBe(true);
  });
});

describe('RunLock events', () => {
  it('each take and release is told; a release without a take is not', () => {
    const lock = new RunLock();
    let n = 0;
    const sub = lock.onChange(() => n++);
    lock.release();
    expect(n).toBe(0);
    lock.take('a', 'test');
    lock.release();
    expect(n).toBe(2);
    sub.dispose();
    lock.take('b', 'test');
    expect(n).toBe(2);
  });

  it("a listener's error doesn't stop the others", () => {
    const lock = new RunLock();
    let told = false;
    lock.onChange(() => {
      throw new Error('x');
    });
    lock.onChange(() => (told = true));
    lock.take('a', 'test');
    expect(told).toBe(true);
  });
});

describe('the DNS page', () => {
  it('per zone, each record; no script; the kit text escaped', () => {
    const html = renderDnsHtml(
      'Custom domains of test',
      [
        { zone: 'contoso.com', type: 'CNAME', relative: 'api', how: 'CNAME', value: 'x.azurewebsites.net', done: false },
        { zone: 'contoso.com', type: 'TXT', relative: 'asuid.api', how: 'TXT', value: '<b>v</b>', done: true },
      ],
      'csp',
    );
    expect(html).toContain('At the DNS host of contoso.com, add:');
    expect(html).toContain('<code>asuid.api</code>');
    expect(html).toContain('&lt;b&gt;v&lt;/b&gt;');
    expect(html).not.toContain('<script');
    expect(html.match(/<tr>/g)?.length).toBe(3);
  });
});
