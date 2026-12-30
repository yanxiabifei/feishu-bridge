const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');

const {
  DETACH_KEY, parseArgs, readEndpoint, wsUrl, pickSession, formatList, run,
} = require('../bin/fb');

// 假 WebSocket：记录发出去的消息，手动触发 open/message/close。
function fakeWs() {
  const handlers = {};
  const sent = [];
  let closed = false;
  const api = {
    sent,
    urls: [],
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
    send(s) { sent.push(JSON.parse(s)); },
    close() { closed = true; api.emit('close'); },
    emit(ev, ...args) { for (const fn of handlers[ev] || []) fn(...args); },
    message(obj) { api.emit('message', JSON.stringify(obj)); },
    get closed() { return closed; },
  };
  return api;
}

function makeWsImpl(ws) {
  function Impl(url) { ws.urls.push(url); return ws; }
  return Impl;
}

function fakeStdout({ columns = 120, rows = 30 } = {}) {
  const out = new EventEmitter();
  out.chunks = [];
  out.write = (s) => { out.chunks.push(String(s)); return true; };
  out.columns = columns;
  out.rows = rows;
  out.text = () => out.chunks.join('');
  return out;
}

function fakeStdin({ isTTY = false } = {}) {
  const s = new EventEmitter();
  s.isTTY = isTTY;
  s.rawModes = [];
  s.setRawMode = (v) => { s.rawModes.push(v); };
  s.paused = 0;
  s.pause = () => { s.paused += 1; };
  return s;
}

function fakeFs(content) {
  return {
    readFileSync: () => {
      if (content instanceof Error) throw content;
      return content;
    },
  };
}

function attach(opts) {
  const ws = fakeWs();
  const stdin = opts.stdin || fakeStdin();
  const stdout = opts.stdout || fakeStdout();
  const p = run({
    argv: opts.argv,
    WebSocketImpl: makeWsImpl(ws),
    endpoint: opts.endpoint === undefined ? { port: 47831, token: 'tok' } : opts.endpoint,
    stdin,
    stdout,
    exit: false,
    cwd: opts.cwd,
    fsApi: opts.fsApi || fakeFs('{}'),
  });
  return { ws, stdin, stdout, p };
}

test('parseArgs：无参数 / list / ls 都列会话', () => {
  assert.deepStrictEqual(parseArgs([]), { cmd: 'list' });
  assert.deepStrictEqual(parseArgs(['list']), { cmd: 'list' });
  assert.deepStrictEqual(parseArgs(['ls']), { cmd: 'list' });
});

test('parseArgs：help 变体', () => {
  for (const a of ['help', '-h', '--help']) assert.deepStrictEqual(parseArgs([a]), { cmd: 'help' });
  assert.deepStrictEqual(parseArgs(['--whatever']), { cmd: 'help' });
});

test('parseArgs：attach 缺目标报错，裸 ID 等价 attach', () => {
  assert.strictEqual(parseArgs(['attach']).error.length > 0, true);
  assert.deepStrictEqual(parseArgs(['attach', 'smx_1']), { cmd: 'attach', target: 'smx_1' });
  assert.deepStrictEqual(parseArgs(['smx_1']), { cmd: 'attach', target: 'smx_1' });
  assert.deepStrictEqual(parseArgs(['attach', '--', 'smx_1']), { cmd: 'attach', target: 'smx_1' });
});

test('parseArgs：new 只认命令本身，多余参数一律忽略', () => {
  assert.deepStrictEqual(parseArgs(['new']), { cmd: 'new' });
  assert.deepStrictEqual(parseArgs(['new', 'D:/x', '--agent', 'codex']), { cmd: 'new' });
});

test('parseArgs：delete/rm 认目标与 -y/--yes；不写目标也合法，进交互选择', () => {
  assert.deepStrictEqual(parseArgs(['delete', 'smx_1']), { cmd: 'delete', target: 'smx_1', yes: false });
  assert.deepStrictEqual(parseArgs(['rm', 'smx_1', '-y']), { cmd: 'delete', target: 'smx_1', yes: true });
  assert.deepStrictEqual(parseArgs(['delete', '--yes', 'smx_1']), { cmd: 'delete', target: 'smx_1', yes: true });
  assert.deepStrictEqual(parseArgs(['delete']), { cmd: 'delete', target: null, yes: false });
  assert.deepStrictEqual(parseArgs(['delete', '-y']), { cmd: 'delete', target: null, yes: true });
});

