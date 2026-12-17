const test = require('node:test');
const assert = require('node:assert/strict');
const { normalize, parseStatus, createNetwork } = require('../app/lib/network');

test('直连只接受明确的操作和单一完整域名', () => {
  assert.equal(normalize('add', ' Docs.Example.COM '), 'docs.example.com');
  assert.equal(normalize('on', 'ignored'), '');
  for (const host of ['*', '*.org', '127.0.0.1', 'a..com', 'https://x.com', '-abc.cn', 'x.com;exit', 'x.com\ny.org', 'x.com:80']) {
    assert.throws(() => normalize('remove', host));
  }
  assert.throws(() => normalize('uninstall'));
  assert.throws(() => normalize('constructor'));
});

test('直连状态区分监听、心跳和域名', () => {
  const data = parseStatus('  中继端口 443 : ✓ 正常\r\n  心跳 : ✗ 过期\n 127.0.0.2  -> api.example.org');
  assert.deepEqual(data.metrics.map(m => m.ok), [true, false]);
  assert.deepEqual(data.hosts, [{ ip: '127.0.0.2', host: 'api.example.org' }]);
  assert.throws(() => parseStatus('error'));
});

test('取消告警不会启动子进程或发消息', async () => {
  const net = createNetwork({ confirm: async () => false });
  assert.deepEqual(await net.invoke(null, 'watch'), { cancelled: true });
  await assert.rejects(net.invoke(null, 'exec'));
});
