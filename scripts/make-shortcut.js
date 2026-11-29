#!/usr/bin/env node
// 在桌面放一个「飞书桥」快捷方式：点开就是原生 Windows Terminal，
// 里面跑 fb new —— 和手敲那一行命令完全等价，不多一个窗口。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { resolveTerminalCommand } = require('../src/terminalLaunch');

const ROOT = path.resolve(__dirname, '..');
const TITLE = '飞书桥';
const LNK_NAME = `${TITLE}.lnk`;
const SYSTEM_ROOT = process.env.SystemRoot || process.env.windir || 'C:\\Windows';

function shortcutTarget({ wtExe, nodeExe, fbJs, dir, title = TITLE }) {
  return {
    target: wtExe,
    // -- 之后才是真正要跑的命令；不加 -w，交给 Windows Terminal 决定开窗还是加标签
    arguments: `new-tab --title "${title}" -d "${dir}" -- "${nodeExe}" "${fbJs}" new`,
    workingDirectory: dir,
  };
}

function psQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

function buildScript({ target, args, workdir, icon, lnkName = LNK_NAME }) {
  return [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    "$desktop = [Environment]::GetFolderPath('Desktop')",
    `$lnk = Join-Path $desktop ${psQuote(lnkName)}`,
    '$sh = New-Object -ComObject WScript.Shell',
    '$s = $sh.CreateShortcut($lnk)',
    `$s.TargetPath = ${psQuote(target)}`,
    `$s.Arguments = ${psQuote(args)}`,
    `$s.WorkingDirectory = ${psQuote(workdir)}`,
    `$s.IconLocation = ${psQuote(icon)}`,
    `$s.Description = ${psQuote('新建一个飞书桥接管的 Claude Code 会话')}`,
    '$s.Save()',
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    'Write-Output $lnk',
  ].join('\n');
}

function runPowerShell(script, execFile = execFileSync) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const out = execFile(
    path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    { windowsHide: true, encoding: 'utf8' },
  );
  return String(out).trim();
}

function main() {
  const dir = path.resolve(process.argv[2] || path.join(os.homedir(), 'feishu-workspace'));
  fs.mkdirSync(dir, { recursive: true });

  // WindowsApps 下的 wt.exe 是应用执行别名，普通 stat 会 EACCES，必须走项目里现成的探测逻辑
  const wtExe = resolveTerminalCommand({ config: { terminalExe: process.env.WT || '' } });
  if (!wtExe) {
    throw new Error('找不到 Windows Terminal：装好 wt，或用 WT=<wt.exe 路径> 指定');
  }

  const packagedExe = path.join(ROOT, 'dist', 'feishu-bridge-win32-x64', 'feishu-bridge.exe');
  const icon = `${fs.existsSync(packagedExe) ? packagedExe : wtExe},0`;

  const t = shortcutTarget({
    wtExe,
    nodeExe: process.execPath,
    fbJs: path.join(ROOT, 'bin', 'fb.js'),
    dir,
  });
  const lnk = runPowerShell(buildScript({ target: t.target, args: t.arguments, workdir: t.workingDirectory, icon }));
  process.stdout.write(`已创建快捷方式：${lnk}\n工作目录：${dir}\n`);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`创建快捷方式失败：${String((err && err.message) || err)}\n`);
    process.exit(1);
  }
}

module.exports = { shortcutTarget, buildScript };