test('readEndpoint：缺失/坏 JSON/缺字段都返回 null', () => {
  assert.strictEqual(readEndpoint('x', fakeFs(new Error('ENOENT'))), null);
  assert.strictEqual(readEndpoint('x', fakeFs('{oops')), null);
  assert.strictEqual(readEndpoint('x', fakeFs('{"token":"t"}')), null);
  assert.strictEqual(readEndpoint('x', fakeFs('{"port":1}')), null);
  assert.strictEqual(readEndpoint('x', fakeFs('{"port":1,"token":""}')), null);
  assert.deepStrictEqual(readEndpoint('x', fakeFs('{"port":1,"token":"t"}')), { port: 1, token: 't' });
});

test('wsUrl：token 走 query 参数并编码', () => {
  assert.strictEqual(wsUrl({ port: 47831, token: 'a b&c' }), 'ws://127.0.0.1:47831/?token=a%20b%26c');
});

test('pickSession：精确 ID > 别名（忽略大小写）> 唯一前缀', () => {
  const list = [
    { id: 'smx_aaa1', alias: '卡牌' },
    { id: 'smx_bbb2', alias: 'Docs' },
    { id: 'smx_ccc3', alias: 'docs2' },
  ];

  assert.strictEqual(pickSession(list, 'smx_bbb2').id, 'smx_bbb2');
  assert.strictEqual(pickSession(list, 'DOCS').id, 'smx_bbb2');
  assert.strictEqual(pickSession(list, 'smx_aaa').id, 'smx_aaa1');
  assert.strictEqual(pickSession(list, 'smx_'), null, '前缀撞车必须放弃，不能瞎挑');
  assert.strictEqual(pickSession(list, 'smx'), null, '前缀太短直接不给匹配');
  assert.strictEqual(pickSession(list, ''), null);
  assert.strictEqual(pickSession(null, 'x'), null);
});

test('formatList：空列表给一句人话，有内容按 tab 分列并带删除提示', () => {
  assert.strictEqual(formatList([]), '没有正在跑的会话。');
  const text = formatList([{
    id: 's_1', alias: '卡牌', status: 'running', agent: 'claude', cwd: 'D:\\card', chatName: '卡牌 · 11-29',
  }]);
  assert.ok(text.includes('s_1\t卡牌\trunning\tclaude\tD:\\card\t卡牌 · 11-29'));
  assert.ok(text.includes('群名'));
  assert.ok(text.includes('fb delete'));
  const noAlias = formatList([{ id: 's_2', cwd: 'D:\\work\\demo' }]);
  assert.ok(noAlias.includes('s_2\tdemo\t-\t-\tD:\\work\\demo\t-'));
});

test('run help：直接打印用法，不连守护进程', async () => {
  const { ws, stdout, p } = attach({ argv: ['--help'] });
  assert.strictEqual(await p, 0);
  assert.ok(stdout.text().includes('fb attach'));
  assert.deepStrictEqual(ws.urls, []);
});

test('run：守护进程没在跑时给可执行提示', async () => {
  const { stdout, p } = attach({ argv: [], endpoint: null, fsApi: fakeFs(new Error('ENOENT')) });
  assert.strictEqual(await p, 1);
  assert.ok(stdout.text().includes('守护进程没在跑'));
});

test('run list：收到 sessions 后打印表格并退出 0', async () => {
  const { ws, stdout, p } = attach({ argv: ['list'] });
  ws.emit('open');
  assert.deepStrictEqual(ws.sent, [{ type: 'list' }]);

  ws.message({ type: 'sessions', list: [{ id: 's_1', alias: '卡牌' }] });

  assert.strictEqual(await p, 0);
  assert.ok(stdout.text().includes('s_1\t卡牌'));
  assert.ok(ws.closed);
});

