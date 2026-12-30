// npm run doctor：把「换台电脑能不能跑」变成一条条能看懂的检查。
// 必需项缺失退出码 1；可选项（单个 CLI / Windows Terminal / Electron / 打包版）只提示，不拦人。

const fs = require('node:fs');
const path = require('node:path');
const paths = require('../src/paths');
const { loadConfig } = require('../src/config');
const { createSecretStore } = require('../src/secrets');
const { findOnPath, resolveTerminalCommand } = require('../src/terminalLaunch');
const { buildReport } = require('../src/doctor');

function looksLikePath(value) {
  return /[\\/]/.test(value) || /\.exe$/i.test(value);
}

// 配置里的 claudeExe 可能是裸命令（claude）或完整路径（D:/Claude Code/claude.exe）；
// 裸命令在 Windows 上多半是 .cmd 垫片，所以三种名字都试一遍。
function probeCommand(name) {
  const value = typeof name === 'string' ? name.trim() : '';
  if (!value) return { ok: false, detail: '未配置' };
  if (looksLikePath(value)) {
    return fs.existsSync(value)
      ? { ok: true, detail: value }
      : { ok: false, detail: `找不到 ${value}` };
  }
  for (const candidate of [value, `${value}.exe`, `${value}.cmd`]) {
    const hit = findOnPath(candidate);
    if (hit) return { ok: true, detail: hit };
  }
  return { ok: false, detail: `PATH 里找不到 ${value}` };
}

// 与桥接启动使用同一入口。只看退出码，避免把账号信息打印到诊断日志。
function probeCodex(entry, run = require('node:child_process').spawnSync) {
  const cli = probeCommand(entry);
  if (!cli.ok) return cli;
  const result = run(process.execPath, [entry, 'login', 'status'], {
    timeout: 5000, windowsHide: true, stdio: 'ignore',
  });
  if (result.status === 0) return { ok: true, detail: cli.detail + '（已登录）' };
  return {
    ok: false,
    detail: result.error ? '登录检查失败或超时' : '未能确认登录状态',
    hint: '运行 codex login status 检查，未登录时运行 codex login',
  };
}

function probeFile(file, missingDetail) {
  return fs.existsSync(file) ? { ok: true, detail: file } : { ok: false, detail: missingDetail };
}

function probeElectron() {
  const exe = path.join(paths.ROOT, 'node_modules', 'electron', 'dist',
    process.platform === 'win32' ? 'electron.exe' : 'electron');
  if (fs.existsSync(exe)) return { ok: true, detail: exe };
  return { ok: false, detail: 'node_modules/electron/dist 里没有二进制' };
}

function probeDist() {
  const exe = path.join(paths.ROOT, 'dist', 'feishu-bridge-win32-x64', 'feishu-bridge.exe');
  return probeFile(exe, '还没打包');
}

function probeCredentials() {
  let config;
  try {
    config = loadConfig(paths.CONFIG);
  } catch (err) {
    return { ok: false, detail: String((err && err.message) || err) };
  }
  if (config.appId && !config.ownerOpenId) return { ok: false, detail: '尚未绑定飞书用户' };
  if (!config.appId) return { ok: false, detail: 'state/config.json 里没有 appId' };
  try {
    const secret = createSecretStore({ file: paths.SECRET }).load();
    if (!secret) return { ok: false, detail: '没有 state/secret.bin' };
  } catch (err) {
    return { ok: false, detail: String((err && err.message) || err) };
  }
  return { ok: true, detail: '已绑定用户，凭据可解密' };
}

function main() {
  let config = {};
  try {
    config = loadConfig(paths.CONFIG);
  } catch {
    // 配置坏了也让后面每一项照常报告，最后由「飞书凭据」一项给出明确错误
  }

  const report = buildReport({
    claude: probeCommand(config.claudeExe),
    codex: probeCodex(config.codexEntry),
    wt: (() => {
      const exe = resolveTerminalCommand({ config });
      return exe ? { ok: true, detail: exe } : { ok: false, detail: '没装 Windows Terminal' };
    })(),
    electron: probeElectron(),
    dist: probeDist(),
    credentials: probeCredentials(),
  });

  for (const item of report.checks) {
    const icon = item.ok ? '✅' : (item.level === 'required' ? '❌' : '⚠️');
    console.log(`${icon} ${item.name} — ${item.detail}`);
    if (!item.ok && item.hint) console.log(`   ${item.hint}`);
  }

  if (report.ok) {
    const tail = report.optionalMissing.length
      ? `；${report.optionalMissing.join('、')} 缺失，只是对应功能用不了（见上面 ⚠️）`
      : '，可选项也齐了';
    console.log(`\n必需项全部就绪${tail}。`);
    return;
  }
  console.log(`\n缺必需项：${report.missing.join('、')}。照上面 ❌ 后面的提示装好再跑一次 npm run doctor。`);
  process.exitCode = 1;
}

if (require.main === module) main();
module.exports = { probeCodex };
