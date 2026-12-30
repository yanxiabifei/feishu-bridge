#!/usr/bin/env node
// 在桌面放一个「飞书桥」快捷方式：双击拉起打包版控制台（无参数启动即打开「飞书桥 · 控制台」）。
// 第二次双击靠单实例锁前置同一个窗口，不会开第二个控制台。
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const TITLE = '飞书桥';
const LNK_NAME = `${TITLE}.lnk`;
const SYSTEM_ROOT = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
const PACKAGED_REL = path.join('dist', 'feishu-bridge-win32-x64', 'feishu-bridge.exe');

function packagedExe(root = ROOT) {
  return path.join(root, PACKAGED_REL);
}

// 快捷方式只指一个 exe，不带参数：控制台自己决定开哪个窗口。
function shortcutTarget({ exe }) {
  return {
    target: exe,
    arguments: '',
    workingDirectory: path.dirname(exe),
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
    `$s.Description = ${psQuote('打开飞书桥控制台')}`,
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
  const exe = packagedExe();
  if (!fs.existsSync(exe)) {
    throw new Error(`打包版还不存在：${exe}\n先运行 npm run pack，再执行 npm run shortcut`);
  }

  const t = shortcutTarget({ exe });
  const lnk = runPowerShell(buildScript({
    target: t.target,
    args: t.arguments,
    workdir: t.workingDirectory,
    icon: `${exe},0`,
  }));
  process.stdout.write(`已创建快捷方式：${lnk}\n目标：${exe}\n`);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`创建快捷方式失败：${String((err && err.message) || err)}\n`);
    process.exit(1);
  }
}

module.exports = { packagedExe, shortcutTarget, buildScript };
