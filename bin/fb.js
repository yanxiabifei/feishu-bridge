#!/usr/bin/env node
// fb —— 把守护进程持有的 PTY 接到当前终端上。
// 它和 Electron 窗口一样只是 IPC 客户端；区别是这里不做任何渲染，字节原样进出，
// 所以在 Windows Terminal 里看起来就和直接跑一个 claude 没有任何区别。
const fs = require('node:fs');
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');
const paths = require('../src/paths');
const { createSessionFeed } = require('../app/lib/sessionFeed');

const DETACH_KEY = 0x1d; // Ctrl+]：退出当前终端，但不结束会话

const HELP = `用法：
  fb new                           在当前目录新建一个 Claude Code 会话并接管
  fb attach <会话ID|ID前缀|别名>   把会话接到当前终端（Ctrl+] 退出）
  fb list                          列出会话
  fb <目标>                        等价于 fb attach <目标>
`;

// 端点是 daemon 启动时写的；文件缺失/损坏都按「没在跑」处理，不要抛栈吓人。
function readEndpoint(file, fsApi = fs) {
  let info;
  try {
    info = JSON.parse(fsApi.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  if (!info || !info.port || typeof info.token !== 'string' || info.token === '') return null;
  return info;
}

function wsUrl(endpoint) {
  return `ws://127.0.0.1:${endpoint.port}/?token=${encodeURIComponent(endpoint.token)}`;
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === 'list' || cmd === 'ls') return { cmd: 'list' };
  if (cmd === 'help' || cmd === '-h' || cmd === '--help') return { cmd: 'help' };
  if (cmd === 'new') return { cmd: 'new' }; // 只留一个入口：当前目录 + Claude，不加参数
  if (cmd === 'attach') {
    const target = rest.find((a) => !a.startsWith('-'));
    if (!target) return { cmd: 'attach', error: '缺少会话：fb attach <会话ID|别名>' };
    return { cmd: 'attach', target };
  }
  if (cmd.startsWith('-')) return { cmd: 'help' };
  return { cmd: 'attach', target: cmd };
}

// 允许用 ID 前缀和别名：手机上看到的、选择器里复制的都可能不是完整 ID。
function pickSession(list, target) {
  const items = Array.isArray(list) ? list : [];
  const t = String(target || '').trim();
  if (!t) return null;
  const byId = items.find((s) => s && s.id === t);
  if (byId) return byId;
  const lower = t.toLowerCase();
  const byAlias = items.find((s) => s && typeof s.alias === 'string' && s.alias.toLowerCase() === lower);
  if (byAlias) return byAlias;
  if (t.length < 4) return null; // 前缀太短会撞车，宁可报「找不到」
  const matches = items.filter((s) => s && typeof s.id === 'string' && s.id.startsWith(t));
  return matches.length === 1 ? matches[0] : null;
}

function formatList(list) {
  const items = Array.isArray(list) ? list : [];
  if (!items.length) return '没有正在跑的会话。';
  const rows = items.map((s) => {
    const name = s.alias || (s.cwd ? path.basename(s.cwd) : '') || '-';
    return `${s.id}\t${name}\t${s.status || '-'}\t${s.agent || '-'}\t${s.cwd || '-'}`;
  });
  return `会话ID\t别名\t状态\tAgent\t目录\n${rows.join('\n')}`;
}

// 交互部分全部可注入，测试里用假 WebSocket 就能跑通 attach/list 的行为。
function run({
  argv = process.argv.slice(2),
  WebSocketImpl,
  endpoint,
  stdin = process.stdin,
  stdout = process.stdout,
  exit = (code) => process.exit(code),
  cwd = process.cwd(),
  fsApi = fs,
} = {}) {
  const parsed = parseArgs(argv);
  if (parsed.cmd === 'help') { stdout.write(HELP); return Promise.resolve(0); }
  if (parsed.error) { stdout.write(`${parsed.error}\n`); return Promise.resolve(1); }

  const ep = endpoint || readEndpoint(paths.IPC, fsApi);
  if (!ep) {
    stdout.write('守护进程没在跑：先 npm start（或确认开机自启的任务已在运行）。\n');
    return Promise.resolve(1);
  }

  return new Promise((resolve) => {
    let ws;
    try {
      ws = new WebSocketImpl(wsUrl(ep));
    } catch (err) {
      stdout.write(`连不上守护进程：${String((err && err.message) || err)}\n`);
      resolve(1);
      return;
    }

    let done = false;
    let resolved = null;          // 已接上的会话记录
    const feed = createSessionFeed();
    const decoder = new StringDecoder('utf8');

    function finish(code, note) {
      if (done) return;
      done = true;
      const tail = decoder.end();
      if (tail && resolved) { try { ws.send(JSON.stringify({ type: 'input', sessionId: resolved.id, data: tail })); } catch { /* 已断开 */ } }
      try { if (stdin.isTTY && typeof stdin.setRawMode === 'function') stdin.setRawMode(false); } catch { /* 已关闭 */ }
      try { stdin.pause(); } catch { /* 已关闭 */ }
      if (note) stdout.write(`${note}\n`);
      try { ws.close(); } catch { /* 已断开 */ }
      resolve(code);
      // 真实进程：统一在这里退出，避免还有挂着的 handle 把终端拖住
      if (exit !== false) exit(code);
    }

    function send(obj) {
      try { ws.send(JSON.stringify(obj)); } catch { /* 断线由 close 事件收尾 */ }
    }

    function sendResize() {
      if (!resolved) return;
      const cols = stdout.columns;
      const rows = stdout.rows;
      if (!cols || !rows) return;
      send({ type: 'resize', sessionId: resolved.id, cols, rows });
    }

    function enterRaw() {
      if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') return false;
      try {
        stdin.setRawMode(true);
      } catch {
        return false;
      }
      return true;
    }

    // new：让守护进程连同飞书群一起建出来，回包后立刻接管（和 attach 后半段一致）
    ws.on('open', () => send(parsed.cmd === 'new' ? { type: 'create', cwd } : { type: 'list' }));

    ws.on('message', (data) => {
      let msg;
      try { msg = JSON.parse(String(data)); } catch { return; }

      if (!resolved) {
        if (msg.type === 'session' && msg.replyTo === 'create' && parsed.cmd === 'new' && msg.session && msg.session.id) {
          resolved = msg.session;
          enterRaw();
          send(feed.select(resolved.id));
          sendResize();
          return;
        }
        if (msg.type === 'sessions') {
          if (parsed.cmd === 'list') { finish(0, formatList(msg.list)); return; }
          const found = pickSession(msg.list, parsed.target);
          if (!found) { finish(1, `找不到会话：${parsed.target}（fb list 看看有哪些）`); return; }
          resolved = found;
          enterRaw();
          send(feed.select(found.id));
          sendResize();
          return;
        }
        if (msg.type === 'error') {
          const prefix = parsed.cmd === 'new' ? '新建会话失败' : '接入失败';
          finish(1, `${prefix}：${String(msg.message || '未知错误')}`);
          return;
        }
        return;
      }

      if (msg.type === 'error') { finish(1, `接入失败：${String(msg.message || '未知错误')}`); return; }
      for (const eff of feed.handle(msg)) {
        // RIS：和 xterm 的 term.reset() 等价，重放前先把上一屏彻底清掉
        if (eff.type === 'reset') stdout.write('\x1bc');
        else if (eff.type === 'write') stdout.write(String(eff.data || ''));
      }
    });

    ws.on('error', (err) => {
      finish(1, `连接出错了：${String((err && err.message) || err)}`);
    });
    ws.on('close', () => {
      // 主动退出时 done 已经是 true；走到这里说明守护进程没了
      if (!done) finish(1, '与守护进程的连接已断开（daemon 重启或退出）。');
    });

    // 尺寸随时可能变（拖窗口、切标签），不依赖「接上时」那一刻
    if (typeof stdout.on === 'function') stdout.on('resize', sendResize);

    if ((parsed.cmd === 'attach' || parsed.cmd === 'new') && typeof stdin.on === 'function') {
      stdin.on('data', (chunk) => {
        if (!resolved) return;   // 还没接上，期间的按键不往 PTY 里灌
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
        const idx = buf.indexOf(DETACH_KEY);
        const head = idx === -1 ? buf : buf.subarray(0, idx);
        const text = decoder.write(head);
        if (text) send({ type: 'input', sessionId: resolved.id, data: text });
        if (idx !== -1) finish(0, '\r\n已退出（会话仍在后台运行）。');
      });
    }
  });
}

if (require.main === module) {
  const { WebSocket } = require('ws');
  run({ WebSocketImpl: WebSocket }).catch((err) => {
    process.stderr.write(`fb 出错：${String((err && err.message) || err)}\n`);
    process.exit(1);
  });
}

module.exports = { DETACH_KEY, parseArgs, readEndpoint, wsUrl, pickSession, formatList, run };
