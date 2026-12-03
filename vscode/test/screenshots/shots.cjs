// Runs inside VS Code (run.mjs): drives the extension through its commands and captures each screen through
// Electron's debugging port. Never starts: the plan page is shown, its start never clicked; the runs are a dry run
// and an Add resource, against the fake az and gh.
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

const OUT = process.env.LAZYBICEP_SHOTS_OUT;
const PORT = Number(process.env.LAZYBICEP_SHOTS_PORT);
const WIDTH = 1440;
const HEIGHT = 900;
const TITLE_BAR = 35; // cropped: its "[Extension Development Host]" isn't what a person sees
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One Chrome DevTools Protocol session on the workbench's page.
async function devtools() {
  let page;
  for (let i = 0; i < 40 && !page; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      page = list.find((t) => t.type === 'page' && /workbench/.test(t.url));
    } catch { /* not up yet */ }
    if (!page) await sleep(250);
  }
  if (!page) throw new Error(`no workbench page on port ${PORT}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    const w = waiting.get(msg.id);
    if (!w) return;
    waiting.delete(msg.id);
    if (msg.error) w.fail(new Error(msg.error.message)); else w.ok(msg.result);
  };
  const send = (method, params = {}) => new Promise((ok, fail) => {
    const n = ++id;
    waiting.set(n, { ok, fail });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  return { send, close: () => ws.close() };
}

let cdp;
const cmd = (c, ...a) => vscode.commands.executeCommand(c, ...a);
// The window without its title bar, or a part of it (crop: from the top left, below the title bar).
async function shot(name, wait = 800, crop) {
  await sleep(wait);
  const r = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: TITLE_BAR, width: crop ? crop.width : WIDTH, height: crop ? crop.height : HEIGHT - TITLE_BAR, scale: 1 },
  });
  const file = path.join(OUT, `vscode-${name}.png`);
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  console.log(`  shot ${file}`);
}
async function clean() {
  await cmd('notifications.clearAll');
  await cmd('workbench.action.closeQuickOpen');
}

exports.run = async function () {
  cdp = await devtools();
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  if (process.env.LAZYBICEP_SHOTS_SET === 'plain') return plainSet();
  const api = await vscode.extensions.getExtension('netmedia.lazybicep').activate();
  const root = api.root;
  const answersFile = path.join(root, 'infra', 'environments', 'test.json');
  await sleep(1500);
  await clean();

  // 1. The view, the map at a resource, the status bar.
  await cmd('workbench.view.extension.lazybicep');
  await api.validate(false);
  await clean();
  await cmd('lazybicep.openResource', 'api');
  await shot('overview', 1500);

  // 2. The open answers on their lines and in the Problems panel.
  await vscode.window.showTextDocument(vscode.Uri.file(answersFile));
  await cmd('workbench.actions.view.problems');
  await clean();
  await shot('problems', 1500);
  await cmd('workbench.action.closePanel');

  // 3. Help from the map's schema: the catalog's kinds offered for a resource's "kind".
  await cmd('lazybicep.openResource', 'api');
  const editor = vscode.window.activeTextEditor;
  const doc = editor.document;
  let line = editor.selection.start.line;
  while (line < doc.lineCount && !/"kind"\s*:/.test(doc.lineAt(line).text)) line++;
  const text = doc.lineAt(line).text;
  const col = text.indexOf('"', text.indexOf(':')) + 1;
  editor.selection = new vscode.Selection(line, col, line, col);
  await sleep(1500);
  await cmd('editor.action.triggerSuggest');
  await shot('completion', 2500);
  await cmd('hideSuggestWidget');
  await cmd('workbench.action.closeAllEditors');

  // 4. The commands.
  await cmd('workbench.action.quickOpen', '>LazyBicep: ');
  await shot('commands', 1200, { width: 1040, height: 370 });
  await cmd('workbench.action.closeQuickOpen');

  // 5. Generate, then a hand edit of main.bicep: the warning.
  await cmd('lazybicep.generate');
  await clean();
  const bicep = await vscode.window.showTextDocument(vscode.Uri.file(path.join(root, 'infra', 'main.bicep')));
  await bicep.edit((e) => e.insert(new vscode.Position(bicep.document.lineCount, 0), '\n// a hand edit\n'));
  await shot('generated-warning', 2000);
  await cmd('workbench.action.files.revert');
  await cmd('workbench.action.closeAllEditors');
  await clean();

  // 6. The plan of complete answers (Show plan): read only.
  const answers = JSON.parse(fs.readFileSync(answersFile, 'utf8').replace(/^﻿/, ''));
  Object.assign(answers, {
    subscriptionId: '11111111-2222-3333-4444-555555555555',
    tenantId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    budget: '100',
    budgetEmails: 'dev@contoso.com',
    sqlServerAdmin: 'User|dev@contoso.com|99999999-8888-7777-6666-555555555555',
  });
  fs.writeFileSync(answersFile, JSON.stringify(answers, null, 2));
  await api.validate(false);
  await clean();
  const plan = await api.plans.show('test');
  if (!plan) throw new Error('no plan (see the LazyBicep output)');
  await shot('plan', 2500);
  await cmd('workbench.action.closeAllEditors');
  await clean();

  // 7. A dry run of test (saved answers, nothing asked): its log and its end.
  const dry = await api.runner.run('DryRun', { env: 'test' });
  if (!dry) throw new Error('the dry run did not run');
  await cmd('workbench.action.output.show.LazyBicep runs').then(() => {}, () => {});
  await shot('dry-run', 1500);
  await cmd('workbench.action.closePanel');
  await clean();

  // 8. An environment's menu (right-click on it in the view): the runs.
  const at = await cdp.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const row = [...document.querySelectorAll('.monaco-list-row')].find((r) => r.textContent.trim().startsWith('test'));
      if (!row) return null;
      const b = row.getBoundingClientRect();
      return { x: b.left + 60, y: b.top + b.height / 2 };
    })()`,
  });
  const pos = at.result.value;
  if (!pos) throw new Error('no row of test in the view');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pos.x, y: pos.y, button: 'right', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pos.x, y: pos.y, button: 'right', clickCount: 1 });
  await shot('environment-menu', 1200, { width: 720, height: 440 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(500);

  // 9. Add resource: its questions as inputs, every default taken; the fifth (which apps use the new storage
  //    account: a multi-pick, the back arrow) is the shot.
  const mapFile = path.join(root, 'infra', 'infra.map.json');
  const before = fs.readFileSync(mapFile, 'utf8');
  let running = true;
  const run = api.runner.run('AddResource', { extra: ['-Kind', 'storageQueue'] }).finally(() => { running = false; });
  await sleep(6000);
  for (let k = 1; running; k++) {
    await cmd('workbench.action.acceptSelectedQuickOpenItem');
    if (k === 4) await shot('question', 2500);
    else await sleep(k < 4 ? 2500 : 250);
  }
  await run;
  fs.writeFileSync(mapFile, before);
  cdp.close();
};

// A project without LazyBicep: the view's offer, then the kit from the extension and the offer of New project.
async function plainSet() {
  const plain = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const api = await vscode.extensions.getExtension('netmedia.lazybicep').activate();
  await sleep(1500);
  await clean();
  await cmd('workbench.view.extension.lazybicep');
  await shot('add-kit', 1500, { width: 720, height: 300 });
  if (!(await api.kit.add(plain, false))) throw new Error('the kit did not go in (see the LazyBicep output)');
  await shot('kit-added', 2500);
  cdp.close();
}
