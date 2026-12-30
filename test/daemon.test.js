// test/daemon.test.js
const test = require('node:test');
const assert = require('node:assert');
const { createDaemon, main } = require('../bin/daemon');

const CONFIG = {
  appId: 'cli_0123456789abcdef',
  ownerOpenId: 'ou_me',
  ownerChatId: 'oc_own',
  defaultAgent: 'claude',
  autoDisband: false,
  claudeExe: 'claude',
  claudeArgs: [],
  codexEntry: 'codex.js',
  codexArgs: [],
  defaultCwd: 'D:/w',
  queueLimit: 20,
  sweepIntervalMs: 0,
  ipcPort: 47831,
};

function makeDeps(over = {}) {
  const calls = {
    sent: [], text: [], manager: [], control: [], order: [],
    dirs: 0, storeLoaded: 0, redacted: null,
    managerOpts: null, controlOpts: null, ipcOpts: null, wsOpts: null,
    apiOpts: null, launchOpts: null, spawnArgs: null,
    screenArgs: null, queueArgs: null,
    terminal: [], terminalOpts: null,
  };
  const manager = {
    list: () => [],
    createFromPhone: async () => null,
    createFromPc: async (a) => { calls.manager.push(['createFromPc', a]); return { id: 's_new' }; },
    onPhoneMessage: async (a) => { calls.manager.push(['onPhoneMessage', a]); },
    onCardAction: async (a) => { calls.manager.push(['onCardAction', a]); },
    onHookStop: async (a) => { calls.manager.push(['onHookStop', a]); },
    onPcKeys: (a) => { calls.manager.push(['onPcKeys', a]); },
    onPcResize: (a) => { calls.manager.push(['onPcResize', a]); },
    onDisbanded: async (a) => { calls.manager.push(['onDisbanded', a]); },
    onBotRemoved: async (a) => { calls.manager.push(['onBotRemoved', a]); },
    closeSession: async (a, b) => { calls.manager.push(['closeSession', a, b]); },
    deleteSession: async (a) => {
      calls.manager.push(['deleteSession', a]);
      return { ok: true, disbanded: true, message: '已删除会话「卡牌」，飞书群已解散。' };
    },
    restoreAll: async () => { calls.order.push('restoreAll'); },
    shutdown: async () => { calls.order.push('shutdown'); },
    tick: async () => { calls.order.push('tick'); },
  };
  const ipc = {
    port: 51000,
    handlers: null,
    send: (ws, obj) => calls.sent.push({ ws, obj }),
    broadcast: () => {},
    close: async () => { calls.order.push('ipcClosed'); },
  };
  const ws = {
    start: async () => { calls.order.push('wsStart'); },
    close: async () => { calls.order.push('wsClosed'); },
  };
  const api = {
    sendText: async (chatId, text) => { calls.text.push([chatId, text]); },
  };
  const control = {
    onMessage: async (a) => { calls.control.push(['onMessage', a]); },
    onCardAction: async (a) => { calls.control.push(['onCardAction', a]); },
    onBotAdded: async (a) => { calls.control.push(['onBotAdded', a]); },
  };
  const deps = {
    pathsApi: {
      CONFIG: 'C:/state/config.json',
      LOGS: 'C:/logs',
      SECRET: 'C:/state/secret',
      SESSIONS: 'C:/state/sessions.json',
      PROJECTS: 'C:/state/projects.json',
      IPC: 'C:/state/ipc.json',
      HOOKS: 'C:/hooks',
      HOOK_SCRIPT: 'C:/bin/hook-stop.js',
      CLAUDE_JSON: 'C:/Users/me/.claude.json',
      ensureDirs() { calls.dirs += 1; },
    },
    loadConfigFn: () => ({ ...CONFIG }),
    logger: () => ({ info() {}, warn() {}, error() {}, redactor: { add(v) { calls.redacted = v; } } }),
    secretStoreFactory: () => ({ load: () => 'sec_1' }),
    storeFactory: () => ({
      load() { calls.storeLoaded += 1; return this; },
      all: () => [], get: () => null, getByChat: () => null,
      upsert() {}, remove() {}, save() {},
    }),
    apiFactory: (o) => { calls.apiOpts = o; return api; },
    ipcFactory: async (o) => { calls.ipcOpts = o; ipc.handlers = o.handlers; return ipc; },
    wsFactory: (o) => { calls.wsOpts = o; return ws; },
    managerFactory: (o) => { calls.managerOpts = o; return manager; },
    terminalLauncherFactory: (o) => {
      calls.terminalOpts = o;
      return {
        open: (rec) => { calls.terminal.push(rec); return { opened: true, reason: 'spawned' }; },
        resolve: () => 'C:/wt.exe',
      };
    },
    controlFactory: (o) => { calls.controlOpts = o; return control; },
    ptySessionFactory: (o) => o,
    ptyModule: { spawn: (...args) => { calls.spawnArgs = args; return { kill() {} }; } },
    launchFn: (o) => { calls.launchOpts = o; return { file: 'fake', args: [], cwd: o.session.cwd }; },
    screenFactory: (o) => { calls.screenArgs = o; return { fake: true }; },
    queueFactory: (o) => { calls.queueArgs = o; return { fake: true }; },
    getProjectsFn: () => ({ aliases: { 卡牌: 'D:/card' }, default: 'D:/w' }),
    randomToken: () => 'tok',
    ...over,
  };
  return { deps, calls, manager, ipc, ws, api };
}

