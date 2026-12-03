import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KitError, lineCol, locate, parsePath, parseValidateOutput, placeProblems } from '../../src/problems';

const fixtures = join(__dirname, '..', 'fixtures');
const read = (f: string) => readFileSync(join(fixtures, f), 'utf8');

describe('parseValidateOutput', () => {
  it('reads a real -Validate -Json of the demo (kit 0.4.0)', () => {
    const r = parseValidateOutput(read('validate-test.json'));
    expect(r.ok).toBe(false);
    expect(r.code).toBe(3);
    expect(r.environments.test.complete).toBe(false);
    expect(r.problems.map((p) => p.path)).toEqual(['subscriptionId', 'sqlServerAdmin', 'budget']);
    expect(r.problems.every((p) => p.file === 'infra/environments/test.json' && p.severity === 'error' && p.env === 'test')).toBe(true);
  });

  it('takes a BOM and blank lines around the document', () => {
    const r = parseValidateOutput('\uFEFF\r\n{ "ok": true, "code": 0, "map": [], "environments": {}, "problems": [] }\r\n');
    expect(r.ok).toBe(true);
    expect(r.problems).toEqual([]);
  });

  it('a kit before 0.4.0 (no problems): each problem on its file, no place', () => {
    const r = parseValidateOutput(
      JSON.stringify({ ok: false, code: 3, map: ['api: no blueprint'], environments: { test: { complete: false, missing: ['budget: x'], warnings: ['old: y'] } } }),
    );
    expect(r.problems).toEqual([
      { severity: 'error', env: '', file: 'infra/infra.map.json', path: '', message: 'api: no blueprint', text: 'api: no blueprint' },
      { severity: 'error', env: 'test', file: 'infra/environments/test.json', path: '', message: 'budget: x', text: 'budget: x' },
      { severity: 'warning', env: 'test', file: 'infra/environments/test.json', path: '', message: 'old: y', text: 'old: y' },
    ]);
  });

  it('refuses output that is not JSON (a kit that printed text, or nothing)', () => {
    expect(() => parseValidateOutput('LazyBicep\nsomething went wrong')).toThrow(/printed something else/);
    expect(() => parseValidateOutput('')).toThrow(KitError);
  });

  it("the kit stopped (a broken answers file, exit 2): its error, not an empty report", () => {
    let caught: unknown;
    try {
      parseValidateOutput(read('validate-error.json'));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(KitError);
    expect((caught as KitError).code).toBe(2);
    expect((caught as KitError).message).toMatch(/Invalid object passed in/);
  });

  it('fields of the wrong type are left out, not trusted', () => {
    const r = parseValidateOutput(
      JSON.stringify({ ok: 'yes', code: 3, map: [1, 'm'], environments: { test: { complete: 'true', missing: 'x' } }, problems: [null, 'x', { severity: 'warning', path: 7 }] }),
    );
    expect(r.ok).toBe(false);
    expect(r.map).toEqual(['m']);
    expect(r.environments.test).toEqual({ complete: false, missing: [], warnings: [] });
    expect(r.problems).toEqual([{ severity: 'warning', env: '', file: 'infra/infra.map.json', path: '', message: '', text: '' }]);
  });
});

describe('parsePath', () => {
  it('splits answers, resources by key and indexes', () => {
    expect(parsePath('names.api')).toEqual(['names', 'api']);
    expect(parsePath('resources[key=api]')).toEqual(['resources', { key: 'api' }]);
    expect(parsePath('github.workflows[2].name')).toEqual(['github', 'workflows', 2, 'name']);
    expect(parsePath('')).toEqual([]);
  });
});

describe('locate', () => {
  const answers = read('test.json');
  const map = read('infra.map.json');
  const at = (text: string, span: { offset: number; length: number }) => text.slice(span.offset, span.offset + span.length);

  it('an answer: its value', () => {
    const s = locate(answers, 'subscriptionId');
    expect(s.exact).toBe(true);
    expect(at(answers, s)).toBe('""');
    expect(at(answers, locate(answers, 'names.api'))).toBe('"contoso-shop-apiapp-test"');
  });

  it('an object: its name, not the whole block', () => {
    expect(at(answers, locate(answers, 'names'))).toBe('"names"');
  });

  it('an answer that is not there: the nearest place, marked not exact', () => {
    const s = locate(answers, 'names.nothing');
    expect(s.exact).toBe(false);
    expect(at(answers, s)).toBe('"names"');
    expect(locate(answers, 'nothing')).toEqual({ offset: 0, length: 0, exact: false });
  });

  it('a resource of the map: its key', () => {
    const s = locate(map, 'resources[key=api]');
    expect(s.exact).toBe(true);
    expect(at(map, s)).toBe('"api"');
    expect(lineCol(map, s.offset).line).toBeGreaterThan(0);
  });

  it('broken JSON or no path: the start of the file', () => {
    expect(locate('{ "a": ', 'a.b').exact).toBe(false);
    expect(locate(answers, '')).toEqual({ offset: 0, length: 0, exact: false });
  });
});

describe('placeProblems', () => {
  const files: Record<string, string> = {
    'infra/environments/test.json': read('test.json'),
    'infra/infra.map.json': read('infra.map.json'),
  };
  const isFile = (rel: string) => rel in files;
  const readFile = (rel: string) => files[rel] ?? '';
  const problem = (file: string, path: string, message = 'm') => ({ severity: 'error' as const, env: 'test', file, path, message, text: message });

  it("each on its line: an answer's value, a resource's key", () => {
    const [sub, api] = placeProblems(
      [problem('infra/environments/test.json', 'subscriptionId'), problem('infra/infra.map.json', 'resources[key=api]')],
      isFile,
      readFile,
    );
    expect(files['infra/environments/test.json'].split('\n')[sub.start.line]).toContain('"subscriptionId"');
    expect(files['infra/infra.map.json'].split('\n')[api.start.line]).toContain('"key": "api"');
    expect(sub.message).toBe('m');
  });

  it('a missing answer: the nearest place, the path in the message', () => {
    const [p] = placeProblems([problem('infra/environments/test.json', 'names.nothing', 'needed')], isFile, readFile);
    expect(p.message).toBe('names.nothing: needed');
    expect(files['infra/environments/test.json'].split('\n')[p.start.line]).toContain('"names"');
  });

  it("a folder or a missing file (no environment has answers): the map's first line", () => {
    const [p] = placeProblems([problem('infra/environments', '')], isFile, readFile);
    expect(p).toMatchObject({ file: 'infra/infra.map.json', start: { line: 0, character: 0 }, end: { line: 0, character: 0 } });
  });
});

describe('lineCol', () => {
  it('counts lines with CRLF and LF', () => {
    const t = 'ab\r\ncd\nef';
    expect(lineCol(t, 0)).toEqual({ line: 0, character: 0 });
    expect(lineCol(t, 5)).toEqual({ line: 1, character: 1 });
    expect(lineCol(t, 8)).toEqual({ line: 2, character: 1 });
  });
});