test('run attach：先 attach 再从快照清屏写入，之后的实时输出照写', async () => {
  const { ws, stdout, p } = attach({ argv: ['attach', 'smx_1'] });
  ws.emit('open');
  ws.message({ type: 'sessions', list: [{ id: 'smx_1', alias: '卡牌', cwd: 'D:\\card' }] });

  assert.deepStrictEqual(ws.sent, [
    { type: 'list' },
    { type: 'attach', sessionId: 'smx_1', scrollback: true },
    { type: 'resize', sessionId: 'smx_1', cols: 120, rows: 30 },
  ]);

  // 快照之前到的实时输出要丢掉，否则会和整屏重放重复
  ws.message({ type: 'data', sessionId: 'smx_1', data: '旧内容' });
  assert.strictEqual(stdout.text(), '');

  ws.message({ type: 'replay', sessionId: 'smx_1', data: '整屏快照' });
  assert.strictEqual(stdout.text(), '\x1bc整屏快照', 'RIS + 快照，和 xterm 的 term.reset() 等价');

  ws.message({ type: 'data', sessionId: 'smx_1', data: '新增' });
  assert.strictEqual(stdout.text(), '\x1bc整屏快照新增');

  assert.deepStrictEqual(ws.sent.at(-1), { type: 'resize', sessionId: 'smx_1', cols: 120, rows: 30 });

  stdout.emit('resize');
  assert.strictEqual(ws.sent.at(-1).type, 'resize');

  // 会话还挂着：promise 不该结束（不能 await 它，否则测试永远等下去）
  let settled = false;
  p.then(() => { settled = true; });
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(settled, false, '会话还挂着，run() 不该结束');
  assert.strictEqual(ws.closed, false);
});

test('run attach：键盘输入转成 input，Ctrl+] 退出但不断会话', async () => {
  const stdin = fakeStdin({ isTTY: true });
  const { ws, stdout, p } = attach({ argv: ['attach', 'smx_1'], stdin });
  ws.emit('open');
  assert.ok(!stdin.rawModes.includes(true), '接上之前不能进 raw');

  ws.message({ type: 'sessions', list: [{ id: 'smx_1' }] });
  assert.strictEqual(stdin.rawModes[0], true, '接上后必须进 raw，否则方向键/回车都不对');

  stdin.emit('data', Buffer.from('ls -l'));
  assert.deepStrictEqual(ws.sent.at(-1), { type: 'input', sessionId: 'smx_1', data: 'ls -l' });

  stdin.emit('data', Buffer.from([0x61, DETACH_KEY]));
  assert.deepStrictEqual(ws.sent.at(-1), { type: 'input', sessionId: 'smx_1', data: 'a' });
  assert.strictEqual(await p, 0);
  assert.ok(stdout.text().includes('已退出（会话仍在后台运行）'));
  assert.strictEqual(stdin.rawModes.at(-1), false);
  assert.ok(stdin.paused > 0);
});

test('run attach：接上之前敲的键不往 PTY 里灌', async () => {
  const stdin = fakeStdin({ isTTY: true });
  const { ws } = attach({ argv: ['attach', 'smx_1'], stdin });
  ws.emit('open');

  stdin.emit('data', Buffer.from('早到的按键'));
  assert.deepStrictEqual(ws.sent, [{ type: 'list' }]);
});

test('run attach：找不到会话给提示并退出 1', async () => {
  const { ws, stdout, p } = attach({ argv: ['attach', 'nope_123'] });
  ws.emit('open');
  ws.message({ type: 'sessions', list: [{ id: 'smx_1' }] });

  assert.strictEqual(await p, 1);
  assert.ok(stdout.text().includes('找不到会话：nope_123'));
});

test('run attach：daemon 回 error 时原样报出来', async () => {
  const { ws, stdout, p } = attach({ argv: ['attach', 'smx_1'] });
  ws.emit('open');
  ws.message({ type: 'error', message: '会话不存在' });

  assert.strictEqual(await p, 1);
  assert.ok(stdout.text().includes('接入失败：会话不存在'));
});

