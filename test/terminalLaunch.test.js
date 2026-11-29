const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const {
  ENTRY_REL,
  findOnPath,
  resolveTerminalCommand,
  tabTitle,
  buildWtArgs,
  createTerminalLauncher,
} = require('../src/terminalLaunch');

function fakeLog() {
  return {
    infos: [], warns: [],
    info(m, d) { this.infos.push([m, d]); },
    warn(m, d) { this.warns.push([m, d]); },
  };
}

test('findOnPath：按 PATH 顺序取第一个存在的，找不到返回 null', () => {
  const env = { PATH: ['C:\\a', 'C:\\b', 'C:\\c'].join(path.delimiter) };
  const exists = (p) => p === path.join('C:\\b', 'wt.exe');

  assert.strictEqual(findOnPath('wt.exe', { env, existsSync: exists }), path.join('C:\\b', 'wt.exe'));
  assert.strictEqual(findOnPath('wt.exe', { env, existsSync: () => false }), null);
  assert.strictEqual(findOnPath('wt.exe', { env: {}, existsSync: () => true }), null);
});

test('resolveTerminalCommand：显式配的路径优先', () => {
  const exe = 'D:\\Tools\\wt.exe';
  const got = resolveTerminalCommand({
    config: { terminalExe: exe },
    env: { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
    existsSync: () => true,
  });
  assert.strictEqual(got, exe);
});

test('resolveTerminalCommand：配了坏路径就返回 null，不偷偷换成别的', () => {
  const got = resolveTerminalCommand({
    config: { terminalExe: 'D:\\nope\\wt.exe' },
    env: { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
    existsSync: (p) => p !== 'D:\\nope\\wt.exe',
  });
  assert.strictEqual(got, null);
});

test('resolveTerminalCommand：没配时先找 Store 别名目录，再找 PATH', () => {
  const local = 'C:\\Users\\me\\AppData\\Local';
  const alias = path.join(local, 'Microsoft', 'WindowsApps', 'wt.exe');

  assert.strictEqual(
    resolveTerminalCommand({ config: {}, env: { LOCALAPPDATA: local, PATH: '' }, existsSync: (p) => p === alias }),
    alias,
  );

  const onPath = 'C:\\Windows\\wt.exe';
  assert.strictEqual(
    resolveTerminalCommand({
      config: {},
      env: { PATH: 'C:\\Windows', LOCALAPPDATA: local },
      existsSync: (p) => p === onPath,
    }),
    onPath,
  );

  assert.strictEqual(
    resolveTerminalCommand({ config: {}, env: { PATH: '' }, existsSync: () => false }),
    null,
  );
});

test('resolveTerminalCommand：管理员进程 stat 别名被拒（EACCES）时按 lstat 认', () => {
  // 实测：High 完整性级别的进程对 WindowsApps 下的 App Execution Alias
  // fs.existsSync/stat 返回 EACCES，但 lstat 能读——提权后的 daemon 就卡在这一步。
  const local = 'C:\\Users\\me\\AppData\\Local';
  const alias = path.join(local, 'Microsoft', 'WindowsApps', 'wt.exe');
  const enoent = () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); };

  assert.strictEqual(
    resolveTerminalCommand({
      config: {},
      env: { LOCALAPPDATA: local, PATH: '' },
      existsSync: () => false,
      lstatSync: (p) => { if (p === alias) return {}; throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); },
    }),
    alias,
  );

  assert.strictEqual(
    resolveTerminalCommand({
      config: {},
      env: { LOCALAPPDATA: local, PATH: '' },
      existsSync: () => false,
      lstatSync: enoent,
    }),
    null,
  );
});

test('tabTitle：别名 > 目录名 > 默认，统一带 feishu 前缀', () => {
  assert.strictEqual(tabTitle({ alias: '卡牌' }), 'feishu · 卡牌');
  assert.strictEqual(tabTitle({ cwd: 'D:\\★CardGame\\demo44' }), 'feishu · demo44');
  assert.strictEqual(tabTitle({}), 'feishu · 会话');
  assert.strictEqual(tabTitle(), 'feishu · 会话');
});

test('buildWtArgs：新标签页 + 工作目录 + fb attach', () => {
  const args = buildWtArgs({
    sessionId: 'smx_1',
    record: { alias: '卡牌', cwd: 'D:\\card' },
    nodeExe: 'C:\\nodejs\\node.exe',
    entryPath: 'C:\\app\\bin\\fb.js',
  });

  assert.deepStrictEqual(args, [
    '-w', '0', 'new-tab', '--title', 'feishu · 卡牌',
    '-d', 'D:\\card',
    '--', 'C:\\nodejs\\node.exe', 'C:\\app\\bin\\fb.js', 'attach', 'smx_1',
  ]);
});

