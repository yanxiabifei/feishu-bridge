const test = require('node:test');
const assert = require('node:assert/strict');
const { connect,validRules,domains } = require('../app/lib/gpt');

function mock(state, ready) {
  const writes = [];
  return { writes, proxyState:()=>state, installed:()=>true, live:()=>ready,
    setProxy:on=>writes.push(on),launch:()=>writes.push('launch'),listening:()=>false,delay:()=>{} };
}
test('GPT 只接受指定域名与直连兜底',()=>{
  const rules = domains.map(d=>'DOMAIN-SUFFIX,'+d+',GPT');
  assert.ok(validRules([...rules,'MATCH,DIRECT']));
  assert.ok(!validRules([...rules,'MATCH,GPT']));
  assert.ok(!validRules([...rules,'DOMAIN-SUFFIX,example.org,GPT','MATCH,DIRECT']));
});
test('不接管其他系统代理',async()=>{
  const io = mock('other',true);
  await assert.rejects(connect(io));
  assert.deepEqual(io.writes,[]);
});
test('登录后清理失效的本机代理，等到就绪再恢复',async()=>{
  const io = mock('ours',false);
  io.launch = () => {io.writes.push('launch'); io.live=()=>true;};
  await connect(io);
  assert.deepEqual(io.writes,[false,'launch',true]);
});
test('端口冲突时不新建实例也不启用代理',async()=>{
  const io=mock('off',false);
  io.listening=()=>true;
  await assert.rejects(connect(io));
  assert.deepEqual(io.writes,[]);
});
test('启动失败不会留下本地死代理',async()=>{
  const io=mock('ours',false);
  await assert.rejects(connect(io));
  assert.deepEqual(io.writes,[false,'launch']);
});
test('已有实例时不重复启动',async()=>{
  const io=mock('off',true);
  await connect(io);
  assert.deepEqual(io.writes,[true]);
});

test('源码和打包版共用项目私有目录，不从当前工作目录加载代理', () => {
  const { runtimeFolder } = require('../app/lib/gpt');
  const path = require('node:path');
  const root = path.resolve('sample bridge');
  const expected = path.join(root, 'state', 'mihomo');
  assert.equal(runtimeFolder(root), expected);
  assert.equal(runtimeFolder(path.join(root, 'dist', 'feishu-bridge-win32-x64', 'resources', 'app.asar')), expected);
});

test('同端口运行未验证的代理时，恢复和暂停均保留现有设置',async()=>{
  const io=mock('ours',false);
  io.listening=port=>port===7897;
  await assert.rejects(connect(io),/7897/);
  await assert.rejects(require('../app/lib/gpt').disconnect(io),/7897/);
  assert.deepEqual(io.writes,[]);
});

test('未安装可选组件时不探测现有节点，也不改动同端口系统代理',async()=>{
  const io=mock('ours',false);
  io.installed=()=>false;
  io.live=()=>assert.fail('不应访问控制器');
  await assert.rejects(connect(io),/mihomo/);
  await assert.rejects(require('../app/lib/gpt').disconnect(io),/mihomo/);
  assert.deepEqual(io.writes,[]);
});
