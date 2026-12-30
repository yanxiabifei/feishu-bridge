const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  trustKey, ensureTrusted, writeHookFile, prepareClaude, buildLaunch,
} = require('../src/agent/launcher');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'fb-lnch-'));
}

test('trustKey 把反斜杠统一成正斜杠', () => {
  assert.strictEqual(trustKey('D:\\work\\alpha'), 'D:/work/alpha');
});

test('ensureTrusted 首次写入 true，再次调用 false，其他项目与顶层字段不受影响', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.claude.json');
  fs.writeFileSync(file, JSON.stringify({
    projects: { 'D:/other': { hasTrustDialogAccepted: false, x: 1 } },
    numStartups: 7,
  }));
  assert.strictEqual(ensureTrusted({ claudeJsonPath: file, cwd: 'D:\\work\\alpha' }), true);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(doc.projects['D:/work/alpha'].hasTrustDialogAccepted, true);
  assert.strictEqual(doc.projects['D:/other'].hasTrustDialogAccepted, false);
  assert.strictEqual(doc.numStartups, 7);
  assert.strictEqual(ensureTrusted({ claudeJsonPath: file, cwd: 'D:/work/alpha' }), false);
});

test('ensureTrusted 在 .claude.json 不存在时创建最小结构', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.claude.json');
  assert.strictEqual(ensureTrusted({ claudeJsonPath: file, cwd: 'D:/a' }), true);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(doc.projects['D:/a'].hasTrustDialogAccepted, true);
});

test('ensureTrusted 遇到空文件不抛异常、返回 false 且不改写文件', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.claude.json');
  fs.writeFileSync(file, '');
  assert.strictEqual(ensureTrusted({ claudeJsonPath: file, cwd: 'D:/a' }), false);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '');
});

test('ensureTrusted 遇到 JSON null 不抛异常、返回 false 且不改写文件', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.claude.json');
  fs.writeFileSync(file, 'null');
  assert.strictEqual(ensureTrusted({ claudeJsonPath: file, cwd: 'D:/a' }), false);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'null');
});

test('ensureTrusted 遇到截断 JSON 不抛异常、返回 false 且原样保留', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.claude.json');
  const raw = '{"projects":';
  fs.writeFileSync(file, raw);
  assert.strictEqual(ensureTrusted({ claudeJsonPath: file, cwd: 'D:/a' }), false);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), raw);
});

test('ensureTrusted 在 projects 不是对象时返回 false 且不改写文件', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.claude.json');
  const raw = '{"projects":[]}';
  fs.writeFileSync(file, raw);
  assert.strictEqual(ensureTrusted({ claudeJsonPath: file, cwd: 'D:/a' }), false);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), raw);
});

test('writeHookFile 生成 Stop 命令并带上 --session', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = writeHookFile({
    hooksDir: dir,
    sessionId: 's1',
    hookScript: 'D:\\example\\bridge\\bin\\hook-stop.js',
  });
  assert.strictEqual(path.basename(file), 's1.hook.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const h = doc.hooks.Stop[0].hooks[0];
  assert.strictEqual(h.type, 'command');
  assert.ok(h.command.includes('hook-stop.js'));
  assert.ok(h.command.includes('--session s1'));
});

// Claude Code 跑 hook 的 shell 不固定（PowerShell / Git Bash 都见过），而两种 shell 对
// 开头带引号的绝对路径要求不同：PowerShell 必须用 `&` 调用符，bash 里 `&` 是后台运算符。
// 命令以小写命令名 `node` 打头就绕开了这个差异：bash、PowerShell 都能直接执行。
test('writeHookFile 的命令不依赖具体 shell：以 node 打头、脚本路径加双引号', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const doc = JSON.parse(fs.readFileSync(writeHookFile({
    hooksDir: dir,
    sessionId: 's1',
    hookScript: 'C:\\Program Files\\Some Dir\\hook-stop.js',
  }), 'utf8'));
  assert.strictEqual(
    doc.hooks.Stop[0].hooks[0].command,
    'node "C:\\Program Files\\Some Dir\\hook-stop.js" --session s1',
  );
  assert.ok(!doc.hooks.Stop[0].hooks[0].command.startsWith('&'));
});

test('prepareClaude：无 claudeSessionId 不带 --resume，有则带', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const config = { claudeExe: 'D:/Claude Code/claude.exe', claudeArgs: ['--permission-mode', 'bypassPermissions'] };
  const common = {
    config,
    hooksDir: path.join(dir, 'hooks'),
    hookScript: path.join(dir, 'hook-stop.js'),
    claudeJsonPath: path.join(dir, '.claude.json'),
  };

  const fresh = prepareClaude({
    session: { id: 's1', agent: 'claude', cwd: 'D:/w', claudeSessionId: null },
    ...common,
  });
  assert.strictEqual(fresh.file, config.claudeExe);
  assert.ok(fresh.args.includes('--settings'));
  assert.ok(!fresh.args.includes('--resume'));
  assert.deepStrictEqual(fresh.args.slice(-2), ['--permission-mode', 'bypassPermissions']);

  const resumed = prepareClaude({
    session: { id: 's2', agent: 'claude', cwd: 'D:/w', claudeSessionId: 'abc-123' },
    ...common,
  });
  assert.deepStrictEqual(resumed.args.slice(-2), ['--resume', 'abc-123']);
});

test('buildLaunch：codex 走 node + codex.js', () => {
  const config = {
    claudeExe: 'x',
    claudeArgs: [],
    codexEntry: 'C:/npm/codex.js',
    codexArgs: ['--dangerously-bypass-approvals-and-sandbox'],
  };
  const l = buildLaunch({ session: { agent: 'codex', cwd: 'D:/w' }, config });
  assert.strictEqual(l.file, process.execPath);
  assert.deepStrictEqual(l.args, ['C:/npm/codex.js', '-c', 'check_for_update_on_startup=false', '--dangerously-bypass-approvals-and-sandbox']);
  assert.strictEqual(l.cwd, 'D:/w');
});
