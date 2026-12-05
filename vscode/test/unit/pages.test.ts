import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProjectInfo, answerCount, layerOf, parseCostOutput, readProject } from '../../src/model';
import { ProjectView, renderCatalog, renderProject, renderSetup } from '../../src/pages';
import { parseValidateOutput } from '../../src/problems';

const repo = join(__dirname, '..', '..', '..');
const fixtures = join(__dirname, '..', 'fixtures');
const f = { nonce: 'n0nce', cspSource: 'csp', version: '0.6.0' };
let root: string;
let p: ProjectInfo;

// The demo's map and its test answers in a folder of their own, with the kit's naming.json and catalog.
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'lazybicep-pages-'));
  mkdirSync(join(root, 'infra', 'environments'), { recursive: true });
  cpSync(join(fixtures, 'infra.map.json'), join(root, 'infra', 'infra.map.json'));
  cpSync(join(fixtures, 'test.json'), join(root, 'infra', 'environments', 'test.json'));
  cpSync(join(repo, 'infra', 'naming.json'), join(root, 'infra', 'naming.json'));
  cpSync(join(repo, 'infra', 'kit.json'), join(root, 'infra', 'kit.json'));
  cpSync(join(repo, 'infra', 'catalog'), join(root, 'infra', 'catalog'), { recursive: true });
  const report = parseValidateOutput(readFileSync(join(fixtures, 'validate-test.json'), 'utf8'));
  p = readProject(root, report);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const view = (o: Partial<ProjectView> = {}): ProjectView => ({ tab: 'resources', env: 'test', open: [], cost: { state: 'idle' }, ...o });

