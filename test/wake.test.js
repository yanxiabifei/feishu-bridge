const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { wakeFile, requestWake, watchWake } = require('../app/lib/wake');

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-wake-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until(fn, ms = 600) {
  const started = Date.now();
  while (Date.now() - started < ms) {
    if (fn()) return true;
    await delay(10);
  }
  return false;
}

test('requestWake：目录不存在也建出来，请求里带时间和会话 id', (t) => {
  const dir = path.join(tmpDir(t), 'nested', 'state');

  assert.equal(requestWake(dir, { sessionId: 's-9' }), true);

  const payload = JSON.parse(fs.readFileSync(wakeFile(dir), 'utf8'));
  assert.equal(payload.sessionId, 's-9');
  assert.equal(typeof payload.at, 'number');
  assert.ok(Date.now() - payload.at < 5000);
});

test('requestWake：不传参数也能写出请求（点了图标但没带会话）', (t) => {
  const dir = tmpDir(t);

  assert.equal(requestWake(dir), true);
  assert.equal(JSON.parse(fs.readFileSync(wakeFile(dir), 'utf8')).sessionId, null);
});

test('watchWake：启动前就存在的旧请求不算一次点击', async (t) => {
  const dir = tmpDir(t);
  fs.writeFileSync(wakeFile(dir), JSON.stringify({ at: 1, sessionId: 'old' }));
  const seen = [];
  const stop = watchWake(dir, (payload) => seen.push(payload), { interval: 10 });
  t.after(stop);

  await delay(100);
  assert.equal(seen.length, 0, '主进程刚起来就把上次的旧文件当点击，会莫名其妙弹窗');
});

test('watchWake：文件变化回调一次，带出 sessionId；停掉后不再回调', async (t) => {
  const dir = tmpDir(t);
  const seen = [];
  const stop = watchWake(dir, (payload) => seen.push(payload), { interval: 10 });
  t.after(stop);

  assert.equal(requestWake(dir, { sessionId: 's-1' }), true);
  assert.ok(await until(() => seen.length === 1), '文件变了却没回调');
  assert.equal(seen[0].sessionId, 's-1');

  await delay(80);
  assert.equal(seen.length, 1, '同一个请求只该唤出一次');

  assert.equal(requestWake(dir, { sessionId: 's-2' }), true);
  assert.ok(await until(() => seen.length === 2));
  assert.equal(seen[1].sessionId, 's-2');

  stop();
  assert.equal(requestWake(dir, { sessionId: 's-3' }), true);
  await delay(80);
  assert.equal(seen.length, 2, '停掉之后还在轮询');
});

test('watchWake：文件内容坏了也当一次普通唤出，不让坏数据把轮询打断', async (t) => {
  const dir = tmpDir(t);
  const seen = [];
  const stop = watchWake(dir, (payload) => seen.push(payload), { interval: 10 });
  t.after(stop);

  fs.writeFileSync(wakeFile(dir), '{ 坏 json');
  assert.ok(await until(() => seen.length === 1));
  assert.equal(seen[0].sessionId, undefined);
});

test('main.js：拿不到单实例锁时写唤醒请求再退出，不再静默消失', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'app', 'main.js'), 'utf8');
  const start = main.indexOf('if (!gotLock)');
  assert.ok(start > 0, '找不到单实例锁分支');
  const end = main.indexOf('} else {', start);
  assert.ok(end > start, '找不到 else 分支');
  const blocked = main.slice(start, end);

  assert.ok(blocked.includes('requestWake'), '管理员启动的主实例 + 普通权限的点击时，副进程要写唤醒请求');
  assert.ok(blocked.includes('lock-blocked'), '被锁挡掉要留日志，方便下次排查');
});

test('main.js：主实例轮询唤醒文件，和 second-instance 走同一段打开逻辑', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'app', 'main.js'), 'utf8');

  assert.ok(main.includes('watchWake('), '主实例要轮询 state/wake.json');
  const uses = main.split('openFromArgs').length - 1;
  assert.ok(uses >= 3, 'second-instance 和唤醒回调要共用 openFromArgs，别各写一份');
});
