// 手机建群时在电脑上开一个 Windows Terminal 标签页，跑 fb attach <id>。
// 这不是「桌面窗口」的替代品：窗口是 Electron 的图形界面，这里要的是「看起来就是一个终端」。
// 结构照抄 src/windowLaunch.js：注入 spawn / existsSync / env，所有判断都是纯函数，便于单测。
const fs = require('node:fs');
const path = require('node:path');
const { spawn: realSpawn } = require('node:child_process');

const ENTRY_REL = path.join('bin', 'fb.js');

// 提权（High 完整性级别）的进程 stat WindowsApps 下的 App Execution Alias 会 EACCES，
// 但 lstat 读得到那条 reparse point。守护进程现在是管理员权限，所以不能只用 existsSync。
function pathPresent(p, { existsSync = fs.existsSync, lstatSync = fs.lstatSync } = {}) {
  if (existsSync(p)) return true;
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function findOnPath(name, { env = process.env, existsSync = fs.existsSync, lstatSync = fs.lstatSync } = {}) {
  // Windows 上环境变量名大小写不敏感，Node 里两种写法都可能拿到同一个值
  const raw = typeof env.PATH === 'string' ? env.PATH : (typeof env.Path === 'string' ? env.Path : '');
  if (!raw) return null;
  for (const dir of raw.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    if (pathPresent(candidate, { existsSync, lstatSync })) return candidate;
  }
  return null;
}

// wt.exe 的三级回退：显式配置 > Store 的应用执行别名目录 > PATH。
// 显式配了但不存在就返回 null——写死了一个坏路径还去猜，只会让人以为配置没生效。
function resolveTerminalCommand({
  config = {}, env = process.env, existsSync = fs.existsSync, lstatSync = fs.lstatSync,
} = {}) {
  const exe = typeof config.terminalExe === 'string' ? config.terminalExe.trim() : '';
  if (exe) return pathPresent(exe, { existsSync, lstatSync }) ? exe : null;
  const alias = env.LOCALAPPDATA
    ? path.join(env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'wt.exe')
    : '';
  if (alias && pathPresent(alias, { existsSync, lstatSync })) return alias;
  return findOnPath('wt.exe', { env, existsSync, lstatSync });
}

function tabTitle(record = {}) {
  const label = record.alias || (record.cwd ? path.basename(record.cwd) : '') || '会话';
  return `feishu · ${label}`;
}

// `--` 之后全部按命令行传，避免 wt 把 node 的参数当自己的开关。
function buildWtArgs({ sessionId, record = {}, nodeExe, entryPath }) {
  const args = ['-w', '0', 'new-tab', '--title', tabTitle(record)];
  if (record.cwd) args.push('-d', record.cwd);
  args.push('--', nodeExe, entryPath, 'attach', String(sessionId));
  return args;
}

function createTerminalLauncher({
  config = {},
  root,
  log,
  spawn = realSpawn,
  existsSync = fs.existsSync,
  lstatSync = fs.lstatSync,
  env = process.env,
  nodeExe = process.execPath,
  entryPath,
} = {}) {
  const entry = entryPath || (root ? path.join(root, ENTRY_REL) : '');

  function open(record) {
    const sessionId = record && record.id;
    if (!sessionId) return { opened: false, reason: 'no_session' };
    if (config.terminalAutoOpen === false) {
      log.info('terminal.open_skipped', { sessionId, reason: 'disabled' });
      return { opened: false, reason: 'disabled' };
    }
    // 打包版里 bin/fb.js 在 asar 内，node 起不来；与其弹一个黑窗口报错，不如不弹
    if (!entry || !existsSync(entry)) {
      log.warn('terminal.open_skipped', {
        sessionId,
        reason: 'no_entry',
        hint: 'bin/fb.js 不存在（打包版暂不支持终端标签页），改用桌面窗口或把 terminalAutoOpen 设为 false',
      });
      return { opened: false, reason: 'no_entry' };
    }
    const wt = resolveTerminalCommand({ config, env, existsSync, lstatSync });
    if (!wt) {
      log.warn('terminal.open_skipped', {
        sessionId,
        reason: 'no_exe',
        hint: '没找到 wt.exe：装 Windows Terminal，或在 state/config.json 里写 terminalExe',
      });
      return { opened: false, reason: 'no_exe' };
    }

    const args = buildWtArgs({ sessionId, record, nodeExe, entryPath: entry });
    try {
      const child = spawn(wt, args, { detached: true, stdio: 'ignore' });
      if (child && typeof child.on === 'function') {
        child.on('error', (err) => {
          log.warn('terminal.open_failed', { sessionId, error: String((err && err.message) || err) });
        });
        if (typeof child.unref === 'function') child.unref();
      }
      log.info('terminal.opened', { sessionId, command: wt });
      return { opened: true, reason: 'spawned' };
    } catch (err) {
      log.warn('terminal.open_failed', { sessionId, error: String((err && err.message) || err) });
      return { opened: false, reason: 'error' };
    }
  }

  return { open, resolve: () => resolveTerminalCommand({ config, env, existsSync, lstatSync }) };
}

module.exports = { ENTRY_REL, findOnPath, resolveTerminalCommand, tabTitle, buildWtArgs, createTerminalLauncher };