function fakeFs({ ipcExists = false, content = '{}' } = {}) {
  const log = { unlinked: [] };
  return {
    log,
    existsSync: () => ipcExists,
    readFileSync: () => content,
    unlinkSync: (p) => { log.unlinked.push(p); },
  };
}

function evt(over = {}) {
  return {
    sender: { sender_id: { open_id: 'ou_me' }, sender_type: 'user' },
    message: {
      message_id: 'om_1', chat_id: 'oc_1', chat_type: 'p2p',
      message_type: 'text', content: '{"text":"你好"}', ...over,
    },
  };
}

test('缺凭据：报错并提示先跑 setup', async () => {
  const noSecret = makeDeps({ secretStoreFactory: () => ({ load: () => null }) });
  await assert.rejects(() => createDaemon({ deps: noSecret.deps }), /npm run setup/);

  const noAppId = makeDeps({ loadConfigFn: () => ({ ...CONFIG, appId: '' }) });
  await assert.rejects(() => createDaemon({ deps: noAppId.deps }), /npm run setup/);
  assert.strictEqual(noAppId.calls.ipcOpts, null);
});

test('缺 ownerOpenId：启动时报错，否则群命令会对所有人开放', async () => {
  const { deps, calls } = makeDeps({ loadConfigFn: () => ({ ...CONFIG, ownerOpenId: '' }) });
  await assert.rejects(() => createDaemon({ deps }), /ownerOpenId/);
  assert.strictEqual(calls.ipcOpts, null, '校验失败时不能把守护进程拉起来');
});

test('装配：密钥进 redactor，store 先加载，各工厂拿到正确参数', async () => {
  const { deps, calls } = makeDeps();
  const daemon = await createDaemon({ deps });

  assert.strictEqual(calls.redacted, 'sec_1');
  assert.strictEqual(calls.dirs, 1);
  assert.strictEqual(calls.storeLoaded, 1);
  assert.strictEqual(calls.apiOpts.appId, CONFIG.appId);
  assert.strictEqual(calls.apiOpts.appSecret, 'sec_1');
  assert.strictEqual(calls.ipcOpts.token, 'tok');
  assert.strictEqual(calls.ipcOpts.port, 47831);
  assert.strictEqual(calls.ipcOpts.ipcFile, 'C:/state/ipc.json');
  assert.strictEqual(calls.wsOpts.appId, CONFIG.appId);
  assert.strictEqual(calls.wsOpts.appSecret, 'sec_1');
  assert.strictEqual(calls.managerOpts.config.appId, CONFIG.appId);
  assert.strictEqual(calls.managerOpts.getProjects().aliases['卡牌'], 'D:/card');
  assert.strictEqual(calls.controlOpts.ownerOpenId, CONFIG.ownerOpenId);
  assert.strictEqual(calls.controlOpts.getProjects().aliases['卡牌'], 'D:/card');
  assert.strictEqual(daemon.port, 51000);
});

test('状态：getHealth 汇总守护进程、长连接与会话', async () => {
  const { deps, calls, ws } = makeDeps();
  ws.status = () => ({ state: 'reconnecting', reconnectAttempts: 2 });
  await createDaemon({ deps });

  const health = calls.controlOpts.getHealth();
  assert.strictEqual(health.ipcPort, 51000);
  assert.ok(Number.isFinite(health.startedAt));
  assert.deepStrictEqual(health.ws, { state: 'reconnecting', reconnectAttempts: 2 });
  assert.deepStrictEqual(health.sessions, []);
});

