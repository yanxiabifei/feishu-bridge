// 环境自检：换一台同系统的电脑、照 README 做完之后，能不能得到一样的体验。
// 只做判断，不碰进程和文件系统；探测结果由 scripts/doctor.js 喂进来，测试直接造假数据。

const MIN_NODE_MAJOR = 22;

function parseNodeMajor(version) {
  const m = /^v?(\d+)\./.exec(String(version || '').trim());
  return m ? Number(m[1]) : 0;
}

function buildReport({
  nodeVersion = process.version,
  platform = process.platform,
  arch = process.arch,
  claude = null,
  codex = null,
  wt = null,
  electron = null,
  dist = null,
  credentials = null,
} = {}) {
  const checks = [];
  const add = (name, level, ok, detail, hint = '') => checks.push({ name, level, ok, detail, hint });
  const detailOf = (probe, fallback = '未检测') => (probe && probe.detail) || fallback;

  const major = parseNodeMajor(nodeVersion);
  add('Node.js', 'required', major >= MIN_NODE_MAJOR, `${nodeVersion}（${platform}/${arch}）`,
    `需要 Node.js ${MIN_NODE_MAJOR} 或更新：https://nodejs.org/`);
  add('Windows', 'required', platform === 'win32', platform,
    '本项目依赖 ConPTY / DPAPI / PowerShell，目前只支持 Windows 10/11');

  add('Claude Code 或 Codex', 'required', !!(claude?.ok || codex?.ok),
    '至少需要一种可用的命令行工具', '安装 Claude Code，或安装 Codex CLI 并运行 codex login');
  add('Claude Code CLI（可选）', 'optional', !!claude?.ok, detailOf(claude),
    '只用 Codex 时，请在新群第一条任务前加「Codex：」，或从控制台新建 Codex 会话');
  add('Codex CLI（可选）', 'optional', !!(codex && codex.ok), detailOf(codex),
    (codex && codex.hint) || '只有 Codex 会话需要：npm install -g @openai/codex');
  add('Windows Terminal（可选）', 'optional', !!(wt && wt.ok), detailOf(wt),
    '手机建群要自动弹标签页才需要：winget install Microsoft.WindowsTerminal ；没装也能用 fb attach 手动接');
  add('Electron 二进制（可选）', 'optional', !!(electron && electron.ok), detailOf(electron),
    '控制台（npm run window）、桌面快捷方式和打包（npm run pack）需要它：设 ELECTRON_MIRROR 后重跑 npm run postinstall');
  add('打包版 dist（可选）', 'optional', !!(dist && dist.ok), detailOf(dist),
    '免安装 exe 和桌面快捷方式指向它：npm run pack');
  add('飞书凭据', 'required', !!(credentials && credentials.ok), detailOf(credentials),
    '跑 npm run setup：填 App ID / App Secret，再按提示去飞书后台配权限和事件');

  const missing = checks.filter((c) => c.level === 'required' && !c.ok).map((c) => c.name);
  const optionalMissing = checks.filter((c) => c.level === 'optional' && !c.ok).map((c) => c.name);
  return { ok: missing.length === 0, checks, missing, optionalMissing };
}

module.exports = { MIN_NODE_MAJOR, parseNodeMajor, buildReport };