test('buildWtArgs：没有 cwd 就不带 -d', () => {
  const args = buildWtArgs({
    sessionId: 's_2', record: {}, nodeExe: 'node.exe', entryPath: 'C:\\fb.js',
  });
  assert.ok(!args.includes('-d'));
  assert.deepStrictEqual(args.slice(-3), ['C:\\fb.js', 'attach', 's_2']);
});

test('launcher.open：正常路径 spawn wt，detached 且 unref', () => {
  const spawned = [];
  const log = fakeLog();
  const launcher = createTerminalLauncher({
    config: { terminalExe: 'C:\\wt.exe' },
    root: 'C:\\app',
    log,
    nodeExe: 'C:\\node.exe',
    existsSync: () => true,
    spawn: (file, args, opts) => { spawned.push([file, args, opts]); return { on() {}, unref() {} }; },
  });

  const ret = launcher.open({ id: 's_1', alias: '卡牌', cwd: 'D:\\card' });

  assert.deepStrictEqual(ret, { opened: true, reason: 'spawned' });
  assert.strictEqual(spawned.length, 1);
  assert.strictEqual(spawned[0][0], 'C:\\wt.exe');
  assert.deepStrictEqual(spawned[0][2], { detached: true, stdio: 'ignore' });
  assert.ok(spawned[0][1].includes('attach'));
  assert.ok(spawned[0][1].includes('s_1'));
  assert.ok(log.infos.some(([m]) => m === 'terminal.opened'));
});

test('launcher.open：没有会话 id 直接跳过', () => {
  const log = fakeLog();
  const launcher = createTerminalLauncher({
    config: { terminalExe: 'C:\\wt.exe' }, root: 'C:\\app', log, existsSync: () => true,
    spawn: () => { throw new Error('不该 spawn'); },
  });

  assert.deepStrictEqual(launcher.open({}), { opened: false, reason: 'no_session' });
});

test('launcher.open：terminalAutoOpen=false 不弹', () => {
  const log = fakeLog();
  const launcher = createTerminalLauncher({
    config: { terminalAutoOpen: false, terminalExe: 'C:\\wt.exe' },
    root: 'C:\\app', log, existsSync: () => true,
    spawn: () => { throw new Error('不该 spawn'); },
  });

  assert.deepStrictEqual(launcher.open({ id: 's_1' }), { opened: false, reason: 'disabled' });
});

test('launcher.open：打包版没有 bin/fb.js 时跳过，不 spawn 一个必死的进程', () => {
  const log = fakeLog();
  const launcher = createTerminalLauncher({
    config: { terminalExe: 'C:\\wt.exe' }, root: 'C:\\app', log,
    existsSync: (p) => p !== path.join('C:\\app', ENTRY_REL),
    spawn: () => { throw new Error('不该 spawn'); },
  });

  const ret = launcher.open({ id: 's_1' });
  assert.strictEqual(ret.reason, 'no_entry');
  assert.ok(log.warns.some(([m]) => m === 'terminal.open_skipped'));
});

test('launcher.open：找不到 wt.exe 时返回 no_exe，交给窗口兜底', () => {
  const log = fakeLog();
  const launcher = createTerminalLauncher({
    config: {}, env: { PATH: '' }, root: 'C:\\app', log, existsSync: () => true,
    spawn: () => { throw new Error('不该 spawn'); },
  });

  assert.deepStrictEqual(launcher.open({ id: 's_1' }), { opened: false, reason: 'no_exe' });
});

test('launcher.open：spawn 同步抛错记 warn，不把异常甩给 daemon', () => {
  const log = fakeLog();
  const launcher = createTerminalLauncher({
    config: { terminalExe: 'C:\\wt.exe' }, root: 'C:\\app', log, existsSync: () => true,
    spawn: () => { throw new Error('spawn EACCES'); },
  });

  assert.deepStrictEqual(launcher.open({ id: 's_1' }), { opened: false, reason: 'error' });
  assert.ok(log.warns.some(([m]) => m === 'terminal.open_failed'));
});

test('launcher.open：子进程异步 error 也只记 warn', () => {
  const log = fakeLog();
  let onErr = null;
  const launcher = createTerminalLauncher({
    config: { terminalExe: 'C:\\wt.exe' }, root: 'C:\\app', log, existsSync: () => true,
    spawn: () => ({ on: (ev, fn) => { if (ev === 'error') onErr = fn; }, unref() {} }),
  });

  launcher.open({ id: 's_1' });
  assert.strictEqual(typeof onErr, 'function');
  onErr(new Error('EPERM'));
  assert.ok(log.warns.some(([m, d]) => m === 'terminal.open_failed' && /EPERM/.test(d.error)));
});