test('PTY 工厂：launch 拿到 hook 路径，spawn / 屏幕 / 队列逐个透传', async () => {
  const { deps, calls } = makeDeps();
  await createDaemon({ deps });

  const wrapped = calls.managerOpts.createPtySession({
    session: { id: 's1', agent: 'claude', cwd: 'D:/w' }, onEvent() {}, queueLimit: 20,
  });
  const launch = wrapped.launch({ id: 's1', agent: 'claude', cwd: 'D:/w' });
  assert.deepStrictEqual(launch, { file: 'fake', args: [], cwd: 'D:/w' });
  assert.strictEqual(calls.launchOpts.hooksDir, 'C:/hooks');
  assert.strictEqual(calls.launchOpts.hookScript, 'C:/bin/hook-stop.js');
  assert.strictEqual(calls.launchOpts.claudeJsonPath, 'C:/Users/me/.claude.json');
  assert.strictEqual(calls.launchOpts.config.appId, CONFIG.appId);

  assert.ok(wrapped.ptyFactory('codex.js', ['--x'], { cwd: 'D:/w' }));
  assert.deepStrictEqual(calls.spawnArgs, ['codex.js', ['--x'], { cwd: 'D:/w' }]);
  assert.deepStrictEqual(wrapped.screenFactory({ cols: 120, rows: 30 }), { fake: true });
  assert.deepStrictEqual(calls.screenArgs, { cols: 120, rows: 30, scrollback: 1000 });

  assert.strictEqual(wrapped.queueFactory, deps.queueFactory);
  assert.deepStrictEqual(wrapped.queueFactory({ limit: 7 }), { fake: true });
  assert.deepStrictEqual(calls.queueArgs, { limit: 7 });
});

test('屏幕历史缓冲跟 attachScrollback 对齐：至少 1000，最多 5000', async () => {
  for (const [configured, expected] of [[5000, 5000], [99999, 5000], [0, 1000]]) {
    const { deps, calls } = makeDeps({
      loadConfigFn: () => ({ ...CONFIG, attachScrollback: configured }),
    });
    await createDaemon({ deps });
    const wrapped = calls.managerOpts.createPtySession({
      session: { id: 's1', agent: 'claude', cwd: 'D:/w' }, onEvent() {}, queueLimit: 20,
    });
    wrapped.screenFactory({ cols: 120, rows: 30 });
    assert.strictEqual(calls.screenArgs.scrollback, expected, `attachScrollback=${configured}`);
  }
});

test('手机文本：私聊进总控面板，群聊必须 @，占位符被剥掉', async () => {
  const { deps, calls } = makeDeps();
  await createDaemon({ deps });
  const onMessage = calls.wsOpts.handlers.onMessage;

  onMessage(evt());
  assert.deepStrictEqual(calls.control.at(-1), [
    'onMessage',
    { chatId: 'oc_1', text: '你好', senderOpenId: 'ou_me' },
  ]);
  assert.strictEqual(calls.manager.length, 0);

  const before = calls.manager.length;
  onMessage(evt({ chat_type: 'group', content: '{"text":"@_user_1 你好"}' }));
  assert.strictEqual(calls.manager.length, before);

  onMessage(evt({
    chat_type: 'group',
    content: '{"text":"@_user_1 开工"}',
    mentions: [{ key: '@_user_1' }],
  }));
  assert.deepStrictEqual(calls.manager.at(-1), [
    'onPhoneMessage',
    { chatId: 'oc_1', text: '开工', media: null, senderOpenId: 'ou_me' },
  ]);
});

// 飞书的图片/文件消息带不了 @，用「没 @ 就当闲聊」的规则会把群里发的所有截图都丢掉。
test('群里直接发图片/文件（带不了 @）也要进 manager', async () => {
  const { deps, calls } = makeDeps();
  await createDaemon({ deps });
  calls.wsOpts.handlers.onMessage(evt({
    chat_type: 'group',
    message_type: 'image',
    content: '{"image_key":"img_1"}',
    mentions: [],
  }));
  assert.deepStrictEqual(calls.manager.at(-1), [
    'onPhoneMessage',
    {
      chatId: 'oc_1',
      text: '',
      media: { messageId: 'om_1', fileKey: 'img_1', type: 'image', fileName: 'om_1.png' },
      senderOpenId: 'ou_me',
    },
  ]);
});

