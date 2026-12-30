// 控制台里点会话行、或新建完会话后，在 Windows Terminal 里跑 `fb attach <id>`。
// 打包版从 dist/ 起，app.asar 里的 bin/fb.js 不能当 node 脚本跑，所以要向上找到真实仓库根。
// 判断逻辑全部注入，方便单测；真正开窗口复用 src/terminalLaunch.js。
const fs = require('node:fs');
const path = require('node:path');
const { spawn: realSpawn } = require('node:child_process');
const {
  createTerminalLauncher, findOnPath, resolveTerminalCommand,
} = require('../../src/terminalLaunch');

// state/ 的上一级就是仓库根（daemon 和窗口共用同一个 state）
function locateRoot({ stateDir, existsSync = fs.existsSync } = {}) {
  if (!stateDir) return null;
  const root = path.dirname(stateDir);
  return existsSync(path.join(root, 'bin', 'fb.js')) ? root : null;
}

// Electron 的 process.execPath 是 feishu-bridge.exe，不能冒充 node.exe。
// 控制台和 daemon 的 PATH 一样，node 装在哪都能找到。
function resolveNodeExe({ env = process.env, existsSync = fs.existsSync, lstatSync = fs.lstatSync } = {}) {
  return findOnPath('node.exe', { env, existsSync, lstatSync });
}

const REASON_TEXT = {
  no_entry: '找不到 bin/fb.js（多半是从 asar 里启动的）。请从源码目录运行控制台，或先 npm run pack。',
  no_node: 'PATH 里找不到 node.exe。装 Node.js 或把它的目录加进 PATH。',
  no_exe: '没找到终端程序 Windows Terminal。装一个，或在 state/config.json 里写 terminalExe。',
  no_session: '会话记录不完整，无法打开终端。',
  disabled: 'terminalAutoOpen 已关闭，不会自动开终端。',
  error: '打开终端失败，详情见控制台日志。',
};

function reasonText(reason) {
  return REASON_TEXT[reason] || '';
}

function createTerminalBridge({
  config = {},
  stateDir,
  log = console,
  spawn = realSpawn,
  env = process.env,
  existsSync = fs.existsSync,
  lstatSync = fs.lstatSync,
} = {}) {
  const root = locateRoot({ stateDir, existsSync });

  // 只查「开得出来吗」，不 spawn。新建会话前先问一次，开不出终端就别建房，
  // 免得又造出一个只在手机里存在的会话。
  function probe() {
    if (!root) return { ok: false, reason: 'no_entry' };
    if (!resolveNodeExe({ env, existsSync, lstatSync })) return { ok: false, reason: 'no_node' };
    if (!resolveTerminalCommand({ config, env, existsSync, lstatSync })) return { ok: false, reason: 'no_exe' };
    return { ok: true, reason: 'ok' };
  }

  function open(record) {
    const pre = probe();
    if (!pre.ok) return { opened: false, reason: pre.reason };
    // 用户亲手点的，不受 terminalAutoOpen 限制——那个开关只管手机建群时要不要自动弹
    const launcher = createTerminalLauncher({
      config: { ...config, terminalAutoOpen: true },
      root,
      log,
      spawn,
      existsSync,
      lstatSync,
      env,
      nodeExe: resolveNodeExe({ env, existsSync, lstatSync }),
    });
    return launcher.open(record);
  }

  return { probe, open, root };
}

module.exports = {
  locateRoot, resolveNodeExe, createTerminalBridge, reasonText,
};
