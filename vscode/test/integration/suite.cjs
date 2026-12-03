// Runs inside VS Code (no test framework: each check throws on failure).
const assert = require('node:assert/strict');
const path = require('node:path');
const vscode = require('vscode');

const checks = [];
const check = (name, fn) => checks.push({ name, fn });

check('activates on infra/infra.map.json and gives its API', async (ctx) => {
  const ext = vscode.extensions.getExtension('netmedia.lazybicep');
  assert.ok(ext, 'extension not found');
  ctx.api = await ext.activate();
  assert.ok(ctx.api && ctx.api.root, 'no API');
});

check('-Validate -Json: the open answers on their lines in test.json', async (ctx) => {
  const r = await ctx.api.validate(false);
  assert.ok(r, 'no result (see the LazyBicep output)');
  assert.equal(r.code, 3);
  const file = vscode.Uri.file(path.join(ctx.api.root, 'infra', 'environments', 'test.json'));
  const list = vscode.languages.getDiagnostics(file);
  assert.deepEqual(list.map((d) => d.code).filter((c) => c !== 'test'), []);
  const doc = await vscode.workspace.openTextDocument(file);
  const sub = list.find((d) => doc.lineAt(d.range.start.line).text.includes('"subscriptionId"'));
  assert.ok(sub, `no problem on subscriptionId's line: ${list.map((d) => `${d.range.start.line}: ${d.message}`).join(' | ')}`);
  assert.equal(sub.severity, vscode.DiagnosticSeverity.Error);
  assert.equal(sub.source, 'LazyBicep');
});

check('the kit stops on a broken answers file: the problems and the report before stay', async (ctx) => {
  const fs = require('node:fs');
  const file = path.join(ctx.api.root, 'infra', 'environments', 'test.json');
  const before = vscode.languages.getDiagnostics(vscode.Uri.file(file)).length;
  const good = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, '{ "subscriptionId": "", ');
  try {
    const r = await ctx.api.validate(false);
    assert.equal(r, undefined, 'a broken file gave a report');
    assert.equal(vscode.languages.getDiagnostics(vscode.Uri.file(file)).length, before, 'the problems were cleared');
    assert.equal(ctx.api.last().code, 3, 'the last report was replaced');
  } finally {
    fs.writeFileSync(file, good);
  }
  assert.equal((await ctx.api.validate(false)).code, 3);
});

check('the tree: environments with their state, resources with connections, the catalog', async (ctx) => {
  const tree = ctx.api.tree;
  const top = tree.getChildren();
  assert.deepEqual(top.map((n) => n.id), ['environments', 'resources', 'catalog']);
  const envs = tree.getChildren(top[0]);
  assert.deepEqual(envs.map((n) => n.env), ['test']);
  assert.equal(tree.getTreeItem(envs[0]).description, '3 open');
  const resources = tree.getChildren(top[1]);
  const api = resources.find((n) => n.key === 'api');
  assert.ok(api, 'no api resource');
  assert.equal(tree.getTreeItem(api).description, 'appService');
  assert.ok(tree.getChildren(api).some((l) => l.other === 'plan' && l.direction === 'out'), 'api -> plan missing');
  assert.ok(tree.getChildren(top[2]).length >= 20, 'catalog kinds missing');
});

check('the commands are there', async () => {
  const all = await vscode.commands.getCommands(true);
  for (const c of ['lazybicep.validate', 'lazybicep.generate', 'lazybicep.prepareAnswers', 'lazybicep.refresh']) assert.ok(all.includes(c), c);
});

exports.run = async function () {
  const ctx = {};
  const failed = [];
  for (const { name, fn } of checks) {
    try {
      await fn(ctx);
      console.log(`  ok   ${name}`);
    } catch (e) {
      failed.push(name);
      console.log(`  FAIL ${name} - ${e && e.message}`);
      if (!ctx.api) break;
    }
  }
  if (failed.length) throw new Error(`${failed.length} failed`);
  console.log(`All ${checks.length} passed.`);
};