test('私聊发图片：回一句「去会话群发」，不进总控面板', async () => {
  const { deps, calls } = makeDeps();
  await createDaemon({ deps });
  calls.wsOpts.handlers.onMessage(evt({ message_type: 'image', content: '{"image_key":"img_1"}' }));

  assert.strictEqual(calls.control.length, 0);
  assert.strictEqual(calls.manager.length, 0);
  assert.strictEqual(calls.text.length, 1);
  assert.ok(calls.text[0][1].includes('会话群'));
});

test('不支持的消息类型：群里回一句提示，不进 manager', async () => {
  const { deps, calls } = makeDeps();
  await createDaemon({ deps });
  const before = calls.manager.length;
  calls.wsOpts.handlers.onMessage(evt({ message_type: 'audio', content: '{"file_key":"a"}' }));

  assert.strictEqual(calls.manager.length, before);
  assert.strictEqual(calls.text.length, 1);
  assert.strictEqual(calls.text[0][0], 'oc_1');
  assert.ok(calls.text[0][1].includes('audio'));
});

test('卡片动作与群事件：翻译成 manager 的入参', async () => {
  const { deps, calls } = makeDeps();
  await createDaemon({ deps });
  const handlers = calls.wsOpts.handlers;

  handlers.onCardAction({
    operator: { open_id: 'ou_me' },
    action: { value: { act: 'full-screen', lines: 200 } },
    context: { open_chat_id: 'oc_1' },
  });
  assert.deepStrictEqual(calls.manager.at(-1), [
    'onCardAction',
    { chatId: 'oc_1', openId: 'ou_me', action: { act: 'full-screen', lines: 200 } },
  ]);

  handlers.onDisbanded({ chat_id: 'oc_1' });
  handlers.onBotRemoved({ chat: { chat_id: 'oc_2' } });
  assert.deepStrictEqual(calls.manager.at(-2), ['onDisbanded', { chatId: 'oc_1' }]);
  assert.deepStrictEqual(calls.manager.at(-1), ['onBotRemoved', { chatId: 'oc_2' }]);
});

test('卡片动作：alias-rename 进总控面板，其余进 manager', async () => {
  const { deps, calls } = makeDeps();
  await createDaemon({ deps });
  const onCardAction = calls.wsOpts.handlers.onCardAction;

  onCardAction({
    operator: { open_id: 'ou_me' },
    action: { value: { act: 'alias-rename', from: '卡牌' } },
    context: { open_chat_id: 'oc_p2p' },
  });
  assert.deepStrictEqual(calls.control.at(-1), [
    'onCardAction',
    { chatId: 'oc_p2p', openId: 'ou_me', action: { act: 'alias-rename', from: '卡牌' } },
  ]);

  onCardAction({
    operator: { open_id: 'ou_me' },
    action: { value: { act: 'full-screen', lines: 200 } },
    context: { open_chat_id: 'oc_1' },
  });
  assert.deepStrictEqual(calls.manager.at(-1), [
    'onCardAction',
    { chatId: 'oc_1', openId: 'ou_me', action: { act: 'full-screen', lines: 200 } },
  ]);
});

test('机器人被拉进群：交给总控面板做自我介绍', async () => {
  const { deps, calls } = makeDeps();
  await createDaemon({ deps });

  calls.wsOpts.handlers.onBotAdded({
    chat_id: 'oc_g',
    operator_id: { open_id: 'ou_me' },
  });
  assert.deepStrictEqual(calls.control.at(-1), [
    'onBotAdded',
    { chatId: 'oc_g', openId: 'ou_me' },
  ]);
});

