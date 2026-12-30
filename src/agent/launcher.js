const fs = require('node:fs');
const path = require('node:path');

function trustKey(cwd) {
  return cwd.replace(/\\/g, '/');
}

function isPlainObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// 返回 true 表示本次写入了信任标记（供日志用）
function ensureTrusted({ claudeJsonPath, cwd }) {
  let doc = {};
  if (fs.existsSync(claudeJsonPath)) {
    try {
      doc = JSON.parse(fs.readFileSync(claudeJsonPath, 'utf8'));
    } catch {
      return false;
    }
    if (!isPlainObject(doc)) return false;
  }
  if (doc.projects === undefined) {
    doc.projects = {};
  } else if (!isPlainObject(doc.projects)) {
    return false;
  }
  const key = trustKey(cwd);
  const cur = doc.projects[key] || {};
  if (cur.hasTrustDialogAccepted === true) return false;
  doc.projects[key] = { ...cur, hasTrustDialogAccepted: true };
  const tmp = `${claudeJsonPath}.fb-tmp`;
  fs.writeFileSync(tmp, JSON.stringify(doc));
  fs.renameSync(tmp, claudeJsonPath);
  return true;
}

// Claude Code 用哪个 shell 跑 hook 不固定：同一台机器上，旧的 Claude Code 用 PowerShell、
// 新版用 Git Bash。按 SHELL/MSYSTEM 猜不可靠——daemon 从 Windows 侧启动时没有这些变量，
// 猜出来的是 PowerShell，而实际执行的是 bash，`& "x.exe"` 直接语法错误。
// 不猜：命令以小写 `node` 打头，三种 shell 里都不用特殊引用（PowerShell 只对开头带引号的
// 路径要求 `&` 调用符）。node 的可执行目录由 childEnv 预置进子进程 PATH。
function writeHookFile({ hooksDir, sessionId, hookScript }) {
  fs.mkdirSync(hooksDir, { recursive: true });
  const file = path.join(hooksDir, `${sessionId}.hook.json`);
  const command = `node "${hookScript}" --session ${sessionId}`;
  const doc = { hooks: { Stop: [{ hooks: [{ type: 'command', command, timeout: 10 }] }] } };
  fs.writeFileSync(file, JSON.stringify(doc, null, 2));
  return file;
}

function prepareClaude({ session, config, hooksDir, hookScript, claudeJsonPath }) {
  ensureTrusted({ claudeJsonPath, cwd: session.cwd });
  const hookFile = writeHookFile({ hooksDir, sessionId: session.id, hookScript });
  const args = ['--settings', hookFile, ...config.claudeArgs];
  if (session.claudeSessionId) args.push('--resume', session.claudeSessionId);
  return { file: config.claudeExe, args, cwd: session.cwd };
}

function buildLaunch(opts) {
  if (opts.session.agent === 'codex') {
    const args = [opts.config.codexEntry, '-c', 'check_for_update_on_startup=false', ...opts.config.codexArgs];
    if (opts.session.codexThreadId) {
      if (!require('../session/codexDesktop').UUID.test(opts.session.codexThreadId)) throw Error('无效的 Codex 会话编号');
      args.push('resume', opts.session.codexThreadId);
    }
    return {
      file: process.execPath,
      args,
      cwd: opts.session.cwd,
    };
  }
  return prepareClaude(opts);
}

module.exports = {
  trustKey, ensureTrusted, writeHookFile, prepareClaude, buildLaunch,
};
