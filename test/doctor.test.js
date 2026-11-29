const test = require('node:test');
const assert = require('node:assert/strict');
const { parseNodeMajor, buildReport } = require('../src/doctor');

const OK = { ok: true, detail: 'ok' };
const MISSING = { ok: false, detail: 'missing' };

function full(overrides = {}) {
  return {
    nodeVersion: 'v24.17.0',
    platform: 'win32',
    arch: 'x64',
    claude: OK,
    codex: OK,
    wt: OK,
    electron: OK,
    dist: OK,
    credentials: OK,
    ...overrides,
  };
}

test('parseNodeMajor 认 v22.1.0 和裸数字，坏输入返回 0', () => {
  assert.equal(parseNodeMajor('v24.17.0'), 24);
  assert.equal(parseNodeMajor('22.0.0'), 22);
  assert.equal(parseNodeMajor(''), 0);
  assert.equal(parseNodeMajor('abc'), 0);
});

test('Node 低于 22 时必需项失败', () => {
  const report = buildReport(full({ nodeVersion: 'v20.11.0' }));
  assert.equal(report.ok, false);
  assert.deepEqual(report.missing, ['Node.js']);
  assert.match(report.checks[0].detail, /v20\.11\.0/);
});

test('非 Windows 平台必需项失败', () => {
  const report = buildReport(full({ platform: 'linux' }));
  assert.equal(report.ok, false);
  assert.deepEqual(report.missing, ['Windows']);
});

test('全部就绪时通过，且没有可选项缺失', () => {
  const report = buildReport(full());
  assert.equal(report.ok, true);
  assert.deepEqual(report.missing, []);
  assert.deepEqual(report.optionalMissing, []);
});

test('缺 claude 或凭据时必需项失败', () => {
  const noClaude = buildReport(full({ claude: MISSING }));
  assert.equal(noClaude.ok, false);
  assert.deepEqual(noClaude.missing, ['Claude Code CLI']);

  const noCredentials = buildReport(full({ credentials: MISSING }));
  assert.equal(noCredentials.ok, false);
  assert.deepEqual(noCredentials.missing, ['飞书凭据']);
});

test('只缺可选项时仍然通过，并列出缺了谁', () => {
  const report = buildReport(full({
    codex: MISSING, wt: MISSING, electron: MISSING, dist: MISSING,
  }));
  assert.equal(report.ok, true);
  assert.deepEqual(report.optionalMissing, [
    'Codex CLI（可选）', 'Windows Terminal（可选）', 'Electron 二进制（可选）', '打包版 dist（可选）',
  ]);
});

test('每项缺失都带 hint，方便照抄命令', () => {
  const report = buildReport(full({
    claude: MISSING, codex: MISSING, wt: MISSING, electron: MISSING, dist: MISSING, credentials: MISSING,
  }));
  for (const item of report.checks) {
    if (!item.ok) assert.ok(item.hint.length > 0, `${item.name} 缺少 hint`);
  }
});