test('IPC 客户端消息：list / ping / input / resize / create / close / 未知', async () => {
  const { deps, calls, ipc } = makeDeps();
  await createDaemon({ deps });
  const ws = { fake: true };
  const onClientMessage = ipc.handlers.onClientMessage;

  onClientMessage({ type: 'list' }, ws);
  assert.deepStrictEqual(calls.sent.at(-1).obj, { type: 'sessions', list: [] });

  onClientMessage({ type: 'ping' }, ws);
  assert.deepStrictEqual(calls.sent.at(-1).obj, { type: 'pong' });

  onClientMessage({ type: 'input', sessionId: 's1', data: 'a' }, ws);
  assert.deepStrictEqual(calls.manager.at(-1), ['onPcKeys', { sessionId: 's1', data: 'a' }]);

  onClientMessage({ type: 'resize', sessionId: 's1', cols: 100, rows: 30 }, ws);
  assert.deepStrictEqual(calls.manager.at(-1), ['onPcResize', { sessionId: 's1', cols: 100, rows: 30 }]);

  onClientMessage({ type: 'create', cwd: 'D:/x', agent: 'codex' }, ws);
  onClientMessage({ type: 'close', sessionId: 's1' }, ws);
  onClientMessage({ type: 'bogus' }, ws);
  await new Promise((r) => setImmediate(r));

  const sent = calls.sent.map((s) => s.obj);
  assert.ok(sent.some((o) => o.type === 'session' && o.session.id === 's_new' && o.replyTo === 'create'),
    'fb new 靠 replyTo 区分「我建的」和别处的广播');
  assert.deepStrictEqual(
    calls.manager.find((c) => c[0] === 'closeSession'),
    ['closeSession', 's1', { reason: '窗口关闭', notify: true }],
  );
  assert.ok(sent.some((o) => o.type === 'error' && o.message.includes('bogus')));
});

test('IPC restart / detach：错误转成 error，成功回 restarted / detached', async () => {
  const h = makeDeps();
  await createDaemon({ deps: h.deps });
  h.manager.restartSession = async (id) => (
    id === 'gone' ? { ok: false, error: '会话不存在' }
      : id === 'bad' ? { ok: false }
        : { ok: true });
  h.manager.notifyDetached = async () => ({ ok: true });
  const ws = { fake: true };

  h.ipc.handlers.onClientMessage({ type: 'restart', sessionId: 's1' }, ws);
  h.ipc.handlers.onClientMessage({ type: 'restart', sessionId: 'gone' }, ws);
  h.ipc.handlers.onClientMessage({ type: 'restart', sessionId: 'bad' }, ws);
  h.ipc.handlers.onClientMessage({ type: 'detach', sessionId: 's1' }, ws);
  await new Promise((r) => setImmediate(r));

  const sent = h.calls.sent.map((s) => s.obj);
  assert.deepStrictEqual(sent[0], { type: 'restarted', sessionId: 's1', ok: true });
  assert.deepStrictEqual(sent[1], { type: 'error', message: '会话不存在', sessionId: 'gone', replyTo: 'restart' });
  assert.deepStrictEqual(sent[2], { type: 'restarted', sessionId: 'bad', ok: false });
  assert.deepStrictEqual(sent[3], { type: 'detached', sessionId: 's1' });
});

test('IPC restart / detach：管理器抛异常也各回各的，不把连接打断', async () => {
  const h = makeDeps();
  await createDaemon({ deps: h.deps });
  h.manager.restartSession = async () => { throw new Error('炸了'); };
  h.manager.notifyDetached = async () => { throw new Error('也炸了'); };
  const ws = { fake: true };

  h.ipc.handlers.onClientMessage({ type: 'restart', sessionId: 's1' }, ws);
  h.ipc.handlers.onClientMessage({ type: 'detach', sessionId: 's1' }, ws);
  await new Promise((r) => setImmediate(r));

  const sent = h.calls.sent.map((s) => s.obj);
  assert.deepStrictEqual(sent[0], { type: 'error', message: '炸了', sessionId: 's1', replyTo: 'restart' });
  assert.deepStrictEqual(sent[1], { type: 'detached', sessionId: 's1' });
});

test('IPC projects：把别名表和默认目录给项目选择器', async () => {
  const { deps, calls, ipc } = makeDeps();
  await createDaemon({ deps });
  ipc.handlers.onClientMessage({ type: 'projects' }, { fake: true });
  assert.deepStrictEqual(calls.sent.at(-1).obj, {
    type: 'projects',
    projects: { aliases: { 卡牌: 'D:/card' }, default: 'D:/w' },
  });
});