test('run new：先建会话再接管，建完直接进 raw 转发键盘', async () => {
  const stdin = fakeStdin({ isTTY: true });
  const { ws, stdout, p } = attach({ argv: ['new'], cwd: 'D:\\工作\\demo', stdin });
  ws.emit('open');

  assert.deepStrictEqual(ws.sent, [{ type: 'create', cwd: 'D:\\工作\\demo' }]);

  // 别的会话的状态广播可能先到，不能当成新建结果接管
  ws.message({ type: 'session', session: { id: 's_other', status: 'running' } });
  assert.deepStrictEqual(ws.sent, [{ type: 'create', cwd: 'D:\\工作\\demo' }]);

  ws.message({
    type: 'session',
    replyTo: 'create',
    session: { id: 's_new', alias: 'demo', status: 'idle' },
  });
  assert.deepStrictEqual(ws.sent, [
    { type: 'create', cwd: 'D:\\工作\\demo' },
    { type: 'attach', sessionId: 's_new', scrollback: true },
    { type: 'resize', sessionId: 's_new', cols: 120, rows: 30 },
  ]);
  assert.strictEqual(stdin.rawModes.at(-1), true);

  ws.message({ type: 'replay', sessionId: 's_new', data: '整屏快照' });
  assert.strictEqual(stdout.text(), '\x1bc整屏快照');

  stdin.emit('data', Buffer.from('打一行字'));
  assert.deepStrictEqual(ws.sent.at(-1), { type: 'input', sessionId: 's_new', data: '打一行字' });
});

test('run new：建不起来时报出原因并退出 1', async () => {
  const { ws, stdout, p } = attach({ argv: ['new'], cwd: 'D:\\不存在' });
  ws.emit('open');
  ws.message({ type: 'error', message: '目录不存在：D:\\不存在' });

  assert.strictEqual(await p, 1);
  assert.ok(stdout.text().includes('新建会话失败：目录不存在：D:\\不存在'));
  assert.ok(ws.closed);
});

test('run delete：先确认，y 后才发 delete，成功打印 daemon 的结果', async () => {
  const stdin = fakeStdin({ isTTY: true });
  const { ws, stdout, p } = attach({ argv: ['delete', '卡牌'], stdin });
  ws.emit('open');
  ws.message({ type: 'sessions', list: [{ id: 'smx_1', alias: '卡牌', chatName: '卡牌 · 11-29' }] });

  assert.ok(stdout.text().includes('删除会话「卡牌」'));
  assert.deepStrictEqual(ws.sent, [{ type: 'list' }], '确认之前不能删');

  stdin.emit('data', Buffer.from('y\n'));
  assert.deepStrictEqual(ws.sent.at(-1), { type: 'delete', sessionId: 'smx_1', replyTo: 'delete' });

  ws.message({
    type: 'deleted',
    sessionId: 'smx_1',
    replyTo: 'delete',
    ok: true,
    disbanded: true,
    message: '已删除会话「卡牌」，飞书群已解散。',
  });
  assert.strictEqual(await p, 0);
  assert.ok(stdout.text().includes('飞书群已解散'));
  assert.ok(ws.closed);
});

test('run delete：-y 跳过确认；回车/否取消时不发 delete', async () => {
  const yes = attach({ argv: ['delete', 'smx_1', '-y'] });
  yes.ws.emit('open');
  yes.ws.message({ type: 'sessions', list: [{ id: 'smx_1', alias: '卡牌' }] });
  assert.deepStrictEqual(yes.ws.sent.at(-1), { type: 'delete', sessionId: 'smx_1', replyTo: 'delete' });
  yes.ws.message({ type: 'deleted', replyTo: 'delete', ok: true, disbanded: true, message: '删了' });
  assert.strictEqual(await yes.p, 0);

  const stdin = fakeStdin({ isTTY: true });
  const no = attach({ argv: ['delete', '卡牌'], stdin });
  no.ws.emit('open');
  no.ws.message({ type: 'sessions', list: [{ id: 'smx_1', alias: '卡牌' }] });
  stdin.emit('data', Buffer.from('\n'));
  assert.strictEqual(await no.p, 0);
  assert.ok(no.stdout.text().includes('已取消'));
  assert.deepStrictEqual(no.ws.sent, [{ type: 'list' }]);
});

