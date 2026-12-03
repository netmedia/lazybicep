import { describe, expect, it } from 'vitest';
import { ValidateQueue } from '../../src/queue';

// A run that ends when the test says so, and the runs in order.
function fakeRuns() {
  const runs: { full: boolean; end: () => void }[] = [];
  const queue = new ValidateQueue(
    (full: boolean) =>
      new Promise<{ full: boolean; n: number }>((resolve) => {
        const n = runs.length + 1;
        runs.push({ full, end: () => resolve({ full, n }) });
      }),
  );
  return { runs, queue };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('ValidateQueue', () => {
  it('one run at a time; a request during a run gets the next run', async () => {
    const { runs, queue } = fakeRuns();
    const first = queue.request(false);
    const second = queue.request(false);
    expect(runs.length).toBe(1);
    runs[0].end();
    expect(await first).toEqual({ full: false, n: 1 });
    await tick();
    expect(runs.length).toBe(2);
    runs[1].end();
    expect(await second).toEqual({ full: false, n: 2 });
  });

  it('a full request during a -NoBuild run gets a full run, never the -NoBuild result', async () => {
    const { runs, queue } = fakeRuns();
    void queue.request(false);
    const full = queue.request(true);
    runs[0].end();
    await tick();
    expect(runs[1].full).toBe(true);
    runs[1].end();
    expect(await full).toEqual({ full: true, n: 2 });
  });

  it('requests while one waits share it, a full one makes it full', async () => {
    const { runs, queue } = fakeRuns();
    void queue.request(false);
    const a = queue.request(false);
    const b = queue.request(true);
    const c = queue.request(false);
    runs[0].end();
    await tick();
    expect(runs.length).toBe(2);
    expect(runs[1].full).toBe(true);
    runs[1].end();
    const results = await Promise.all([a, b, c]);
    expect(results.every((r) => r.n === 2 && r.full)).toBe(true);
  });

  it('a failed run does not stop the next', async () => {
    let n = 0;
    const queue = new ValidateQueue(async (full: boolean) => {
      n++;
      if (n === 1) throw new Error('kit stopped');
      return full;
    });
    const first = queue.request(false);
    const second = queue.request(true);
    await expect(first).rejects.toThrow('kit stopped');
    expect(await second).toBe(true);
    expect(await queue.request(false)).toBe(false);
  });
});