test('IPC attach：先回会话记录，再回屏幕快照（镜像窗口靠它补历史画面）', async () => {
  const h = makeDeps();
  await createDaemon({ deps: h.deps });
  const ws = { fake: true };
  const session = { id: 's1', alias: '卡牌', status: 'idle' };
  h.manager.list = () => [session];
  h.manager.replayFor = (id) => (id === 's1' ? '\x1b[32mhi\x1b[0m' : '');

  h.ipc.handlers.onClientMessage({ type: 'attach', sessionId: 's1' }, ws);
  assert.deepStrictEqual(h.calls.sent.map((s) => s.obj), [
    { type: 'session', session },
    { type: 'replay', sessionId: 's1', data: '\x1b[32mhi\x1b[0m' },
  ]);

  h.ipc.handlers.onClientMessage({ type: 'attach', sessionId: 'nope' }, ws);
  assert.deepStrictEqual(h.calls.sent.at(-1).obj, {
    type: 'error', message: '会话不存在', sessionId: 'nope', replyTo: 'attach',
  });
});

test('IPC attach：scrollback 归一化后传给 replayFor，电脑终端才拿得到历史', async () => {
  const h = makeDeps();
  await createDaemon({ deps: h.deps });
  const ws = { fake: true };
  h.manager.list = () => [{ id: 's1' }];
  const seen = [];
  h.manager.replayFor = (id, opts) => { seen.push([id, opts]); return ''; };

  h.ipc.handlers.onClientMessage({ type: 'attach', sessionId: 's1', scrollback: true }, ws);
  h.ipc.handlers.onClientMessage({ type: 'attach', sessionId: 's1', scrollback: 20 }, ws);
  h.ipc.handlers.onClientMessage({ type: 'attach', sessionId: 's1', scrollback: 99999 }, ws);
  h.ipc.handlers.onClientMessage({ type: 'attach', sessionId: 's1' }, ws);

  assert.deepStrictEqual(seen, [
    ['s1', { scrollback: 1000 }],   // true → 配置默认 1000（CONFIG 没写，走兜底）
    ['s1', { scrollback: 20 }],
    ['s1', { scrollback: 5000 }],   // 上限 5000，别让一次 attach 重放几万行
    ['s1', { scrollback: 0 }],      // 窗口默认不要历史
  ]);
});

test('IPC delete：走 deleteSession，回包带 replyTo 让 fb 认领', async () => {
  const h = makeDeps();
  await createDaemon({ deps: h.deps });
  const ws = { fake: true };
  h.manager.deleteSession = async (id) => ({ ok: true, disbanded: false, message: `删了 ${id}，群还在` });

  h.ipc.handlers.onClientMessage({ type: 'delete', sessionId: 's1' }, ws);
  await new Promise((r) => setImmediate(r));

  assert.deepStrictEqual(h.calls.sent.at(-1).obj, {
    type: 'deleted',
    sessionId: 's1',
    replyTo: 'delete',
    ok: true,
    disbanded: false,
    message: '删了 s1，群还在',
  });
});

test('IPC delete：管理器抛异常时回 error，不让连接挂着', async () => {
  const h = makeDeps();
  await createDaemon({ deps: h.deps });
  h.manager.deleteSession = async () => { throw new Error('删不动'); };

  h.ipc.handlers.onClientMessage({ type: 'delete', sessionId: 's1' }, { fake: true });
  await new Promise((r) => setImmediate(r));

  assert.deepStrictEqual(h.calls.sent.at(-1).obj, {
    type: 'error', message: '删不动', sessionId: 's1', replyTo: 'delete',
  });
});

test('IPC create 失败：error 回包带 replyTo，选择器才认得出是自己的', async () => {
  const h = makeDeps();
  await createDaemon({ deps: h.deps });
  h.manager.createFromPc = async () => { throw new Error('建不起来'); };
  h.ipc.handlers.onClientMessage({ type: 'create', cwd: 'D:/x', agent: 'claude' }, { fake: true });
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(h.calls.sent.at(-1).obj, {
    type: 'error', message: '建不起来', replyTo: 'create',
  });
});

test('start / stop：先恢复会话再连飞书；退出时先断连再收尾', async () => {
  const { deps, calls } = makeDeps();
  const daemon = await createDaemon({ deps });

  await daemon.start();
  assert.deepStrictEqual(calls.order, ['restoreAll', 'wsStart']);
  await daemon.stop();
  assert.deepStrictEqual(calls.order, ['restoreAll', 'wsStart', 'wsClosed', 'shutdown', 'ipcClosed']);
});

