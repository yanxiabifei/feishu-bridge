const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { locateRoot, resolveNodeExe, createTerminalBridge, reasonText } = require('../app/lib/terminal');

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-term-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// 造一个「仓库」：state/ 和 bin/fb.js 都在
function fakeRepo(t) {
  const root = tmpDir(t);
  fs.mkdirSync(path.join(root, 'state'));
  fs.mkdirSync(path.join(root, 'bin'));
  fs.writeFileSync(path.join(root, 'bin', 'fb.js'), '// stub');
  return root;
}

function quietLog() {
  return { info() {}, warn() {} };
}

test('terminal：state 的上一级就是仓库根；没有 bin/fb.js 时返回 null', (t) => {
  const root = fakeRepo(t);
  assert.strictEqual(locateRoot({ stateDir: path.join(root, 'state') }), root);

  const bare = tmpDir(t);
  fs.mkdirSync(path.join(bare, 'state'));
  assert.strictEqual(locateRoot({ stateDir: path.join(bare, 'state') }), null);
  assert.strictEqual(locateRoot({}), null);
});

test('terminal：node.exe 从 PATH 找；Electron 自己的 execPath 不算', (t) => {
  const dir = tmpDir(t);
  fs.writeFileSync(path.join(dir, 'node.exe'), '');
  assert.strictEqual(
    resolveNodeExe({ env: { PATH: dir } }),
    path.join(dir, 'node.exe'),
  );
  assert.strictEqual(resolveNodeExe({ env: { PATH: tmpDir(t) } }), null);
});

test('terminal：缺 wt / 缺 node / 缺 fb.js 各自给出不同的原因', (t) => {
  const root = fakeRepo(t);
  const bareEnv = { PATH: '' };

  const noEntry = createTerminalBridge({ stateDir: path.join(tmpDir(t), 'state'), env: bareEnv, log: quietLog() });
  assert.deepStrictEqual(noEntry.probe(), { ok: false, reason: 'no_entry' });

  const noNode = createTerminalBridge({ stateDir: path.join(root, 'state'), env: bareEnv, log: quietLog() });
  assert.deepStrictEqual(noNode.probe(), { ok: false, reason: 'no_node' });

  const nodeDir = tmpDir(t);
  fs.writeFileSync(path.join(nodeDir, 'node.exe'), '');
  const noWt = createTerminalBridge({
    stateDir: path.join(root, 'state'), env: { PATH: nodeDir }, config: {}, log: quietLog(),
  });
  assert.deepStrictEqual(noWt.probe(), { ok: false, reason: 'no_exe' });

  for (const reason of ['no_entry', 'no_node', 'no_exe']) {
    assert.match(reasonText(reason), /终端|node|fb\.js/);
  }
});

test('terminal：open 调起 wt -w 0 new-tab ... fb.js attach <id>，显式点击忽略 terminalAutoOpen', (t) => {
  const root = fakeRepo(t);
  const bin = tmpDir(t);
  const nodeExe = path.join(bin, 'node.exe');
  fs.writeFileSync(nodeExe, '');
  const wt = path.join(bin, 'wt.exe');
  fs.writeFileSync(wt, '');

  const calls = [];
  const spawn = (cmd, args) => {
    calls.push({ cmd, args });
    return { on() {}, unref() {} };
  };
  const bridge = createTerminalBridge({
    stateDir: path.join(root, 'state'),
    config: { terminalExe: wt, terminalAutoOpen: false },
    env: { PATH: bin },
    log: quietLog(),
    spawn,
  });

  assert.deepStrictEqual(bridge.probe(), { ok: true, reason: 'ok' });
  const res = bridge.open({ id: 's1', cwd: 'D:/work', alias: '卡牌' });
  assert.deepStrictEqual(res, { opened: true, reason: 'spawned' });

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].cmd, wt);
  assert.deepStrictEqual(calls[0].args, [
    '-w', '0', 'new-tab', '--title', 'feishu · 卡牌',
    '-d', 'D:/work', '--', nodeExe, path.join(root, 'bin', 'fb.js'), 'attach', 's1',
  ]);
});

test('terminal：没有会话 id 时不 spawn', (t) => {
  const root = fakeRepo(t);
  const bin = tmpDir(t);
  fs.writeFileSync(path.join(bin, 'node.exe'), '');
  const wt = path.join(bin, 'wt.exe');
  fs.writeFileSync(wt, '');

  let spawned = 0;
  const bridge = createTerminalBridge({
    stateDir: path.join(root, 'state'),
    config: { terminalExe: wt },
    env: { PATH: bin },
    log: quietLog(),
    spawn: () => { spawned += 1; return { on() {}, unref() {} }; },
  });
  assert.deepStrictEqual(bridge.open({}), { opened: false, reason: 'no_session' });
  assert.strictEqual(spawned, 0);
});