describe('readProject', () => {
  it('the map: resources by layer, connections, no deploy groups', () => {
    expect(p.hasMap).toBe(true);
    expect(p.resources.find((r) => r.key === 'api')).toMatchObject({ kind: 'appService', layer: 'apps' });
    expect(p.resources.find((r) => r.key === 'vault')?.layer).toBe('identity');
    expect(p.connections.some((c) => c.from === 'api' && c.to.includes('plan'))).toBe(true);
    expect(p.groups).toEqual([]);
  });

  it("the environments of naming.json: test set up with -Validate's open answers, the others not", () => {
    const test = p.envs.find((e) => e.abbr === 'test');
    expect(test).toMatchObject({ saved: true, complete: false, repo: 'contoso/shop', branch: 'test' });
    expect(test?.open.length).toBe(3);
    expect(test?.names.resourceGroup).toBe('contoso-shop-resgr-test');
    expect(test?.sizes.planSku).toBe('B1');
    expect(p.envs.filter((e) => !e.saved).length).toBe(p.envs.length - 1);
  });

  it('the catalog: every kind, addable or not, by layer', () => {
    expect(p.catalog.length).toBeGreaterThanOrEqual(20);
    const db = p.catalog.find((k) => k.kind === 'sqlDatabase');
    expect(db?.needs).toContain('sqlServer');
    expect(db?.asks.length).toBeGreaterThan(0);
    expect(p.catalog.find((k) => k.kind === 'appIdentity')?.addable).toBe(false);
  });

  it('every catalog file is strict JSON (a raw line break in a string is not)', () => {
    const dir = join(repo, 'infra', 'catalog');
    for (const file of readdirSync(dir).filter((x) => x.endsWith('.json'))) expect(() => JSON.parse(readFileSync(join(dir, file), 'utf8').replace(/^﻿/, '')), file).not.toThrow();
  });

  it('a folder without a map: no resources, its name from the folder', () => {
    const empty = mkdtempSync(join(tmpdir(), 'lazybicep-empty-'));
    try {
      const e = readProject(empty);
      expect(e).toMatchObject({ hasMap: false, resources: [], envs: [] });
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe('answerCount', () => {
  it("the file's own values; open ones without a dot count against them", () => {
    expect(answerCount({ $schema: 'x', a: '1', b: '', c: 'y', names: { x: 'y' } }, ['b: missing', 'names.x: wrong'])).toEqual({ done: 2, total: 3 });
    expect(answerCount({}, [])).toEqual({ done: 0, total: 0 });
  });
});

describe('layerOf', () => {
  it('a kind to its layer; an unknown one: other', () => {
    expect(layerOf('functionApp')).toBe('apps');
    expect(layerOf('serviceBus')).toBe('data');
    expect(layerOf('somethingNew')).toBe('other');
  });
});

describe('parseCostOutput', () => {
  const out = JSON.stringify({
    ok: true,
    code: 0,
    environments: {
      test: { ghEnv: 'test', currency: 'EUR', source: 'prices.azure.com', live: true, rows: [{ what: 'App Service plan (B1)', amount: '11,97', key: 'plan', size: 'B1', value: 11.97 }], total: 11.97, totalAmount: '11,97', budget: '100' },
      prod: { ghEnv: 'production', currency: 'EUR', source: 'fallback', live: false, rows: { what: 'Front Door', amount: '30,00', key: '', size: '', value: 30 }, total: 30, budget: '' },
    },
  });
  it('each environment: rows with key and size, the total, the budget; one row as an object too', () => {
    const c = parseCostOutput('﻿noise\n' + out);
    expect(c.test.rows[0]).toEqual({ what: 'App Service plan (B1)', amount: '11,97', key: 'plan', size: 'B1', value: 11.97 });
    expect(c.test).toMatchObject({ total: 11.97, budget: '100', live: true });
    expect(c.prod.rows).toHaveLength(1);
    expect(c.prod.totalAmount).toBe('30.00');
  });
  it('an error or no JSON: thrown', () => {
    expect(() => parseCostOutput('{"ok":false,"error":"no map"}')).toThrow(/no map/);
    expect(() => parseCostOutput('Write-Error: x')).toThrow(/no JSON/);
  });
});

describe('the setup view', () => {
  it('the project, its environments with their state and actions, the layers, the deploy groups, the banner', () => {
    const h = renderSetup(p, 'ok', 'test', f);
    expect(h).toContain("script-src 'nonce-n0nce'");
    expect(h).toContain('<h2>Contoso Shop</h2>');
    expect(h).toContain('1 open');
    expect(h).toMatch(/<b>test<\/b><span class="grow d">3 answers open<\/span>/);
    expect(h).toContain('data-run="lazybicep.prepareAnswers"');
    expect(h).toContain('Identity and secrets');
    expect(h).toContain('LazyBicep</span> <span class="muted">0.6.0 by</span>');
    expect(h).toContain('data-web="https://netmedia.agency"');
  });

  it('without the kit, without a map: what to do first', () => {
    expect(renderSetup(undefined, 'noKit', '', f)).toContain('data-run="lazybicep.addKit"');
    expect(renderSetup(p, 'noMap', '', f)).toContain('data-run="lazybicep.newProject"');
  });

  it("a name from the map is escaped", () => {
    const h = renderSetup({ ...p, name: '<img src=x>' }, 'ok', '', f);
    expect(h).not.toContain('<img src=x>');
    expect(h).toContain('&lt;img src=x&gt;');
  });
});

describe('the project page', () => {
  it('the tabs with their counts; Resources by layer with the names of the environment chosen', () => {
    const h = renderProject(p, view(), f);
    expect(h).toMatch(/class="tab on"[^>]*>Resources \(\d+\)/);
    expect(h).toContain('Deploy groups');
    expect(h).toContain('id="layer-apps"');
    expect(h).toContain('contoso-shop-resgr-test');
  });

  it('an opened resource: what it uses and what uses it', () => {
    const h = renderProject(p, view({ open: ['api'] }), f);
    expect(h).toContain('aria-expanded="true"');
    expect(h).toMatch(/<span class="l">uses<\/span>/);
  });

  it('Environments: the answers bar, the open answers, the actions', () => {
    const h = renderProject(p, view({ tab: 'environments' }), f);
    expect(h).toContain('3 OPEN');
    expect(h).toContain('Open answers');
    expect(h).toContain('data-run="lazybicep.openAnswers"');
    expect(h).toContain('Set up');
  });

  it('Deploy groups: one repository with every app, and New deploy group', () => {
    const h = renderProject(p, view({ tab: 'groups' }), f);
    expect(h).toContain('contoso/shop');
    expect(h).toContain('data-run="lazybicep.newGroup"');
    expect(h).toContain('Deploy to test');
  });

  it('Deploy groups: each group with its repository, the group it waits for, its environments', () => {
    const withGroups: ProjectInfo = {
      ...p,
      resources: p.resources.map((r) => (r.key === 'web' && r.deploy ? { ...r, deploy: { ...r.deploy, after: ['api'] } } : r)),
      groups: [
        { key: 'backend', name: 'Backend', folder: 'backend', repo: 'contoso/shop-backend', apps: ['api', 'adminApi'] },
        { key: 'clientapps', name: 'Client apps', folder: 'clientapps', repo: 'contoso/shop-clientapps', apps: ['web'] },
      ],
    };
    const h = renderProject(withGroups, view({ tab: 'groups' }), f);
    expect(h).toContain('deploy-clientapps.yml');
    expect(h).toMatch(/<span class="l">after<\/span><span class="grow">Backend/);
    expect(h).toContain('NEXT START');
    expect(h).toContain('NOT SET UP');
  });

  it('Costs: loading, then each environment against its budget and the rows side by side', () => {
    expect(renderProject(p, view({ tab: 'costs' }), f)).toContain('Reading the estimate');
    const data = { test: { ghEnv: 'test', currency: 'EUR', source: 'prices.azure.com', live: true, rows: [{ what: 'App Service plan (B1)', amount: '90,00', key: 'plan', size: 'B1', value: 90 }], total: 90, totalAmount: '90,00', budget: '100' } };
    const h = renderProject(p, view({ tab: 'costs', cost: { state: 'ok', data } }), f);
    expect(h).toContain('near the budget');
    expect(h).toContain('90 % of the budget of 100 EUR');
    expect(h).toContain('<td class="sz">B1</td>');
    expect(renderProject(p, view({ tab: 'costs', cost: { state: 'error', error: 'no az' } }), f)).toContain('no az');
  });
});

describe('the catalog', () => {
  it('every kind by layer, the addable ones with +, the others with where they come from', () => {
    const h = renderCatalog(p, 'all', '', f);
    expect(h).toContain('data-run="lazybicep.addResource"');
    expect(h).toMatch(/class="row off"[^>]*>.*?with/);
    expect(h).toContain('id="q"');
  });

  it('In the map: only the kinds the map has; a kind opened: its card', () => {
    const h = renderCatalog(p, 'map', 'sqlDatabase', f);
    expect(h).toContain('class="kcard"');
    expect(h).toContain('data-run="lazybicep.openCatalogFile"');
    expect(h).not.toContain('Container App</span>');
  });

  it('no catalog: a note', () => {
    expect(renderCatalog(undefined, 'all', '', f)).toContain('comes with the kit');
  });
});