test('巡检节奏：长连接正常 30 秒一查，断线降到 5 秒，恢复后放慢回去', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = makeDeps({
    loadConfigFn: () => ({ ...CONFIG, sweepIntervalMs: 30000, sweepDegradedIntervalMs: 5000 }),
  });
  h.ws.status = () => ({ state: 'connected' });
  const daemon = await createDaemon({ deps: h.deps });
  await daemon.start();

  const ticks = () => h.calls.order.filter((x) => x === 'tick').length;
  const flush = async () => { for (let i = 0; i < 3; i += 1) await new Promise((r) => setImmediate(r)); };

  t.mock.timers.tick(29999);
  await flush();
  assert.strictEqual(ticks(), 0);

  t.mock.timers.tick(1);
  await flush();
  assert.strictEqual(ticks(), 1);

  // 断线：延时在每轮巡检结束后重新算，所以定时器断线前已排好的这一轮仍等满 30 秒
  h.ws.status = () => ({ state: 'reconnecting' });
  t.mock.timers.tick(30000);
  await flush();
  assert.strictEqual(ticks(), 2);

  t.mock.timers.tick(4999);
  await flush();
  assert.strictEqual(ticks(), 2);
  t.mock.timers.tick(1);
  await flush();
  assert.strictEqual(ticks(), 3);

  // 恢复连接：这一轮按断线时的 5 秒排的，巡检结束后改回 30 秒
  h.ws.status = () => ({ state: 'connected' });
  t.mock.timers.tick(5000);
  await flush();
  assert.strictEqual(ticks(), 4);
  t.mock.timers.tick(29999);
  await flush();
  assert.strictEqual(ticks(), 4);
  t.mock.timers.tick(1);
  await flush();
  assert.strictEqual(ticks(), 5);

  await daemon.stop();
});

test('长连接终态断开：主动给主人发提醒，别让桥悄悄变聋', async () => {
  const { deps, calls } = makeDeps();
  await createDaemon({ deps });

  assert.strictEqual(typeof calls.wsOpts.onTerminal, 'function');
  await calls.wsOpts.onTerminal(new Error('reconnect exhausted'));

  assert.strictEqual(calls.text.length, 1);
  assert.strictEqual(calls.text[0][0], 'oc_own');
  assert.match(calls.text[0][1], /长连接/);
  assert.match(calls.text[0][1], /reconnect exhausted/);
});

test('没有 ownerChatId 时断线提醒静默跳过', async () => {
  const { deps, calls } = makeDeps({ loadConfigFn: () => ({ ...CONFIG, ownerChatId: '' }) });
  await createDaemon({ deps });
  await calls.wsOpts.onTerminal(new Error('dead'));
  assert.strictEqual(calls.text.length, 0);
});

test('断线提醒发送失败只记日志，不冒泡', async () => {
  const warns = [];
  const { deps, calls } = makeDeps({
    apiFactory: () => ({ sendText: async () => { throw new Error('http down'); } }),
    logger: () => ({
      info() {}, error() {}, redactor: { add() {} },
      warn: (m) => { warns.push(String(m)); },
    }),
  });
  await createDaemon({ deps });
  await calls.wsOpts.onTerminal(new Error('dead'));
  assert.ok(warns.some((m) => m.includes('断线通知')));
});

test('main：已有实例在跑就直接退出，不再装配', async () => {
  const h = makeDeps({
    fsApi: fakeFs({ ipcExists: true, content: JSON.stringify({ port: 51000, pid: 999 }) }),
    fetchImpl: async () => ({ ok: true, json: async () => ({ ok: true }) }),
    attachSignals: false,
  });
  const r = await main({ deps: h.deps });

  assert.deepStrictEqual(r, { started: false, pid: 999, port: 51000 });
  assert.strictEqual(h.calls.ipcOpts, null);
});

test('main：陈旧 ipc.json 探活失败后正常启动，且不预删 ipc.json', async () => {
  const fsApi = fakeFs({ ipcExists: true, content: JSON.stringify({ port: 51000, pid: 999 }) });
  const h = makeDeps({
    fsApi,
    fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
    attachSignals: false,
  });
  const r = await main({ deps: h.deps });

  assert.strictEqual(r.started, true);
  // 预删会误伤正在运行的实例，ipc.json 交给 startIpc 绑定成功后覆写
  assert.deepStrictEqual(fsApi.log.unlinked, []);
  assert.ok(h.calls.ipcOpts);
});

