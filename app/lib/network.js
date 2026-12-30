const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const exec = require('node:util').promisify(execFile);
const { isIP } = require('node:net');
const { check } = require('../../src/direct');
const { resolveNodeExe, locateRoot } = require('./terminal');

const actions = new Map([
  ['on', '启动直连'], ['off', '暂停直连'], ['reload', '重载直连'],
  ['add', '添加域名'], ['remove', '移除域名'],
  ['watch', '开启飞书告警'], ['stop', '关闭飞书告警'],
]);

function normalize(action, value) {
  if (!actions.has(action)) throw Error('不支持的操作');
  if (action !== 'add' && action !== 'remove') return '';
  const host = String(value || '').trim().toLowerCase();
  if (isIP(host) || host.length > 253 || !host.includes('.') || /^\d+$/.test(host.split('.').at(-1))
    || host.split('.').some(s => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))) {
    throw Error('请输入完整域名，例如 api.example.com，不含协议、路径或通配符。');
  }
  return host;
}

function parseStatus(text) {
  const hosts = [], metrics = [];
  for (const line of text.split(/\r?\n/)) {
    const host = line.match(/^\s*(127\.\d+\.\d+\.\d+)\s*->\s*(\S+)/);
    if (host) hosts.push({ ip: host[1], host: host[2] });
    const item = line.match(/^\s*([^:]+?)\s*:\s*([✓✗])\s*(.+)$/);
    if (item) metrics.push({ name: item[1], ok: item[2] === '✓', detail: item[3].trim() });
  }
  if (!metrics.length) throw Error('无法识别组件状态，请运行 fb direct status 检查。');
  return { installed: true, hosts, metrics };
}

function createNetwork({ stateDir, confirm }) {
  const dir = path.join(process.env.ProgramW6432 || process.env.ProgramFiles || 'C:\\Program Files', 'FeishuBridgeDirect');
  const ctl = path.join(dir, 'ctl.py');
  const options = { windowsHide: true, timeout: 12000, encoding: 'utf8' };
  let watcher = null, notice = '', changing = false;

  async function status() {
    const base = { watching: !!watcher, notice, installed: false, hosts: [], metrics: [] };
    if (!fs.existsSync(ctl)) return base;
    const python = fs.readFileSync(path.join(dir, 'python.txt'), 'utf8').trim();
    try {
      const { stdout } = await exec(python, ['-I', '-B', ctl, 'status'], options);
      return { ...base, ...parseStatus(stdout) };
    } catch {
      return { ...base, error: '读取组件失败，请用 fb direct status 检查安装。' };
    }
  }

  function stop() {
    if (watcher) watcher.kill();
    watcher = null;
    notice = '';
  }

  function watch() {
    if (watcher) return;
    const root = locateRoot({ stateDir: stateDir() });
    const node = resolveNodeExe();
    if (!root || !node) throw Error('找不到 Node.js 或项目目录，无法启动告警。');
    const child = spawn(node, [path.join(root, 'bin', 'fb.js'), 'direct', 'watch'],
      { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    watcher = child;
    notice = '';
    child.stdout.on('data', data => {
      if (watcher === child) notice = data.toString().includes('通知未送达') ? '告警未送达，下轮重试' : '';
    });
    const ended = () => {
      if (watcher !== child) return;
      watcher = null;
      notice = '告警进程已退出，请检查飞书配置及通知会话。';
    };
    child.once('error', ended);
    child.once('exit', ended);
  }

  async function invoke(win, action, value) {
    if (action === 'status') return status();
    if (action === 'check') return { rows: await check() };
    const host = normalize(action, value);
    if (changing) throw Error('请等待上一次操作完成。');
    changing = true;
    try {
      if (action === 'stop') { stop(); return status(); }
      const current = await status();
      const alert = action === 'watch';
      if (!alert && !current.installed) throw Error('直连组件不可用。');
      if (host) {
        const exists = current.hosts.some(item => item.host === host);
        if (action === 'add' && exists) throw Error('此域名已在白名单中。');
        if (action === 'remove' && !exists) throw Error('未找到该域名，请刷新。');
        if (action === 'remove' && current.hosts.length === 1) throw Error('请至少保留一个域名，或暂停直连。');
      }
      const detail = alert
        ? '每两分钟检测三个接口。连续三次相同异常或连续两次恢复时，向已配置的飞书通知会话发送消息。退出托盘程序后停止。'
        : '将以管理员权限修改系统 hosts，影响本机所有程序。' +
          (action === 'off' ? '暂停会断开中继，下次登录会重新启动。' :
            action === 'on' ? '白名单域名将走物理网卡直连。' : '会立即重启中继，现有连接可能中断。');
      if (!await confirm(win, actions.get(action) + (host ? ' ' + host : ''), detail)) return { cancelled: true };
      if (alert) watch();
      else {
        // 固定命令及安装目录。域名仅通过环境变量传入，不能成为脚本内容。
        const ps = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
        const script = [
          "$ErrorActionPreference='Stop'",
          "$dir=Join-Path $env:ProgramFiles 'FeishuBridgeDirect'",
          "$py=[IO.File]::ReadAllText((Join-Path $dir 'python.txt')).Trim()",
          "$arg='-I -B \"'+(Join-Path $dir 'ctl.py')+'\" '+$env:FB_ACTION+' '+$env:FB_HOST",
          "$p=Start-Process -FilePath $py -ArgumentList $arg -Verb RunAs -WindowStyle Hidden -PassThru; $p.WaitForExit()",
          'exit $p.ExitCode',
        ].join('; ');
        try {
          await exec(ps, ['-NoProfile', '-NonInteractive', '-Command', script], {
            ...options, timeout: 90000, env: { ...process.env, FB_ACTION: action, FB_HOST: host },
          });
        } catch { throw Error('操作取消或执行失败，请刷新并检查组件日志。'); }
      }
      return status();
    } finally { changing = false; }
  }
  return { invoke, stop };
}

module.exports = { createNetwork, normalize, parseStatus };
