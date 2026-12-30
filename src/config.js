const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEFAULTS = {
  appId: '',
  ownerOpenId: '',
  ownerChatId: '',
  defaultAgent: 'claude',
  autoDisband: false,
  claudeExe: 'claude',
  claudeArgs: ['--permission-mode', 'bypassPermissions'],
  codexEntry: path.join(
    os.homedir(),
    'AppData', 'Roaming', 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js',
  ),
  codexArgs: ['--dangerously-bypass-approvals-and-sandbox'],
  defaultCwd: path.join(os.homedir(), 'feishu-workspace'),
  queueLimit: 20,
  intakeEnabled: true,
  intakeProvider: 'cli', // 仅显式配置 deepseek 时调用官方 API
  codexIntakeEnabled: true,
  intakeTimeoutMs: 20000,
  inFlightTimeoutMs: 900000,
  sweepIntervalMs: 30000,
  sweepDegradedIntervalMs: 5000,
  ipcPort: 47831,
  // 桌面窗口：打包版首次运行时自己写进来（process.execPath），开发模式留空走 node_modules/electron
  windowExe: '',
  // 已退役：旧版窗口兜底开关，守护进程不再读取，留着只为兼容旧配置文件
  windowAutoLaunch: true,
  // 手机建群时在电脑上开一个 Windows Terminal 标签页（跑 fb attach）。
  // 关掉就什么界面都不弹，需要时自己 fb attach。
  terminalAutoOpen: true,
  // wt.exe 的路径；留空按「Store 别名目录 > PATH」自动找
  terminalExe: '',
  // fb attach 回放的历史行数（0 = 只要当前视口）；上限 5000
  attachScrollback: 1000,
};

function loadConfig(file) {
  let raw = {};
  if (fs.existsSync(file)) {
    let text = fs.readFileSync(file, 'utf8');
    // 记事本另存为 UTF-8 会带 BOM，JSON.parse 直接报 Unexpected token
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    try {
      raw = JSON.parse(text);
    } catch (err) {
      throw new Error(
        `配置文件格式错误：${file}（${String((err && err.message) || err)}），`
        + '请修正该文件或删除后重新运行 npm run setup',
      );
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`配置文件内容不是 JSON 对象：${file}，请修正或删除后重新运行 npm run setup`);
    }
  }
  return { ...structuredClone(DEFAULTS), ...raw };
}

function saveConfig(file, config) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
  fs.renameSync(tmp, file);
}

module.exports = { loadConfig, saveConfig, DEFAULTS };
