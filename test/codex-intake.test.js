const test = require('node:test');
const assert = require('node:assert/strict');
const {createDesktop} = require('../src/session/codexDesktop');
const {createIntake,validate} = require('../src/session/codexIntake');
const {createControl} = require('../src/control');

function setup(model) {
  const sent=[], requests=[], handoffs=[], reads=[];
  const threads=['飞书桥桌面控制台','战斗伤害计算','飞书桥机器人'].map((name,i)=>({
    name, cwd:'D:/private/project'+i, id:'sensitive-id-'+i, file:'sensitive-file',
    updatedAt:1700000000, preview:'sensitive-body',
  }));
  const desktop=createDesktop({
    intake:createIntake('entry',async (_,prompt)=>{requests.push(prompt);return model();}),
    send:async (_,s)=>sent.push(s), list:async()=>threads,
    handoff:async t=>{handoffs.push(t);return {chatName:'群'};},
    read:async t=>{reads.push(t);return {status:'已完成',reply:'结果'};},
  });
  const control=createControl({desktop,ownerOpenId:'self'});
  const say=(text,senderOpenId='self')=>control.onMessage({text,chatId:'dm',senderOpenId});
  return {say,sent,requests,handoffs,reads,threads};
}
test('明确的任务名、序号、编号、未授权私聊不调用模型',async()=>{
  const h=setup(()=>null);
  await h.say('今天下午我让它搞的那个事情有进展吗','other');
  await h.say('看看战斗伤害');
  await h.say('Codex列表');
  const code=h.sent.at(-1).match(/  ([a-f0-9]{6})\n/)[1];
  await h.say('Codex查看 '+code);
  await h.say('第二个');
  assert.equal(h.requests.length,0);
  assert.equal(h.reads.length,3);
});
test('口述一次检索，接力必须本人选择并确认，不给模型路径、会话正文和 ID',async()=>{
  const h=setup(()=>({intent:'接力',numbers:[2]}));
  await h.say('呃，刚才我让它算扣血的那个，我想换手机接着做');
  assert.match(h.sent.at(-1),/战斗伤害计算/);
  assert.doesNotMatch(h.requests[0],/private|sensitive/);
  assert.equal(h.reads.length,0);
  await h.say('第一个');
  assert.equal(h.handoffs.length,0);
  await h.say('确认接力');
  assert.equal(h.handoffs[0],h.threads[1]);
  assert.equal(h.requests.length,1);
});
test('模型不能修改明确的查询动作或指定列表以外的会话',async()=>{
  const h=setup(()=>({intent:'接力',numbers:[2]}));
  await h.say('帮我看看游戏里面扣血那一块');
  await h.say('第一个');
  assert.equal(h.reads[0],h.threads[1]);
  assert.equal(h.handoffs.length,0);
  for (const r of [{intent:'删除',numbers:[1]},{intent:'查看',numbers:[4]},{intent:'查看',numbers:['1']},null]) {
    assert.equal(validate(r,3),null);
  }
});
test('接待超时退回可选择的本地列表，后续序号仍能用',async()=>{
  const h=setup(()=>{throw Error('timeout');});
  await h.say('我让它做的那个东西搞完了吗');
  assert.match(h.sent.at(-1),/暂不可用/);
  await h.say('第二个');
  assert.equal(h.reads[0],h.threads[1]);
  assert.equal(h.requests.length,1);
});
