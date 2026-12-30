const test = require('node:test');
const assert = require('node:assert/strict');
const { createDesktop, parseEvents } = require('../src/session/codexDesktop');
const { createControl } = require('../src/control');
const { buildLaunch } = require('../src/agent/launcher');

const id = '11111111-2222-7333-8444-555555555555';
function harness() {
  const sent = [], passed = [];
  const thread = {id,name:'研发',cwd:'D:/sample',file:'secret.jsonl'};
  let time = 0;
  let state = {key:'1',status:'已完成',reply:'历史回复'};
  const desktop = createDesktop({
    send:async (chat,text)=>sent.push(text),
    read:async ()=>state, list:async()=>[thread], now:()=>time,
    handoff:async t=>{passed.push(t);return {chatName:'接力群'};},
  });
  const control = createControl({ownerOpenId:'me',desktop});
  const act = (text,chatId='private',senderOpenId='me')=>control.onMessage({text,chatId,senderOpenId});
  return { sent,passed,act,desktop,expire(){time+=16*60000;},set(s){state=s;},
    async menu(){await act('Codex列表');return sent.at(-1).match(/  ([a-f0-9]{6})\n/)[1];} };
}

test('私聊菜单只给本人，不含正文和路径，编号不可跨聊天或过期用', async () => {
  const h=harness();
  await h.act('Codex列表','private','stranger');
  assert.deepEqual(h.sent,[]);
  const code=await h.menu();
  assert.doesNotMatch(h.sent[0],/secret|sample|历史回复/);
  await h.act('Codex查看 '+code);
  assert.match(h.sent.at(-1),/历史回复/);
  await h.act('Codex接力 '+code,'other');
  h.expire();
  await h.act('Codex接力 '+code);
  assert.equal(h.passed.length,0);
});
test('关注跳过旧回复，任务运行中不接力，新结果仅通知一次，停止后不再发送',async()=>{
  const h=harness(), code=await h.menu();
  await h.act('Codex关注 '+code);
  await h.desktop.poll();
  h.set({status:'执行中',key:'2'});
  await h.act('Codex接力 '+code);
  assert.equal(h.passed.length,0);
  h.set({status:'已完成',key:'2',reply:'新的结果'});
  await h.desktop.poll();
  await h.desktop.poll();
  await h.act('Codex停止关注');
  h.set({status:'已完成',key:'3',reply:'不再推送'});
  await h.desktop.poll();
  assert.equal(h.sent.filter(s=>s.includes('新的结果')).length,1);
  assert.doesNotMatch(h.sent.join(''),/历史回复|不再推送/);
  await h.act('Codex接力 '+code);
  assert.equal(h.passed[0].id,id);
});
test('只认完成事件，不把工具输出、旧回复或损坏的末行当成最新结果',()=>{
  const event=payload=>JSON.stringify({type:'event_msg',payload})+'\n';
  const done=event({type:'task_complete',turn_id:'1',last_agent_message:'answer'});
  assert.equal(parseEvents(done).reply,'answer');
  assert.equal(parseEvents(done+event({type:'task_started'})+event({type:'token_count'})).status,'执行中');
  assert.equal(parseEvents(done+'{"type":"event_msg",').status,'未知');
  assert.equal(parseEvents(done,true).status,'未知');
});
test('CLI 只允许按已验证的会话 ID 恢复，不使用最近对话',()=>{
  const run=codexThreadId=>buildLaunch({config:{codexEntry:'codex.js',codexArgs:[]},
    session:{agent:'codex',cwd:'D:/work',codexThreadId}});
  assert.deepEqual(run(id).args.slice(-2),['resume',id]);
  assert.throws(()=>run('--last'));
});

test('显式选择 Codex 不再通过 Claude 处理首条消息',async()=>{
  let called = false;
  const r=await require('../src/session/intake').decide({text:'Codex：只回复 OK',defaultCwd:'D:/work',runIntake:async()=>{called=true;}});
  assert.equal(called,false);
  assert.equal(r.agent,'codex');
  assert.equal(r.prompt,'只回复 OK');
});

const {parse,createSelector} = require('../src/session/codexSpeech');
function speech() {
  const rows = [
    {name:'飞书桥 · 机器人',cwd:'D:/demo/feishu-bridge'},
    {name:'飞书桥 · 网络检测',cwd:'D:/demo/feishu-bridge'},
    {name:'关卡设计',cwd:'D:/game'},
  ];
  let clock=0;
  const s=createSelector({list:async()=>rows,now:()=>clock});
  return {say:(text,id='me')=>s.select(id,parse(text)),tick:ms=>{clock+=ms;}};
}
test('口述按标题、目录和最新对话查询，处理常见语气词和转写',async()=>{
  const {say}=speech();
  assert.equal((await say('呃，帮我看看网络检测那个任务做到哪了？')).item.thread.name,'飞书桥 · 网络检测');
  assert.equal((await say('看看 GAME 的进度')).item.thread.name,'关卡设计');
  assert.equal((await say('刚刚那个任务怎么样了？')).item.thread.name,'飞书桥 · 机器人');
  assert.equal((await say('我想看一下刚才在电脑上聊的那个关于关卡设计的那个任务')).item.thread.name,'关卡设计');
  assert.equal(parse('列表'),null);
  assert.equal(parse('改名 工作 进度'),null);
  assert.equal(parse('不要接力第二个'),null);
});
test('口述同名任务时给出选项，序号与上一次显示的候选一致',async()=>{
  const {say}=speech();
  const choices=await say('帮我关注一下那个飞鼠桥的项目。');
  assert.match(choices.message,/2．飞书桥 · 网络检测/);
  assert.doesNotMatch(choices.message,/关卡设计/);
  const picked=await say('第二个。');
  assert.equal(picked.action,'关注');
  assert.equal(picked.item.thread.name,'飞书桥 · 网络检测');
  assert.equal((await say('看看这个')).item.thread.name,picked.item.thread.name);
  assert.ok((await say('把这个接过来')).message.includes('确认接力'));
  assert.equal((await say('确认接力')).item.thread.name,picked.item.thread.name);
  assert.ok(!(await say('确认接力')).item);
});
test('接力确认会过期、可取消，不允许跨聊天使用',async()=>{
  const {say,tick}=speech();
  await say('Cortex，列表');
  await say('接力第三个');
  tick(61000);
  assert.ok(!(await say('确认接力')).item);
  await say('接力第三个');
  assert.ok(!(await say('确认接力','other')).item);
  await say('接力第三个');
  await say('取消接力');
  assert.ok(!(await say('确认接力')).item);
  tick(900000);
  assert.ok(!(await say('第二个')).item);
});
test('仅关键词部分重合时，哪怕只有一条也先让用户选',async()=>{
  const {say}=speech();
  const result=await say('看看游戏关卡设计修改情况');
  assert.ok(result.message.includes('关卡设计'));
  assert.ok(!result.item);
  assert.equal((await say('第一个')).item.thread.name,'关卡设计');
});
test('口述私聊全流程，确认前不建群', async()=>{
  const h=harness();
  await h.act('帮我看看研发那个任务做到哪了？');
  assert.match(h.sent.at(-1),/历史回复/);
  await h.act('把这个接过来。');
  assert.equal(h.passed.length,0);
  await h.act('确认接力');
  assert.equal(h.passed.length,1);
});