test('main：同时启动撞上 EADDRINUSE 时复探活，已有实例就正常退出', async () => {
  const fsApi = fakeFs({ ipcExists: true, content: JSON.stringify({ port: 51000, pid: 999 }) });
  let probes = 0;
  const h = makeDeps({
    fsApi,
    // 第一次探活（启动前）还是陈旧文件；第二次（bind 失败后）对方已经在应答
    fetchImpl: async () => {
      probes += 1;
      if (probes === 1) throw new Error('ECONNREFUSED');
      return { ok: true, json: async () => ({ ok: true }) };
    },
    ipcFactory: async () => {
      const err = new Error('listen EADDRINUSE');
      err.code = 'EADDRINUSE';
      throw err;
    },
    attachSignals: false,
  });
  const r = await main({ deps: h.deps });

  assert.deepStrictEqual(r, { started: false, pid: 999, port: 51000 });
});

test('窗口兜底已退役：终端开不出来也不再拉起桌面窗口', async () => {
  const launcherOpts = [];
  const launches = [];
  const h = makeDeps({
    windowLauncherFactory: (o) => {
      launcherOpts.push(o);
      return { launch: (id, n) => { launches.push([id, n]); return { launched: true }; } };
    },
    terminalLauncherFactory: () => ({ open: () => ({ opened: false, reason: 'no_exe' }) }),
  });
  await createDaemon({ deps: h.deps });

  h.ipc.clientCount = () => 2;
  h.calls.managerOpts.onSessionCreated({ id: 's_9' }, 'phone');

  assert.deepStrictEqual(launcherOpts, [], '守护进程不再创建窗口 launcher');
  assert.deepStrictEqual(launches, [], '前台只出终端，桌面窗口留在后台永远不弹');
});

test('手机建群：默认开终端标签页，不再拉起桌面窗口', async () => {
  const launches = [];
  const h = makeDeps({
    windowLauncherFactory: () => ({ launch: (id) => { launches.push(id); } }),
  });
  h.deps.pathsApi.ROOT = 'C:/app';
  await createDaemon({ deps: h.deps });

  h.calls.managerOpts.onSessionCreated({ id: 's_9', cwd: 'D:/card' }, 'phone');

  assert.deepStrictEqual(h.calls.terminal.map((r) => r.id), ['s_9']);
  assert.deepStrictEqual(launches, [], '终端已经弹了，不能再多开一个窗口');
  assert.strictEqual(h.calls.terminalOpts.root, 'C:/app');
});

test('电脑新建会话：终端和窗口都不弹，用户就在窗口跟前', async () => {
  const launches = [];
  const h = makeDeps({
    windowLauncherFactory: () => ({ launch: (id) => { launches.push(id); } }),
  });
  await createDaemon({ deps: h.deps });

  h.calls.managerOpts.onSessionCreated({ id: 's_9' }, 'pc');

  assert.deepStrictEqual(h.calls.terminal, []);
  assert.deepStrictEqual(launches, []);
});

test('terminalAutoOpen:false：终端和窗口都不弹', async () => {
  const launches = [];
  const h = makeDeps({
    loadConfigFn: () => ({ ...CONFIG, terminalAutoOpen: false }),
    windowLauncherFactory: () => ({ launch: (id, n) => { launches.push([id, n]); } }),
  });
  await createDaemon({ deps: h.deps });

  h.ipc.clientCount = () => 1;
  h.calls.managerOpts.onSessionCreated({ id: 's_9' }, 'phone');

  assert.deepStrictEqual(h.calls.terminal, []);
  assert.deepStrictEqual(launches, []);
});

test('窗口关闭：onClientClose 记一条带剩余在线数的日志', async () => {
  const infos = [];
  const h = makeDeps({
    logger: () => ({
      info: (m, f) => infos.push([m, f]),
      warn() {}, error() {}, redactor: { add() {} },
    }),
    windowLauncherFactory: () => ({ launch: () => ({}) }),
  });
  await createDaemon({ deps: h.deps });

  h.ipc.clientCount = () => 0;
  h.calls.ipcOpts.handlers.onClientClose();

  assert.deepStrictEqual(infos.find(([m]) => m === 'window.closed'), ['window.closed', { clients: 0 }]);
});
