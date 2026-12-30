const test = require('node:test');
const assert = require('node:assert/strict');
const {loadKey,createDeepSeek} = require('../src/session/deepseekIntake');
const {decide} = require('../src/session/intake');

test('只复用 DeepSeek 官方凭据，专用环境变量优先',async()=>{
  const read = origin=>async()=>JSON.stringify({env:{ANTHROPIC_BASE_URL:origin,ANTHROPIC_AUTH_TOKEN:'example'}});
  assert.equal(await loadKey({DEEPSEEK_API_KEY:'env'}),'env');
  assert.equal(await loadKey({},read('https://api.deepseek.com/anthropic')),'example');
  for (const url of ['https://api.deepseek.com.fake.org','http://api.deepseek.com','https://api.anthropic.com']) {
    await assert.rejects(loadKey({},read(url)));
  }
});

test('三种接待均直连 Flash，只传入当前任务的数据，目录仍受本地白名单约束',async()=>{
  const results=[{groupName:'测试',cwd:'D:/unexpected',prompt:'原任务'},{groupName:'测试',other:'不要返回'},{intent:'查看',numbers:[1]}];
  const api=createDeepSeek({getKey:async()=>'dummy',fetchImpl:async(url,opts)=>{
    assert.equal(url,'https://api.deepseek.com/chat/completions');
    assert.equal(opts.redirect,'error');
    const body=JSON.parse(opts.body);
    assert.equal(body.model,'deepseek-flash');
    assert.equal(body.tools,undefined);
    assert.equal(body.messages.length,2);
    assert.ok(!opts.body.includes('dummy'));
    return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(results.shift())}}]})};
  }});
  const plan=await decide({text:'原任务',defaultCwd:'D:/demo',exists:()=>true,runIntake:api.runIntake});
  assert.equal(plan.cwd,'D:/demo');
  assert.equal(plan.groupName,'测试');
  assert.deepEqual(await api.runNameIntake({prompt:'起名'}),{groupName:'测试'});
  assert.deepEqual(await api.search('看看游戏',[{cwd:'D:/demo',name:'游戏'}],Date.now()),{intent:'查看',numbers:[1]});
  assert.equal(results.length,0);
});

test('API 不可用、限流、截断或无效 JSON 时不重试、不暴露凭据，首条原文可用',async()=>{
  for (const fail of [()=>{throw Error('private')},()=>({ok:false}),()=>({ok:true,json:async()=>({choices:[{finish_reason:'length'}]})}),
    ()=>({ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'private'}}]})})]){
    let n=0;
    const api=createDeepSeek({getKey:async()=>'private',fetchImpl:async()=>{n++;return fail();}});
    const result=await decide({text:'保留原话',defaultCwd:'D:/demo',runIntake:api.runIntake});
    assert.equal(result.prompt,'保留原话');
    assert.equal(n,1);
    await assert.rejects(api.runNameIntake({prompt:'private'}),e=>!e.message.includes('private'));
  }
});