test('run delete：解散失败也删本地，把警告原样打给用户', async () => {
  const { ws, stdout, p } = attach({ argv: ['delete', 'smx_1', '-y'] });
  ws.emit('open');
  ws.message({ type: 'sessions', list: [{ id: 'smx_1', alias: '卡牌' }] });
  ws.message({
    type: 'deleted',
    replyTo: 'delete',
    ok: true,
    disbanded: false,
    message: '已删除会话「卡牌」，但飞书群没解散（权限不足）。',
  });
  assert.strictEqual(await p, 0);
  assert.ok(stdout.text().includes('飞书群没解散'));
});

test('run delete：daemon 回 error 时退出 1 并报原因', async () => {
  const { ws, stdout, p } = attach({ argv: ['delete', 'smx_1', '-y'] });
  ws.emit('open');
  ws.message({ type: 'sessions', list: [{ id: 'smx_1' }] });
  ws.message({ type: 'error', replyTo: 'delete', message: '解散被拒绝' });
  assert.strictEqual(await p, 1);
  assert.ok(stdout.text().includes('删除失败：解散被拒绝'));
});

test('run delete：不写目标时用方向键选会话，选中后照常确认', async () => {
  const stdin = fakeStdin({ isTTY: true });
  const { ws, stdout, p } = attach({ argv: ['delete'], stdin });
  ws.emit('open');
  ws.message({
    type: 'sessions',
    list: [
      { id: 'smx_1', alias: '卡牌', status: 'idle' },
      { id: 'smx_2', alias: '草稿', status: 'interrupted' },
    ],
  });

  assert.ok(stdout.text().includes('选择要删除的会话'));
  assert.deepStrictEqual(ws.sent, [{ type: 'list' }], '选之前不能删');

  stdin.emit('data', Buffer.from('\x1b[B'));
  stdin.emit('data', Buffer.from('\r'));
  await new Promise((r) => setImmediate(r)); // 菜单选择是异步收尾的
  assert.ok(stdout.text().includes('删除会话「草稿」'));

  stdin.emit('data', Buffer.from('y\n'));
  assert.deepStrictEqual(ws.sent.at(-1), { type: 'delete', sessionId: 'smx_2', replyTo: 'delete' });
  ws.message({ type: 'deleted', replyTo: 'delete', ok: true, disbanded: true, message: '删了' });
  assert.strictEqual(await p, 0);
});

test('run delete：不写目标时 q 取消；非交互终端直接报错', async () => {
  const stdin = fakeStdin({ isTTY: true });
  const c = attach({ argv: ['delete'], stdin });
  c.ws.emit('open');
  c.ws.message({ type: 'sessions', list: [{ id: 'smx_1', alias: '卡牌' }] });
  stdin.emit('data', Buffer.from('q'));
  assert.strictEqual(await c.p, 0);
  assert.ok(c.stdout.text().includes('已取消'));
  assert.deepStrictEqual(c.ws.sent, [{ type: 'list' }]);

  const plain = attach({ argv: ['delete'] });
  plain.ws.emit('open');
  plain.ws.message({ type: 'sessions', list: [{ id: 'smx_1', alias: '卡牌' }] });
  assert.strictEqual(await plain.p, 1);
  assert.ok(plain.stdout.text().includes('非交互终端'));
});

test('run attach：会话被手机解散/电脑删除时退出终端，不留一个死窗口', async () => {
  const { ws, stdout, p } = attach({ argv: ['attach', 'smx_1'] });
  ws.emit('open');
  ws.message({ type: 'sessions', list: [{ id: 'smx_1', alias: '卡牌' }] });
  ws.message({ type: 'replay', sessionId: 'smx_1', data: '屏幕' });
  ws.message({
    type: 'session',
    session: { id: 'smx_1', status: 'closed', closedReason: 'disbanded' },
  });

  assert.strictEqual(await p, 0);
  assert.ok(stdout.text().includes('飞书群已解散'));
  assert.ok(ws.closed);
});
